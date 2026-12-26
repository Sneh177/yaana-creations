// Supplier bills, their cancellation and returns to the supplier (PUR-01..06, RET-03, P3a). Admin only: everything here shows cost.
// Lock order everywhere: products → purchase row → number series.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import type { Db, Tx } from '@/server/db';
import { AppError } from '@/server/errors';
import { dayRange, docDate, ymd } from '@/lib/dates';
import { calcBill, calcReturnLine } from '@/lib/gst';
import { cost4Of, dbCost, dbMoney, dbQty, dbRate, milliOf, mulDiv, paiseOf, parsePaise, parsePercent, plainQty, rateOf, rupees } from '@/lib/money';
import { audit, idempotent, inTx, zDate, zId, zMode, zMoney, zQty, zReason, zText, type Actor, printInfo } from './core';
import { postJournal, reverseJournal, type Posting } from './ledger';
import { changePaid, postPayment } from './money-in-out';
import { nextDocNumber } from './numbering';
import { lockProducts, moveStocks, settleCost, stockDiffPostings, type LockedProduct } from './stock';

/** An amount box that may stay empty (null). */
export const zMoneyOrEmpty = z.string().transform((s, ctx) => {
  if (!s.trim()) return null;
  const n = parsePaise(s);
  if (n === null) { ctx.addIssue({ code: 'custom', message: 'Enter an amount in rupees, like 120 or 99.50' }); return z.NEVER; }
  return n;
});
const zGstRate = z.string().transform((s, ctx) => {
  const n = parsePercent(s);
  if (n === null) { ctx.addIssue({ code: 'custom', message: 'Enter a GST rate between 0 and 100' }); return z.NEVER; }
  return n;
});
/** How money moved. The amount comes from the document. */
export const zHow = z.object({ mode: zMode, accountId: zId.nullish(), reference: zText(60) });

export const purchaseSchema = z.object({
  clientRequestId: zId, supplierId: zId, supplierBillNo: zText(40), billDate: zDate,
  gstNotClaimable: z.boolean(),
  billTotal: zMoneyOrEmpty, // total printed on the supplier's bill; the difference (at most ₹1) is the round-off
  lines: z.array(z.object({ productId: zId, qty: zQty, price: zMoney, discount: zMoneyOrEmpty, gstRate: zGstRate })).min(1, 'Add at least one product').max(300, 'Use at most 300 lines on one bill'),
  payment: zHow.extend({ amount: zMoney }).nullable(),
  confirmDuplicate: z.boolean(),
});
export const cancelPurchaseSchema = z.object({ id: zId, reason: zReason, refund: zHow.nullable(), confirmNegative: z.boolean() });
export const purchaseReturnSchema = z.object({
  clientRequestId: zId, purchaseId: zId, reason: zReason,
  lines: z.array(z.object({ lineId: zId, qty: zQty })).min(1, 'Choose at least one item to return')
    .refine((l) => new Set(l.map((x) => x.lineId)).size === l.length, 'An item is listed twice'),
  refund: zHow.nullable(), // null = keep any overpaid money as credit with the supplier
  confirmNegative: z.boolean(),
});
export type PurchaseInput = z.output<typeof purchaseSchema>;
export type CancelPurchaseInput = z.output<typeof cancelPurchaseSchema>;
export type PurchaseReturnInput = z.output<typeof purchaseReturnSchema>;

const MAX_BILL = 1_000_000_000_00; // ₹100 crore: far above any real bill, far below the database limit
const gstIn = (t: { cgst: number; sgst: number; igst: number }): Posting[] => [
  { account: 'GST_IN_CGST', amount: t.cgst }, { account: 'GST_IN_SGST', amount: t.sgst }, { account: 'GST_IN_IGST', amount: t.igst },
];

export async function createPurchase(db: Db, actor: Actor, v: PurchaseInput): Promise<{ id: string; number: string }> {
  const businessId = actor.businessId;
  const find = () => db.purchase.findUnique({ where: { businessId_clientRequestId: { businessId, clientRequestId: v.clientRequestId } }, select: { id: true, number: true } });
  return idempotent(find, () => inTx(db, async (tx) => {
    if (v.billDate > ymd()) throw new AppError('VALIDATION', 'The bill date cannot be in the future.', { billDate: 'This date is in the future' });
    const products = await lockProducts(tx, businessId, v.lines.map((l) => l.productId));
    for (const p of products.values()) if (!p.active) throw new AppError('VALIDATION', `${p.name} is switched off. Switch it on in Products first.`);
    const shop = await tx.business.findUniqueOrThrow({ where: { id: businessId }, select: { gstRegistered: true, stateCode: true } });
    const supplier = await tx.party.findFirst({ where: { id: v.supplierId, businessId, kind: 'SUPPLIER' }, select: { id: true, name: true, stateCode: true } });
    if (!supplier) throw new AppError('NOT_FOUND', 'This supplier was not found.');

    // PUR-04. The same request running twice is not a duplicate bill: it ends in `idempotent`.
    const twin = !v.supplierBillNo ? null : await tx.purchase.findFirst({
      where: { businessId, supplierId: supplier.id, status: 'FINAL', supplierBillNo: { equals: v.supplierBillNo, mode: 'insensitive' }, clientRequestId: { not: v.clientRequestId } },
      select: { number: true, billDate: true, grandTotal: true },
    });
    if (twin && !v.confirmDuplicate) {
      throw new AppError('NEEDS_CONFIRM', `Bill ${v.supplierBillNo} from ${supplier.name} is already entered as ${twin.number}.`, undefined,
        { kind: 'DUPLICATE_BILL', number: twin.number, date: ymd(twin.billDate), total: paiseOf(twin.grandTotal) });
    }

    const interState = !!supplier.stateCode && supplier.stateCode !== shop.stateCode;
    v.lines.forEach((l, i) => {
      if ((l.discount ?? 0) > mulDiv(l.qty, l.price, 1000)) throw new AppError('VALIDATION', `The discount on line ${i + 1} is more than the line itself.`, { [`lines.${i}.discount`]: 'More than the line' });
    });
    const bill = calcBill({
      isGst: true, interState, pricesIncludeTax: false, roundOff: false,
      lines: v.lines.map((l) => ({ qty: l.qty, unitPrice: l.price, gstRate: l.gstRate, discount: l.discount ? { type: 'AMOUNT', value: l.discount } : null })),
    });
    const roundOff = v.billTotal === null ? 0 : v.billTotal - bill.grandTotal, grandTotal = bill.grandTotal + roundOff;
    if (Math.abs(roundOff) > 100) {
      throw new AppError('VALIDATION', `The items add up to ${rupees(bill.grandTotal)}, but the supplier's bill says ${rupees(v.billTotal!)}. Check quantities, prices and GST.`, { billTotal: 'Does not match the items' });
    }
    if (grandTotal > MAX_BILL) throw new AppError('VALIDATION', 'This bill is too large. Check quantities and prices.');
    const paid = v.payment?.amount ?? 0;
    if (paid > grandTotal) throw new AppError('VALIDATION', `You cannot pay more than the bill total of ${rupees(grandTotal)}.`, { 'payment.amount': 'More than the bill total' });

    const claimable = shop.gstRegistered && !v.gstNotClaimable;
    const lines = bill.lines.map((t, i) => {
      const l = v.lines[i]!, cost = claimable ? t.taxable : t.lineTotal;
      return { ...t, id: randomUUID(), productId: l.productId, qty: l.qty, price: l.price, gstRate: l.gstRate, cost, cost4: mulDiv(cost, 100_000, l.qty) };
    });
    const costTotal = lines.reduce((a, l) => a + l.cost, 0);
    const date = docDate(v.billDate), doc = await nextDocNumber(tx, businessId, 'PURCHASE', date), id = randomUUID();
    await tx.purchase.create({ data: {
      id, businessId, ...doc, supplierId: supplier.id, supplierBillNo: v.supplierBillNo || null, billDate: date, interState,
      taxableTotal: dbMoney(bill.taxable), cgstTotal: dbMoney(bill.cgst), sgstTotal: dbMoney(bill.sgst), igstTotal: dbMoney(bill.igst),
      roundOff: dbMoney(roundOff), grandTotal: dbMoney(grandTotal), inventoryValue: dbMoney(costTotal), clientRequestId: v.clientRequestId, createdById: actor.id,
      lines: { create: lines.map((l, i) => ({
        id: l.id, lineNo: i + 1, productId: l.productId, qty: dbQty(l.qty), unitPrice: dbMoney(l.price), discountAmount: dbMoney(l.discountAmount),
        taxableValue: dbMoney(l.taxable), gstRate: dbRate(l.gstRate), cgst: dbMoney(l.cgst), sgst: dbMoney(l.sgst), igst: dbMoney(l.igst),
        lineTotal: dbMoney(l.lineTotal), unitCost: dbCost(l.cost4), costTotal: dbMoney(l.cost),
      })) },
    } });
    // stock that never had a cost: the purchase price, else what this bill says it costs
    for (const p of products.values()) await settleCost(tx, actor, p, p.purchasePrice * 100 || lines.find((l) => l.productId === p.id && l.cost4 > 0)?.cost4);
    const { diff } = await moveStocks(tx, businessId, lines.map((l) => [products.get(l.productId)!, { type: 'PURCHASE', date, sourceKey: `PUR:${l.id}`, qty: l.qty, cost4: l.cost4, value: l.cost }]));
    await postJournal(tx, { businessId, date, source: 'PURCHASE', sourceId: id, memo: doc.number, entries: [
      { account: 'INVENTORY', amount: costTotal }, ...(claimable ? gstIn(bill) : []), { account: 'ROUND_OFF', amount: roundOff },
      { account: 'AP', partyId: supplier.id, amount: -grandTotal }, ...stockDiffPostings(diff),
    ] });
    if (v.payment && paid > 0) {
      await postPayment(tx, actor, { ...v.payment, direction: 'OUT', side: 'SUPPLIER', partyId: supplier.id, date: new Date(), clientRequestId: randomUUID(), purchaseId: id, allocations: [{ purchaseId: id, amount: paid }] });
    }
    await audit(tx, actor, 'purchase.create', 'Purchase', id, { after: { number: doc.number, supplier: supplier.name, supplierBillNo: v.supplierBillNo, total: dbMoney(grandTotal), ...(twin && { duplicateOf: twin.number }) } });
    return { id, number: doc.number };
  }));
}

/** Reads the purchase with its product and purchase rows locked, so returns, payments and cancellations queue up. */
async function lockPurchase(tx: Tx, businessId: string, id: string) {
  const ids = await tx.purchaseLine.findMany({ where: { purchaseId: id, purchase: { businessId } }, select: { productId: true } });
  if (!ids.length) throw new AppError('NOT_FOUND', 'This purchase was not found.');
  const products = await lockProducts(tx, businessId, ids.map((l) => l.productId));
  await tx.$queryRaw`SELECT id FROM "Purchase" WHERE id = ${id}::uuid FOR UPDATE`;
  const purchase = await tx.purchase.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { lineNo: 'asc' } }, _count: { select: { returns: true } } } });
  if (purchase.status === 'CANCELLED') throw new AppError('ALREADY_CANCELLED', 'This purchase is already cancelled.');
  return { purchase, products };
}

/** Taking out more than is in stock is allowed only after asking. */
function checkStock(products: Map<string, LockedProduct>, out: { productId: string; qty: number }[], confirmed: boolean) {
  const left = new Map([...products].map(([id, p]) => [id, p.stock]));
  for (const o of out) left.set(o.productId, left.get(o.productId)! - o.qty);
  const short = [...left].filter(([id, n]) => n < 0 && out.some((o) => o.productId === id)).map(([id, n]) => ({ name: products.get(id)!.name, stockAfter: n }));
  if (short.length && !confirmed) {
    throw new AppError('NEEDS_CONFIRM', `Some of these goods are already sold. Stock would go below zero: ${short.map((s) => `${s.name} (${plainQty(s.stockAfter)})`).join(', ')}.`, undefined, { kind: 'NEGATIVE_STOCK', products: short });
  }
}

export async function cancelPurchase(db: Db, actor: Actor, v: CancelPurchaseInput): Promise<{ id: string; number: string }> {
  const businessId = actor.businessId;
  return inTx(db, async (tx) => {
    const { purchase: p, products } = await lockPurchase(tx, businessId, v.id);
    if (p._count.returns) throw new AppError('CONFLICT', 'Goods from this purchase were already returned, so it cannot be cancelled. Return the remaining items instead.');
    checkStock(products, p.lines.map((l) => ({ productId: l.productId, qty: milliOf(l.qty) })), v.confirmNegative);
    await tx.purchase.update({ where: { id: p.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: actor.id, cancelReason: v.reason } });
    // reverseJournal also undoes the cost differences the purchase itself posted, but the stock did not move back by them: put them back.
    const first = await tx.stockMovement.aggregate({ where: { businessId, sourceKey: { in: p.lines.map((l) => `PUR:${l.id}`) } }, _sum: { costDiff: true } });
    const out = await moveStocks(tx, businessId, p.lines.map((l) => [products.get(l.productId)!, { type: 'PURCHASE_CANCEL', date: p.billDate, sourceKey: `PUR_CANCEL:${l.id}`, qty: -milliOf(l.qty), cost4: cost4Of(l.unitCost), value: paiseOf(l.costTotal) }]));
    const diff = paiseOf(first._sum.costDiff) + out.diff;
    await reverseJournal(tx, businessId, 'PURCHASE', p.id, { extra: stockDiffPostings(diff) });
    // Kept as credit: nothing to post. The payments stay on the supplier's balance, and a mistyped one can still be cancelled.
    const paid = paiseOf(p.amountPaid);
    if (paid > 0 && v.refund) {
      await postPayment(tx, actor, { ...v.refund, amount: paid, direction: 'IN', side: 'SUPPLIER', partyId: p.supplierId, date: new Date(), clientRequestId: randomUUID(), purchaseId: p.id, refundOf: { purchaseId: p.id } });
    }
    await audit(tx, actor, 'purchase.cancel', 'Purchase', p.id, { before: { number: p.number, total: dbMoney(paiseOf(p.grandTotal)) }, after: { reason: v.reason, moneyBack: v.refund ? dbMoney(paid) : '0.00' } });
    return { id: p.id, number: p.number };
  });
}

export async function createPurchaseReturn(db: Db, actor: Actor, v: PurchaseReturnInput): Promise<{ id: string; number: string }> {
  const businessId = actor.businessId;
  const find = (c: Db | Tx) => c.purchaseReturn.findUnique({ where: { businessId_clientRequestId: { businessId, clientRequestId: v.clientRequestId } }, select: { id: true, number: true } });
  return idempotent(() => find(db), () => inTx(db, async (tx) => {
    const { purchase: p, products } = await lockPurchase(tx, businessId, v.purchaseId);
    const done = await find(tx); // the same click, finished while this one waited for the lock
    if (done) return done;
    const lines = v.lines.map(({ lineId, qty }) => {
      const l = p.lines.find((x) => x.id === lineId);
      if (!l) throw new AppError('NOT_FOUND', 'An item is not on this purchase. Reload and try again.');
      const bought = milliOf(l.qty), returnedQty = milliOf(l.returnedQty), name = products.get(l.productId)!.name;
      if (qty > bought - returnedQty) throw new AppError('RETURN_QTY_EXCEEDED', `Only ${plainQty(bought - returnedQty)} of ${name} can still be returned.`);
      const r = calcReturnLine({ qty: bought, returnedQty, taxable: paiseOf(l.taxableValue), cgst: paiseOf(l.cgst), sgst: paiseOf(l.sgst), igst: paiseOf(l.igst), costTotal: paiseOf(l.costTotal) }, qty);
      const claimable = paiseOf(l.costTotal) === paiseOf(l.taxableValue); // PRICING_ANALYTICS_PLAN §3: cost above taxable = GST was not claimed
      return { ...r, id: randomUUID(), lineId, productId: l.productId, qty, cost4: cost4Of(l.unitCost), claimable, cost: claimable ? r.taxable : r.lineTotal };
    });
    checkStock(products, lines, v.confirmNegative);

    const sum = (f: (l: (typeof lines)[number]) => number) => lines.reduce((a, l) => a + f(l), 0);
    const tax = { cgst: sum((l) => l.cgst), sgst: sum((l) => l.sgst), igst: sum((l) => l.igst) }, costTotal = sum((l) => l.cost), value = sum((l) => l.lineTotal);
    // The last return credits exactly what is left of the bill, so the bill's round-off is returned too. The debit note shows total − value as round-off.
    const now = new Map(lines.map((l) => [l.lineId, l.qty])), last = p.lines.every((l) => milliOf(l.returnedQty) + (now.get(l.id) ?? 0) === milliOf(l.qty));
    const grand = paiseOf(p.grandTotal), returned = paiseOf(p.amountReturned), paid = paiseOf(p.amountPaid);
    const total = last ? grand - returned : Math.min(value, grand - returned), overpaid = Math.max(0, paid + returned + total - grand);

    const named = new Map((await tx.product.findMany({ where: { businessId, id: { in: lines.map((l) => l.productId) } }, select: { id: true, name: true, hsn: true, unit: true } })).map(({ id, ...x }) => [id, x]));
    const date = new Date(), doc = await nextDocNumber(tx, businessId, 'DEBIT_NOTE', date), id = randomUUID();
    await tx.purchaseReturn.create({ data: {
      id, businessId, ...doc, purchaseId: p.id, date, reason: v.reason, taxableTotal: dbMoney(sum((l) => l.taxable)),
      cgstTotal: dbMoney(tax.cgst), sgstTotal: dbMoney(tax.sgst), igstTotal: dbMoney(tax.igst), total: dbMoney(total), costTotal: dbMoney(costTotal),
      refundReceived: dbMoney(v.refund ? overpaid : 0), clientRequestId: v.clientRequestId, createdById: actor.id, printInfo: { ...(await printInfo(tx, businessId, p.supplierId)), items: Object.fromEntries(lines.map((l) => [l.lineId, named.get(l.productId)!])) },
      lines: { create: lines.map((l) => ({
        id: l.id, purchaseLineId: l.lineId, qty: dbQty(l.qty), taxableValue: dbMoney(l.taxable), cgst: dbMoney(l.cgst), sgst: dbMoney(l.sgst), igst: dbMoney(l.igst),
        lineTotal: dbMoney(l.lineTotal), unitCost: dbCost(l.cost4), costTotal: dbMoney(l.cost),
      })) },
    } });
    for (const l of lines) await tx.purchaseLine.update({ where: { id: l.lineId }, data: { returnedQty: { increment: dbQty(l.qty) } } });
    const { diff } = await moveStocks(tx, businessId, lines.map((l) => [products.get(l.productId)!, { type: 'PURCHASE_RETURN', date, sourceKey: `PRET:${l.id}`, qty: -l.qty, cost4: l.cost4, value: l.cost }]));
    await tx.purchase.update({ where: { id: p.id }, data: { amountReturned: { increment: dbMoney(total) } } });
    const claimed = (k: 'cgst' | 'sgst' | 'igst') => -sum((l) => (l.claimable ? l[k] : 0));
    await postJournal(tx, { businessId, date, source: 'PURCHASE_RETURN', sourceId: id, memo: doc.number, entries: [
      { account: 'AP', partyId: p.supplierId, amount: total }, { account: 'INVENTORY', amount: -costTotal },
      ...gstIn({ cgst: claimed('cgst'), sgst: claimed('sgst'), igst: claimed('igst') }), { account: 'ROUND_OFF', amount: value - total }, ...stockDiffPostings(diff),
    ] });
    if (overpaid > 0) {
      if (v.refund) await postPayment(tx, actor, { ...v.refund, amount: overpaid, direction: 'IN', side: 'SUPPLIER', partyId: p.supplierId, date, clientRequestId: randomUUID(), purchaseReturnId: id, refundOf: { purchaseId: p.id } });
      else await changePaid(tx, businessId, { purchaseId: p.id }, -overpaid); // off this bill; stays as credit on the supplier's balance
    }
    await audit(tx, actor, 'purchase.return', 'PurchaseReturn', id, { after: { number: doc.number, purchase: p.number, total: dbMoney(total), moneyBack: dbMoney(v.refund ? overpaid : 0), reason: v.reason } });
    return { id, number: doc.number };
  }));
}

// ── Reading ──────────────────────────────────────────────────
export type PurchaseStatus = 'CANCELLED' | 'RETURNED' | 'PAID' | 'PART' | 'DUE';
const statusOf = (p: { status: string; total: number; paid: number; returned: number }): PurchaseStatus =>
  p.status === 'CANCELLED' ? 'CANCELLED' : p.returned > 0 && p.returned >= p.total ? 'RETURNED' : p.paid + p.returned >= p.total ? 'PAID' : p.paid + p.returned > 0 ? 'PART' : 'DUE';

export interface PurchaseFilter { supplierId?: string; q?: string; from?: string; to?: string; status?: 'due' | 'paid' | 'cancelled'; page: number }
export const PURCHASE_PAGE = 25;
export async function listPurchases(db: Db, businessId: string, f: PurchaseFilter) {
  const cond = [Prisma.sql`p."businessId" = ${businessId}::uuid`];
  if (f.supplierId) cond.push(Prisma.sql`p."supplierId" = ${f.supplierId}::uuid`);
  if (f.from) cond.push(Prisma.sql`p."billDate" >= ${dayRange(f.from, f.from).gte.toISOString()}::timestamp`);
  if (f.to) cond.push(Prisma.sql`p."billDate" < ${dayRange(f.to, f.to).lt.toISOString()}::timestamp`);
  if (f.q) cond.push(Prisma.sql`(strpos(lower(p.number), lower(${f.q})) > 0 OR strpos(lower(COALESCE(p."supplierBillNo", '')), lower(${f.q})) > 0 OR strpos(lower(s.name), lower(${f.q})) > 0)`);
  if (f.status) cond.push({
    due: Prisma.sql`p.status = 'FINAL' AND p."grandTotal" > p."amountPaid" + p."amountReturned"`,
    paid: Prisma.sql`p.status = 'FINAL' AND p."grandTotal" <= p."amountPaid" + p."amountReturned"`,
    cancelled: Prisma.sql`p.status = 'CANCELLED'`,
  }[f.status]);
  const from = Prisma.sql`FROM "Purchase" p JOIN "Party" s ON s.id = p."supplierId" WHERE ${Prisma.join(cond, ' AND ')}`;
  type Row = { id: string; number: string; bill: string | null; date: Date; supplier: string; status: string; total: Prisma.Decimal; paid: Prisma.Decimal; returned: Prisma.Decimal };
  const rows = await db.$queryRaw<Row[]>`SELECT p.id, p.number, p."supplierBillNo" AS bill, p."billDate" AS date, s.name AS supplier, p.status::text AS status, p."grandTotal" AS total, p."amountPaid" AS paid, p."amountReturned" AS returned
    ${from} ORDER BY p."billDate" DESC, p."createdAt" DESC LIMIT ${PURCHASE_PAGE} OFFSET ${(f.page - 1) * PURCHASE_PAGE}`;
  const [sum] = await db.$queryRaw<{ n: bigint; total: Prisma.Decimal | null; due: Prisma.Decimal | null }[]>`SELECT COUNT(*) AS n,
    SUM(p."grandTotal" - p."amountReturned") FILTER (WHERE p.status = 'FINAL') AS total, SUM(p."grandTotal" - p."amountPaid" - p."amountReturned") FILTER (WHERE p.status = 'FINAL') AS due ${from}`;
  return {
    count: Number(sum!.n), total: paiseOf(sum!.total), due: paiseOf(sum!.due),
    rows: rows.map((r) => {
      const x = { status: r.status, total: paiseOf(r.total), paid: paiseOf(r.paid), returned: paiseOf(r.returned) };
      return { id: r.id, number: r.number, billNo: r.bill ?? '', date: r.date, supplier: r.supplier, total: x.total, due: r.status === 'FINAL' ? x.total - x.paid - x.returned : 0, status: statusOf(x) };
    }),
  };
}

export async function getPurchase(db: Db, businessId: string, id: string) {
  const p = await db.purchase.findFirst({ where: { id, businessId }, include: {
    supplier: { select: { id: true, name: true, phone: true, gstin: true } }, createdBy: { select: { name: true } }, cancelledBy: { select: { name: true } },
    lines: { orderBy: { lineNo: 'asc' }, include: { product: { select: { name: true, unit: true, stockQty: true } } } },
    returns: { orderBy: { createdAt: 'asc' } },
  } });
  if (!p) return null;
  const payments = await db.payment.findMany({
    where: { businessId, OR: [{ purchaseId: id }, { purchaseReturn: { purchaseId: id } }, { allocations: { some: { purchaseId: id } } }] },
    orderBy: { createdAt: 'asc' }, include: { allocations: { where: { purchaseId: id } } },
  });
  const m = { status: p.status as string, total: paiseOf(p.grandTotal), paid: paiseOf(p.amountPaid), returned: paiseOf(p.amountReturned) };
  return {
    ...m, id: p.id, number: p.number, billNo: p.supplierBillNo ?? '', date: p.billDate, createdAt: p.createdAt, createdBy: p.createdBy.name, interState: p.interState,
    supplier: { ...p.supplier, phone: p.supplier.phone ?? '', gstin: p.supplier.gstin ?? '' }, state: statusOf(m), due: p.status === 'FINAL' ? m.total - m.paid - m.returned : 0,
    cancelled: p.cancelledAt && { at: p.cancelledAt, by: p.cancelledBy?.name ?? '', reason: p.cancelReason ?? '' },
    taxable: paiseOf(p.taxableTotal), cgst: paiseOf(p.cgstTotal), sgst: paiseOf(p.sgstTotal), igst: paiseOf(p.igstTotal), roundOff: paiseOf(p.roundOff), cost: paiseOf(p.inventoryValue),
    lines: p.lines.map((l) => ({
      id: l.id, productId: l.productId, name: l.product.name, unit: l.product.unit, stock: milliOf(l.product.stockQty), qty: milliOf(l.qty), returnedQty: milliOf(l.returnedQty),
      price: paiseOf(l.unitPrice), discount: paiseOf(l.discountAmount), gstRate: rateOf(l.gstRate), taxable: paiseOf(l.taxableValue), cgst: paiseOf(l.cgst), sgst: paiseOf(l.sgst), igst: paiseOf(l.igst),
      total: paiseOf(l.lineTotal), unitCost4: cost4Of(l.unitCost), costTotal: paiseOf(l.costTotal),
    })),
    returns: p.returns.map((r) => ({ id: r.id, number: r.number, date: r.date, reason: r.reason, total: paiseOf(r.total), refund: paiseOf(r.refundReceived) })),
    payments: payments.map((x) => ({
      id: x.id, date: x.date, direction: x.direction, mode: x.mode, reference: x.reference ?? '', cancelled: x.status === 'CANCELLED',
      amount: x.direction === 'IN' ? paiseOf(x.amount) : x.allocations.reduce((a, y) => a + paiseOf(y.amount), 0), // only the part for this bill
    })),
  };
}
export type PurchaseDetail = NonNullable<Awaited<ReturnType<typeof getPurchase>>>;

/** Price of each product on its latest supplier bill, to prefill the next one. Never Product.purchasePrice, which is a typed starting value (P4). */
export async function lastPurchasePrices(db: Db, businessId: string): Promise<Record<string, number>> {
  const rows = await db.$queryRaw<{ id: string; price: Prisma.Decimal }[]>`
    SELECT DISTINCT ON (l."productId") l."productId" AS id, l."unitPrice" AS price FROM "PurchaseLine" l JOIN "Purchase" p ON p.id = l."purchaseId"
    WHERE p."businessId" = ${businessId}::uuid AND p.status = 'FINAL' ORDER BY l."productId", p."billDate" DESC, p."createdAt" DESC, l."lineNo" DESC`;
  return Object.fromEntries(rows.map((r) => [r.id, paiseOf(r.price)]));
}

/** What the purchase and expense forms need to know about the shop's GST. */
export const shopTax = (db: Db, businessId: string) => db.business.findUniqueOrThrow({ where: { id: businessId }, select: { gstRegistered: true, stateCode: true } });

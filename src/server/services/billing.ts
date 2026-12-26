// Sales bills: finish, hold, resume, cancel, list, detail (BIL-01…12, PRICING_ANALYTICS_PLAN §2, M9, B3, B4).
// One bill = one transaction. Lock order everywhere: products (by id) → invoice row → number series.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import type { Db, Tx } from '@/server/db';
import { AppError } from '@/server/errors';
import { can } from '@/server/auth/permissions';
import { calcBill, type Discount } from '@/lib/gst';
import { cost4Of, dbCost, dbMoney, dbQty, dbRate, milliOf, paiseOf, parsePaise, parsePercent, percent, qty as showQty, rupees } from '@/lib/money';
import { dayRange, docDate, ymd } from '@/lib/dates';
import { audit, idempotent, inTx, zDate, zId, zMode, zMoney, zQty, zReason, type Actor, type Mode, printInfo } from './core';
import { postJournal, reverseJournal } from './ledger';
import { changePaid, postPayment } from './money-in-out';
import { nextDocNumber } from './numbering';
import { imageVersion, WITH_IMAGE } from './product-image';
import { costValue, lockProducts, moveStocks, saleCost4, settleCost, soldFromStock, stockDiffPostings, type LockedProduct } from './stock';

// ── What the till sends ────────────────────────────────────────
const zDiscount = z.object({ type: z.enum(['AMOUNT', 'PERCENT']), value: z.string() }).transform((d, ctx): Discount | null => {
  const value = d.type === 'PERCENT' ? parsePercent(d.value) : parsePaise(d.value);
  if (value === null) { ctx.addIssue({ code: 'custom', message: d.type === 'PERCENT' ? 'Enter a discount from 0 to 100%' : 'Enter the discount in rupees, like 50' }); return z.NEVER; }
  return value ? { type: d.type, value } : null;
}).nullish();

export const zCart = z.object({
  clientRequestId: zId,
  heldInvoiceId: zId.nullish(),
  isGst: z.boolean(),
  partyId: zId.nullish(),
  billDiscount: zDiscount,
  lines: z.array(z.object({
    productId: zId, qty: zQty,
    price: zMoney, // the price on the screen
    gstRate: z.int().min(0).max(10_000), // the rate on the screen
    typed: z.boolean().optional(), // the user typed this price; otherwise it must equal the current (or held) price
    discount: zDiscount,
    heldLine: z.int().min(0).nullish(), // position in the held bill: its price is read from there
  })).min(1, 'Add an item first').max(300, 'One bill can have 300 lines'),
});
export const zInvoice = zCart.extend({
  date: zDate.optional(), // default: today
  payments: z.array(z.object({ mode: zMode, amount: zMoney, reference: z.string().trim().max(60).nullish() })).max(10), // cash: the money handed over
  acceptStock: z.boolean().optional(), // the user has seen the stock warning
  total: zMoney.optional(), // the total and the kind of GST on the screen, checked when sent
  interState: z.boolean().optional(),
});
export const zCancel = z.object({ id: zId, reason: zReason, refund: z.union([zMode, z.literal('CREDIT')]) });
export type CartInput = z.infer<typeof zCart>;
export type InvoiceInput = z.infer<typeof zInvoice>;
export type CancelInput = z.infer<typeof zCancel>;

/** Something is different from what the screen showed. Nothing is saved until the user has seen it (B3, B4a). */
export interface BillChange { kind: 'PRICE' | 'GST_RATE' | 'STOCK' | 'PLACE' | 'TOTAL'; line?: number; productId?: string; from: number; to: number; text: string }

export interface HeldLine { productId: string; name: string; unit: string; qty: number; price: number; gstRate: number; discount: Discount | null }
export interface HeldCart { isGst: boolean; partyId: string | null; billDiscount: Discount | null; lines: HeldLine[] }

const sameDiscount = (a?: Discount | null, b?: Discount | null) => (a?.type === b?.type && a?.value === b?.value);
const GONE = 'This held bill was already finished, changed or discarded on another till.';

async function heldCart(db: Db | Tx, businessId: string, id: string) {
  const h = await db.invoice.findFirst({ where: { id, businessId, status: 'HELD' }, select: { heldCart: true } });
  if (!h?.heldCart) throw new AppError('CONFLICT', GONE);
  return h.heldCart as unknown as HeldCart;
}

/** Prices, permissions and GST of a cart, worked out from the database. Used for finishing and for holding. */
async function checkCart(tx: Tx, actor: Actor, input: CartInput, products: Map<string, LockedProduct>) {
  const shop = await tx.business.findUniqueOrThrow({ where: { id: actor.businessId }, omit: { logo: true } }); // up to 1 MB, not needed for a bill
  const held = input.heldInvoiceId ? await heldCart(tx, actor.businessId, input.heldInvoiceId) : null;
  const party = input.partyId ? await tx.party.findFirst({ where: { id: input.partyId, businessId: actor.businessId, kind: 'CUSTOMER', active: true } }) : null;
  if (input.partyId && !party) throw new AppError('NOT_FOUND', 'This customer was not found. Choose the customer again.');

  const isGst = input.isGst && shop.gstRegistered, mayEdit = can({ role: actor.role, business: shop }, 'invoice.editPrice');
  const state = party?.stateCode ?? party?.gstin?.slice(0, 2) ?? shop.stateCode;
  const interState = isGst && state !== shop.stateCode;
  const changes: BillChange[] = [], used = new Set<number>(), heldPercent = held?.billDiscount?.type === 'PERCENT';

  if (!mayEdit && input.billDiscount) {
    if (!sameDiscount(input.billDiscount, held?.billDiscount)) throw new AppError('NOT_ALLOWED', 'You are not allowed to give a discount. Ask the admin.');
    if (heldPercent && input.lines.some((l) => l.heldLine == null)) throw new AppError('NOT_ALLOWED', 'The discount was given for the held items only. Make a separate bill for the new items.');
  }
  const lines = input.lines.map((l, i) => {
    const p = products.get(l.productId)!, h = l.heldLine == null ? undefined : held?.lines[l.heldLine];
    if (!p.active) throw new AppError('VALIDATION', `${p.name} is no longer sold. Remove it from the bill.`, undefined, { line: i, productId: p.id });
    if (l.heldLine != null && (!h || h.productId !== p.id || used.has(l.heldLine))) throw new AppError('VALIDATION', 'The held bill does not match. Open it again from Held bills.');
    if (l.heldLine != null) used.add(l.heldLine);
    const base = h ? h.price : p.salePrice, typed = !!l.typed && l.price !== base;
    if (!mayEdit) {
      if (typed) throw new AppError('NOT_ALLOWED', 'You are not allowed to change prices. Ask the admin.');
      if (l.discount && !sameDiscount(l.discount, h?.discount)) throw new AppError('NOT_ALLOWED', 'You are not allowed to give a discount. Ask the admin.');
      if (h && l.qty > h.qty && (h.price !== p.salePrice || h.discount || (heldPercent && input.billDiscount))) throw new AppError('NOT_ALLOWED', `The held price of ${p.name} is only for ${showQty(h.qty)} ${p.unit}. Add the rest as a new item.`);
    }
    const at = { line: i, productId: p.id };
    if (!typed && l.price !== base) changes.push({ kind: 'PRICE', ...at, from: l.price, to: base, text: `Price of ${p.name} changed from ${rupees(l.price)} to ${rupees(base)}` });
    if (isGst && l.gstRate !== p.gstRate) changes.push({ kind: 'GST_RATE', ...at, from: l.gstRate, to: p.gstRate, text: `GST on ${p.name} changed from ${percent(l.gstRate)} to ${percent(p.gstRate)}` });
    return { product: p, qty: l.qty, unitPrice: typed ? l.price : base, gstRate: isGst ? p.gstRate : 0, discount: l.discount ?? null, typed };
  });
  const bill = calcBill({ lines, billDiscount: input.billDiscount, roundOff: shop.roundOffEnabled, isGst, interState, pricesIncludeTax: shop.pricesIncludeTax });
  if (bill.subTotal > 100_000_000_000) throw new AppError('VALIDATION', 'This bill is too large. Check the quantities and prices.');
  return { shop, party, isGst, interState, state, lines, bill, changes };
}

async function dropHeld(tx: Tx, businessId: string, id: string | null | undefined) {
  if (id && (await tx.invoice.deleteMany({ where: { id, businessId, status: 'HELD' } })).count !== 1) throw new AppError('CONFLICT', GONE);
}

// ── Finish a bill ──────────────────────────────────────────────
export interface FinishedBill { id: string; number: string; grandTotal: number; change: number; stockWarnings: string[] }

async function finishedBill(db: Db | Tx, businessId: string, input: InvoiceInput): Promise<FinishedBill | null> {
  const i = await db.invoice.findUnique({ where: { businessId_clientRequestId: { businessId, clientRequestId: input.clientRequestId } }, select: { id: true, number: true, grandTotal: true, status: true, lines: { select: { productId: true, qty: true }, orderBy: { lineNo: 'asc' } } } });
  if (!i) return null;
  if (i.status === 'HELD') throw new AppError('CONFLICT', 'This bill is already on hold. Open it from Held bills.');
  // The answer got lost and the cart was changed before trying again: never pretend the changed bill was saved.
  const same = i.lines.length === input.lines.length && i.lines.every((l, n) => l.productId === input.lines[n]!.productId && milliOf(l.qty) === input.lines[n]!.qty) && (input.total === undefined || input.total === paiseOf(i.grandTotal));
  if (!same) throw new AppError('CONFLICT', `This bill was already saved as ${i.number} (${rupees(paiseOf(i.grandTotal))}) before you changed it. Start a new bill for anything else.`, undefined, { savedId: i.id });
  // the change given is not a column of the bill; the audit row keeps the first answer
  const log = await db.auditLog.findFirst({ where: { businessId, action: 'invoice.finalise', entityId: i.id }, select: { after: true } });
  const first = log?.after as { change?: number; stockWarnings?: string[] } | null | undefined;
  return { id: i.id, number: i.number!, grandTotal: paiseOf(i.grandTotal), change: first?.change ?? 0, stockWarnings: first?.stockWarnings ?? [] };
}

/** Saves a bill completely or not at all (AC-07). The same clientRequestId always gives the same bill (AC-06). */
export function finaliseInvoice(db: Db, actor: Actor, input: InvoiceInput): Promise<FinishedBill> {
  const today = ymd(), day = input.date ?? today, businessId = actor.businessId;
  return idempotent(() => finishedBill(db, businessId, input), () => {
    if (day > today) throw new AppError('VALIDATION', 'The bill date cannot be in the future.', { date: 'Choose today or an earlier day' });
    if (day !== today && actor.role !== 'ADMIN') throw new AppError('NOT_ALLOWED', 'Only the admin can make a bill for an earlier day.');
    return inTx(db, async (tx) => {
      const products = await lockProducts(tx, businessId, input.lines.map((l) => l.productId));
      const twin = await finishedBill(tx, businessId, input); // a double click waited for the lock above
      if (twin) return twin;
      const { shop, party, isGst, interState, state, lines, bill, changes } = await checkCart(tx, actor, input, products);
      const total = bill.grandTotal;

      const wanted = new Map<string, number>();
      for (const l of lines) wanted.set(l.product.id, (wanted.get(l.product.id) ?? 0) + l.qty);
      const short = [...wanted].map(([id, n]) => ({ p: products.get(id)!, n })).filter((x) => x.p.stock < x.n)
        .map(({ p, n }): BillChange => ({ kind: 'STOCK', productId: p.id, from: p.stock, to: n, text: `Only ${showQty(p.stock)} ${p.unit} of ${p.name} in stock, the bill has ${showQty(n)}` }));
      if (short.length && shop.negativeStock === 'BLOCK') throw new AppError('STOCK_INSUFFICIENT', `${short[0]!.text}.`, undefined, short);
      if (shop.negativeStock === 'WARN' && !input.acceptStock) changes.push(...short);
      if (input.interState !== undefined && input.interState !== interState) changes.push({ kind: 'PLACE', from: Number(input.interState), to: Number(interState), text: interState ? 'The customer is in another state: IGST applies' : 'The customer is in your state: CGST and SGST apply' });
      if (input.total !== undefined && input.total !== total && !changes.some((c) => c.kind !== 'STOCK')) changes.push({ kind: 'TOTAL', from: input.total, to: total, text: `The total is ${rupees(total)}, not ${rupees(input.total)}. The shop settings were changed` });
      if (changes.length) throw new AppError('NEEDS_CONFIRM', `${changes[0]!.text}. Nothing was saved yet.`, undefined, changes);

      // cash may be more than the bill (change is given back), other modes may not
      const paid = (cash: boolean) => input.payments.filter((p) => (p.mode === 'CASH') === cash).reduce((a, p) => a + p.amount, 0);
      const other = paid(false), cash = paid(true);
      if (other > total) throw new AppError('VALIDATION', `UPI, card and bank payments (${rupees(other)}) are more than the bill (${rupees(total)}).`);
      const change = Math.max(0, other + cash - total);
      if (other + cash < total && !party) throw new AppError('VALIDATION', `${rupees(total - other - cash)} is not paid. Choose a customer to sell on credit.`, { partyId: 'Choose a customer' });

      for (const p of products.values()) await settleCost(tx, actor, p);
      const id = randomUUID(), date = docDate(day), sum = (f: (n: number) => number) => lines.reduce((a, _, i) => a + f(i), 0);
      const lineIds = lines.map(() => randomUUID()), costs = lines.map((l) => { const unit = saleCost4(l.product); return { unit, total: costValue(l.qty, unit) }; });
      const { diff } = await moveStocks(tx, businessId, lines.map((l, i) => [l.product, { type: 'SALE', date, sourceKey: `SALE:${lineIds[i]}`, qty: -l.qty, cost4: costs[i]!.unit, value: costs[i]!.total }]));

      await dropHeld(tx, businessId, input.heldInvoiceId);
      const no = await nextDocNumber(tx, businessId, 'INVOICE', date), costTotal = sum((i) => costs[i]!.total);
      await tx.invoice.create({ data: {
        id, businessId, status: 'FINAL', number: no.number, seq: no.seq, fyCode: no.fyCode, isGst, date, partyId: party?.id ?? null,
        customerName: party?.name ?? null, customerPhone: party?.phone ?? null, customerGstin: party?.gstin ?? null, placeOfSupply: isGst ? state : null, interState,
        pricesIncludeTax: shop.pricesIncludeTax, subTotal: dbMoney(bill.subTotal), discountTotal: dbMoney(bill.discountTotal), taxableTotal: dbMoney(bill.taxable),
        cgstTotal: dbMoney(bill.cgst), sgstTotal: dbMoney(bill.sgst), igstTotal: dbMoney(bill.igst), roundOff: dbMoney(bill.roundOff), grandTotal: dbMoney(total),
        costTotal: dbMoney(costTotal), clientRequestId: input.clientRequestId, createdById: actor.id, finalisedAt: new Date(), printInfo: await printInfo(tx, businessId, party?.id),
      } });
      await tx.invoiceLine.createMany({ data: lines.map((l, i) => { const b = bill.lines[i]!; return {
        id: lineIds[i]!, invoiceId: id, lineNo: i + 1, productId: l.product.id, name: l.product.name, hsn: l.product.hsn, unit: l.product.unit, qty: dbQty(l.qty),
        unitPrice: dbMoney(l.unitPrice), discountAmount: dbMoney(b.discountAmount), billDiscountShare: dbMoney(b.billDiscountShare), taxableValue: dbMoney(b.taxable),
        gstRate: dbRate(l.gstRate), cgst: dbMoney(b.cgst), sgst: dbMoney(b.sgst), igst: dbMoney(b.igst), lineTotal: dbMoney(b.lineTotal),
        unitCost: dbCost(costs[i]!.unit), costTotal: dbMoney(costs[i]!.total),
      }; }) });
      await postJournal(tx, { businessId, date, source: 'INVOICE', sourceId: id, memo: no.number, entries: [
        { account: 'AR', partyId: party?.id, amount: total }, { account: 'SALES', amount: -bill.taxable },
        { account: 'GST_OUT_CGST', amount: -bill.cgst }, { account: 'GST_OUT_SGST', amount: -bill.sgst }, { account: 'GST_OUT_IGST', amount: -bill.igst },
        { account: 'ROUND_OFF', amount: -bill.roundOff }, { account: 'COGS', amount: costTotal }, { account: 'INVENTORY', amount: -costTotal }, ...stockDiffPostings(diff),
      ] });
      let giveBack = change;
      for (const p of input.payments) {
        const back = p.mode === 'CASH' ? Math.min(giveBack, p.amount) : 0, amount = p.amount - back;
        giveBack -= back;
        if (amount) await postPayment(tx, actor, { direction: 'IN', side: 'CUSTOMER', partyId: party?.id ?? null, date, amount, mode: p.mode, reference: p.reference, clientRequestId: randomUUID(), invoiceId: id, allocations: [{ invoiceId: id, amount }] });
      }
      const stockWarnings = short.map((s) => s.text), typed = lines.flatMap((l, i) => (l.typed ? [{ line: i + 1, name: l.product.name, price: dbMoney(l.unitPrice), usual: dbMoney(l.product.salePrice) }] : []));
      await audit(tx, actor, 'invoice.finalise', 'Invoice', id, { after: { number: no.number, total: dbMoney(total), change, stockWarnings, ...(bill.discountTotal && { discount: dbMoney(bill.discountTotal) }), ...(typed.length && { typedPrices: typed }) } });
      return { id, number: no.number, grandTotal: total, change, stockWarnings };
    });
  });
}

// ── Hold and resume (BIL-08) ───────────────────────────────────
/** Parks a bill: no number, no stock, no money. Holding a resumed bill again replaces the old one. */
export function holdBill(db: Db, actor: Actor, input: CartInput): Promise<{ id: string }> {
  const businessId = actor.businessId;
  const find = async (d: Db | Tx) => {
    const i = await d.invoice.findUnique({ where: { businessId_clientRequestId: { businessId, clientRequestId: input.clientRequestId } }, select: { id: true, status: true } });
    if (i && i.status !== 'HELD') throw new AppError('CONFLICT', 'This bill is already finished. Start a new bill.');
    return i && { id: i.id };
  };
  return idempotent(() => find(db), () => inTx(db, async (tx) => {
    const products = await lockProducts(tx, businessId, input.lines.map((l) => l.productId)), twin = await find(tx);
    if (twin) return twin;
    const { shop, party, isGst, interState, lines, bill, changes } = await checkCart(tx, actor, input, products);
    const prices = changes.filter((c) => c.kind === 'PRICE'); // GST and stock are checked when the bill is finished
    if (prices.length) throw new AppError('NEEDS_CONFIRM', `${prices[0]!.text}. Nothing was saved yet.`, undefined, prices);
    await dropHeld(tx, businessId, input.heldInvoiceId);
    const cart: HeldCart = { isGst: input.isGst, partyId: party?.id ?? null, billDiscount: input.billDiscount ?? null,
      lines: lines.map((l) => ({ productId: l.product.id, name: l.product.name, unit: l.product.unit, qty: l.qty, price: l.unitPrice, gstRate: l.product.gstRate, discount: l.discount })) };
    return tx.invoice.create({ select: { id: true }, data: {
      businessId, status: 'HELD', isGst, interState, date: new Date(), partyId: party?.id ?? null, customerName: party?.name ?? null, customerPhone: party?.phone ?? null,
      pricesIncludeTax: shop.pricesIncludeTax, grandTotal: dbMoney(bill.grandTotal), clientRequestId: input.clientRequestId, createdById: actor.id, heldCart: cart as unknown as Prisma.InputJsonValue,
    } });
  }));
}

export interface HeldBill { id: string; customer: string; items: number; total: number; by: string; at: string }
export async function listHeld(db: Db, businessId: string): Promise<HeldBill[]> {
  const rows = await db.invoice.findMany({ where: { businessId, status: 'HELD' }, orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, customerName: true, grandTotal: true, createdAt: true, heldCart: true, createdBy: { select: { name: true } } } });
  return rows.map((r) => ({ id: r.id, customer: r.customerName ?? '', items: (r.heldCart as unknown as HeldCart | null)?.lines.length ?? 0, total: paiseOf(r.grandTotal), by: r.createdBy.name, at: r.createdAt.toISOString() }));
}

/** The cart as it was held. The held bill stays until it is finished, held again or discarded. */
export async function openHeld(db: Db, businessId: string, id: string) {
  const cart = await heldCart(db, businessId, id);
  const p = cart.partyId ? await db.party.findFirst({ where: { id: cart.partyId, businessId, active: true }, select: { id: true, name: true, phone: true, gstin: true, stateCode: true } }) : null;
  return { id, cart, party: p && { id: p.id, name: p.name, phone: p.phone ?? '', gstin: p.gstin ?? '', stateCode: p.stateCode ?? '' } };
}

export const discardHeld = (db: Db, actor: Actor, id: string) => inTx(db, async (tx) => {
  await dropHeld(tx, actor.businessId, id);
  await audit(tx, actor, 'invoice.discardHeld', 'Invoice', id);
});

// ── Cancel (Admin, BIL-10) ─────────────────────────────────────
/** Locks products, then the bill, and reads the bill again under the lock: cancel, return and payment cannot cross. */
export async function lockInvoice(tx: Tx, businessId: string, id: string) {
  const ids = await tx.invoiceLine.findMany({ where: { invoiceId: id, invoice: { businessId } }, select: { productId: true } });
  const products = await lockProducts(tx, businessId, ids.map((l) => l.productId));
  await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${id}::uuid AND "businessId" = ${businessId}::uuid FOR UPDATE`;
  const invoice = await tx.invoice.findFirst({ where: { id, businessId, status: { not: 'HELD' } }, include: { lines: { orderBy: { lineNo: 'asc' } } } });
  if (!invoice) throw new AppError('NOT_FOUND', 'This bill was not found.');
  return { invoice, products };
}

/** Gives money back now, or leaves it as the customer's credit. Either way it no longer counts as paid on this bill. */
export async function giveBack(tx: Tx, actor: Actor, o: { invoiceId: string; partyId: string | null; amount: number; refund: Mode | 'CREDIT'; salesReturnId?: string }) {
  if (!o.amount) return;
  if (o.refund !== 'CREDIT') {
    await postPayment(tx, actor, { direction: 'OUT', side: 'CUSTOMER', partyId: o.partyId, date: new Date(), amount: o.amount, mode: o.refund, clientRequestId: randomUUID(), invoiceId: o.salesReturnId ? undefined : o.invoiceId, salesReturnId: o.salesReturnId, refundOf: { invoiceId: o.invoiceId } });
  } else {
    if (!o.partyId) throw new AppError('VALIDATION', 'A walk-in customer must get the money back now. Choose cash, UPI, card or bank.', { refund: 'Choose how the money is returned' });
    await changePaid(tx, actor.businessId, { invoiceId: o.invoiceId }, -o.amount);
  }
}

export async function cancelInvoice(db: Db, actor: Actor, input: CancelInput): Promise<{ id: string; number: string; refunded: number }> {
  if (!can(actor, 'invoice.cancel')) throw new AppError('NOT_ALLOWED', 'Only the admin can cancel a bill.');
  return inTx(db, async (tx) => {
    const { invoice: inv, products } = await lockInvoice(tx, actor.businessId, input.id);
    if (inv.status === 'CANCELLED') throw new AppError('ALREADY_CANCELLED', `Bill ${inv.number} is already cancelled.`);
    if (await tx.salesReturn.count({ where: { invoiceId: inv.id } })) throw new AppError('CONFLICT', `Bill ${inv.number} has a return, so it cannot be cancelled. Return the remaining items instead.`);
    await tx.invoice.update({ where: { id: inv.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: actor.id, cancelReason: input.reason } });
    // reverseJournal also undoes the stock differences posted by the sale; the stock itself never moved by them, so they go back in
    const sold = await tx.stockMovement.findMany({ where: { sourceKey: { in: inv.lines.map((l) => `SALE:${l.id}`) } }, select: { sourceKey: true, qtyAfter: true, costDiff: true } });
    const back = await moveStocks(tx, actor.businessId, inv.lines.map((l) => {
      const qty = milliOf(l.qty), after = milliOf(sold.find((m) => m.sourceKey === `SALE:${l.id}`)?.qtyAfter);
      return [products.get(l.productId)!, { type: 'SALE_CANCEL', date: inv.date, sourceKey: `SALE_CANCEL:${l.id}`, qty, cost4: cost4Of(l.unitCost), value: paiseOf(l.costTotal), fromStock: soldFromStock(after, qty, 0, qty) }];
    }));
    const diff = back.diff + sold.reduce((a, m) => a + paiseOf(m.costDiff), 0);
    await reverseJournal(tx, actor.businessId, 'INVOICE', inv.id, { date: inv.date, extra: stockDiffPostings(diff, back.opening) });
    const paid = paiseOf(inv.amountPaid);
    await giveBack(tx, actor, { invoiceId: inv.id, partyId: inv.partyId, amount: paid, refund: input.refund });
    await audit(tx, actor, 'invoice.cancel', 'Invoice', inv.id, { before: { status: 'FINAL', total: dbMoney(paiseOf(inv.grandTotal)) }, after: { number: inv.number, reason: input.reason, refund: input.refund, paid: dbMoney(paid) } });
    return { id: inv.id, number: inv.number!, refunded: input.refund === 'CREDIT' ? 0 : paid };
  });
}

// ── List and detail (BIL-11) ───────────────────────────────────
export type BillStatus = 'PAID' | 'PARTLY' | 'UNPAID' | 'CANCELLED';
export const PAGE_SIZE = 25;
const seesCost = (actor: Actor) => can(actor, 'cost.view');

interface Settled { status: string; grandTotal: Prisma.Decimal; amountPaid: Prisma.Decimal; amountReturned: Prisma.Decimal }
export const dueOf = (i: Settled) => (i.status === 'FINAL' ? paiseOf(i.grandTotal) - paiseOf(i.amountReturned) - paiseOf(i.amountPaid) : 0);
const statusOf = (i: Settled): BillStatus => (i.status === 'CANCELLED' ? 'CANCELLED' : dueOf(i) <= 0 ? 'PAID' : paiseOf(i.amountPaid) > 0 ? 'PARTLY' : 'UNPAID');

interface Costed { status: string; taxableTotal: Prisma.Decimal; costTotal: Prisma.Decimal; lines: { unitCost: Prisma.Decimal }[]; returns: { taxableTotal: Prisma.Decimal; costTotal: Prisma.Decimal }[] }
/** Profit of a bill after returns. A line without a cost has no known profit, so the bill has none either (M9a). */
function profitOf(i: Costed) {
  const net = (k: 'taxableTotal' | 'costTotal') => paiseOf(i[k]) - i.returns.reduce((a, r) => a + paiseOf(r[k]), 0);
  if (i.status === 'CANCELLED') return { profit: 0, netSales: 0, costMissing: false };
  const costMissing = i.lines.some((l) => cost4Of(l.unitCost) === 0), netSales = net('taxableTotal');
  return { profit: costMissing ? null : netSales - net('costTotal'), netSales, costMissing };
}
export interface BillProfit { profit: number | null; netSales: number; costMissing: boolean }

export interface InvoiceRow { id: string; number: string; date: string; customer: string; phone: string; total: number; due: number; returned: number; status: BillStatus; by: string; items: { id: string; name: string; image: number | null }[]; cost?: BillProfit }
export interface InvoiceFilter { q?: string; from?: string; to?: string; status?: BillStatus; page?: number }

/** Billing Staff see their own bills. A full bill number finds any bill of the shop, for returns and reprints. */
export async function listInvoices(db: Db, actor: Actor, f: InvoiceFilter): Promise<{ rows: InvoiceRow[]; total: number }> {
  const q = f.q?.trim().toLowerCase() ?? '', where = [Prisma.sql`i."businessId" = ${actor.businessId}::uuid AND i.status <> 'HELD'`];
  if (q) where.push(Prisma.sql`(strpos(lower(i.number), ${q}) > 0 OR strpos(lower(COALESCE(i."customerName", '')), ${q}) > 0 OR strpos(COALESCE(i."customerPhone", ''), ${q}) > 0)`);
  if (actor.role !== 'ADMIN') where.push(Prisma.sql`(i."createdById" = ${actor.id}::uuid OR lower(i.number) = ${q})`);
  if (f.from) where.push(Prisma.sql`i.date >= ${dayRange(f.from, f.from).gte}`);
  if (f.to) where.push(Prisma.sql`i.date < ${dayRange(f.to, f.to).lt}`);
  const due = Prisma.sql`i."grandTotal" - i."amountReturned" - i."amountPaid"`;
  if (f.status === 'CANCELLED') where.push(Prisma.sql`i.status = 'CANCELLED'`);
  else if (f.status) where.push(Prisma.sql`i.status = 'FINAL'`, f.status === 'PAID' ? Prisma.sql`${due} <= 0` : f.status === 'PARTLY' ? Prisma.sql`${due} > 0 AND i."amountPaid" > 0` : Prisma.sql`${due} > 0 AND i."amountPaid" = 0`);
  const cond = Prisma.join(where, ' AND '), page = Math.max(1, f.page ?? 1);
  const [{ n }] = await db.$queryRaw<[{ n: number }]>`SELECT count(*)::int AS n FROM "Invoice" i WHERE ${cond}`;
  const ids = await db.$queryRaw<{ id: string }[]>`SELECT i.id FROM "Invoice" i WHERE ${cond} ORDER BY i.date DESC, i.seq DESC LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`;
  const cost = seesCost(actor), found = await db.invoice.findMany({
    where: { id: { in: ids.map((x) => x.id) } },
    include: { createdBy: { select: { name: true } }, lines: { orderBy: { lineNo: 'asc' }, select: { unitCost: true, productId: true, name: true, product: { select: WITH_IMAGE } } }, returns: cost && { select: { taxableTotal: true, costTotal: true } } },
  });
  const by = new Map(found.map((i) => [i.id, i]));
  return { total: n, rows: ids.flatMap(({ id }) => { const i = by.get(id); return i ? [{
    id, number: i.number!, date: i.date.toISOString(), customer: i.customerName ?? '', phone: i.customerPhone ?? '', total: paiseOf(i.grandTotal), due: dueOf(i), returned: paiseOf(i.amountReturned),
    status: statusOf(i), by: i.createdBy.name, items: i.lines.map((l) => ({ id: l.productId, name: l.name, image: imageVersion(l.product) })), ...(cost && { cost: profitOf(i as unknown as Costed) }),
  }] : []; }) };
}

export type InvoiceDetail = NonNullable<Awaited<ReturnType<typeof getInvoice>>>;
export async function getInvoice(db: Db, actor: Actor, id: string) {
  if (!zId.safeParse(id).success) return null;
  const i = await db.invoice.findFirst({
    where: { id, businessId: actor.businessId, status: { not: 'HELD' } },
    include: {
      createdBy: { select: { name: true } }, cancelledBy: { select: { name: true } }, lines: { orderBy: { lineNo: 'asc' } },
      returns: { orderBy: { seq: 'asc' }, include: { createdBy: { select: { name: true } }, lines: { select: { invoiceLineId: true, qty: true } }, refunds: { select: { mode: true } } } },
    },
  });
  if (!i) return null;
  const payments = await db.payment.findMany({
    where: { businessId: actor.businessId, OR: [{ invoiceId: id }, { allocations: { some: { invoiceId: id } } }, { salesReturn: { invoiceId: id } }] },
    orderBy: { createdAt: 'asc' }, include: { allocations: { where: { invoiceId: id }, select: { amount: true } } },
  });
  const cost = seesCost(actor), m = (k: 'subTotal' | 'discountTotal' | 'taxableTotal' | 'cgstTotal' | 'sgstTotal' | 'igstTotal' | 'roundOff' | 'grandTotal' | 'amountPaid' | 'amountReturned') => paiseOf(i[k]);
  return {
    id, number: i.number!, date: i.date.toISOString(), status: statusOf(i), isGst: i.isGst, interState: i.interState, pricesIncludeTax: i.pricesIncludeTax,
    partyId: i.partyId, customer: i.customerName ?? '', phone: i.customerPhone ?? '', gstin: i.customerGstin ?? '', by: i.createdBy.name,
    cancelled: i.cancelledAt && { at: i.cancelledAt.toISOString(), by: i.cancelledBy?.name ?? '', reason: i.cancelReason ?? '' },
    subTotal: m('subTotal'), discount: m('discountTotal'), taxable: m('taxableTotal'), cgst: m('cgstTotal'), sgst: m('sgstTotal'), igst: m('igstTotal'), roundOff: m('roundOff'),
    total: m('grandTotal'), paid: m('amountPaid'), returned: m('amountReturned'), due: dueOf(i),
    lines: i.lines.map((l) => ({
      id: l.id, name: l.name, hsn: l.hsn ?? '', unit: l.unit, qty: milliOf(l.qty), price: paiseOf(l.unitPrice), gstRate: paiseOf(l.gstRate), discount: paiseOf(l.discountAmount) + paiseOf(l.billDiscountShare),
      taxable: paiseOf(l.taxableValue), cgst: paiseOf(l.cgst), sgst: paiseOf(l.sgst), igst: paiseOf(l.igst), total: paiseOf(l.lineTotal), returnedQty: milliOf(l.returnedQty),
    })),
    payments: payments.map((p) => ({
      id: p.id, date: p.date.toISOString(), direction: p.direction, mode: p.mode, reference: p.reference ?? '', cancelled: p.status === 'CANCELLED',
      amount: p.allocations.length ? p.allocations.reduce((a, x) => a + paiseOf(x.amount), 0) : paiseOf(p.amount), // a later payment may cover several bills
    })),
    returns: i.returns.map((r) => ({
      id: r.id, number: r.number, date: r.date.toISOString(), reason: r.reason, total: paiseOf(r.total), refunded: paiseOf(r.refundedAmount), refundMode: r.refunds[0]?.mode ?? null, by: r.createdBy.name,
      lines: r.lines.map((l) => ({ invoiceLineId: l.invoiceLineId, qty: milliOf(l.qty) })),
    })),
    ...(cost && { cost: profitOf(i) }),
  };
}

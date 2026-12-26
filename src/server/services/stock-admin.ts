// Stock adjustments (STK-03, Admin) and the stock history of a product (STK-04).
import type { AdjustmentReason, MovementType } from '@/generated/prisma/enums';
import type { Db } from '@/server/db';
import { AppError } from '@/server/errors';
import { can, type PermissionSubject } from '@/server/auth/permissions';
import { cost4Of, dbCost, dbQty, milliOf, paiseOf, qty as qtyText } from '@/lib/money';
import { audit, idempotent, inTx, type Actor } from './core';
import { postJournal } from './ledger';
import { lockProducts, moveStock, saleCost4, settleCost, stockDiffPostings, VALUED } from './stock';

export interface AdjustInput {
  productId: string; reason: AdjustmentReason;
  qty: number; // DAMAGED, LOST: goes out · FOUND: comes in · COUNT_CORRECTION: what was counted
  shown: number; // the stock on the screen: a count against older stock would be wrong
  note: string; clientRequestId: string;
}

/** Out at average cost, in at average cost (else purchase price). Average cost itself does not change. */
export async function adjustStock(db: Db, actor: Actor, i: AdjustInput): Promise<{ id: string; stock: number }> {
  const find = async () => {
    const a = await db.stockAdjustment.findUnique({ where: { businessId_clientRequestId: { businessId: actor.businessId, clientRequestId: i.clientRequestId } }, select: { id: true, product: { select: { stockQty: true } } } });
    return a && { id: a.id, stock: milliOf(a.product.stockQty) };
  };
  return idempotent(find, () => inTx(db, async (tx) => {
    const p = (await lockProducts(tx, actor.businessId, [i.productId])).get(i.productId)!, was = p.stock, count = i.reason === 'COUNT_CORRECTION';
    if (count && was !== i.shown) throw new AppError('CONFLICT', `Stock changed from ${qtyText(i.shown)} to ${qtyText(was)} ${p.unit} meanwhile. Close this window, count again and save.`);
    const change = count ? i.qty - was : i.reason === 'FOUND' ? i.qty : -i.qty;
    if (change === 0) throw new AppError('VALIDATION', count ? 'The count matches the stock. There is nothing to change.' : 'Enter a quantity above zero.', { qty: count ? 'Same as the stock now' : 'Enter a quantity above zero' });
    if (!count && change < 0 && -change > was) throw new AppError('STOCK_INSUFFICIENT', `Only ${qtyText(was)} ${p.unit} in stock. If that is wrong, use “Count correction”.`, { qty: `Only ${qtyText(was)} ${p.unit} in stock` });
    await settleCost(tx, actor, p);
    const date = new Date(), cost4 = saleCost4(p);
    if (change > 0 && !cost4) throw new AppError('VALIDATION', `Enter a purchase price for ${p.name} first (Products, Edit). Stock without a cost makes the profit look too high.`);
    const a = await tx.stockAdjustment.create({ data: { businessId: actor.businessId, productId: p.id, date, qtyChange: dbQty(change), reason: i.reason, note: i.note || null, unitCost: dbCost(cost4), clientRequestId: i.clientRequestId, createdById: actor.id } });
    const { value, diff } = await moveStock(tx, actor.businessId, p, { type: 'ADJUSTMENT', date, sourceKey: `ADJ:${a.id}`, qty: change, cost4 });
    await postJournal(tx, { businessId: actor.businessId, date, source: 'STOCK_ADJUSTMENT', sourceId: a.id, entries: [{ account: 'INVENTORY', amount: value }, { account: 'STOCK_ADJ', amount: -value }, ...stockDiffPostings(diff)] });
    await audit(tx, actor, 'stock.adjust', 'Product', p.id, { before: { name: p.name, stock: dbQty(was) }, after: { name: p.name, stock: dbQty(p.stock), change: dbQty(change), reason: i.reason, note: i.note } });
    return { id: a.id, stock: p.stock };
  }));
}

export const REASONS: Record<AdjustmentReason, string> = { DAMAGED: 'Damaged', LOST: 'Lost', FOUND: 'Found', COUNT_CORRECTION: 'Count correction' };
const TYPES: Record<MovementType, string> = {
  OPENING: 'Opening stock', SALE: 'Sale', SALE_RETURN: 'Sales return', SALE_CANCEL: 'Sale cancelled', PURCHASE: 'Purchase', PURCHASE_RETURN: 'Purchase return',
  PURCHASE_CANCEL: 'Purchase cancelled', ADJUSTMENT: 'Adjustment',
};
export interface HistoryRow { id: string; date: string; type: string; doc: { number: string; href: string | null } | null; note: string; qty: number; balance: number; cost?: { unit4: number; value: number } }

/** Newest first. Value and unit cost only with cost.view; links to purchases only for people who may open them. */
export async function stockHistory(db: Db, user: PermissionSubject & { businessId: string }, productId: string, page: number, pageSize: number) {
  const where = { businessId: user.businessId, productId }, total = await db.stockMovement.count({ where });
  const at = Math.min(Math.max(1, page), Math.max(1, Math.ceil(total / pageSize)));
  const rows = await db.stockMovement.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (at - 1) * pageSize, take: pageSize });
  const lineIds = (...types: MovementType[]) => ({ id: { in: rows.filter((r) => types.includes(r.type)).map((r) => r.sourceKey.split(':')[1]!) } });
  const doc = { select: { id: true, number: true } };
  const [sales, returns, buys, buyReturns, adjustments] = await Promise.all([
    db.invoiceLine.findMany({ where: { ...lineIds('SALE', 'SALE_CANCEL'), invoice: { businessId: user.businessId } }, select: { id: true, invoice: doc } }),
    db.salesReturnLine.findMany({ where: { ...lineIds('SALE_RETURN'), salesReturn: { businessId: user.businessId } }, select: { id: true, salesReturn: doc } }),
    db.purchaseLine.findMany({ where: { ...lineIds('PURCHASE', 'PURCHASE_CANCEL'), purchase: { businessId: user.businessId } }, select: { id: true, purchase: doc } }),
    db.purchaseReturnLine.findMany({ where: { ...lineIds('PURCHASE_RETURN'), purchaseReturn: { businessId: user.businessId } }, select: { id: true, purchaseReturn: doc } }),
    db.stockAdjustment.findMany({ where: { ...lineIds('ADJUSTMENT'), businessId: user.businessId }, select: { id: true, reason: true, note: true } }),
  ]);
  const buyer = can(user, 'purchase.manage'), docs = new Map<string, NonNullable<HistoryRow['doc']>>(), put = (id: string, d: { id: string; number: string | null }, path: string, open = true) => docs.set(id, { number: d.number ?? '', href: open ? `${path}/${d.id}` : null });
  sales.forEach((l) => put(l.id, l.invoice, '/invoices')); returns.forEach((l) => put(l.id, l.salesReturn, '/print/credit-note'));
  buys.forEach((l) => put(l.id, l.purchase, '/purchases', buyer)); buyReturns.forEach((l) => put(l.id, l.purchaseReturn, '/print/debit-note', buyer));
  const notes = new Map(adjustments.map((a) => [a.id, [REASONS[a.reason], a.note].filter(Boolean).join(': ')])), withCost = can(user, 'cost.view');
  return {
    total, page: at,
    rows: rows.map((r): HistoryRow => {
      const key = r.sourceKey.split(':')[1]!;
      return { id: r.id, date: r.date.toISOString(), type: r.sourceKey.startsWith(VALUED) ? 'Cost added to stock' : TYPES[r.type], doc: docs.get(key) ?? null, note: notes.get(key) ?? '', qty: milliOf(r.qtyChange), balance: milliOf(r.qtyAfter), ...(withCost && { cost: { unit4: cost4Of(r.unitCost), value: paiseOf(r.valueChange) } }) };
    }),
  };
}

// The only place stock changes (D-021, D-023). Append a movement and update the cached quantity and average cost together, on a
// locked product row. Rules: TECHNICAL_ARCHITECTURE §6. Units: src/lib/money.ts.
import { randomUUID } from 'node:crypto';
import type { Product } from '@/generated/prisma/client';
import type { MovementType } from '@/generated/prisma/enums';
import type { Tx } from '@/server/db';
import { AppError } from '@/server/errors';
import { cost4Of, dbCost, dbMoney, dbQty, milliOf, mulDiv, paiseOf } from '@/lib/money';
import { audit, type Actor } from './core';
import { postJournal, type Posting } from './ledger';

export interface LockedProduct { id: string; name: string; unit: string; active: boolean; hsn: string | null; gstRate: number; salePrice: number; purchasePrice: number; stock: number; avg4: number }

/** Locks product rows in id order (no deadlocks) and returns them. Throws when one is not in this shop. */
export async function lockProducts(tx: Tx, businessId: string, ids: string[]): Promise<Map<string, LockedProduct>> {
  const unique = [...new Set(ids)].sort();
  const rows = await tx.$queryRaw<Product[]>`SELECT * FROM "Product" WHERE "businessId" = ${businessId}::uuid AND id = ANY(${unique}::uuid[]) ORDER BY id FOR UPDATE`;
  if (rows.length !== unique.length) throw new AppError('NOT_FOUND', 'A product was not found. Reload and try again.');
  return new Map(rows.map((p) => [p.id, {
    id: p.id, name: p.name, unit: p.unit, active: p.active, hsn: p.hsn, gstRate: paiseOf(p.gstRate), salePrice: paiseOf(p.salePrice),
    purchasePrice: paiseOf(p.purchasePrice), stock: milliOf(p.stockQty), avg4: cost4Of(p.avgCost),
  }]));
}

/** Cost of selling one unit now: average, else purchase price, else 0 = "Cost missing" (M9, M9a). */
export const saleCost4 = (p: Pick<LockedProduct, 'avg4' | 'purchasePrice'>) => (p.avg4 > 0 ? p.avg4 : p.purchasePrice * 100);
/** qty × cost → paise. */
export const costValue = (milli: number, cost4: number) => mulDiv(milli, cost4, 100_000);

export interface MovementInput {
  type: MovementType; date: Date; sourceKey: string;
  qty: number; // + in, − out (thousandths)
  cost4: number; // unit cost used
  value?: number; // exact value of the movement in paise, always positive (line cost total); default qty × cost4
  fromStock?: number; // a cost-missing sale coming back: how much of qty it had taken from stock, see soldFromStock
}
const setsAverage = (t: MovementType) => t !== 'SALE' && t !== 'ADJUSTMENT';

/** Works out one movement on a locked product and updates `p` in place. Returns the row to save and paise to post:
 *  value = signed change booked by the document; diff = signed remainder that goes to STOCK_ADJ, opening = the part that goes to
 *  OPENING_EQUITY (see stockDiffPostings). */
function applyMove(p: LockedProduct, m: MovementInput) {
  const before = costValue(p.stock, p.avg4), after = p.stock + m.qty;
  let avg = p.avg4;
  // A sale whose cost was missing comes back with an unknown cost, not ₹0: keep the average (D-028). A free purchase is a real ₹0.
  const unknownCost = m.cost4 === 0 && p.avg4 > 0 && (m.type === 'SALE_RETURN' || m.type === 'SALE_CANCEL');
  // What it had taken from stock without a cost gets its value now, like that stock would have (settleCost): not a gain.
  const opening = unknownCost ? costValue(m.fromStock ?? 0, p.avg4) : 0;
  const size = opening || (m.value ?? costValue(Math.abs(m.qty), m.cost4)), value = m.qty < 0 ? -size : size;
  if (m.qty > 0 && !unknownCost && (setsAverage(m.type) || p.avg4 === 0)) {
    avg = p.stock <= 0 ? m.cost4 : newAverage(p, value, after);
  } else if (m.qty < 0 && setsAverage(m.type) && after > 0) { // purchase return or cancellation takes out its own cost
    const a = newAverage(p, value, after);
    if (a >= 0) avg = a;
  }
  // Sold before any stock was entered, at the purchase price (M9): the stock owed carries that cost, so the profit stays in the month of the sale.
  if (m.type === 'SALE' && p.avg4 === 0 && after < 0) avg = m.cost4;
  p.stock = after; p.avg4 = avg;
  const diff = costValue(after, avg) - before - value;
  return { value, diff, opening, row: {
    productId: p.id, type: m.type, date: m.date, sourceKey: m.sourceKey, qtyChange: dbQty(m.qty), unitCost: dbCost(opening ? p.avg4 : m.cost4),
    valueChange: dbMoney(value), qtyAfter: dbQty(after), avgCostAfter: dbCost(avg), costDiff: dbMoney(diff),
  } };
}
/** Posts the movements of a document in order, in two statements however many lines it has: a hosted database adds its delay to each one.
 *  Returns the totals to post. */
export async function moveStocks(tx: Tx, businessId: string, moves: [LockedProduct, MovementInput][]) {
  if (!moves.length) return { value: 0, diff: 0, opening: 0 };
  const done = moves.map(([p, m]) => applyMove(p, m)), now = Date.now(), sum = (k: 'value' | 'diff' | 'opening') => done.reduce((a, d) => a + d[k], 0);
  await tx.stockMovement.createMany({ data: done.map((d, i) => ({ businessId, ...d.row, createdAt: new Date(now + i) })) }); // +i: the history keeps the order of the lines
  const bought = new Map(moves.filter(([, m]) => m.type === 'PURCHASE').map(([p, m]) => [p.id, dbCost(m.cost4)])), products = [...new Set(moves.map(([p]) => p))];
  await tx.$executeRaw`UPDATE "Product" p SET "stockQty" = x.qty, "avgCost" = x.avg, "lastPurchaseCost" = COALESCE(x.last, p."lastPurchaseCost"), "updatedAt" = ${new Date(now).toISOString()}::timestamp
    FROM unnest(${products.map((p) => p.id)}::uuid[], ${products.map((p) => dbQty(p.stock))}::numeric[], ${products.map((p) => dbCost(p.avg4))}::numeric[], ${products.map((p) => bought.get(p.id) ?? null)}::numeric[]) AS x(id, qty, avg, last)
    WHERE p.id = x.id AND p."businessId" = ${businessId}::uuid`;
  return { value: sum('value'), diff: sum('diff'), opening: sum('opening') };
}
export const moveStock = (tx: Tx, businessId: string, p: LockedProduct, m: MovementInput) => moveStocks(tx, businessId, [[p, m]]);
/** (stock × average + value) ÷ new stock, 4 decimals. */
function newAverage(p: LockedProduct, value: number, after: number) {
  const n = BigInt(p.stock) * BigInt(p.avg4) + BigInt(value) * 100_000n, d = BigInt(after);
  return Number((n < 0n ? 2n * n - d : 2n * n + d) / (2n * d));
}

/** Journal entries for the differences, so INVENTORY always equals Σ stock × average cost. */
export const stockDiffPostings = (diff: number, opening = 0): Posting[] => [
  ...(diff ? [{ account: 'INVENTORY', amount: diff }, { account: 'STOCK_ADJ', amount: -diff }] satisfies Posting[] : []),
  ...(opening ? [{ account: 'INVENTORY', amount: opening }, { account: 'OPENING_EQUITY', amount: -opening }] satisfies Posting[] : []),
];

/** Of `qty` coming back from a sale line, how much had been in stock when it was sold. What was sold below zero comes back first. */
export function soldFromStock(saleQtyAfter: number, sold: number, returned: number, qty: number) {
  const short = Math.min(sold, Math.max(0, -saleQtyAfter));
  return qty - (Math.min(short, returned + qty) - Math.min(short, returned));
}

/** Opening stock of products added in this transaction, at their purchase price. In two statements: an import has 2,000 of them.
 *  Returns its value in paise. */
export async function openStock(tx: Tx, businessId: string, products: { id: string; stock: number; purchase: number }[], date: Date) {
  const rows = products.filter((p) => p.stock > 0).map((p) => ({ id: p.id, qty: dbQty(p.stock), cost: dbCost(p.purchase * 100), value: costValue(p.stock, p.purchase * 100) }));
  if (!rows.length) return 0;
  await tx.stockMovement.createMany({ data: rows.map((r) => ({
    businessId, productId: r.id, type: 'OPENING' as const, date, sourceKey: `OPEN:${r.id}`, qtyChange: r.qty, unitCost: r.cost, valueChange: dbMoney(r.value), qtyAfter: r.qty, avgCostAfter: r.cost,
  })) });
  const n = await tx.$executeRaw`UPDATE "Product" p SET "stockQty" = x.qty, "avgCost" = x.cost, "updatedAt" = now()
    FROM unnest(${rows.map((r) => r.id)}::uuid[], ${rows.map((r) => r.qty)}::numeric[], ${rows.map((r) => r.cost)}::numeric[]) AS x(id, qty, cost)
    WHERE p.id = x.id AND p."businessId" = ${businessId}::uuid AND p."stockQty" = 0 AND p."avgCost" = 0`;
  if (n !== rows.length) throw new Error('opening stock is only for new products');
  return rows.reduce((a, r) => a + r.value, 0);
}

// ── Stock without a cost ───────────────────────────────────────
/** How much of the stock on hand came in without a known cost. Goods bought at ₹0 are really free and do not count. */
async function uncostedQty(tx: Tx, productId: string) {
  const rest = await tx.stockMovement.findMany({ where: { productId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { type: true, qtyChange: true, qtyAfter: true, unitCost: true, avgCostAfter: true } });
  let stock = 0, uncosted = 0, sold = 0, soldUncosted = 0;
  while (rest.length) {
    // two movements in one millisecond: take the one that follows on from the quantity so far
    const [m] = rest.splice(Math.max(0, rest.findIndex((x) => milliOf(x.qtyAfter) - milliOf(x.qtyChange) === stock)), 1);
    const qty = milliOf(m!.qtyChange), before = stock, was = uncosted, type = m!.type;
    stock = milliOf(m!.qtyAfter);
    if (cost4Of(m!.avgCostAfter) > 0 || stock <= 0) uncosted = 0;
    else if (qty < 0) uncosted = type === 'PURCHASE_RETURN' || type === 'PURCHASE_CANCEL' ? Math.min(uncosted, stock) : mulDiv(uncosted, stock, before);
    else if (type !== 'PURCHASE' && cost4Of(m!.unitCost) === 0) { // sold goods come back as the mix they went out
      const back = type === 'SALE_RETURN' || type === 'SALE_CANCEL';
      uncosted = Math.min(stock, uncosted + (back && sold ? mulDiv(qty, soldUncosted, sold) : qty));
    }
    if (type === 'SALE' && cost4Of(m!.unitCost) === 0) { sold -= qty; soldUncosted += Math.min(-qty, was - uncosted + Math.max(0, -stock)); }
  }
  return uncosted;
}

/** The first time a cost is known for stock that came in without one, that stock is valued at it against OPENING_EQUITY, never against
 *  profit. Past sales keep their stored cost and flag (M9c). Call on a locked product before its cost is used; usually does nothing. */
export async function settleCost(tx: Tx, actor: Pick<Actor, 'id' | 'businessId'>, p: LockedProduct, cost4 = p.purchasePrice * 100) {
  if (p.stock <= 0 || p.avg4 > 0 || cost4 <= 0) return;
  const qty = await uncostedQty(tx, p.id), value = costValue(qty, cost4), avg = newAverage(p, value, p.stock);
  if (!avg) return;
  const id = randomUUID(), date = new Date(), diff = costValue(p.stock, avg) - value, businessId = actor.businessId;
  p.avg4 = avg;
  await tx.stockMovement.create({ data: {
    businessId, productId: p.id, type: 'OPENING', date, sourceKey: `${VALUED}${id}`, qtyChange: 0, unitCost: dbCost(cost4), valueChange: dbMoney(value),
    qtyAfter: dbQty(p.stock), avgCostAfter: dbCost(avg), costDiff: dbMoney(diff),
  } });
  await tx.product.update({ where: { id: p.id }, data: { avgCost: dbCost(avg) } });
  await postJournal(tx, { businessId, date, source: 'OPENING_STOCK', sourceId: id, memo: `Cost added: ${p.name}`, entries: stockDiffPostings(diff, value) });
  await audit(tx, actor, 'stock.value', 'Product', p.id, { before: { name: p.name, averageCost: dbCost(0) }, after: { name: p.name, averageCost: dbCost(avg), quantity: dbQty(qty), unitCost: dbCost(cost4), value: dbMoney(value) } });
}
/** sourceKey of the movement that only adds a value (quantity 0). */
export const VALUED = 'VALUE:';

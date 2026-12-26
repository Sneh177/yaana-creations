// Lean product and party lookups shared by billing, purchases and pickers. No cost fields here, so both roles may receive them (D-028).
import type { Db } from '@/server/db';
import { milliOf, paiseOf } from '@/lib/money';
import { partyBalances } from './ledger';
import { imageVersion, WITH_IMAGE } from './product-image';

export interface SellableProduct { id: string; name: string; barcode: string; sku: string; unit: string; hsn: string; gstRate: number; price: number; mrp: number | null; stock: number; image: number | null }
/** Every active product, for instant scanning in the browser. The server checks price and stock again when the bill is saved. */
export async function sellableProducts(db: Db, businessId: string): Promise<SellableProduct[]> {
  const rows = await db.product.findMany({
    where: { businessId, active: true }, orderBy: { name: 'asc' },
    select: { id: true, name: true, barcode: true, sku: true, unit: true, hsn: true, gstRate: true, salePrice: true, mrp: true, stockQty: true, ...WITH_IMAGE },
  });
  return rows.map((p) => ({ id: p.id, name: p.name, barcode: p.barcode ?? '', sku: p.sku ?? '', unit: p.unit, hsn: p.hsn ?? '', gstRate: paiseOf(p.gstRate), price: paiseOf(p.salePrice), mrp: p.mrp ? paiseOf(p.mrp) : null, stock: milliOf(p.stockQty), image: imageVersion(p) }));
}

export interface PartyHit { id: string; name: string; phone: string; gstin: string; stateCode: string; balance: number }
export async function searchParties(db: Db, businessId: string, kind: 'CUSTOMER' | 'SUPPLIER', text: string, take = 20): Promise<PartyHit[]> {
  const t = text.trim();
  const rows = await db.party.findMany({
    where: { businessId, kind, active: true, ...(t && { OR: [{ name: { contains: t, mode: 'insensitive' } }, { phone: { contains: t } }] }) },
    orderBy: { name: 'asc' }, take, select: { id: true, name: true, phone: true, gstin: true, stateCode: true },
  });
  const bal = await partyBalances(db, businessId, kind, rows.map((r) => r.id));
  return rows.map((r) => ({ id: r.id, name: r.name, phone: r.phone ?? '', gstin: r.gstin ?? '', stateCode: r.stateCode ?? '', balance: bal.get(r.id) ?? 0 }));
}

/** Proof that cached figures match history (AC-09, AC-10). Empty = all good. Used by tests and the Admin self-check. */
export async function reconcile(db: Db, businessId: string): Promise<string[]> {
  const out: string[] = [];
  const stock = await db.$queryRaw<{ name: string }[]>`
    SELECT p.name FROM "Product" p LEFT JOIN "StockMovement" m ON m."productId" = p.id WHERE p."businessId" = ${businessId}::uuid
    GROUP BY p.id HAVING p."stockQty" <> COALESCE(SUM(m."qtyChange"), 0)`;
  for (const s of stock) out.push(`stock of ${s.name} differs from its movements`);
  const products = await db.product.findMany({ where: { businessId }, select: { stockQty: true, avgCost: true } });
  const value = products.reduce((a, p) => a + Math.sign(milliOf(p.stockQty)) * paiseOf(p.stockQty.abs().mul(p.avgCost).toDecimalPlaces(2, 4)), 0);
  const inv = await db.ledgerEntry.aggregate({ where: { account: { businessId, code: 'INVENTORY' } }, _sum: { debit: true, credit: true } });
  const ledger = paiseOf(inv._sum.debit) - paiseOf(inv._sum.credit);
  if (ledger !== value) out.push(`stock value ${value} paise differs from the ledger ${ledger}`);
  const all = await db.ledgerEntry.aggregate({ where: { journal: { businessId } }, _sum: { debit: true, credit: true } });
  if (paiseOf(all._sum.debit) !== paiseOf(all._sum.credit)) out.push('ledger does not balance');
  const paid = await db.$queryRaw<{ number: string }[]>`
    SELECT i.number FROM "Invoice" i WHERE i."businessId" = ${businessId}::uuid AND i.status = 'FINAL' AND (i."amountPaid" < 0 OR i."amountPaid" + i."amountReturned" > i."grandTotal")`;
  for (const i of paid) out.push(`bill ${i.number} is settled for more than its total`);
  return out;
}

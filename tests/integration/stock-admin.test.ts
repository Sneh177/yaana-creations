// Stock adjustments and stock history on the real database.
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { can } from '@/server/auth/permissions';
import type { Actor } from '@/server/services/core';
import { reconcile } from '@/server/services/catalog';
import { createProduct, updateProduct } from '@/server/services/products';
import { adjustStock, stockHistory, type AdjustInput } from '@/server/services/stock-admin';
import { EMPTY } from '@/app/(app)/products/_lib/rules';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const db = testDb(); let b = '', admin: Actor, p = '';
const raw = { ...EMPTY, name: 'Kurta', price: '500', purchase: '80', stock: '10' };
const adjust = (reason: AdjustInput['reason'], qty: number, o: Partial<AdjustInput> = {}) => adjustStock(db, admin, { productId: p, reason, qty: qty * 1000, shown: 0, note: '', clientRequestId: uuid(), ...o });
const loss = async () => { const s = await db.ledgerEntry.aggregate({ where: { account: { code: 'STOCK_ADJ' } }, _sum: { debit: true, credit: true } }); return Number(s._sum.debit) - Number(s._sum.credit); };
beforeEach(async () => {
  await wipe(db); b = (await makeBusiness(db)).id; p = uuid();
  admin = { id: (await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN')).id, businessId: b, role: 'ADMIN' };
  await createProduct(db, admin, { id: p, raw, active: true });
});
afterAll(() => db.$disconnect());

it('damaged and found: stock, average cost, ledger and audit', async () => {
  expect((await adjust('DAMAGED', 3, { note: 'Torn' })).stock).toBe(7000); expect(await loss()).toBe(240);
  expect((await adjust('FOUND', 1)).stock).toBe(8000); expect(await loss()).toBe(160);
  expect(Number((await db.product.findUniqueOrThrow({ where: { id: p } })).avgCost)).toBe(80);
  expect(await db.auditLog.count({ where: { action: 'stock.adjust' } })).toBe(2); expect(await reconcile(db, b)).toEqual([]);
});
it('a count sets the stock, also to zero; an outdated screen is refused', async () => {
  await expect(adjust('COUNT_CORRECTION', 8, { shown: 9000 })).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(adjust('COUNT_CORRECTION', 10, { shown: 10_000 })).rejects.toThrow('nothing to change');
  expect((await adjust('COUNT_CORRECTION', 0, { shown: 10_000 })).stock).toBe(0); expect(await loss()).toBe(800); expect(await reconcile(db, b)).toEqual([]);
});
it('refuses more than there is, or nothing, and saves nothing', async () => {
  await expect(adjust('LOST', 11)).rejects.toMatchObject({ code: 'STOCK_INSUFFICIENT' }); await expect(adjust('FOUND', 0)).rejects.toMatchObject({ code: 'VALIDATION' });
  expect([await db.stockAdjustment.count(), await db.stockMovement.count()]).toEqual([0, 1]);
});
it('double submit changes the stock once', async () => {
  const clientRequestId = uuid(), [x, y] = await Promise.all([adjust('LOST', 1, { clientRequestId }), adjust('LOST', 1, { clientRequestId })]);
  expect(x.id).toBe(y.id); expect(Number((await db.product.findUniqueOrThrow({ where: { id: p } })).stockQty)).toBe(9);
});
it('without an average cost the purchase price is used, and the ledger still matches the stock', async () => {
  const q = uuid(), none = { ...raw, name: 'No cost', purchase: '', stock: '' }; await createProduct(db, admin, { id: q, raw: none, active: true });
  await expect(adjust('FOUND', 1, { productId: q })).rejects.toMatchObject({ code: 'VALIDATION' }); await expect(adjust('COUNT_CORRECTION', 4, { productId: q })).rejects.toThrow('purchase price');
  expect(await db.stockMovement.count({ where: { productId: q } })).toBe(0);
  await updateProduct(db, admin, { id: q, raw: { ...none, purchase: '50' }, active: true }); await adjust('FOUND', 5, { productId: q });
  await adjust('DAMAGED', 2, { productId: q }); expect(await reconcile(db, b)).toEqual([]);
  await adjust('FOUND', 1, { productId: q }); expect(await reconcile(db, b)).toEqual([]);
});
it('history: newest first, paged, value only for people who may see cost, own shop only', async () => {
  await adjust('DAMAGED', 3, { note: 'Torn' });
  const h = await stockHistory(db, admin, p, 1, 50);
  expect(h.rows).toMatchObject([{ type: 'Adjustment', note: 'Damaged: Torn', qty: -3000, balance: 7000, cost: { unit4: 800_000, value: -24_000 } }, { type: 'Opening stock', qty: 10_000, balance: 10_000 }]);
  expect(await stockHistory(db, admin, p, 2, 1)).toMatchObject({ total: 2, page: 2, rows: [{ type: 'Opening stock' }] });
  expect(JSON.stringify(await stockHistory(db, { ...admin, role: 'STAFF' }, p, 1, 50))).not.toMatch(/cost|value/);
  expect((await stockHistory(db, { ...admin, businessId: (await makeBusiness(db)).id }, p, 1, 50)).total).toBe(0);
  expect(can({ role: 'STAFF' }, 'stock.adjust')).toBe(false); // AC-16
});

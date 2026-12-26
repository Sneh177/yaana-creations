// Speed that must not get lost again: a hosted database adds its delay to every statement, so a document may not send more statements for more lines.
import { randomUUID as uuid } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { ymd } from '@/lib/dates';
import { cancelInvoice } from '@/server/services/billing';
import { reconcile } from '@/server/services/catalog';
import type { Actor } from '@/server/services/core';
import { createPurchase } from '@/server/services/purchases';
import { runReport } from '@/server/services/reports';
import { stockHistory } from '@/server/services/stock-admin';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';
import { kit, type TestProduct } from './billing-kit';

const db = testDb(), k = kit(db);
let admin: Actor, items: TestProduct[];
beforeEach(async () => {
  await wipe(db);
  const b = (await makeBusiness(db)).id;
  admin = { id: (await makeUser(db, b, 'boss', 'pw-123456', 'ADMIN')).id, businessId: b, role: 'ADMIN' };
  k.use(admin); items = [];
  for (let i = 0; i < 12; i++) items.push(await k.product({ price: 100, stock: 50, cost: 60 }));
});
afterAll(() => db.$disconnect());

async function statements(fn: () => Promise<unknown>) {
  const spy = vi.spyOn(pg.Client.prototype, 'query');
  try { await fn(); return spy.mock.calls.length; } finally { spy.mockRestore(); }
}

it('sends as many statements for 12 lines as for one: bill, cancellation, purchase', async () => {
  await k.sell(items[0]!); // the first document of a year also creates the number series
  let one = '', many = '';
  const a = await statements(async () => { one = (await k.bill([k.line(items[0]!)])).id; }), b = await statements(async () => { many = (await k.bill(items.map((p) => k.line(p)))).id; });
  expect(a).toBeGreaterThan(5); expect(b).toBe(a); expect(a).toBeLessThanOrEqual(29);
  const cancel = (id: string) => statements(() => cancelInvoice(db, admin, { id, reason: 'wrong', refund: 'CASH' }));
  expect(await cancel(many)).toBe(await cancel(one));

  const supplierId = (await db.party.create({ data: { businessId: admin.businessId, kind: 'SUPPLIER', name: 'S' } })).id;
  const buy = (list: TestProduct[]) => statements(() => createPurchase(db, admin, { clientRequestId: uuid(), supplierId, supplierBillNo: '', billDate: ymd(), gstNotClaimable: false, billTotal: null, confirmDuplicate: true, payment: null, lines: list.map((p) => ({ productId: p.id, qty: 3000, price: 7000, discount: null, gstRate: 0 })) }));
  await buy([items[0]!]);
  expect(await buy(items)).toBe(await buy([items[0]!]));
  expect(await reconcile(db, admin.businessId)).toEqual([]);
});

it('keeps the running stock right when a product is on a bill twice', async () => {
  const p = items[0]!;
  await k.bill([k.line(p, 2), k.line(p, 3), k.line(items[1]!), k.line(p, 4)]);
  const h = await stockHistory(db, admin, p.id, 1, 10);
  expect(h.rows.map((r) => [r.qty, r.balance])).toEqual([[-4000, 41_000], [-3000, 45_000], [-2000, 48_000], [50_000, 50_000]]);
  expect((await db.product.findUniqueOrThrow({ where: { id: p.id } })).stockQty.toNumber()).toBe(41);
  expect(await reconcile(db, admin.businessId)).toEqual([]);
});

it('shows best sellers page by page, with totals and ranks of the whole list', async () => {
  const more = await Promise.all(Array.from({ length: 48 }, () => k.product({ price: 100, stock: 5, cost: 60 })));
  await k.bill([...items, ...more].map((p, i) => k.line(p, i === 0 ? 2 : 1)));
  const range = { from: `${ymd().slice(0, 7)}-01`, to: ymd() }, all = async (page: number | null) => (await runReport(db, admin, 'best-sellers', { range, page })).tables.at(-1)!;
  const [first, second, whole] = [await all(1), await all(2), await all(null)];
  expect([first.rows.length, second.rows.length, whole.rows.length, first.count, second.count]).toEqual([50, 10, 60, 60, 60]);
  expect([...first.rows, ...second.rows]).toEqual(whole.rows); expect(second.foot).toEqual(whole.foot);
  expect(whole.rows.slice(0, 3).map((r) => r.cells.rank)).toEqual(['1', '2', '2']);
});

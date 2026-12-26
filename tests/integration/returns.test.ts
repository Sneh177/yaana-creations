// Sales returns: exact credit, limits, refunds, races (RET-01…04; T12, T13, T15, T20, T32, AC-12a, AC-12c).
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest';
import { cancelInvoice, getInvoice } from '@/server/services/billing';
import { createSalesReturn, type SalesReturnInput } from '@/server/services/returns';
import { inTx, type Actor } from '@/server/services/core';
import { lockProducts, moveStock } from '@/server/services/stock';
import { reconcile } from '@/server/services/catalog';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';
import { kit, moneyAccounts, partyBalances, postJournal, stockDiffPostings } from './billing-kit';

const db = testDb(), k = kit(db); let b = '', admin: Actor;
beforeEach(async () => {
  await wipe(db); b = (await makeBusiness(db)).id; await db.business.update({ where: { id: b }, data: { gstRegistered: true, pricesIncludeTax: false } });
  admin = { id: (await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN')).id, businessId: b, role: 'ADMIN' }; k.use(admin);
});
afterEach(async () => expect(await reconcile(db, b)).toEqual([]));
afterAll(() => db.$disconnect());

const code = (p: Promise<unknown>) => p.then(() => 'OK', (e) => (e as { code?: string }).code ?? String(e));
/** Returns qty of each line, in line order (0 = not this one). */
async function back(id: string, qty: number[], o: Partial<SalesReturnInput> = {}) {
  const ls = await db.invoiceLine.findMany({ where: { invoiceId: id }, orderBy: { lineNo: 'asc' } });
  return createSalesReturn(db, admin, { clientRequestId: uuid(), invoiceId: id, reason: 'wrong size', refund: 'CASH', lines: ls.flatMap((l, i) => (qty[i] ? [{ invoiceLineId: l.id, qty: qty[i]! * 1000 }] : [])), ...o });
}
const cash = async () => (await moneyAccounts(db, b)).find((a) => a.code === 'CASH')!.balance;

it('T13: one by one adds up to the original', async () => {
  const p = await k.product({ price: 33.33, gst: 18, stock: 9, cost: 20 }), x = await k.bill([{ ...k.line(p, 3), price: 3334, typed: true, discount: { type: 'AMOUNT', value: 2 } }]);
  expect(await getInvoice(db, admin, x.id)).toMatchObject({ taxable: 10_000, cgst: 900 });
  for (let i = 0; i < 3; i++) await back(x.id, [1]);
  const ls = await db.salesReturnLine.findMany({ orderBy: { salesReturn: { seq: 'asc' } } });
  expect(ls.map((l) => [l.taxableValue, l.cgst, l.costTotal].map(Number))).toEqual([[33.33, 3, 20], [33.34, 3, 20], [33.33, 3, 20]]);
  expect(await code(back(x.id, [1]))).toBe('RETURN_QTY_EXCEEDED');
  expect([await cash(), await k.account('AR'), await k.account('ROUND_OFF'), await k.account('GST_OUT_CGST')]).toEqual([0, 0, 0, 0]);
});
it('T32: a full return credits exactly what was charged, round-off included', async () => {
  const p = await k.product({ price: 99.99, gst: 18, stock: 9, cost: 50 }), x = await k.sell(p, { qty: 3 }); expect(await back(x.id, [3])).toMatchObject({ total: 35_400, refunded: 35_400 });
  expect(Number((await db.salesReturn.findFirstOrThrow()).roundOff)).toBe(0.03); expect(await getInvoice(db, admin, x.id)).toMatchObject({ paid: 0, returned: 35_400, due: 0 });
});
it('a total rounded down never credits more than was charged', async () => {
  const a = await k.product({ price: 100.1, stock: 5, cost: 50 }), c = await k.product({ price: 0.3, stock: 5, cost: 0.1 }), x = await k.bill([k.line(a), k.line(c)]); expect(x.grandTotal).toBe(10_000);
  expect((await back(x.id, [1])).total).toBe(10_000); expect((await back(x.id, [0, 1])).total).toBe(0); expect(await cash()).toBe(0);
});
it('AC-12a, T12: stock and cost come back at the cost of the sale', async () => {
  const p = await k.product({ price: 100, stock: 20, cost: 60 }), x = await k.sell(p, { qty: 5 }); await back(x.id, [2]);
  expect((await getInvoice(db, admin, x.id))!.cost).toMatchObject({ profit: 12_000, netSales: 30_000 }); expect([await k.account('SALES_RETURN'), await k.account('COGS')]).toEqual([20_000, 18_000]);
  expect(await db.product.findFirstOrThrow()).toMatchObject({}); expect(Number((await db.product.findFirstOrThrow()).stockQty)).toBe(17);
});
it('a credit customer: the due falls first, only the rest is refunded or kept as credit', async () => {
  const p = await k.product({ price: 100, stock: 20, cost: 60 }), c = await k.customer({}), x = await k.sell(p, { qty: 3, partyId: c, payments: [{ mode: 'CASH', amount: 15_000 }] });
  expect(await back(x.id, [1])).toMatchObject({ total: 10_000, refunded: 0 }); expect((await partyBalances(db, b, 'CUSTOMER')).get(c)).toBe(5000);
  expect(await back(x.id, [1], { refund: 'UPI' })).toMatchObject({ total: 10_000, refunded: 5000 }); expect((await partyBalances(db, b, 'CUSTOMER')).get(c)).toBe(0);
  expect(await back(x.id, [1], { refund: 'CREDIT' })).toMatchObject({ refunded: 0 }); expect((await partyBalances(db, b, 'CUSTOMER')).get(c)).toBe(-10_000); expect(await getInvoice(db, admin, x.id)).toMatchObject({ paid: 0, due: 0 });
});
it('a walk-in gets the money now; a refused return saves nothing', async () => {
  const p = await k.product({ price: 100, stock: 20, cost: 60 }), x = await k.sell(p, { qty: 2 }), before = await db.stockMovement.count();
  expect(await code(back(x.id, [1], { refund: 'CREDIT' }))).toBe('VALIDATION'); expect(await code(back(x.id, [1], { lines: [{ invoiceLineId: uuid(), qty: 1000 }] }))).toBe('NOT_FOUND');
  expect([await db.salesReturn.count(), await db.stockMovement.count(), await db.numberSeries.count({ where: { type: 'CREDIT_NOTE' } })]).toEqual([0, before, 0]);
});
it('AC-12c: a double click makes one return; two tills cannot return the same piece twice', async () => {
  const p = await k.product({ price: 100, stock: 20, cost: 60 }), x = await k.sell(p, { qty: 2 }), clientRequestId = uuid(), r = await Promise.all([1, 2, 3].map(() => back(x.id, [1], { clientRequestId })));
  expect(new Set(r.map((y) => y.id)).size).toBe(1); expect((await Promise.all([1, 2, 3].map(() => code(back(x.id, [1]))))).sort()).toEqual(['OK', 'RETURN_QTY_EXCEEDED', 'RETURN_QTY_EXCEEDED']); expect(await db.salesReturn.count()).toBe(2);
});
it('T15: return and cancel never both succeed', async () => {
  const p = await k.product({ price: 100, stock: 50, cost: 60 }), cancel = (id: string) => cancelInvoice(db, admin, { id, reason: 'wrong bill', refund: 'CASH' });
  const x = await k.sell(p); await back(x.id, [1]); expect(await code(cancel(x.id))).toBe('CONFLICT');
  for (let i = 0; i < 6; i++) { const y = await k.sell(p, { qty: 2 }), r = await Promise.all(i % 2 ? [code(cancel(y.id)), code(back(y.id, [1]))] : [code(back(y.id, [1])), code(cancel(y.id))]); expect(r.filter((c) => c === 'OK')).toHaveLength(1); }
});
it('an item sold without a known cost comes back without lowering the average cost', async () => {
  const p = await k.product({ price: 100 }), x = await k.sell(p, { acceptStock: true }), y = await k.sell(p, { acceptStock: true });
  await inTx(db, async (tx) => {
    const q = (await lockProducts(tx, b, [p.id])).get(p.id)!, id = uuid(), r = await moveStock(tx, b, q, { type: 'PURCHASE', date: new Date(), sourceKey: `PUR:${id}`, qty: 10_000, cost4: 500_000 });
    await postJournal(tx, { businessId: b, date: new Date(), source: 'PURCHASE', sourceId: id, entries: [{ account: 'INVENTORY', amount: r.value }, { account: 'AP', amount: -r.value }, ...stockDiffPostings(r.diff)] });
  });
  const now = async () => { const q = await db.product.findFirstOrThrow(); return [Number(q.stockQty), Number(q.avgCost)]; };
  await back(x.id, [1]); expect(await now()).toEqual([9, 50]);
  await cancelInvoice(db, admin, { id: y.id, reason: 'wrong bill', refund: 'CASH' }); expect(await now()).toEqual([10, 50]);
});

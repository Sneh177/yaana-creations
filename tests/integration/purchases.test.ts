// Purchases, cancellation, returns to the supplier (PUR-01..06, RET-03; T11, T12, T17, T29, T33). Real database, real triggers.
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { inTx, type Actor } from '@/server/services/core';
import { reconcile } from '@/server/services/catalog';
import { moneyAccounts, partyBalances, postJournal } from '@/server/services/ledger';
import { lockProducts, moveStock, saleCost4, stockDiffPostings } from '@/server/services/stock';
import { cancelPayment, makePayment } from '@/server/services/payments';
import { cancelPurchase, createPurchase, createPurchaseReturn, getPurchase, lastPurchasePrices, listPurchases, purchaseReturnSchema, purchaseSchema } from '@/server/services/purchases';
import { paiseOf } from '@/lib/money';
import { addDays, ymd } from '@/lib/dates';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const db = testDb(); let b = '', actor: Actor, p = '', q = '', s = '';
beforeEach(async () => {
  await wipe(db); b = (await makeBusiness(db)).id;
  actor = { id: (await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN')).id, businessId: b, role: 'ADMIN' };
  [p, q] = await Promise.all(['Kurta', 'Saree'].map(async (name) => (await db.product.create({ data: { businessId: b, name, salePrice: 118, purchasePrice: 11 } })).id)) as [string, string];
  s = (await db.party.create({ data: { businessId: b, kind: 'SUPPLIER', name: 'Mills', stateCode: '24' } })).id;
});
afterAll(() => db.$disconnect());

type In = z.input<typeof purchaseSchema>;
const line = (productId: string, qty: string, price: string, gstRate = '0', discount = '') => ({ productId, qty, price, gstRate, discount });
const input = (o: Partial<In> = {}) => purchaseSchema.parse({ clientRequestId: uuid(), supplierId: s, supplierBillNo: '', billDate: ymd(), gstNotClaimable: false, billTotal: '', lines: [line(p, '10', '80', '18')], payment: null, confirmDuplicate: false, ...o });
const buy = (o: Partial<In> = {}) => createPurchase(db, actor, input(o));
const cash = (amount: string) => ({ mode: 'CASH' as const, reference: '', amount }), how = { mode: 'CASH' as const, reference: '' };
const back = async (purchaseId: string, qty: string, o: Partial<z.input<typeof purchaseReturnSchema>> = {}, at = 0) =>
  createPurchaseReturn(db, actor, purchaseReturnSchema.parse({ clientRequestId: uuid(), purchaseId, reason: 'torn', refund: null, confirmNegative: false, lines: [{ lineId: (await getPurchase(db, b, purchaseId))!.lines[at]!.id, qty }], ...o }));
const cancel = (id: string, o = {}) => cancelPurchase(db, actor, { id, reason: 'wrong bill', refund: null, confirmNegative: false, ...o });
const stock = async (id = p) => { const x = await db.product.findUniqueOrThrow({ where: { id } }); return [Number(x.stockQty), Number(x.avgCost)]; };
const owed = async () => (await partyBalances(db, b, 'SUPPLIER')).get(s) || 0;
const acc = async (code: string) => { const x = await db.ledgerEntry.aggregate({ where: { account: { businessId: b, code } }, _sum: { debit: true, credit: true } }); return paiseOf(x._sum.debit) - paiseOf(x._sum.credit); };
const gstShop = () => db.business.update({ where: { id: b }, data: { gstRegistered: true } });
/** Stock sold, without the billing service. */
const sell = (qty: number) => inTx(db, async (tx) => {
  const x = (await lockProducts(tx, b, [p])).get(p)!, id = uuid(), m = await moveStock(tx, b, x, { type: 'SALE', date: new Date(), sourceKey: `SALE:${id}`, qty: -qty * 1000, cost4: saleCost4(x) });
  await postJournal(tx, { businessId: b, date: new Date(), source: 'INVOICE', sourceId: id, entries: [{ account: 'INVENTORY', amount: m.value }, { account: 'COGS', amount: -m.value }, ...stockDiffPostings(m.diff)] });
});
const ok = async () => expect(await reconcile(db, b)).toEqual([]);
const nothing = async () => { expect([await db.purchase.count(), await db.stockMovement.count(), await db.journal.count(), await db.payment.count(), await db.numberSeries.count(), await db.auditLog.count()]).toEqual([0, 0, 0, 0, 0, 0]); };

describe('purchase entry', () => {
  it('T11, T12: average 60, then 80 more; last cost moves, the typed purchase price does not', async () => {
    await buy({ lines: [line(p, '10', '50')] }); await buy({ lines: [line(p, '10', '70')] }); expect(await stock()).toEqual([20, 60]);
    await buy({ lines: [line(p, '10', '80')] }); expect(await stock()).toEqual([30, 66.6667]);
    const x = await db.product.findUniqueOrThrow({ where: { id: p } }); expect([Number(x.lastPurchaseCost), Number(x.purchasePrice)]).toEqual([80, 11]);
    expect(await lastPurchasePrices(db, b)).toEqual({ [p]: 8000 }); await ok();
  });
  it('T17: a shop without GST carries the GST in the cost', async () => {
    await buy(); expect(await stock()).toEqual([10, 94.4]); expect(await owed()).toBe(94_400); expect(await acc('GST_IN_CGST')).toBe(0); await ok();
  });
  it('T33: registered shop, normal and ticked "cannot be claimed back"', async () => {
    await gstShop(); await buy(); await buy({ gstNotClaimable: true, lines: [line(q, '10', '80', '18')] });
    expect(await stock(p)).toEqual([10, 80]); expect(await stock(q)).toEqual([10, 94.4]);
    expect(await acc('GST_IN_CGST') + await acc('GST_IN_SGST')).toBe(14_400); await ok();
  });
  it('another state gives IGST; discount and round-off match the supplier bill; more than ₹1 off is refused', async () => {
    await gstShop(); await db.party.update({ where: { id: s }, data: { stateCode: '27' } });
    const lines = [line(p, '3', '33.33', '5', '0.49')]; // 99.99 − 0.49 = 99.50 + 4.98 = 104.48
    await expect(buy({ lines, billTotal: '106' })).rejects.toMatchObject({ code: 'VALIDATION' }); await nothing();
    const x = (await getPurchase(db, b, (await buy({ lines, billTotal: '105' })).id))!;
    expect([x.taxable, x.igst, x.cgst, x.roundOff, x.total, x.lines[0]!.discount]).toEqual([9950, 498, 0, 52, 10_500, 49]);
    expect(await acc('ROUND_OFF')).toBe(52); expect(await owed()).toBe(10_500); await ok();
  });
  it('part payment now; paying more than the bill, a future date or a too large discount saves nothing', async () => {
    await expect(buy({ payment: cash('944.01') })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(buy({ billDate: addDays(ymd(), 1) })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(buy({ lines: [line(p, '1', '10', '0', '10.01')] })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(buy({ lines: [line(p, '1', '10'), line(uuid(), '1', '10')] })).rejects.toMatchObject({ code: 'NOT_FOUND' }); await nothing();
    const { id } = await buy({ payment: cash('300') });
    expect(await getPurchase(db, b, id)).toMatchObject({ paid: 30_000, due: 64_400, state: 'PART' }); expect(await owed()).toBe(64_400);
    expect((await moneyAccounts(db, b))[0]!.balance).toBe(-30_000); await ok();
  });
  it('a payment that fails at the very end takes everything back', async () => {
    await expect(buy({ payment: { ...cash('300'), mode: 'UPI', accountId: uuid() } })).rejects.toMatchObject({ code: 'VALIDATION' });
    expect([await db.purchase.count(), await db.purchaseLine.count(), await db.stockMovement.count(), await db.journal.count(), await db.payment.count(), await db.numberSeries.count()]).toEqual([0, 0, 0, 0, 0, 0]); expect(await stock()).toEqual([0, 0]);
  });
  it('same supplier and bill number asks once, then is allowed; a cancelled one does not count', async () => {
    const { id } = await buy({ supplierBillNo: 'A-1' });
    await expect(buy({ supplierBillNo: 'a-1 ' })).rejects.toMatchObject({ code: 'NEEDS_CONFIRM', details: { kind: 'DUPLICATE_BILL' } }); expect(await db.purchase.count()).toBe(1);
    const again = await buy({ supplierBillNo: 'a-1', confirmDuplicate: true }); await cancel(id); await cancel(again.id); await buy({ supplierBillNo: 'A-1' }); await ok();
  });
  it('double submit in parallel gives one purchase, also with a bill number and payment', async () => {
    const v = input({ supplierBillNo: 'B-7', payment: cash('944') }), r = await Promise.all(Array.from({ length: 5 }, () => createPurchase(db, actor, v)));
    expect(new Set(r.map((x) => x.id)).size).toBe(1); expect(await db.purchase.count()).toBe(1); expect(await db.payment.count()).toBe(1); expect(await stock()).toEqual([10, 94.4]);
    expect((await buy()).number).toMatch(/0002$/); await ok();
  });
  it('purchases in parallel on the same products, in opposite order: no deadlock, no lost stock', async () => {
    await Promise.all(Array.from({ length: 8 }, (_, i) => buy({ lines: i % 2 ? [line(p, '1', '10'), line(q, '1', '10')] : [line(q, '1', '10'), line(p, '1', '10')] })));
    expect([await stock(p), await stock(q)]).toEqual([[8, 10], [8, 10]]); await ok();
  });
});

describe('cancel', () => {
  it('stock goes out at its own cost, the bill leaves its own date, money comes back today', async () => {
    const day = addDays(ymd(), -40); await buy({ lines: [line(p, '10', '50')] });
    const { id } = await buy({ billDate: day, lines: [line(p, '10', '70')], payment: cash('200') });
    await cancel(id, { refund: how }); expect(await stock()).toEqual([10, 50]); expect(await owed()).toBe(50_000);
    const js = await db.journal.findMany({ where: { source: 'PURCHASE', sourceId: id } }); expect(js.map((j) => ymd(j.date))).toEqual([day, day]);
    const refund = await db.payment.findFirstOrThrow({ where: { direction: 'IN' } }); expect(ymd(refund.date)).toBe(ymd());
    expect((await moneyAccounts(db, b))[0]!.balance).toBe(0);
    await expect(cancel(id)).rejects.toMatchObject({ code: 'ALREADY_CANCELLED' }); await ok();
  });
  it('money kept as credit; goods already sold need a yes, and nothing is saved before it', async () => {
    const { id } = await buy({ payment: cash('944') }); await sell(4);
    await expect(cancel(id)).rejects.toMatchObject({ code: 'NEEDS_CONFIRM', details: { kind: 'NEGATIVE_STOCK' } }); expect((await getPurchase(db, b, id))!.status).toBe('FINAL'); await ok();
    await cancel(id, { confirmNegative: true }); expect((await stock())[0]).toBe(-4); expect(await owed()).toBe(-94_400); expect(await db.payment.count()).toBe(1); await ok();
  });
  it('a purchase that filled stock sold below zero: its cost difference is not undone twice', async () => {
    await db.product.update({ where: { id: p }, data: { purchasePrice: 50 } }); await sell(2); const { id } = await buy({ lines: [line(p, '10', '70')] }); await ok();
    await cancel(id, { confirmNegative: true }); expect((await stock())[0]).toBe(-2); await ok();
    const c = await buy({ lines: [line(p, '3', '33.33'), line(p, '7', '12.35')] }); await sell(1); await cancel(c.id, { confirmNegative: true }); expect((await stock())[0]).toBe(-3); await ok();
  });
  it('two cancellations at once: one wins', async () => {
    const { id } = await buy({ payment: cash('944') }), r = await Promise.allSettled([cancel(id, { refund: how }), cancel(id, { refund: how })]);
    expect(r.filter((x) => x.status === 'fulfilled').length).toBe(1); expect(await db.payment.count({ where: { direction: 'IN' } })).toBe(1); await ok();
  });
  it('a later payment to the supplier stays as credit and can still be cancelled', async () => {
    const { id } = await buy(); const pay = await makePayment(db, actor, { clientRequestId: uuid(), partyId: s, date: ymd(), amount: 50_000, mode: 'CASH', reference: '', allocations: null });
    await cancel(id); expect(await owed()).toBe(-50_000); await cancelPayment(db, actor, { id: pay.id, reason: 'typed twice' }); expect(await owed()).toBe(0); await ok();
  });
});

describe('return to supplier', () => {
  it('part returns add up to the whole bill, round-off included; then no cancel and no more returns', async () => {
    await gstShop(); const { id } = await buy({ lines: [line(p, '3', '33.33', '5')], billTotal: '104' }); // 99.99 + 2×2.50 = 104.99
    for (let i = 0; i < 3; i++) await back(id, '1');
    const x = (await getPurchase(db, b, id))!; expect([x.returned, x.due, x.state]).toEqual([10_400, 0, 'RETURNED']);
    expect(await owed()).toBe(0); for (const c of ['GST_IN_CGST', 'GST_IN_SGST', 'ROUND_OFF', 'INVENTORY']) expect(await acc(c), c).toBe(0);
    await expect(back(id, '0.001')).rejects.toMatchObject({ code: 'RETURN_QTY_EXCEEDED' }); await expect(cancel(id)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await db.purchaseReturn.findMany({ orderBy: { seq: 'asc' } })).map((r) => r.number.slice(-4))).toEqual(['0001', '0002', '0003']); await ok();
  });
  it('odd paise with GST in the cost still balance in part returns', async () => {
    const { id } = await buy({ gstNotClaimable: true, lines: [line(p, '7', '3.33', '12'), line(q, '3', '9.99', '5')] });
    for (const n of ['2', '3', '2']) await back(id, n); await back(id, '1', {}, 1); await back(id, '2', {}, 1);
    expect(await owed()).toBe(0); expect(await acc('INVENTORY')).toBe(0); await ok();
  });
  it('unpaid bill: only the balance drops. Paid bill: refund, or credit', async () => {
    const a = await buy(); await back(a.id, '4', { refund: how }); expect(await owed()).toBe(56_640); expect(await db.payment.count()).toBe(0);
    const paid = await buy({ payment: cash('944') }); await back(paid.id, '5', { refund: how }); await back(paid.id, '5');
    const x = (await getPurchase(db, b, paid.id))!; expect([x.paid, x.returned, x.due]).toEqual([0, 94_400, 0]); expect(x.returns.map((r) => r.refund)).toEqual([47_200, 0]);
    expect(await owed()).toBe(56_640 - 47_200); expect((await moneyAccounts(db, b))[0]!.balance).toBe(-47_200); await ok();
  });
  it('two returns at once cannot take more than was bought; a double click makes one', async () => {
    const { id } = await buy(), r = await Promise.allSettled([back(id, '6'), back(id, '6')]); expect(r.filter((x) => x.status === 'fulfilled').length).toBe(1);
    const v = purchaseReturnSchema.parse({ clientRequestId: uuid(), purchaseId: id, reason: 'torn', refund: null, confirmNegative: false, lines: [{ lineId: (await getPurchase(db, b, id))!.lines[0]!.id, qty: '3' }] });
    expect(new Set((await Promise.all([1, 2, 3].map(() => createPurchaseReturn(db, actor, v)))).map((x) => x.id)).size).toBe(1); expect(await stock()).toEqual([1, 94.4]); await ok();
  });
  it('goods already sold: asks first, saves nothing, then allows it', async () => {
    const { id } = await buy(); await sell(8); await expect(back(id, '3')).rejects.toMatchObject({ code: 'NEEDS_CONFIRM' });
    expect(await db.purchaseReturn.count()).toBe(0); expect(await owed()).toBe(94_400);
    await back(id, '3', { confirmNegative: true }); expect((await stock())[0]).toBe(-1); expect(await owed()).toBe(66_080); await ok();
  });
});

it('T29: another shop sees and touches nothing', async () => {
  const { id } = await buy(), o = await makeBusiness(db), other: Actor = { ...actor, businessId: o.id };
  expect(await getPurchase(db, o.id, id)).toBeNull(); expect((await listPurchases(db, o.id, { page: 1 })).count).toBe(0); expect(await lastPurchasePrices(db, o.id)).toEqual({});
  await expect(cancelPurchase(db, other, { id, reason: 'not mine', refund: null, confirmNegative: true })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(createPurchase(db, other, input())).rejects.toMatchObject({ code: 'NOT_FOUND' }); await ok();
});
it('list: search, status and date filters with totals', async () => {
  await buy({ supplierBillNo: 'XY_9', payment: cash('944') }); await buy({ billDate: '2026-05-01' }); await cancel((await buy()).id);
  const n = async (f: object) => { const r = await listPurchases(db, b, { page: 1, ...f }); return [r.count, r.total, r.due]; };
  expect(await n({})).toEqual([3, 188_800, 94_400]); expect(await n({ status: 'due' })).toEqual([1, 94_400, 94_400]); expect(await n({ status: 'paid', q: 'xy_' })).toEqual([1, 94_400, 0]);
  expect(await n({ status: 'cancelled' })).toEqual([1, 0, 0]); expect(await n({ from: '2026-05-01', to: '2026-05-01', supplierId: s, q: 'mill' })).toEqual([1, 94_400, 94_400]); expect(await n({ q: '%' })).toEqual([0, 0, 0]);
});

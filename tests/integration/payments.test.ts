// Money in and out, outstanding lists (PAY-01..05; T27, T29). Real database, real triggers.
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inTx, type Actor } from '@/server/services/core';
import { reconcile } from '@/server/services/catalog';
import { moneyAccounts, partyBalances, postJournal } from '@/server/services/ledger';
import { cancelPayment, listPayments, makePayment, outstanding, partyDues, paymentSchema, receivePayment } from '@/server/services/payments';
import { createPurchase, purchaseSchema } from '@/server/services/purchases';
import { can } from '@/server/auth/permissions';
import { dbMoney, paiseOf } from '@/lib/money';
import { addDays, docDate, ymd } from '@/lib/dates';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const db = testDb(); let b = '', admin: Actor, staff: Actor, c = '', s = '', p = '', seq = 0;
beforeEach(async () => {
  await wipe(db); b = (await makeBusiness(db)).id; seq = 0;
  admin = { id: (await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN')).id, businessId: b, role: 'ADMIN' }; staff = { id: (await makeUser(db, b, 'till', 'right-pass-1')).id, businessId: b, role: 'STAFF' };
  c = (await db.party.create({ data: { businessId: b, kind: 'CUSTOMER', name: 'Asha' } })).id; s = (await db.party.create({ data: { businessId: b, kind: 'SUPPLIER', name: 'Mills' } })).id;
  p = (await db.product.create({ data: { businessId: b, name: 'Kurta', salePrice: 100 } })).id;
});
afterAll(() => db.$disconnect());

/** A credit bill, without the billing service. */
const bill = (total: number, daysAgo = 0, party = c) => inTx(db, async (tx) => {
  const date = docDate(addDays(ymd(), -daysAgo)), n = ++seq;
  const x = await tx.invoice.create({ data: { businessId: b, status: 'FINAL', number: `INV/${n}`, seq: n, fyCode: '2627', isGst: false, date, partyId: party, pricesIncludeTax: true, grandTotal: dbMoney(total), clientRequestId: uuid(), createdById: admin.id } });
  await postJournal(tx, { businessId: b, date, source: 'INVOICE', sourceId: x.id, entries: [{ account: 'AR', partyId: party, amount: total }, { account: 'SALES', amount: -total }] });
  return x.id;
});
const opening = (party: string, amount: number) => inTx(db, (tx) => postJournal(tx, { businessId: b, date: new Date(), source: 'OPENING_BALANCE', sourceId: party, entries: [{ account: 'AR', partyId: party, amount }, { account: 'OPENING_EQUITY', amount: -amount }] }));
const pay = (amount: string, allocations: { billId: string; amount: string }[] | null = null, o = {}) => paymentSchema.parse({ clientRequestId: uuid(), partyId: c, date: ymd(), amount, mode: 'CASH', reference: '', allocations, ...o });
const paid = async (id: string) => paiseOf((await db.invoice.findUniqueOrThrow({ where: { id } })).amountPaid);
const owes = async () => (await partyBalances(db, b, 'CUSTOMER')).get(c) ?? 0;
const buy = (daysAgo = 0) => createPurchase(db, admin, purchaseSchema.parse({ clientRequestId: uuid(), supplierId: s, supplierBillNo: '', billDate: addDays(ymd(), -daysAgo), gstNotClaimable: false, billTotal: '', lines: [{ productId: p, qty: '1', price: '100', discount: '', gstRate: '0' }], payment: null, confirmDuplicate: false }));

describe('receive and pay', () => {
  it('oldest bills first, the rest stays as an advance', async () => {
    const young = await bill(10_000, 1), old = await bill(20_000, 50); await receivePayment(db, staff, pay('250')); expect([await paid(old), await paid(young)]).toEqual([20_000, 5000]);
    await receivePayment(db, staff, pay('100')); expect(await paid(young)).toBe(10_000); expect(await owes()).toBe(-5000);
    expect((await listPayments(db, staff, { page: 1 })).rows.map((r) => r.unapplied).sort()).toEqual([0, 5000]); expect(await reconcile(db, b)).toEqual([]);
  });
  it('chosen bills; too much on a bill or in total saves nothing', async () => {
    const x = await bill(10_000, 9), y = await bill(10_000);
    await receivePayment(db, staff, pay('70', [{ billId: y, amount: '60' }])); expect([await paid(x), await paid(y), await owes()]).toEqual([0, 6000, 13_000]);
    for (const v of [pay('70', [{ billId: y, amount: '40.01' }]), pay('10', [{ billId: x, amount: '10.01' }]), pay('5', null, { date: addDays(ymd(), 1) }), pay('5', null, { mode: 'UPI', accountId: uuid() })]) await expect(receivePayment(db, staff, v)).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(receivePayment(db, staff, pay('10', [{ billId: uuid(), amount: '10' }]))).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(paymentSchema.safeParse({ ...pay('1'), amount: '0' }).success).toBe(false); expect(await db.payment.count()).toBe(1); expect(await owes()).toBe(13_000);
  });
  it('a double click pays once; two people at once never overpay a bill', async () => {
    const x = await bill(10_000), v = pay('100', [{ billId: x, amount: '100' }]), r = await Promise.all([1, 2, 3, 4].map(() => receivePayment(db, staff, v)));
    expect(new Set(r.map((i) => i.id)).size).toBe(1); expect(await db.payment.count()).toBe(1);
    const y = await bill(10_000); await Promise.all([1, 2, 3].map(() => receivePayment(db, staff, pay('60')))); expect(await paid(y)).toBe(10_000); expect(await owes()).toBe(-8000); expect(await reconcile(db, b)).toEqual([]);
  });
  it('supplier: oldest purchase first; Admin only', async () => {
    const young = await buy(), old = await buy(10); await makePayment(db, admin, pay('130', null, { partyId: s, mode: 'UPI' }));
    const got = async (id: string) => paiseOf((await db.purchase.findUniqueOrThrow({ where: { id } })).amountPaid); expect([await got(old.id), await got(young.id)]).toEqual([10_000, 3000]);
    expect((await moneyAccounts(db, b)).map((a) => a.balance)).toEqual([0, -13_000]);
    await expect(makePayment(db, staff, pay('1', null, { partyId: s }))).rejects.toMatchObject({ code: 'NOT_ALLOWED' }); expect(can(staff, 'payment.receive')).toBe(true);
    await expect(receivePayment(db, admin, pay('1', null, { partyId: s }))).rejects.toMatchObject({ code: 'NOT_FOUND' }); expect(await reconcile(db, b)).toEqual([]);
  });
  it('cancel: bills unpaid again, on the original date, once, Admin only', async () => {
    const x = await bill(10_000, 5), day = addDays(ymd(), -3), { id } = await receivePayment(db, staff, pay('150', null, { date: day }));
    await expect(cancelPayment(db, staff, { id, reason: 'mistake' })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    const r = await Promise.allSettled([1, 2].map(() => cancelPayment(db, admin, { id, reason: 'mistake' }))); expect(r.filter((i) => i.status === 'fulfilled').length).toBe(1);
    expect([await paid(x), await owes(), (await moneyAccounts(db, b))[0]!.balance]).toEqual([0, 10_000, 0]);
    expect((await db.journal.findMany({ where: { source: 'PAYMENT' } })).map((j) => ymd(j.date))).toEqual([day, day]); expect(await reconcile(db, b)).toEqual([]);
  });
});

describe('outstanding', () => {
  it('ages at the edges, own column for opening balance and advance, totals equal the ledger', async () => {
    for (const [i, d] of [0, 30, 31, 60, 61, 90, 91].entries()) await bill(100 * 2 ** i, d);
    await opening(c, 5000); const other = (await db.party.create({ data: { businessId: b, kind: 'CUSTOMER', name: 'Bela' } })).id; await receivePayment(db, staff, pay('10', null, { partyId: other }));
    const o = await outstanding(db, staff, 'CUSTOMER');
    expect(o.rows.find((r) => r.id === c)).toMatchObject({ d30: 300, d60: 1200, d90: 4800, older: 6400, other: 5000, total: 17_700 }); expect(o.rows.find((r) => r.id === other)).toMatchObject({ other: -1000, total: -1000 });
    const ledger = [...(await partyBalances(db, b, 'CUSTOMER')).values()].reduce((a, n) => a + n, 0); expect(o.totals.total).toBe(ledger); expect(o.totals.d30 + o.totals.d60 + o.totals.d90 + o.totals.older + o.totals.other).toBe(ledger);
  });
  it('T27: Staff get customers only, and never a cost', async () => {
    await buy(); await makePayment(db, admin, pay('20', null, { partyId: s })); await bill(10_000); const r = await receivePayment(db, staff, pay('5'));
    await expect(outstanding(db, staff, 'SUPPLIER')).rejects.toMatchObject({ code: 'NOT_ALLOWED' }); await expect(partyDues(db, staff, 'SUPPLIER', s)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    const mine = await listPayments(db, staff, { page: 1 }); expect([mine.count, mine.received]).toEqual([1, 500]);
    await receivePayment(db, admin, pay('7')); expect((await listPayments(db, staff, { page: 1 })).received).toBe(500); // not the takings of others
    const all = JSON.stringify([r, mine, await outstanding(db, staff, 'CUSTOMER'), await partyDues(db, staff, 'CUSTOMER', c)]);
    expect(all).not.toMatch(/cost|avg|profit|margin|inventory|Mills/i); expect((await listPayments(db, admin, { page: 1 })).count).toBe(3);
  });
  it('T29: another shop sees nothing', async () => {
    await bill(10_000); const { id } = await receivePayment(db, admin, pay('5')), other = { ...admin, businessId: (await makeBusiness(db)).id };
    expect((await outstanding(db, other, 'CUSTOMER')).rows).toEqual([]); expect((await listPayments(db, other, { page: 1 })).count).toBe(0);
    await expect(partyDues(db, other, 'CUSTOMER', c)).rejects.toMatchObject({ code: 'NOT_FOUND' }); await expect(receivePayment(db, other, pay('5'))).rejects.toMatchObject({ code: 'NOT_FOUND' }); await expect(cancelPayment(db, other, { id, reason: 'not mine' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

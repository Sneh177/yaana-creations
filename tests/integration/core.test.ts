// Shared services: stock, average cost, ledger, payments, account limits. Real database, real triggers.
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { login } from '@/server/auth/auth-service';
import { recoverAdmin } from '@/server/auth/setup-service';
import { inTx, type Actor } from '@/server/services/core';
import { postJournal, reverseJournal, partyBalances, moneyAccounts, type Posting } from '@/server/services/ledger';
import { lockProducts, moveStock, saleCost4, stockDiffPostings, type MovementInput } from '@/server/services/stock';
import { cancelPaymentTx, postPayment } from '@/server/services/money-in-out';
import { reconcile } from '@/server/services/catalog';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const db = testDb(); let b = '', actor: Actor, p = '';
beforeEach(async () => {
  await wipe(db); b = (await makeBusiness(db)).id;
  const u = await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN'); await db.user.update({ where: { id: u.id }, data: { email: 'boss@example.com' } });
  actor = { id: u.id, businessId: b, role: 'ADMIN' }; p = (await db.product.create({ data: { businessId: b, name: 'Kurta', salePrice: 100 } })).id;
});
afterAll(() => db.$disconnect());

/** One movement with its journal, like a document service does it. */
const move = (type: MovementInput['type'], qty: number, rupeeCost?: number, value?: number) => inTx(db, async (tx) => {
  const prod = (await lockProducts(tx, b, [p])).get(p)!, id = uuid(), cost4 = rupeeCost === undefined ? saleCost4(prod) : rupeeCost * 10_000;
  const r = await moveStock(tx, b, prod, { type, date: new Date(), sourceKey: `${type}:${id}`, qty: qty * 1000, cost4, value });
  await postJournal(tx, { businessId: b, date: new Date(), source: 'STOCK_ADJUSTMENT', sourceId: id, entries: [{ account: 'INVENTORY', amount: r.value }, { account: type === 'SALE' ? 'COGS' : 'AP', amount: -r.value }, ...stockDiffPostings(r.diff)] as Posting[] });
  return { ...r, cost4 };
});
const now = async () => { const x = await db.product.findUniqueOrThrow({ where: { id: p } }); return [Number(x.stockQty), Number(x.avgCost)]; };

describe('stock and average cost', () => {
  it('T11, T12: average 60, sale at 60, later purchase does not change it, return at 60', async () => {
    await move('PURCHASE', 10, 50); await move('PURCHASE', 10, 70); expect(await now()).toEqual([20, 60]);
    expect(await move('SALE', -5)).toMatchObject({ value: -30_000, cost4: 600_000, diff: 0 });
    await move('PURCHASE', 10, 80); expect(await now()).toEqual([25, 68]);
    await move('SALE_RETURN', 2, 60); expect(await now()).toEqual([27, 67.4074]);
    expect(await reconcile(db, b)).toEqual([]);
  });
  it('selling below zero, then buying at another cost: the difference goes to the ledger', async () => {
    await db.product.update({ where: { id: p }, data: { purchasePrice: 50 } });
    await move('SALE', -2); expect((await move('PURCHASE', 10, 70)).diff).not.toBe(0);
    expect(await now()).toEqual([8, 70]); expect(await reconcile(db, b)).toEqual([]);
  });
  it('T16 and plan §9.8: exact line value, not quantity × rounded cost', async () => {
    await inTx(db, async (tx) => { const x = (await lockProducts(tx, b, [p])).get(p)!; expect((await moveStock(tx, b, x, { type: 'PURCHASE', date: new Date(), sourceKey: 'PUR:x', qty: 3_000_000, cost4: 3333, value: 100_000 })).value).toBe(100_000); });
    expect(await now()).toEqual([3000, 0.3333]);
  });
  it('a cost-missing sale that comes back keeps the average; a free purchase lowers it', async () => {
    await move('SALE', -1); await move('PURCHASE', 11, 50); expect(await now()).toEqual([10, 50]);
    await move('SALE_RETURN', 1, 0); expect(await now()).toEqual([11, 50]); expect(await reconcile(db, b)).toEqual([]);
    await move('SALE_CANCEL', 1, 0); expect(await now()).toEqual([12, 50]);
    await move('PURCHASE', 12, 0); expect(await now()).toEqual([24, 25]); expect(await reconcile(db, b)).toEqual([]);
  });
  it('selling before stock is entered books no false gain; buying or cancelling later settles it', async () => {
    await db.product.update({ where: { id: p }, data: { purchasePrice: 50 } });
    expect(await move('SALE', -2)).toMatchObject({ value: -10_000, diff: 0 }); expect(await now()).toEqual([-2, 50]);
    expect((await move('SALE_CANCEL', 1, 50)).diff).toBe(0); expect(await now()).toEqual([-1, 50]);
    expect((await move('PURCHASE', 5, 50)).diff).toBe(0); expect(await now()).toEqual([4, 50]); expect(await reconcile(db, b)).toEqual([]);
  });
  it('30 parallel sales: no lost update, one movement per line', async () => {
    await move('PURCHASE', 30, 50); await Promise.all(Array.from({ length: 30 }, () => move('SALE', -1)));
    expect((await now())[0]).toBe(0); expect(await reconcile(db, b)).toEqual([]);
    const m = await db.stockMovement.findFirstOrThrow();
    await expect(inTx(db, async (tx) => moveStock(tx, b, (await lockProducts(tx, b, [p])).get(p)!, { type: 'SALE', date: new Date(), sourceKey: m.sourceKey, qty: -1000, cost4: 0 }))).rejects.toThrow();
  });
  it('a product of another shop is never found', async () => { const o = await makeBusiness(db); await expect(inTx(db, (tx) => lockProducts(tx, o.id, [p]))).rejects.toThrow('not found'); });
});

describe('ledger and payments', () => {
  it('refuses an unbalanced journal, reverses once, on the original date', async () => {
    const date = new Date('2026-11-10T06:00:00Z'), id = uuid(), j = { businessId: b, date, source: 'INVOICE' as const, sourceId: id };
    await expect(inTx(db, (tx) => postJournal(tx, { ...j, entries: [{ account: 'AR', amount: 5 }] }))).rejects.toThrow('balance');
    await inTx(db, (tx) => postJournal(tx, { ...j, entries: [{ account: 'AR', amount: 500 }, { account: 'SALES', amount: -500 }] }));
    await inTx(db, (tx) => reverseJournal(tx, b, 'INVOICE', id));
    expect((await db.journal.findMany()).map((x) => x.date.toISOString())).toEqual([date.toISOString(), date.toISOString()]);
    await expect(inTx(db, (tx) => reverseJournal(tx, b, 'INVOICE', id))).rejects.toThrow();
  });
  it('payment settles a bill, cannot overpay, cancels once, and is protected in the database', async () => {
    const party = await db.party.create({ data: { businessId: b, kind: 'CUSTOMER', name: 'Asha' } });
    const inv = await db.invoice.create({ data: { businessId: b, status: 'FINAL', number: 'INV/1', seq: 1, fyCode: '2627', isGst: false, date: new Date(), partyId: party.id, pricesIncludeTax: true, grandTotal: 100, clientRequestId: uuid(), createdById: actor.id } });
    await inTx(db, (tx) => postJournal(tx, { businessId: b, date: new Date(), source: 'INVOICE', sourceId: inv.id, entries: [{ account: 'AR', partyId: party.id, amount: 10_000 }, { account: 'SALES', amount: -10_000 }] }));
    const pay = (amount: number) => inTx(db, (tx) => postPayment(tx, actor, { direction: 'IN', side: 'CUSTOMER', partyId: party.id, date: new Date(), amount, mode: 'UPI', clientRequestId: uuid(), allocations: [{ invoiceId: inv.id, amount }] }));
    const x = await pay(6000); await expect(pay(6000)).rejects.toThrow('meanwhile');
    expect((await partyBalances(db, b, 'CUSTOMER')).get(party.id)).toBe(4000);
    expect((await moneyAccounts(db, b)).map((a) => [a.code, a.balance])).toEqual([['CASH', 0], ['BANK_1', 6000]]);
    await expect(db.payment.update({ where: { id: x.id }, data: { amount: 1 } })).rejects.toThrow('YC_HISTORY');
    await expect(db.payment.delete({ where: { id: x.id } })).rejects.toThrow();
    await expect(db.paymentAllocation.deleteMany()).rejects.toThrow('YC_HISTORY');
    await inTx(db, (tx) => cancelPaymentTx(tx, actor, x.id, 'typed twice'));
    await expect(inTx(db, (tx) => cancelPaymentTx(tx, actor, x.id, 'again'))).rejects.toThrow('already cancelled');
    expect((await partyBalances(db, b, 'CUSTOMER')).get(party.id)).toBe(10_000); expect(Number((await db.invoice.findFirstOrThrow()).amountPaid)).toBe(0);
  });
});

describe('sign-in limit is per account', () => {
  const go = (identifier: string, password: string, ip: string | null = null) => login(db, { identifier, password, ip }).then(() => 'OK', (e) => (e as { code: string }).code);
  it('username and email share one limit of 20; unknown names have their own', async () => {
    const r: string[] = []; for (let i = 0; i < 24; i++) r.push(await go(i % 2 ? 'boss' : 'BOSS@example.com', 'bad'));
    expect(r.filter((x) => x === 'INVALID_LOGIN').length).toBe(20); expect(await go('nobody', 'bad')).toBe('INVALID_LOGIN');
  });
  it('recovery lifts the account limit but not the per-IP limit', async () => {
    for (let i = 0; i < 21; i++) await go('boss', 'bad'); expect(await go('boss', 'right-pass-1')).toBe('RATE_LIMITED');
    for (let i = 0; i < 30; i++) await go(`x${i}`, 'bad', '9.9.9.9');
    const token = 'T'.repeat(40); await recoverAdmin(db, { token, username: 'boss', password: 'New-pass-123', confirm: 'New-pass-123' }, { ADMIN_RECOVERY_TOKEN: token });
    expect(await go('boss', 'New-pass-123', '9.9.9.9')).toBe('RATE_LIMITED'); expect(await go('boss', 'New-pass-123')).toBe('OK');
  });
});

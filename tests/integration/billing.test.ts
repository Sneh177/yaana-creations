// Sales bills: finish, hold, cancel, lists. Test numbers (T…, AC-…) are from PRICING_ANALYTICS_PLAN §6 and PRODUCT_REQUIREMENTS.
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cancelInvoice, discardHeld, finaliseInvoice, getInvoice, holdBill, listHeld, listInvoices, openHeld, zCart, zInvoice, type InvoiceInput } from '@/server/services/billing';
import { createSalesReturn } from '@/server/services/returns';
import { inTx, type Actor } from '@/server/services/core';
import { moneyAccounts, partyBalances, postJournal, stockDiffPostings } from './billing-kit';
import { lockProducts, moveStock } from '@/server/services/stock';
import { reconcile, sellableProducts } from '@/server/services/catalog';
import { addDays, ymd } from '@/lib/dates';
import { marginPercent } from '@/lib/money';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';
import { kit } from './billing-kit';

const db = testDb(), k = kit(db); let b = '', admin: Actor, staff: Actor;
beforeEach(async () => {
  await wipe(db); b = (await makeBusiness(db, {})).id; await db.business.update({ where: { id: b }, data: { gstRegistered: true } });
  admin = { id: (await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN')).id, businessId: b, role: 'ADMIN' };
  staff = { id: (await makeUser(db, b, 'till', 'right-pass-1')).id, businessId: b, role: 'STAFF' };
  k.use(admin);
});
afterEach(async () => { if (b) expect(await reconcile(db, b)).toEqual([]); });
afterAll(() => db.$disconnect());

const shop = (data: object) => db.business.update({ where: { id: b }, data });
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e) => (e as { code?: string }).code ?? String(e));
const failure = (p: Promise<unknown>) => p.then(() => { throw new Error('should fail'); }, (e) => e as { code: string; message: string; details: { kind: string; from: number; to: number }[] });
const line = (id: string) => db.invoiceLine.findFirstOrThrow({ where: { invoiceId: id } });
const counts = async () => [await db.invoice.count(), await db.invoiceLine.count(), await db.stockMovement.count(), await db.payment.count(), await db.journal.count(), await db.auditLog.count(), await db.numberSeries.count()];

describe('amounts', () => {
  it('T1–T3: GST inside the price, same and other state', async () => {
    const p = await k.product({ price: 118, gst: 18, stock: 10, cost: 80 }), q = await k.product({ price: 99.99, gst: 18, stock: 10, cost: 50 }), far = await k.customer({ stateCode: '27' });
    await shop({ roundOffEnabled: false });
    expect(await getInvoice(db, admin, (await k.sell(p)).id)).toMatchObject({ taxable: 10_000, cgst: 900, sgst: 900, igst: 0, total: 11_800, due: 0, status: 'PAID' });
    expect(await getInvoice(db, admin, (await k.sell(q)).id)).toMatchObject({ taxable: 8473, cgst: 763, sgst: 763, total: 9999 });
    expect(await getInvoice(db, admin, (await k.sell(q, { partyId: far })).id)).toMatchObject({ taxable: 8474, cgst: 0, igst: 1525, total: 9999, interState: true });
  });
  it('T4, T5: GST added on top, round-off, bill discount shared', async () => {
    await shop({ pricesIncludeTax: false });
    const p = await k.product({ price: 99.99, gst: 18, stock: 10, cost: 50 }), h = await k.product({ price: 100, stock: 9, cost: 50 });
    expect(await getInvoice(db, admin, (await k.sell(p, { qty: 3 })).id)).toMatchObject({ taxable: 29_997, cgst: 2700, sgst: 2700, roundOff: 3, total: 35_400 });
    const x = await k.bill([k.line(h), k.line(h), k.line(h)], { billDiscount: { type: 'AMOUNT', value: 1000 } });
    expect((await db.invoiceLine.findMany({ where: { invoiceId: x.id }, orderBy: { lineNo: 'asc' } })).map((l) => Number(l.billDiscountShare))).toEqual([3.34, 3.33, 3.33]);
  });
  it('T6, T7, T9, T10: discount, zero price, cost from the purchase price, loss', async () => {
    const p = await k.product({ price: 118, gst: 18, stock: 10, cost: 80 }), free = await k.product({ price: 0, stock: 5, cost: 50 }), noAvg = await k.product({ price: 100, purchasePrice: 80 }), loss = await k.product({ price: 90, stock: 5, cost: 100 });
    const six = (await getInvoice(db, admin, (await k.bill([{ ...k.line(p, 2), discount: { type: 'PERCENT', value: 1000 } }])).id))!;
    expect(six).toMatchObject({ taxable: 18_000, cgst: 1620, sgst: 1620, cost: { profit: 2000, costMissing: false } }); expect(marginPercent(2000, 18_000)).toBe('11.1%');
    expect(await k.sell(free, { payments: [] })).toMatchObject({ grandTotal: 0, change: 0 });
    const profit = async (x: Promise<{ id: string }>) => { const c = (await getInvoice(db, admin, (await x).id))!.cost!; return [c.profit, c.costMissing, marginPercent(c.profit ?? 0, c.netSales)]; };
    expect(await profit(k.sell(free, { payments: [] }))).toEqual([-5000, false, '—']);
    expect(await profit(k.sell(noAvg, { acceptStock: true }))).toEqual([2000, false, '20.0%']);
    expect(await profit(k.sell(loss))).toEqual([-1000, false, '−11.1%']);
  });
  it('T8, T36: missing cost is flagged, and adding a cost later leaves the old sale alone', async () => {
    const p = await k.product({ price: 100 }), old = await k.sell(p, { acceptStock: true });
    expect((await getInvoice(db, admin, old.id))!.cost).toMatchObject({ profit: null, costMissing: true });
    await db.product.update({ where: { id: p.id }, data: { purchasePrice: 60 } });
    const next = await k.sell(p, { acceptStock: true });
    expect((await getInvoice(db, admin, old.id))!.cost).toMatchObject({ profit: null, costMissing: true }); expect((await getInvoice(db, admin, next.id))!.cost).toMatchObject({ profit: 4000 });
  });
  it('a shop without GST never charges it, and a non-GST bill has no tax', async () => {
    const p = await k.product({ price: 118, gst: 18, stock: 10, cost: 80 });
    expect(await getInvoice(db, admin, (await k.sell(p, { isGst: false })).id)).toMatchObject({ isGst: false, taxable: 11_800, cgst: 0 });
    await shop({ gstRegistered: false }); expect(await getInvoice(db, admin, (await k.sell(p, { isGst: true })).id)).toMatchObject({ isGst: false, taxable: 11_800, cgst: 0 });
  });
});

describe('payment', () => {
  it('gives change on cash only, splits, and sells on credit only to a customer', async () => {
    const p = await k.product({ price: 100, stock: 50, cost: 60 }), c = await k.customer({});
    expect(await k.sell(p, { payments: [{ mode: 'UPI', amount: 6000 }, { mode: 'CASH', amount: 5000 }] })).toMatchObject({ change: 1000 });
    expect((await moneyAccounts(db, b)).map((a) => a.balance)).toEqual([4000, 6000]);
    expect(await code(k.sell(p, { payments: [{ mode: 'UPI', amount: 10_100 }] }))).toBe('VALIDATION'); expect(await code(k.sell(p, { payments: [{ mode: 'CASH', amount: 5000 }] }))).toBe('VALIDATION');
    const x = await k.sell(p, { partyId: c, payments: [{ mode: 'CASH', amount: 2500 }] });
    expect(await getInvoice(db, admin, x.id)).toMatchObject({ due: 7500, status: 'PARTLY' }); expect((await partyBalances(db, b, 'CUSTOMER')).get(c)).toBe(7500);
  });
  it('date: staff today only, nobody in the future, an earlier bill gets its own year', async () => {
    const p = await k.product({ price: 100, stock: 50, cost: 60 });
    expect(await code(k.sell(p, { date: addDays(ymd(), 1) }))).toBe('VALIDATION'); k.use(staff); expect(await code(k.sell(p, { date: addDays(ymd(), -1) }))).toBe('NOT_ALLOWED');
    k.use(admin); expect((await k.sell(p, { date: '2025-02-10' })).number).toBe('INV/24-25/0001');
    expect((await db.payment.findFirstOrThrow()).date.toISOString()).toBe('2025-02-10T06:30:00.000Z');
  });
});

describe('what the screen showed is checked', () => {
  it('T23, T26: a changed price saves nothing until confirmed; the barcode still finds the product', async () => {
    const p = await k.product({ price: 100, stock: 5, cost: 60, barcode: '2000000000015' }); k.use(staff);
    await db.product.update({ where: { id: p.id }, data: { salePrice: 110 } }); const before = await counts();
    const e = await failure(k.sell(p)); expect([e.code, e.details[0]]).toMatchObject(['NEEDS_CONFIRM', { kind: 'PRICE', from: 10_000, to: 11_000 }]); expect(await counts()).toEqual(before);
    expect((await sellableProducts(db, b)).find((x) => x.barcode === '2000000000015')).toMatchObject({ id: p.id, price: 11_000 });
    expect(await k.sell({ ...p, price: 11_000 })).toMatchObject({ grandTotal: 11_000 });
  });
  it('staff cannot type a price or give a discount unless the shop allows it', async () => {
    const p = await k.product({ price: 100, stock: 5, cost: 60 }), cheap = { ...k.line(p), price: 9000, typed: true }; k.use(staff);
    expect(await code(k.bill([cheap]))).toBe('NOT_ALLOWED'); expect(await code(k.bill([{ ...k.line(p), discount: { type: 'AMOUNT', value: 100 } }]))).toBe('NOT_ALLOWED');
    expect(await code(k.sell(p, { billDiscount: { type: 'PERCENT', value: 100 } }))).toBe('NOT_ALLOWED');
    await shop({ staffCanEditPrice: true }); expect(await k.bill([cheap])).toMatchObject({ grandTotal: 9000 });
  });
  it('T31: stock under warn, block and allow, counted over several lines', async () => {
    const p = await k.product({ price: 100, stock: 2, cost: 60 }), two = [k.line(p, 2), k.line(p, 1)];
    expect((await failure(k.bill(two))).details).toMatchObject([{ kind: 'STOCK', from: 2000, to: 3000 }]);
    await shop({ negativeStock: 'BLOCK' }); expect(await code(k.bill(two, { acceptStock: true }))).toBe('STOCK_INSUFFICIENT'); expect(await db.invoice.count()).toBe(0);
    await shop({ negativeStock: 'WARN' }); expect((await k.bill(two, { acceptStock: true })).stockWarnings).toHaveLength(1);
    await shop({ negativeStock: 'ALLOW' }); expect(await k.sell(p)).toMatchObject({ grandTotal: 10_000 });
  });
  it('GST kind, total, and a product no longer sold', async () => {
    const p = await k.product({ price: 100, gst: 5, stock: 5, cost: 60 }), far = await k.customer({ stateCode: '27' });
    expect((await failure(k.sell(p, { partyId: far, interState: false }))).details).toMatchObject([{ kind: 'PLACE' }]); expect((await failure(k.sell(p, { total: 9900 }))).details).toMatchObject([{ kind: 'TOTAL', to: 10_000 }]);
    await db.product.update({ where: { id: p.id }, data: { active: false } }); expect(await code(k.sell(p))).toBe('VALIDATION');
  });
  it('typed text becomes exact amounts, and nonsense is refused', () => {
    const l = { productId: uuid(), qty: '1.5', price: '99.99', gstRate: 1800, discount: { type: 'PERCENT', value: '12.5' } }, i = { clientRequestId: uuid(), isGst: true, lines: [l], payments: [{ mode: 'CASH', amount: '1,000' }] };
    expect(zInvoice.parse(i)).toMatchObject({ lines: [{ qty: 1500, price: 9999, discount: { value: 1250 } }], payments: [{ amount: 100_000 }] });
    for (const bad of [{ qty: '0' }, { qty: '-1' }, { price: '-5' }, { price: '1e5' }, { discount: { type: 'PERCENT', value: '101' } }]) expect(zCart.safeParse({ ...i, lines: [{ ...l, ...bad }] }).success).toBe(false);
  });
});

describe('all or nothing, once', () => {
  it('AC-05: 30 bills at once, no number missing or double', async () => {
    const ps = await Promise.all([1, 2, 3].map(() => k.product({ price: 100, stock: 100, cost: 60 })));
    await Promise.all(Array.from({ length: 30 }, (_, i) => k.bill([k.line(ps[i % 3]!), k.line(ps[(i + 1) % 3]!)])));
    expect((await db.invoice.findMany({ orderBy: { seq: 'asc' } })).map((i) => i.seq)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    expect((await db.product.findMany()).map((p) => Number(p.stockQty))).toEqual([80, 80, 80]);
  });
  it('AC-06, AC-12c: a double click and a later replay give the same bill', async () => {
    const p = await k.product({ price: 90, stock: 10, cost: 60 }), again = { clientRequestId: uuid(), payments: [{ mode: 'CASH' as const, amount: 10_000 }] };
    const all = await Promise.all([1, 2, 3, 4].map(() => k.sell(p, again))); all.push(await k.sell(p, again));
    expect(new Set(all.map((x) => JSON.stringify(x))).size).toBe(1); expect(all[0]!.change).toBe(1000); expect([await db.invoice.count(), await db.payment.count(), await db.stockMovement.count({ where: { type: 'SALE' } })]).toEqual([1, 1, 1]);
    expect(await code(k.sell(p, { ...again, qty: 2 }))).toBe('CONFLICT'); // changed after the answer got lost
  });
  it('AC-07: a failure at the last step saves nothing and gives the number back', async () => {
    const p = await k.product({ price: 100, stock: 10, cost: 60 }); await k.sell(p); const before = await counts();
    const broken: Actor = { ...admin, id: uuid() }; k.use(broken); expect(await code(k.sell(p))).not.toBe('OK'); // no such user
    k.use(admin); await db.account.updateMany({ where: { code: 'BANK_1' }, data: { active: false } });
    expect(await code(k.sell(p, { payments: [{ mode: 'UPI', amount: 10_000 }] }))).toBe('VALIDATION'); // payment fails after stock, number, bill and journal
    expect(await counts()).toEqual(before); expect(Number((await db.product.findFirstOrThrow()).stockQty)).toBe(9); expect((await k.sell(p)).number).toMatch(/0002$/);
  });
  it('another shop is never touched', async () => {
    const p = await k.product({ price: 100, stock: 10, cost: 60 }), x = await k.sell(p), o = await makeBusiness(db);
    const other: Actor = { id: (await makeUser(db, o.id, 'other', 'right-pass-1', 'ADMIN')).id, businessId: o.id, role: 'ADMIN' }, c = await k.customer({});
    expect(await getInvoice(db, other, x.id)).toBeNull(); expect((await listInvoices(db, other, {})).total).toBe(0); expect(await code(cancelInvoice(db, other, { id: x.id, reason: 'not mine', refund: 'CASH' }))).toBe('NOT_FOUND');
    expect(await code(createSalesReturn(db, other, { clientRequestId: uuid(), invoiceId: x.id, reason: 'not mine', refund: 'CASH', lines: [{ invoiceLineId: (await line(x.id)).id, qty: 1000 }] }))).toBe('NOT_FOUND');
    k.use(other); expect(await code(k.sell(p))).toBe('NOT_FOUND'); const mine = await k.product({ price: 5, stock: 5, cost: 1 }); expect(await code(k.sell(mine, { partyId: c }))).toBe('NOT_FOUND');
    expect(await reconcile(db, o.id)).toEqual([]);
  });
});

describe('held bills', () => {
  const hold = (lines: InvoiceInput['lines'], o: object = {}) => holdBill(db, k.actor(), { clientRequestId: uuid(), isGst: true, lines, ...o });
  it('T24: keeps its price, read from the saved bill; a lower price from the browser is refused', async () => {
    const p = await k.product({ price: 100, stock: 10, cost: 60 }); k.use(staff); const h = await hold([k.line(p, 2)]);
    expect(await db.stockMovement.count({ where: { type: 'SALE' } })).toBe(0); await db.product.update({ where: { id: p.id }, data: { salePrice: 110 } });
    const from = { heldInvoiceId: h.id }, l = { ...k.line(p, 2), heldLine: 0 }, pay = { payments: [{ mode: 'CASH' as const, amount: 20_000 }] };
    expect(await code(k.bill([{ ...l, price: 9000, typed: true }], from))).toBe('NOT_ALLOWED'); expect((await failure(k.bill([{ ...l, price: 9000 }], from))).details).toMatchObject([{ to: 10_000 }]);
    expect(await code(k.bill([{ ...l, qty: 3000 }], from))).toBe('NOT_ALLOWED'); expect(await code(k.bill([l, l], from))).toBe('VALIDATION'); // the held price is for the held quantity
    expect((await openHeld(db, b, h.id)).cart.lines[0]).toMatchObject({ price: 10_000, qty: 2000 });
    expect(await k.bill([l], { ...from, ...pay })).toMatchObject({ grandTotal: 20_000 }); expect(await db.invoice.count({ where: { status: 'HELD' } })).toBe(0);
  });
  it('T30: a new GST rate must be confirmed, the customer pays the same', async () => {
    const p = await k.product({ price: 118, gst: 18, stock: 10, cost: 60 }), h = await hold([k.line(p)]); await db.product.update({ where: { id: p.id }, data: { gstRate: 12 } });
    const l = { ...k.line(p), heldLine: 0 }; expect((await failure(k.bill([l], { heldInvoiceId: h.id }))).details).toMatchObject([{ kind: 'GST_RATE', from: 1800, to: 1200 }]);
    expect(await getInvoice(db, admin, (await k.bill([{ ...l, gstRate: 1200 }], { heldInvoiceId: h.id })).id)).toMatchObject({ taxable: 10_536, cgst: 632, sgst: 632, total: 11_800 });
  });
  it('T31: held for 5, stock falls to 2', async () => {
    const p = await k.product({ price: 10, stock: 5, cost: 6 }), h = await hold([k.line(p, 5)]), l = { ...k.line(p, 5), heldLine: 0 }; await k.sell(p, { qty: 3 });
    await shop({ negativeStock: 'BLOCK' }); expect(await code(k.bill([l], { heldInvoiceId: h.id }))).toBe('STOCK_INSUFFICIENT'); expect(await listHeld(db, b)).toHaveLength(1);
    await shop({ negativeStock: 'WARN' }); expect(await code(k.bill([l], { heldInvoiceId: h.id }))).toBe('NEEDS_CONFIRM'); expect(await code(k.bill([l], { heldInvoiceId: h.id, acceptStock: true }))).toBe('OK');
  });
  it('two tills finish the same held bill: one bill. A replay still answers', async () => {
    const p = await k.product({ price: 100, stock: 10, cost: 60 }), h = await hold([k.line(p)]), ids = [uuid(), uuid()], go = (clientRequestId: string) => k.bill([{ ...k.line(p), heldLine: 0 }], { heldInvoiceId: h.id, clientRequestId });
    expect((await Promise.all(ids.map((id) => code(go(id))))).sort()).toEqual(['CONFLICT', 'OK']); expect(await db.invoice.count()).toBe(1);
    const won = (await db.invoice.findFirstOrThrow()).clientRequestId; expect(await code(go(won))).toBe('OK'); expect(await db.invoice.count()).toBe(1);
  });
  it('a discount given by the admin survives staff; hold again replaces; discard removes', async () => {
    const p = await k.product({ price: 100, stock: 10, cost: 60 }), billDiscount = { type: 'PERCENT' as const, value: 1000 }, h = await hold([k.line(p)], { billDiscount }); k.use(staff);
    expect(await code(k.bill([{ ...k.line(p), heldLine: 0 }, k.line(p)], { heldInvoiceId: h.id, billDiscount }))).toBe('NOT_ALLOWED');
    const id = uuid(), again = { clientRequestId: id, heldInvoiceId: h.id, billDiscount }, h2 = await hold([{ ...k.line(p), heldLine: 0 }], again); expect(await hold([{ ...k.line(p), heldLine: 0 }], again)).toEqual(h2);
    expect((await listHeld(db, b)).map((x) => [x.id, x.total, x.items])).toEqual([[h2.id, 9000, 1]]); expect(await code(k.sell(p, { clientRequestId: id }))).toBe('CONFLICT');
    await discardHeld(db, staff, h2.id); expect(await listHeld(db, b)).toEqual([]); expect(await code(discardHeld(db, staff, h2.id))).toBe('CONFLICT');
  });
});

describe('cancel', () => {
  const buy = (p: { id: string }, qty: number, rupee: number) => inTx(db, async (tx) => {
    const x = (await lockProducts(tx, b, [p.id])).get(p.id)!, id = uuid(), r = await moveStock(tx, b, x, { type: 'PURCHASE', date: new Date(), sourceKey: `PUR:${id}`, qty: qty * 1000, cost4: rupee * 10_000 });
    await postJournal(tx, { businessId: b, date: new Date(), source: 'PURCHASE', sourceId: id, entries: [{ account: 'INVENTORY', amount: r.value }, { account: 'AP', amount: -r.value }, ...stockDiffPostings(r.diff)] });
  });
  const cancel = (id: string, refund: 'CASH' | 'CREDIT' = 'CASH', who = admin) => cancelInvoice(db, who, { id, reason: 'wrong bill', refund });
  it('T14, AC-08, AC-11, AC-12b: everything goes back, once; the number stays', async () => {
    const p = await k.product({ price: 100 }); await buy(p, 10, 50); await buy(p, 10, 70); const x = await k.sell(p, { qty: 5 });
    expect((await getInvoice(db, admin, x.id))!.cost).toMatchObject({ profit: 20_000 }); await buy(p, 10, 80); expect((await getInvoice(db, admin, x.id))!.cost).toMatchObject({ profit: 20_000 });
    expect(await code(cancel(x.id, 'CASH', staff))).toBe('NOT_ALLOWED');
    expect((await Promise.all([code(cancel(x.id)), code(cancel(x.id))])).sort()).toEqual(['ALREADY_CANCELLED', 'OK']);
    expect(await getInvoice(db, admin, x.id)).toMatchObject({ number: x.number, status: 'CANCELLED', paid: 0, due: 0, cost: { profit: 0 }, cancelled: { by: 'boss', reason: 'wrong bill' } });
    expect([Number((await db.product.findFirstOrThrow()).stockQty), (await moneyAccounts(db, b))[0]!.balance, await k.account('SALES'), await k.account('COGS')]).toEqual([30, 0, 0, 0]);
  });
  it('T21: an old bill disappears from its own month; the money goes back today', async () => {
    const p = await k.product({ price: 100, stock: 5, cost: 60 }), day = addDays(ymd(), -40), x = await k.sell(p, { date: day }); await cancel(x.id);
    const js = await db.journal.findMany({ where: { sourceId: x.id } }); expect(new Set(js.map((j) => j.date.toISOString())).size).toBe(1);
    expect(ymd((await db.payment.findFirstOrThrow({ where: { direction: 'OUT' } })).date)).toBe(ymd());
  });
  it('cost differences are undone too: sold with no average cost, then cancelled', async () => {
    const p = await k.product({ price: 100, purchasePrice: 50 }), x = await k.sell(p, { qty: 2, acceptStock: true }); await cancel(x.id);
    expect(await k.account('INVENTORY')).toBe(0); expect(await k.account('STOCK_ADJ')).toBe(0);
    const y = await k.sell(p, { qty: 2, acceptStock: true }); await buy(p, 7, 33); await cancel(y.id);
  });
  it('a customer may keep the money as credit, a walk-in may not', async () => {
    const p = await k.product({ price: 100, stock: 5, cost: 60 }), c = await k.customer({}), x = await k.sell(p, { partyId: c }), w = await k.sell(p);
    await cancel(x.id, 'CREDIT'); expect((await partyBalances(db, b, 'CUSTOMER')).get(c)).toBe(-10_000); expect(await code(cancel(w.id, 'CREDIT'))).toBe('VALIDATION'); expect((await getInvoice(db, admin, w.id))!.status).toBe('PAID');
  });
});

describe('list and roles', () => {
  it('T27: staff get no cost; they see their own bills and any bill by its full number', async () => {
    const p = await k.product({ price: 100, stock: 9, cost: 60 }), c = await k.customer({ name: 'Asha_Patel', phone: '9876543210' }), x = await k.sell(p, { partyId: c, payments: [] }); k.use(staff); const mine = await k.sell(p);
    const numbers = async (who: Actor, f = {}) => (await listInvoices(db, who, f)).rows.map((r) => r.number);
    expect(await numbers(staff)).toEqual([mine.number]); expect(await numbers(staff, { q: x.number.toLowerCase() })).toEqual([x.number]); expect(await numbers(staff, { q: 'asha' })).toEqual([]);
    for (const q of ['asha_', '98765', '0001']) expect(await numbers(admin, { q })).toEqual([x.number]); expect(await numbers(admin, { q: '%' })).toEqual([]);
    const reply = JSON.stringify([await listInvoices(db, staff, {}), await getInvoice(db, staff, mine.id), mine, await sellableProducts(db, b)]); expect(reply).not.toMatch(/cost|profit|margin/i);
    expect((await listInvoices(db, admin, {})).rows[0]).toMatchObject({ cost: { profit: 4000 } });
    expect(await numbers(admin, { status: 'UNPAID' })).toEqual([x.number]); expect(await numbers(admin, { status: 'PAID' })).toEqual([mine.number]); expect(await numbers(admin, { status: 'PARTLY' })).toEqual([]);
    expect(await numbers(admin, { from: ymd(), to: ymd() })).toHaveLength(2); expect(await numbers(admin, { to: addDays(ymd(), -1) })).toEqual([]);
  });
});

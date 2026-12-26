// Reports against the real document services. The clock is moved, so bills, returns and refunds fall on the days the plan names.
// Cases T18–T22, T27–T29, T37, AC-11, AC-12, AC-12a, AC-12b (PRICING_ANALYTICS_PLAN §6), and every report against the ledger.
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { paiseOf } from '@/lib/money';
import { addDays, monthEnd } from '@/lib/dates';
import { cancelInvoice, finaliseInvoice, type InvoiceInput } from '@/server/services/billing';
import { reconcile } from '@/server/services/catalog';
import { inTx, type Actor } from '@/server/services/core';
import { adminDashboard, staffDashboard } from '@/server/services/dashboard';
import { cancelExpense, createExpense } from '@/server/services/expenses';
import { moneyAccounts, postJournal } from '@/server/services/ledger';
import { lockProducts, moveStock, saleCost4, stockDiffPostings } from '@/server/services/stock';
import { receivePayment } from '@/server/services/payments';
import { cancelPurchase, createPurchase, createPurchaseReturn } from '@/server/services/purchases';
import { toXlsx } from '@/lib/xlsx';
import { readXlsx } from '../xlsx';
import { agrees, bestSellers, isReport, ledgerProfit, profitAndLoss, readAsk, readRange, reportCharts, reportSheet, REPORTS, reportsFor, runReport, salesByPeriod, type ReportId, type ReportTable } from '@/server/services/reports';
import { EMPTY } from '@/app/(app)/products/_lib/rules';
import { createVariants } from '@/server/services/products';
import { createSalesReturn } from '@/server/services/returns';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const db = testDb();
let b = '', admin: Actor, staff: Actor, supplier = '', customer = '';
const at = (iso: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) });
/** 11:00 India time. */
const on = (day: string) => at(`${day}T05:30:00Z`);

async function shop(name: string, o: { gst?: boolean; inclusive?: boolean } = {}) {
  const id = (await makeBusiness(db)).id;
  await db.business.update({ where: { id }, data: { gstRegistered: o.gst ?? false, pricesIncludeTax: o.inclusive ?? false, negativeStock: 'ALLOW' } });
  const a = await makeUser(db, id, `${name}-boss`, 'pw-123456', 'ADMIN'), s = await makeUser(db, id, `${name}-till`, 'pw-123456', 'STAFF');
  const party = (kind: 'CUSTOMER' | 'SUPPLIER') => db.party.create({ data: { businessId: id, kind, name: `${name} ${kind.toLowerCase()}`, stateCode: '24' } });
  return { id, admin: { id: a.id, businessId: id, role: 'ADMIN' } as Actor, staff: { id: s.id, businessId: id, role: 'STAFF' } as Actor, customer: (await party('CUSTOMER')).id, supplier: (await party('SUPPLIER')).id };
}
const setUp = async (o?: { gst?: boolean; inclusive?: boolean }) => { const s = await shop('a', o); b = s.id; admin = s.admin; staff = s.staff; supplier = s.supplier; customer = s.customer; };
beforeEach(async () => { await wipe(db); await setUp(); });

it('which size and which colour sold most, less returns; products without one come last and stay off the graphs (D-054)', async () => {
  const made = await createVariants(db, admin, { raw: { ...EMPTY, name: 'Shirt', price: '100', gst: '0', purchase: '40' }, active: true, variants: [['M', 'Black'], ['L', 'Black'], ['M', 'Blue']].map(([size, colour]) => ({ id: uuid(), size: size!, colour: colour!, stock: '50' })) });
  const [blackM, blackL, blueM] = made.map((p) => p.id) as [string, string, string], plain = await product('Belt', 100, 10);
  const bill = await sell([[blackM, 3], [blackL, 4], [blueM, 5], [plain, 9]]); await giveBack(bill.id, 3, 1);
  const today = new Date(Date.now() + 19_800_000).toISOString().slice(0, 10), range = { from: today, to: today };
  const rows = async (id: ReportId) => (await runReport(db, admin, id, { range })).tables[0]!.rows.map((r) => [r.cells.name, r.cells.qty]);
  expect(await rows('sales-sizes')).toEqual([['M', 7000], ['L', 4000], ['No size', 9000]]);
  expect(await rows('sales-colours')).toEqual([['Black', 7000], ['Blue', 4000], ['No colour', 9000]]);
  const c = await reportCharts(db, admin, range);
  expect([c.sizes, c.colours]).toEqual([[{ name: 'M', qty: 7000, net: 70_000 }, { name: 'L', qty: 4000, net: 40_000 }], [{ name: 'Black', qty: 7000, net: 70_000 }, { name: 'Blue', qty: 4000, net: 40_000 }]]);
});
afterEach(() => { vi.useRealTimers(); });
afterAll(() => db.$disconnect());

const product = async (name: string, price: number, cost = 0, o: { unit?: string; gst?: number; hsn?: string; low?: number } = {}) =>
  (await db.product.create({ data: { businessId: b, name, salePrice: price, purchasePrice: cost, unit: o.unit ?? 'PCS', gstRate: o.gst ?? 0, hsn: o.hsn ?? null, lowStockLevel: o.low ?? 0 } })).id;
type Item = [productId: string, qty: number, more?: Partial<InvoiceInput['lines'][number]>];
type Pay = InvoiceInput['payments'];
async function sell(items: Item[], o: { by?: Actor; payments?: Pay; partyId?: string; billDiscount?: InvoiceInput['billDiscount']; isGst?: boolean } = {}) {
  const found = await db.product.findMany({ where: { id: { in: items.map((i) => i[0]) } } });
  const lines = items.map(([productId, qty, more]) => { const p = found.find((x) => x.id === productId)!; return { productId, qty: Math.round(qty * 1000), price: paiseOf(p.salePrice), gstRate: paiseOf(p.gstRate), discount: null, ...more }; });
  return finaliseInvoice(db, o.by ?? admin, { clientRequestId: uuid(), isGst: o.isGst ?? true, partyId: o.partyId, billDiscount: o.billDiscount ?? null, lines, payments: o.payments ?? [{ mode: 'CASH', amount: 100_000_000 }] });
}
async function giveBack(invoiceId: string, line: number, qty: number, o: { by?: Actor; refund?: 'CASH' | 'UPI' | 'CREDIT' } = {}) {
  const l = await db.invoiceLine.findFirstOrThrow({ where: { invoiceId, lineNo: line } });
  return createSalesReturn(db, o.by ?? admin, { clientRequestId: uuid(), invoiceId, reason: 'not needed', refund: o.refund ?? 'CASH', lines: [{ invoiceLineId: l.id, qty: Math.round(qty * 1000) }] });
}
const buy = (items: [productId: string, qty: number, price: number, gst?: number][], o: { date?: string; billTotal?: number; notClaimable?: boolean; paid?: number } = {}) => createPurchase(db, admin, {
  clientRequestId: uuid(), supplierId: supplier, supplierBillNo: '', billDate: o.date ?? new Date(Date.now() + 19_800_000).toISOString().slice(0, 10), gstNotClaimable: !!o.notClaimable, billTotal: o.billTotal ?? null, confirmDuplicate: true,
  lines: items.map(([productId, qty, price, gst]) => ({ productId, qty: Math.round(qty * 1000), price: Math.round(price * 100), discount: null, gstRate: gst ?? 0 })), payment: o.paid ? { mode: 'BANK', reference: '', amount: o.paid } : null,
});
/** Damage or a found item, like the stock screen posts it. */
const adjust = (productId: string, qty: number) => inTx(db, async (tx) => {
  const p = (await lockProducts(tx, b, [productId])).get(productId)!, id = uuid(), date = new Date();
  await tx.stockAdjustment.create({ data: { id, businessId: b, productId, date, qtyChange: qty, reason: qty < 0 ? 'DAMAGED' : 'FOUND', unitCost: 0, clientRequestId: uuid(), createdById: admin.id } });
  const r = await moveStock(tx, b, p, { type: 'ADJUSTMENT', date, sourceKey: `ADJ:${id}`, qty: Math.round(qty * 1000), cost4: saleCost4(p) });
  await postJournal(tx, { businessId: b, date, source: 'STOCK_ADJUSTMENT', sourceId: id, entries: [{ account: 'INVENTORY', amount: r.value }, { account: 'STOCK_ADJ', amount: -r.value }, ...stockDiffPostings(r.diff)] });
});
const spend = (category: string, amount: number, o: { gst?: number; mode?: 'CASH' | 'BANK' } = {}) => createExpense(db, admin, { clientRequestId: uuid(), date: new Date(Date.now() + 19_800_000).toISOString().slice(0, 10), category, amount, gst: o.gst ?? null, gstin: o.gst ? GSTIN : '', note: '', mode: o.mode ?? 'CASH', accountId: null });
const GSTIN = '24AAAAA0000A1Z8';

const month = (m: string) => ({ from: `${m}-01`, to: monthEnd(`${m}-01`) });
const pl = async (r: { from: string; to: string }) => { const p = await profitAndLoss(db, b, r); expect(agrees(p, await ledgerProfit(db, b, r)), `P&L = ledger ${r.from}…${r.to}`).toBe(true); return p; };
const run = (id: ReportId, range: { from: string; to: string }, o: { user?: Actor; by?: string; page?: number } = {}) => runReport(db, o.user ?? admin, id, { range, by: o.by, page: o.page });
const col = (t: ReportTable, key: string) => t.rows.map((r) => r.cells[key]);

describe('profit follows the stored cost of each sale', () => {
  it('AC-11, AC-12, AC-12a: average 60, sale earns 200, later purchase changes nothing, a return takes 80 off', async () => {
    const p = await product('Kurta', 100);
    on('2026-12-01'); await buy([[p, 10, 50]]); await buy([[p, 10, 70]]);
    on('2026-12-02'); const bill = await sell([[p, 5]]);
    expect(await pl(month('2026-12'))).toMatchObject({ netSales: 50_000, cogs: 30_000, grossProfit: 20_000, netProfit: 20_000 });
    on('2026-12-03'); await buy([[p, 10, 80]]); expect((await pl(month('2026-12'))).grossProfit).toBe(20_000);
    await giveBack(bill.id, 1, 2); await spend('Rent', 5_000);
    expect(await pl(month('2026-12'))).toMatchObject({ sales: 50_000, returns: 20_000, netSales: 30_000, cogs: 18_000, grossProfit: 12_000, expenseTotal: 5_000, netProfit: 7_000 });
    const [t] = (await run('profit-bills', month('2026-12'))).tables;
    expect(t!.rows[0]!.cells).toMatchObject({ net: 30_000, cost: 18_000, profit: 12_000, margin: '40.0%' });
    expect(await reconcile(db, b)).toEqual([]);
  });
  it('AC-12b, T21: a bill cancelled next month disappears from its own month, in the ledger too; next month sees nothing', async () => {
    const p = await product('Kurta', 100, 60);
    on('2026-11-10'); const bill = await sell([[p, 5]]); expect((await pl(month('2026-11'))).netSales).toBe(50_000);
    on('2026-12-05'); await cancelInvoice(db, admin, { id: bill.id, reason: 'wrong bill', refund: 'CASH' });
    for (const m of ['2026-11', '2026-12']) expect(await pl(month(m)), m).toMatchObject({ netSales: 0, cogs: 0, netProfit: 0 });
    await expect(cancelInvoice(db, admin, { id: bill.id, reason: 'again', refund: 'CASH' })).rejects.toMatchObject({ code: 'ALREADY_CANCELLED' });
    expect((await run('sales', month('2026-11'))).tables[0]!.rows).toEqual([]);
  });
  it('goods sold before their stock is entered: profit is right at once, and stays right when stock is bought and that purchase cancelled', async () => {
    const p = await product('Kurta', 100, 50);
    on('2026-11-10'); await sell([[p, 2]]);
    expect(await pl(month('2026-11'))).toMatchObject({ netSales: 20_000, cogs: 10_000, stockLoss: 0, grossProfit: 10_000 });
    on('2026-12-01'); const x = await buy([[p, 10, 70]]);
    expect((await pl(month('2026-12'))).stockLoss).toBe(4_000); // the 2 sold at 50 really cost 70
    await cancelPurchase(db, admin, { id: x.id, reason: 'mistake', refund: null, confirmNegative: true });
    await pl(month('2026-12')); expect((await pl(month('2026-11'))).grossProfit).toBe(10_000); expect(await reconcile(db, b)).toEqual([]);
  });
  it('T18, T19: months change at midnight in India', async () => {
    const p = await product('Kurta', 100, 60);
    for (const t of ['2026-11-30T18:29:59Z', '2026-11-30T18:30:00Z', '2026-12-31T18:29:59Z', '2026-12-31T18:30:00Z']) { at(t); await sell([[p, 1]]); }
    for (const [m, sales] of [['2026-11', 10_000], ['2026-12', 20_000], ['2027-01', 10_000]] as const) expect((await pl(month(m))).netSales, m).toBe(sales);
    const trend = await salesByPeriod(db, b, { from: '2026-11-01', to: '2027-01-31' }, 'month');
    expect(trend.map((x) => [x.key, x.net])).toEqual([['2026-11', 10_000], ['2026-12', 20_000], ['2027-01', 10_000]]);
  });
  it('T20: a return counts in the month of the return', async () => {
    const p = await product('Cup', 80, 50);
    on('2026-11-20'); const bill = await sell([[p, 5]]); on('2026-12-04'); await giveBack(bill.id, 1, 2);
    expect((await pl(month('2026-11'))).netSales).toBe(40_000); expect((await pl(month('2026-12'))).netSales).toBe(-16_000);
  });
});

describe('best sellers', () => {
  it('T22: the plan’s December, all three rankings, and the P&L after ₹90 of damage', async () => {
    const rice = await product('Rice', 60, 50, { unit: 'KG' }), oil = await product('Oil', 180, 150, { unit: 'L' }), soap = await product('Soap', 40, 30), pen = await product('Pen', 10, 6), cup = await product('Cup', 80, 50), bulb = await product('Bulb', 100, 70);
    on('2026-11-24'); await buy([[rice, 100, 50], [oil, 50, 150], [soap, 200, 30], [pen, 200, 6], [cup, 20, 50], [bulb, 20, 70]]);
    on('2026-11-25'); const old = await sell([[cup, 5]]);
    on('2026-12-02'); await sell([[rice, 62.5], [oil, 20]]); const soaps = await sell([[soap, 100]]); await sell([[pen, 150]]); const bulbs = await sell([[bulb, 10]]);
    on('2026-12-10'); await giveBack(soaps.id, 1, 10); await giveBack(old.id, 1, 2); await cancelInvoice(db, admin, { id: bulbs.id, reason: 'not wanted', refund: 'CASH' }); await adjust(soap, -3);

    const best = await bestSellers(db, b, '2026-12-01');
    expect(best.byValue.map((x) => [x.rank, x.name, x.qty, x.net, x.cost, x.profit])).toEqual([
      [1, 'Rice', 62_500, 375_000, 312_500, 62_500], [2, 'Oil', 20_000, 360_000, 300_000, 60_000], [2, 'Soap', 90_000, 360_000, 270_000, 90_000], [4, 'Pen', 150_000, 150_000, 90_000, 60_000]]);
    expect(best.byQty.map((u) => [u.unit, u.rows.map((x) => [x.rank, x.name])])).toEqual([['KG', [[1, 'Rice']]], ['L', [[1, 'Oil']]], ['PCS', [[1, 'Pen'], [2, 'Soap']]]]);
    expect(best.byProfit.map((x) => [x.rank, x.name])).toEqual([[1, 'Soap'], [2, 'Rice'], [3, 'Oil'], [3, 'Pen']]);

    const all = (await run('best-sellers', month('2026-12'))).tables.at(-1)!;
    expect(all.rows.map((r) => [r.cells.rank, r.cells.name, r.cells.margin])).toEqual([['1', 'Rice', '16.7%'], ['2', 'Oil', '16.7%'], ['2', 'Soap', '25.0%'], ['4', 'Pen', '40.0%'], ['—', 'Cup', '—']]);
    expect(all.rows.at(-1)!.cells).toMatchObject({ qty: -2_000, net: -16_000, cost: -10_000, profit: -6_000 });
    expect(all.foot[0]!.cells).toMatchObject({ net: 1_229_000, cost: 962_500, profit: 266_500, margin: '21.7%' });

    expect(await pl(month('2026-12'))).toMatchObject({ netSales: 1_229_000, cogs: 962_500, stockLoss: 9_000, grossProfit: 257_500 });
    const [products] = (await run('profit-products', month('2026-12'))).tables;
    expect(products!.foot.map((r) => [r.cells.name, r.cells.profit])).toEqual([['Gross profit on sales', 266_500], ['Less: stock loss and cost differences', -9_000], ['Gross profit, as in Profit and loss', 257_500]]);
    expect(await reconcile(db, b)).toEqual([]);
  });
  it('T8, T37, T36: a missing cost is flagged, never ranked by profit, and stays flagged after a cost is added', async () => {
    const good = await product('Shirt', 100, 80), bad = await product('Scarf', 100);
    on('2026-12-03'); await sell([[good, 1], [bad, 1]]);
    await db.product.update({ where: { id: bad }, data: { purchasePrice: 40 } });
    const best = await bestSellers(db, b, '2026-12-01');
    expect(best.byProfit.map((x) => x.name)).toEqual(['Shirt']); expect(best.costMissing.map((x) => x.name)).toEqual(['Scarf']);
    const r = await run('best-sellers', month('2026-12'), { by: 'profit' });
    expect(r.tables.map((t) => t.title)).toEqual(['Top 10 by gross profit', 'Cost missing (not ranked)', 'All products, ranked by sales value']);
    expect(r.warnings).toEqual(['Profit is incomplete: 1 sale worth ₹100.00 has no cost. Real profit is probably lower than shown.']);
    for (const id of ['profit-products', 'profit-bills'] as const) expect(col((await run(id, month('2026-12'))).tables[0]!, 'profit'), id).toContain('Cost missing');
    on('2026-12-04'); await sell([[bad, 1]]); expect((await pl(month('2026-12'))).missing).toMatchObject({ sales: 1, value: 10_000 });
  });
});

describe('who may see what', () => {
  const ids = Object.keys(REPORTS) as ReportId[];
  it('T28: Billing Staff get only their own sales; everything else is refused', async () => {
    const p = await product('Kurta', 100, 60);
    on('2026-12-05'); await sell([[p, 1]]); const mine = await sell([[p, 2]], { by: staff }); await giveBack(mine.id, 1, 1, { by: staff });
    expect(reportsFor(staff).map((r) => r.id)).toEqual(['my-sales']);
    for (const id of ids.filter((x) => x !== 'my-sales')) await expect(run(id, month('2026-12'), { user: staff }), id).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    const r = await run('my-sales', month('2026-12'), { user: staff });
    expect(col(r.tables[0]!, 'total').sort()).toEqual([-10_000, 20_000]); expect(r.tables[0]!.foot[0]!.cells.total).toBe(10_000);
    await expect(adminDashboard(db, staff, month('2026-12'))).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    expect((await staffDashboard(db, staff)).sales).toMatchObject({ bills: 1, returns: 1, total: 10_000 });
  });
  it('T27: no cost, value or profit in anything Billing Staff receive, also in the Excel file', async () => {
    const p = await product('Kurta', 100, 61.37, { low: 5 });
    on('2026-12-05'); await sell([[p, 2]], { by: staff });
    const range = month('2026-12'), r = await run('my-sales', range, { user: staff }), sent = JSON.stringify([r, await staffDashboard(db, staff)]) + JSON.stringify(readXlsx(toXlsx(reportSheet('my-sales', range, r, 'Shop'))));
    expect(sent).not.toMatch(/cost|profit|margin|avg|61\.37|6137|12274|122\.74/i);
  });
  it('T29: another shop sees none of it, in any report', async () => {
    const p = await product('Kurta', 100, 60, { gst: 5, low: 50 });
    on('2026-12-05'); await buy([[p, 10, 60]]); const bill = await sell([[p, 2]], { partyId: customer, payments: [] }); await giveBack(bill.id, 1, 1); await spend('Rent', 5_000); await adjust(p, -1);
    const other = await shop('z'), range = month('2026-12');
    for (const id of ids) for (const t of (await run(id, range, { user: other.admin })).tables) for (const row of [...t.rows, ...t.foot]) {
      expect(Object.values(row.cells).filter((v) => typeof v === 'number' && v !== 0), `${id}: ${t.title ?? ''}`).toEqual([]);
      expect(Object.values(row.cells).some((v) => Object.is(v, -0)), `${id}: minus zero`).toBe(false);
      expect(JSON.stringify(row.cells)).not.toMatch(/Kurta|Rent|a customer|a supplier/);
    }
    const d = await adminDashboard(db, other.admin, range);
    expect([d.sales.total, d.purchases, d.profit.netProfit, d.top.length, d.customers.due]).toEqual([0, 0, 0, 0, 0]);
  });
  it('unknown report names, dates and pages are harmless', () => {
    for (const id of ['constructor', '__proto__', 'nope']) expect(isReport(id)).toBe(false);
    const today = '2026-12-25';
    expect(readRange({ range: 'custom', from: '2026-12-31', to: '2026-12-01' }, 'month', today)).toMatchObject({ preset: 'custom', from: '2026-12-01', to: '2026-12-31' });
    expect(readRange({ range: 'custom', from: '2026-13-01', to: 'x' }, 'month', today)).toEqual({ preset: 'month', from: '2026-12-01', to: today });
    for (const range of ['toString', '__proto__']) expect(readRange({ range }, 'month', today)).toMatchObject({ preset: 'month', from: '2026-12-01' });
    expect(readRange({ range: 'fy' }, 'month', '2027-02-10')).toMatchObject({ from: '2026-04-01' }); expect(readRange({ range: 'last-month' }, 'month', '2027-01-31')).toMatchObject({ from: '2026-12-01', to: '2026-12-31' });
    expect(readAsk('best-sellers', { month: '2026-02', by: 'x', page: '-3' }, today)).toEqual({ range: { from: '2026-02-01', to: '2026-02-28' }, by: 'value', page: 1 });
    expect(readAsk('sales-trend', {}, today).range).toEqual({ from: '2026-01-01', to: today }); expect(readAsk('sales-trend', {}, '2027-03-31').range.from).toBe('2026-04-01');
  });
});

describe('GST summary and money', () => {
  it('GST by rate and HSN, worked out by hand: sales less returns, purchases less returns', async () => {
    await wipe(db); await setUp({ gst: true, inclusive: true });
    const kurta = await product('Kurta', 1050, 0, { gst: 5, hsn: '6211' }), coat = await product('Coat', 1180, 0, { gst: 18, hsn: '6201' });
    on('2026-12-01'); const p = await buy([[kurta, 10, 500, 500], [coat, 10, 600, 1800]]); await buy([[coat, 1, 100, 1800]], { notClaimable: true });
    on('2026-12-02'); const bill = await sell([[kurta, 3], [coat, 1]]); await giveBack(bill.id, 1, 1); await sell([[coat, 1]], { isGst: false });
    const l = await db.purchaseLine.findFirstOrThrow({ where: { purchaseId: p.id, lineNo: 1 } });
    await createPurchaseReturn(db, admin, { clientRequestId: uuid(), purchaseId: p.id, reason: 'torn', refund: null, confirmNegative: false, lines: [{ lineId: l.id, qty: 2000 }] });
    await spend('Rent', 11_800, { gst: 1_800 });

    const r = await run('gst', month('2026-12')), [sales, bought, hsn] = r.tables, pick = (t: ReportTable, first: string) => [...t.rows, ...t.foot].map((x) => [x.cells[first], x.cells.taxable, x.cells.cgst, x.cells.sgst, x.cells.igst]);
    expect(r.notes).toEqual(['For reference. Verify with your accountant.', 'GST typed on expenses in this period: ₹18.00. It is not in these tables.']);
    expect(pick(sales!, 'rate')).toEqual([['5%', 200_000, 5_000, 5_000, 0], ['18%', 100_000, 9_000, 9_000, 0], ['Bills without GST', 118_000, 0, 0, 0], ['Total', 418_000, 14_000, 14_000, 0]]);
    expect(pick(bought!, 'rate')).toEqual([['5%', 400_000, 10_000, 10_000, 0], ['18%', 610_000, 54_900, 54_900, 0], ['Total', 1_010_000, 64_900, 64_900, 0]]);
    expect(col(bought!, 'lost')).toEqual([0, 1_800]);
    expect(pick(hsn!, 'hsn')).toEqual([['6201', 100_000, 9_000, 9_000, 0], ['6211', 200_000, 5_000, 5_000, 0], ['Total', 300_000, 14_000, 14_000, 0]]);
    expect(await reconcile(db, b)).toEqual([]);
  });
  it('payment modes and day summary: split bill, credit, refund, older bill paid, cash adds up', async () => {
    const p = await product('Kurta', 100, 60);
    on('2026-12-04'); await sell([[p, 1]]);
    on('2026-12-05'); const split = await sell([[p, 3]], { payments: [{ mode: 'UPI', amount: 10_000 }, { mode: 'CASH', amount: 20_000 }] }); await sell([[p, 2]], { partyId: customer, payments: [{ mode: 'CARD', amount: 5_000 }] });
    await giveBack(split.id, 1, 1); await spend('Tea', 1_500); await receivePayment(db, admin, { clientRequestId: uuid(), partyId: customer, date: '2026-12-05', amount: 4_000, mode: 'CASH', reference: '', allocations: null });
    const day = { from: '2026-12-05', to: '2026-12-05' }, [modes] = (await run('sales-modes', day)).tables;
    expect(modes!.rows.map((r) => [r.cells.name, r.cells.bills, r.cells.sales, r.cells.returns])).toEqual([['Cash', 1, 20_000, 10_000], ['UPI', 1, 10_000, 0], ['Card', 1, 5_000, 0], ['Bank', 0, 0, 0], ['Pay later (credit)', 1, 15_000, 0]]);
    expect(modes!.foot[0]!.cells.net).toBe((await run('sales', day)).tables[0]!.foot[0]!.cells.total);
    const [sales, money, cash] = (await run('day-summary', day)).tables;
    expect(col(sales!, 'amount')).toEqual([50_000, -10_000, 40_000]);
    expect(money!.rows.map((r) => [r.cells.in, r.cells.out, r.cells.expenses])).toEqual([[24_000, 10_000, 1_500], [10_000, 0, 0], [5_000, 0, 0], [0, 0, 0]]);
    expect(col(cash!, 'amount')).toEqual([10_000, 24_000, -10_000, -1_500, 22_500]);
  });
  it('long lists are paged, with totals over everything; the Excel file has every row', async () => {
    const p = await product('=Kurta', 100, 60); on('2026-12-05'); for (let i = 0; i < 53; i++) await sell([[p, 1]]);
    const day = { from: '2026-12-05', to: '2026-12-05' }, two = (await run('sales', day, { page: 2 })).tables[0]!;
    expect([two.rows.length, two.count, two.foot[0]!.cells.total]).toEqual([3, 53, 530_000]);
    const file = readXlsx(toXlsx(reportSheet('sales', day, await run('sales', day), 'Shop'))); expect(file.filter((r) => r.some((c) => c.startsWith('INV/')))).toHaveLength(53); expect(file.at(-1)).toEqual(['Total', '', '', '', '5300.00', '0.00', '0.00', '5300.00', '0.00']);
    const profit = readXlsx(toXlsx(reportSheet('profit-products', day, await run('profit-products', day), 'Shop'))); expect(profit.find((r) => r[0] === '=Kurta')).toEqual(['=Kurta', '53', 'PCS', '5300.00', '3180.00', '2120.00', '0.4']);
  });
});

describe('a mixed three months', () => {
  it('every report agrees with the ledger to the paisa, for months and for odd date ranges', async () => {
    await wipe(db); await setUp({ gst: true, inclusive: true });
    let seed = 20261225; const rnd = (n: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 4294967296) * n); }; // repeatable
    const items = [await product('Kurta', 1049.5, 612.33, { gst: 5, hsn: '6211' }), await product('Coat', 2999, 0, { gst: 18, hsn: '6201' }), await product('Cloth', 149.99, 77.77, { gst: 5, unit: 'M', hsn: '5208' }), await product('Pin', 3.33, 0)];
    const bills: string[] = [], purchases: string[] = [], spent: string[] = [], attempt = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { if (!(e as { code?: string }).code) throw e; } };
    const far = (await db.party.create({ data: { businessId: b, kind: 'CUSTOMER', name: 'Mumbai buyer', stateCode: '27' } })).id;
    const done: Record<string, number> = {}, count = (k: string) => { done[k] = (done[k] ?? 0) + 1; };
    for (let i = 0; i < 160; i++) {
      on(addDays('2026-10-01', Math.floor((i * 91) / 160))); const what = rnd(20), item = () => items[rnd(4)]!, n = () => 1 + rnd(4000) / 1000;
      if (what < 8) await attempt(async () => { bills.push((await sell([[item(), n(), { discount: rnd(3) ? null : { type: 'PERCENT', value: 1 + rnd(2000) } }], [item(), n()]], { billDiscount: rnd(3) ? null : { type: 'AMOUNT', value: 1 + rnd(5000) }, isGst: !!rnd(6), by: admin, partyId: rnd(4) ? customer : far, payments: rnd(3) ? [{ mode: 'UPI', amount: 1 + rnd(200) }, { mode: 'CASH', amount: rnd(2) ? 10_000_000 : 5_000 }] : [] })).id); count('sale'); });
      else if (what < 11) await attempt(async () => { purchases.push((await buy([[item(), n() * 2, 1 + rnd(90_000) / 100, 500], [item(), n(), 1 + rnd(900) / 100, 1800]], { notClaimable: !rnd(3) })).id); count('purchase'); });
      else if (what < 13 && bills.length) await attempt(async () => { await giveBack(bills[rnd(bills.length)]!, 1 + rnd(2), 0.5 + rnd(1500) / 1000, { refund: rnd(2) ? 'CASH' : 'CREDIT' }); count('return'); });
      else if (what < 15 && bills.length) await attempt(async () => { await cancelInvoice(db, admin, { id: bills[rnd(bills.length)]!, reason: 'mistake', refund: rnd(2) ? 'UPI' : 'CREDIT' }); count('cancel'); });
      else if (what === 15 && purchases.length) await attempt(async () => { const l = await db.purchaseLine.findFirstOrThrow({ where: { purchaseId: purchases[rnd(purchases.length)]! } }); await createPurchaseReturn(db, admin, { clientRequestId: uuid(), purchaseId: l.purchaseId, reason: 'torn', refund: null, confirmNegative: true, lines: [{ lineId: l.id, qty: 1 + rnd(1500) }] }); count('purchase return'); });
      else if (what === 16 && purchases.length) await attempt(async () => { await cancelPurchase(db, admin, { id: purchases[rnd(purchases.length)]!, reason: 'mistake', refund: null, confirmNegative: true }); count('purchase cancel'); });
      else if (what === 17) { await adjust(item(), rnd(2) ? -0.777 : 0.333); count('adjust'); }
      else if (what === 18) { spent.push((await spend(['Rent', 'Tea'][rnd(2)]!, 1_000 + rnd(9_000), { gst: rnd(2) ? 101 : undefined })).id); count('expense'); if (!rnd(3)) await cancelExpense(db, admin, { id: spent.at(-1)!, reason: 'typed twice' }); }
      else if (what === 19) await attempt(async () => { await receivePayment(db, admin, { clientRequestId: uuid(), partyId: customer, date: new Date().toISOString().slice(0, 10), amount: 1 + rnd(90_000), mode: 'CASH', reference: '', allocations: null }); count('payment'); });
    }
    for (const k of ['sale', 'purchase', 'return', 'cancel', 'purchase return', 'purchase cancel', 'adjust', 'expense', 'payment']) expect(done[k] ?? 0, k).toBeGreaterThan(0);
    const all = { from: '2026-10-01', to: '2026-12-31' };
    on('2026-12-31');
    expect(await reconcile(db, b)).toEqual([]);

    const whole = await pl(all), months = [];
    for (const m of ['2026-10', '2026-11', '2026-12']) months.push(await pl(month(m)));
    expect(months.reduce((a, m) => a + m.netProfit, 0)).toBe(whole.netProfit);
    for (let i = 0; i < 8; i++) { const from = addDays('2026-10-01', rnd(60)); await pl({ from, to: addDays(from, rnd(30)) }); }
    expect((await salesByPeriod(db, b, all, 'month')).map((x) => [x.net, x.profit])).toEqual(months.map((m) => [m.netSales, m.grossProfit]));
    expect((await salesByPeriod(db, b, all, 'day')).reduce((a, d) => a + d.profit, 0)).toBe(whole.grossProfit);

    const foot = async (id: ReportId, key: string, table = 0) => (await run(id, all)).tables[table]!.foot[0]!.cells[key];
    for (const id of ['profit-products', 'profit-bills'] as const) { const [t] = (await run(id, all)).tables; expect([(t!.foot[0]!.cells.net as number) + (t!.foot[1]!.cells.net as number), t!.foot[3]!.cells.profit], id).toEqual([whole.netSales, whole.grossProfit]); }
    for (const id of ['sales-products', 'sales-sizes', 'sales-colours'] as const) expect(await foot(id, 'net'), id).toBe(whole.netSales); expect(await foot('gst', 'taxable')).toBe(whole.netSales);
    const total = await foot('sales', 'total'); expect(await foot('sales-modes', 'net')).toBe(total); expect(await foot('sales-staff', 'net')).toBe(total);
    expect(await foot('purchases-suppliers', 'total')).toBe(await foot('purchases', 'total')); expect(await foot('expenses', 'amount')).toBe(whole.expenseTotal);

    const balance = async (code: string) => { const s = await db.ledgerEntry.aggregate({ where: { account: { businessId: b, code } }, _sum: { debit: true, credit: true } }); return paiseOf(s._sum.debit) - paiseOf(s._sum.credit); };
    expect(await foot('stock', 'value')).toBe(await balance('INVENTORY')); expect(await foot('outstanding', 'total')).toBe(await balance('AR')); expect(await foot('outstanding', 'total', 1)).toBe(0 - (await balance('AP')));
    for (const k of ['cgst', 'sgst', 'igst'] as const) expect(await foot('gst', k), k).toBe(0 - (await balance(`GST_OUT_${k.toUpperCase()}`)));
    expect(await foot('gst', 'igst')).toBeGreaterThan(0);
    const cash = (await moneyAccounts(db, b)).find((a) => a.code === 'CASH')!.balance, summary = (await run('day-summary', all)).tables[2]!;
    expect(summary.rows.map((r) => r.cells.label)).not.toContain('Opening balances and other changes'); expect(summary.rows.at(-1)!.cells.amount).toBe(cash);

    const d = await adminDashboard(db, admin, all, '2026-12-31');
    expect([d.agrees, d.sales.total, d.purchases, d.customers.due - d.customers.advance, d.days.length]).toEqual([true, total, await foot('purchases', 'total'), await balance('AR'), 30]);
  }, 180_000);
});

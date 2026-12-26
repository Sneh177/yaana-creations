// Goods without a purchase cost never turn into profit (owner's must-fix, Phase 8). The stock without a cost is made with moveStock,
// because the product form, the import and stock adjustments no longer allow it.
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { paiseOf } from '@/lib/money';
import { ymd } from '@/lib/dates';
import { EMPTY } from '@/app/(app)/products/_lib/rules';
import { cancelInvoice } from '@/server/services/billing';
import { reconcile } from '@/server/services/catalog';
import type { Actor } from '@/server/services/core';
import { adminDashboard } from '@/server/services/dashboard';
import { createProduct, importProducts, updateProduct } from '@/server/services/products';
import { createPurchase, createPurchaseReturn } from '@/server/services/purchases';
import { toXlsx } from '@/lib/xlsx';
import { readXlsx } from '../xlsx';
import { agrees, ledgerProfit, profitAndLoss, reportSheet, runReport, type ReportId } from '@/server/services/reports';
import { createSalesReturn } from '@/server/services/returns';
import { stockHistory } from '@/server/services/stock-admin';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';
import { kit, type TestProduct } from './billing-kit';

const db = testDb(), k = kit(db); let b = '', admin: Actor, supplier = '';
const today = { from: ymd(), to: ymd() };
beforeEach(async () => {
  await wipe(db); b = (await makeBusiness(db)).id; await db.business.update({ where: { id: b }, data: { negativeStock: 'ALLOW' } });
  admin = { id: (await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN')).id, businessId: b, role: 'ADMIN' }; k.use(admin);
  supplier = (await db.party.create({ data: { businessId: b, kind: 'SUPPLIER', name: 'Mills', stateCode: '24' } })).id;
});
afterEach(async () => { expect(await reconcile(db, b)).toEqual([]); expect(agrees(await pl(), await ledgerProfit(db, b, today))).toBe(true); });
afterAll(() => db.$disconnect());

const pl = () => profitAndLoss(db, b, today);
const stock = async (p: TestProduct) => { const x = await db.product.findUniqueOrThrow({ where: { id: p.id } }); return [Number(x.stockQty), Number(x.avgCost)]; };
/** The Admin types a purchase price in the product form. */
const price = (p: TestProduct, purchase: string) => updateProduct(db, admin, { id: p.id, active: true, raw: { ...EMPTY, name: `P ${p.id.slice(0, 6)}`, gst: '0', price: String(p.price / 100), purchase } });
const buy = (p: TestProduct, qty: number, rupees: number) => createPurchase(db, admin, { clientRequestId: uuid(), supplierId: supplier, supplierBillNo: '', billDate: ymd(), gstNotClaimable: false, billTotal: null, payment: null, confirmDuplicate: true, lines: [{ productId: p.id, qty: qty * 1000, price: rupees * 100, discount: null, gstRate: 0 }] });
const cancel = (id: string) => cancelInvoice(db, admin, { id, reason: 'mistake', refund: 'CASH' });
const back = async (id: string, qty: number) => createSalesReturn(db, admin, { clientRequestId: uuid(), invoiceId: id, reason: 'too big', refund: 'CASH', lines: [{ invoiceLineId: (await db.invoiceLine.findFirstOrThrow({ where: { invoiceId: id } })).id, qty: qty * 1000 }] });

describe('no new stock without a cost', () => {
  it('product form and import refuse opening stock without a purchase price, and save nothing', async () => {
    const add = (purchase: string) => createProduct(db, admin, { id: uuid(), active: true, raw: { ...EMPTY, name: 'Kurta', price: '100', stock: '5', purchase } });
    for (const p of ['', '0']) await expect(add(p)).rejects.toMatchObject({ code: 'VALIDATION', fieldErrors: { purchase: expect.stringContaining('Opening stock needs a cost') } });
    const r = await importProducts(db, admin, 'Name,Selling price,GST %,Purchase price,Opening stock\nA,100,5,,5\nB,100,5,60,5\nC,100,5,,\n', null);
    expect(r).toMatchObject({ ready: 2, errors: [{ row: 2, messages: [expect.stringContaining('Purchase price:')] }] });
    expect([await db.product.count(), await db.stockMovement.count()]).toEqual([0, 0]);
  });
});

describe('a purchase price for stock that had none', () => {
  it('values the stock on hand as an opening balance; later sales show the right profit; the past stays as it was', async () => {
    const p = await k.product({ price: 100, stock: 10 }), old = await k.sell(p, { qty: 2 });
    await price(p, '60');
    expect(await stock(p)).toEqual([8, 60]); expect(await k.account('OPENING_EQUITY')).toBe(-48_000); expect(await k.account('STOCK_ADJ')).toBe(0);
    await k.sell(p, { qty: 3 });
    expect(await pl()).toMatchObject({ netSales: 50_000, cogs: 18_000, stockLoss: 0, known: { net: 30_000, profit: 12_000 }, missing: { sales: 1, value: 20_000 } });
    expect(Number((await db.invoiceLine.findFirstOrThrow({ where: { invoiceId: old.id } })).unitCost)).toBe(0);
    expect(await db.auditLog.findFirst({ where: { action: 'stock.value' } })).toMatchObject({ entityId: p.id, after: { value: '480.00', unitCost: '60.0000' } });
    expect((await stockHistory(db, admin, p.id, 1, 9)).rows.find((r) => r.type === 'Cost added to stock')).toMatchObject({ qty: 0, balance: 8000 });
    await price(p, '75'); expect(await stock(p)).toEqual([5, 60]); // a known cost is never changed by typing
  });
  it('goods bought for ₹0 are free and stay free, also after some were sold and came back', async () => {
    const p = await k.product({ price: 100 }); await buy(p, 10, 0); const s = await k.sell(p, { qty: 4 }); await back(s.id, 2);
    await price(p, '60'); expect(await stock(p)).toEqual([8, 0]); expect(await k.account('OPENING_EQUITY')).toBe(0);
  });
  it('a mix: only the part without a cost is valued', async () => {
    const p = await k.product({ price: 100, stock: 10 }); await buy(p, 10, 0); await k.sell(p, { qty: 10 });
    await price(p, '60'); expect(await stock(p)).toEqual([10, 30]); expect(await k.account('OPENING_EQUITY')).toBe(-30_000);
  });
  it('returned free goods leave the uncosted part alone', async () => {
    const p = await k.product({ price: 100, stock: 5 }), x = await buy(p, 5, 0), l = await db.purchaseLine.findFirstOrThrow({ where: { purchaseId: x.id } });
    await createPurchaseReturn(db, admin, { clientRequestId: uuid(), purchaseId: x.id, reason: 'torn', refund: null, confirmNegative: false, lines: [{ lineId: l.id, qty: 5000 }] });
    await price(p, '60'); expect(await stock(p)).toEqual([5, 60]);
  });
  it('a price typed before this rule existed is used at the next sale, without a false stock gain', async () => {
    const p = await k.product({ price: 100, stock: 10, purchasePrice: 60 }); await k.sell(p, { qty: 1 });
    expect(await pl()).toMatchObject({ cogs: 6_000, stockLoss: 0, netProfit: 4_000 }); expect(await stock(p)).toEqual([9, 60]);
  });
  it('without any price, the first purchase bill gives the cost: the average is not diluted by ₹0', async () => {
    const p = await k.product({ price: 100, stock: 10 }); await buy(p, 10, 70); expect(await stock(p)).toEqual([20, 70]); expect(await k.account('OPENING_EQUITY')).toBe(-70_000);
  });
});

describe('returns and cancellations of sales without a cost leave no profit behind', () => {
  for (const [name, undo] of [['return', (id: string) => back(id, 4)], ['cancellation', cancel]] as const) {
    it(`${name} before and after the cost is known`, async () => {
      const p = await k.product({ price: 100, stock: 10 }), a = await k.sell(p, { qty: 4 }), c = await k.sell(p, { qty: 4 });
      await undo(a.id); expect(await stock(p)).toEqual([6, 0]);
      await price(p, '60'); await undo(c.id);
      expect(await stock(p)).toEqual([10, 60]); expect(await pl()).toMatchObject({ netSales: 0, cogs: 0, stockLoss: 0, netProfit: 0 }); expect(await k.account('OPENING_EQUITY')).toBe(-60_000);
    });
    it(`${name} of goods sold below zero: the loss booked by the purchase is taken back`, async () => {
      const p = await k.product({ price: 100 }), a = await k.sell(p, { qty: 4 }); await buy(p, 10, 60); expect((await pl()).stockLoss).toBe(24_000);
      await undo(a.id); expect(await stock(p)).toEqual([10, 60]); expect(await pl()).toMatchObject({ stockLoss: 0, netProfit: 0 }); expect(await k.account('OPENING_EQUITY')).toBe(0);
    });
  }
  it('part from stock, part below zero, returned in two steps', async () => {
    const p = await k.product({ price: 100, stock: 3 }), a = await k.sell(p, { qty: 5 }); await buy(p, 10, 60); expect(await stock(p)).toEqual([8, 60]);
    await back(a.id, 1); await back(a.id, 4);
    expect(await stock(p)).toEqual([13, 60]); expect(await pl()).toMatchObject({ stockLoss: 0, netProfit: 0 }); expect(await k.account('OPENING_EQUITY')).toBe(-18_000);
  });
});

describe('profit with missing costs never looks final', () => {
  const report = (id: ReportId) => runReport(db, admin, id, { range: today });
  it('profit and loss, Excel and dashboard', async () => {
    const good = await k.product({ price: 100, stock: 5, cost: 80 }), bad = await k.product({ price: 100, stock: 5 });
    await k.sell(good); expect((await report('profit-loss')).tables[0]!.rows.at(-1)!.cells.label).toBe('Net profit'); expect((await report('profit-loss')).missingCost).toBe(false);
    await k.sell(bad);
    const r = await report('profit-loss'), rows = r.tables[0]!.rows.map((x) => [x.cells.label, x.cells.amount]);
    expect(r.warnings).toEqual(['Profit is incomplete: 1 sale worth ₹100.00 has no cost. Real profit is probably lower than shown.']); expect(r.missingCost).toBe(true);
    expect(rows).toContainEqual(['Profit on sales with a known cost (margin 20.0%)', 2_000]); expect(rows).toContainEqual(['Sales with no cost, profit not known', 10_000]);
    expect(rows.at(-1)).toEqual(['Net profit, incomplete', 12_000]);
    const file = readXlsx(toXlsx(reportSheet('profit-loss', today, r, 'Shop'))); expect(file.flat().join()).toContain('Profit is incomplete'); expect(file.at(-1)).toEqual(['Net profit, incomplete', '120.00']);
    expect((await adminDashboard(db, admin, today)).profit).toMatchObject({ known: { net: 10_000, profit: 2_000 }, missing: { sales: 1 } });
  });
  it('lists never print ₹0.00 as a cost, and total what is known apart', async () => {
    const good = await k.product({ price: 100, stock: 5, cost: 80 }), bad = await k.product({ price: 100, stock: 5 }); await k.sell(good); const s = await k.sell(bad, { qty: 2 }); await back(s.id, 1);
    for (const id of ['profit-products', 'profit-bills', 'best-sellers'] as const) {
      const r = await report(id), t = r.tables.at(-1)!, row = t.rows.find((x) => x.cells.profit === 'Cost missing')!;
      expect(row.cells, id).toMatchObject({ net: 10_000, cost: '—', margin: '—' });
      expect(t.foot.slice(0, 2).map((x) => [x.cells.name ?? x.cells.date, x.cells.net, x.cells.cost, x.cells.profit]), id).toEqual([['Sales with a known cost', 10_000, 8_000, 2_000], ['Sales with no cost', 10_000, '—', 'Cost missing']]);
      expect(r.missingCost, id).toBe(true);
    }
    expect((await report('stock')).tables[0]!.rows.map((x) => x.cells.avg).sort()).toEqual([800_000, 'Cost missing']);
    expect((await report('stock-movements')).tables[0]!.rows.filter((x) => x.cells.unitCost === 0 || x.cells.value === 0)).toEqual([]);
    expect((await report('sales-trend')).tables[0]!.rows.at(-1)!.cells).toMatchObject({ margin: '—', cost: 8_000 });
  });
  it('a sale paid in money, not cost, is still counted: sales and cash are untouched', async () => {
    const bad = await k.product({ price: 100, stock: 5 }); await k.sell(bad); expect(await k.account('SALES')).toBe(-10_000); expect(await k.account('CASH')).toBe(10_000);
    expect(paiseOf((await db.invoice.findFirstOrThrow()).costTotal)).toBe(0);
  });
});

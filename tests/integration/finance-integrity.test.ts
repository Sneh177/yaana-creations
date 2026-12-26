// Hand-worked money cases, races and historical integrity (Phase 8). Every figure in the first part was worked out on paper.
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelInvoice } from '@/server/services/billing';
import { reconcile } from '@/server/services/catalog';
import type { Actor } from '@/server/services/core';
import { createExpense } from '@/server/services/expenses';
import { receivePayment } from '@/server/services/payments';
import { printableCreditNote, printableDebitNote, printableInvoice, printableReceipt } from '@/server/services/print';
import { createPurchase, createPurchaseReturn } from '@/server/services/purchases';
import { profitAndLoss, runReport, type ReportId } from '@/server/services/reports';
import { createSalesReturn } from '@/server/services/returns';
import { ymd } from '@/lib/dates';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';
import { kit } from './billing-kit';

const db = testDb(), k = kit(db); let b = '', admin: Actor, till: Actor, supplier = '';
const at = (iso: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) });
beforeEach(async () => {
  await wipe(db); b = (await makeBusiness(db)).id; await db.business.update({ where: { id: b }, data: { gstRegistered: true, pricesIncludeTax: true, gstin: '24ABCDE1234F1Z5' } });
  admin = { id: (await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN')).id, businessId: b, role: 'ADMIN' }; till = { id: (await makeUser(db, b, 'till', 'right-pass-1')).id, businessId: b, role: 'STAFF' }; k.use(admin);
  supplier = (await db.party.create({ data: { businessId: b, kind: 'SUPPLIER', name: 'Mills', stateCode: '24' } })).id;
});
afterEach(async () => { vi.useRealTimers(); expect(await reconcile(db, b)).toEqual([]); });
afterAll(() => db.$disconnect());

const code = (p: Promise<unknown>) => p.then(() => 'OK', (e) => (e as { code?: string }).code ?? String(e));
const back = async (id: string, qty: number, refund: 'CASH' | 'CREDIT' = 'CASH') => createSalesReturn(db, admin, { clientRequestId: uuid(), invoiceId: id, reason: 'too big', refund, lines: [{ invoiceLineId: (await db.invoiceLine.findFirstOrThrow({ where: { invoiceId: id } })).id, qty: qty * 1000 }] });
const buy = (productId: string, billDate: string) => createPurchase(db, admin, { clientRequestId: uuid(), supplierId: supplier, supplierBillNo: 'M-1', billDate, gstNotClaimable: false, billTotal: null, payment: { mode: 'CASH', reference: '', amount: 10_000 }, confirmDuplicate: false, lines: [{ productId, qty: 5000, price: 6_000, discount: null, gstRate: 500 }] });

describe('worked by hand', () => {
  it('a return after the price and GST rate changed gives back what was charged: 2 × ₹105 with 5% inside, one comes back', async () => {
    const p = await k.product({ price: 105, gst: 5, stock: 10, cost: 60 }), x = await k.sell(p, { qty: 2 });
    await db.product.update({ where: { id: p.id }, data: { salePrice: 236, gstRate: 18, purchasePrice: 90 } });
    const r = await back(x.id, 1); expect(r).toMatchObject({ total: 10_500, refunded: 10_500 });
    const s = await db.salesReturn.findUniqueOrThrow({ where: { id: r.id } }); expect([s.taxableTotal, s.cgstTotal, s.sgstTotal, s.costTotal].map(Number)).toEqual([100, 2.5, 2.5, 60]);
  });
  it('a March bill cancelled in May leaves March; the cash goes out in May', async () => {
    at('2026-03-20T06:00:00Z'); const p = await k.product({ price: 105, gst: 5, stock: 10, cost: 60 }), x = await k.sell(p, { qty: 2 }); await k.sell(p);
    const month = (m: string, last: number) => profitAndLoss(db, b, { from: `2026-${m}-01`, to: `2026-${m}-${last}` });
    expect(await month('03', 31)).toMatchObject({ netSales: 30_000, cogs: 18_000, netProfit: 12_000 });
    at('2026-05-05T06:00:00Z'); await cancelInvoice(db, admin, { id: x.id, reason: 'mistake', refund: 'CASH' });
    expect(await month('03', 31)).toMatchObject({ netSales: 10_000, cogs: 6_000, netProfit: 4_000 }); expect(await month('05', 31)).toMatchObject({ netSales: 0, netProfit: 0 });
    expect((await db.payment.findFirstOrThrow({ where: { direction: 'OUT' } })).date.toISOString()).toBe('2026-05-05T06:00:00.000Z');
  });
  it('the financial year turns at midnight in India, not in London', async () => {
    const p = await k.product({ price: 100, stock: 10, cost: 60 }), n = async (iso: string) => { at(iso); return (await k.sell(p)).number; };
    expect(await n('2026-03-31T18:29:59Z')).toBe('INV/25-26/0001'); // 31 March 23:59:59
    expect(await n('2026-03-31T18:30:00Z')).toBe('INV/26-27/0001'); // 1 April 00:00
    expect((await k.sell(p, { date: '2026-03-31' })).number).toBe('INV/25-26/0002'); // an earlier bill entered in April
    const pl = (from: string, to: string) => profitAndLoss(db, b, { from, to }); expect((await pl('2025-04-01', '2026-03-31')).netSales).toBe(20_000); expect((await pl('2026-04-01', '2027-03-31')).netSales).toBe(10_000);
  });
});

describe('two at once', () => {
  it('two tills sell the last piece: with "block" one bill, with "warn" the second is asked first', async () => {
    for (const [mode, refused] of [['BLOCK', 'STOCK_INSUFFICIENT'], ['WARN', 'CONFIRM']] as const) {
      await db.business.update({ where: { id: b }, data: { negativeStock: mode } }); const p = await k.product({ price: 100, stock: 1, cost: 60 });
      const r = await Promise.all([admin, till].map((who) => { k.use(who); return code(k.sell(p)); }));
      expect(r.filter((c) => c === 'OK'), mode).toHaveLength(1); expect(r.find((c) => c !== 'OK'), mode).toContain(refused);
      expect(Number((await db.product.findUniqueOrThrow({ where: { id: p.id } })).stockQty)).toBe(0);
    }
  });
  it('two returns of the same last piece: one credit note, money out once', async () => {
    const p = await k.product({ price: 100, stock: 5, cost: 60 }), x = await k.sell(p);
    expect((await Promise.all([1, 2].map(() => code(back(x.id, 1))))).sort()).toEqual(['OK', 'RETURN_QTY_EXCEEDED']); expect(await k.account('CASH')).toBe(0);
  });
  it('a payment and a cancellation of the same bill: the money is kept as credit, or the payment is refused whole', async () => {
    const p = await k.product({ price: 100, stock: 5, cost: 60 }), c = await k.customer({}), x = await k.sell(p, { partyId: c, payments: [] });
    const [paid, cancelled] = await Promise.all([code(receivePayment(db, till, { clientRequestId: uuid(), partyId: c, date: ymd(), amount: 10_000, mode: 'CASH', reference: '', allocations: null })), code(cancelInvoice(db, admin, { id: x.id, reason: 'mistake', refund: 'CREDIT' }))]);
    expect(cancelled).toBe('OK'); expect(['OK', 'CONFLICT']).toContain(paid); const money = paid === 'OK' ? 10_000 : 0;
    expect([await k.account('CASH'), await k.account('AR'), await db.payment.count()]).toEqual([money, 0 - money, money ? 1 : 0]);
  });
});

/** One of everything, dated 10 June. */
async function history() {
  at('2026-06-10T06:00:00Z'); const customer = await k.customer({ name: 'Asha', phone: '9876543210', address: 'Old Lane 1', stateCode: '24' }), p = await k.product({ price: 105, gst: 5, stock: 10, cost: 60 }); await db.product.update({ where: { id: p.id }, data: { hsn: '6204' } });
  const bill = await k.sell(p, { qty: 3, partyId: customer, payments: [{ mode: 'CASH', amount: 20_000 }] }), credit = await back(bill.id, 1, 'CREDIT'), purchase = await buy(p.id, '2026-06-10');
  const debit = await createPurchaseReturn(db, admin, { clientRequestId: uuid(), purchaseId: purchase.id, reason: 'torn', refund: null, confirmNegative: false, lines: [{ lineId: (await db.purchaseLine.findFirstOrThrow()).id, qty: 1000 }] });
  await createExpense(db, admin, { clientRequestId: uuid(), date: '2026-06-10', category: 'Rent', amount: 5_000, gst: null, gstin: '', note: '', mode: 'CASH', accountId: null });
  return { customer, p, bill, credit, debit };
}

describe('history cannot change', () => {
  it('SQL as the user of the app: finished documents, payments, stock, ledger and audit refuse every change and delete', async () => {
    await history(); await db.auditLog.create({ data: { businessId: b, userId: admin.id, action: 'test', entityType: 'Test', entityId: uuid() } });
    const columns: Record<string, string[]> = {
      Invoice: ['"grandTotal" = "grandTotal" + 1', '"taxableTotal" = 0', '"date" = now()', '"number" = \'X\'', '"partyId" = NULL', '"customerName" = \'X\'', '"costTotal" = 0', '"createdById" = gen_random_uuid()'],
      InvoiceLine: ['"qty" = 99', '"unitPrice" = 1', '"taxableValue" = 0', '"cgst" = 0', '"name" = \'X\'', '"hsn" = \'1\'', '"unitCost" = 1', '"costTotal" = 1'],
      SalesReturn: ['"total" = 1', '"costTotal" = 0', '"date" = now()'], SalesReturnLine: ['"qty" = 99', '"costTotal" = 0'],
      Purchase: ['"grandTotal" = 1', '"billDate" = now()', '"supplierBillNo" = \'X\'', '"inventoryValue" = 0'], PurchaseLine: ['"qty" = 99', '"unitCost" = 0', '"costTotal" = 0'],
      PurchaseReturn: ['"total" = 1', '"printInfo" = NULL'], PurchaseReturnLine: ['"qty" = 99', '"costTotal" = 0'],
      Payment: ['"amount" = 1', '"mode" = \'UPI\'', '"date" = now()', '"partyId" = NULL', '"direction" = \'OUT\'', '"printInfo" = \'{}\''], PaymentAllocation: ['"amount" = 1', '"invoiceId" = NULL'],
      Expense: ['"amount" = 1', '"date" = now()', '"gstAmount" = 9'], StockMovement: ['"qtyChange" = 99', '"valueChange" = 0', '"unitCost" = 0', '"date" = now()'],
      Journal: ['"date" = now()', '"memo" = \'X\''], LedgerEntry: ['"debit" = "debit" + 1', '"partyId" = NULL'], AuditLog: ['"action" = \'X\'', '"userId" = NULL', '"after" = NULL'],
    };
    const accepted: string[] = [];
    for (const [table, sets] of Object.entries(columns)) {
      const rows = () => db.$queryRawUnsafe(`SELECT md5(string_agg(t::text, '|' ORDER BY t.id)) AS sum, COUNT(*)::int AS n FROM "${table}" t`), before = await rows();
      expect((before as { n: number }[])[0]!.n, table).toBeGreaterThan(0);
      for (const sql of [...sets.map((s) => `UPDATE "${table}" SET ${s}`), `DELETE FROM "${table}"`]) { const e = await db.$executeRawUnsafe(sql).then(() => null, (x) => String(x)); if (!e?.includes('YC_HISTORY')) accepted.push(`${sql}: ${e?.slice(-160) ?? 'ACCEPTED'}`); }
      expect(await rows(), table).toEqual(before);
    }
    expect(accepted).toEqual([]);
  });

  it('new product, shop and party details change no old bill, reprint, report or profit', async () => {
    const { customer, p, bill, credit, debit } = await history(), range = { from: '2026-06-01', to: '2026-06-30' }; at('2026-07-02T06:00:00Z');
    const all = async () => {
      const ids: ReportId[] = ['sales', 'sales-products', 'sales-modes', 'profit-loss', 'profit-products', 'profit-bills', 'purchases', 'expenses', 'gst'], reports: Record<string, unknown> = {};
      for (const id of ids) reports[id] = (await runReport(db, admin, id, { range })).tables.map((t) => [t.rows.map((r) => r.cells), t.foot.map((r) => r.cells)]);
      return { reports, pl: await profitAndLoss(db, b, range), lines: await db.invoiceLine.findMany(), bill: await printableInvoice(db, b, bill.id), credit: await printableCreditNote(db, b, credit.id), debit: await printableDebitNote(db, b, debit.id),
        receipts: await Promise.all((await db.payment.findMany({ orderBy: { id: 'asc' } })).map((x) => printableReceipt(db, b, x.id, true))) };
    };
    const product = await db.product.findUniqueOrThrow({ where: { id: p.id } }), before = await all();
    await db.product.update({ where: { id: p.id }, data: { name: 'Renamed', hsn: '9999', salePrice: 1, purchasePrice: 1, gstRate: 18, unit: 'MTR' } });
    await db.business.update({ where: { id: b }, data: { name: 'New Shop', address: 'New Road', gstin: '27AAPFU0939F1ZV', stateCode: '27', gstRegistered: false, pricesIncludeTax: false, roundOffEnabled: false } });
    await db.party.updateMany({ data: { name: 'Changed', address: 'New Lane', stateCode: '27', phone: null } });
    const after = await all();
    // Lists show a product and a party under the name they have today; the figures stay. Printed documents keep every word.
    const today = (s: string) => s.replaceAll(`"${product.name}"`, '"Renamed"').replaceAll('"Asha"', '"Changed"').replaceAll('"Mills"', '"Changed"');
    expect(JSON.parse(today(JSON.stringify(after.reports)))).toEqual(JSON.parse(today(JSON.stringify(before.reports))));
    expect(after.pl).toEqual(before.pl); expect(after.lines).toEqual(before.lines); expect(after.bill).toEqual(before.bill); expect(after.credit).toEqual(before.credit); expect(after.debit).toEqual(before.debit);
    expect(before.receipts.length).toBe(2); expect(after.receipts).toEqual(before.receipts);
    expect(customer).toBeTruthy();
  });
});

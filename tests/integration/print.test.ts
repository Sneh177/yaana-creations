// Printed documents, PDF and shared links, made from real bills, returns and payments.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '@/server/services/core';
import { cancelInvoice } from '@/server/services/billing';
import { createSalesReturn } from '@/server/services/returns';
import { createPurchase, createPurchaseReturn } from '@/server/services/purchases';
import { stockHistory } from '@/server/services/stock-admin';
import { printableCreditNote, printableDebitNote, printableInvoice, printableReceipt, type PrintDoc } from '@/server/services/print';
import { revokeShare, sharedInvoice, shareInvoice } from '@/server/services/share';
import { PrintDocument, PrintReceiptDocument, totalRows, upiFor } from '@/components/print/document';
import { invoicePdf } from '@/components/print/invoice-pdf';
import { FORMATS, type Format } from '@/components/print/styles';
import { kit } from './billing-kit';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const db = testDb(), k = kit(db); let b = '', admin: Actor;
const GST = { gstRegistered: true, gstin: '24ABCDE1234F1Z5', upiId: 'shop@okbank', bankDetails: 'Bank A/c 12345\nIFSC TEST0001', invoiceFooter: 'No return after 7 days', address: 'Station Road, Anand' };
const setShop = (data: object) => db.business.update({ where: { id: b }, data });
const html = (doc: PrintDoc, format: Format) => renderToStaticMarkup(createElement(PrintDocument, { doc, format }));
const load = async (id: string) => (await printableInvoice(db, b, id))!;
beforeEach(async () => {
  await wipe(db); b = (await makeBusiness(db)).id;
  admin = { id: (await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN')).id, businessId: b, role: 'ADMIN' }; k.use(admin);
});
afterAll(() => db.$disconnect());

describe('printed bill', () => {
  it('GST bill: titles, GSTIN, HSN, tax, words, bank and terms on A4; totals add up to the stored total', async () => {
    await setShop(GST); const p = await k.product({ price: 118, gst: 18, stock: 10, cost: 77 }); await db.product.update({ where: { id: p.id }, data: { hsn: '6205' } });
    const customer = await k.customer({ phone: '9876543210', stateCode: '24' }), { id, number } = await k.sell(p, { qty: 2, partyId: customer, payments: [] }), d = await load(id);
    expect(d).toMatchObject({ title: 'Tax Invoice', number, taxable: 20_000, cgst: 1800, sgst: 1800, total: 23_600, due: 23_600, taxRows: [{ hsn: '6205', rate: 1800, taxable: 20_000 }] });
    expect(totalRows(d).reduce((a, r) => a + r.amount, 0)).toBe(d.total);
    const a4 = html(d, 'A4');
    for (const t of ['Tax Invoice', '24ABCDE1234F1Z5', 'Asha', '9876543210', '6205', 'Rupees Two Hundred Thirty Six Only', 'IFSC TEST0001', 'No return after 7 days', 'Authorised signature', 'data:image/svg+xml']) expect(a4).toContain(t);
    for (const f of Object.keys(FORMATS) as Format[]) { const h = html(d, f); expect(h).toContain('₹236.00'); expect(h).not.toContain('CANCELLED'); expect(h).toContain('CGST'); }
    expect(JSON.stringify(d)).not.toMatch(/cost|profit|77\.|7700|"[0-9a-f]{8}-[0-9a-f]{4}-/i); // no cost, no internal ids
    expect(upiFor(d)).toMatchObject({ amount: 23_600, upiId: 'shop@okbank' });
  });
  it('a reprint keeps the shop and customer details of the day; the stored copy cannot be edited', async () => {
    await setShop(GST); const p = await k.product({ price: 100, gst: 18, stock: 10, cost: 50 }), customer = await k.customer({ phone: '9876543210', address: 'Old Lane 1' });
    const { id } = await k.sell(p, { qty: 2, partyId: customer, payments: [] }), before = await load(id);
    await setShop({ name: 'New Name', address: 'New Road', gstin: '27AAPFU0939F1ZV', upiId: 'new@okbank' }); await db.party.update({ where: { id: customer }, data: { name: 'Changed', address: 'New Lane 9' } });
    const after = await load(id);
    expect(after.shop).toMatchObject({ name: before.shop.name, address: 'Station Road, Anand', gstin: '24ABCDE1234F1Z5', upiId: 'new@okbank' });
    expect(after.party).toEqual(before.party); expect(after.party).toMatchObject({ address: 'Old Lane 1' });
    const line = await db.invoiceLine.findFirstOrThrow({ where: { invoiceId: id } });
    const r = await createSalesReturn(db, admin, { clientRequestId: crypto.randomUUID(), invoiceId: id, reason: 'wrong size', refund: 'CREDIT', lines: [{ invoiceLineId: line.id, qty: 1000 }] } as never);
    expect(await printableCreditNote(db, b, r.id)).toMatchObject({ shop: { name: 'New Name', address: 'New Road' }, against: { number: before.number } }); // a credit note made today shows today's shop
    await expect(db.invoice.update({ where: { id }, data: { printInfo: {} } })).rejects.toThrow('YC_HISTORY');
  });
  it('non-GST: "Bill" with no tax columns; no UPI code when nothing is due', async () => {
    await setShop({ upiId: 'shop@okbank' }); const p = await k.product({ price: 99, stock: 5 }), { id } = await k.sell(p), d = await load(id);
    expect(d).toMatchObject({ title: 'Bill', due: 0, settled: [{ label: 'Paid by Cash', amount: 9900 }], taxRows: [] }); expect(upiFor(d)).toBeNull();
    for (const f of Object.keys(FORMATS) as Format[]) expect(html(d, f)).not.toMatch(/CGST|IGST|HSN|GSTIN|Taxable|class="qr"/);
  });
  it('is a copy of what was stored: a later product change does not reach it', async () => {
    const p = await k.product({ price: 100, stock: 5 }), { id } = await k.sell(p), before = await load(id);
    await db.product.update({ where: { id: p.id }, data: { name: 'Renamed', salePrice: 1, gstRate: 18 } }); expect(await load(id)).toEqual(before);
  });
  it('AC-08: cancelled bills print CANCELLED, keep their number and ask for no money', async () => {
    await setShop(GST); const p = await k.product({ price: 100, stock: 5 }), { id, number } = await k.sell(p);
    await cancelInvoice(db, admin, { id, reason: 'Wrong item', refund: 'CASH' }); const d = await load(id);
    expect(d).toMatchObject({ number, cancelled: true, due: null }); expect(upiFor(d)).toBeNull(); for (const f of Object.keys(FORMATS) as Format[]) expect(html(d, f)).toContain('CANCELLED');
  });
  it('never shows another shop’s bill', async () => { const { id } = await k.sell(await k.product({ price: 100, stock: 5 })); expect(await printableInvoice(db, (await makeBusiness(db)).id, id)).toBeNull(); });
  it('names cannot become HTML', async () => {
    const p = await k.product({ price: 100, stock: 5 }); await db.product.update({ where: { id: p.id }, data: { name: '<script>x</script>' } });
    const { id } = await k.sell(p); expect(html(await load(id), 'A4')).not.toContain('<script>');
  });
  it('PDF is made for GST, plain and long bills', async () => {
    await setShop(GST); const p = await k.product({ price: 118, gst: 18, stock: 100 });
    const pdf = await invoicePdf(await load((await k.bill(Array.from({ length: 60 }, () => k.line(p)), { partyId: await k.customer({}), payments: [] })).id));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-'); expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
  });
});

it('payment receipt: money received at the till; supplier payments are hidden from staff', async () => {
  const { id, number } = await k.sell(await k.product({ price: 100, stock: 5 })), pay = await db.payment.findFirstOrThrow({ where: { invoiceId: id } });
  const r = (await printableReceipt(db, b, pay.id, false))!; expect(r).toMatchObject({ title: 'Payment Receipt', amount: 10_000, mode: 'Cash', bills: [{ number }] });
  expect(renderToStaticMarkup(createElement(PrintReceiptDocument, { doc: r, format: 'THERMAL_58' }))).toContain('Rupees One Hundred Only');
  const s = await db.party.create({ data: { businessId: b, kind: 'SUPPLIER', name: 'Mill' } });
  const out = await db.payment.create({ data: { businessId: b, direction: 'OUT', partyId: s.id, date: new Date(), amount: 5, mode: 'CASH', accountId: pay.accountId, clientRequestId: crypto.randomUUID(), createdById: admin.id } });
  expect(await printableReceipt(db, b, out.id, false)).toBeNull(); expect(await printableReceipt(db, b, out.id, true)).toMatchObject({ title: 'Payment Voucher', party: { name: 'Mill' } });
});

it('credit note, debit note, and stock history that links to every document', async () => {
  await setShop(GST); const p = await k.product({ price: 118, gst: 18, stock: 10, cost: 50 }), sale = await k.sell(p, { qty: 3 });
  const line = await db.invoiceLine.findFirstOrThrow({ where: { invoiceId: sale.id } });
  const cn = await createSalesReturn(db, admin, { clientRequestId: crypto.randomUUID(), invoiceId: sale.id, reason: 'Too small', refund: 'CASH', lines: [{ invoiceLineId: line.id, qty: 1000 }] });
  const c = (await printableCreditNote(db, b, cn.id))!;
  expect(c).toMatchObject({ title: 'Credit Note', number: cn.number, against: { number: sale.number }, reason: 'Too small', taxable: 10_000, total: 11_800, due: null, settled: [{ label: 'Refunded', amount: 11_800 }] });
  expect(totalRows(c).reduce((a, r) => a + r.amount, 0)).toBe(c.total); expect(html(c, 'A4')).toContain(sale.number);
  expect(await load(sale.id)).toMatchObject({ due: 0, total: 35_400 });
  const supplier = (await db.party.create({ data: { businessId: b, kind: 'SUPPLIER', name: 'Mill', stateCode: '24' } })).id;
  const buy = await createPurchase(db, admin, { clientRequestId: crypto.randomUUID(), supplierId: supplier, supplierBillNo: 'M-7', billDate: '2026-12-01', gstNotClaimable: false, billTotal: null, payment: null, confirmDuplicate: false, lines: [{ productId: p.id, qty: 5000, price: 6000, discount: null, gstRate: 1800 }] });
  const buyLine = await db.purchaseLine.findFirstOrThrow({ where: { purchaseId: buy.id } });
  const dn = await createPurchaseReturn(db, admin, { clientRequestId: crypto.randomUUID(), purchaseId: buy.id, reason: 'Faded', refund: null, confirmNegative: false, lines: [{ lineId: buyLine.id, qty: 2000 }] });
  const d = (await printableDebitNote(db, b, dn.id))!;
  expect(d).toMatchObject({ title: 'Debit Note', number: dn.number, against: { number: 'M-7' }, party: { label: 'Supplier', name: 'Mill' }, taxable: 12_000 }); expect(totalRows(d).reduce((a, r) => a + r.amount, 0)).toBe(d.total);
  const other = (await makeBusiness(db)).id; expect([await printableCreditNote(db, other, cn.id), await printableDebitNote(db, other, dn.id)]).toEqual([null, null]);
  const links = async (role: 'ADMIN' | 'STAFF') => (await stockHistory(db, { businessId: b, role }, p.id, 1, 50)).rows.map((r) => [r.type, r.doc?.number, r.doc?.href]);
  expect(await links('ADMIN')).toEqual([['Purchase return', dn.number, `/print/debit-note/${dn.id}`], ['Purchase', buy.number, `/purchases/${buy.id}`], ['Sales return', cn.number, `/print/credit-note/${cn.id}`], ['Sale', sale.number, `/invoices/${sale.id}`], ['Opening stock', undefined, undefined]]);
  expect((await links('STAFF')).map((r) => r[2])).toEqual([null, null, `/print/credit-note/${cn.id}`, `/invoices/${sale.id}`, undefined]);
});

describe('shared link', () => {
  it('one 128-bit link per bill, also in parallel; revoked links stop at once; a new one is different', async () => {
    const { id } = await k.sell(await k.product({ price: 100, stock: 5 })), [x, y] = await Promise.all([shareInvoice(db, admin, id), shareInvoice(db, admin, id)]);
    expect(x.path).toBe(y.path); const token = x.path.split('/')[2]!; expect(Buffer.from(token, 'base64url')).toHaveLength(16);
    expect((await sharedInvoice(db, token))?.id).toBe(id); expect(await sharedInvoice(db, id)).toBeNull(); expect(await sharedInvoice(db, '')).toBeNull();
    await revokeShare(db, admin, id); expect(await sharedInvoice(db, token)).toBeNull(); expect((await shareInvoice(db, admin, id)).path).not.toBe(x.path);
    const log = await db.auditLog.findMany({ where: { action: { startsWith: 'invoice.share' } }, orderBy: { id: 'asc' } });
    expect(log.map((a) => a.action)).toEqual(['invoice.share', 'invoice.share_revoke', 'invoice.share']); expect(JSON.stringify(log.map((a) => a.after))).not.toContain(token);
  });
  it('the group invitation is offered only to a customer who agreed; other shops cannot share the bill', async () => {
    await setShop({ whatsappGroupUrl: 'https://chat.whatsapp.com/x' }); const p = await k.product({ price: 100, stock: 9 }), c = await k.customer({ phone: '9876543210' }), { id } = await k.sell(p, { partyId: c });
    expect(await shareInvoice(db, admin, id)).toMatchObject({ groupUrl: null, phone: '9876543210', due: 0 });
    await db.party.update({ where: { id: c }, data: { groupInviteOk: true } }); expect((await shareInvoice(db, admin, id)).groupUrl).toContain('chat.whatsapp');
    const other = { ...admin, businessId: (await makeBusiness(db)).id }; await expect(shareInvoice(db, other, id)).rejects.toMatchObject({ code: 'NOT_FOUND' }); await expect(revokeShare(db, other, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

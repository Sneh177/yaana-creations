// Data for printing, PDF and shared bills. Read from the stored documents only, never recalculated (BIL-10, AC-08).
// No cost, no profit and no internal ids in anything returned here: it also goes to customers.
// Shop and party details come from the copy stored on the document (printInfo); logo, bank, UPI ID and footer are today's.
import type { PaymentMode, ReceiptFormat } from '@/generated/prisma/enums';
import type { Db } from '@/server/db';
import { milliOf, paiseOf, rateOf } from '@/lib/money';
import type { PrintInfo } from './core';
import { STATES } from '@/lib/gst';

export interface PrintShop { name: string; address: string; phone: string; email: string; gstin: string; state: string; logo: string | null; upiId: string; bank: string; footer: string; format: ReceiptFormat }
export interface PrintParty { label: 'Customer' | 'Supplier'; name: string; phone: string; gstin: string; address: string; state: string }
interface Amounts { taxable: number; cgst: number; sgst: number; igst: number }
export interface PrintLine extends Amounts { name: string; hsn: string; unit: string; qty: number; price: number; discount: number; rate: number; total: number }
export interface PrintDoc extends Amounts {
  title: 'Tax Invoice' | 'Bill' | 'Credit Note' | 'Debit Note';
  number: string; date: string; cancelled: boolean; isGst: boolean; interState: boolean;
  /** Prices as typed include GST (null: not shown on this document). */
  pricesIncludeTax: boolean | null;
  against: { label: string; number: string; date: string } | null; reason: string; notes: string;
  shop: PrintShop; party: PrintParty | null; placeOfSupply: string;
  lines: PrintLine[]; taxRows: (Amounts & { hsn: string; rate: number })[];
  subTotal: number; discount: number; roundOff: number; total: number;
  /** Money lines under the total, e.g. "Paid by UPI". */
  settled: { label: string; amount: number }[]; due: number | null;
}
export interface PrintReceipt { title: string; date: string; cancelled: boolean; shop: PrintShop; party: PrintParty | null; amount: number; mode: string; reference: string; received: boolean; bills: { number: string; amount: number }[] }

export const MODE: Record<PaymentMode, string> = { CASH: 'Cash', UPI: 'UPI', CARD: 'Card', BANK: 'Bank transfer' };
const stateName = (code: string | null | undefined) => (code ? `${STATES[code] ?? code} (${code})` : '');

const infoOf = (d: { printInfo: unknown }) => d.printInfo as PrintInfo | null;
async function shopOf(db: Db, businessId: string, info?: PrintInfo | null): Promise<PrintShop> {
  const b = await db.business.findUniqueOrThrow({ where: { id: businessId } }), s = info?.shop ?? b;
  return {
    name: s.name, address: s.address ?? '', phone: s.phone ?? '', email: s.email ?? '', gstin: s.gstin ?? '', state: stateName(s.stateCode),
    logo: b.logo && b.logoMime ? `data:${b.logoMime};base64,${Buffer.from(b.logo).toString('base64')}` : null,
    upiId: b.upiId ?? '', bank: b.bankDetails ?? '', footer: b.invoiceFooter ?? '', format: b.receiptFormat,
  };
}
type DbParty = { name: string; phone: string | null; gstin: string | null; address: string | null; stateCode: string | null };
const partyOf = (label: PrintParty['label'], p: DbParty | null): PrintParty | null =>
  p && { label, name: p.name, phone: p.phone ?? '', gstin: p.gstin ?? '', address: p.address ?? '', state: stateName(p.stateCode) };

type Dec = Parameters<typeof paiseOf>[0];
const amounts = (l: { taxableValue: Dec; cgst: Dec; sgst: Dec; igst: Dec }): Amounts => ({ taxable: paiseOf(l.taxableValue), cgst: paiseOf(l.cgst), sgst: paiseOf(l.sgst), igst: paiseOf(l.igst) });
const totals = (d: { taxableTotal: Dec; cgstTotal: Dec; sgstTotal: Dec; igstTotal: Dec }): Amounts => ({ taxable: paiseOf(d.taxableTotal), cgst: paiseOf(d.cgstTotal), sgst: paiseOf(d.sgstTotal), igst: paiseOf(d.igstTotal) });

/** Adds up the stored line amounts per HSN and rate. */
function taxRowsOf(lines: PrintLine[]): PrintDoc['taxRows'] {
  const rows = new Map<string, PrintDoc['taxRows'][number]>();
  for (const l of lines) {
    const key = `${l.hsn}|${l.rate}`, r = rows.get(key) ?? { hsn: l.hsn, rate: l.rate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    for (const f of ['taxable', 'cgst', 'sgst', 'igst'] as const) r[f] += l[f];
    rows.set(key, r);
  }
  return [...rows.values()];
}

/** A finished or cancelled bill. Held bills have no number, so they cannot be printed (null). */
export async function printableInvoice(db: Db, businessId: string, id: string): Promise<PrintDoc | null> {
  const i = await db.invoice.findFirst({
    where: { id, businessId, status: { not: 'HELD' } },
    include: { party: true, lines: { orderBy: { lineNo: 'asc' } }, allocations: { where: { payment: { status: 'FINAL', direction: 'IN' } }, include: { payment: { select: { mode: true, date: true } } } } },
  });
  if (!i) return null;
  const lines = i.lines.map((l): PrintLine => ({
    name: l.name, hsn: l.hsn ?? '', unit: l.unit, qty: milliOf(l.qty), price: paiseOf(l.unitPrice), discount: paiseOf(l.discountAmount) + paiseOf(l.billDiscountShare),
    rate: rateOf(l.gstRate), total: paiseOf(l.lineTotal), ...amounts(l),
  }));
  const total = paiseOf(i.grandTotal), paid = paiseOf(i.amountPaid), returned = paiseOf(i.amountReturned), cancelled = i.status === 'CANCELLED';
  // Split by payment mode when the payments add up to what is settled; after a refund only the stored total is right.
  const modes = new Map<string, number>();
  for (const a of i.allocations) { const m = MODE[a.payment.mode]; modes.set(m, (modes.get(m) ?? 0) + paiseOf(a.amount)); }
  const exact = [...modes.values()].reduce((a, b) => a + b, 0) === paid;
  const party = infoOf(i)?.party ?? i.party ?? null, name = i.customerName ?? party?.name;
  return {
    title: i.isGst ? 'Tax Invoice' : 'Bill', number: i.number!, date: i.date.toISOString(), cancelled, isGst: i.isGst, interState: i.interState, pricesIncludeTax: i.pricesIncludeTax,
    against: null, reason: '', notes: i.notes ?? '', shop: await shopOf(db, businessId, infoOf(i)),
    party: name || i.customerPhone || i.customerGstin ? partyOf('Customer', { name: name ?? '', phone: i.customerPhone, gstin: i.customerGstin, address: party?.address ?? null, stateCode: party?.stateCode ?? null }) : null,
    placeOfSupply: stateName(i.placeOfSupply), lines, taxRows: i.isGst ? taxRowsOf(lines) : [], ...totals(i),
    subTotal: paiseOf(i.subTotal), discount: paiseOf(i.discountTotal), roundOff: paiseOf(i.roundOff), total,
    settled: cancelled ? [] : [
      ...(returned ? [{ label: 'Returned', amount: returned }] : []),
      ...(!paid ? [] : exact ? [...modes].map(([m, amount]) => ({ label: `Paid by ${m}`, amount })) : [{ label: 'Paid', amount: paid }]),
    ],
    due: cancelled ? null : total - returned - paid,
  };
}

export async function printableCreditNote(db: Db, businessId: string, id: string): Promise<PrintDoc | null> {
  const r = await db.salesReturn.findFirst({ where: { id, businessId }, include: { invoice: { include: { party: true } }, lines: { include: { invoiceLine: true }, orderBy: { invoiceLine: { lineNo: 'asc' } } } } });
  if (!r) return null;
  const i = r.invoice, refunded = paiseOf(r.refundedAmount), total = paiseOf(r.total), sum = totals(r);
  const lines = r.lines.map((l): PrintLine => ({ name: l.invoiceLine.name, hsn: l.invoiceLine.hsn ?? '', unit: l.invoiceLine.unit, qty: milliOf(l.qty), price: paiseOf(l.invoiceLine.unitPrice), discount: 0, rate: rateOf(l.invoiceLine.gstRate), total: paiseOf(l.lineTotal), ...amounts(l) }));
  const party = infoOf(i)?.party ?? i.party, name = i.customerName ?? party?.name;
  return {
    title: 'Credit Note', number: r.number, date: r.date.toISOString(), cancelled: false, isGst: i.isGst, interState: i.interState, pricesIncludeTax: null,
    against: { label: 'Against bill', number: i.number!, date: i.date.toISOString() }, reason: r.reason, notes: '', shop: await shopOf(db, businessId, infoOf(r)),
    party: name || i.customerPhone || i.customerGstin ? partyOf('Customer', { name: name ?? '', phone: i.customerPhone, gstin: i.customerGstin, address: party?.address ?? null, stateCode: party?.stateCode ?? null }) : null,
    placeOfSupply: stateName(i.placeOfSupply), lines, taxRows: i.isGst ? taxRowsOf(lines) : [], ...sum, subTotal: sum.taxable, discount: 0, roundOff: paiseOf(r.roundOff), total,
    settled: [...(refunded ? [{ label: 'Refunded', amount: refunded }] : []), ...(total - refunded > 0 ? [{ label: 'Taken off what the customer owes', amount: total - refunded }] : [])], due: null,
  };
}

/** Admin only (shows purchase prices): the page checks purchase.manage. */
export async function printableDebitNote(db: Db, businessId: string, id: string): Promise<PrintDoc | null> {
  const r = await db.purchaseReturn.findFirst({ where: { id, businessId }, include: { purchase: { include: { supplier: true } }, lines: { include: { purchaseLine: { include: { product: { select: { name: true, hsn: true, unit: true } } } } }, orderBy: { purchaseLine: { lineNo: 'asc' } } } } });
  if (!r) return null;
  const p = r.purchase, sum = totals(r), total = paiseOf(r.total), refund = paiseOf(r.refundReceived);
  const items = infoOf(r)?.items; // debit notes from before D-037 have none: today's name
  const lines = r.lines.map((l): PrintLine => { const x = items?.[l.purchaseLineId] ?? l.purchaseLine.product; return { name: x.name, hsn: x.hsn ?? '', unit: x.unit, qty: milliOf(l.qty), price: paiseOf(l.purchaseLine.unitPrice), discount: 0, rate: rateOf(l.purchaseLine.gstRate), total: paiseOf(l.lineTotal), ...amounts(l) }; });
  const isGst = sum.cgst + sum.sgst + sum.igst > 0;
  return {
    title: 'Debit Note', number: r.number, date: r.date.toISOString(), cancelled: false, isGst, interState: p.interState, pricesIncludeTax: null,
    against: { label: p.supplierBillNo ? 'Against supplier bill' : 'Against purchase', number: p.supplierBillNo || p.number, date: p.billDate.toISOString() }, reason: r.reason, notes: '',
    shop: await shopOf(db, businessId, infoOf(r)), party: partyOf('Supplier', infoOf(r)?.party ?? p.supplier), placeOfSupply: '', lines, taxRows: isGst ? taxRowsOf(lines) : [], ...sum, subTotal: sum.taxable, discount: 0,
    roundOff: total - sum.taxable - sum.cgst - sum.sgst - sum.igst, total, settled: refund ? [{ label: 'Refund received', amount: refund }] : [], due: null,
  };
}

/** Money received or paid. `supplierSide`: the reader may see payments to and from suppliers (Admin). */
export async function printableReceipt(db: Db, businessId: string, id: string, supplierSide: boolean): Promise<PrintReceipt | null> {
  const p = await db.payment.findFirst({ where: { id, businessId }, include: {
    party: true, invoice: { select: { number: true, customerName: true, customerPhone: true, printInfo: true } }, salesReturn: { select: { number: true, printInfo: true } }, purchaseReturn: { select: { number: true, printInfo: true } }, purchase: { select: { number: true } },
    allocations: { include: { invoice: { select: { number: true } }, purchase: { select: { number: true } } } },
  } });
  if (!p) return null;
  const supplier = p.party?.kind === 'SUPPLIER' || !!p.purchaseId || !!p.purchaseReturnId, received = p.direction === 'IN', amount = paiseOf(p.amount);
  if (supplier && !supplierSide) return null;
  const info = [p, p.salesReturn, p.purchaseReturn, p.invoice].map((d) => d && infoOf(d)).find(Boolean) ?? null, party = p.party && (info?.party ?? p.party);
  const doc = p.salesReturn?.number ?? p.purchaseReturn?.number ?? p.invoice?.number ?? p.purchase?.number;
  const bills = p.allocations.map((a) => ({ number: a.invoice?.number ?? a.purchase?.number ?? '', amount: paiseOf(a.amount) }));
  return {
    title: received ? 'Payment Receipt' : supplier ? 'Payment Voucher' : 'Refund Voucher', date: p.date.toISOString(), cancelled: p.status === 'CANCELLED', shop: await shopOf(db, businessId, info),
    party: party ? partyOf(supplier ? 'Supplier' : 'Customer', party) : p.invoice?.customerName ? partyOf('Customer', { name: p.invoice.customerName, phone: p.invoice.customerPhone, gstin: null, address: null, stateCode: null }) : null,
    amount, mode: MODE[p.mode], reference: p.reference ?? '', received, bills: bills.length || !doc ? bills : [{ number: doc, amount }],
  };
}

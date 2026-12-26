// The PDF must have letters for everything a shop types: English, ₹, Gujarati and Hindi. A missing font would print empty boxes.
import { describe, expect, it } from 'vitest';
import { invoicePdf } from '@/components/print/invoice-pdf';
import { isPaid, upiFor } from '@/components/print/document';
import { upiLink } from '@/components/print/upi';
import type { PrintDoc } from '@/server/services/print';

const doc = (name: string, shop = 'Yaana'): PrintDoc => ({
  title: 'Bill', number: 'INV/26-27/0001', date: '2026-12-25T06:00:00.000Z', cancelled: false, isGst: false, interState: false, pricesIncludeTax: true, against: null, reason: '', notes: '',
  shop: { name: shop, address: '', phone: '', email: '', gstin: '', state: '', logo: null, upiId: '', bank: '', footer: '', format: 'A4' }, party: null, placeOfSupply: '',
  lines: [{ name, hsn: '', unit: 'PCS', qty: 1000, price: 9900, discount: 0, rate: 0, total: 9900, taxable: 9900, cgst: 0, sgst: 0, igst: 0 }], taxRows: [],
  taxable: 9900, cgst: 0, sgst: 0, igst: 0, subTotal: 9900, discount: 0, roundOff: 0, total: 9900, settled: [], due: null,
});
const fonts = async (d: PrintDoc) => [...new Set((await invoicePdf(d)).toString('latin1').match(/\/FontName \/[A-Z]+\+(\S+)/g)?.map((f) => f.split('+')[1]!))].sort();

describe('PDF fonts', () => {
  it('uses the Gujarati and Hindi fonts only when a bill has those letters', async () => {
    const plain = await fonts(doc('Cotton shirt'));
    expect(plain.join()).toMatch(/Plex/); expect(plain.join()).not.toMatch(/Noto/);
    expect((await fonts(doc('પુરુષોનો શર્ટ'))).join()).toMatch(/NotoSansGujarati/);
    expect((await fonts(doc('Shirt', 'स्त्रियों की कुर्ती'))).join()).toMatch(/NotoSansDevanagari-SemiBold/);
  });
});

describe('PAID stamp and UPI code', () => {
  const bill = (label: string, due: number, over: Partial<PrintDoc> = {}): PrintDoc => { const d = doc('Shirt'); return { ...d, shop: { ...d.shop, upiId: 'shop@upi' }, settled: label ? [{ label, amount: 9900 - due }] : [], due, ...over }; };
  it('asks for the exact amount while money is due, and never again once it is paid', () => {
    expect(upiLink(upiFor(bill('Paid by Cash', 4900))!)).toContain('am=49.00'); expect(isPaid(bill('Paid by Cash', 4900))).toBe(false);
    expect(upiLink(upiFor(bill('Paid by UPI', 0))!)).not.toContain('am='); expect(isPaid(bill('Paid by UPI', 0))).toBe(true);
    expect(upiFor(bill('Paid by Cash', 0))).toBeNull(); expect(isPaid(bill('Paid by Cash', 0))).toBe(true);
  });
  it('is not on returned, cancelled or other documents', () => {
    expect(isPaid(bill('Returned', 0))).toBe(false); expect(isPaid(bill('', 0, { cancelled: true, due: null }))).toBe(false); expect(isPaid(bill('Paid by UPI', 0, { title: 'Credit Note' }))).toBe(false);
  });
});

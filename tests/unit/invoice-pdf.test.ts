// The PDF must have letters for everything a shop types: English, ₹, Gujarati and Hindi. A missing font would print empty boxes.
import { describe, expect, it } from 'vitest';
import { invoicePdf } from '@/components/print/invoice-pdf';
import { beforeUpi, isPaid, upiFor } from '@/components/print/document';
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
  it('the code always holds the exact amount: what is due, or the payment by UPI', () => {
    expect(upiLink(upiFor(bill('Paid by Cash', 4900))!)).toContain('am=49.00'); expect(isPaid(bill('Paid by Cash', 4900))).toBe(false);
    expect(upiLink(upiFor(bill('Paid by UPI', 0))!)).toContain('am=99.00'); expect(isPaid(bill('Paid by UPI', 0))).toBe(true);
    expect(upiFor(bill('Paid by Cash', 0))).toBeNull(); expect(isPaid(bill('Paid by Cash', 0))).toBe(true);
  });
  it('printed before the customer pays: money still due, no PAID stamp; split with cash asks only for the UPI part', () => {
    const cash = { label: 'Paid by Cash', amount: 4000 }, d = beforeUpi(bill('', 0, { settled: [cash, { label: 'Paid by UPI', amount: 5900 }] }));
    expect(d).toMatchObject({ due: 5900, settled: [cash] }); expect(isPaid(d)).toBe(false); expect(upiFor(d)!.amount).toBe(5900);
    const plain = bill('Paid by Cash', 0), gone = bill('', 0, { cancelled: true, due: null }); expect(beforeUpi(plain)).toBe(plain); expect(beforeUpi(gone)).toBe(gone);
    expect(upiFor(bill('Returned', 0))).toBeNull();
  });
  it('is not on returned, cancelled or other documents', () => {
    expect(isPaid(bill('Returned', 0))).toBe(false); expect(isPaid(bill('', 0, { cancelled: true, due: null }))).toBe(false); expect(isPaid(bill('Paid by UPI', 0, { title: 'Credit Note' }))).toBe(false);
  });
});

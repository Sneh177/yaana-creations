import { describe, expect, it } from 'vitest';
import { upiLink, upiQrSvg } from '@/components/print/upi';
import { shareText, waLink, waNumber } from '@/components/print/whatsapp';

it('UPI link has the exact amount and safe text', () => {
  const u = { upiId: 'shop@okbank', name: 'A & B Shop', amount: 35405, note: 'INV/26-27/0001' };
  expect(upiLink(u)).toBe('upi://pay?pa=shop@okbank&pn=A%20%26%20B%20Shop&am=354.05&cu=INR&tn=INV%2F26-27%2F0001');
  expect(upiQrSvg(u)).toMatch(/^<svg/);
});
describe('WhatsApp', () => {
  it('reads Indian mobile numbers', () => {
    expect(['98765 43210', '+91 98765-43210', '09876543210', '919876543210', '9198765432'].map(waNumber)).toEqual(['919876543210', '919876543210', '919876543210', '919876543210', '919198765432']);
    expect(waNumber('')).toBe(''); expect(['12345', '02692 250000', '19876543210'].map(waNumber)).toEqual([null, null, null]);
  });
  it('adds the group invitation only when ticked', () => {
    const s = { path: '/share/tok', shop: 'Yaana', number: 'INV/1', date: '2026-12-25T06:00:00Z', total: 35400, due: 400, phone: '', groupUrl: 'https://chat.whatsapp.com/x' };
    const t = shareText(s, 'https://shop.example', false); expect(t).toContain('₹354.00 (to pay: ₹4.00)'); expect(t).toContain('https://shop.example/share/tok'); expect(t).not.toContain('chat.whatsapp');
    expect(shareText(s, '', true)).toContain('chat.whatsapp.com/x'); expect(waLink('919876543210', 'a & b')).toBe('https://wa.me/919876543210?text=a%20%26%20b');
  });
});

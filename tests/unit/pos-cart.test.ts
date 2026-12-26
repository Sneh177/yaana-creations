// Rules of the open bill on the billing screen.
import { describe, expect, it } from 'vitest';
import { addPriced, addProduct, applyChanges, billPayload, fromHeld, newCart, quickCash, settle, totals, type Pay, type Shop } from '@/app/(app)/pos/_components/cart';
import type { SellableProduct } from '@/server/services/catalog';

const shop: Shop = { name: 'S', stateCode: '24', gstRegistered: true, pricesIncludeTax: true, roundOff: true, stockRule: 'WARN', upiId: '', autoPrint: false, format: 'A4' };
const shirt: SellableProduct = { id: 'p1', name: 'Shirt', barcode: '', sku: '', unit: 'PCS', hsn: '', gstRate: 500, price: 10_000, mrp: null, stock: 5000, image: null };
const pay = (o: Partial<Pay>): Pay => ({ ...newCart().pay, ...o });

describe('adding', () => {
  it('the same item adds one more', () => { const c = addProduct(addProduct(newCart(), shirt).cart, shirt).cart; expect(c.lines).toMatchObject([{ qty: 2000 }]); expect(totals(c, shop).grandTotal).toBe(20_000); });
  it('a product card: the same price grows the line, another price is a new, typed line', () => {
    const c = addPriced(addPriced(addProduct(newCart(), shirt).cart, shirt, 2000, 10_000).cart, shirt, 1000, 9000).cart;
    expect(c.lines.map((l) => [l.qty, l.price, l.typed])).toEqual([[3000, 10_000, false], [1000, 9000, true]]); expect(totals(c, shop).grandTotal).toBe(39_000);
  });
  it('more of a held item uses the price of today on a new line', () => {
    const held = fromHeld('h', { isGst: true, partyId: null, billDiscount: null, lines: [{ productId: 'p1', name: 'Shirt', unit: 'PCS', qty: 2000, price: 9000, gstRate: 500, discount: null }] }, null);
    expect(addProduct(held, shirt).cart.lines.map((l) => [l.qty, l.price, l.held?.line])).toEqual([[2000, 9000, 0], [1000, 10_000, undefined]]);
    expect(addProduct(held, { ...shirt, price: 9000 }).cart.lines).toMatchObject([{ qty: 3000 }]);
  });
  it('changes from the server are shown before saving, and the payload is text', () => {
    const c = applyChanges(addProduct(newCart(), shirt).cart, [{ kind: 'PRICE', line: 0, from: 10_000, to: 11_000, text: '' }, { kind: 'PLACE', from: 0, to: 1, text: '' }]), t = totals(c, shop);
    expect([t.grandTotal, t.igst > 0]).toEqual([11_000, true]);
    expect(billPayload(c, shop, settle(c.pay, t.grandTotal, false), t.grandTotal)).toMatchObject({ total: '110.00', interState: true, payments: [{ mode: 'CASH', amount: '110.00' }], lines: [{ qty: '1', price: '110.00' }] });
  });
});
describe('paying', () => {
  it('cash: exact when empty, change, and too little', () => {
    expect(settle(pay({}), 9900, false)).toMatchObject({ list: [{ amount: 9900 }], change: 0, problem: null }); expect(settle(pay({ received: '100' }), 9900, false).change).toBe(100);
    expect(settle(pay({ received: '50' }), 9900, false).problem).toContain('₹49.00 is missing'); expect(settle(pay({ received: '50' }), 9900, true)).toMatchObject({ due: 4900, problem: null }); expect(settle(pay({ received: '1x' }), 9900, true).problem).toContain('Enter the amount');
  });
  it('UPI is always the exact amount; credit is a customer and less cash; a free bill needs nothing', () => {
    expect(settle(pay({ mode: 'UPI', received: '5', reference: ' 77 ' }), 9900, false)).toEqual({ list: [{ mode: 'UPI', amount: 9900, reference: '77' }], change: 0, due: 0, upi: 9900, problem: null });
    expect(settle(pay({ received: '0' }), 9900, true)).toMatchObject({ list: [], due: 9900, problem: null }); expect(settle(pay({ received: '0' }), 9900, false).problem).toContain('choose a customer');
    expect(settle(pay({}), 0, false)).toMatchObject({ list: [], problem: null });
  });
  it('quick amounts are above the total', () => expect(quickCash(23_400)).toEqual([24_000, 25_000, 30_000]));
});

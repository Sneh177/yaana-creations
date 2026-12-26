import { describe, expect, it } from 'vitest';
import { amountInWords, dbMoney, marginPercent, mulDiv, paiseOf, plainQty, rupees } from '@/lib/money';
import { calcBill, calcReturnLine, customerPrice, gstinProblem, shareOut, type BillLineIn } from '@/lib/gst';
import { dayRange, docDate, fyStart, monthEnd, ymd } from '@/lib/dates';

const bill = (lines: BillLineIn[], o: Partial<Parameters<typeof calcBill>[0]> = {}) => calcBill({ lines, isGst: true, interState: false, pricesIncludeTax: true, roundOff: false, ...o });
const one = (price: number, o = {}, qty = 1000) => bill([{ qty, unitPrice: price, gstRate: 1800 }], o).lines[0]!;

describe('GST and rounding (plan §2)', () => {
  it('T1, T2, T3: inclusive prices split without adding a paisa', () => {
    expect(one(11800)).toMatchObject({ taxable: 10000, cgst: 900, sgst: 900, lineTotal: 11800 });
    expect(one(9999)).toMatchObject({ taxable: 8473, cgst: 763, sgst: 763, lineTotal: 9999 });
    expect(one(9999, { interState: true })).toMatchObject({ taxable: 8474, igst: 1525, lineTotal: 9999 });
  });
  it('T4 / AC-01, AC-02: exclusive prices, round-off', () => {
    const l = [{ qty: 3000, unitPrice: 9999, gstRate: 1800 }];
    expect(bill(l, { pricesIncludeTax: false, roundOff: true })).toMatchObject({ taxable: 29997, cgst: 2700, sgst: 2700, roundOff: 3, grandTotal: 35400 });
    expect(bill(l, { pricesIncludeTax: false, interState: true }).igst).toBe(5399);
  });
  it('T5: bill discount shares; never more than a line is worth', () => {
    expect(shareOut(1000, [10000, 10000, 10000])).toEqual([334, 333, 333]);
    expect(shareOut(2, [1, 1, 1])).toEqual([1, 1, 0]);
  });
  it('T6: item discount', () => {
    const b = bill([{ qty: 2000, unitPrice: 11800, gstRate: 1800, discount: { type: 'PERCENT', value: 1000 } }]);
    expect(b).toMatchObject({ taxable: 18000, cgst: 1620, sgst: 1620, grandTotal: 21240, subTotal: 20000, discountTotal: 2000 });
    expect(marginPercent(18000 - 16000, 18000)).toBe('11.1%');
  });
  it('T30: a new rate changes only the split', () => expect(bill([{ qty: 1000, unitPrice: 11800, gstRate: 1200 }])).toMatchObject({ taxable: 10536, cgst: 632, sgst: 632, grandTotal: 11800 }));
  it('T25: label price', () => { expect(customerPrice(9999, 1800, true, false)).toBe(11799); expect(customerPrice(11800, 1800, true, true)).toBe(11800); });
  it('random bills: totals always add up and nothing is negative', () => {
    let x = 7; const r = (n: number) => (x = (x * 48271) % 2147483647) % n;
    for (let i = 0; i < 20_000; i++) {
      const lines = Array.from({ length: 1 + r(5) }, () => ({ qty: 1 + r(9000), unitPrice: r(200_000), gstRate: [0, 500, 1200, 1800, 4000][r(5)]!, discount: r(2) ? { type: 'AMOUNT' as const, value: r(500) } : { type: 'PERCENT' as const, value: r(10_001) } }));
      const b = calcBill({ lines, billDiscount: { type: 'AMOUNT', value: r(3000) }, isGst: !!r(4), interState: !!r(2), pricesIncludeTax: !!r(2), roundOff: !!r(2) });
      const ok = b.subTotal - b.discountTotal === b.taxable && b.taxable + b.cgst + b.sgst + b.igst + b.roundOff === b.grandTotal && Math.abs(b.roundOff) <= 50
        && b.lines.every((l) => Math.min(l.taxable, l.cgst, l.igst, l.discountAmount, l.billDiscountShare, l.net) >= 0);
      if (!ok) throw new Error(JSON.stringify({ lines, b }));
    }
  });
  it('T13: part returns add up to the original', () => {
    const l = { qty: 3000, returnedQty: 0, taxable: 10000, cgst: 900, sgst: 900, igst: 0, costTotal: 6000 };
    const parts = [0, 1000, 2000].map((returnedQty) => calcReturnLine({ ...l, returnedQty }, 1000));
    expect(parts.map((p) => p.taxable)).toEqual([3333, 3334, 3333]);
    expect(parts.map((p) => p.cgst)).toEqual([300, 300, 300]);
    expect(parts.map((p) => p.costTotal)).toEqual([2000, 2000, 2000]);
  });
});

describe('money, GSTIN and dates', () => {
  it('converts exactly', () => {
    expect(paiseOf({ toFixed: () => '-0.50' })).toBe(-50); expect(dbMoney(-5)).toBe('-0.05'); expect(mulDiv(-5, 1, 10)).toBe(-1);
    expect(plainQty(10_000)).toBe('10'); expect(plainQty(2500)).toBe('2.5'); expect(rupees(12345678)).toBe('₹1,23,456.78');
    expect(amountInWords(12345650)).toBe('Rupees One Lakh Twenty Three Thousand Four Hundred Fifty Six and Fifty Paise Only');
    expect(marginPercent(-1000, 9000)).toBe('−11.1%'); expect(marginPercent(-5000, 0)).toBe('—');
  });
  it('checks a GSTIN', () => { expect(gstinProblem('27AAPFU0939F1ZV')).toBeNull(); expect(gstinProblem('27AAPFU0939F1ZX')).toMatch(/typing mistake/); expect(gstinProblem('abc')).toMatch(/15 characters/); });
  it('T18, T19: months and days are Indian', () => {
    const nov = dayRange('2026-11-01', monthEnd('2026-11-15')), dec = dayRange('2026-12-01', '2026-12-31');
    const last = new Date('2026-11-30T18:29:59Z'), first = new Date('2026-11-30T18:30:00Z');
    expect(last < nov.lt && last < dec.gte).toBe(true); expect(first >= nov.lt && first >= dec.gte).toBe(true);
    expect(ymd(first)).toBe('2026-12-01'); expect(fyStart('2027-03-31')).toBe('2026-04-01'); expect(ymd(docDate('2026-12-01', new Date('2026-12-25')))).toBe('2026-12-01');
  });
});

// Bill arithmetic (PRICING_ANALYTICS_PLAN §2). One implementation: the POS shows it, the server recomputes and stores it.
// Amounts are rounded half-up to the paisa and only at the points in the plan. Units: see money.ts. Pure.
import { mulDiv } from './money';

export interface TaxMode { isGst: boolean; interState: boolean; pricesIncludeTax: boolean }
export interface Discount { type: 'AMOUNT' | 'PERCENT'; value: number } // paise, or hundredths of a percent
export interface TaxSplit { taxable: number; cgst: number; sgst: number; igst: number }

/** Splits a line's net amount into value and GST. Inclusive prices never add or lose a paisa (AC-03, T2). */
export function splitTax(net: number, rate: number, m: TaxMode): TaxSplit {
  if (!m.isGst || rate === 0) return { taxable: net, cgst: 0, sgst: 0, igst: 0 };
  if (m.interState) {
    const igst = m.pricesIncludeTax ? mulDiv(net, rate, 10_000 + rate) : mulDiv(net, rate, 10_000);
    return { taxable: m.pricesIncludeTax ? net - igst : net, cgst: 0, sgst: 0, igst };
  }
  const half = m.pricesIncludeTax ? mulDiv(net, rate, 2 * (10_000 + rate)) : mulDiv(net, rate, 20_000);
  return { taxable: m.pricesIncludeTax ? net - 2 * half : net, cgst: half, sgst: half, igst: 0 };
}

export const discountOn = (amount: number, d: Discount | null | undefined) =>
  !d ? 0 : Math.min(amount, d.type === 'PERCENT' ? mulDiv(amount, d.value, 10_000) : d.value);

/** Shares an amount in proportion; leftover paise go to the largest line, first one if equal (T5). */
export function shareOut(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0 || total <= 0) return weights.map(() => 0);
  const shares = weights.map((w) => Number((BigInt(total) * BigInt(w)) / BigInt(sum)));
  let left = total - shares.reduce((a, b) => a + b, 0);
  for (const i of weights.map((_, i) => i).sort((a, b) => weights[b]! - weights[a]! || a - b)) {
    const add = Math.min(left, weights[i]! - shares[i]!);
    shares[i]! += add; left -= add;
    if (!left) break;
  }
  return shares;
}

export interface BillLineIn { qty: number; unitPrice: number; gstRate: number; discount?: Discount | null }
export interface BillLine extends TaxSplit {
  gross: number; // qty × price as typed
  net: number; // after both discounts, same basis as the price
  discountAmount: number; // item discount, pre-tax
  billDiscountShare: number; // share of the bill discount, pre-tax
  lineTotal: number; // what the customer pays for this line
}
export interface Bill {
  lines: BillLine[];
  subTotal: number; discountTotal: number; taxable: number; cgst: number; sgst: number; igst: number;
  roundOff: number; grandTotal: number; // subTotal − discountTotal = taxable, always
}

export function calcBill(input: { lines: BillLineIn[]; billDiscount?: Discount | null; roundOff: boolean } & TaxMode): Bill {
  const gross = input.lines.map((l) => mulDiv(l.qty, l.unitPrice, 1000));
  const afterItem = input.lines.map((l, i) => gross[i]! - discountOn(gross[i]!, l.discount));
  const shares = shareOut(discountOn(afterItem.reduce((a, b) => a + b, 0), input.billDiscount), afterItem);
  const lines = input.lines.map((l, i): BillLine => {
    const net = afterItem[i]! - shares[i]!, t = splitTax(net, l.gstRate, input);
    // pre-tax discounts = pre-tax gross − taxable. Rounding can make a 1-paisa discount come out as −1: never below zero.
    const before = splitTax(gross[i]!, l.gstRate, input).taxable, middle = splitTax(afterItem[i]!, l.gstRate, input).taxable;
    const all = Math.max(0, before - t.taxable), billDiscountShare = shares[i] ? Math.min(all, Math.max(0, middle - t.taxable)) : 0;
    return { ...t, gross: gross[i]!, net, billDiscountShare, discountAmount: all - billDiscountShare, lineTotal: t.taxable + t.cgst + t.sgst + t.igst };
  });
  const sum = (f: (l: BillLine) => number) => lines.reduce((a, l) => a + f(l), 0);
  const total = sum((l) => l.lineTotal), grandTotal = input.roundOff ? mulDiv(total, 1, 100) * 100 : total;
  const discountTotal = sum((l) => l.discountAmount + l.billDiscountShare), taxable = sum((l) => l.taxable);
  return { lines, subTotal: taxable + discountTotal, discountTotal, taxable, cgst: sum((l) => l.cgst), sgst: sum((l) => l.sgst), igst: sum((l) => l.igst), roundOff: grandTotal - total, grandTotal };
}

export interface ReturnableLine extends TaxSplit { qty: number; returnedQty: number; costTotal: number }
/** Value of returning `qty` more of a line: (value of everything returned so far) − (what was already credited), so part returns
 *  always add up to the original exactly (T13). Works for sales and purchase lines. */
export function calcReturnLine(l: ReturnableLine, qty: number) {
  const part = (total: number) => mulDiv(total, l.returnedQty + qty, l.qty) - mulDiv(total, l.returnedQty, l.qty);
  const taxable = part(l.taxable), cgst = part(l.cgst), sgst = part(l.sgst), igst = part(l.igst);
  return { taxable, cgst, sgst, igst, lineTotal: taxable + cgst + sgst + igst, costTotal: part(l.costTotal) };
}

/** The price a customer pays for one unit, GST included: labels and MRP checks (B6, P9). */
export const customerPrice = (price: number, rate: number, gstRegistered: boolean, pricesIncludeTax: boolean) =>
  gstRegistered && !pricesIncludeTax ? price + 2 * mulDiv(price, rate, 20_000) : price;

// ── GSTIN ──────────────────────────────────────────────────────
const CH = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** Null when fine, otherwise what is wrong (PTY-03: format and check character). */
export function gstinProblem(gstin: string): string | null {
  const g = gstin.trim().toUpperCase();
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) return 'A GSTIN has 15 characters, like 24ABCDE1234F1Z5';
  if (!STATES[g.slice(0, 2)]) return 'The first two digits are not a state code';
  let sum = 0;
  for (let i = 0; i < 14; i++) { const p = CH.indexOf(g[i]!) * (i % 2 ? 2 : 1); sum += Math.floor(p / 36) + (p % 36); }
  return CH[(36 - (sum % 36)) % 36] === g[14] ? null : 'This GSTIN has a typing mistake. Please check it';
}
export const STATES: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi',
  '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha',
  '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra',
  '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other Territory',
};

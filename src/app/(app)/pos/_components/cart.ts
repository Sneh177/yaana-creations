// The open bill on this screen: pure rules, no React. The server works everything out again when the bill is saved.
import { calcBill, type Bill, type Discount } from '@/lib/gst';
import { mulDiv, parsePaise, plainPaise, plainQty, rupees } from '@/lib/money';
import type { BillChange, HeldCart } from '@/server/services/billing';
import type { SellableProduct } from '@/server/services/catalog';

export interface Shop { name: string; stateCode: string; gstRegistered: boolean; pricesIncludeTax: boolean; roundOff: boolean; stockRule: 'ALLOW' | 'WARN' | 'BLOCK'; upiId: string; autoPrint: boolean; format: string }
export interface Customer { id: string; name: string; phone: string; gstin: string; stateCode: string; balance: number }
export interface Line { key: string; productId: string; name: string; unit: string; qty: number; price: number; gstRate: number; typed: boolean; discount: Discount | null; held?: { line: number; qty: number } }
/** Only cash and UPI at the till (D-039). Selling on credit: choose a customer and type the smaller amount received. */
export type PayMode = 'CASH' | 'UPI';
export interface Pay { mode: PayMode; received: string; reference: string }
/** Name and mobile number typed on the bill; they become a customer when the bill is saved. */
export interface Buyer { name: string; phone: string; address: string }
export interface Cart { id: string; heldId: string | null; isGst: boolean; customer: Customer | null; buyer: Buyer; interState?: boolean; lines: Line[]; billDiscount: Discount | null; pay: Pay; acceptStock: boolean }

export const EMPTY: Cart = { id: '', heldId: null, isGst: true, customer: null, buyer: { name: '', phone: '', address: '' }, lines: [], billDiscount: null, acceptStock: false, pay: { mode: 'CASH', received: '', reference: '' } };
export const typedBuyer = (c: Cart) => !c.customer && !!(c.buyer.name.trim() || c.buyer.phone.trim() || c.buyer.address.trim());
export const newCart = (): Cart => ({ ...EMPTY, id: crypto.randomUUID() });

/** A held price or discount was agreed for the held quantity only (B4): more of it is a new line at today's price. */
const fixedByHold = (c: Cart, l: Line, p?: SellableProduct) => !!l.held && (l.price !== p?.price || !!l.discount || c.billDiscount?.type === 'PERCENT');

/** Adds one piece: raises the quantity of the same product, otherwise a new line. Returns the line to select. */
export function addProduct(c: Cart, p: SellableProduct): { cart: Cart; key: string } {
  const same = c.lines.findLast((l) => l.productId === p.id && !(fixedByHold(c, l, p) && l.qty + 1000 > l.held!.qty));
  const line: Line = same ? { ...same, qty: same.qty + 1000 } : { key: crypto.randomUUID(), productId: p.id, name: p.name, unit: p.unit, qty: 1000, price: p.price, gstRate: p.gstRate, typed: false, discount: null };
  return { key: line.key, cart: { ...c, acceptStock: false, lines: same ? c.lines.map((l) => (l === same ? line : l)) : [...c.lines, line] } };
}
/** A product card: the quantity and price typed there. The same product at the same price grows its line; another price is a line of its own. */
export function addPriced(c: Cart, p: SellableProduct, qty: number, price: number): { cart: Cart; key: string } {
  const same = c.lines.findLast((l) => l.productId === p.id && l.price === price && !l.held && !l.discount);
  if (same) return { key: same.key, cart: setLine(c, same.key, { qty: same.qty + qty }) };
  const line: Line = { key: crypto.randomUUID(), productId: p.id, name: p.name, unit: p.unit, qty, price, gstRate: p.gstRate, typed: price !== p.price, discount: null };
  return { key: line.key, cart: { ...c, acceptStock: false, lines: [...c.lines, line] } };
}
export const setLine = (c: Cart, key: string, change: Partial<Line>): Cart => ({ ...c, acceptStock: false, lines: c.lines.map((l) => (l.key === key ? { ...l, ...change } : l)) });
export const dropLine = (c: Cart, key: string): Cart => ({ ...c, lines: c.lines.filter((l) => l.key !== key) });
export const inCart = (c: Cart, productId: string) => c.lines.reduce((a, l) => a + (l.productId === productId ? l.qty : 0), 0);

export function taxOf(c: Cart, shop: Shop) {
  const isGst = c.isGst && shop.gstRegistered, state = c.customer?.stateCode || c.customer?.gstin.slice(0, 2) || shop.stateCode;
  return { isGst, interState: isGst && (c.interState ?? state !== shop.stateCode), pricesIncludeTax: shop.pricesIncludeTax };
}
export const totals = (c: Cart, shop: Shop): Bill =>
  calcBill({ lines: c.lines.map((l) => ({ qty: l.qty, unitPrice: l.price, gstRate: l.gstRate, discount: l.discount })), billDiscount: c.billDiscount, roundOff: shop.roundOff, ...taxOf(c, shop) });

export interface Settled { list: { mode: PayMode; amount: number; reference?: string }[]; change: number; due: number; upi: number; problem: string | null }
export function settle(pay: Pay, total: number, hasCustomer: boolean): Settled {
  const amount = pay.mode === 'CASH' && pay.received.trim() ? parsePaise(pay.received) : total, ref = pay.reference.trim();
  if (amount === null) return { list: [], change: 0, due: 0, upi: 0, problem: 'Enter the amount in rupees, like 500 or 99.50' };
  const due = Math.max(0, total - amount);
  return {
    list: amount ? [{ mode: pay.mode, amount, ...(pay.mode === 'UPI' && ref && { reference: ref }) }] : [], change: Math.max(0, amount - total), due, upi: pay.mode === 'UPI' ? amount : 0,
    problem: due && !hasCustomer ? `${rupees(due)} is missing. Take it now, or choose a customer to sell on credit` : null,
  };
}
/** Notes a customer is likely to hand over: the next ₹10, ₹50, ₹100, ₹500 above the total. */
export const quickCash = (total: number) => [...new Set([1000, 5000, 10_000, 50_000].map((n) => Math.ceil(total / n) * n))].filter((n) => n > total).slice(0, 3);

const sendDiscount = (d: Discount | null) => d && { type: d.type, value: plainPaise(d.value) };
export const cartPayload = (c: Cart) => ({
  clientRequestId: c.id, heldInvoiceId: c.heldId, isGst: c.isGst, partyId: c.customer?.id ?? null, billDiscount: sendDiscount(c.billDiscount),
  lines: c.lines.map((l) => ({ productId: l.productId, qty: plainQty(l.qty), price: plainPaise(l.price), gstRate: l.gstRate, typed: l.typed, discount: sendDiscount(l.discount), heldLine: l.held?.line ?? null })),
});
export const billPayload = (c: Cart, shop: Shop, s: Settled, total: number) => ({
  ...cartPayload(c), payments: s.list.map((p) => ({ ...p, amount: plainPaise(p.amount) })), acceptStock: c.acceptStock, total: plainPaise(total), interState: taxOf(c, shop).interState,
});

/** Takes over what the server said has changed; the new total is then on the screen before Finish is pressed again. */
export function applyChanges(c: Cart, changes: BillChange[]): Cart {
  const next = { ...c, lines: c.lines.map((l) => ({ ...l })) };
  for (const x of changes) {
    const l = x.line === undefined ? undefined : next.lines[x.line];
    if (x.kind === 'PRICE' && l) { l.price = x.to; l.typed = false; } else if (x.kind === 'GST_RATE' && l) l.gstRate = x.to;
    else if (x.kind === 'STOCK') next.acceptStock = true; else if (x.kind === 'PLACE') next.interState = !!x.to;
  }
  return next;
}
export const fromHeld = (id: string, h: HeldCart, customer: Omit<Customer, 'balance'> | null): Cart => ({
  ...newCart(), heldId: id, isGst: h.isGst, billDiscount: h.billDiscount, customer: customer && { ...customer, balance: 0 },
  lines: h.lines.map((l, i) => ({ key: crypto.randomUUID(), productId: l.productId, name: l.name, unit: l.unit, qty: l.qty, price: l.price, gstRate: l.gstRate, typed: false, discount: l.discount, held: { line: i, qty: l.qty } })),
});

/** The open bill survives a reload, a crash or the end of the session. Unreadable data starts a new bill. */
export function loadCart(key: string): Cart | null {
  try { const c = JSON.parse(localStorage.getItem(key) ?? 'null') as Cart | null; if (!c?.id || !Array.isArray(c.lines) || !c.pay) return null; return { ...c, buyer: { ...EMPTY.buyer, ...c.buyer }, pay: c.pay.mode === 'UPI' ? c.pay : { ...c.pay, mode: 'CASH' } }; } catch { return null; }
}
export function storeCart(key: string, c: Cart) {
  try { if (c.lines.length || c.customer || typedBuyer(c)) localStorage.setItem(key, JSON.stringify(c)); else localStorage.removeItem(key); } catch { /* storage is full or off: the bill still works */ }
}

export const discountText = (d: Discount) => (d.type === 'PERCENT' ? `${plainPaise(d.value).replace(/\.?0+$/, '')}%` : rupees(d.value));
export const lineAmount = (l: Line) => mulDiv(l.qty, l.price, 1000);

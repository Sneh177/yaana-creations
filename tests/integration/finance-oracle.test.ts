// An independent check of the money: a small calculator, written from the plan and not from the app's code, replays a random but repeatable
// day-by-day history and must reach the same figures as the app. It shares no arithmetic with src/ (no calcBill, calcReturnLine, reports).
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { cancelInvoice, finaliseInvoice, type InvoiceInput } from '@/server/services/billing';
import { reconcile } from '@/server/services/catalog';
import type { Actor } from '@/server/services/core';
import { cancelExpense, createExpense } from '@/server/services/expenses';
import { moneyAccounts, partyBalances } from '@/server/services/ledger';
import { makePayment, receivePayment } from '@/server/services/payments';
import { createProduct } from '@/server/services/products';
import { cancelPurchase, createPurchase, createPurchaseReturn } from '@/server/services/purchases';
import { bestSellers, ledgerProfit, profitAndLoss, runReport, type ReportTable } from '@/server/services/reports';
import { createSalesReturn } from '@/server/services/returns';
import { adjustStock } from '@/server/services/stock-admin';
import { EMPTY } from '@/app/(app)/products/_lib/rules';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const db = testDb();
afterEach(() => { vi.useRealTimers(); });
afterAll(() => db.$disconnect());

// ── The calculator. Money in paise, quantity in thousandths, unit cost in ₹/10,000 ──
/** a × b ÷ c, half away from zero. */
function part(a: number, b: number, c: number) {
  const top = BigInt(a) * BigInt(b), minus = top < 0n, n = minus ? -top : top, d = BigInt(c), whole = n / d;
  const r = Number(n % d * 2n >= d ? whole + 1n : whole);
  return minus && r ? -r : r;
}
interface Tax { taxable: number; cgst: number; sgst: number; igst: number }
const taxOf = (t: Tax) => t.cgst + t.sgst + t.igst;
function gst(net: number, rate: number, inclusive: boolean, far: boolean): Tax {
  const base = inclusive ? 10_000 + rate : 10_000, igst = far ? part(net, rate, base) : 0, half = far ? 0 : part(net, rate, 2 * base);
  return { taxable: inclusive ? net - igst - 2 * half : net, cgst: half, sgst: half, igst };
}
interface Prod { id: string; name: string; hsn: string; price: number; rate: number; typed: number; qty: number; avg: number }
interface SoldLine extends Tax { p: Prod; qty: number; rate: number; cost4: number; cost: number; short: number; returned: number }
interface Doc { id: string; date: number; day: string; n: number; party: string | null; total: number; paid: number; returned: number; cancelled: boolean; hasReturn: boolean }
interface Bill extends Doc { isGst: boolean; roundOff: number; lines: SoldLine[] }
interface BoughtLine extends Tax { p: Prod; qty: number; rate: number; cost4: number; cost: number; lost: boolean; returned: number }
interface Buy extends Doc { roundOff: number; lines: BoughtLine[] }
/** One line of the books. Sales and returns carry the product; cancelled documents are taken out by `doc`. */
interface Entry { day: string; doc?: string; sales?: number; returns?: number; cogs?: number; loss?: number; expense?: number; round?: number }
interface TaxEntry extends Tax { day: string; doc: string; side: 'sale' | 'buy'; rate: number; isGst: boolean; p: Prod; qty: number; cost: number; missing: boolean }

class Books {
  entries: Entry[] = []; taxes: TaxEntry[] = []; owed = new Map<string, number>(); cash = 0; bank = 0; bills: Bill[] = []; buys: Buy[] = [];
  owe(party: string | null, by: number) { if (party) this.owed.set(party, (this.owed.get(party) ?? 0) + by); }
  money(mode: string, by: number) { if (mode === 'CASH') this.cash += by; else this.bank += by; }
  drop(doc: string) { this.entries = this.entries.filter((e) => e.doc !== doc); this.taxes = this.taxes.filter((e) => e.doc !== doc); }
  /** Moves stock and returns what is lost (+) or gained (−): the change in stock value the document itself does not explain. */
  move(p: Prod, kind: 'sale' | 'back' | 'buy' | 'unbuy' | 'adjust', qty: number, cost4: number, value: number) {
    const worth = () => part(p.qty, p.avg, 100_000), before = worth(), was = p.qty, now = was + qty, signed = qty < 0 ? -value : value;
    const mixed = () => { const n = BigInt(was) * BigInt(p.avg) + BigInt(signed) * 100_000n, neg = n < 0n, a = neg ? -n : n, d = BigInt(now), q = a / d + (a % d * 2n >= d ? 1n : 0n); return Number(neg ? -q : q); };
    if (kind === 'sale') { if (p.avg === 0 && now < 0) p.avg = cost4; }
    else if (kind === 'unbuy') { if (now > 0) { const a = mixed(); if (a >= 0) p.avg = a; } }
    else if (kind === 'adjust' ? qty > 0 && p.avg === 0 : !(kind === 'back' && cost4 === 0 && p.avg > 0)) p.avg = was <= 0 ? cost4 : mixed();
    p.qty = now;
    return before + signed - worth();
  }
  sum(from: string, to: string, k: 'sales' | 'returns' | 'cogs' | 'loss' | 'expense' | 'round') { return this.entries.filter((e) => e.day >= from && e.day <= to).reduce((a, e) => a + (e[k] ?? 0), 0); }
  profit(from: string, to: string) {
    const s = (k: Parameters<Books['sum']>[2]) => this.sum(from, to, k), netSales = s('sales') - s('returns');
    return { sales: s('sales'), returns: s('returns'), netSales, cogs: s('cogs'), stockLoss: s('loss'), expenseTotal: s('expense'), roundOff: s('round'), netProfit: netSales - s('cogs') - s('loss') - s('expense') + s('round') };
  }
}
/** Oldest unpaid bill first. */
function settle(docs: Doc[], party: string, amount: number) {
  for (const d of docs.filter((x) => x.party === party && !x.cancelled).sort((a, b) => a.date - b.date || a.n - b.n)) { const use = Math.min(amount, d.total - d.returned - d.paid); d.paid += use; amount -= use; }
}
/** Part of a line, so that all parts add up to the whole. */
const slice = (l: { qty: number; returned: number }, qty: number, whole: number) => part(whole, l.returned + qty, l.qty) - part(whole, l.returned, l.qty);
const sliceTax = (l: Tax & { qty: number; returned: number }, qty: number): Tax => ({ taxable: slice(l, qty, l.taxable), cgst: slice(l, qty, l.cgst), sgst: slice(l, qty, l.sgst), igst: slice(l, qty, l.igst) });
const minus = (t: Tax): Tax => ({ taxable: 0 - t.taxable, cgst: 0 - t.cgst, sgst: 0 - t.sgst, igst: 0 - t.igst });
const add = <T>(list: T[], f: (x: T) => number) => list.reduce((a, x) => a + f(x), 0);
const paise = (d: { toFixed(n: number): string }) => Number(d.toFixed(2).replace('.', ''));
const DAY = 86_400_000, indiaDay = (ms: number) => new Date(ms + 330 * 60_000).toISOString().slice(0, 10), noon = (day: string) => Date.parse(`${day}T06:30:00Z`);

const OPERATIONS = 130;
for (const { seed, registered, inclusive, roundOff } of [
  { seed: 11, registered: true, inclusive: true, roundOff: true }, { seed: 22, registered: true, inclusive: false, roundOff: true },
  { seed: 33, registered: false, inclusive: true, roundOff: true }, { seed: 44, registered: true, inclusive: true, roundOff: false },
]) it(`seed ${seed}: ${registered ? 'GST shop' : 'no GST'}, prices ${inclusive ? 'include' : 'exclude'} GST${roundOff ? '' : ', no round-off'}`, async () => {
  let state = seed; const rnd = (n: number) => { state = (Math.imul(state, 48271) + 11) >>> 0; state ^= state >>> 13; state >>>= 0; return state % n; }, pick = <T>(a: T[]) => a[rnd(a.length)]!;
  await wipe(db);
  const start = Date.parse('2026-03-10T04:00:00Z'); let clock = start; // the history runs over 31 March, India time
  const tick = (ms: number) => { clock += ms; vi.useFakeTimers({ toFake: ['Date'], now: clock }); }; tick(0);
  const b = (await makeBusiness(db)).id; await db.business.update({ where: { id: b }, data: { gstRegistered: registered, pricesIncludeTax: inclusive, roundOffEnabled: roundOff, negativeStock: 'ALLOW' } });
  const admin: Actor = { id: (await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN')).id, businessId: b, role: 'ADMIN' }, books = new Books();
  const party = async (kind: 'CUSTOMER' | 'SUPPLIER', name: string, stateCode: string) => (await db.party.create({ data: { businessId: b, kind, name, stateCode } })).id;
  const near = await party('CUSTOMER', 'Near', '24'), far = await party('CUSTOMER', 'Far', '27'), mills = await party('SUPPLIER', 'Mills', '24'), mumbai = await party('SUPPLIER', 'Mumbai', '27');
  const prods: Prod[] = [];
  for (const [name, price, rate, cost, qty] of [['Kurta', 104_950, 500, 61_233, 20_000], ['Coat', 299_900, 1800, 0, 0], ['Cloth', 14_999, 500, 7_777, 12_345], ['Pin', 333, 0, 100, 0], ['Shawl', 9_999, 1800, 3_333, 7_000]] as const) {
    const id = uuid(), hsn = `62${10 + prods.length}`, money = (n: number) => (n ? (n / 100).toFixed(2) : '');
    await createProduct(db, admin, { id, active: true, raw: { ...EMPTY, name, hsn, gst: String(rate / 100), price: money(price), purchase: money(cost), stock: qty ? (qty / 1000).toFixed(3) : '' } });
    prods.push({ id, name, hsn, price, rate, typed: cost, qty, avg: qty ? cost * 100 : 0 });
  }
  const done: Record<string, number> = {}, count = (k: string) => { done[k] = (done[k] ?? 0) + 1; };
  const expenses: { id: string; net: number; paid: number; mode: 'CASH' | 'BANK' }[] = [];

  const sell = async () => {
    const today = indiaDay(clock), old = rnd(8) === 0, day = old ? indiaDay(clock - DAY * (1 + rnd(9))) : today, who = pick([null, near, near, far]), isGst = rnd(6) > 0, taxed = isGst && registered, away = taxed && who === far;
    const asked = Array.from({ length: 1 + rnd(3) }, () => {
      const p = pick(prods), typed = rnd(5) === 0, price = typed ? 1 + rnd(200_000) : p.price;
      return { p, qty: rnd(2) ? 1000 * (1 + rnd(4)) : 1 + rnd(4000), price, typed, discount: rnd(3) ? null : rnd(2) ? { type: 'PERCENT' as const, value: 1 + rnd(3000) } : { type: 'AMOUNT' as const, value: 1 + rnd(2000) } };
    });
    const off = (amount: number, d: { type: 'PERCENT' | 'AMOUNT'; value: number } | null) => (!d ? 0 : Math.min(amount, d.type === 'PERCENT' ? part(amount, d.value, 10_000) : d.value));
    const nets = asked.map((l) => { const gross = part(l.qty, l.price, 1000); return gross - off(gross, l.discount); }), all = add(nets, (n) => n);
    const billDiscount = rnd(3) ? null : rnd(2) ? { type: 'PERCENT' as const, value: 1 + rnd(2000) } : { type: 'AMOUNT' as const, value: 1 + rnd(5000) };
    // the bill discount: everyone's share rounded down, the paise left over from the largest line
    const give = off(all, billDiscount), shares = nets.map((n) => (all ? Number(BigInt(give) * BigInt(n) / BigInt(all)) : 0)); let left = give - add(shares, (n) => n);
    for (const i of nets.map((_, i) => i).sort((x, y) => nets[y]! - nets[x]! || x - y)) { const more = Math.min(left, nets[i]! - shares[i]!); shares[i]! += more; left -= more; }
    const taxes = asked.map((l, i) => (taxed ? gst(nets[i]! - shares[i]!, l.p.rate, inclusive, away) : { taxable: nets[i]! - shares[i]!, cgst: 0, sgst: 0, igst: 0 }));
    const exact = add(taxes, (t) => t.taxable + taxOf(t)), total = roundOff ? part(exact, 1, 100) * 100 : exact;

    const credit = who !== null && rnd(2) === 0, upi = total && rnd(2) ? rnd(total) : 0, rest = credit ? (total - upi ? rnd(total - upi) : 0) : total - upi, change = !credit && rest ? rnd(50_000) : 0;
    const payments: InvoiceInput['payments'] = [...(upi ? [{ mode: 'UPI' as const, amount: upi }] : []), ...(rest ? [{ mode: 'CASH' as const, amount: rest + change }] : [])];
    const r = await finaliseInvoice(db, admin, { clientRequestId: uuid(), isGst, partyId: who, date: day, billDiscount, payments, lines: asked.map((l) => ({ productId: l.p.id, qty: l.qty, price: l.price, gstRate: l.p.rate, typed: l.typed, discount: l.discount })) });
    expect([r.grandTotal, r.change], `bill ${r.number}`).toEqual([total, change]);

    // all unit costs are taken before any line leaves the shelf
    const costs = asked.map((l) => l.p.avg || l.p.typed * 100);
    const lines = asked.map((l, i): SoldLine => {
      const cost4 = costs[i]!, cost = part(l.qty, cost4, 100_000), loss = books.move(l.p, 'sale', -l.qty, cost4, cost), line = { ...taxes[i]!, p: l.p, qty: l.qty, rate: taxed ? l.p.rate : 0, cost4, cost, short: Math.min(l.qty, Math.max(0, -l.p.qty)), returned: 0 };
      books.entries.push({ day, doc: r.id, sales: line.taxable, cogs: cost }, { day, loss }); books.taxes.push({ ...taxes[i]!, day, doc: r.id, side: 'sale', rate: line.rate, isGst: taxed, p: l.p, qty: l.qty, cost, missing: !cost4 }); return line;
    });
    books.entries.push({ day, doc: r.id, round: total - exact }); books.owe(who, total - upi - rest); books.money('UPI', upi); books.money('CASH', rest);
    books.bills.push({ id: r.id, date: day === today ? clock : noon(day), day, n: books.bills.length, party: who, total, paid: upi + rest, returned: 0, cancelled: false, hasReturn: false, isGst: taxed, roundOff: total - exact, lines }); count('bill'); if (old) count('backdated');
  };

  const giveBack = async () => {
    const open = books.bills.filter((x) => !x.cancelled && x.lines.some((l) => l.returned < l.qty)); if (!open.length) return;
    const bill = pick(open), full = rnd(3) === 0, day = indiaDay(clock), chosen = bill.lines.map((l) => { const can = l.qty - l.returned; return !can ? 0 : full ? can : rnd(2) ? 1 + rnd(can) : 0; });
    if (!chosen.some((n) => n)) return;
    const refund = bill.party && rnd(2) ? 'CREDIT' as const : pick(['CASH' as const, 'UPI' as const]), saved = await db.invoiceLine.findMany({ where: { invoiceId: bill.id }, orderBy: { lineNo: 'asc' }, select: { id: true } });
    const r = await createSalesReturn(db, admin, { clientRequestId: uuid(), invoiceId: bill.id, reason: 'too small', refund, lines: chosen.flatMap((qty, i) => (qty ? [{ invoiceLineId: saved[i]!.id, qty }] : [])) });
    let value = 0;
    bill.lines.forEach((l, i) => {
      const qty = chosen[i]!; if (!qty) return;
      const t = sliceTax(l, qty), cost = slice(l, qty, l.cost); value += t.taxable + taxOf(t);
      // unknown cost: what was sold below zero comes back first and undoes the loss booked for it; the rest is an opening balance
      const shortBack = Math.min(l.short, l.returned + qty) - Math.min(l.short, l.returned), opening = !l.cost4 && l.p.avg ? part(qty - shortBack, l.p.avg, 100_000) : 0;
      const loss = books.move(l.p, 'back', qty, l.cost4, cost) + opening;
      books.entries.push({ day, returns: t.taxable, cogs: 0 - cost, loss }); books.taxes.push({ ...minus(t), day, doc: r.id, side: 'sale', rate: l.rate, isGst: bill.isGst, p: l.p, qty: -qty, cost: -cost, missing: !l.cost4 }); l.returned += qty;
    });
    const left = bill.total - bill.returned, total = bill.lines.every((l) => l.returned === l.qty) ? left : Math.min(left, value), over = Math.max(0, bill.paid + total - left);
    expect([r.total, r.refunded], `return ${r.number}`).toEqual([total, refund === 'CREDIT' ? 0 : over]);
    books.entries.push({ day, round: value - total }); bill.returned += total; bill.paid -= over; bill.hasReturn = true; books.owe(bill.party, -total);
    if (refund !== 'CREDIT') { books.owe(bill.party, over); books.money(refund, -over); }
    count(full ? 'full return' : 'part return');
  };

  const cancel = async () => {
    const open = books.bills.filter((x) => !x.cancelled && !x.hasReturn); if (!open.length) return;
    const bill = pick(open), refund = bill.party && rnd(2) ? 'CREDIT' as const : 'CASH' as const;
    await cancelInvoice(db, admin, { id: bill.id, reason: 'mistake', refund });
    books.drop(bill.id); // gone from its own month
    for (const l of bill.lines) { const opening = !l.cost4 && l.p.avg ? part(l.qty - l.short, l.p.avg, 100_000) : 0; books.entries.push({ day: bill.day, loss: books.move(l.p, 'back', l.qty, l.cost4, l.cost) + opening }); }
    books.owe(bill.party, -bill.total); if (refund === 'CASH') { books.owe(bill.party, bill.paid); books.money('CASH', -bill.paid); }
    bill.paid = 0; bill.cancelled = true; count('cancelled bill');
  };

  const buy = async () => {
    const day = indiaDay(clock - (rnd(4) ? 0 : DAY * (1 + rnd(5)))), supplier = pick([mills, mumbai]), lost = rnd(3) === 0, claim = registered && !lost;
    const lines = Array.from({ length: 1 + rnd(2) }, (): BoughtLine & { price: number; discount: number } => {
      const p = pick(prods), qty = 1000 * (1 + rnd(9)) + (rnd(3) ? 0 : rnd(1000)), price = 100 + rnd(p.price), gross = part(qty, price, 1000), discount = rnd(4) ? 0 : 1 + rnd(Math.max(1, gross >> 3)), rate = pick([0, 500, 1800]), t = gst(gross - discount, rate, false, supplier === mumbai), cost = claim ? t.taxable : t.taxable + taxOf(t);
      return { ...t, p, qty, price, discount, rate, cost, cost4: part(cost, 100_000, qty), lost: cost > t.taxable, returned: 0 };
    });
    const exact = add(lines, (l) => l.taxable + taxOf(l)), total = rnd(2) ? part(exact, 1, 100) * 100 : exact, paid = rnd(2) ? rnd(total) : 0;
    const r = await createPurchase(db, admin, { clientRequestId: uuid(), supplierId: supplier, supplierBillNo: '', billDate: day, gstNotClaimable: lost, billTotal: total, confirmDuplicate: true, payment: paid ? { mode: 'BANK', reference: '', amount: paid } : null,
      lines: lines.map((l) => ({ productId: l.p.id, qty: l.qty, price: l.price, discount: l.discount || null, gstRate: l.rate })) });
    for (const l of lines) { books.entries.push({ day, loss: books.move(l.p, 'buy', l.qty, l.cost4, l.cost) }); books.taxes.push({ ...l, day, doc: r.id, side: 'buy', isGst: true, missing: false }); }
    books.entries.push({ day, doc: r.id, round: exact - total }); books.owe(supplier, total - paid); books.money('BANK', -paid);
    books.buys.push({ id: r.id, date: day === indiaDay(clock) ? clock : noon(day), day, n: books.buys.length, party: supplier, total, paid, returned: 0, cancelled: false, hasReturn: false, roundOff: total - exact, lines }); count(claim ? 'purchase' : 'purchase, GST in cost');
  };
  const sendBack = async () => {
    const open = books.buys.filter((x) => !x.cancelled && x.lines.some((l) => l.returned < l.qty)); if (!open.length) return;
    const doc = pick(open), day = indiaDay(clock), i = doc.lines.findIndex((l) => l.returned < l.qty), l = doc.lines[i]!, qty = rnd(3) ? 1 + rnd(l.qty - l.returned) : l.qty - l.returned, cashBack = rnd(2) === 0;
    const id = (await db.purchaseLine.findFirstOrThrow({ where: { purchaseId: doc.id, lineNo: i + 1 } })).id;
    const r = await createPurchaseReturn(db, admin, { clientRequestId: uuid(), purchaseId: doc.id, reason: 'torn', confirmNegative: true, refund: cashBack ? { mode: 'CASH', reference: '' } : null, lines: [{ lineId: id, qty }] });
    const t = sliceTax(l, qty), value = t.taxable + taxOf(t), cost = l.lost ? value : t.taxable; l.returned += qty;
    books.entries.push({ day, loss: books.move(l.p, 'unbuy', -qty, l.cost4, cost) }); books.taxes.push({ ...minus(t), day, doc: r.id, side: 'buy', rate: l.rate, isGst: true, p: l.p, qty: -qty, cost: -cost, missing: false });
    const left = doc.total - doc.returned, total = doc.lines.every((x) => x.returned === x.qty) ? left : Math.min(left, value), over = Math.max(0, doc.paid + total - left);
    books.entries.push({ day, round: total - value }); doc.returned += total; doc.paid -= over; doc.hasReturn = true; books.owe(doc.party, -total); if (cashBack) { books.owe(doc.party, over); books.money('CASH', over); } count('purchase return');
  };
  const cancelBuy = async () => {
    const open = books.buys.filter((x) => !x.cancelled && !x.hasReturn); if (!open.length) return;
    const doc = pick(open), cashBack = rnd(2) === 0; await cancelPurchase(db, admin, { id: doc.id, reason: 'mistake', confirmNegative: true, refund: cashBack ? { mode: 'CASH', reference: '' } : null });
    books.drop(doc.id); for (const l of doc.lines) books.entries.push({ day: doc.day, loss: books.move(l.p, 'unbuy', -l.qty, l.cost4, l.cost) });
    books.owe(doc.party, -doc.total); if (cashBack) { books.owe(doc.party, doc.paid); books.money('CASH', doc.paid); } doc.cancelled = true; count('cancelled purchase');
  };
  const pay = async () => {
    const customer = rnd(2) === 0, who = customer ? pick([near, far]) : pick([mills, mumbai]), amount = 1 + rnd(400_000), mode = pick(['CASH' as const, 'UPI' as const]);
    await (customer ? receivePayment : makePayment)(db, admin, { clientRequestId: uuid(), partyId: who, date: indiaDay(clock), amount, mode, reference: '', allocations: null });
    settle(customer ? books.bills : books.buys, who, amount); books.owe(who, -amount); books.money(mode, customer ? amount : -amount); count(customer ? 'received' : 'paid');
  };
  const spend = async () => {
    const gone = expenses.length && rnd(4) === 0 ? expenses.pop() : undefined;
    if (gone) { await cancelExpense(db, admin, { id: gone.id, reason: 'mistake' }); books.drop(gone.id); books.money(gone.mode, gone.paid); count('cancelled expense'); return; }
    const paid = 1000 + rnd(90_000), tax = rnd(2) ? 1 + rnd(900) : 0, mode = pick(['CASH' as const, 'BANK' as const]), net = registered ? paid - tax : paid, day = indiaDay(clock - DAY * rnd(3));
    const { id } = await createExpense(db, admin, { clientRequestId: uuid(), date: day, category: 'Rent', amount: paid, gst: tax || null, gstin: tax ? '24AAAAA0000A1Z8' : '', note: '', mode, accountId: null });
    books.entries.push({ day, doc: id, expense: net }); books.money(mode, -paid); expenses.push({ id, net, paid, mode }); count('expense');
  };
  const adjust = async () => {
    const p = pick(prods.filter((x) => x.avg || x.typed)), day = indiaDay(clock), cost4 = p.avg || p.typed * 100, how = p.qty > 0 ? pick(['DAMAGED' as const, 'FOUND' as const, 'COUNT_CORRECTION' as const]) : pick(['FOUND' as const, 'COUNT_CORRECTION' as const]);
    const n = how === 'DAMAGED' ? 1 + rnd(p.qty) : 1 + rnd(9000), change = how === 'DAMAGED' ? -n : how === 'FOUND' ? n : n - p.qty; if (!change) return;
    await adjustStock(db, admin, { productId: p.id, reason: how, qty: n, shown: p.qty, note: '', clientRequestId: uuid() });
    const value = part(Math.abs(change), cost4, 100_000); books.entries.push({ day, loss: books.move(p, 'adjust', change, cost4, value) - Math.sign(change) * value }); count('adjustment');
  };
  /** New price and GST rate: only later bills may notice. */
  const reprice = async () => { const p = pick(prods); p.price = 100 + rnd(300_000); p.rate = pick([0, 500, 1800]); await db.product.update({ where: { id: p.id }, data: { salePrice: (p.price / 100).toFixed(2), gstRate: p.rate / 100 } }); count('new price'); };

  const check = async () => {
    const saved = await db.product.findMany({ where: { businessId: b } });
    expect(saved.map((p) => [p.name, Number(p.stockQty.toFixed(3).replace('.', '')), Number(p.avgCost.toFixed(4).replace('.', ''))]).sort()).toEqual(prods.map((p) => [p.name, p.qty, p.avg]).sort());
    const owed = new Map([...(await partyBalances(db, b, 'CUSTOMER')), ...(await partyBalances(db, b, 'SUPPLIER'))]); for (const id of [near, far, mills, mumbai]) expect(owed.get(id) ?? 0, 'balance').toBe(books.owed.get(id) ?? 0);
    expect((await moneyAccounts(db, b)).map((a) => a.balance)).toEqual([books.cash, books.bank]); expect(await reconcile(db, b)).toEqual([]);
  };
  for (let i = 0; i < OPERATIONS; i++) {
    tick(1000 * (20_000 + rnd(50_000))); // 6 to 19 hours, so about 65 days
    await pick([sell, sell, sell, sell, sell, sell, sell, giveBack, giveBack, giveBack, cancel, buy, buy, buy, sendBack, cancelBuy, pay, pay, spend, adjust, adjust, reprice])();
    if (i % 30 === 29) await check();
  }
  tick(60_000); await check();
  for (const k of ['bill', 'backdated', 'part return', 'full return', 'cancelled bill', 'purchase return', 'cancelled purchase', 'received', 'paid', 'expense', 'adjustment', 'new price']) expect(done[k] ?? 0, k).toBeGreaterThan(0);

  // every bill: totals, tax split and cost of each line, what is paid
  const bills = new Map((await db.invoice.findMany({ where: { businessId: b }, include: { lines: { orderBy: { lineNo: 'asc' } } } })).map((x) => [x.id, x])); expect(bills.size).toBe(books.bills.length);
  for (const x of books.bills) {
    const s = bills.get(x.id)!;
    expect([paise(s.grandTotal), paise(s.roundOff), paise(s.amountReturned), paise(s.amountPaid), s.status, paise(s.taxableTotal), paise(s.cgstTotal), paise(s.sgstTotal), paise(s.igstTotal)], s.number!)
      .toEqual([x.total, x.roundOff, x.returned, x.paid, x.cancelled ? 'CANCELLED' : 'FINAL', add(x.lines, (l) => l.taxable), add(x.lines, (l) => l.cgst), add(x.lines, (l) => l.sgst), add(x.lines, (l) => l.igst)]);
    expect(paise(s.subTotal) - paise(s.discountTotal)).toBe(paise(s.taxableTotal));
    expect(s.lines.map((l) => [paise(l.taxableValue), paise(l.cgst), paise(l.sgst), paise(l.igst), paise(l.costTotal)]), s.number!).toEqual(x.lines.map((l) => [l.taxable, l.cgst, l.sgst, l.igst, l.cost]));
  }
  for (const x of books.buys) { const s = await db.purchase.findUniqueOrThrow({ where: { id: x.id } }); expect([paise(s.grandTotal), paise(s.roundOff), paise(s.amountReturned), s.status]).toEqual([x.total, x.roundOff, x.returned, x.cancelled ? 'CANCELLED' : 'FINAL']); }

  const end = indiaDay(clock), ranges = [['2026-03-01', '2026-03-31'], ['2026-04-01', '2026-04-30'], ['2026-05-01', '2026-05-31'], ['2026-03-01', end], ['2026-03-31', '2026-04-01'], ['2026-03-20', '2026-04-11']] as const;
  for (const [from, to] of ranges) {
    const mine = books.profit(from, to), app = await profitAndLoss(db, b, { from, to }), { sales: _s, returns: _r, ...rest } = mine;
    expect(app, `profit ${from} to ${to}`).toMatchObject(mine); expect(await ledgerProfit(db, b, { from, to }), `ledger ${from} to ${to}`).toEqual(rest);
    const inside = books.taxes.filter((t) => t.day >= from && t.day <= to), missing = inside.filter((t) => t.side === 'sale' && t.missing); expect(app.gst).toBe(add(inside.filter((t) => t.side === 'sale'), (t) => t.cgst + t.sgst + t.igst));
    expect(app.missing).toEqual({ sales: missing.filter((t) => t.qty > 0).length, value: add(missing.filter((t) => t.qty > 0), (t) => t.taxable), returns: missing.filter((t) => t.qty < 0).length, returnValue: 0 - add(missing.filter((t) => t.qty < 0), (t) => t.taxable) });

    const gstReport = (await runReport(db, admin, 'gst', { range: { from, to } })).tables, rows = (t: ReportTable, keys: string[]) => t.rows.map((r) => [...keys, 'taxable', 'cgst', 'sgst', 'igst'].map((k) => r.cells[k])).sort();
    const grouped = (list: TaxEntry[], key: (t: TaxEntry) => (string | number)[], qty = false) => {
      const m = new Map<string, TaxEntry[]>(); for (const t of list) { const k = JSON.stringify(key(t)); m.set(k, [...(m.get(k) ?? []), t]); }
      return [...m].map(([k, ts]) => [...JSON.parse(k) as string[], ...(qty ? [add(ts, (t) => t.qty)] : []), add(ts, (t) => t.taxable), add(ts, (t) => t.cgst), add(ts, (t) => t.sgst), add(ts, (t) => t.igst)]).sort();
    };
    const sales = inside.filter((t) => t.side === 'sale'), percent = (t: TaxEntry) => `${t.rate / 100}%`;
    expect(rows(gstReport[0]!, ['rate']), 'GST on sales').toEqual(grouped(sales, (t) => [t.isGst ? percent(t) : 'Bills without GST']));
    expect(rows(gstReport[1]!, ['rate']), 'GST on purchases').toEqual(grouped(inside.filter((t) => t.side === 'buy'), (t) => [percent(t)]));
    expect(rows(gstReport[2]!, ['hsn', 'rate', 'qty']), 'GST by HSN').toEqual(grouped(sales.filter((t) => t.isGst), (t) => [t.p.hsn, percent(t)], true));
  }

  for (const month of ['2026-03', '2026-04']) {
    const best = await bestSellers(db, b, `${month}-01`), sold = books.taxes.filter((t) => t.side === 'sale' && t.day.startsWith(month));
    const mine = prods.flatMap((p) => { const ts = sold.filter((t) => t.p === p); return ts.length ? [{ name: p.name, qty: add(ts, (t) => t.qty), net: add(ts, (t) => t.taxable), cost: add(ts, (t) => t.cost), missing: ts.some((t) => t.missing) }] : []; });
    expect(best.all.map(({ name, qty, net, cost, missing }) => ({ name, qty, net, cost, missing })).sort((x, y) => (x.name < y.name ? -1 : 1))).toEqual([...mine].sort((x, y) => (x.name < y.name ? -1 : 1)));
    const rank = (list: typeof mine, f: (x: (typeof mine)[number]) => number) => list.filter((x) => x.net > 0).map((x) => [x.name, 1 + list.filter((y) => y.net > 0 && f(y) > f(x)).length]).sort();
    expect(best.byValue.map((x) => [x.name, x.rank]).sort()).toEqual(rank(mine, (x) => x.net)); expect(best.byQty.flatMap((u) => u.rows).map((x) => [x.name, x.rank]).sort()).toEqual(rank(mine, (x) => x.qty));
    expect(best.byProfit.map((x) => [x.name, x.rank]).sort()).toEqual(rank(mine.filter((x) => !x.missing), (x) => x.net - x.cost));
  }
}, 240_000);

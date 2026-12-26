// Every report: one definition feeds the screen, the Excel download and the printed page. Figures are added up in the database from stored
// document lines, in India-time days (dayRange), for one shop, and agree with the ledger to the paisa (tests/integration/reports.test.ts).
// Sales lines count on the bill date, returns on the return date; cancelled bills count nowhere (PRICING_ANALYTICS_PLAN §5–6).
import { Prisma } from '@/generated/prisma/client';
import type { Db } from '@/server/db';
import { AppError } from '@/server/errors';
import { can, type Action } from '@/server/auth/permissions';
import { cost4Of, marginPercent, milliOf, paiseOf, percent, rupees } from '@/lib/money';
import { addDays, dayRange, fmtDate, fmtMonth, fyStart, isYmd, monthEnd, monthStart, ymd } from '@/lib/dates';
import type { Sheet } from '@/lib/xlsx';
import type { Actor } from './core';
import { outstanding } from './payments';
import { imageVersion, WITH_IMAGE } from './product-image';
import { VALUED } from './stock';

const { sql, raw } = Prisma;
type Sql = Prisma.Sql;

// ── Date ranges ────────────────────────────────────────────────
export interface Range { from: string; to: string }
export const PRESETS = { today: 'Today', yesterday: 'Yesterday', '7days': '7 days', month: 'This month', 'last-month': 'Last month', fy: 'This financial year' } as const;
export type Preset = keyof typeof PRESETS | 'custom';
type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/** Reads ?range=…&from=…&to=… . Anything unreadable falls back to the default preset. */
export function readRange(p: Params, fallback: Exclude<Preset, 'custom'>, today = ymd()): Range & { preset: Preset } {
  const from = one(p.from), to = one(p.to), asked = one(p.range);
  if (asked === 'custom' && isYmd(from) && isYmd(to)) return { preset: 'custom', from: from < to ? from : to, to: from < to ? to : from };
  const preset = Object.hasOwn(PRESETS, asked) ? (asked as keyof typeof PRESETS) : fallback, before = addDays(monthStart(today), -1);
  const r: Record<keyof typeof PRESETS, Range> = {
    today: { from: today, to: today }, yesterday: { from: addDays(today, -1), to: addDays(today, -1) }, '7days': { from: addDays(today, -6), to: today },
    month: { from: monthStart(today), to: today }, 'last-month': { from: monthStart(before), to: before }, fy: { from: fyStart(today), to: today },
  };
  return { preset, ...r[preset] };
}

// ── SQL pieces (every one starts from the shop's own documents) ──
const at = (d: Date) => sql`${d.toISOString().slice(0, 23)}::timestamp`;
const within = (column: string, r: Range) => { const d = dayRange(r.from, r.to); return sql`${raw(column)} >= ${at(d.gte)} AND ${raw(column)} < ${at(d.lt)}`; };

/** Sold lines, and returned lines as negatives. Cost missing = sold with unit cost 0 (M9a). */
const saleLines = (b: string, r: Range): Sql => sql`(
  SELECT i.id AS "invoiceId", i.date AS at, i."isGst", l."productId", l.unit, COALESCE(l.hsn, '') AS hsn, l."gstRate" AS rate, l.qty, l."taxableValue" AS taxable,
    l.cgst, l.sgst, l.igst, l."lineTotal" AS total, l."costTotal" AS cost, l."unitCost" = 0 AS missing, TRUE AS sold
  FROM "Invoice" i JOIN "InvoiceLine" l ON l."invoiceId" = i.id WHERE i."businessId" = ${b}::uuid AND i.status = 'FINAL' AND ${within('i.date', r)}
  UNION ALL
  SELECT s."invoiceId", s.date, i."isGst", l."productId", l.unit, COALESCE(l.hsn, ''), l."gstRate", -x.qty, -x."taxableValue",
    -x.cgst, -x.sgst, -x.igst, -x."lineTotal", -x."costTotal", x."unitCost" = 0, FALSE
  FROM "SalesReturn" s JOIN "SalesReturnLine" x ON x."salesReturnId" = s.id JOIN "InvoiceLine" l ON l.id = x."invoiceLineId" JOIN "Invoice" i ON i.id = s."invoiceId"
  WHERE s."businessId" = ${b}::uuid AND ${within('s.date', r)})`;

/** Bills, and returns as negatives. `userId`: only what this person recorded. */
const saleDocs = (b: string, r: Range, userId?: string): Sql => sql`(
  SELECT i.id, i.date, i.number, 'Bill' AS type, COALESCE(NULLIF(i."customerName", ''), p.name, 'Walk-in') AS party, i."createdById" AS "userId", i."taxableTotal" AS taxable,
    i."cgstTotal" + i."sgstTotal" + i."igstTotal" AS gst, i."roundOff" AS round, i."grandTotal" AS total, i."grandTotal" - i."amountReturned" - i."amountPaid" AS due
  FROM "Invoice" i LEFT JOIN "Party" p ON p.id = i."partyId"
  WHERE i."businessId" = ${b}::uuid AND i.status = 'FINAL' AND ${within('i.date', r)} ${userId ? sql`AND i."createdById" = ${userId}::uuid` : Prisma.empty}
  UNION ALL
  SELECT i.id, s.date, s.number, 'Return', COALESCE(NULLIF(i."customerName", ''), p.name, 'Walk-in'), s."createdById", -s."taxableTotal",
    -(s."cgstTotal" + s."sgstTotal" + s."igstTotal"), -s."roundOff", -s.total, 0
  FROM "SalesReturn" s JOIN "Invoice" i ON i.id = s."invoiceId" LEFT JOIN "Party" p ON p.id = i."partyId"
  WHERE s."businessId" = ${b}::uuid AND ${within('s.date', r)} ${userId ? sql`AND s."createdById" = ${userId}::uuid` : Prisma.empty})`;

const purchaseDocs = (b: string, r: Range): Sql => sql`(
  SELECT p.id, p."billDate" AS date, p.number, COALESCE(p."supplierBillNo", '') AS "billNo", 'Purchase' AS type, p."supplierId", p."taxableTotal" AS taxable,
    p."cgstTotal" + p."sgstTotal" + p."igstTotal" AS gst, p."roundOff" AS round, p."grandTotal" AS total, p."grandTotal" - p."amountReturned" - p."amountPaid" AS due
  FROM "Purchase" p WHERE p."businessId" = ${b}::uuid AND p.status = 'FINAL' AND ${within('p."billDate"', r)}
  UNION ALL
  SELECT p.id, x.date, x.number, COALESCE(p."supplierBillNo", ''), 'Return', p."supplierId", -x."taxableTotal", -(x."cgstTotal" + x."sgstTotal" + x."igstTotal"),
    x."taxableTotal" + x."cgstTotal" + x."sgstTotal" + x."igstTotal" - x.total, -x.total, 0
  FROM "PurchaseReturn" x JOIN "Purchase" p ON p.id = x."purchaseId" WHERE x."businessId" = ${b}::uuid AND ${within('x.date', r)})`;

/** Stock written off or found, and cost differences: exactly what is posted to STOCK_ADJ. Movements carry the date of their journal,
 *  so a cancellation counts on the original document date (S6). */
const stockLosses = (b: string, r: Range): Sql => sql`(
  SELECT m.date AS at, -m."costDiff" - CASE WHEN m.type = 'ADJUSTMENT' THEN m."valueChange" ELSE 0 END AS loss
  FROM "StockMovement" m WHERE m."businessId" = ${b}::uuid AND ${within('m.date', r)})`;

type Num = Prisma.Decimal | null;

// ── Profit and loss (PNL-01…12) ────────────────────────────────
export interface ProfitLoss {
  sales: number; returns: number; netSales: number; cogs: number; stockLoss: number; grossProfit: number;
  known: { net: number; profit: number }; // only the lines with a known cost, before stock loss
  expenses: { name: string; amount: number }[]; expenseTotal: number; roundOff: number; netProfit: number;
  missing: Missing;
  gst: number; // GST on sales less returns: collected for the government, never part of the profit
}
export interface Missing { sales: number; value: number; returns: number; returnValue: number }

export async function profitAndLoss(db: Db, b: string, r: Range): Promise<ProfitLoss> {
  const [lines, loss, round, expenses] = await Promise.all([
    db.$queryRaw<(Record<'sales' | 'returns' | 'cogs' | 'known' | 'value' | 'back' | 'gst', Num> & { n: bigint; m: bigint })[]>`
      SELECT SUM(taxable) FILTER (WHERE sold) AS sales, -SUM(taxable) FILTER (WHERE NOT sold) AS returns, SUM(cost) AS cogs, SUM(taxable) FILTER (WHERE NOT missing) AS known, SUM(cgst + sgst + igst) AS gst,
        COUNT(*) FILTER (WHERE missing AND sold) AS n, SUM(taxable) FILTER (WHERE missing AND sold) AS value,
        COUNT(*) FILTER (WHERE missing AND NOT sold) AS m, -SUM(taxable) FILTER (WHERE missing AND NOT sold) AS back FROM ${saleLines(b, r)} l`,
    db.$queryRaw<{ loss: Num }[]>`SELECT SUM(loss) AS loss FROM ${stockLosses(b, r)} m`,
    db.$queryRaw<{ round: Num }[]>`SELECT SUM(round) AS round FROM (SELECT round FROM ${saleDocs(b, r)} s UNION ALL SELECT -round FROM ${purchaseDocs(b, r)} p) x`,
    expensesByCategory(db, b, r),
  ]);
  const l = lines[0]!, sales = paiseOf(l.sales), returns = paiseOf(l.returns), netSales = sales - returns, cogs = paiseOf(l.cogs);
  const stockLoss = paiseOf(loss[0]!.loss), roundOff = paiseOf(round[0]!.round), expenseTotal = expenses.reduce((a, e) => a + e.amount, 0);
  const grossProfit = netSales - cogs - stockLoss, known = paiseOf(l.known);
  return {
    sales, returns, netSales, cogs, stockLoss, grossProfit, known: { net: known, profit: known - cogs }, expenses, expenseTotal, roundOff, netProfit: grossProfit - expenseTotal + roundOff,
    missing: { sales: Number(l.n), value: paiseOf(l.value), returns: Number(l.m), returnValue: paiseOf(l.back) },
    gst: paiseOf(l.gst),
  };
}
async function expensesByCategory(db: Db, b: string, r: Range) {
  const rows = await db.$queryRaw<{ name: string; amount: Num }[]>`SELECT c.name, SUM(e.amount) AS amount FROM "Expense" e JOIN "ExpenseCategory" c ON c.id = e."categoryId"
    WHERE e."businessId" = ${b}::uuid AND e.status = 'FINAL' AND ${within('e.date', r)} GROUP BY c.id ORDER BY c.name`;
  return rows.map((x) => ({ name: x.name, amount: paiseOf(x.amount) }));
}

/** The same figures read from the ledger accounts: must always equal profitAndLoss. */
export async function ledgerProfit(db: Db, b: string, r: Range) {
  const rows = await db.$queryRaw<{ code: string; net: Num }[]>`SELECT a.code, SUM(e.credit - e.debit) AS net FROM "LedgerEntry" e JOIN "Journal" j ON j.id = e."journalId" JOIN "Account" a ON a.id = e."accountId"
    WHERE j."businessId" = ${b}::uuid AND ${within('j.date', r)} AND a.type IN ('INCOME', 'EXPENSE') GROUP BY a.code`;
  const net = (code: string) => paiseOf(rows.find((x) => x.code === code)?.net), none = (n: number) => 0 - n;
  return {
    netSales: net('SALES') + net('SALES_RETURN'), cogs: none(net('COGS')), stockLoss: none(net('STOCK_ADJ')), expenseTotal: none(net('EXPENSES')),
    roundOff: net('ROUND_OFF'), netProfit: rows.reduce((a, x) => a + paiseOf(x.net), 0),
  };
}
export type LedgerProfit = Awaited<ReturnType<typeof ledgerProfit>>;
export const agrees = (p: ProfitLoss, l: LedgerProfit) => (Object.keys(l) as (keyof LedgerProfit)[]).every((k) => p[k] === l[k]);

/** Counted stock can also bring a gain, which is added, not taken off. */
export const stockLossLabel = (loss: number) => (loss < 0 ? 'Add: stock gain and cost differences' : 'Less: stock loss and cost differences');

/** Sales with no cost are in the period, so its profit is not final. */
export const incomplete = (p: Pick<ProfitLoss, 'missing'>) => p.missing.sales > 0 || p.missing.returns > 0;
/** M9b. */
export function missingWarnings(m: Missing): string[] {
  const s = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'} worth`, has = (n: number) => (n === 1 ? 'has' : 'have');
  return [
    ...(m.sales ? [`Profit is incomplete: ${s(m.sales, 'sale')} ${rupees(m.value)} ${has(m.sales)} no cost. Real profit is probably lower than shown.`] : []),
    ...(m.returns ? [`Profit is incomplete: ${s(m.returns, 'return')} ${rupees(m.returnValue)} ${has(m.returns)} no cost, because the sale had none.`] : []),
  ];
}

/** Bill totals with GST, less returns. `userId`: only what this person recorded. */
export async function salesTotal(db: Db, b: string, r: Range, userId?: string) {
  const [x] = await db.$queryRaw<{ bills: bigint; returns: bigint; sold: Num; back: Num }[]>`SELECT COUNT(*) FILTER (WHERE type = 'Bill') AS bills, COUNT(*) FILTER (WHERE type = 'Return') AS returns,
    SUM(total) FILTER (WHERE type = 'Bill') AS sold, SUM(total) FILTER (WHERE type = 'Return') AS back FROM ${saleDocs(b, r, userId)} s`;
  const sold = paiseOf(x!.sold), back = paiseOf(x!.back);
  return { bills: Number(x!.bills), returns: Number(x!.returns), sold, back, total: sold + back };
}
export async function purchasesTotal(db: Db, b: string, r: Range) {
  const [x] = await db.$queryRaw<{ total: Num }[]>`SELECT SUM(total) AS total FROM ${purchaseDocs(b, r)} p`;
  return paiseOf(x!.total);
}

/** Sales with GST, sales without GST and gross profit per India-time day or month; empty days and months are included as zero. */
export async function salesByPeriod(db: Db, b: string, r: Range, by: 'day' | 'month') {
  const size = by === 'day' ? 10 : 7, key = (column: string) => sql`left(to_char(${raw(column)} + interval '330 minutes', 'YYYY-MM-DD'), ${size}::int)`;
  const [docs, lines, losses] = await Promise.all([
    db.$queryRaw<{ k: string; v: Num }[]>`SELECT k, SUM(total) AS v FROM (SELECT ${key('d.date')} AS k, total FROM ${saleDocs(b, r)} d) x GROUP BY k`,
    db.$queryRaw<{ k: string; v: Num; cost: Num; missing: boolean }[]>`SELECT k, SUM(taxable) AS v, SUM(cost) AS cost, bool_or(missing) AS missing FROM (SELECT ${key('l.at')} AS k, taxable, cost, missing FROM ${saleLines(b, r)} l) x GROUP BY k`,
    db.$queryRaw<{ k: string; v: Num }[]>`SELECT k, SUM(loss) AS v FROM (SELECT ${key('m.at')} AS k, loss FROM ${stockLosses(b, r)} m) x GROUP BY k`,
  ]);
  const keys: string[] = [];
  for (let d = by === 'day' ? r.from : monthStart(r.from); d <= r.to; d = addDays(by === 'day' ? d : monthEnd(d), 1)) keys.push(d.slice(0, size));
  return keys.map((k) => {
    const l = lines.find((x) => x.k === k), net = paiseOf(l?.v), cost = paiseOf(l?.cost), loss = paiseOf(losses.find((x) => x.k === k)?.v);
    return { key: k, total: paiseOf(docs.find((x) => x.k === k)?.v), net, cost, loss, profit: net - cost - loss, missing: l?.missing ?? false };
  });
}

// ── Best sellers (S1–S10) ──────────────────────────────────────
export interface SoldProduct { id: string; name: string; unit: string; qty: number; net: number; cost: number; profit: number; missing: boolean }
export type Ranked = SoldProduct & { rank: number };

/** Highest first, equal values share a rank (1, 2, 2, 4), then A–Z (S8). */
function rankBy(rows: SoldProduct[], value: (p: SoldProduct) => number): Ranked[] {
  const sorted = [...rows].sort((a, b) => value(b) - value(a) || a.name.localeCompare(b.name));
  let rank = 1;
  return sorted.map((p, i) => { if (i && value(p) !== value(sorted[i - 1]!)) rank = i + 1; return { ...p, rank }; });
}
/** Every product sold or returned in the period, less returns. */
async function soldProducts(db: Db, b: string, r: Range): Promise<SoldProduct[]> {
  const rows = await db.$queryRaw<{ id: string; name: string; unit: string; qty: Num; net: Num; cost: Num; missing: boolean }[]>`
    SELECT p.id, p.name, l.unit, SUM(l.qty) AS qty, SUM(l.taxable) AS net, SUM(l.cost) AS cost, bool_or(l.missing) AS missing
    FROM ${saleLines(b, r)} l JOIN "Product" p ON p.id = l."productId" GROUP BY p.id, p.name, l.unit ORDER BY p.name, p.id`;
  return rows.map((x) => { const net = paiseOf(x.net), cost = paiseOf(x.cost); return { id: x.id, name: x.name, unit: x.unit, qty: milliOf(x.qty), net, cost, profit: net - cost, missing: x.missing }; });
}
/** The products that sold most by value, for the charts. */
export async function topProducts(db: Db, b: string, r: Range, take: number) {
  const top = rankBy((await soldProducts(db, b, r)).filter((p) => p.net > 0), (p) => p.net).slice(0, take);
  const images = new Map((await db.product.findMany({ where: { businessId: b, id: { in: top.map((p) => p.id) } }, select: { id: true, ...WITH_IMAGE } })).map((p) => [p.id, imageVersion(p)]));
  return top.map((p) => ({ id: p.id, name: p.name, unit: p.unit, qty: p.qty, net: p.net, image: images.get(p.id) ?? null }));
}
export async function bestSellers(db: Db, b: string, month: string) {
  const all = await soldProducts(db, b, { from: monthStart(month), to: monthEnd(month) });
  const ranked = all.filter((p) => p.net > 0); // S9
  const units = [...new Set(ranked.map((p) => p.unit))].sort();
  return {
    all, byValue: rankBy(ranked, (p) => p.net),
    byQty: units.map((unit) => ({ unit, rows: rankBy(ranked.filter((p) => p.unit === unit), (p) => p.qty) })), // S4
    byProfit: rankBy(ranked.filter((p) => !p.missing), (p) => p.profit), costMissing: all.filter((p) => p.missing), // S4a
  };
}

// ── Report tables ──────────────────────────────────────────────
type Kind = 'text' | 'date' | 'money' | 'cost' | 'qty' | 'int' | 'rate' | 'margin';
export type Cell = string | number | Date | null;
/** cost: only for people with cost.view. wide: hidden on phones. */
export interface Column { key: string; label: string; kind: Kind; sum?: boolean; cost?: boolean; wide?: boolean }
export interface Row { cells: Record<string, Cell>; strong?: boolean; href?: string }
export interface ReportTable { title?: string; cols: Column[]; rows: Row[]; foot: Row[]; count: number }
/** missingCost: the profit in it is not final; the screen links to the products without a cost. */
export interface Report { tables: ReportTable[]; warnings: string[]; notes: string[]; missingCost?: boolean; profit?: ProfitLoss }

const text = (key: string, label: string, o: Partial<Column> = {}): Column => ({ key, label, kind: 'text', ...o });
const money = (key: string, label: string, o: Partial<Column> = {}): Column => ({ key, label, kind: 'money', sum: true, ...o });
const int = (key: string, label: string, o: Partial<Column> = {}): Column => ({ key, label, kind: 'int', sum: true, ...o });
const qtyCol: Column = { key: 'qty', label: 'Quantity', kind: 'qty' };
const day: Column = { key: 'date', label: 'Date', kind: 'date' };
const profitCols = [money('cost', 'Cost', { cost: true, wide: true }), money('profit', 'Gross profit', { cost: true }), { key: 'margin', label: 'Margin', kind: 'margin', cost: true } as Column];
const lineCols = [text('label', ''), money('amount', 'Amount')];
const line = (label: string, amount: Cell, strong = false): Row => ({ cells: { label, amount }, strong });
const only = (tables: ReportTable[], notes: string[] = [], warnings: string[] = []): Report => ({ tables, notes, warnings });
const fixedTable = (title: string | undefined, cols: Column[], rows: Row[], foot: Row[] = []): ReportTable => ({ title, cols, rows, foot, count: rows.length });

const READ: Record<Exclude<Kind, 'margin'>, (v: never) => Cell> = {
  text: (v: string | null) => v ?? '', date: (v: Date) => v, money: paiseOf, cost: cost4Of, qty: milliOf, rate: (v: Prisma.Decimal) => percent(paiseOf(v)), int: (v: bigint | null) => Number(v ?? 0),
};
function read(cols: Column[], x: Record<string, unknown>, label?: string): Row {
  const cells: Record<string, Cell> = {};
  for (const c of cols) if (c.kind !== 'margin') cells[c.key] = label !== undefined && !c.sum ? null : READ[c.kind](x[c.key] as never);
  if (label !== undefined) cells[cols[0]!.key] = label;
  if (cols.some((c) => c.kind === 'margin')) cells.margin = marginPercent(cells.profit as number, cells.net as number);
  // M9a: a missing cost is never shown as ₹0, nor the rest as a real profit
  if (x.missing === true) for (const c of cols) if (c.cost) cells[c.key] = c.key === 'profit' || c.kind === 'cost' ? 'Cost missing' : '—';
  return { cells, strong: label !== undefined };
}

export const PAGE_SIZE = 50;
/** A list from the database: one page (or everything when page is null), with totals over the whole list. `order` holds only constants. */
async function list(db: Db, t: { title?: string; from: Sql; cols: Column[]; order: string; page: number | null; href?: string; total?: string }): Promise<ReportTable> {
  const sums = t.cols.filter((c) => c.sum);
  const [rows, [all]] = await Promise.all([
    db.$queryRaw<Record<string, unknown>[]>`SELECT * FROM ${t.from} q ORDER BY ${raw(t.order)} ${t.page === null ? Prisma.empty : sql`LIMIT ${PAGE_SIZE} OFFSET ${(t.page - 1) * PAGE_SIZE}`}`,
    db.$queryRaw<Record<string, unknown>[]>`SELECT ${raw(['COUNT(*) AS "_n"', ...sums.map((c) => `SUM(q."${c.key}")${c.kind === 'int' ? '::bigint' : ''} AS "${c.key}"`)].join(', '))} FROM ${t.from} q`,
  ]);
  const count = Number(all!._n);
  return { title: t.title, cols: t.cols, count, rows: rows.map((x) => ({ ...read(t.cols, x), href: t.href && x.id ? `${t.href}/${x.id as string}` : undefined })), foot: count && sums.length ? [read(t.cols, all!, t.total ?? 'Total')] : [] };
}

// ── Definitions ────────────────────────────────────────────────
interface Ask { db: Db; b: string; user: Actor; range: Range; by: string; page: number | null }
interface Definition { title: string; group: string; what: string; action: Action; period: 'range' | 'month' | 'year' | 'now'; preset?: Exclude<Preset, 'custom'>; cost?: true; choices?: Record<string, string>; run: (a: Ask) => Promise<Report> }

const docCols = [day, text('number', 'Number'), text('type', 'Type', { wide: true })];
const amountCols = [money('taxable', 'Without GST', { wide: true }), money('gst', 'GST', { wide: true }), money('round', 'Round off', { wide: true }), money('total', 'Total')];
const taxCols = [money('taxable', 'Without GST'), money('cgst', 'CGST'), money('sgst', 'SGST'), money('igst', 'IGST')];
const saleBills = async (a: Ask, userId?: string) => only([await list(a.db, { from: saleDocs(a.b, a.range, userId), page: a.page, order: 'date DESC, number DESC', href: '/invoices', cols: [...docCols, text('party', 'Customer'), ...amountCols, money('due', 'Still due')] })], ['Returns count on the day of the return. Cancelled bills are left out. “Still due” is what is unpaid now.']);
const MODES = sql`(VALUES ('CASH', 'Cash', 1), ('UPI', 'UPI', 2), ('CARD', 'Card', 3), ('BANK', 'Bank', 4), ('LATER', 'Pay later (credit)', 5)) AS m(code, name, n)`;
const productSales = (a: Ask) => sql`(SELECT p.id, p.name, l.unit, SUM(l.qty) AS qty, SUM(l.taxable) AS net, SUM(l.cgst + l.sgst + l.igst) AS gst, SUM(l.total) AS total, SUM(l.cost) AS cost, SUM(l.taxable - l.cost) AS profit, bool_or(l.missing) AS missing
  FROM ${saleLines(a.b, a.range)} l JOIN "Product" p ON p.id = l."productId" GROUP BY p.id, p.name, l.unit)`;
/** What sold most by size or by colour, as the products are marked today (D-054). */
async function salesBy(a: Ask, what: 'size' | 'colour') {
  const none = what === 'size' ? 'No size' : 'No colour';
  return only([await list(a.db, { page: a.page, order: 'none, qty DESC, name, unit', cols: [text('name', what === 'size' ? 'Size' : 'Colour'), qtyCol, text('unit', 'Unit'), money('net', 'Without GST'), money('total', 'With GST', { wide: true })],
    from: sql`(SELECT COALESCE(p.${raw(what)}, ${none}) AS name, p.${raw(what)} IS NULL AS none, l.unit, SUM(l.qty) AS qty, SUM(l.taxable) AS net, SUM(l.total) AS total FROM ${saleLines(a.b, a.range)} l JOIN "Product" p ON p.id = l."productId" GROUP BY p.${raw(what)}, l.unit)` })], ['Less returns. Before the bill’s round-off.']);
}
/** M10: the list's total, then stock loss, so it ends on the same gross profit as Profit and loss. */
async function profitList(a: Ask, t: Omit<Parameters<typeof list>[1], 'page' | 'total'>, notes: string[]) {
  const [table, p] = await Promise.all([list(a.db, { ...t, page: a.page, total: 'Gross profit on sales' }), profitAndLoss(a.db, a.b, a.range)]);
  const row = (label: string, profit: number, margin: Cell): Row => ({ strong: true, cells: { ...Object.fromEntries(t.cols.map((c) => [c.key, null])), [t.cols[0]!.key]: label, profit, margin } });
  if (table.count && incomplete(p)) table.foot = splitProfit(p).map((x) => ({ strong: true, cells: { ...row(x.label, 0, null).cells, ...x.cells } }));
  table.foot.push(row(stockLossLabel(p.stockLoss), 0 - p.stockLoss, null), row(`Gross profit${incomplete(p) ? ', incomplete' : ''}, as in Profit and loss`, p.grossProfit, incomplete(p) ? '—' : marginPercent(p.grossProfit, p.netSales)));
  return { ...only([table], notes, missingWarnings(p.missing)), missingCost: incomplete(p) };
}
/** Total lines when some sales have no cost: what is known, apart from what is not. */
const splitProfit = (p: ProfitLoss): { label: string; cells: Record<string, Cell> }[] => [
  { label: 'Sales with a known cost', cells: { net: p.known.net, cost: p.cogs, profit: p.known.profit, margin: marginPercent(p.known.profit, p.known.net) } },
  { label: 'Sales with no cost', cells: { net: p.netSales - p.known.net, cost: '—', profit: 'Cost missing', margin: '—' } },
];

const define = <K extends string>(d: Record<K, Definition>) => d;
export const REPORTS = define({
  'day-summary': { title: 'Day summary', group: 'Every day', what: 'Sales, returns, money in and out, and cash in hand', action: 'report.all', period: 'range', preset: 'today', run: daySummary },
  'my-sales': { title: 'My sales', group: 'Every day', what: 'The bills and returns you made', action: 'report.ownSales', period: 'range', preset: 'today', run: (a) => saleBills(a, a.user.id) },
  sales: { title: 'Sales, bill by bill', group: 'Sales', what: 'Every bill and return with GST and what is still due', action: 'report.all', period: 'range', run: (a) => saleBills(a) },
  'sales-products': { title: 'Sales by product', group: 'Sales', what: 'Quantity and value sold of each product, less returns', action: 'report.all', period: 'range',
    run: async (a) => only([await list(a.db, { from: productSales(a), page: a.page, order: 'net DESC, name, id', cols: [text('name', 'Product'), qtyCol, text('unit', 'Unit'), money('net', 'Without GST'), money('gst', 'GST', { wide: true }), money('total', 'With GST', { wide: true })] })], ['Before the bill’s round-off.']) },
  'sales-sizes': { title: 'Sales by size', group: 'Sales', what: 'Which sizes sell most', action: 'report.all', period: 'range', run: (a) => salesBy(a, 'size') },
  'sales-colours': { title: 'Sales by colour', group: 'Sales', what: 'Which colours sell most', action: 'report.all', period: 'range', run: (a) => salesBy(a, 'colour') },
  'sales-modes': { title: 'Sales by payment mode', group: 'Sales', what: 'How customers paid: cash, UPI, card, bank or later', action: 'report.all', period: 'range', run: salesByMode },
  'sales-staff': { title: 'Sales by staff', group: 'Sales', what: 'Bills and returns recorded by each person', action: 'report.all', period: 'range',
    run: async (a) => only([await list(a.db, { page: a.page, order: 'net DESC, name', cols: [text('name', 'Name'), int('bills', 'Bills'), money('sales', 'Sales'), money('returns', 'Returns'), money('net', 'Sales less returns')],
      from: sql`(SELECT u.id, u.name, COUNT(*) FILTER (WHERE d.type = 'Bill') AS bills, COALESCE(SUM(d.total) FILTER (WHERE d.type = 'Bill'), 0) AS sales, COALESCE(-SUM(d.total) FILTER (WHERE d.type = 'Return'), 0) AS returns, SUM(d.total) AS net FROM ${saleDocs(a.b, a.range)} d JOIN "User" u ON u.id = d."userId" GROUP BY u.id)` })], ['With GST. A return counts for the person who recorded it.']) },
  'best-sellers': { title: 'Best sellers', group: 'Sales', what: 'Top products of a month by value, quantity or profit', action: 'report.all', cost: true, period: 'month', choices: { value: 'By sales value', quantity: 'By quantity', profit: 'By gross profit' }, run: bestSellersReport },
  'sales-trend': { title: 'Monthly sales', group: 'Sales', what: 'Sales and gross profit of the last 12 months', action: 'report.all', cost: true, period: 'year', run: monthlyTrend },
  'profit-loss': { title: 'Profit and loss', group: 'Profit', what: 'Sales, cost, expenses and what is left', action: 'report.all', cost: true, period: 'range', run: profitLossReport },
  'profit-products': { title: 'Gross profit by product', group: 'Profit', what: 'What each product earned, with margin', action: 'report.all', cost: true, period: 'range',
    run: (a) => profitList(a, { from: productSales(a), order: 'profit DESC, name, id', cols: [text('name', 'Product'), { ...qtyCol, wide: true }, text('unit', 'Unit', { wide: true }), money('net', 'Sales without GST'), ...profitCols] }, ['Cost is the average cost on the day of each sale. Margin is gross profit ÷ sales without GST.']) },
  'profit-bills': { title: 'Gross profit by bill', group: 'Profit', what: 'What each bill earned, with margin', action: 'report.all', cost: true, period: 'range',
    run: (a) => profitList(a, { order: 'date DESC, number DESC', href: '/invoices', cols: [day, text('number', 'Bill'), text('party', 'Customer', { wide: true }), money('net', 'Sales without GST'), ...profitCols],
      from: sql`(SELECT i.id, i.date, i.number, COALESCE(NULLIF(i."customerName", ''), c.name, 'Walk-in') AS party, SUM(l.taxable) AS net, SUM(l.cost) AS cost, SUM(l.taxable - l.cost) AS profit, bool_or(l.missing) AS missing
        FROM ${saleLines(a.b, a.range)} l JOIN "Invoice" i ON i.id = l."invoiceId" LEFT JOIN "Party" c ON c.id = i."partyId" GROUP BY i.id, c.name)` }, ['A return counts on the day of the return, so an older bill can appear here with a minus.']) },
  purchases: { title: 'Purchases, bill by bill', group: 'Purchases and expenses', what: 'Every purchase and return to suppliers', action: 'report.all', period: 'range',
    run: async (a) => only([await list(a.db, { page: a.page, order: 'date DESC, number DESC', href: '/purchases', cols: [...docCols, text('billNo', 'Supplier’s bill', { wide: true }), text('party', 'Supplier'), ...amountCols, money('due', 'Still to pay')],
      from: sql`(SELECT d.*, s.name AS party FROM ${purchaseDocs(a.b, a.range)} d JOIN "Party" s ON s.id = d."supplierId")` })], ['Cancelled purchases are left out.']) },
  'purchases-suppliers': { title: 'Purchases by supplier', group: 'Purchases and expenses', what: 'What you bought from each supplier', action: 'report.all', period: 'range',
    run: async (a) => only([await list(a.db, { page: a.page, order: 'total DESC, name', cols: [text('name', 'Supplier'), int('bills', 'Bills'), ...amountCols],
      from: sql`(SELECT s.id, s.name, COUNT(*) FILTER (WHERE d.type = 'Purchase') AS bills, SUM(d.taxable) AS taxable, SUM(d.gst) AS gst, SUM(d.round) AS round, SUM(d.total) AS total FROM ${purchaseDocs(a.b, a.range)} d JOIN "Party" s ON s.id = d."supplierId" GROUP BY s.id)` })], ['Purchases less returns to the supplier.']) },
  expenses: { title: 'Expenses by category', group: 'Purchases and expenses', what: 'Rent, salary, electricity and other costs', action: 'report.all', period: 'range',
    run: async (a) => only([await list(a.db, { page: a.page, order: 'amount DESC, name', cols: [text('name', 'Category'), int('n', 'Entries'), money('amount', 'Expense'), money('gst', 'GST to claim', { wide: true }), money('total', 'Paid')],
      from: sql`(SELECT c.id, c.name, COUNT(*) AS n, SUM(e.amount) AS amount, SUM(e."gstAmount") AS gst, SUM(e.amount + e."gstAmount") AS total FROM "Expense" e JOIN "ExpenseCategory" c ON c.id = e."categoryId" WHERE e."businessId" = ${a.b}::uuid AND e.status = 'FINAL' AND ${within('e.date', a.range)} GROUP BY c.id)` })]) },
  stock: { title: 'Stock in hand', group: 'Stock', what: 'Quantity, average cost and value of every product now', action: 'report.all', period: 'now', run: (a) => stockReport(a, sql`(p.active OR p."stockQty" <> 0)`) },
  'stock-low': { title: 'Low stock', group: 'Stock', what: 'Products at or below their alert level', action: 'report.all', period: 'now', run: (a) => stockReport(a, LOW) },
  'stock-movements': { title: 'Stock in and out', group: 'Stock', what: 'Every sale, purchase, return and correction', action: 'report.all', period: 'range',
    run: async (a) => only([await list(a.db, { page: a.page, order: 'date DESC, "createdAt" DESC, id', cols: [day, text('name', 'Product'), text('type', 'What happened'), { ...qtyCol, label: 'In / out' }, { key: 'after', label: 'Left', kind: 'qty' }, text('unit', 'Unit', { wide: true }), { key: 'unitCost', label: 'Unit cost', kind: 'cost', cost: true, wide: true }, money('value', 'Value', { cost: true, wide: true })],
      from: sql`(SELECT m.date, m."createdAt", p.name, p.unit, m."qtyChange" AS qty, m."qtyAfter" AS after, m."unitCost", m."valueChange" AS value, m."unitCost" = 0 AND m.type::text NOT LIKE 'PURCHASE%' AS missing,
        CASE WHEN starts_with(m."sourceKey", ${VALUED}) THEN 'Cost added to stock' ELSE CASE m.type WHEN 'OPENING' THEN 'Opening stock' WHEN 'SALE' THEN 'Sale' WHEN 'SALE_RETURN' THEN 'Sales return' WHEN 'SALE_CANCEL' THEN 'Bill cancelled' WHEN 'PURCHASE' THEN 'Purchase'
          WHEN 'PURCHASE_RETURN' THEN 'Purchase return' WHEN 'PURCHASE_CANCEL' THEN 'Purchase cancelled' ELSE 'Correction' END END AS type, m."sourceKey" AS id
        FROM "StockMovement" m JOIN "Product" p ON p.id = m."productId" WHERE m."businessId" = ${a.b}::uuid AND ${within('m.date', a.range)})` })]) },
  outstanding: { title: 'Money to collect and pay', group: 'Money', what: 'Which customers owe you, and what you owe suppliers', action: 'report.all', period: 'now', run: outstandingReport },
  gst: { title: 'GST summary', group: 'GST', what: 'Sales and purchases by GST rate, and by HSN code', action: 'report.all', period: 'range', preset: 'last-month', run: gstSummary },
});
export type ReportId = keyof typeof REPORTS;
export const isReport = (id: string): id is ReportId => Object.hasOwn(REPORTS, id);
export const LOW = sql`(p.active AND p."lowStockLevel" > 0 AND p."stockQty" <= p."lowStockLevel")`;

const mayOpen = (user: Actor, d: Definition) => can(user, d.action) && (!d.cost || can(user, 'cost.view'));
export const reportsFor = (user: Actor) => (Object.entries(REPORTS) as [ReportId, Definition][]).filter(([, d]) => mayOpen(user, d)).map(([id, d]) => ({ id, title: d.title, group: d.group, what: d.what }));

/** What the address asks for: the period, the ranking and the page. */
export function readAsk(id: ReportId, p: Params, today = ymd()) {
  const d: Definition = REPORTS[id], m = `${one(p.month)}-01`, month = isYmd(m) ? m : monthStart(today);
  const range: Range & { preset?: Preset } = d.period === 'month' ? { from: month, to: monthEnd(month) }
    : d.period === 'year' ? { from: monthStart(addDays(monthStart(today), -334)), to: today } : d.period === 'now' ? { from: today, to: today } : readRange(p, d.preset ?? 'month', today);
  const by = one(p.by), choices = Object.keys(d.choices ?? {}), page = Number(one(p.page));
  return { range, by: choices.includes(by) ? by : choices[0] ?? '', page: Number.isInteger(page) && page > 0 && page < 1_000_000 ? page : 1 };
}

/** The only way to get a report: permission first, then cost and profit left out for anyone without cost.view (T27, T28). */
export async function runReport(db: Db, user: Actor, id: ReportId, ask: { range: Range; by?: string; page?: number | null }): Promise<Report> {
  const d: Definition = REPORTS[id];
  if (!mayOpen(user, d)) throw new AppError('NOT_ALLOWED', 'You do not have permission to see this report.');
  const report = await d.run({ db, b: user.businessId, user, range: ask.range, by: ask.by ?? Object.keys(d.choices ?? {})[0] ?? '', page: ask.page ?? null });
  if (can(user, 'cost.view')) return report;
  for (const t of report.tables) {
    for (const c of t.cols) if (c.cost) for (const r of [...t.rows, ...t.foot]) delete r.cells[c.key];
    t.cols = t.cols.filter((c) => !c.cost);
  }
  return report;
}

/** The sizes or colours with most pieces sold, for the charts. Products without one are left out. */
async function bestOf(db: Db, b: string, r: Range, what: 'size' | 'colour') {
  const rows = await db.$queryRaw<{ name: string; qty: Num; net: Num }[]>`SELECT p.${raw(what)} AS name, SUM(l.qty) AS qty, SUM(l.taxable) AS net FROM ${saleLines(b, r)} l JOIN "Product" p ON p.id = l."productId" WHERE p.${raw(what)} IS NOT NULL GROUP BY 1 HAVING SUM(l.qty) > 0 ORDER BY 2 DESC, 3 DESC, 1 LIMIT 8`;
  return rows.map((x) => ({ name: x.name, qty: milliOf(x.qty), net: paiseOf(x.net) }));
}
/** The graphs on the reports page: sales over time, where the money went, best sellers and how customers paid. */
export async function reportCharts(db: Db, user: Actor, r: Range) {
  if (!can(user, 'report.all') || !can(user, 'cost.view')) throw new AppError('NOT_ALLOWED', 'You do not have permission to see this report.');
  const b = user.businessId, by = addDays(r.from, 62) > r.to ? 'day' as const : 'month' as const;
  const [sizes, colours, profit, series, top, modes] = await Promise.all([bestOf(db, b, r, 'size'), bestOf(db, b, r, 'colour'), profitAndLoss(db, b, r), salesByPeriod(db, b, r, by), topProducts(db, b, r, 6), runReport(db, user, 'sales-modes', { range: r })]);
  return { sizes, colours, profit, by, series, top, modes: modes.tables[0]!.rows.map((x) => ({ name: x.cells.name as string, value: x.cells.net as number })).filter((x) => x.value) };
}

// ── Reports with more than one list ────────────────────────────
async function salesByMode(a: Ask): Promise<Report> {
  const paid = sql`SELECT COALESCE(SUM(y.amount), 0) FROM "Payment" y WHERE y.status = 'FINAL'`;
  return only([await list(a.db, { page: a.page, order: 'n', cols: [text('name', 'Paid by'), int('bills', 'Bills', { sum: false }), money('sales', 'Sales'), money('returns', 'Given back on returns'), money('net', 'Sales less returns')], from: sql`(
    SELECT m.name, m.n, COUNT(DISTINCT x.bill) AS bills, COALESCE(SUM(x.sold), 0) AS sales, COALESCE(SUM(x.back), 0) AS returns, COALESCE(SUM(x.sold - x.back), 0) AS net FROM ${MODES} LEFT JOIN (
      SELECT y.mode::text AS code, i.id AS bill, y.amount AS sold, 0 AS back FROM "Payment" y JOIN "Invoice" i ON i.id = y."invoiceId" WHERE i."businessId" = ${a.b}::uuid AND i.status = 'FINAL' AND y.status = 'FINAL' AND y.direction = 'IN' AND ${within('i.date', a.range)}
      UNION ALL SELECT 'LATER', q.id, q.later, 0 FROM (SELECT i.id, i."grandTotal" - (${paid} AND y."invoiceId" = i.id AND y.direction = 'IN') AS later FROM "Invoice" i WHERE i."businessId" = ${a.b}::uuid AND i.status = 'FINAL' AND ${within('i.date', a.range)}) q WHERE q.later <> 0
      UNION ALL SELECT y.mode::text, NULL, 0, y.amount FROM "Payment" y JOIN "SalesReturn" s ON s.id = y."salesReturnId" WHERE s."businessId" = ${a.b}::uuid AND y.status = 'FINAL' AND y.direction = 'OUT' AND ${within('s.date', a.range)}
      UNION ALL SELECT 'LATER', NULL, 0, s.total - (${paid} AND y."salesReturnId" = s.id AND y.direction = 'OUT') FROM "SalesReturn" s WHERE s."businessId" = ${a.b}::uuid AND ${within('s.date', a.range)}
    ) x ON x.code = m.code GROUP BY m.name, m.n)` })], ['How bills were paid at the counter, with GST. “Pay later” is what was left on credit that day, also when it was paid afterwards.', 'A bill paid in two ways is counted once in each.']);
}

async function daySummary(a: Ask): Promise<Report> {
  const { db, b, range } = a, d = dayRange(range.from, range.to);
  const [s, modes, [cash]] = await Promise.all([
    salesTotal(db, b, range),
    list(db, { title: 'Money in and out', page: null, order: 'n', total: 'Total', cols: [text('name', 'Mode'), money('in', 'Money in'), money('out', 'Money out'), money('expenses', 'Expenses'), money('net', 'Difference')], from: sql`(
      SELECT m.name, m.n, COALESCE(SUM(x.i), 0) AS "in", COALESCE(SUM(x.o), 0) AS "out", COALESCE(SUM(x.e), 0) AS expenses, COALESCE(SUM(x.i - x.o - x.e), 0) AS net FROM ${MODES} LEFT JOIN (
        SELECT mode::text AS code, CASE WHEN direction = 'IN' THEN amount ELSE 0 END AS i, CASE WHEN direction = 'OUT' THEN amount ELSE 0 END AS o, 0 AS e FROM "Payment" WHERE "businessId" = ${b}::uuid AND status = 'FINAL' AND ${within('date', range)}
        UNION ALL SELECT mode::text, 0, 0, amount + "gstAmount" FROM "Expense" WHERE "businessId" = ${b}::uuid AND status = 'FINAL' AND ${within('date', range)}
      ) x ON x.code = m.code WHERE m.code <> 'LATER' GROUP BY m.name, m.n)` }),
    db.$queryRaw<{ opening: Num; closing: Num }[]>`SELECT SUM(e.debit - e.credit) FILTER (WHERE j.date < ${at(d.gte)}) AS opening, SUM(e.debit - e.credit) AS closing FROM "LedgerEntry" e JOIN "Journal" j ON j.id = e."journalId" JOIN "Account" c ON c.id = e."accountId"
      WHERE j."businessId" = ${b}::uuid AND c.code = 'CASH' AND j.date < ${at(d.lt)}`,
  ]);
  const inCash = modes.rows[0]!.cells, opening = paiseOf(cash!.opening), closing = paiseOf(cash!.closing), inn = inCash.in as number, out = inCash.out as number, spent = inCash.expenses as number;
  const other = closing - opening - inn + out + spent; // e.g. the opening cash balance typed in Settings
  return only([
    fixedTable('Sales, with GST', lineCols, [line(`Sales (${s.bills} bill${s.bills === 1 ? '' : 's'})`, s.sold), line(`Returns (${s.returns})`, s.back), line('Sales less returns', s.total, true)]),
    modes,
    fixedTable('Cash in hand', lineCols, [line('Cash at the start', opening), line('Cash received', inn), line('Cash paid out', 0 - out), line('Expenses paid in cash', 0 - spent), ...(other ? [line('Opening balances and other changes', other)] : []), line('Cash at the end', closing, true)]),
  ], ['Money in includes customers paying older bills. Money out includes refunds and payments to suppliers.']);
}

async function bestSellersReport(a: Ask): Promise<Report> {
  const best = await bestSellers(a.db, a.b, a.range.from), p = await profitAndLoss(a.db, a.b, a.range);
  const cols: Column[] = [{ key: 'rank', label: 'Rank', kind: 'text' }, text('name', 'Product'), { ...qtyCol, label: 'Net quantity' }, text('unit', 'Unit', { wide: true }), money('net', 'Sales without GST'), ...profitCols];
  const row = (x: SoldProduct & { rank?: number }): Row => ({ cells: { rank: x.rank ? String(x.rank) : '—', name: x.name, qty: x.qty, unit: x.unit, net: x.net, cost: x.missing ? '—' : x.cost, profit: x.missing ? 'Cost missing' : x.profit, margin: x.missing ? '—' : marginPercent(x.profit, x.net) } });
  const top = (title: string, rows: Ranked[]) => fixedTable(title, cols, rows.slice(0, 10).map(row));
  const rank = new Map(best.byValue.map((x) => [x.id, x.rank])), sum = (f: (x: SoldProduct) => number) => best.all.reduce((n, x) => n + f(x), 0);
  const net = sum((x) => x.net), cost = sum((x) => x.cost), profit = net - cost;
  const tables = a.by === 'quantity' ? best.byQty.map((u) => top(`Top 10 by quantity: ${u.unit}`, u.rows))
    : a.by === 'profit' ? [top('Top 10 by gross profit', best.byProfit), ...(best.costMissing.length ? [fixedTable('Cost missing (not ranked)', cols, best.costMissing.map(row))] : [])]
    : [top('Top 10 by sales value', best.byValue)];
  const all = [...best.all].sort((x, y) => y.net - x.net || x.name.localeCompare(y.name));
  const shown = a.page === null ? all : all.slice((a.page - 1) * PAGE_SIZE, a.page * PAGE_SIZE);
  tables.push({ ...fixedTable('All products, ranked by sales value', cols, shown.map((x) => row({ ...x, rank: rank.get(x.id) })), !all.length ? [] : incomplete(p) ? splitProfit(p).map((x) => ({ strong: true, cells: { rank: null, name: x.label, qty: null, unit: null, ...x.cells } }))
    : [{ strong: true, cells: { rank: 'Total', name: null, qty: null, unit: null, net, cost, profit, margin: marginPercent(profit, net) } }]), count: all.length });
  return { ...only(tables, ['Sales less returns, without GST. A return counts in the month of the return. Products with no sales value left are not ranked.', 'Cancelling an old bill changes the month of that bill.'], missingWarnings(p.missing)), missingCost: incomplete(p) };
}

async function monthlyTrend(a: Ask): Promise<Report> {
  const rows = await salesByPeriod(a.db, a.b, a.range, 'month'), sum = (k: 'net' | 'cost' | 'loss' | 'profit') => rows.reduce((n, x) => n + x[k], 0), part = rows.some((x) => x.missing);
  const cols = [text('month', 'Month'), money('net', 'Sales without GST'), money('cost', 'Cost of goods sold', { cost: true, wide: true }), money('loss', 'Stock loss', { cost: true, wide: true }), ...profitCols.slice(1)];
  const table = fixedTable(undefined, cols, rows.map((x) => ({ cells: { month: `${fmtMonth(`${x.key}-01`)}${x.missing ? ' *' : ''}`, net: x.net, cost: x.missing && !x.cost ? '—' : x.cost, loss: x.loss, profit: x.profit, margin: x.missing ? '—' : marginPercent(x.profit, x.net) } })),
    [{ strong: true, cells: { month: `12 months${part ? ' *' : ''}`, net: sum('net'), cost: part && !sum('cost') ? '—' : sum('cost'), loss: sum('loss'), profit: sum('profit'), margin: part ? '—' : marginPercent(sum('profit'), sum('net')) } }]);
  return { ...only([table], ['Sales less returns. Gross profit is after stock loss, as in Profit and loss.'], part ? ['Profit is incomplete: months marked * include sales or returns with no cost, so their profit is not final.'] : []), missingCost: part };
}

async function profitLossReport(a: Ask): Promise<Report> {
  const [p, ledger] = await Promise.all([profitAndLoss(a.db, a.b, a.range), ledgerProfit(a.db, a.b, a.range)]), part = incomplete(p);
  const rows = [
    line('Sales without GST', p.sales), line('Less: returns', 0 - p.returns), line('Net sales', p.netSales, true),
    line('Less: cost of goods sold', part && !p.cogs ? 'Cost missing' : 0 - p.cogs),
    ...(part ? [line(`Profit on sales with a known cost (margin ${marginPercent(p.known.profit, p.known.net)})`, p.known.profit), line('Sales with no cost, profit not known', p.netSales - p.known.net)] : []),
    line(stockLossLabel(p.stockLoss), 0 - p.stockLoss),
    line(part ? 'Gross profit, incomplete' : `Gross profit (margin ${marginPercent(p.grossProfit, p.netSales)})`, p.grossProfit, true),
    ...p.expenses.map((e) => line(`Expense: ${e.name}`, 0 - e.amount)), line('Total expenses', 0 - p.expenseTotal, true), line('Round off', p.roundOff), line(part ? 'Net profit, incomplete' : 'Net profit', p.netProfit, true),
  ];
  return { ...only([fixedTable(undefined, lineCols, rows)], ['GST collected or paid is not counted as income or cost. Cost is the average cost on the day of each sale.'],
    [...missingWarnings(p.missing), ...(agrees(p, ledger) ? [] : ['These figures do not match the account entries. Please tell your support person before using them.'])]), missingCost: part, profit: p };
}

const stockReport = async (a: Ask, where: Sql) => only([await list(a.db, { page: a.page, order: 'name, id', cols: [text('name', 'Product'), text('sku', 'SKU', { wide: true }), text('category', 'Category', { wide: true }), { ...qtyCol, label: 'In hand' }, text('unit', 'Unit'), { key: 'low', label: 'Alert at', kind: 'qty', wide: true }, { key: 'avg', label: 'Average cost', kind: 'cost', cost: true, wide: true }, money('value', 'Value', { cost: true })],
  from: sql`(SELECT p.id, p.name, p.sku, c.name AS category, p."stockQty" AS qty, p.unit, p."lowStockLevel" AS low, p."avgCost" AS avg, ROUND(p."stockQty" * p."avgCost", 2) AS value, p."stockQty" <> 0 AND p."avgCost" = 0 AND p."purchasePrice" = 0 AS missing FROM "Product" p LEFT JOIN "Category" c ON c.id = p."categoryId" WHERE p."businessId" = ${a.b}::uuid AND ${where})` })], ['As of now. Value is quantity × average cost.']);

async function outstandingReport(a: Ask): Promise<Report> {
  const [c, s] = await Promise.all([outstanding(a.db, a.user, 'CUSTOMER'), outstanding(a.db, a.user, 'SUPPLIER')]);
  const cols = [text('name', 'Name'), text('phone', 'Phone', { wide: true }), money('d30', 'Up to 30 days', { wide: true }), money('d60', '31 to 60', { wide: true }), money('d90', '61 to 90', { wide: true }), money('older', 'Older', { wide: true }), money('other', 'Opening and advances', { wide: true }), money('total', 'Total')];
  const table = (title: string, x: typeof c, path: string) => fixedTable(title, cols, x.rows.map(({ id, ...cells }) => ({ cells, href: `${path}/${id}` })), x.rows.length ? [{ strong: true, cells: { name: 'Total', phone: null, ...x.totals } }] : []);
  return only([table('Customers owe you', c, '/customers'), table('You owe suppliers', s, '/suppliers')], ['As of now, by age of the bill. A minus means money paid in advance.']);
}

export const GST_LABEL = 'For reference. Verify with your accountant.';
async function gstSummary(a: Ask): Promise<Report> {
  const { db, b, range } = a, sales = saleLines(b, range), sums = raw('SUM(l.taxable) AS taxable, SUM(l.cgst) AS cgst, SUM(l.sgst) AS sgst, SUM(l.igst) AS igst');
  // GST that could not be claimed back was added to the cost, so the line's cost is above its value (plan §6, P3a)
  const bought = sql`(SELECT l."gstRate" AS rate, l."taxableValue" AS taxable, l.cgst, l.sgst, l.igst, l."costTotal" > l."taxableValue" AS lost FROM "Purchase" p JOIN "PurchaseLine" l ON l."purchaseId" = p.id WHERE p."businessId" = ${b}::uuid AND p.status = 'FINAL' AND ${within('p."billDate"', range)}
    UNION ALL SELECT l."gstRate", -x."taxableValue", -x.cgst, -x.sgst, -x.igst, l."costTotal" > l."taxableValue" FROM "PurchaseReturn" r JOIN "PurchaseReturnLine" x ON x."purchaseReturnId" = r.id JOIN "PurchaseLine" l ON l.id = x."purchaseLineId" WHERE r."businessId" = ${b}::uuid AND ${within('r.date', range)})`;
  const [bySales, byPurchases, byHsn, [extra]] = await Promise.all([
    list(db, { title: 'Sales less returns, by GST rate', page: null, order: 'n, r', cols: [text('rate', 'GST rate'), ...taxCols],
      from: sql`(SELECT CASE WHEN l."isGst" THEN trim_scale(l.rate)::text || '%' ELSE 'Bills without GST' END AS rate, CASE WHEN l."isGst" THEN 0 ELSE 1 END AS n, MIN(l.rate) AS r, ${sums} FROM ${sales} l GROUP BY 1, 2)` }),
    list(db, { title: 'Purchases less returns, by GST rate', page: null, order: 'rate', cols: [{ key: 'rate', label: 'GST rate', kind: 'rate' }, ...taxCols, money('lost', 'Of this, cannot be claimed')],
      from: sql`(SELECT l.rate, ${sums}, COALESCE(SUM(l.cgst + l.sgst + l.igst) FILTER (WHERE l.lost), 0) AS lost FROM ${bought} l GROUP BY l.rate)` }),
    list(db, { title: 'Sales less returns, by HSN code', page: null, order: 'hsn, rate, unit', cols: [text('hsn', 'HSN'), { key: 'rate', label: 'GST rate', kind: 'rate' }, qtyCol, text('unit', 'Unit'), ...taxCols],
      from: sql`(SELECT COALESCE(NULLIF(l.hsn, ''), 'No HSN') AS hsn, l.rate, l.unit, SUM(l.qty) AS qty, ${sums} FROM ${sales} l WHERE l."isGst" GROUP BY 1, 2, 3)` }),
    db.$queryRaw<{ gst: Num }[]>`SELECT SUM("gstAmount") AS gst FROM "Expense" WHERE "businessId" = ${b}::uuid AND status = 'FINAL' AND ${within('date', range)}`,
  ]);
  const gst = paiseOf(extra!.gst);
  return only([bySales, byPurchases, byHsn], [GST_LABEL, ...(gst ? [`GST typed on expenses in this period: ${rupees(gst)}. It is not in these tables.`] : [])]);
}

// ── Excel ──────────────────────────────────────────────────────
export function reportSheet(id: ReportId, range: Range, r: Report, shop: string): Sheet {
  const from = fmtDate(range.from), to = fmtDate(range.to), kind = REPORTS[id].period;
  return { shop, title: REPORTS[id].title, period: kind === 'now' ? `As of ${to}` : from === to ? from : `${from} to ${to}`, warnings: r.warnings, notes: r.notes, tables: r.tables };
}

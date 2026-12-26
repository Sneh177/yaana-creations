// Product import from CSV, and the product list for the Excel export (PRD-06).
import { toCsv } from '@/lib/csv';
import { fmtDate } from '@/lib/dates';
import { percent } from '@/lib/money';
import type { Sheet } from '@/lib/xlsx';
import { checkProduct, EMPTY, type Field, type ProductValues, type ProductView, type RawProduct } from './rules';

const HEADERS: [Field, string][] = [
  ['name', 'Name'], ['size', 'Size'], ['colour', 'Colour'], ['category', 'Category'], ['unit', 'Unit'], ['barcode', 'Barcode'], ['sku', 'SKU'], ['hsn', 'HSN'], ['gst', 'GST %'],
  ['purchase', 'Purchase price'], ['price', 'Selling price'], ['mrp', 'MRP'], ['stock', 'Opening stock'], ['low', 'Low-stock level'],
];
export const MAX_ROWS = 2000; // one import is one database transaction

/** Reads CSV text: quoted cells, doubled quotes, line breaks inside quotes, BOM. Null when a quote is never closed. */
export function parseCsv(text: string): string[][] | null {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const t = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (quoted) return null; // it would swallow every row after it
  if (cell || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
  return rows;
}

export const templateCsv = () => toCsv([HEADERS.map(([, h]) => h)]);
const NUMBERS: Partial<Record<Field, 'money' | 'qty'>> = { purchase: 'money', price: 'money', mrp: 'money', stock: 'qty', low: 'qty' };
export const productSheet = (list: ProductView[], shop: string): Sheet => ({
  shop, title: 'Products', period: `As of ${fmtDate(new Date())}`,
  tables: [{
    cols: [...HEADERS.map(([key, label]) => ({ key, label: key === 'stock' ? 'Stock in hand' : key === 'gst' ? 'GST' : label, kind: NUMBERS[key] ?? 'text' as const })), { key: 'active', label: 'Active', kind: 'text' }],
    rows: list.map((p) => ({ cells: { name: p.name, size: p.size, colour: p.colour, category: p.category, unit: p.unit, barcode: p.barcode, sku: p.sku, hsn: p.hsn, gst: percent(p.gst), purchase: p.cost?.purchase || null, price: p.price, mrp: p.mrp, stock: p.stock, low: p.low, active: p.active ? 'Yes' : 'No' } })), foot: [],
  }],
});

export type ImportRow = ProductValues & { active: boolean };
export interface ImportResult { problem?: string; ignored: string[]; ready: ImportRow[]; errors: { row: number; name: string; messages: string[] }[] }

/** Checks every row with the same rules as the form. Only adds new products; rows with errors are left out. */
export function checkImport(text: string, existing: Pick<ProductView, 'name' | 'barcode' | 'sku'>[]): ImportResult {
  const rows = parseCsv(text);
  const none = (problem: string): ImportResult => ({ problem, ignored: [], ready: [], errors: [] });
  if (!rows) return none('A quote mark (") in this file is never closed. Save it again from Excel as “CSV UTF-8”.');
  const titles = rows[0] ?? [];
  const heads = (rows.shift() ?? []).map((h) => h.trim().toLowerCase());
  const at = new Map(HEADERS.map(([f, h]) => [f, heads.indexOf(h.toLowerCase())]));
  const missing = HEADERS.filter(([f]) => (f === 'name' || f === 'price') && at.get(f) === -1).map(([, h]) => h);
  if (missing.length) return none(`This file has no “${missing.join('” or “')}” column. Download the template to see the columns.`);
  const activeAt = heads.indexOf('active');
  const ignored = titles.filter((t, i) => t.trim() && i !== activeAt && ![...at.values()].includes(i));
  if (rows.length > MAX_ROWS) return none(`This file has more than ${MAX_ROWS} rows. Split it into smaller files.`);

  const ready: ImportRow[] = [], others = [...existing], names = new Set(existing.map((p) => p.name.toLowerCase())), errors: ImportResult['errors'] = [];
  rows.forEach((cells, i) => {
    if (cells.every((c) => !c.trim())) return;
    const raw = { ...EMPTY, low: '' } as RawProduct;
    for (const [f, c] of at) { const v = (cells[c] ?? '').trim().replace(/^'(?=[=+\-@])/, ''); if (v) raw[f] = v; }
    raw.unit = raw.unit.toUpperCase();
    if (at.get('gst') === -1 || !(cells[at.get('gst')!] ?? '').trim()) raw.gst = ''; // never guess a tax rate
    const { errors: e, values } = checkProduct(raw, others);
    const messages = HEADERS.filter(([f]) => e[f]).map(([f, h]) => `${h}: ${e[f]}`);
    // Without a SKU or barcode the name is all we have, so importing a corrected file twice must not add it twice.
    if (!e.name && !values.sku && !values.barcode && names.has(values.name.toLowerCase()))
      messages.push('Name: This product already exists. If it is a different one, give it a SKU or barcode');
    const active = (cells[activeAt] ?? '').trim().toLowerCase();
    if (!['', 'yes', 'no'].includes(active)) messages.push('Active: Use Yes or No');
    if (messages.length) errors.push({ row: i + 2, name: raw.name, messages }); else { ready.push({ ...values, active: active !== 'no' }); others.push(values); names.add(values.name.toLowerCase()); }
  });
  if (!ready.length && !errors.length) return none('This file has no products in it.');
  return { ignored, ready, errors };
}

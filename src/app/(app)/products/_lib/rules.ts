// Product rules shared by the form, the list, labels and import (PRICING_ANALYTICS_PLAN §2–4). Pure: no database, no React.
// Units as in src/lib/money.ts: money = paise, quantity = thousandths, average cost = ₹ × 10,000, GST rate = hundredths (1800 = 18%).
import { customerPrice, splitTax } from '@/lib/gst';
import { marginPercent, mulDiv, parsePaise, parsePercent, parseQty } from '@/lib/money';

export interface ShopSettings { name: string; gstRegistered: boolean; pricesIncludeGst: boolean }

export interface ProductView {
  id: string; name: string; size: string; colour: string; category: string; unit: string; barcode: string; sku: string; hsn: string;
  gst: number; price: number; mrp: number | null; stock: number; low: number; active: boolean; image: number | null;
  hasHistory: boolean; // unit is locked once stock has moved (P8)
  cost?: { purchase: number; avg4: number }; // Admin only: the server leaves this key out for Billing Staff (D-028)
}

export const UNITS = ['PCS', 'KG', 'L', 'MTR', 'BOX', 'PACK'];
export const GST_RATES = [0, 300, 500, 1800, 4000]; // hundredths; accountant to confirm (UI_UX_GUIDELINES §13)

// ── Price, GST and margin ──────────────────────────────────────
/** Value without GST that the shop keeps when one unit is sold. */
export const netPrice = (price: number, gst: number, s: ShopSettings) =>
  splitTax(price, gst, { isGst: s.gstRegistered, interState: false, pricesIncludeTax: s.pricesIncludeGst }).taxable;
/** What the customer pays for one unit: the price on the label (B6). */
export const customerPays = (price: number, gst: number, s: ShopSettings) => customerPrice(price, gst, s.gstRegistered, s.pricesIncludeGst);
/** Average cost, else purchase price, else null = missing (M9). Never treated as zero. */
export function unitCost(cost: { purchase: number; avg4: number }): number | null {
  return (cost.avg4 > 0 ? mulDiv(cost.avg4, 1, 100) : cost.purchase) || null;
}
export function margin(price: number, gst: number, cost: number, s: ShopSettings) {
  const net = netPrice(price, gst, s), profit = net - cost;
  return { net, profit, percent: marginPercent(profit, net) }; // display only (M6, M7)
}

// ── Stock ──────────────────────────────────────────────────────
export type StockStatus = 'ok' | 'low' | 'out';
export const stockStatus = (p: Pick<ProductView, 'stock' | 'low'>): StockStatus => (p.stock <= 0 ? 'out' : p.stock <= p.low ? 'low' : 'ok');
/** Quantity × average cost, rounded to the paisa (STK-07), the same value as in the accounts. Null when the stock has no cost. */
export const stockValue = (p: Pick<ProductView, 'stock' | 'cost'>): number | null => (p.cost?.avg4 ? mulDiv(p.stock, p.cost.avg4, 100_000) : null);

// ── Filters (kept in the address) ──────────────────────────────
export const SHOWS = ['active', 'low', 'out', 'nocost', 'inactive'] as const;
export type Show = (typeof SHOWS)[number];
export interface Filter { text: string; category: string; show: Show } // category = id

// ── Barcodes ───────────────────────────────────────────────────
/** GS1 check digit for the digits before it. */
export function checkDigit(body: string) {
  const sum = [...body].reverse().reduce((t, d, i) => t + Number(d) * (i % 2 ? 1 : 3), 0);
  return String((10 - (sum % 10)) % 10);
}
export const isRetailBarcode = (c: string) => /^(\d{8}|\d{12}|\d{13})$/.test(c) && checkDigit(c.slice(0, -1)) === c.slice(-1);
/** A UPC-A code and the same code sent as EAN-13 (leading 0) are one barcode. */
export const barcodeKey = (c: string) => (c.length === 12 ? `0${c}` : c);
export const findByBarcode = <T extends { barcode: string }>(list: T[], code: string) => list.find((p) => p.barcode && barcodeKey(p.barcode) === barcodeKey(code.trim()));

/** Next free in-store EAN-13, starting with 2 (BAR-03). The real one is issued by the server. */
export function nextInStoreBarcode(used: string[]) {
  const taken = new Set(used.map((c) => c.slice(0, 12)));
  let n = 200000000001;
  while (taken.has(String(n))) n++;
  return n + checkDigit(String(n));
}

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map((p) => p.replace(/./g, (b) => (b === '0' ? '1' : '0')));
const G = R.map((p) => [...p].reverse().join(''));
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
/** The bars of an EAN-13 / UPC-A / EAN-8 code as 1s and 0s, or null if the code is not valid. */
export function barcodeModules(code: string): string | null {
  if (!isRetailBarcode(code)) return null;
  const d = [...barcodeKey(code)].map(Number);
  if (d.length === 8) return `101${d.slice(0, 4).map((n) => L[n]).join('')}01010${d.slice(4).map((n) => R[n]).join('')}101`;
  const left = d.slice(1, 7).map((n, i) => (PARITY[d[0]!]![i] === 'L' ? L[n] : G[n])).join('');
  return `101${left}01010${d.slice(7).map((n) => R[n]).join('')}101`;
}
/** SVG path (1 unit = 1 bar module), starting after the left quiet zone. */
export function barcodePath(modules: string, height: number, quiet = 11) {
  return [...modules.matchAll(/1+/g)].map((m) => `M${m.index + quiet} 0h${m[0].length}v${height}h-${m[0].length}z`).join('');
}

// ── Sizes and colours (D-054): each one is a product of its own, with its own stock and barcode ──
export const SIZE_TYPES = {
  clothes: { label: 'Clothes (S, M, L, XL)', sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'] },
  jeans: { label: 'Jeans (28, 30, 32)', sizes: ['26', '28', '30', '32', '34', '36', '38', '40', '42'] },
  kids: { label: 'Kids (by age)', sizes: ['0-1 Y', '1-2 Y', '2-3 Y', '3-4 Y', '4-5 Y', '5-6 Y', '7-8 Y', '9-10 Y', '11-12 Y', '13-14 Y'] },
  free: { label: 'Free size', sizes: ['Free size'] },
} as const;
export type SizeType = keyof typeof SIZE_TYPES;
const COLOUR_CODES: Record<string, string> = {
  Black: '#1c1c1c', White: '#ffffff', Grey: '#8b8f94', 'Navy blue': '#1f2f5c', Blue: '#2563c9', 'Sky blue': '#7cc4ee', Green: '#2e8b45', 'Olive green': '#6b7233', Yellow: '#f5c518', Mustard: '#c9962b',
  Orange: '#ef7d22', Red: '#d12f2f', Maroon: '#7a1f2e', Pink: '#f08fb4', Purple: '#7a3fa0', Brown: '#7a4a28', Beige: '#dcc7a1', Cream: '#fbf1d7',
};
export const COLOURS = Object.keys(COLOUR_CODES);
/** The code to draw a colour with. "Dark green" is drawn as Green; null when no part of the name is known. */
export const colourCode = (name: string) => COLOUR_CODES[name] ?? COLOUR_CODES[colourText(name.trim().split(/\s+/).at(-1) ?? '')] ?? null;
export const MAX_VARIANTS = 60;
const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');
/** One spelling for each size and colour ("xl" = "XL", "BLACK" = "Black"), so the reports count them together. */
export const sizeText = (s: string) => { const t = tidy(s).toUpperCase(); return t === 'FREE SIZE' ? 'Free size' : t; };
export const colourText = (s: string) => { const t = tidy(s).toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const ending = (v: { size: string; colour: string }) => [v.colour, v.size].filter(Boolean).map((x) => `, ${x}`).join('');
/** "Cotton Shirt" + Black + M = "Cotton Shirt, Black, M". A name that already ends so stays as it is. */
export const fullName = (name: string, v: { size: string; colour: string }) => (name.toLowerCase().endsWith(ending(v).toLowerCase()) ? name : name + ending(v));
export const baseName = (p: { name: string; size: string; colour: string }) => { const e = ending(p); return e && p.name.endsWith(e) ? p.name.slice(0, -e.length) : p.name; };

// ── Checking a product (form and import use the same rules) ─────
export const FIELDS = ['name', 'size', 'colour', 'category', 'unit', 'barcode', 'sku', 'hsn', 'gst', 'purchase', 'price', 'mrp', 'stock', 'low'] as const;
export type Field = (typeof FIELDS)[number];
export type RawProduct = Record<Field, string>;
export const EMPTY: RawProduct = { name: '', size: '', colour: '', category: '', unit: 'PCS', barcode: '', sku: '', hsn: '', gst: '5', purchase: '', price: '', mrp: '', stock: '', low: '5' };

const MAX_MONEY = 99_999_999_999_999; // paise: the largest amount the database holds
export type ProductValues = Omit<ProductView, 'id' | 'active' | 'hasHistory' | 'cost' | 'image'> & { purchase: number };

/** `others`: products that may clash. The server loads them; the form leaves that check to the server. */
export function checkProduct(raw: RawProduct, others: Pick<ProductView, 'name' | 'barcode' | 'sku'>[]): { errors: Partial<Record<Field, string>>; values: ProductValues } {
  const errors: Partial<Record<Field, string>> = {};
  const t = Object.fromEntries(FIELDS.map((f) => [f, raw[f].trim()])) as RawProduct;
  const amount = (f: Field, parse: (s: string) => number | null, message: string) => {
    if (!t[f]) return 0;
    const n = parse(t[f]);
    if (n === null) errors[f] = message;
    return n ?? 0;
  };
  const MONEY = 'Enter an amount in rupees, like 120 or 99.50';
  const QTY = 'Enter a quantity, like 10 or 2.5';

  const size = sizeText(t.size), colour = colourText(t.colour), name = fullName(t.name, { size, colour });
  if (!t.name) errors.name = 'Enter the product name';
  else if (name.length > 120) errors.name = 'Use 120 letters or fewer';
  if (size.length > 20) errors.size = 'Use 20 letters or fewer';
  if (colour.length > 30) errors.colour = 'Use 30 letters or fewer';
  if (t.category.length > 60) errors.category = 'Use 60 letters or fewer';
  if (!UNITS.includes(t.unit)) errors.unit = `Use one of: ${UNITS.join(', ')}`;
  if (/^[\d.]+e\+?\d+$/i.test(t.barcode)) errors.barcode = 'Excel shortened this barcode. Format the column as Text and enter it again';
  else if (t.barcode && !isRetailBarcode(t.barcode)) errors.barcode = 'This barcode doesn’t look right. Check the digits, or generate one';
  else if (t.barcode) { const o = findByBarcode(others, t.barcode); if (o) errors.barcode = `${o.name} already uses this barcode`; }
  if (t.sku.length > 40) errors.sku = 'Use 40 letters or fewer';
  else if (t.sku) { const o = others.find((p) => p.sku.toLowerCase() === t.sku.toLowerCase()); if (o) errors.sku = `${o.name} already uses this SKU`; }
  if (t.hsn && !/^(\d{4}|\d{6}|\d{8})$/.test(t.hsn)) errors.hsn = 'HSN codes have 4, 6 or 8 digits';
  const gst = parsePercent(t.gst) ?? -1;
  if (!GST_RATES.includes(gst)) errors.gst = `Use one of: ${GST_RATES.map((r) => r / 100).join(', ')}`;
  if (!t.price) errors.price = 'Enter the selling price';

  const values: ProductValues = {
    name, size, colour, category: t.category, unit: t.unit, barcode: t.barcode, sku: t.sku, hsn: t.hsn, gst,
    purchase: amount('purchase', parsePaise, MONEY), price: amount('price', parsePaise, MONEY),
    mrp: amount('mrp', parsePaise, MONEY) || null, stock: amount('stock', parseQty, QTY), low: amount('low', parseQty, QTY),
  };
  // Stock without a cost would be sold as pure profit.
  if (values.stock > 0 && values.purchase === 0 && !errors.purchase) errors.purchase = 'Enter the purchase price. Opening stock needs a cost';
  if (mulDiv(values.stock, values.purchase, 1000) > MAX_MONEY) errors.stock = 'This quantity × purchase price is too large. Check both';
  return { errors, values };
}

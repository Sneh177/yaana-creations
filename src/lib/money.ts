// Exact amounts without floating point. Everywhere in the app:
//   money = whole paise · quantity = whole thousandths ("milli") · unit cost = ₹ × 10,000 ("cost4") · GST rate and % = hundredths ("1800" = 18%).
// Database Decimals are converted only here. Pure: safe in the browser.

type Dec = { toFixed(places: number): string } | null | undefined;
const scaled = (d: Dec, places: number) => (d == null ? 0 : Number(d.toFixed(places).replace('.', '')) || 0);
export const paiseOf = (d: Dec) => scaled(d, 2);
export const milliOf = (d: Dec) => scaled(d, 3);
export const cost4Of = (d: Dec) => scaled(d, 4);
export const rateOf = (d: Dec) => scaled(d, 2);

function unscale(n: number, places: number) {
  if (!Number.isSafeInteger(n)) throw new Error(`not a whole number of units: ${n}`);
  const s = String(Math.abs(n)).padStart(places + 1, '0');
  return `${n < 0 ? '-' : ''}${s.slice(0, -places)}.${s.slice(-places)}`;
}
/** Strings for Prisma Decimal columns (and for inputs / CSV). */
export const dbMoney = (paise: number) => unscale(paise, 2);
export const dbQty = (milli: number) => unscale(milli, 3);
export const dbCost = (cost4: number) => unscale(cost4, 4);
export const dbRate = dbMoney;

/** a × b ÷ d, rounded half away from zero. Uses BigInt inside, so it cannot overflow. */
export function mulDiv(a: number, b: number, d: number): number {
  const n = BigInt(a) * BigInt(b), dd = BigInt(d);
  if (dd <= 0n) throw new Error('mulDiv: divisor must be positive');
  const abs = n < 0n ? -n : n, r = (2n * abs + dd) / (2n * dd);
  return Number(n < 0n ? -r : r);
}

/** "1,234.5" → 123450. Null when it is not a plain positive number ("99,50" is refused, not read as 9950). */
function parseFixed(text: string, decimals: number): number | null {
  const m = /^(\d+|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.(\d*))?$/.exec(text.trim().replace(/^₹\s*/, ''));
  const whole = m?.[1]?.replace(/,/g, '') ?? '', part = m?.[2] ?? '';
  if (!whole || whole.length > 9 || part.length > decimals) return null;
  return Number(whole + part.padEnd(decimals, '0'));
}
export const parsePaise = (t: string) => parseFixed(t, 2);
export const parseQty = (t: string) => parseFixed(t, 3);
/** "10" or "12.5" percent → hundredths, 0–100 only. */
export const parsePercent = (t: string) => { const n = parseFixed(t.replace(/%\s*$/, ''), 2); return n !== null && n <= 10_000 ? n : null; };

const group = new Intl.NumberFormat('en-IN');
export const plainPaise = (p: number) => dbMoney(p); // 123450 → "1234.50"
export const rupees = (p: number) => `${p < 0 ? '−' : ''}₹${group.format(Math.floor(Math.abs(p) / 100))}.${String(Math.abs(p) % 100).padStart(2, '0')}`;
/** Whole rupees for dashboards. */
export const rupeesShort = (p: number) => `${p < 0 ? '−' : ''}₹${group.format(mulDiv(Math.abs(p), 1, 100))}`;
export const plainQty = (q: number) => dbQty(q).replace(/\.?0+$/, '');
export const qty = (q: number) => plainQty(q).replace('-', '−').replace(/\d+/, (d) => group.format(Number(d)));
export const percent = (hundredths: number) => `${plainPaise(hundredths).replace(/\.?0+$/, '')}%`;
/** Margin % from totals (M4, M6, M7): one decimal, "—" when net sales are zero or negative. */
export function marginPercent(profit: number, netSales: number) {
  if (netSales <= 0) return '—';
  const t = Math.abs(mulDiv(profit, 1000, netSales));
  return `${profit < 0 && t ? '−' : ''}${Math.floor(t / 10)}.${t % 10}%`;
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function words(n: number): string {
  if (n < 20) return ONES[n]!;
  if (n < 100) return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(' ');
  for (const [size, name] of [[10_000_000, 'Crore'], [100_000, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']] as const) {
    if (n >= size) return [words(Math.floor(n / size)), name, words(n % size)].filter(Boolean).join(' ');
  }
  return '';
}
/** 35400 → "Rupees Three Hundred Fifty Four Only" */
export function amountInWords(p: number) {
  const r = Math.floor(Math.abs(p) / 100), ps = Math.abs(p) % 100;
  return `Rupees ${words(r) || 'Zero'}${ps ? ` and ${words(ps)} Paise` : ''} Only`;
}

// Reads barcodes and QR codes back from a picture of what was drawn. Written from the standards and independent of the code that draws them.
import sharp from 'sharp';

export interface Picture { width: number; dark: (x: number, y: number) => boolean; height: number }
export async function picture(png: Buffer): Promise<Picture> {
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, dark: (x, y) => data[(Math.floor(y) * info.width + Math.floor(x)) * info.channels]! < 128 };
}

// ── EAN-13: digit patterns as widths of space, bar, space, bar (ISO/IEC 15420) ──
const WIDTHS = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'];
const FIRST = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
/** One scan line across the picture, like a hand scanner. Null when it is not a readable EAN-13. Quiet zones and module are in pixels. */
export function readEan13(p: Picture, y: number) {
  const runs: { dark: boolean; at: number; n: number }[] = [];
  for (let x = 0; x < p.width; x++) { const d = p.dark(x, y), last = runs.at(-1); if (last?.dark === d) last.n++; else runs.push({ dark: d, at: x, n: 1 }); }
  const first = runs.findIndex((r) => r.dark), bars = runs.slice(first, runs.findLastIndex((r) => r.dark) + 1);
  if (bars.length !== 59) return null;
  const end = bars.at(-1)!, module = (end.at + end.n - bars[0]!.at) / 95, w = bars.map((b) => Math.max(1, Math.round(b.n / module)));
  const digits = [...Array(6).keys()].map((i) => w.slice(3 + i * 4, 7 + i * 4).join('')), right = [...Array(6).keys()].map((i) => w.slice(32 + i * 4, 36 + i * 4).join(''));
  const sides = digits.map((d) => (WIDTHS.includes(d) ? 'L' : 'G')).join('');
  const code = [FIRST.indexOf(sides), ...digits.map((d, i) => WIDTHS.indexOf(sides[i] === 'L' ? d : [...d].reverse().join(''))), ...right.map((d) => WIDTHS.indexOf(d))];
  if (code.includes(-1) || w.slice(0, 3).join('') !== '111' || w.slice(27, 32).join('') !== '11111' || w.slice(56).join('') !== '111') return null;
  if (code.reduce((t, d, i) => t + d * (i % 2 ? 3 : 1), 0) % 10) return null;
  return { code: code.join(''), module, quietLeft: bars[0]!.at, quietRight: p.width - end.at - end.n };
}

// ── QR, error level M (ISO/IEC 18004): [check words per block, blocks] and alignment positions, versions 1–20 ──
const EC_M: [number, number][] = [[10, 1], [16, 1], [26, 1], [18, 2], [24, 2], [16, 4], [18, 4], [22, 4], [22, 5], [26, 5], [30, 5], [22, 8], [22, 9], [24, 9], [24, 10], [28, 10], [28, 11], [26, 13], [26, 14], [26, 16]];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78], [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90]];
const MASK: ((r: number, c: number) => boolean)[] = [(r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (_, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0, (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0];
const AN = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
/** Text of the one QR code in the picture (undamaged: a wrong module would show in the text), or an error saying what is wrong. */
export function readQr(p: Picture) {
  let left = p.width, top = p.height, right = 0, bottom = 0;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) if (p.dark(x, y)) { left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1); }
  let from = left, seven = 0; while (!p.dark(from, top + 2)) from++; while (p.dark(from + seven, top + 2)) seven++; // the finder pattern is 7 modules wide
  const size = Math.round((right - left) / (seven / 7)), v = (size - 17) / 4, module = (right - left) / size;
  if (!Number.isInteger(v) || v < 1 || v > 20) throw new Error(`not a QR code: ${size} modules`);
  const m = (r: number, c: number) => p.dark(left + (c + 0.5) * module, top + ((r + 0.5) * (bottom - top)) / size);
  const format = [0, 1, 2, 3, 4].map((c) => Number(m(8, c))).join(''), level = (parseInt(format, 2) ^ 0b10101) >> 3, mask = MASK[(parseInt(format, 2) ^ 0b10101) & 7]!;
  if (level !== 0) throw new Error('error level is not M');
  const al = ALIGN[v - 1]!, last = al.length - 1;
  const fixed = (r: number, c: number) => (r < 9 && c < 9) || (r < 9 && c >= size - 8) || (r >= size - 8 && c < 9) || r === 6 || c === 6 || (v >= 7 && ((r < 6 && c >= size - 11) || (c < 6 && r >= size - 11)))
    || al.some((a, i) => al.some((b, j) => !((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) && Math.abs(r - a) <= 2 && Math.abs(c - b) <= 2));
  let bits = '';
  for (let c = size - 1, up = true; c > 0; c -= 2, up = !up) { if (c === 6) c--; for (let i = 0; i < size; i++) { const r = up ? size - 1 - i : i; for (const x of [c, c - 1]) if (!fixed(r, x)) bits += Number(m(r, x) !== mask(r, x)); } }
  const words = bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)), [ec, blocks] = EC_M[v - 1]!, data = words.length - ec * blocks, short = Math.floor(data / blocks), long = data % blocks;
  const rows = Array.from({ length: blocks }, () => [] as number[]);
  for (let i = 0, at = 0; i <= short; i++) rows.forEach((row, b) => { if (i < short || b >= blocks - long) row.push(words[at++]!); });
  const stream = rows.flat().map((n) => n.toString(2).padStart(8, '0')).join('') + '0000', size10 = v < 10 ? 0 : 1, bytes: number[] = [];
  let at = 0; const take = (n: number) => { at += n; return parseInt(stream.slice(at - n, at), 2); }, add = (t: string) => bytes.push(...new TextEncoder().encode(t));
  for (let mode = take(4); mode; mode = take(4)) { // the drawer may switch to a shorter mode for digits and capitals
    let n = take(({ 1: [10, 12], 2: [9, 11], 4: [8, 16] } as Record<number, number[]>)[mode]![size10]!);
    if (mode === 4) while (n--) bytes.push(take(8));
    else if (mode === 1) for (; n > 0; n -= 3) add(String(take([0, 4, 7, 10][Math.min(n, 3)]!)).padStart(Math.min(n, 3), '0'));
    else for (; n > 0; n -= 2) { const x = take(n > 1 ? 11 : 6); add(n > 1 ? AN[Math.floor(x / 45)]! + AN[x % 45]! : AN[x]!); }
  }
  return { text: new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes)), module, version: v, quiet: Math.min(left, top, p.width - right, p.height - bottom) / module };
}

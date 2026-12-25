// Final Yaana Creations brand kit — approved concept: Seal (D-026, owner 2026-12-25).
// Run: node design/brand/make-kit.mjs   → design/brand/yaana-seal/svg/*.svg + preview.html
// The wordmark is drawn as stroked paths (no font needed anywhere). PNG/ICO: design/brand/export-png.ps1.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'yaana-seal');
mkdirSync(join(out, 'svg'), { recursive: true });

const C = { deep: '#493322', gold: '#9A6B35', muted: '#C5A572', ink: '#242424', sub: '#6B6B73', white: '#FFFFFF', cream: '#F5EFE6', cream2: '#CDBFA9' };

// ── Mark (64×64 box) ──────────────────────────────────────────────
const ARC = 'M45 21A17 17 0 1 0 45 43', Y = 'M25 22l7 9 7-9M32 31v11';
const mark = ({ tile, arc, y, line = false, sw = 5 }) => line
  ? `<rect x="3.5" y="3.5" width="57" height="57" rx="13" fill="none" stroke="${tile}" stroke-width="3"/><path d="${ARC}" fill="none" stroke="${arc}" stroke-width="${sw}" stroke-linecap="round"/><path d="${Y}" fill="none" stroke="${y}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`
  : `<rect x="2" y="2" width="60" height="60" rx="14" fill="${tile}"/><path d="${ARC}" fill="none" stroke="${arc}" stroke-width="${sw}" stroke-linecap="round"/><path d="${Y}" fill="none" stroke="${y}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
const M = {
  light: { tile: C.deep, arc: C.muted, y: C.white },
  dark: { tile: C.muted, arc: C.white, y: C.deep },           // on deep-brown / dark surfaces
  mono: { tile: C.ink, arc: C.white, y: C.white },            // one ink, knock-out
  monoWhite: { tile: C.white, arc: C.ink, y: C.ink },          // white tile for one-colour dark backgrounds (knock-out shows background)
  line: { tile: C.ink, arc: C.ink, y: C.ink, line: true },     // thermal receipts / stamps: no solid fill
};

// ── Wordmark letters: unit cap-height (0 top → 1 baseline), stroked ──
const L = {
  Y: [0.78, 'M0 0L.39 .5L.78 0M.39 .5V1'],
  A: [0.8, 'M0 1L.4 0L.8 1M.15 .66H.65'],
  N: [0.72, 'M0 1V0L.72 1V0'],
  C: [0.78, 'M.78 .2A.46 .5 0 1 0 .78 .8'],
  R: [0.66, 'M0 1V0H.36A.25 .25 0 0 1 .36 .5H0M.34 .5L.66 1'],
  E: [0.58, 'M.58 0H0V1H.58M0 .5H.5'],
  T: [0.7, 'M0 0H.7M.35 0V1'],
  I: [0, 'M0 0V1'],
  O: [0.92, 'M0 .5A.46 .5 0 1 0 .92 .5A.46 .5 0 1 0 0 .5'],
  S: [0.62, 'M.6 .16C.52 .02 .38 0 .3 0C.12 0 .02 .1 .02 .25C.02 .58 .62 .42 .62 .74C.62 .9 .5 1 .3 1C.18 1 .06 .94 0 .82'],
};
// scale a unit path: numbers alternate x,y except arc radii/flags — handled by tokenising per command
function place(d, s, ox, oy) {
  const toks = d.match(/[A-Za-z]|-?\d*\.?\d+/g); let i = 0, cmd = '', r = '';
  const n = () => +toks[i++];
  while (i < toks.length) {
    if (/[A-Za-z]/.test(toks[i])) { cmd = toks[i++]; r += cmd; continue; }
    const X = () => (ox + n() * s).toFixed(2), Yv = () => (oy + n() * s).toFixed(2);
    if (cmd === 'H') r += X() + ' '; else if (cmd === 'V') r += Yv() + ' ';
    else if (cmd === 'A') r += `${(n() * s).toFixed(2)} ${(n() * s).toFixed(2)} ${n()} ${n()} ${n()} ${X()} ${Yv()} `;
    else r += `${X()} ${Yv()} `;
  }
  return r.trim();
}
function word(text, { x, top, h, sw, track }) {
  let cx = x, d = '';
  for (const ch of text) { const [w, p] = L[ch]; d += place(p, h, cx, top); cx += w * h + track; }
  return { d, width: cx - track - x };
}
const line1 = { text: 'YAANA', top: 17, h: 16, sw: 3.6, track: 4.6 };
const l1 = word(line1.text, { x: 0, ...line1 });
// CREATIONS is tracked so both lines end at the same x (justified block)
const line2 = { text: 'CREATIONS', top: 41, h: 7.4, sw: 1.7 };
const raw2 = [...line2.text].reduce((a, ch) => a + L[ch][0] * line2.h, 0);
line2.track = (l1.width - raw2) / (line2.text.length - 1);
const WX = 80; // wordmark starts right of the 64 px mark + gap
const words = (x, c1, c2) => {
  const a = word(line1.text, { x, ...line1 }), b = word(line2.text, { x, ...line2 });
  return `<path d="${a.d}" fill="none" stroke="${c1}" stroke-width="${line1.sw}" stroke-linecap="round" stroke-linejoin="round"/><path d="${b.d}" fill="none" stroke="${c2}" stroke-width="${line2.sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
};
const W = Math.ceil(WX + l1.width + 4), WW = Math.ceil(l1.width + 8);

const svg = (w, h, body, title) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${title}"><title>${title}</title>${body}</svg>\n`;
const T = 'Yaana Creations';
const files = {
  'symbol.svg': svg(64, 64, mark(M.light), T),
  'symbol-dark.svg': svg(64, 64, mark(M.dark), T),
  'symbol-mono.svg': svg(64, 64, mark(M.mono), T),
  'symbol-mono-white.svg': svg(64, 64, mark(M.monoWhite), T),
  'symbol-line.svg': svg(64, 64, mark(M.line), T),
  'logo-horizontal.svg': svg(W, 64, mark(M.light) + words(WX, C.ink, C.sub), T),
  'logo-horizontal-dark.svg': svg(W, 64, mark(M.dark) + words(WX, C.cream, C.cream2), T),
  'logo-mono.svg': svg(W, 64, mark(M.mono) + words(WX, C.ink, C.ink), T),
  'logo-mono-white.svg': svg(W, 64, mark(M.monoWhite) + words(WX, C.white, C.white), T),
  'logo-receipt.svg': svg(W, 64, mark(M.line) + words(WX, C.ink, C.ink), T),
  'wordmark.svg': svg(WW, 64, words(4, C.ink, C.sub), T),
  'wordmark-dark.svg': svg(WW, 64, words(4, C.cream, C.cream2), T),
  // login / splash: mark above the wordmark, centred
  'logo-stacked.svg': svg(Math.max(WW, 96), 132, `<g transform="translate(${(Math.max(WW, 96) - 64) / 2} 4)">${mark(M.light)}</g><g transform="translate(0 72)">${words((Math.max(WW, 96) - l1.width) / 2, C.ink, C.sub)}</g>`, T),
  'logo-stacked-dark.svg': svg(Math.max(WW, 96), 132, `<g transform="translate(${(Math.max(WW, 96) - 64) / 2} 4)">${mark(M.dark)}</g><g transform="translate(0 72)">${words((Math.max(WW, 96) - l1.width) / 2, C.cream, C.cream2)}</g>`, T),
  // favicon / small sizes: full-bleed tile, heavier strokes so 16 px stays legible
  'favicon.svg': svg(64, 64, `<rect width="64" height="64" rx="14" fill="${C.deep}"/><path d="M46.5 20A18.5 18.5 0 1 0 46.5 44" fill="none" stroke="${C.muted}" stroke-width="6.5" stroke-linecap="round"/><path d="M24 21l8 10 8-10M32 31v12" fill="none" stroke="${C.white}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>`, T),
  // PWA / app icon: square, full bleed (OS applies its own mask); mark inside the 80% safe zone
  'app-icon.svg': svg(512, 512, `<rect width="512" height="512" fill="${C.deep}"/><g transform="translate(96 96) scale(5)"><path d="${ARC}" fill="none" stroke="${C.muted}" stroke-width="5" stroke-linecap="round"/><path d="${Y}" fill="none" stroke="${C.white}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></g>`, T),
};
for (const [n, b] of Object.entries(files)) writeFileSync(join(out, 'svg', n), b);

// Review sheet
const cell = (n, bg, w = 220) => `<figure style="background:${bg}"><img src="svg/${n}" style="max-width:${w}px;max-height:110px"><figcaption>${n}</figcaption></figure>`;
writeFileSync(join(out, 'preview.html'), `<!DOCTYPE html><meta charset="utf-8"><title>Yaana Creations — brand kit</title>
<style>body{font:14px system-ui;margin:24px;background:#FAF9F6;color:#242424}h1{font-size:20px}h2{font-size:15px;margin:24px 0 8px}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px}figure{margin:0;border:1px solid #E8E4DD;border-radius:8px;display:grid;place-items:center;gap:10px;padding:22px 10px 10px;min-height:150px}
figcaption{font:12px ui-monospace,monospace;color:#6B6B73;background:#fff;padding:2px 6px;border-radius:4px}.sz{display:flex;gap:14px;align-items:end}</style>
<h1>Yaana Creations — brand kit (Seal)</h1><p>Approved 2026-12-25 (D-026). SVG master files in <code>svg/</code>, exports in <code>png/</code>, <code>favicon.ico</code>.</p>
<h2>Primary</h2><div class="g">${cell('logo-horizontal.svg', '#fff')}${cell('logo-horizontal-dark.svg', C.deep)}${cell('logo-stacked.svg', '#fff', 160)}${cell('logo-stacked-dark.svg', C.deep, 160)}</div>
<h2>Symbol &amp; wordmark</h2><div class="g">${cell('symbol.svg', '#fff', 80)}${cell('symbol-dark.svg', C.deep, 80)}${cell('wordmark.svg', '#fff')}${cell('wordmark-dark.svg', C.deep)}</div>
<h2>One colour</h2><div class="g">${cell('logo-mono.svg', '#fff')}${cell('logo-mono-white.svg', '#242424')}${cell('logo-receipt.svg', '#fff')}${cell('symbol-line.svg', '#fff', 80)}${cell('symbol-mono.svg', '#fff', 80)}${cell('symbol-mono-white.svg', '#242424', 80)}</div>
<h2>Small sizes &amp; app icon</h2><div class="g"><figure style="background:#fff"><div class="sz"><img src="svg/favicon.svg" width="16"><img src="svg/favicon.svg" width="24"><img src="svg/favicon.svg" width="32"><img src="svg/favicon.svg" width="48"><img src="svg/symbol.svg" width="40"></div><figcaption>favicon 16/24/32/48 · sidebar 40</figcaption></figure>${cell('app-icon.svg', '#E8E4DD', 110)}</div>
`);
console.log(`kit written: ${Object.keys(files).length} SVGs, horizontal ${W}×64, wordmark ${WW}×64`);

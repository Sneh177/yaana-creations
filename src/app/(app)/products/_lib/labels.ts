// Barcode label sheets (BAR-04, BAR-05). The same page is shown as the preview and sent to the printer. Sizes in mm.
import { rupees } from '@/lib/money';
import { barcodeModules, barcodePath, customerPays, type ProductView, type ShopSettings } from './rules';

// `bar` is the width of the thinnest bar. Thermal printers have 8 dots per mm, so it is a whole number of dots there.
// shortcut: 0.25 mm on the 38 mm roll is just under the 0.264 mm GS1 minimum (3 dots don't fit); use the 50 mm roll if a scanner struggles.
// The keys are the values of Business.labelLayout.
export const LAYOUTS = {
  A4_65: { label: 'A4 sticker sheet · 65 per page (38 × 21 mm)', page: [210, 297], cols: 5, rows: 13, w: 38.1, h: 21.2, top: 10.7, left: 4.75, gap: 2.5, bar: 0.27 },
  A4_24: { label: 'A4 sticker sheet · 24 per page (64 × 34 mm)', page: [210, 297], cols: 3, rows: 8, w: 63.5, h: 33.9, top: 12.9, left: 7.25, gap: 2.5, bar: 0.33 },
  ROLL_50x25: { label: 'Thermal roll · 50 × 25 mm', page: [50, 25], cols: 1, rows: 1, w: 50, h: 25, top: 0, left: 0, gap: 0, bar: 0.375 },
  ROLL_38x25: { label: 'Thermal roll · 38 × 25 mm', page: [38, 25], cols: 1, rows: 1, w: 38, h: 25, top: 0, left: 0, gap: 0, bar: 0.25 },
} as const;
export type LayoutId = keyof typeof LAYOUTS;
export const MAX_LABELS = 2000;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function labelHtml(p: ProductView, id: LayoutId, s: ShopSettings) {
  const l = LAYOUTS[id], modules = barcodeModules(p.barcode);
  if (!modules) return '';
  const tall = l.h - (p.mrp === null ? 13 : 15.4); // MRP has its own line, so a long price is never cut
  const width = modules.length + 18, height = tall / l.bar; // 11 + 7 modules of blank space, which scanners need
  const price = `<b>${esc(rupees(customerPays(p.price, p.gst, s)))}</b>`;
  return `<div class="label"><div class="shop">${esc(s.name)}</div><div class="name">${esc(p.name)}</div>`
    + `${p.mrp === null ? '' : `<div class="price">MRP ${esc(rupees(p.mrp))}</div>`}<div class="price">Price ${price}</div>`
    + `<svg viewBox="0 0 ${width} ${height}" style="width:${(width * l.bar).toFixed(3)}mm;height:${tall.toFixed(1)}mm" shape-rendering="crispEdges"><path d="${barcodePath(modules, height)}"/></svg>`
    + `<div class="code">${p.barcode}</div></div>`;
}

export function labelSheet(items: { product: ProductView; count: number }[], id: LayoutId, s: ShopSettings, zoom = 1) {
  const l = LAYOUTS[id], perPage = l.cols * l.rows;
  const labels = items.flatMap(({ product, count }) => Array<string>(count).fill(labelHtml(product, id, s)));
  const pages = Array.from({ length: Math.ceil(labels.length / perPage) }, (_, i) => `<section>${labels.slice(i * perPage, (i + 1) * perPage).join('')}</section>`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Labels</title><style>
@page{size:${l.page[0]}mm ${l.page[1]}mm;margin:0}*{box-sizing:border-box;margin:0}
body{font-family:'IBM Plex Sans',Arial,sans-serif;color:#000;background:#fff}
section{width:${l.page[0]}mm;height:${l.page[1]}mm;padding:${l.top}mm 0 0 ${l.left}mm;display:grid;align-content:start;overflow:hidden;
grid-template-columns:repeat(${l.cols},${l.w}mm);grid-auto-rows:${l.h}mm;column-gap:${l.gap}mm;break-after:page}
section:last-child{break-after:auto}
.label{height:${l.h}mm;padding:.8mm 1mm 0;text-align:center;overflow:hidden;line-height:1.15}
.label div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.shop{font-size:6pt}.name{font-size:7pt;font-weight:600}.price{font-size:7pt}.price b{font-size:8.5pt}.code{font-size:6pt;letter-spacing:.3mm}
svg{display:block;margin:.4mm auto 0}
@media screen{body{zoom:${zoom};background:#F5F3EE}section{background:#fff;margin:0 auto 4mm;border:.3mm solid #E8E4DD}${perPage > 1 ? '.label{outline:.2mm dashed #E6D1AE}' : ''}}
</style></head><body>${pages.join('')}</body></html>`;
}

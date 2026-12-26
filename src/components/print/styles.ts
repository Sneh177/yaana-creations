// Print styles in mm and pt, black on white. Kept apart from the app's own styles: thermal printers have no greys.
export type Format = 'THERMAL_58' | 'THERMAL_80' | 'A4';
export const FORMATS: Record<Format, string> = { THERMAL_80: '80 mm', THERMAL_58: '58 mm', A4: 'A4' };
export const asFormat = (v: unknown, fallback: Format): Format => (typeof v === 'string' && Object.hasOwn(FORMATS, v) ? (v as Format) : fallback);

// Paper width and the part a printer can really print on (58 mm rolls print 48 mm, 80 mm rolls print 72 mm).
export const PAPER = { THERMAL_58: { page: 58, side: 5 }, THERMAL_80: { page: 80, side: 4 } } as const;

const common = `
.pd{background:#fff;color:#000;font-family:'IBM Plex Sans','Nirmala UI',Arial,sans-serif;position:relative;font-variant-numeric:tabular-nums;margin:0 auto;overflow-wrap:anywhere}
.pd *{box-sizing:border-box}.pd table{width:100%;font-size:inherit;border-collapse:collapse}.pd p,.pd h1,.pd h2{margin:0}.pd .n{text-align:right;white-space:nowrap}.pd .pre{white-space:pre-line}
.pd .void{border:.6mm solid #000;font-weight:700;letter-spacing:1mm;text-align:center}
.pd .row{display:flex;justify-content:space-between;gap:2mm}.pd .row>:last-child{text-align:right;white-space:nowrap}.pd .big{font-weight:700}
.pd .row>:first-child{overflow-wrap:normal}.pd .row.words>:last-child{white-space:normal}.pd .taxes .n{padding-left:1mm!important}
.pd .logo{border-radius:4mm;width:auto;height:auto;object-fit:contain}.pd .caps{text-transform:uppercase;letter-spacing:.08em}
.pd .stamp{width:max-content;transform:rotate(-7deg);border:.7mm solid #C62828;border-radius:1.5mm;outline:.25mm solid #C62828;outline-offset:.5mm;color:#C62828;font-weight:700;letter-spacing:.14em;line-height:1.2;padding:.6mm 3mm .6mm 3.6mm}
.pd .thanks{text-align:center}.pd .thanks svg{width:5mm;height:5mm;display:block;margin:0 auto 1mm}.pd .thanks .big{letter-spacing:.12em;line-height:1.2}
.pd tr,.pd .keep{break-inside:avoid}.pd thead{display:table-header-group}
@media print{html,body{height:auto!important;background:#fff!important}}`;

export function printCss(f: Format) {
  if (f === 'A4') return `${common}
@page{size:A4;margin:12mm}
.pd{width:210mm;padding:12mm;font-size:9.5pt;line-height:1.4}
.pd .head{display:flex;justify-content:space-between;gap:8mm;padding-bottom:5mm;border-bottom:.6mm solid #9A6B35}.pd .shop{display:flex;gap:4mm}.pd .logo{max-height:32mm;max-width:50mm;align-self:flex-start}
.pd h1{font-size:18pt;font-weight:700;line-height:1.2;color:#493322}.pd h2{font-size:14pt;font-weight:600;line-height:1.2;text-align:right;color:#865A2B}.pd .meta{text-align:right}
.pd .two{display:grid;grid-template-columns:1fr 1fr;gap:8mm;padding:4mm 0}.pd .lab{font-size:8pt;font-weight:600}
.pd th{border-top:.3mm solid #493322;border-bottom:.3mm solid #493322;background:#FAF4EA;print-color-adjust:exact;padding:2mm 1mm;font-size:8pt;font-weight:600;text-align:left}.pd th.n{text-align:right}.pd td{padding:2mm 1mm;vertical-align:top;border-bottom:.15mm solid #999}
.pd .foot{display:grid;grid-template-columns:1fr 72mm;gap:8mm;padding-top:4mm}.pd .foot .row{padding:.6mm 0}.pd .total{border-top:.3mm solid #000;border-bottom:.3mm solid #000;font-size:14pt;padding:1.5mm 0!important;margin:1mm 0}
.pd .stamp{font-size:20pt;margin:6mm 6mm 3mm auto}.pd .thanks{margin-top:8mm}.pd .thanks svg{fill:#9A6B35}.pd .thanks .big{font-size:20pt;color:#493322}.pd .thanks p{font-size:11pt}
.pd .void{font-size:20pt;padding:2mm;margin:4mm 0}.pd .qr{width:30mm;height:30mm}.pd .sign{text-align:right;padding-top:18mm}.pd .taxes{margin-top:4mm}.pd .taxes td,.pd .taxes th{font-size:8pt;padding:.8mm 1mm}.pd .sec{margin-top:4mm}
@media print{.pd{width:auto;padding:0}}`;
  const p = PAPER[f], small = f === 'THERMAL_58';
  return `${common}
.pd{width:${p.page}mm;padding:5mm ${p.side}mm 6mm;font-size:${small ? 8 : 9}pt;line-height:1.3}
.pd .c{text-align:center}.pd .logo{display:block;margin:0 auto 2.5mm;max-height:${small ? 24 : 28}mm;max-width:46mm}
.pd h1{font-size:${small ? 12 : 16}pt;font-weight:700;line-height:1.2;margin-bottom:.8mm}.pd h2{font-size:${small ? 9 : 10.5}pt;font-weight:600;margin-top:2mm}.pd .cut{border-top:.35mm dashed #000;margin:2.2mm 0}
.pd .cols{display:grid;grid-template-columns:1fr ${small ? '8mm 15mm' : '11mm 19mm'};gap:1mm;font-weight:600}.pd .cols>:nth-child(n+2){text-align:right;white-space:nowrap}.pd .heads{font-size:${small ? 7 : 8}pt;font-weight:700;letter-spacing:.06em;margin-bottom:1mm}
.pd .stamped{position:relative;isolation:isolate}.pd .stamp{font-size:${small ? 20 : 28}pt;position:absolute;z-index:-1;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-14deg);opacity:.38} /* behind the text, so every figure stays readable */.pd .thanks{margin:3mm 0 1mm}.pd .thanks .big{font-size:${small ? 15 : 20}pt}.pd .thanks p{font-size:${small ? 9 : 11}pt}
.pd th{font-size:${small ? 6.5 : 7.5}pt;text-align:left;font-weight:600;padding:.3mm 0}.pd th.n{text-align:right}.pd .taxes td{font-size:${small ? 6.5 : 7.5}pt;padding:.3mm 0}.pd .sub{font-size:${small ? 7 : 8}pt}
.pd .item{padding:1mm 0}.pd .total{font-size:${small ? 13 : 17}pt;margin:1mm 0}.pd .void{font-size:13pt;padding:1mm;margin:2mm 0}.pd .qr{display:block;margin:2mm auto 1mm;width:32mm;height:32mm}
@media screen{.pd{--e:${p.page / (small ? 10 : 16)}mm;padding-top:6mm;padding-bottom:6mm;mask:radial-gradient(circle 1.7mm at 50% 0,#0000 97%,#000) 0 0/var(--e) 51% repeat-x,radial-gradient(circle 1.7mm at 50% 100%,#0000 97%,#000) 0 100%/var(--e) 51% repeat-x}} /* torn paper edge, never printed */
@media print{.pd .logo{filter:grayscale(1) contrast(1.15)}.pd .stamp{color:#000;border-color:#000;outline-color:#000}}`;
}

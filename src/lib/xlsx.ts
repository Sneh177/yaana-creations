// Excel download in the shop's colours (D-046): one sheet with a heading, notes and one or more tables, ready to read and to print.
// Written by hand because an .xlsx is only a zip of small XML files; no package needed. Text cells are inline strings, so nothing in them can run as a formula.
import { crc32, deflateRawSync } from 'node:zlib';
import { fmtDate, ymd } from './dates';
import { dbCost, plainPaise, plainQty, rupees } from './money';

export type XCell = string | number | Date | null | undefined;
export interface XRow { cells: Record<string, XCell>; strong?: boolean }
export interface XTable { title?: string; cols: { key: string; label: string; kind: 'text' | 'date' | 'money' | 'cost' | 'qty' | 'int' | 'rate' | 'margin' }[]; rows: XRow[]; foot: XRow[] }
export interface Sheet { shop: string; title: string; period: string; warnings?: string[]; notes?: string[]; tables: XTable[] }
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// ── Look. Colours as in globals.css ────────────────────────────
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const FORMATS = ['@', 'dd mmm yyyy', '[>=10000000]"₹"##\\,##\\,##\\,##0.00;[>=100000]"₹"##\\,##\\,##0.00;"₹"#,##0.00', '#,##0', '#,##0.###', '0.0%']; // money groups in lakh and crore
const [TEXT, DATE, MONEY, WHOLE, PART, PERCENT] = [0, 1, 2, 3, 4, 5];
const FONTS = [[11, '242424'], [18, 'FFFFFF', 1], [14, '6B4723', 1], [10, '6B6B73'], [11, 'FFFFFF', 1], [11, '242424', 1], [11, '8F5200', 1], [12, '6B4723', 1]] as const;
const FILLS = ['493322', '9A6B35', 'FAF4EA', 'F3E7D3', 'FDF2DF'];
const xf = (font: number, fill = 0, border = 0, fmt = 0, align = '') => `<xf numFmtId="${fmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"${align}/></xf>`;
const WRAP = ' wrapText="1"', RIGHT = ' horizontal="right" indent="1"', IN = ' horizontal="left" indent="1"';
const [SHOP, TITLE, PERIOD, NOTE, WARN, HEAD, HEAD_NUM, PART_TITLE, BODY] = [1, 2, 3, 4, 5, 6, 7, 8, 9]; // BODY: three looks (plain, striped, total) for each format
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="${FORMATS.length}">${FORMATS.map((f, i) => `<numFmt numFmtId="${170 + i}" formatCode="${esc(f)}"/>`).join('')}</numFmts>`
  + `<fonts count="${FONTS.length}">${FONTS.map(([size, colour, bold]) => `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="FF${colour}"/><name val="Calibri"/><family val="2"/></font>`).join('')}</fonts>`
  + `<fills count="${FILLS.length + 2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${FILLS.map((c) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`).join('')}</fills>`
  + '<borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFE8E4DD"/></bottom><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FF9A6B35"/></top><bottom style="thin"><color rgb="FF9A6B35"/></bottom><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + `<cellXfs count="${BODY + FORMATS.length * 3}">${[xf(0), xf(1, 2, 0, 0, IN), xf(2, 0, 0, 0, IN), xf(3, 0, 0, 0, IN), xf(3, 0, 0, 0, IN + WRAP), xf(6, 6, 0, 0, IN + WRAP), xf(4, 3, 0, 0, IN + WRAP), xf(4, 3, 0, 0, RIGHT + WRAP), xf(7, 0, 0, 0, IN),
    ...FORMATS.flatMap((_, f) => [[0, 0, 1], [0, 4, 1], [5, 5, 2]].map(([font, fill, border]) => xf(font!, fill, border, 170 + f, f === TEXT ? IN + WRAP : f === DATE ? IN : RIGHT)))].join('')}</cellXfs>`
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

// ── Cells ──────────────────────────────────────────────────────
const col = (i: number): string => (i >= 26 ? col(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const isNum = (k: string) => !['text', 'date', 'rate'].includes(k);
/** What Excel stores, which format it gets, and how wide it looks. Amounts go from whole paise to text, never through a fraction. */
function read(kind: XTable['cols'][number]['kind'], v: XCell, word: (s: string) => string): { num?: string; text?: string; fmt: number; wide: number } {
  if (v === null || v === undefined || v === '' || v === '—') return { fmt: isNum(kind) ? WHOLE : TEXT, wide: 0 };
  if (v instanceof Date) return { num: String(Date.parse(ymd(v)) / 86_400_000 + 25_569), fmt: DATE, wide: fmtDate(v).length };
  if (kind === 'margin') { const m = String(v).replace('−', '-').replace('%', ''); return { num: String(Number(m.replace('.', '')) / 1000), fmt: PERCENT, wide: 6 }; }
  if (typeof v === 'string') { const text = word(v); return { text, fmt: TEXT, wide: text.length }; }
  if (kind === 'money') return { num: plainPaise(v), fmt: MONEY, wide: rupees(v).length };
  if (kind === 'cost') { const num = dbCost(v); return { num, fmt: MONEY, wide: num.length }; }
  const num = kind === 'qty' ? plainQty(v) : String(v);
  return { num, fmt: num.includes('.') ? PART : WHOLE, wide: num.length + 1 };
}

export function toXlsx(sheet: Sheet, tr: (s: string) => string = (s) => s): Uint8Array<ArrayBuffer> {
  const n = Math.max(2, ...sheet.tables.map((t) => t.cols.length)), widths = Array<number>(n).fill(9), long = sheet.tables.some((t) => t.rows.length > 5000);
  const known = new Map<string, string>(), word = (s: string) => { if (long && /\d/.test(s)) return s; let w = known.get(s); if (w === undefined) known.set(s, (w = tr(s))); return w; }; // bill numbers of a long list are not worth looking up
  const tables = sheet.tables.map((t) => ({ ...t, rows: [...t.rows, ...t.foot].map((r, i) => ({ total: !!r.strong || i >= t.rows.length, cells: t.cols.map((c) => read(c.kind, r.cells[c.key], word)) })), count: t.rows.length }));
  for (const t of tables) t.cols.forEach((c, i) => { let w = Math.max(widths[i]!, Math.min(24, tr(c.label).length + 5)); for (const r of t.rows) w = Math.max(w, r.cells[i]!.wide + 3); widths[i] = Math.min(46, w); });
  const spare = 60 - widths.reduce((a, b) => a + b, 0); if (spare > 0) widths[0] = Math.min(46, widths[0]! + spare); // room for the heading
  const total = widths.reduce((a, b) => a + b, 0), last = col(n - 1), rows: string[] = [], merges: string[] = [];
  const text = (ref: string, s: number, v: string) => `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  const row = (height: number, cells: (at: number) => string) => { const at = rows.length + 1; rows.push(`<row r="${at}" ht="${height}" customHeight="1">${cells(at)}</row>`); return at; };
  const line = (s: number, v: string, height: number) => { const at = row(height, (r) => text(`A${r}`, s, v) + Array.from({ length: n - 1 }, (_, i) => `<c r="${col(i + 1)}${r}" s="${s}"/>`).join('')); merges.push(`A${at}:${last}${at}`); };
  const para = (s: number, v: string) => line(s, v, 16 * Math.ceil((v.length * 1.1) / total) + 4), gap = () => row(10, () => '');

  line(SHOP, sheet.shop, 36); line(TITLE, tr(sheet.title), 28); line(PERIOD, tr(sheet.period), 18);
  for (const w of sheet.warnings ?? []) para(WARN, tr(w));
  for (const w of sheet.notes ?? []) para(NOTE, tr(w));
  let head = 0, end = 0;
  for (const t of tables) {
    gap();
    if (t.title) line(PART_TITLE, tr(t.title), 24);
    head = row(26, (r) => t.cols.map((c, i) => text(`${col(i)}${r}`, isNum(c.kind) ? HEAD_NUM : HEAD, tr(c.label))).join(''));
    if (!t.rows.length) line(NOTE, tr('Nothing to show here.'), 24);
    t.rows.forEach((r, k) => {
      const at = row(20 * Math.max(1, ...r.cells.map((c, i) => (c.text ? Math.ceil((c.wide + 2) / widths[i]!) : 1))), (y) => r.cells.map((c, i) => {
        const ref = `${col(i)}${y}`, s = BODY + c.fmt * 3 + (r.total ? 2 : k % 2);
        return c.num !== undefined ? `<c r="${ref}" s="${s}"><v>${c.num}</v></c>` : c.text !== undefined ? text(ref, s, c.text) : `<c r="${ref}" s="${s}"/>`;
      }).join(''));
      if (k < t.count) end = at;
    });
  }
  const one = tables.length === 1 ? tables[0]! : null, name = tr(sheet.title).replace(/[[\]:*?/\\']/g, ' ').slice(0, 31), filter = !!one && one.count > 1 && !one.rows.slice(0, one.count).some((r) => r.total);
  const NS = 'http://schemas.openxmlformats.org', HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return zip({
    '[Content_Types].xml': `${HEADER}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${XLSX_TYPE}.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `${HEADER}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/_rels/workbook.xml.rels': `${HEADER}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/workbook.xml': `${HEADER}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="${esc(name)}" sheetId="1" r:id="rId1"/></sheets>${one ? `<definedNames>${filter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${esc(name)}'!$A$${head}:$${last}$${end}</definedName>` : ''}<definedName name="_xlnm.Print_Titles" localSheetId="0">'${esc(name)}'!$${head}:$${head}</definedName></definedNames>` : ''}</workbook>`,
    'xl/styles.xml': STYLES,
    'xl/worksheets/sheet1.xml': `${HEADER}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetPr><tabColor rgb="FF9A6B35"/><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0">${one ? `<pane ySplit="${head}" topLeftCell="A${head + 1}" activePane="bottomLeft" state="frozen"/>` : ''}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
      + `<sheetData>${rows.join('')}</sheetData>${filter ? `<autoFilter ref="A${head}:${last}${end}"/>` : ''}<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      + `<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${total > 95 ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;R&amp;P / &amp;N</oddFooter></headerFooter><ignoredErrors><ignoredError sqref="A1:${last}${rows.length}" numberStoredAsText="1"/></ignoredErrors></worksheet>`,
  });
}

function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
  const parts: Buffer[] = [], list: Buffer[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content), data = deflateRawSync(raw, { level: 3 }), path = Buffer.from(name), h = Buffer.alloc(26); // h: the fields both headers share
    h.writeUInt16LE(20, 0); h.writeUInt16LE(8, 4); h.writeUInt16LE(0x21, 8); h.writeUInt32LE(crc32(raw), 10); h.writeUInt32LE(data.length, 14); h.writeUInt32LE(raw.length, 18); h.writeUInt16LE(path.length, 22);
    const where = Buffer.alloc(14); where.writeUInt32LE(at, 10);
    list.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), h, where, path);
    parts.push(Buffer.from([0x50, 0x4b, 3, 4]), h, path, data); at += 30 + path.length + data.length;
  }
  const index = Buffer.concat(list), end = Buffer.alloc(22), count = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(index.length, 12); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, index, end]));
}

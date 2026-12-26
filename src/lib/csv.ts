// CSV that opens correctly in Excel (UTF-8 BOM). A cell starting with = + - @ would run as a formula, so it gets a leading apostrophe;
// plain numbers (like -12.50) are left alone.
const cell = (v: string) => { const s = /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v}` : v; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (rows: (string | number)[][]) => '\uFEFF' + rows.map((r) => r.map((c) => cell(String(c))).join(',')).join('\r\n') + '\r\n';

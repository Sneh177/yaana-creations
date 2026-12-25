// Yaana Creations — prototype engine shared by directions A, B and C.
// PROTOTYPE ONLY: sample data lives in the browser; nothing is saved. Money is held in integer paise, as in production.
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (n, c = '') => `<svg class="i ${c}" viewBox="0 0 24 24" aria-hidden="true">${(window.ICONS || {})[n] || ''}</svg>`;
  const hydrate = (root = document) => $$('i[data-icon]', root).forEach((el) => { el.outerHTML = icon(el.dataset.icon, el.className); });

  // ── Money & numbers (Indian format) ─────────────────────────────
  const nf2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nf0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
  const rs = (p) => (p < 0 ? '−' : '') + '₹' + nf2.format(Math.abs(p) / 100);
  const rs0 = (p) => (p < 0 ? '−' : '') + '₹' + nf0.format(Math.round(Math.abs(p) / 100));
  const short = (p) => { const r = p / 100; return r >= 1e7 ? '₹' + (r / 1e7).toFixed(1) + 'Cr' : r >= 1e5 ? '₹' + (r / 1e5).toFixed(1) + 'L' : r >= 1e3 ? '₹' + Math.round(r / 1e3) + 'k' : '₹' + Math.round(r); };
  const toPaise = (v) => { const n = Number(String(v).replace(/[₹,\s]/g, '')); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };

  // ── EAN-13 ──────────────────────────────────────────────────────
  const ean = (b12) => { let s = 0; for (let i = 0; i < 12; i++) s += +b12[i] * (i % 2 ? 3 : 1); return b12 + ((10 - (s % 10)) % 10); };
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const G = L.map((c) => [...c].map((b) => (b === '0' ? '1' : '0')).reverse().join(''));
  const R = L.map((c) => [...c].map((b) => (b === '0' ? '1' : '0')).join(''));
  const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  function barcodeSvg(code, w = 190, h = 64) {
    if (!/^\d{13}$/.test(code)) return '';
    const d = code.split('').map(Number);
    let bits = '101';
    for (let i = 1; i <= 6; i++) bits += (PAR[d[0]][i - 1] === 'L' ? L : G)[d[i]];
    bits += '01010';
    for (let i = 7; i <= 12; i++) bits += R[d[i]];
    bits += '101';
    const m = w / (bits.length + 14);
    let x = 7 * m, rects = '';
    for (let i = 0; i < bits.length; i++) {
      if (bits[i] === '1') { const guard = i < 3 || (i >= 45 && i < 50) || i >= 92; rects += `<rect x="${(x + i * m).toFixed(2)}" y="0" width="${m.toFixed(2)}" height="${guard ? h - 6 : h - 14}"/>`; }
    }
    return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Barcode ${code}"><g fill="#000">${rects}</g><text x="${w / 2}" y="${h - 1}" text-anchor="middle" font-family="IBM Plex Mono,Consolas,monospace" font-size="10" fill="#000">${code}</text></svg>`;
  }

  // ── Sample data (clearly labelled demo data) ───────────────────
  let storeSeq = 41;
  const nextStoreCode = () => ean('2000000' + String(storeSeq++).padStart(5, '0'));
  const P = (id, name, cat, unit, price, cost, gst, stock, low, code, sku) => ({ id, name, cat, unit, price: price * 100, cost: cost * 100, gst, stock, low, code, sku });
  const products = [
    P(1, 'Basmati Rice 5 kg', 'Grocery', 'PCS', 649, 540, 5, 42, 10, ean('890123450001'), 'GR-RICE-5'),
    P(2, 'Toor Dal 1 kg', 'Grocery', 'PCS', 168, 142, 5, 6, 10, ean('890123450002'), 'GR-TOOR-1'),
    P(3, 'Sunflower Oil 1 L', 'Grocery', 'PCS', 155, 131, 5, 58, 12, ean('890123450003'), 'GR-OIL-1'),
    P(4, 'Sugar 1 kg', 'Grocery', 'PCS', 48, 41, 5, 120, 20, ean('890123450004'), 'GR-SUG-1'),
    P(5, 'Green Tea, 25 bags', 'Grocery', 'PCS', 245, 190, 5, 0, 6, ean('890123450005'), 'GR-TEA-25'),
    P(6, 'Bath Soap, pack of 4', 'Personal care', 'PCS', 180, 132, 18, 34, 10, ean('890123450006'), 'PC-SOAP-4'),
    P(7, 'Herbal Shampoo 340 ml', 'Personal care', 'PCS', 299, 228, 18, 21, 8, ean('890123450007'), 'PC-SHAM-340'),
    P(8, 'Toothpaste 150 g', 'Personal care', 'PCS', 110, 84, 18, 64, 15, ean('890123450008'), 'PC-TP-150'),
    P(9, 'Dishwash Liquid 750 ml', 'Household', 'PCS', 199, 152, 18, 8, 10, ean('890123450009'), 'HH-DW-750'),
    P(10, 'Steel Water Bottle 1 L', 'Household', 'PCS', 449, 290, 18, 15, 5, ean('890123450010'), 'HH-BTL-1'),
    P(11, 'Ceramic Coffee Mug', 'Household', 'PCS', 249, 140, 18, 27, 6, nextStoreCode(), 'HH-MUG-01'),
    P(12, 'Notebook A5, pack of 6', 'Stationery', 'PCS', 210, 160, 0, 50, 10, ean('890123450012'), 'ST-NB-A5'),
    P(13, 'Ball Pens, pack of 10', 'Stationery', 'PCS', 100, 70, 18, 75, 15, ean('890123450013'), 'ST-PEN-10'),
    P(14, 'LED Bulb 9 W', 'Electricals', 'PCS', 99, 62, 18, 90, 20, ean('890123450014'), 'EL-LED-9'),
    P(15, 'Extension Board, 4 socket', 'Electricals', 'PCS', 549, 395, 18, 3, 5, ean('890123450015'), 'EL-EXT-4'),
    P(16, 'USB-C Charging Cable 1 m', 'Electricals', 'PCS', 299, 150, 18, 40, 8, ean('890123450016'), 'EL-USBC-1'),
    P(17, 'Cotton Bath Towel', 'Clothing', 'PCS', 399, 260, 5, 18, 5, nextStoreCode(), 'CL-TWL-01'),
    P(18, 'Cotton Kurti, Blue, M', 'Clothing', 'PCS', 899, 560, 5, 9, 4, nextStoreCode(), 'CL-KRT-BL-M'),
    P(19, 'Kids T-shirt, Size 6', 'Clothing', 'PCS', 349, 210, 5, 22, 6, nextStoreCode(), 'CL-KTS-6'),
    P(20, 'Agarbatti Sandal 100 g', 'Pooja', 'PCS', 60, 41, 5, 140, 25, ean('890123450020'), 'PJ-AGB-100'),
    P(21, 'Biscuits, family pack', 'Grocery', 'PCS', 50, 42, 5, 200, 30, ean('890123450021'), 'GR-BIS-FP'),
    P(22, 'Instant Noodles, pack of 4', 'Grocery', 'PCS', 56, 46, 5, 96, 20, ean('890123450022'), 'GR-NDL-4'),
    P(23, 'Glass Food Container 750 ml', 'Household', 'PCS', 329, 210, 18, 12, 4, nextStoreCode(), 'HH-GLC-750'),
    P(24, 'Paper Napkins, 100', 'Household', 'PCS', 70, 48, 18, 4, 10, ean('890123450024'), 'HH-NAP-100'),
  ];
  const categories = [...new Set(products.map((p) => p.cat))];
  const customers = [
    { id: 1, name: 'Ramesh Patel', phone: '98250 41120', balance: 245000 },
    { id: 2, name: 'Shreeji Traders', phone: '97277 30815', gstin: '24ABCPS1234F1Z5', balance: 1860000 },
    { id: 3, name: 'Anita Desai', phone: '99099 52741', balance: 0 },
    { id: 4, name: 'Meera Shah', phone: '90330 11846', balance: 72000 },
    { id: 5, name: 'Kiran Joshi', phone: '98989 60432', balance: 0 },
  ];
  let invSeq = 148;
  const recent = [
    ['INV/26-27/0147', '11:42', 'Walk-in', 'UPI', 128600, 'Paid'],
    ['INV/26-27/0146', '11:37', 'Ramesh Patel', 'Credit', 245000, 'Unpaid'],
    ['INV/26-27/0145', '11:30', 'Walk-in', 'Cash', 35000, 'Paid'],
    ['INV/26-27/0144', '11:18', 'Shreeji Traders', 'Bank', 1460000, 'Partly paid'],
    ['INV/26-27/0143', '11:02', 'Walk-in', 'Cash', 89800, 'Paid'],
    ['INV/26-27/0142', '10:51', 'Meera Shah', 'Cash + UPI', 214900, 'Paid'],
    ['INV/26-27/0141', '10:40', 'Walk-in', 'Card', 54900, 'Cancelled'],
  ].map(([no, time, who, mode, amt, status]) => ({ no, time, who, mode, amt, status }));
  const statusBadge = (s) => `<span class="badge ${{ Paid: 'b-ok', Unpaid: 'b-err', 'Partly paid': 'b-warn', Cancelled: 'b-muted' }[s] || 'b-muted'}">${s}</span>`;
  const stockStatus = (p) => (p.stock <= 0 ? ['Out of stock', 'b-err'] : p.stock <= p.low ? ['Low stock', 'b-warn'] : ['In stock', 'b-ok']);

  // Dashboard figures per range (paise). Balances do not depend on range.
  const balances = { receivable: 3845000, payable: 5420000, cash: 2638000, bank: 18492000 };
  const ranges = {
    today: { label: 'Today', salesEx: 4148000, cogs: 2956000, sales: 4864000, bills: 62, purchases: 2230000, expenses: 315000, gross: 1192000, net: 877000, prev: 4496000, prevLabel: 'vs yesterday' },
    '7d': { label: 'Last 7 days', salesEx: 25390000, cogs: 18280000, sales: 29618000, bills: 381, purchases: 14260000, expenses: 1840000, gross: 7110000, net: 5270000, prev: 27940000, prevLabel: 'vs previous 7 days' },
    month: { label: 'This month', salesEx: 87900000, cogs: 63520000, sales: 102450000, bills: 1308, purchases: 61200000, expenses: 6320000, gross: 24380000, net: 18060000, prev: 96730000, prevLabel: 'vs same days last month' },
  };
  const seeded = (i) => { const x = Math.sin(i * 9301 + 49297) * 233280; return x - Math.floor(x); };
  const series = {
    today: ['9', '10', '11', '12', '1', '2', '3', '4', '5', '6', '7', '8', '9'].map((h, i) => ({ label: h + (i < 3 ? ' am' : i === 3 ? ' pm' : ' pm'), value: i > 2 ? 0 : [212000, 486000, 731000][i] })),
    '7d': ['19 Dec', '20 Dec', '21 Dec', '22 Dec', '23 Dec', '24 Dec', '25 Dec'].map((d, i) => ({ label: d, value: [3920000, 4110000, 5260000, 3780000, 4020000, 3664000, 4864000][i] })),
    month: Array.from({ length: 25 }, (_, i) => ({ label: `${i + 1} Dec`, value: Math.round((3200000 + seeded(i) * 1800000 + ((i + 1) % 7 === 0 ? 900000 : 0)) / 100) * 100 })),
  };
  // Today: shop opened at 9 am, it is now about 11:45 am — later hours are still empty (shown as such, not as zero sales).
  series.today = series.today.map((d, i) => ({ ...d, value: i < 3 ? d.value : null, label: d.label.replace(' am', '').replace(' pm', '') + (i < 3 ? 'am' : 'pm') }));
  { const t = series.today; t[0].value = 1140000; t[1].value = 1964000; t[2].value = 1760000; }

  // ── UI helpers ─────────────────────────────────────────────────
  let toastBox;
  function toast(msg, kind = 'ok', action) {
    if (!toastBox) { toastBox = document.createElement('div'); toastBox.className = 'toasts'; toastBox.setAttribute('role', 'status'); toastBox.setAttribute('aria-live', 'polite'); document.body.append(toastBox); }
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.innerHTML = icon({ ok: 'checkCircle', err: 'alert', warn: 'alert', info: 'info' }[kind] || 'info') + `<div style="flex:1">${msg}</div>` + (action ? `<button class="btn btn-sm btn-ghost">${action.label}</button>` : '');
    if (action) el.querySelector('button').onclick = () => { action.run(); el.remove(); };
    toastBox.append(el);
    setTimeout(() => el.remove(), action ? 6000 : 3500);
  }
  function overlay(html, { kind = 'modal', onClose } = {}) {
    const scrim = document.createElement('div'); scrim.className = 'scrim';
    const box = document.createElement('div'); box.className = kind; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    box.innerHTML = html; hydrate(box);
    const prev = document.activeElement;
    const close = () => { scrim.remove(); box.remove(); document.removeEventListener('keydown', onKey, true); onClose && onClose(); prev && prev.focus && prev.focus(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); box.dispatchEvent(new CustomEvent('request-close')); } };
    box.addEventListener('request-close', () => (box.beforeClose ? box.beforeClose(close) : close()));
    scrim.onclick = () => box.dispatchEvent(new CustomEvent('request-close'));
    $$('[data-close]', box).forEach((b) => (b.onclick = () => box.dispatchEvent(new CustomEvent('request-close'))));
    document.addEventListener('keydown', onKey, true);
    document.body.append(scrim, box);
    setTimeout(() => { const f = $('[autofocus], input, select, button.btn-primary', box); f && f.focus(); }, 20);
    return { box, close };
  }
  function popover(anchor, html, width = 320) {
    $$('.popover').forEach((p) => p.close && p.close());
    const el = document.createElement('div'); el.className = 'popover'; el.style.width = width + 'px'; el.innerHTML = html; hydrate(el);
    document.body.append(el);
    const r = anchor.getBoundingClientRect();
    let left = Math.min(r.left, innerWidth - width - 12), top = r.bottom + 6;
    if (top + el.offsetHeight > innerHeight - 12) top = Math.max(12, r.top - el.offsetHeight - 6);
    el.style.left = Math.max(12, left) + 'px'; el.style.top = top + scrollY + 'px';
    const off = (e) => { if (!el.contains(e.target) && e.target !== anchor) el.close(); };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); el.close(); anchor.focus && anchor.focus(); } };
    el.close = () => { el.remove(); document.removeEventListener('mousedown', off, true); document.removeEventListener('keydown', key, true); };
    setTimeout(() => { document.addEventListener('mousedown', off, true); document.addEventListener('keydown', key, true); const f = $('input', el); f && f.focus(); }, 0);
    return el;
  }

  // ── Bar chart (one series; brand colour; hover tooltip; table view) ──
  function barChart(el, data, { height = 190, fmt = rs0 } = {}) {
    const w = Math.max(260, el.clientWidth), h = height, padL = 44, padB = 22, padT = 8;
    const vals = data.map((d) => d.value || 0), max = Math.max(...vals, 1);
    const step = Math.pow(10, Math.floor(Math.log10(max / 100))) * 100; // paise
    const nice = [1, 2, 2.5, 5, 10].map((m) => m * step).find((s) => (max / s) <= 4) || step * 10;
    const top = Math.ceil(max / nice) * nice, plotW = w - padL - 6, plotH = h - padB - padT;
    const band = plotW / data.length, bw = Math.max(4, Math.min(28, band - Math.max(2, band * 0.32)));
    const y = (v) => padT + plotH - (v / top) * plotH;
    let grid = '', bars = '', labels = '';
    for (let v = 0; v <= top; v += nice) grid += `<line x1="${padL}" x2="${w - 6}" y1="${y(v)}" y2="${y(v)}" stroke="${v ? '#EEEBE4' : '#CFC8BC'}"/><text x="${padL - 8}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#6B6B73">${short(v)}</text>`;
    const every = Math.ceil(data.length / 9);
    data.forEach((d, i) => {
      const cx = padL + band * i + band / 2, x = cx - bw / 2;
      if (d.value) {
        const bh = Math.max(2, (d.value / top) * plotH), yy = padT + plotH - bh, r = Math.min(4, bw / 2, bh);
        bars += `<path data-i="${i}" d="M${x},${padT + plotH}V${yy + r}Q${x},${yy} ${x + r},${yy}H${x + bw - r}Q${x + bw},${yy} ${x + bw},${yy + r}V${padT + plotH}Z" fill="#9A6B35"/>`;
      }
      bars += `<rect data-i="${i}" x="${padL + band * i}" y="${padT}" width="${band}" height="${plotH}" fill="transparent"/>`;
      if (i % every === 0 || i === data.length - 1) labels += `<text x="${cx}" y="${h - 6}" text-anchor="middle" font-size="11" fill="#6B6B73">${esc(d.label)}</text>`;
    });
    el.innerHTML = `<div style="position:relative"><svg width="${w}" height="${h}" role="img" aria-label="Sales chart">${grid}${bars}${labels}</svg><div class="chart-tip" hidden style="position:absolute;pointer-events:none;background:#242424;color:#fff;font-size:12px;padding:5px 8px;border-radius:4px;white-space:nowrap"></div></div>
      <details class="chart-table"><summary style="font-size:12px;color:var(--ink-2);cursor:pointer;margin-top:4px">View as table</summary><table class="table" style="margin-top:6px"><thead><tr><th>Period</th><th class="num">Sales</th></tr></thead><tbody>${data.map((d) => `<tr><td>${esc(d.label)}</td><td class="num">${d.value == null ? '—' : fmt(d.value)}</td></tr>`).join('')}</tbody></table></details>`;
    const svg = $('svg', el), tip = $('.chart-tip', el);
    svg.addEventListener('mousemove', (e) => {
      const i = e.target.dataset && e.target.dataset.i; $$('path[data-i]', svg).forEach((p) => p.setAttribute('fill', p.dataset.i === i ? '#6B4723' : '#9A6B35'));
      if (i == null) { tip.hidden = true; return; }
      const d = data[i]; tip.hidden = false; tip.innerHTML = `<b>${esc(d.label)}</b> · ${d.value == null ? 'not yet' : fmt(d.value)}`;
      const bx = padL + band * i + band / 2; tip.style.left = Math.min(w - tip.offsetWidth - 4, Math.max(0, bx - tip.offsetWidth / 2)) + 'px'; tip.style.top = Math.max(0, y(d.value || 0) - 34) + 'px';
    });
    svg.addEventListener('mouseleave', () => { tip.hidden = true; $$('path[data-i]', svg).forEach((p) => p.setAttribute('fill', '#9A6B35')); });
  }

  // ── Bill maths (same rules as docs: inclusive prices, per-line tax, round-off line) ──
  function totals(cart) {
    const ls = cart.lines.map((l) => ({ l, gross: l.p.price * l.qty - l.disc }));
    const sum = ls.reduce((a, x) => a + x.gross, 0);
    const bd = Math.min(cart.billDisc, sum);
    let alloc = 0;
    ls.forEach((x, i) => {
      const share = i === ls.length - 1 ? bd - alloc : Math.round((bd * x.gross) / (sum || 1));
      alloc += share; x.net = x.gross - share;
      const r = cart.gst ? x.l.p.gst : 0;
      x.taxable = r ? Math.round((x.net * 100) / (100 + r)) : x.net; x.tax = x.net - x.taxable; x.cgst = Math.round(x.tax / 2); x.sgst = x.tax - x.cgst;
    });
    const total = sum - bd, payable = Math.round(total / 100) * 100;
    const add = (k) => ls.reduce((a, x) => a + x[k], 0);
    return { ls, items: ls.length, qty: cart.lines.reduce((a, l) => a + l.qty, 0), subtotal: cart.lines.reduce((a, l) => a + l.p.price * l.qty, 0), itemDisc: cart.lines.reduce((a, l) => a + l.disc, 0), billDisc: bd, taxable: add('taxable'), cgst: add('cgst'), sgst: add('sgst'), total, roundOff: payable - total, payable };
  }

  // ── Product drawer (add / edit) ────────────────────────────────
  function productDrawer(existing, { barcode = '', onSave } = {}) {
    const p = existing || { name: '', cat: '', unit: 'PCS', price: '', cost: '', gst: 5, stock: '', low: 5, code: barcode, sku: '', hsn: '' };
    const val = (v) => (v === '' || v == null ? '' : v);
    const { box, close } = overlay(`
      <header><h2>${existing ? 'Edit product' : 'Add product'}</h2><button class="btn btn-ghost btn-icon" data-close aria-label="Close"><i data-icon="x"></i></button></header>
      <form class="body" novalidate>
        <label class="field"><span>Product name</span><input class="input" name="name" value="${esc(val(p.name))}" placeholder="e.g. Basmati Rice 5 kg" autofocus></label>
        <div class="grid-2">
          <label class="field"><span>Category <span class="opt">(optional)</span></span><input class="input" name="cat" list="cat-list" value="${esc(val(p.cat))}" placeholder="Choose or type"><datalist id="cat-list">${categories.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></label>
          <label class="field"><span>Unit</span><select class="select" name="unit">${['PCS', 'KG', 'LTR', 'MTR', 'BOX', 'PACK'].map((u) => `<option${u === p.unit ? ' selected' : ''}>${u}</option>`).join('')}</select></label>
        </div>
        <div class="field"><span>Barcode</span><div style="display:flex;gap:8px"><input class="input" name="code" value="${esc(val(p.code))}" placeholder="Scan or type the barcode on the pack" inputmode="numeric"><button type="button" class="btn" data-gen>${icon('barcode', 'i-sm')}Generate</button></div><span class="hint">No barcode on the item? Generate one and print labels.</span></div>
        <label class="field"><span>SKU / item code <span class="opt">(optional)</span></span><input class="input" name="sku" value="${esc(val(p.sku))}"></label>
        <div class="grid-2">
          <label class="field"><span>Purchase price</span><input class="input num" name="cost" value="${p.cost === '' ? '' : (p.cost / 100).toFixed(2)}" inputmode="decimal" placeholder="0.00"></label>
          <label class="field"><span>Selling price</span><input class="input num" name="price" value="${p.price === '' ? '' : (p.price / 100).toFixed(2)}" inputmode="decimal" placeholder="0.00"><span class="hint">Includes GST</span></label>
        </div>
        <div class="grid-2">
          <label class="field"><span>GST rate</span><select class="select" name="gst">${[0, 3, 5, 18, 40].map((r) => `<option value="${r}"${r === p.gst ? ' selected' : ''}>${r}%</option>`).join('')}</select></label>
          <label class="field"><span>HSN code <span class="opt">(optional)</span></span><input class="input" name="hsn" value="${esc(val(p.hsn))}" inputmode="numeric"></label>
        </div>
        <div class="margin-hint hint" style="font-size:12px;color:var(--ink-2)"></div>
        <div class="grid-2">
          <label class="field"><span>${existing ? 'Current stock' : 'Opening stock'}</span><input class="input num" name="stock" value="${esc(val(p.stock))}" inputmode="decimal" placeholder="0" ${existing ? 'disabled title="Change stock with a stock adjustment"' : ''}>${existing ? '<span class="hint">Use Stock → Adjust to change</span>' : ''}</label>
          <label class="field"><span>Low-stock alert at</span><input class="input num" name="low" value="${esc(val(p.low))}" inputmode="decimal"></label>
        </div>
      </form>
      <footer>${existing ? '' : '<button class="btn" data-again>Save and add another</button>'}<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-save>${existing ? 'Save changes' : 'Save product'}</button></footer>`, { kind: 'drawer' });
    const f = $('form', box);
    let dirty = false; f.addEventListener('input', () => { dirty = true; margin(); });
    box.beforeClose = (done) => { if (!dirty) return done(); confirmDialog('Discard this product?', 'What you typed will be lost.', 'Discard', done, true); };
    $('[data-gen]', box).onclick = () => { f.code.value = nextStoreCode(); dirty = true; clearErr(f.code); };
    function margin() {
      const c = toPaise(f.cost.value), s = toPaise(f.price.value), r = +f.gst.value;
      const net = Math.round((s * 100) / (100 + r));
      $('.margin-hint', box).textContent = s > 0 && c >= 0 ? `Profit per item before expenses: ${rs(net - c)} (${c ? Math.round(((net - c) / c) * 100) : 0}% on cost, GST excluded)` : '';
    }
    margin();
    function clearErr(inp) { inp.classList.remove('is-error'); const n = inp.parentElement.querySelector('.error-text') || inp.closest('.field').querySelector('.error-text'); n && n.remove(); }
    function err(inp, msg) { inp.classList.add('is-error'); const fld = inp.closest('.field'); if (!fld.querySelector('.error-text')) fld.insertAdjacentHTML('beforeend', `<span class="error-text">${icon('alert', 'i-sm')}${msg}</span>`); }
    f.addEventListener('input', (e) => e.target.classList.contains('is-error') && clearErr(e.target));
    function save(again) {
      $$('.is-error', f).forEach(clearErr);
      let ok = true, first;
      const fail = (inp, m) => { err(inp, m); ok = false; first = first || inp; };
      if (!f.name.value.trim()) fail(f.name, 'Enter the product name');
      const price = toPaise(f.price.value); if (!(price > 0)) fail(f.price, 'Enter a selling price above ₹0');
      const cost = f.cost.value ? toPaise(f.cost.value) : 0; if (Number.isNaN(cost) || cost < 0) fail(f.cost, 'Enter a valid price');
      const code = f.code.value.trim();
      if (code && !/^\d{8,14}$/.test(code)) fail(f.code, 'Barcode should be 8–14 digits');
      const dup = code && products.find((x) => x.code === code && x !== existing); if (dup) fail(f.code, `Already used by “${esc(dup.name)}”`);
      if (!ok) { first.focus(); return; }
      const data = { name: f.name.value.trim(), cat: f.cat.value.trim() || 'Uncategorised', unit: f.unit.value, price, cost, gst: +f.gst.value, low: +f.low.value || 0, code, sku: f.sku.value.trim(), hsn: f.hsn.value.trim() };
      let saved;
      if (existing) { Object.assign(existing, data); saved = existing; } else { saved = { id: Date.now(), stock: +f.stock.value || 0, ...data }; products.unshift(saved); if (!categories.includes(data.cat)) categories.push(data.cat); }
      toast(existing ? `Saved changes to <b>${esc(saved.name)}</b>` : `Added <b>${esc(saved.name)}</b>`);
      dirty = false; onSave && onSave(saved);
      if (again) { f.reset(); f.code.value = ''; f.name.focus(); margin(); } else close();
    }
    $('[data-save]', box).onclick = () => save(false);
    const ag = $('[data-again]', box); if (ag) ag.onclick = () => save(true);
    f.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); save(false); } });
  }
  function confirmDialog(title, text, yes, onYes, danger) {
    const { box, close } = overlay(`<header><h2>${title}</h2></header><div class="body"><p style="margin:0;color:var(--ink-2)">${text}</p></div><footer><button class="btn" data-close>Keep editing</button><button class="btn ${danger ? 'btn-primary" style="background:var(--err);border-color:var(--err)' : 'btn-primary'}" data-yes>${yes}</button></footer>`);
    $('[data-yes]', box).onclick = () => { close(); onYes(); };
  }

  // ── Labels preview ─────────────────────────────────────────────
  function labelsDialog(list) {
    const { box } = overlay(`<header><h2>Print barcode labels</h2><button class="btn btn-ghost btn-icon" data-close aria-label="Close"><i data-icon="x"></i></button></header>
      <div class="body"><label class="field"><span>Label layout</span><select class="select" data-layout><option>A4 sticker sheet · 65 per page</option><option>A4 sticker sheet · 24 per page</option><option>Thermal roll · 50 × 25 mm</option><option>Thermal roll · 38 × 25 mm</option></select></label>
      <table class="table"><thead><tr><th>Product</th><th class="num">Labels</th></tr></thead><tbody>${list.map((p) => `<tr><td>${esc(p.name)}</td><td class="num"><input class="input num" style="width:70px;height:30px;text-align:right" value="${Math.max(1, p.stock)}"></td></tr>`).join('')}</tbody></table>
      <div style="border:1px solid var(--line);border-radius:6px;padding:10px;display:flex;justify-content:center;background:var(--surface-2)"><div style="background:#fff;width:200px;padding:6px 6px 2px;border:1px solid #ddd;text-align:center;font-size:11px"><div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(list[0].name)}</div>${barcodeSvg(list[0].code, 186, 52)}<div style="font-weight:700;font-size:12px">MRP ${rs0(list[0].price)}</div></div></div><span class="demo-note">Preview of the first label. Printing opens the browser print dialog.</span></div>
      <footer><button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-close>${icon('print', 'i-sm')}Print labels</button></footer>`);
    return box;
  }

  // ── POS ─────────────────────────────────────────────────────────
  function mountPos(root, opt = {}) {
    const q = (k) => $(`[data-pos="${k}"]`, root);
    const cart = { lines: [], gst: true, billDisc: 0, customer: null };
    const held = [];
    let sel = -1, state = 'bill', failNext = false, results = [], hi = 0, last = null, pay = { mode: 'cash', received: '', split: false, rows: [] };
    const search = q('search'), resBox = q('results');

    function find(code) { return products.find((p) => p.code === code || (p.sku && p.sku.toLowerCase() === code.toLowerCase())); }
    function add(p, { scanned } = {}) {
      if (state === 'done') reset();
      let i = cart.lines.findIndex((l) => l.p === p);
      if (i >= 0) cart.lines[i].qty++; else { cart.lines.push({ p, qty: 1, disc: 0 }); i = cart.lines.length - 1; }
      sel = i; last = { i, at: Date.now() }; notice(''); closeResults(); search.value = '';
      const inCart = cart.lines[i].qty;
      if (p.stock - inCart < 0) notice(`<b>${esc(p.name)}</b> shows ${p.stock <= 0 ? 'no stock' : `only ${p.stock} in stock`}. Added anyway — please check the shelf and adjust stock later.`, 'warn');
      render();
      if (scanned) beep(880);
    }
    let ac; function beep(f) { try { ac = ac || new AudioContext(); const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f; g.gain.value = 0.04; o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.07); } catch (e) { /* audio optional */ } }
    function notice(html, kind = 'info', actions = '') {
      const n = q('notice'); if (!n) return;
      if (!html) { n.hidden = true; n.innerHTML = ''; return; }
      n.hidden = false; n.className = `pos-notice ${kind}`;
      n.innerHTML = icon(kind === 'err' ? 'alert' : kind === 'warn' ? 'alert' : 'info') + `<div style="flex:1">${html}</div>${actions}<button class="btn btn-sm btn-ghost btn-icon" data-x aria-label="Dismiss">${icon('x', 'i-sm')}</button>`;
      $('[data-x]', n).onclick = () => { notice(''); search.focus(); };
    }
    function unknown(code) {
      beep(220);
      notice(`No product has barcode <b class="num">${esc(code)}</b>.`, 'err', `<button class="btn btn-sm" data-new>${icon('plus', 'i-sm')}Add as new product</button>`);
      $('[data-new]', q('notice')).onclick = () => productDrawer(null, { barcode: code, onSave: (p) => { add(p); search.focus(); } });
      search.select();
    }
    function onEnter() {
      const v = search.value.trim();
      if (!v) { if (cart.lines.length) goPay(); return; }
      if (results.length && resBox && !resBox.hidden) return add(results[hi]);
      const p = find(v); if (p) return add(p, { scanned: true });
      if (/^\d{8,14}$/.test(v)) return unknown(v);
      showResults(v); if (!results.length) notice(`Nothing matches “${esc(v)}”. Try part of the name, the SKU or the barcode.`, 'info');
    }
    function showResults(v) {
      const t = v.toLowerCase();
      results = v ? products.filter((p) => p.name.toLowerCase().includes(t) || p.code.includes(t) || (p.sku || '').toLowerCase().includes(t)).slice(0, 8) : [];
      hi = 0;
      if (!resBox) return;
      if (!results.length) return closeResults();
      resBox.hidden = false;
      resBox.innerHTML = results.map((p, i) => { const [s, c] = stockStatus(p); return `<button type="button" class="pr${i === hi ? ' hi' : ''}" data-i="${i}" role="option" aria-selected="${i === hi}"><span class="pr-name">${esc(p.name)}<small class="num">${p.code} · ${esc(p.sku || '')}</small></span><span class="badge ${c}">${p.stock <= 0 ? s : p.stock + ' left'}</span><span class="pr-price num">${rs(p.price)}</span></button>`; }).join('');
      $$('.pr', resBox).forEach((b) => (b.onmousedown = (e) => { e.preventDefault(); add(results[+b.dataset.i]); }));
    }
    function closeResults() { results = []; if (resBox) { resBox.hidden = true; resBox.innerHTML = ''; } }
    function moveHi(d) { if (!results.length) return false; hi = (hi + d + results.length) % results.length; $$('.pr', resBox).forEach((b, i) => { b.classList.toggle('hi', i === hi); b.setAttribute('aria-selected', i === hi); if (i === hi) b.scrollIntoView({ block: 'nearest' }); }); return true; }

    search.addEventListener('input', () => { notice(''); const v = search.value.trim(); if (/^\d+$/.test(v)) return closeResults(); showResults(v); });
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); onEnter(); }
      else if (e.key === 'ArrowDown') { if (!moveHi(1) && cart.lines.length) { e.preventDefault(); selLine(Math.min(cart.lines.length - 1, sel + 1)); } else e.preventDefault(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (!moveHi(-1) && cart.lines.length) selLine(Math.max(0, sel - 1)); }
      else if (e.key === 'Escape') { if (search.value) { search.value = ''; closeResults(); notice(''); } }
      else if (!search.value && (e.key === '+' || e.key === '=')) { e.preventDefault(); bump(1); }
      else if (!search.value && e.key === '-') { e.preventDefault(); bump(-1); }
      else if (!search.value && e.key === 'Delete') { e.preventDefault(); remove(sel); }
    });
    search.addEventListener('blur', () => setTimeout(closeResults, 120));
    function selLine(i) { sel = i; render(); }
    function bump(d) { const l = cart.lines[sel]; if (!l) return; l.qty = Math.max(1, l.qty + d); render(); }
    function remove(i) {
      const l = cart.lines[i]; if (!l) return;
      cart.lines.splice(i, 1); sel = Math.min(sel, cart.lines.length - 1); render();
      toast(`Removed <b>${esc(l.p.name)}</b>`, 'info', { label: 'Undo', run: () => { cart.lines.splice(i, 0, l); sel = i; render(); } });
      search.focus();
    }

    function renderLines(t) {
      const box = q('lines');
      if (!cart.lines.length) {
        box.innerHTML = `<div class="pos-empty">${icon('pos', 'i-lg')}<div><b>Scan a barcode to start the bill</b><span>Or type a product name, SKU or code and press Enter.</span></div>${held.length ? `<button class="btn btn-sm" data-resume>${icon('clock', 'i-sm')}${held.length} held bill${held.length > 1 ? 's' : ''} — resume</button>` : ''}</div>`;
        const rb = $('[data-resume]', box); if (rb) rb.onclick = (e) => heldMenu(e.currentTarget);
        return;
      }
      box.innerHTML = `<div class="pl pl-head" aria-hidden="true"><span class="pl-n">#</span><span>Item</span><span class="c">Qty</span><span class="num pl-rate">Rate</span><span class="num pl-disc">Disc.</span><span class="num">Amount</span><span class="pl-x"></span></div>` + t.ls.map((x, i) => {
        const l = x.l, short = l.p.stock - l.qty < 0, flash = last && last.i === i && Date.now() - last.at < 400;
        return `<div class="pl${i === sel ? ' sel' : ''}${flash ? ' flash' : ''}" data-i="${i}">
          <span class="pl-n num">${i + 1}</span>
          <span class="pl-item"><b>${esc(l.p.name)}</b><small class="num">${l.p.code}${cart.gst ? ` · GST ${l.p.gst}%` : ''}${short ? ` · <em class="warn">${l.p.stock <= 0 ? 'out of stock' : 'only ' + l.p.stock + ' in stock'}</em>` : ''}</small></span>
          <span class="pl-qty"><button class="qb" data-q="-1" aria-label="Decrease quantity" tabindex="-1">${icon('minus', 'i-sm')}</button><input class="qi num" value="${l.qty}" inputmode="decimal" aria-label="Quantity of ${esc(l.p.name)}"><button class="qb" data-q="1" aria-label="Increase quantity" tabindex="-1">${icon('plus', 'i-sm')}</button></span>
          <span class="pl-rate num">${rs(l.p.price)}</span>
          <span class="pl-disc num"><button class="db" title="Item discount">${l.disc ? '−' + rs(l.disc) : '<span class="muted">add</span>'}</button></span>
          <span class="pl-amt num">${rs(x.gross)}</span>
          <span class="pl-x"><button class="xb" aria-label="Remove ${esc(l.p.name)}" title="Remove (Del)">${icon('trash', 'i-sm')}</button></span>
        </div>`;
      }).join('');
      $$('.pl[data-i]', box).forEach((row) => {
        const i = +row.dataset.i, l = cart.lines[i];
        row.onclick = (e) => { if (!e.target.closest('button,input')) { sel = i; render(); search.focus(); } };
        $$('.qb', row).forEach((b) => (b.onclick = () => { sel = i; l.qty = Math.max(1, l.qty + +b.dataset.q); render(); }));
        const qi = $('.qi', row);
        qi.onfocus = () => { qi.select(); };
        qi.onchange = () => { const n = Math.round(Number(qi.value) * 1000) / 1000; if (n > 0) l.qty = n; render(); search.focus(); };
        qi.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); qi.blur(); } };
        $('.xb', row).onclick = () => remove(i);
        $('.db', row).onclick = (e) => discountPop(e.currentTarget, l.disc, (v) => { l.disc = Math.min(v, l.p.price * l.qty); render(); }, l.p.price * l.qty, `Discount on ${l.p.name}`);
      });
      const s = $('.pl.sel', box); s && s.scrollIntoView({ block: 'nearest' });
    }
    function renderSummary(t) {
      const s = q('summary'); if (!s) return;
      const row = (k, v, cls = '') => `<div class="sr ${cls}"><span>${k}</span><span class="num">${v}</span></div>`;
      s.innerHTML = row(`Items <span class="muted">(${t.items} · qty ${t.qty})</span>`, rs(t.subtotal)) +
        (t.itemDisc ? row('Item discounts', '−' + rs(t.itemDisc)) : '') +
        row(`<button class="linkbtn" data-bd>Bill discount <kbd>F8</kbd></button>`, t.billDisc ? '−' + rs(t.billDisc) : '—') +
        (cart.gst ? row('Taxable value', rs(t.taxable), 'muted') + row('CGST', rs(t.cgst), 'muted') + row('SGST', rs(t.sgst), 'muted') : row('Bill of supply', 'no GST', 'muted')) +
        row('Round off', (t.roundOff > 0 ? '+' : '') + rs(t.roundOff), 'muted');
      $('[data-bd]', s).onclick = (e) => billDiscount(e.currentTarget);
      const pa = q('payable'); if (pa) pa.innerHTML = `<span class="pay-label">${opt.payLabel || 'Total payable'}</span><span class="pay-amt num">${rs(t.payable)}</span>`;
    }
    function renderMeta() {
      const c = q('customer');
      if (c) c.innerHTML = cart.customer ? `${icon('user', 'i-sm')}<span><b>${esc(cart.customer.name)}</b><small>${cart.customer.gstin ? 'GSTIN ' + cart.customer.gstin : cart.customer.phone}${cart.customer.balance ? ' · owes ' + rs0(cart.customer.balance) : ''}</small></span><kbd>F4</kbd>` : `${icon('user', 'i-sm')}<span><b>Walk-in customer</b><small>Add customer for credit or GST bill</small></span><kbd>F4</kbd>`;
      const g = q('gst');
      if (g) { g.innerHTML = `<span class="seg${cart.gst ? ' on' : ''}">GST invoice</span><span class="seg${cart.gst ? '' : ' on'}">Non-GST</span>`; g.setAttribute('aria-pressed', cart.gst); g.title = 'Switch bill type (F9)'; }
      const h = q('held'); if (h) { h.innerHTML = `${icon('clock', 'i-sm')}Held <span class="count">${held.length}</span> <kbd>F7</kbd>`; h.classList.toggle('has', held.length > 0); }
      const n = q('count'); if (n) n.textContent = cart.lines.length ? `${cart.lines.length} item${cart.lines.length > 1 ? 's' : ''}` : 'New bill';
    }
    function renderPay(t) {
      const box = q('pay'); if (!box) return;
      if (state === 'done') {
        box.innerHTML = `<div class="pay-done"><div class="pd-head">${icon('checkCircle', 'i-lg')}<div><b>Bill saved · ${done.no}</b><span class="num">${rs(done.payable)} · ${done.how}${done.change ? ` · Give change <b>${rs(done.change)}</b>` : ''}</span></div></div>
          <div class="pd-actions"><button class="btn" data-a="print">${icon('print', 'i-sm')}Print <kbd>P</kbd></button><button class="btn" data-a="pdf">${icon('download', 'i-sm')}PDF <kbd>D</kbd></button><button class="btn" data-a="wa">${icon('share', 'i-sm')}WhatsApp <kbd>W</kbd></button></div>
          <button class="btn btn-primary btn-lg pd-new" data-a="new">${icon('plus', 'i-sm')}New bill <kbd>Enter</kbd></button><span class="demo-note">Auto-print is on: the receipt went to the printer.</span></div>`;
        $$('[data-a]', box).forEach((b) => (b.onclick = () => doneAction(b.dataset.a)));
        return;
      }
      const dis = !cart.lines.length || state === 'saving';
      const modes = [['cash', 'Cash', '1'], ['upi', 'UPI', '2'], ['card', 'Card', '3'], ['credit', 'Credit', '4']];
      const recv = toPaise(pay.received || 0), change = pay.mode === 'cash' && recv > t.payable ? recv - t.payable : 0;
      const quick = t.payable ? [t.payable, Math.ceil(t.payable / 10000) * 10000, Math.ceil(t.payable / 50000) * 50000, Math.ceil(t.payable / 200000) * 200000].filter((v, i, a) => a.indexOf(v) === i).slice(0, 4) : [];
      box.innerHTML = `
        <div class="modes" role="radiogroup" aria-label="Payment mode">${modes.map(([k, n, key]) => `<button type="button" role="radio" aria-checked="${pay.mode === k && !pay.split}" class="mode${pay.mode === k && !pay.split ? ' on' : ''}" data-m="${k}" ${dis ? 'disabled' : ''}>${icon(k, 'i-sm')}<span>${n}</span><kbd>${key}</kbd></button>`).join('')}</div>
        ${pay.split ? splitRows(t) : pay.mode === 'cash' ? `<div class="cash"><label class="field"><span>Cash received</span><input class="input num" data-recv value="${esc(pay.received)}" placeholder="${(t.payable / 100).toFixed(2)}" inputmode="decimal" ${dis ? 'disabled' : ''}></label><div class="quick">${quick.map((v) => `<button type="button" class="btn btn-sm" data-qa="${v}" ${dis ? 'disabled' : ''}>${rs0(v)}</button>`).join('')}</div><div class="change num">${change ? `Change to return <b>${rs(change)}</b>` : '&nbsp;'}</div></div>` : pay.mode === 'credit' ? `<div class="pay-hint">${cart.customer ? `Adds <b>${rs(t.payable)}</b> to ${esc(cart.customer.name)}'s balance.` : `${icon('info', 'i-sm')} Choose a customer first (<kbd>F4</kbd>) — credit needs a name.`}</div>` : `<div class="pay-hint">Collect ${rs(t.payable)} by ${pay.mode === 'upi' ? 'UPI (QR is printed on the receipt)' : 'card on your card machine'}, then finish.</div>`}
        <button type="button" class="linkbtn split-link" data-split ${dis ? 'disabled' : ''}>${icon('split', 'i-sm')}${pay.split ? 'Single payment' : 'Split payment'}</button>
        <div class="pay-err" data-pay-err hidden></div>
        <div class="pay-actions"><button type="button" class="btn" data-hold ${!cart.lines.length || state === 'saving' ? 'disabled' : ''}>${icon('pause', 'i-sm')}Hold <kbd>F6</kbd></button><button type="button" class="btn btn-primary btn-lg finish" data-finish ${dis ? 'disabled' : ''} aria-busy="${state === 'saving'}">${state === 'saving' ? '<span class="spin"></span>Saving bill…' : `${icon('check', 'i-sm')}Finish & print <kbd>F12</kbd>`}</button></div>`;
      $$('[data-m]', box).forEach((b) => (b.onclick = () => { pay.mode = b.dataset.m; pay.split = false; render(); if (pay.mode === 'cash') $('[data-recv]', box) && $('[data-recv]', q('pay')).focus(); }));
      const r = $('[data-recv]', box);
      if (r) { r.oninput = () => { pay.received = r.value; const c = toPaise(r.value) - t.payable; $('.change', box).innerHTML = c > 0 ? `Change to return <b>${rs(c)}</b>` : '&nbsp;'; }; r.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(); } }; }
      $$('[data-qa]', box).forEach((b) => (b.onclick = () => { pay.received = (b.dataset.qa / 100).toFixed(2); render(); }));
      $('[data-split]', box).onclick = () => { pay.split = !pay.split; if (pay.split) pay.rows = [{ mode: 'cash', amount: '' }, { mode: 'upi', amount: '' }]; render(); };
      $('[data-hold]', box).onclick = hold;
      $('[data-finish]', box).onclick = finish;
      $$('[data-row]', box).forEach((rowEl) => { const i = +rowEl.dataset.row; $('select', rowEl).onchange = (e) => (pay.rows[i].mode = e.target.value); $('input', rowEl).oninput = (e) => { pay.rows[i].amount = e.target.value; const left = t.payable - pay.rows.reduce((a, x) => a + (toPaise(x.amount) || 0), 0); $('.split-left', box).innerHTML = left > 0 ? `Remaining <b>${rs(left)}</b>` : left < 0 ? `<span class="warn">Over by ${rs(-left)}</span>` : 'Fully paid'; }; });
      if (payErr) showPayErr(payErr);
    }
    function splitRows(t) {
      const left = t.payable - pay.rows.reduce((a, x) => a + (toPaise(x.amount) || 0), 0);
      return `<div class="split">${pay.rows.map((r, i) => `<div class="split-row" data-row="${i}"><select class="select">${['cash', 'upi', 'card', 'credit'].map((m) => `<option value="${m}"${m === r.mode ? ' selected' : ''}>${m === 'upi' ? 'UPI' : m[0].toUpperCase() + m.slice(1)}</option>`).join('')}</select><input class="input num" value="${esc(r.amount)}" placeholder="0.00" inputmode="decimal" aria-label="Amount"></div>`).join('')}<div class="split-left num">${left > 0 ? `Remaining <b>${rs(left)}</b>` : 'Fully paid'}</div></div>`;
    }
    let payErr = '';
    function showPayErr(m) { payErr = m; const e = $('[data-pay-err]', q('pay')); if (e) { e.hidden = !m; e.innerHTML = m ? icon('alert', 'i-sm') + `<span>${m}</span>` : ''; } }
    function render() {
      const t = totals(cart);
      renderLines(t); renderSummary(t); renderMeta(); renderPay(t);
      root.dataset.posState = state; root.classList.toggle('pos-has-items', cart.lines.length > 0);
      return t;
    }
    function goPay() { if (!cart.lines.length) return; const r = $('[data-recv]', q('pay')); (r || $('[data-finish]', q('pay'))).focus(); }
    let done = null;
    function finish() {
      if (state === 'saving' || !cart.lines.length) return; // double-submit guard (server also uses clientRequestId)
      const t = totals(cart);
      payErr = '';
      let how, change = 0;
      if (pay.split) {
        const sum = pay.rows.reduce((a, x) => a + (toPaise(x.amount) || 0), 0);
        if (sum !== t.payable) return showPayErr(`Split amounts add up to ${rs(sum)} — they must equal ${rs(t.payable)}.`);
        if (pay.rows.some((r) => r.mode === 'credit') && !cart.customer) return showPayErr('Choose a customer (F4) for the credit part.');
        how = pay.rows.filter((r) => toPaise(r.amount)).map((r) => r.mode.toUpperCase()).join(' + ');
      } else if (pay.mode === 'credit') {
        if (!cart.customer) { showPayErr('Credit needs a customer. Press F4 to choose one.'); return customerMenu(q('customer') || search); }
        how = 'Credit';
      } else if (pay.mode === 'cash') {
        const recv = pay.received ? toPaise(pay.received) : t.payable;
        if (Number.isNaN(recv)) return showPayErr('Enter the cash received as a number, e.g. 500.');
        if (recv < t.payable) return showPayErr(`Received ${rs(recv)} is less than ${rs(t.payable)}. Use Split payment for the rest, or choose Credit.`);
        change = recv - t.payable; how = 'Cash';
      } else how = pay.mode === 'upi' ? 'UPI' : 'Card';
      state = 'saving'; render();
      setTimeout(() => {
        if (failNext) { failNext = false; state = 'bill'; render(); showPayErr('Could not save the bill — the connection dropped. Nothing was saved and the bill is still here. Press F12 to try again.'); toast('Bill not saved. Try again.', 'err'); return; }
        cart.lines.forEach((l) => (l.p.stock -= l.qty));
        done = { no: `INV/26-27/${String(invSeq++).padStart(4, '0')}`, payable: t.payable, how, change, t, lines: cart.lines.map((l) => ({ ...l })), customer: cart.customer, gst: cart.gst };
        recent.unshift({ no: done.no, time: new Date().toTimeString().slice(0, 5), who: cart.customer ? cart.customer.name : 'Walk-in', mode: how, amt: t.payable, status: how === 'Credit' ? 'Unpaid' : 'Paid' });
        state = 'done'; render(); toast(`Saved <b>${done.no}</b> · ${rs(t.payable)}`);
        $('[data-a="new"]', q('pay')).focus();
      }, 700);
    }
    function reset() { cart.lines = []; cart.billDisc = 0; cart.customer = null; cart.gst = true; sel = -1; state = 'bill'; pay = { mode: 'cash', received: '', split: false, rows: [] }; payErr = ''; notice(''); render(); search.focus(); }
    function doneAction(a) {
      if (a === 'new') return reset();
      if (a === 'print') return receipt(done);
      if (a === 'pdf') return toast(`Downloaded <b>${done.no.replace(/\//g, '-')}.pdf</b> (A4)`);
      if (a === 'wa') return whatsapp(done);
    }
    function hold() {
      if (!cart.lines.length) return;
      const t = totals(cart);
      held.push({ lines: cart.lines, customer: cart.customer, gst: cart.gst, billDisc: cart.billDisc, at: new Date().toTimeString().slice(0, 5), total: t.payable });
      cart.lines = []; cart.customer = null; cart.billDisc = 0; sel = -1; render(); toast(`Bill held · ${rs(t.payable)}. Press <kbd>F7</kbd> to resume.`, 'info'); search.focus();
    }
    function heldMenu(anchor) {
      if (!held.length) return toast('No held bills.', 'info');
      const pop = popover(anchor, `<div style="padding:10px 12px;border-bottom:1px solid var(--line);font-weight:600">Held bills</div>${held.map((h, i) => `<div class="menu-row"><button class="menu-item" data-r="${i}"><span><b>${h.customer ? esc(h.customer.name) : 'Walk-in'}</b><small>${h.lines.length} item${h.lines.length > 1 ? 's' : ''} · held at ${h.at}</small></span><span class="num">${rs(h.total)}</span></button><button class="btn btn-sm btn-ghost btn-icon" data-d="${i}" aria-label="Discard held bill">${icon('trash', 'i-sm')}</button></div>`).join('')}`, 340);
      $$('[data-r]', pop).forEach((b) => (b.onclick = () => { const h = held.splice(+b.dataset.r, 1)[0]; if (cart.lines.length) hold(); Object.assign(cart, { lines: h.lines, customer: h.customer, gst: h.gst, billDisc: h.billDisc }); sel = 0; pop.close(); render(); toast('Bill resumed', 'info'); search.focus(); }));
      $$('[data-d]', pop).forEach((b) => (b.onclick = () => { pop.close(); confirmDialog('Discard held bill?', 'The held bill will be removed. Nothing was saved from it.', 'Discard', () => { held.splice(+b.dataset.d, 1); render(); }, true); }));
    }
    function customerMenu(anchor) {
      const pop = popover(anchor, `<div style="padding:10px"><div class="input-group">${icon('search', 'i-sm')}<input class="input" placeholder="Name or phone number"></div></div><div class="cust-list" style="max-height:260px;overflow:auto"></div><div style="padding:8px 10px;border-top:1px solid var(--line);display:flex;gap:8px"><button class="btn btn-sm" data-walk>Walk-in</button><button class="btn btn-sm" data-addc>${icon('plus', 'i-sm')}New customer</button></div>`, 340);
      const inp = $('input', pop), list = $('.cust-list', pop);
      let ci = 0, shown = customers;
      const draw = () => { list.innerHTML = shown.map((c, i) => `<button class="menu-item${i === ci ? ' hi' : ''}" data-c="${c.id}"><span><b>${esc(c.name)}</b><small>${c.phone}${c.gstin ? ' · GSTIN' : ''}</small></span><span class="num ${c.balance ? 'warn' : 'muted'}">${c.balance ? 'owes ' + rs0(c.balance) : ''}</span></button>`).join('') || '<div style="padding:12px;color:var(--ink-2)">No match. Add as a new customer.</div>'; $$('[data-c]', list).forEach((b) => (b.onclick = () => pick(customers.find((c) => c.id === +b.dataset.c)))); };
      const pick = (c) => { cart.customer = c; pop.close(); payErr = ''; render(); search.focus(); };
      inp.oninput = () => { const t = inp.value.toLowerCase().replace(/\s/g, ''); shown = customers.filter((c) => c.name.toLowerCase().includes(inp.value.toLowerCase()) || c.phone.replace(/\s/g, '').includes(t)); ci = 0; draw(); };
      inp.onkeydown = (e) => { if (e.key === 'ArrowDown') { ci = Math.min(shown.length - 1, ci + 1); draw(); e.preventDefault(); } if (e.key === 'ArrowUp') { ci = Math.max(0, ci - 1); draw(); e.preventDefault(); } if (e.key === 'Enter' && shown[ci]) { e.preventDefault(); pick(shown[ci]); } };
      $('[data-walk]', pop).onclick = () => pick(null);
      $('[data-addc]', pop).onclick = () => { pop.innerHTML = `<form style="padding:12px;display:grid;gap:10px"><b>New customer</b><label class="field"><span>Name</span><input class="input" name="n" value="${esc(inp.value)}"></label><label class="field"><span>Mobile number</span><input class="input" name="p" inputmode="tel"></label><label class="field"><span>GSTIN <span class="opt">(optional)</span></span><input class="input" name="g"></label><div style="display:flex;gap:8px;justify-content:flex-end"><button type="submit" class="btn btn-primary btn-sm">Add customer</button></div></form>`; const f = $('form', pop); f.n.focus(); f.onsubmit = (e) => { e.preventDefault(); if (!f.n.value.trim()) return f.n.focus(); const c = { id: Date.now(), name: f.n.value.trim(), phone: f.p.value.trim(), gstin: f.g.value.trim() || undefined, balance: 0 }; customers.unshift(c); toast(`Added customer <b>${esc(c.name)}</b>`); pick(c); }; };
      draw();
    }
    function discountPop(anchor, current, apply, base, title) {
      const pop = popover(anchor, `<form style="padding:12px;display:grid;gap:10px"><b>${esc(title)}</b><div style="display:flex;gap:6px"><input class="input num" name="v" value="${current ? (current / 100).toFixed(2) : ''}" placeholder="0" inputmode="decimal"><select class="select" name="t" style="width:90px"><option value="amt">₹</option><option value="pct">%</option></select></div><span class="hint" style="font-size:12px;color:var(--ink-2)">On ${rs(base)}. Enter 0 to remove.</span><div style="display:flex;gap:8px;justify-content:flex-end"><button type="submit" class="btn btn-primary btn-sm">Apply</button></div></form>`, 260);
      const f = $('form', pop); f.v.select();
      f.onsubmit = (e) => { e.preventDefault(); const n = Number(f.v.value || 0); if (!(n >= 0)) return f.v.focus(); const v = f.t.value === 'pct' ? Math.round((base * Math.min(n, 100)) / 100) : Math.round(n * 100); apply(Math.min(v, base)); pop.close(); search.focus(); };
    }
    function billDiscount(anchor) { if (!cart.lines.length) return; const t = totals(cart); discountPop(anchor || search, cart.billDiscount || cart.billDisc, (v) => { cart.billDisc = v; render(); }, t.subtotal - t.itemDisc, 'Bill discount'); }
    function receipt(d) {
      const t = d.t;
      overlay(`<header><h2>Receipt preview · 80 mm</h2><button class="btn btn-ghost btn-icon" data-close aria-label="Close"><i data-icon="x"></i></button></header><div class="body" style="background:var(--surface-2)"><div class="receipt">
        <div class="c"><b style="font-size:13px">SHREE GANESH GENERAL STORE</b><br>Station Road, Anand, Gujarat 388001<br>Ph 98250 00000 · GSTIN 24AAAAA0000A1Z5</div><hr>
        <div class="c"><b>${d.gst ? 'TAX INVOICE' : 'BILL OF SUPPLY'}</b></div><div>No: ${d.no}<span style="float:right">25-12-2026 ${new Date().toTimeString().slice(0, 5)}</span></div><div>Customer: ${d.customer ? esc(d.customer.name) : 'Walk-in'}</div><hr>
        <table>${t.ls.map((x) => `<tr><td colspan="3">${esc(x.l.p.name)}</td></tr><tr><td>${x.l.qty} × ${nf2.format(x.l.p.price / 100)}${x.l.disc ? ' −' + nf2.format(x.l.disc / 100) : ''}</td><td>${d.gst ? x.l.p.gst + '%' : ''}</td><td class="r">${nf2.format(x.gross / 100)}</td></tr>`).join('')}</table><hr>
        <table><tr><td>Items ${t.items} · Qty ${t.qty}</td><td class="r">${nf2.format(t.subtotal / 100)}</td></tr>${t.itemDisc + t.billDisc ? `<tr><td>Discount</td><td class="r">−${nf2.format((t.itemDisc + t.billDisc) / 100)}</td></tr>` : ''}${d.gst ? `<tr><td>Taxable</td><td class="r">${nf2.format(t.taxable / 100)}</td></tr><tr><td>CGST</td><td class="r">${nf2.format(t.cgst / 100)}</td></tr><tr><td>SGST</td><td class="r">${nf2.format(t.sgst / 100)}</td></tr>` : ''}<tr><td>Round off</td><td class="r">${nf2.format(t.roundOff / 100)}</td></tr><tr class="big"><td>TOTAL</td><td class="r">₹${nf2.format(t.payable / 100)}</td></tr><tr><td>Paid by ${d.how}</td><td class="r"></td></tr>${d.change ? `<tr><td>Change</td><td class="r">${nf2.format(d.change / 100)}</td></tr>` : ''}</table><hr>
        <div class="c">Thank you! Visit again.<br>Goods once sold can be exchanged within 7 days with bill.</div></div></div>
        <footer><button class="btn" data-close>Close</button><button class="btn btn-primary" onclick="window.print()">${icon('print', 'i-sm')}Print</button></footer>`);
    }
    function whatsapp(d) {
      const phone = d.customer ? d.customer.phone : '';
      const { box, close } = overlay(`<header><h2>Share bill on WhatsApp</h2><button class="btn btn-ghost btn-icon" data-close aria-label="Close"><i data-icon="x"></i></button></header>
        <div class="body"><label class="field"><span>Customer's WhatsApp number</span><div style="display:flex;gap:6px"><span class="input" style="width:58px;display:flex;align-items:center;background:var(--surface-2)">+91</span><input class="input num" value="${esc(phone)}" inputmode="tel" placeholder="98250 00000" autofocus></div></label>
        <div class="field"><span>Message</span><div style="padding:10px;border:1px solid var(--line);border-radius:6px;background:var(--surface-2);font-size:13px">Thank you for shopping at Shree Ganesh General Store. Bill ${d.no} for ${rs(d.payable)}. View or download: yaana.app/s/7Kq2…</div></div>
        <span class="demo-note">On a phone, the PDF itself is shared from the share menu. On a computer, WhatsApp opens with this message.</span></div>
        <footer><button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-go>${icon('share', 'i-sm')}Open WhatsApp</button></footer>`);
      $('[data-go]', box).onclick = () => { const n = $('input', box).value.replace(/\D/g, ''); if (n.length !== 10) { $('input', box).classList.add('is-error'); return $('input', box).focus(); } close(); toast('WhatsApp would open with the message (prototype).', 'info'); };
    }
    function shortcuts() {
      const k = [['Scan or type, then Enter', 'Add item'], ['F2 or /', 'Go to search'], ['↑ ↓', 'Choose item in bill'], ['+  −', 'Change quantity'], ['Del', 'Remove item'], ['F4', 'Customer'], ['F8', 'Bill discount'], ['F9', 'GST / non-GST'], ['F6 · F7', 'Hold · resume bill'], ['1 2 3 4', 'Cash · UPI · Card · Credit (search empty)'], ['F12 or Enter on empty search', 'Finish & print'], ['P · D · W', 'Print · PDF · WhatsApp (after saving)']];
      overlay(`<header><h2>Keyboard shortcuts</h2><button class="btn btn-ghost btn-icon" data-close aria-label="Close"><i data-icon="x"></i></button></header><div class="body"><table class="table">${k.map(([a, b]) => `<tr><td><kbd>${a}</kbd></td><td>${b}</td></tr>`).join('')}</table></div>`);
    }

    // POS-wide keys (only while POS is the visible screen)
    document.addEventListener('keydown', (e) => {
      if (!root.offsetParent || document.querySelector('.modal,.drawer')) return;
      const inField = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement !== search;
      const k = e.key;
      if (state === 'done' && !inField && !e.ctrlKey && !e.altKey) {
        const m = { p: 'print', d: 'pdf', w: 'wa', n: 'new', Enter: 'new' }[k.length === 1 ? k.toLowerCase() : k];
        if (m && !(k === 'Enter' && document.activeElement.closest('[data-a]') && document.activeElement.dataset.a !== 'new')) { e.preventDefault(); return doneAction(m); }
        if (k.length === 1 && /[0-9a-z]/i.test(k)) { reset(); search.focus(); return; }
      }
      if (k === 'F2' || (k === '/' && !inField && document.activeElement !== search)) { e.preventDefault(); search.focus(); search.select(); return; }
      if (k === 'F4') { e.preventDefault(); return customerMenu(q('customer') || search); }
      if (k === 'F6') { e.preventDefault(); return hold(); }
      if (k === 'F7') { e.preventDefault(); return heldMenu(q('held') || search); }
      if (k === 'F8') { e.preventDefault(); return billDiscount(q('summary') ? $('[data-bd]', q('summary')) : search); }
      if (k === 'F9') { e.preventDefault(); cart.gst = !cart.gst; render(); return toast(cart.gst ? 'GST invoice' : 'Non-GST bill (bill of supply)', 'info'); }
      if (k === 'F12' || (k === 'Enter' && e.ctrlKey)) { e.preventDefault(); return finish(); }
      if (document.activeElement === search && !search.value && /^[1-4]$/.test(k) && cart.lines.length && state === 'bill') { e.preventDefault(); pay.mode = ['cash', 'upi', 'card', 'credit'][+k - 1]; pay.split = false; render(); if (pay.mode === 'cash') $('[data-recv]', q('pay')).focus(); return; }
      if (!inField && document.activeElement !== search && k.length === 1 && /[\w]/.test(k) && !e.ctrlKey && !e.altKey && !e.metaKey) { search.focus(); }
    });
    const g = q('gst'); if (g) g.onclick = () => { cart.gst = !cart.gst; render(); };
    const c = q('customer'); if (c) c.onclick = (e) => customerMenu(e.currentTarget);
    const h = q('held'); if (h) h.onclick = (e) => heldMenu(e.currentTarget);
    $$('[data-pos-act="shortcuts"]', root).forEach((b) => (b.onclick = shortcuts));
    $$('[data-pos-act="camera"]', root).forEach((b) => (b.onclick = () => toast('Camera scanning opens the phone/laptop camera (needs permission). Prototype only.', 'info')));
    render();

    // Prototype panel: simulated scans
    return {
      scan(code) { if (state === 'done') reset(); search.focus(); search.value = code; onEnter(); },
      failNext() { failNext = true; toast('The next “Finish” will fail, to show the error state.', 'warn'); },
      focus() { search.focus(); },
      demoFill() { reset(); [1, 6, 11].forEach((id) => add(products.find((p) => p.id === id))); add(products.find((p) => p.id === 1)); },
    };
  }

  // ── Dashboard ──────────────────────────────────────────────────
  function mountDashboard(root) {
    let range = 'today';
    function draw() {
      const r = ranges[range];
      const set = (k, v) => $$(`[data-kpi="${k}"]`, root).forEach((el) => (el.textContent = v));
      set('sales', rs0(r.sales)); set('bills', `${nf0.format(r.bills)} bills · avg ${rs0(r.sales / r.bills)}`); set('purchases', rs0(r.purchases)); set('expenses', rs0(r.expenses));
      set('gross', rs0(r.gross)); set('net', rs0(r.net)); set('margin', `${((r.gross / r.salesEx) * 100).toFixed(1)}% margin`); set('salesEx', rs0(r.salesEx)); set('cogs', '−' + rs0(r.cogs));
      set('receivable', rs0(balances.receivable)); set('payable', rs0(balances.payable)); set('cash', rs0(balances.cash)); set('bank', rs0(balances.bank));
      set('range', r.label); set('netNote', `after ${rs0(r.expenses)} expenses`);
      const d = ((r.sales - r.prev) / r.prev) * 100;
      $$('[data-kpi="delta"]', root).forEach((el) => { el.className = `delta ${d >= 0 ? 'up' : 'down'}`; el.innerHTML = `${icon(d >= 0 ? 'up' : 'down', 'i-sm')}${Math.abs(d).toFixed(1)}% <span>${r.prevLabel}</span>`; });
      $$('[data-range]', root).forEach((b) => { b.classList.toggle('on', b.dataset.range === range); b.setAttribute('aria-pressed', b.dataset.range === range); });
      $$('[data-chart="sales"]', root).forEach((el) => barChart(el, series[range]));
      $$('[data-chart-title]', root).forEach((el) => (el.textContent = { today: 'Sales by hour, today', '7d': 'Sales by day, last 7 days', month: 'Sales by day, this month' }[range]));
      const low = products.filter((p) => p.stock <= p.low).sort((a, b) => a.stock - b.stock);
      $$('[data-rows="low"]', root).forEach((tb) => (tb.innerHTML = low.slice(0, +tb.dataset.max || 6).map((p) => { const [s, c] = stockStatus(p); return `<tr><td>${esc(p.name)}</td><td class="num">${p.stock} <span class="muted">/ ${p.low}</span></td><td><span class="badge ${c}">${s}</span></td></tr>`; }).join('')));
      $$('[data-kpi="lowCount"]', root).forEach((el) => (el.textContent = low.length));
      $$('[data-rows="recent"]', root).forEach((tb) => (tb.innerHTML = recent.slice(0, +tb.dataset.max || 6).map((v) => `<tr><td class="tnum"><b style="font-weight:600">${v.no}</b><div class="muted">${v.time}</div></td><td>${esc(v.who)}<div class="muted">${v.mode}</div></td><td class="num">${rs(v.amt)}</td><td>${statusBadge(v.status)}</td></tr>`).join('')));
    }
    $$('[data-range]', root).forEach((b) => (b.onclick = () => { range = b.dataset.range; draw(); }));
    $$('[data-range-custom]', root).forEach((b) => (b.onclick = () => toast('A calendar opens here to pick any dates (prototype).', 'info')));
    let t; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => root.offsetParent && draw(), 150); });
    return { draw };
  }

  // ── Products list ──────────────────────────────────────────────
  function mountProducts(root, { pageSize = 10 } = {}) {
    const q = (k) => $(`[data-p="${k}"]`, root);
    const st = { q: '', cat: '', status: '', page: 0, sel: new Set(), loaded: false, flash: null };
    function list() {
      const t = st.q.toLowerCase();
      return products.filter((p) => (!t || p.name.toLowerCase().includes(t) || p.code.includes(t) || (p.sku || '').toLowerCase().includes(t)) && (!st.cat || p.cat === st.cat) && (!st.status || stockStatus(p)[0] === st.status));
    }
    function draw() {
      const rows = q('rows');
      if (!st.loaded) { rows.innerHTML = Array.from({ length: 6 }, () => `<tr>${'<td><div class="skeleton" style="width:80%"></div></td>'.repeat(rows.closest('table').querySelectorAll('thead th').length)}</tr>`).join(''); return; }
      const all = list(), pages = Math.max(1, Math.ceil(all.length / pageSize)); st.page = Math.min(st.page, pages - 1);
      const view = all.slice(st.page * pageSize, st.page * pageSize + pageSize);
      const cols = rows.closest('table').querySelectorAll('thead th').length;
      rows.innerHTML = view.length ? view.map((p) => { const [s, c] = stockStatus(p); return `<tr class="${st.flash === p.id ? 'flash' : ''}">
        <td class="ck"><input type="checkbox" data-sel="${p.id}" ${st.sel.has(p.id) ? 'checked' : ''} aria-label="Select ${esc(p.name)}"></td>
        <td><b class="pname">${esc(p.name)}</b><div class="muted">${esc(p.cat)}</div></td>
        <td class="num code">${p.code}<div class="muted">${esc(p.sku || '—')}</div></td>
        <td class="num">${rs(p.cost)}</td><td class="num"><b>${rs(p.price)}</b></td><td class="num">${p.gst}%</td>
        <td class="num">${p.stock} <span class="muted">${p.unit.toLowerCase()}</span></td><td><span class="badge ${c}">${s}</span></td>
        <td class="acts"><button class="btn btn-sm btn-ghost btn-icon" data-edit="${p.id}" aria-label="Edit ${esc(p.name)}" title="Edit">${icon('edit', 'i-sm')}</button><button class="btn btn-sm btn-ghost btn-icon" data-label="${p.id}" aria-label="Print labels for ${esc(p.name)}" title="Print labels">${icon('tag', 'i-sm')}</button></td></tr>`; }).join('')
        : `<tr><td colspan="${cols}"><div class="empty">${icon('search', 'i-lg')}<b>No products match${st.q ? ` “${esc(st.q)}”` : ' these filters'}</b><span>Check the spelling, or clear the filters.</span><div style="display:flex;gap:8px;justify-content:center"><button class="btn btn-sm" data-clear>Clear filters</button><button class="btn btn-sm btn-primary" data-addfrom>${icon('plus', 'i-sm')}Add “${esc(st.q || 'new product')}”</button></div></div></td></tr>`;
      const from = all.length ? st.page * pageSize + 1 : 0, to = Math.min(all.length, (st.page + 1) * pageSize);
      const pg = q('pager'); if (pg) pg.innerHTML = `<span class="muted">${from}–${to} of ${all.length}</span><button class="btn btn-sm btn-icon" data-pg="-1" ${st.page === 0 ? 'disabled' : ''} aria-label="Previous page">${icon('chevronLeft', 'i-sm')}</button><button class="btn btn-sm btn-icon" data-pg="1" ${st.page >= pages - 1 ? 'disabled' : ''} aria-label="Next page">${icon('chevronRight', 'i-sm')}</button>`;
      const cnt = q('count'); if (cnt) cnt.textContent = `${products.length} products · ${products.filter((p) => p.stock <= p.low).length} need restocking`;
      const bulk = q('bulk'); if (bulk) { bulk.hidden = !st.sel.size; bulk.querySelector('[data-n]').textContent = `${st.sel.size} selected`; }
      const cl = q('catlist'); if (cl) cl.innerHTML = [['', 'All products', products.length], ...categories.map((c) => [c, c, products.filter((p) => p.cat === c).length])].map(([v, n, k]) => `<button class="cat${st.cat === v ? ' on' : ''}" data-cat="${esc(v)}"><span>${esc(n)}</span><span class="num muted">${k}</span></button>`).join('');
      const chips = q('chips'); if (chips) chips.innerHTML = [['', 'All'], ['In stock', 'In stock'], ['Low stock', 'Low'], ['Out of stock', 'Out']].map(([v, n]) => `<button class="chip${st.status === v ? ' on' : ''}" data-status="${v}">${n}${v ? ` <span class="num">${products.filter((p) => stockStatus(p)[0] === v).length}</span>` : ''}</button>`).join('');
      $$('[data-cat]', root).forEach((b) => (b.onclick = () => { st.cat = b.dataset.cat; st.page = 0; draw(); }));
      $$('[data-status]', root).forEach((b) => (b.onclick = () => { st.status = b.dataset.status; st.page = 0; draw(); }));
      $$('[data-sel]', root).forEach((b) => (b.onchange = () => { b.checked ? st.sel.add(+b.dataset.sel) : st.sel.delete(+b.dataset.sel); draw(); }));
      $$('[data-edit]', root).forEach((b) => (b.onclick = () => productDrawer(products.find((p) => p.id === +b.dataset.edit), { onSave: (p) => { st.flash = p.id; draw(); } })));
      $$('[data-label]', root).forEach((b) => (b.onclick = () => labelsDialog([products.find((p) => p.id === +b.dataset.label)])));
      $$('[data-pg]', root).forEach((b) => (b.onclick = () => { st.page += +b.dataset.pg; draw(); }));
      const clr = $('[data-clear]', root); if (clr) clr.onclick = () => { Object.assign(st, { q: '', cat: '', status: '' }); const s = q('search'); s.value = ''; syncSelects(); draw(); };
      const af = $('[data-addfrom]', root); if (af) af.onclick = () => add(st.q);
      const all2 = q('all'); if (all2) { all2.checked = view.length > 0 && view.every((p) => st.sel.has(p.id)); all2.onchange = () => { view.forEach((p) => (all2.checked ? st.sel.add(p.id) : st.sel.delete(p.id))); draw(); }; }
    }
    function syncSelects() { const c = q('cat'); if (c) c.value = st.cat; const s = q('status'); if (s) s.value = st.status; }
    function add(name) { productDrawer(null, { onSave: (p) => { st.flash = p.id; st.q = ''; q('search').value = ''; st.page = 0; draw(); } }); if (name && !/^\d+$/.test(name)) setTimeout(() => { const n = $('.drawer input[name="name"]'); if (n) n.value = name; }, 30); }
    const s = q('search'); s.addEventListener('input', () => { st.q = s.value.trim(); st.page = 0; draw(); });
    const c = q('cat'); if (c) { c.innerHTML = `<option value="">All categories</option>${categories.map((x) => `<option>${esc(x)}</option>`).join('')}`; c.onchange = () => { st.cat = c.value; st.page = 0; draw(); }; }
    const ss = q('status'); if (ss) ss.onchange = () => { st.status = ss.value; st.page = 0; draw(); };
    $$('[data-action="add-product"]', root).forEach((b) => (b.onclick = () => add()));
    $$('[data-action="export"]', root).forEach((b) => (b.onclick = () => toast('Downloaded <b>products.csv</b> — opens in Excel')));
    $$('[data-action="import"]', root).forEach((b) => (b.onclick = () => overlay(`<header><h2>Import products</h2><button class="btn btn-ghost btn-icon" data-close aria-label="Close"><i data-icon="x"></i></button></header><div class="body"><ol style="margin:0;padding-left:18px;display:grid;gap:8px"><li><a href="#" onclick="return false" style="color:var(--brand-600)">Download the Excel template</a> and fill one product per row.</li><li>Choose the file. We check every row before anything is saved.</li><li>Review the preview, fix any rows marked in red, then import.</li></ol><label class="btn" style="justify-self:start">${icon('upload', 'i-sm')}Choose file<input type="file" hidden accept=".csv,.xlsx"></label></div><footer><button class="btn" data-close>Cancel</button><button class="btn btn-primary" disabled>Check file</button></footer>`)));
    $$('[data-action="print-labels"]', root).forEach((b) => (b.onclick = () => { const l = products.filter((p) => st.sel.has(p.id)); labelsDialog(l.length ? l : products.slice(0, 1)); }));
    $$('[data-action="clear-sel"]', root).forEach((b) => (b.onclick = () => { st.sel.clear(); draw(); }));
    return { show() { if (!st.loaded) { draw(); setTimeout(() => { st.loaded = true; draw(); }, 450); } else draw(); } };
  }

  // ── Login ──────────────────────────────────────────────────────
  function mountLogin(root) {
    const f = $('form', root); if (!f) return;
    $$('[data-toggle-pw]', root).forEach((b) => (b.onclick = () => { const i = f.password; i.type = i.type === 'password' ? 'text' : 'password'; b.setAttribute('aria-label', i.type === 'password' ? 'Show password' : 'Hide password'); }));
    f.onsubmit = (e) => {
      e.preventDefault();
      $$('.error-text', f).forEach((n) => n.remove()); $$('.is-error', f).forEach((n) => n.classList.remove('is-error'));
      const bad = (inp, m) => { inp.classList.add('is-error'); inp.closest('.field').insertAdjacentHTML('beforeend', `<span class="error-text">${icon('alert', 'i-sm')}${m}</span>`); inp.focus(); };
      if (!f.user.value.trim()) return bad(f.user, 'Enter your username or email');
      if (!f.password.value) return bad(f.password, 'Enter your password');
      const b = $('button[type="submit"]', f); b.disabled = true; b.innerHTML = '<span class="spin"></span>Signing in…';
      setTimeout(() => { b.disabled = false; b.textContent = 'Sign in'; location.hash = '#dashboard'; }, 600);
    };
    $$('[data-forgot]', root).forEach((a) => (a.onclick = (e) => { e.preventDefault(); const { box, close } = overlay(`<header><h2>Reset your password</h2><button class="btn btn-ghost btn-icon" data-close aria-label="Close"><i data-icon="x"></i></button></header><form class="body"><p style="margin:0;color:var(--ink-2)">Admins: we'll email you a reset link. Billing staff: ask your Admin to reset your password.</p><label class="field"><span>Admin email</span><input class="input" type="email" autofocus placeholder="owner@yourshop.in"></label></form><footer><button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-send>Send reset link</button></footer>`); $('[data-send]', box).onclick = () => { close(); toast('If that email belongs to an Admin, a reset link is on its way. It works for 30 minutes.', 'info'); }; }));
  }

  // ── Brand sheet ────────────────────────────────────────────────
  function brandSheet(el, key) {
    const b = window.BRAND[key];
    const sym = (v, s) => `<svg viewBox="0 0 64 64" width="${s}" height="${s}" aria-hidden="true">${b[v]}</svg>`;
    const hor = (dark, h = 48) => `<svg viewBox="0 0 ${b.w} 64" height="${h}" role="img" aria-label="Yaana Creations">${dark ? b.dark + b.wordDark : b.light + b.wordLight}</svg>`;
    el.innerHTML = `<div class="bs">
      <div class="bs-cell wide"><span class="bs-l">Primary horizontal logo</span>${hor(false, 56)}</div>
      <div class="bs-cell wide dark"><span class="bs-l">On dark background</span>${hor(true, 56)}</div>
      <div class="bs-cell"><span class="bs-l">Brand symbol</span>${sym('light', 72)}</div>
      <div class="bs-cell"><span class="bs-l">Monochrome</span>${sym('mono', 56)}<svg viewBox="0 0 ${b.w} 64" height="36" style="margin-top:8px">${b.mono}${b.wordLight.replace(/fill="#[0-9A-Fa-f]{6}"/g, 'fill="#242424"')}</svg></div>
      <div class="bs-cell"><span class="bs-l">Collapsed sidebar · 32 px</span><div style="display:flex;gap:12px;align-items:center"><div style="width:64px;height:120px;background:var(--surface);border:1px solid var(--line);border-radius:6px;display:grid;justify-items:center;align-content:start;padding-top:12px;gap:14px">${sym('light', 32)}<span style="width:20px;height:3px;background:var(--line);border-radius:2px"></span><span style="width:20px;height:3px;background:var(--line);border-radius:2px"></span></div><div style="width:64px;height:120px;background:var(--brand-900);border-radius:6px;display:grid;justify-items:center;align-content:start;padding-top:12px">${sym('dark', 32)}</div></div></div>
      <div class="bs-cell"><span class="bs-l">Favicon · 32 / 16 px</span><div style="display:flex;gap:14px;align-items:end">${sym('light', 32)}${sym('light', 16)}<div style="display:flex;align-items:center;gap:6px;padding:6px 10px;background:#ECE9E3;border-radius:8px 8px 0 0;font-size:12px">${sym('light', 16)}Yaana · POS</div></div></div>
      <div class="bs-cell"><span class="bs-l">PWA app icon · 192 px</span><div style="width:96px;height:96px;border-radius:22px;background:${key === 'seal' ? 'var(--brand-900)' : 'var(--bg)'};display:grid;place-items:center;border:1px solid var(--line)">${key === 'seal' ? `<svg viewBox="6 6 52 52" width="72" height="72">${b.light}</svg>` : sym('light', 60)}</div></div>
      <div class="bs-cell"><span class="bs-l">Wordmark</span><svg viewBox="78 0 ${b.w - 76} 64" height="44">${b.wordLight}</svg></div>
    </div><p class="demo-note" style="margin-top:12px">${esc(b.title)}. Wordmark is live text in the concept; it is converted to outlines after approval. The shop's own logo (on invoices) is separate and set in Settings.</p>`;
  }

  // ── App shell / routing ────────────────────────────────────────
  function app(cfg) {
    hydrate();
    const screens = ['brand', 'login', 'dashboard', 'pos', 'products'];
    const mods = {};
    const posRoot = $('[data-screen="pos"]'), dashRoot = $('[data-screen="dashboard"]'), prodRoot = $('[data-screen="products"]'), loginRoot = $('[data-screen="login"]');
    if (posRoot) mods.pos = mountPos(posRoot, cfg.pos || {});
    if (dashRoot) mods.dashboard = mountDashboard(dashRoot);
    if (prodRoot) mods.products = mountProducts(prodRoot, cfg.products || {});
    if (loginRoot) mountLogin(loginRoot);
    $$('[data-brand-sheet]').forEach((el) => brandSheet(el, cfg.logo));
    $$('[data-logo]').forEach((el) => { const b = window.BRAND[cfg.logo]; const v = el.dataset.logo; el.innerHTML = v === 'symbol' ? `<svg viewBox="0 0 64 64" width="${el.dataset.size || 28}" height="${el.dataset.size || 28}" aria-hidden="true">${b.light}</svg>` : v === 'symbol-dark' ? `<svg viewBox="0 0 64 64" width="${el.dataset.size || 28}" height="${el.dataset.size || 28}" aria-hidden="true">${b.dark}</svg>` : `<svg viewBox="0 0 ${b.w} 64" height="${el.dataset.size || 32}" role="img" aria-label="Yaana Creations">${v === 'dark' ? b.dark + b.wordDark : b.light + b.wordLight}</svg>`; });
    const fav = document.createElement('link'); fav.rel = 'icon'; fav.href = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${window.BRAND[cfg.logo].light}</svg>`); document.head.append(fav);

    // prototype bar
    const bar = document.createElement('nav'); bar.className = 'proto-bar'; bar.setAttribute('aria-label', 'Prototype navigation');
    bar.innerHTML = `<a href="index.html">← All directions</a><span class="sep"></span><b style="padding:0 6px;color:#C5A572">${esc(cfg.name)}</b><span class="sep"></span>${screens.map((s) => `<a href="#${s}" data-go="${s}">${s === 'pos' ? 'POS' : s[0].toUpperCase() + s.slice(1)}</a>`).join('')}<span class="sep" data-posonly></span><span data-posonly style="display:flex;gap:2px;align-items:center">Try: <button data-scan="${products[0].code}" title="Scan Basmati Rice">Scan rice</button><button data-scan="${products[5].code}">Scan soap</button><button data-scan="${products[10].code}">Scan mug</button><button data-scan="${products[4].code}">Out-of-stock item</button><button data-scan="8909999999994">Unknown code</button><button data-fail>Make save fail</button></span>`;
    document.body.append(bar);
    $$('[data-scan]', bar).forEach((b) => (b.onclick = () => mods.pos.scan(b.dataset.scan)));
    $('[data-fail]', bar).onclick = () => mods.pos.failNext();

    // nav
    $$('[data-nav]').forEach((a) => a.addEventListener('click', (e) => {
      const t = a.dataset.nav; if (screens.includes(t)) return; e.preventDefault();
      toast(`<b>${a.textContent.trim()}</b> is designed after you choose a direction. This preview covers Dashboard, POS and Products.`, 'info');
    }));
    $$('[data-action="toggle-sidebar"]').forEach((b) => (b.onclick = () => { document.body.classList.toggle('sb-collapsed'); localStorage.setItem('yc-sb-' + cfg.key, document.body.classList.contains('sb-collapsed') ? '1' : ''); }));
    if (localStorage.getItem('yc-sb-' + cfg.key)) document.body.classList.add('sb-collapsed');
    $$('[data-action="open-nav"]').forEach((b) => (b.onclick = () => document.body.classList.toggle('nav-open')));
    $$('[data-action="logout"]').forEach((b) => (b.onclick = () => (location.hash = '#login')));
    $$('[data-action="notif"]').forEach((b) => (b.onclick = (e) => { const pop = popover(e.currentTarget, `<div style="padding:10px 12px;border-bottom:1px solid var(--line);font-weight:600">Alerts</div><div style="padding:6px 0">${products.filter((p) => p.stock <= p.low).slice(0, 4).map((p) => `<div class="menu-item" style="cursor:default"><span><b>${esc(p.name)}</b><small>${p.stock <= 0 ? 'Out of stock' : `Low stock: ${p.stock} left`}</small></span></div>`).join('')}<div class="menu-item" style="cursor:default"><span><b>Ramesh Patel</b><small>₹2,450 due for 34 days</small></span></div></div>`, 300); }));

    function route() {
      let s = (location.hash || '#' + (cfg.start || 'dashboard')).slice(1); if (!screens.includes(s)) s = 'dashboard';
      document.body.dataset.screen = s; document.body.classList.remove('nav-open');
      $$('[data-screen]').forEach((el) => (el.hidden = el.dataset.screen !== s));
      $$('[data-nav]').forEach((a) => { const on = a.dataset.nav === s; a.classList.toggle('active', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
      $$('[data-go]', bar).forEach((a) => (a.dataset.go === s ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
      $$('[data-posonly]', bar).forEach((el) => (el.hidden = s !== 'pos'));
      const title = { dashboard: 'Dashboard', pos: 'Billing', products: 'Products', login: 'Sign in', brand: 'Brand' }[s];
      $$('[data-title]').forEach((el) => (el.textContent = title));
      document.title = `${title} · Yaana Creations — ${cfg.name}`;
      if (s === 'dashboard') mods.dashboard && mods.dashboard.draw();
      if (s === 'products') mods.products && mods.products.show();
      if (s === 'pos' && mods.pos) { if (!prefilled) { prefilled = true; mods.pos.demoFill(); } setTimeout(() => mods.pos.focus(), 0); }
    }
    let prefilled = false; // first visit to POS shows a realistic bill; "New bill" shows the empty state
    addEventListener('hashchange', route); route();
    window.YC_MODS = mods;
  }

  window.YC = { app, icon, hydrate, rs, rs0, toast, popover, products, barcodeSvg };
})();

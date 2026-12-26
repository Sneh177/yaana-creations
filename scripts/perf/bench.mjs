// Measures the app on the *_perf database (fill.mjs first). It adds a few hundred bills to that database, and 4,000 products when
// "Import" is asked for by name.
//   node --experimental-transform-types --import ./scripts/perf/hooks.mjs scripts/perf/bench.mjs check | services | http [round trip in ms] [only names with this text]
// All database traffic goes through a small relay in this process, which counts round trips and can add the delay of a hosted database.
// `http` starts the existing production build on port 3100 (it does not build) and stops it at the end.
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { gunzipSync } from 'node:zlib';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client.ts';
import { perfUrl, root } from './perf-db.mjs';

const [mode = 'services', delayArg = '0', only = ''] = process.argv.slice(2), delay = Number(delayArg), direct = perfUrl();

// ── Relay ──
let trips = 0;
const relay = net.createServer((app) => {
  const pgSide = net.connect(Number(direct.port || 5432), direct.hostname);
  app.setNoDelay(true); pgSide.setNoDelay(true);
  app.on('data', (d) => { trips++; pgSide.write(d); });
  pgSide.on('data', (d) => { if (delay) setTimeout(() => app.writable && app.write(d), delay); else app.write(d); });
  for (const [a, b] of [[app, pgSide], [pgSide, app]]) { a.on('error', () => b.destroy()); a.on('close', () => (delay ? setTimeout(() => b.destroy(), delay + 20) : b.destroy())); }
});
await new Promise((ok) => relay.listen(0, '127.0.0.1', ok));
const url = new URL(direct); url.hostname = '127.0.0.1'; url.port = String(relay.address().port);
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href, max: 3 }) }); // 3 = POOL_MAX in src/server/db.ts

// ── Measuring ──
const results = [];
async function measure(name, fn, runs = 7) {
  if (only ? !name.includes(only) : name.startsWith('Import') && name.endsWith('save')) return; // each saved import adds 2,000 products for good: only when asked for by name
  const n = delay ? Math.min(runs, 3) : runs, ms = []; let bytes = null, note = '';
  try {
    await fn(-1); // warm up, not counted
    trips = 0;
    for (let i = 0; i < n && ms.reduce((a, x) => a + x, 0) < 20_000; i++) { const t = performance.now(), r = await fn(i); ms.push(performance.now() - t); bytes = r?.bytes ? r : bytes; }
  } catch (e) { note = String(e.message).replace(/\s+/g, ' ').slice(0, 160); }
  ms.sort((a, b) => a - b);
  const row = { what: name, 'median ms': Math.round(ms[ms.length >> 1] ?? NaN), 'slowest ms': Math.round(ms.at(-1) ?? NaN), 'round trips': ms.length ? Math.round(trips / ms.length) : NaN, ...(bytes && { 'KB sent': Math.round(bytes.wire / 1024), 'KB unpacked': Math.round(bytes.bytes / 1024) }), ...(note && { note }) };
  results.push(row); console.log(JSON.stringify(row));
}

const shop = await db.business.findFirstOrThrow(), b = shop.id;
const admin = await db.user.findFirstOrThrow({ where: { username: 'perf-admin' } }), staff = await db.user.findFirstOrThrow({ where: { username: 'perf-staff-1' } });
const { ymd, addDays } = await import('../../src/lib/dates.ts'), { dbMoney } = await import('../../src/lib/money.ts');
const today = ymd(), yearAgo = addDays(today, -364), year = `range=custom&from=${yearAgo}&to=${today}`;
const catalog = await import('../../src/server/services/catalog.ts');
const goods = await catalog.sellableProducts(db, b);
const cart = (n = 3) => {
  const lines = Array.from({ length: n }, () => goods[Math.floor(goods.length * Math.random())]).map((p) => ({ productId: p.id, qty: '1', price: dbMoney(p.price), gstRate: p.gstRate }));
  return { clientRequestId: randomUUID(), isGst: true, partyId: null, billDiscount: null, lines, acceptStock: true, payments: [{ mode: 'CASH', amount: String(lines.reduce((a, l) => a + Number(l.price), 1)) }] };
};
const importFile = () => { const tag = randomBytes(3).toString('hex'); return ['Name,Category,Unit,SKU,HSN,GST %,Purchase price,Selling price,Opening stock,Low-stock level', ...Array.from({ length: 2000 }, (_, i) => `Import ${tag} ${i},Category 01,PCS,${tag}-${i},6204,5,200,399,5,2`)].join('\n'); };
const big = async (kind) => (await db.$queryRaw`SELECT e."partyId" AS id FROM "LedgerEntry" e JOIN "Party" p ON p.id = e."partyId" WHERE p.kind = ${kind}::"PartyKind" GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`)[0].id;
const customer = await big('CUSTOMER'), supplier = await big('SUPPLIER');
const hot = (await db.$queryRaw`SELECT "productId" AS id FROM "StockMovement" GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`)[0].id;
const bill = await db.invoice.findFirstOrThrow({ where: { status: 'FINAL', amountReturned: { gt: 0 } }, orderBy: { date: 'desc' } }), purchase = await db.purchase.findFirstOrThrow({ orderBy: { billDate: 'desc' } });

async function check() {
  const { adminDashboard } = await import('../../src/server/services/dashboard.ts');
  const problems = await catalog.reconcile(db, b), d = await adminDashboard(db, admin, { from: '2000-01-01', to: today });
  const negative = await db.product.count({ where: { stockQty: { lt: 0 } } });
  console.log({ problems, profitAgreesWithLedger: d.agrees, productsBelowZero: negative });
  if (problems.length || !d.agrees) process.exitCode = 1;
}

async function services() {
  const s = Object.fromEntries(await Promise.all(['billing', 'products', 'parties', 'payments', 'purchases', 'expenses', 'reports', 'dashboard', 'audit-view', 'stock-admin'].map(async (n) => [n, await import(`../../src/server/services/${n}.ts`)])));
  const R = { from: yearAgo, to: today }, day = { from: today, to: today }, f = (text = '', show = 'active') => ({ text, category: '', show });
  await measure('POS: products', () => catalog.sellableProducts(db, b));
  await measure('Customer search by name', () => catalog.searchParties(db, b, 'CUSTOMER', 'patel'));
  await measure('Customer search by phone', () => catalog.searchParties(db, b, 'CUSTOMER', '98100012'));
  await measure('Finish a bill, 3 lines', () => s.billing.finaliseInvoice(db, staff, s.billing.zInvoice.parse(cart())), 20);
  await measure('10 tills at once (all 10 bills)', () => Promise.all(Array.from({ length: 10 }, () => s.billing.finaliseInvoice(db, staff, s.billing.zInvoice.parse(cart())))), 5);
  await measure('Bills: first page', () => s.billing.listInvoices(db, admin, {}));
  await measure('Bills: page 4000', () => s.billing.listInvoices(db, admin, { page: 4000 }));
  await measure('Bills: search', () => s.billing.listInvoices(db, admin, { q: 'patel 12' }));
  await measure('Bills: unpaid', () => s.billing.listInvoices(db, admin, { status: 'UNPAID' }));
  await measure('Bill: detail', () => s.billing.getInvoice(db, admin, bill.id));
  await measure('Products: first page', () => s.products.listProducts(db, admin, f(), 1, 25));
  await measure('Products: search', () => s.products.listProducts(db, admin, f('cotton blue xl'), 1, 25));
  await measure('Stock: first page', () => s.products.listStock(db, admin, f(), 1, 25));
  await measure('Stock: tiles', () => s.products.stockSummary(db, admin));
  await measure('Stock: history of the busiest product', () => s['stock-admin'].stockHistory(db, admin, hot, 1, 25));
  await measure('Customers: first page', () => s.parties.listParties(db, b, 'CUSTOMER', {}));
  await measure('Customers: who owes', () => s.parties.listParties(db, b, 'CUSTOMER', { show: 'due' }));
  await measure('Suppliers: first page', () => s.parties.listParties(db, b, 'SUPPLIER', {}));
  await measure('Statement, 3 years, busiest customer', () => s.parties.partyStatement(db, b, { id: customer, kind: 'CUSTOMER' }, '2020-01-01', today));
  await measure('Payments: first page', () => s.payments.listPayments(db, admin, { page: 1 }));
  await measure('Outstanding customers', () => s.payments.outstanding(db, admin, 'CUSTOMER'));
  await measure('Purchases: first page', () => s.purchases.listPurchases(db, b, { page: 1 }));
  await measure('New purchase: last prices', () => s.purchases.lastPurchasePrices(db, b));
  await measure('Expenses: first page', () => s.expenses.listExpenses(db, b, { page: 1 }));
  await measure('Audit: first page', () => s['audit-view'].listAudit(db, b, {}));
  await measure('Audit: filter choices', () => s['audit-view'].auditFilters(db, b));
  await measure('Dashboard today', () => s.dashboard.adminDashboard(db, admin, day));
  await measure('Dashboard, a year', () => s.dashboard.adminDashboard(db, admin, R));
  await measure('Dashboard, Billing Staff', () => s.dashboard.staffDashboard(db, staff));
  for (const id of Object.keys(s.reports.REPORTS)) {
    const ask = s.reports.readAsk(id, { range: 'custom', from: yearAgo, to: today });
    await measure(`Report ${id}, a year`, () => s.reports.runReport(db, admin, id, ask), 5);
  }
  for (const id of ['sales', 'profit-bills', 'stock-movements']) await measure(`CSV ${id}, a year`, async () => { const csv = s.reports.reportCsv(id, R, await s.reports.runReport(db, admin, id, { range: R, page: null })); return { bytes: csv.length, wire: csv.length }; }, 3);
  await measure('Products CSV export', () => s.products.exportProducts(db, admin, f()), 3);
  await measure('Import 2,000 products: check only', () => s.products.importProducts(db, admin, importFile(), null), 3);
  await measure('Import 2,000 products: save', async () => { const r = await s.products.importProducts(db, admin, importFile(), []); if (!r.saved) throw new Error('not saved'); }, 1);
}

const PORT = 3100;
function request(path, { cookie, body, action } = {}) {
  return new Promise((ok, fail) => {
    const req = http.request({ host: 'localhost', port: PORT, path, method: body ? 'POST' : 'GET', headers: { cookie: `yc_session=${cookie}`, 'accept-encoding': 'gzip', ...(body && { 'next-action': action, origin: `http://localhost:${PORT}`, 'content-type': 'text/plain;charset=UTF-8', accept: 'text/x-component' }) } }, (res) => {
      const parts = []; res.on('data', (d) => parts.push(d)); res.on('error', fail);
      res.on('end', () => { const raw = Buffer.concat(parts), text = (res.headers['content-encoding'] === 'gzip' ? gunzipSync(raw) : raw).toString(); ok({ status: res.statusCode, wire: raw.length, bytes: Buffer.byteLength(text), text }); });
    });
    req.on('error', fail); req.end(body);
  });
}
async function httpRun() {
  const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], { cwd: root, env: { ...process.env, DATABASE_URL: url.href }, stdio: ['ignore', 'ignore', 'inherit'] });
  try {
    const session = async (userId) => { const cookie = randomBytes(32).toString('base64url'); await db.session.create({ data: { userId, tokenHash: createHash('sha256').update(cookie).digest('hex'), expiresAt: new Date(Date.now() + 86_400_000) } }); return cookie; };
    const cookie = await session(admin.id), till = await session(staff.id);
    for (let i = 0; ; i++) { try { await request('/login', { cookie: 'x' }); break; } catch (e) { if (i > 60) throw e; await new Promise((r) => setTimeout(r, 500)); } }
    const page = (name, path, who = cookie, runs) => measure(name, async () => { const r = await request(path, { cookie: who }); if (r.status !== 200) throw new Error(`HTTP ${r.status}`); return r; }, runs);
    await page('Dashboard today', '/dashboard'); await page('Dashboard, a year', `/dashboard?${year}`); await page('Dashboard, Billing Staff', '/dashboard', till);
    await page('POS', '/pos', till);
    await page('Bills', '/invoices'); await page('Bills: search', '/invoices?q=patel+12'); await page('Bills: unpaid', '/invoices?status=UNPAID'); await page('Bill: detail', `/invoices/${bill.id}`); await page('Return form', `/invoices/${bill.id}/return`);
    await page('Print a bill (80 mm)', `/print/invoice/${bill.id}?format=THERMAL_80`); await page('Bill as PDF', `/api/invoices/${bill.id}/pdf`);
    await page('Products', '/products'); await page('Products: search', '/products?q=cotton+blue+xl'); await page('Products: labels for 25 products', `/products?labels=${goods.slice(0, 25).map((p) => `${p.id}:4`).join(',')}`);
    await page('Stock', '/stock'); await page('Stock: history of the busiest product', `/stock/${hot}`);
    await page('Customers', '/customers'); await page('Customer: statement', `/customers/${customer}`); await page('Customer: statement, 3 years', `/customers/${customer}/statement?from=2020-01-01&to=${today}`); await page('Suppliers', '/suppliers'); await page('Supplier: statement', `/suppliers/${supplier}`);
    await page('Purchases', '/purchases'); await page('Purchase: detail', `/purchases/${purchase.id}`); await page('New purchase', '/purchases/new'); await page('Payments', '/payments'); await page('Outstanding', '/payments/outstanding'); await page('New payment', `/payments/new?party=${customer}`); await page('Expenses', '/expenses');
    await page('Audit', '/audit'); await page('Settings', '/settings'); await page('Users', '/users'); await page('Reports menu', '/reports');
    const { REPORTS } = await import('../../src/server/services/reports.ts');
    for (const id of Object.keys(REPORTS)) await page(`Report ${id}, a year`, `/reports/${id}?${year}`, cookie, 5);
    for (const id of ['sales', 'profit-bills', 'stock-movements']) await page(`CSV ${id}, a year`, `/api/exports/${id}?${year}`, cookie, 3);
    const actions = JSON.parse(readFileSync(`${root}/.next/server/server-reference-manifest.json`, 'utf8')).node, action = (name) => Object.entries(actions).find(([, v]) => v.exportedName === name)?.[0];
    const call = async (path, name, input, who) => { const r = await request(path, { cookie: who, action: action(name), body: JSON.stringify([input]) }); if (!r.text.includes('"ok":true')) throw new Error(`HTTP ${r.status} ${/"message":"[^"]*"/.exec(r.text)?.[0] ?? r.text.slice(0, 100)}`); return r; };
    await measure('Finish a bill, 3 lines', () => call('/pos', 'finishBill', cart(), till), 20);
    await measure('10 tills at once (all 10 bills)', () => Promise.all(Array.from({ length: 10 }, () => call('/pos', 'finishBill', cart(), till))), 5);
    await measure('Import 2,000 products: save', () => call('/products', 'importProducts', { text: importFile(), leaveOut: [] }, cookie), 1);
  } finally { server.kill(); }
}

try { await { check, services, http: httpRun }[mode](); if (results.length) console.table(results); }
finally { await db.$disconnect(); relay.close(); setTimeout(() => process.exit(), 200); }

// AC-16, SEC-05: every Server Action, page and route, with the permission it must check. The files are found on disk and really called:
// signed out, as Billing Staff, as someone who must first choose a password, and as Admin. A new file or action that is not in the tables
// below, or that has no check, fails here. Adding a line means deciding who may use it (PRODUCT_REQUIREMENTS §3).
import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID as uuid } from 'node:crypto';
import { isValidElement, type ReactElement } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { login } from '@/server/auth/auth-service';
import { can, type Action } from '@/server/auth/permissions';
import { REPORTS } from '@/server/services/reports';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const h = vi.hoisted(() => ({ token: undefined as string | undefined, db: undefined as unknown }));
vi.mock('@/server/db', () => ({ getDb: async () => h.db }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => (h.token ? { value: h.token } : undefined), set() {}, delete() {} }), headers: async () => new Headers() }));
vi.mock('next/navigation', async (real) => ({
  ...(await real<object>()), redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); }, notFound: () => { throw new Error('NOT FOUND'); },
}));

/** PUBLIC: no sign-in. SELF: any signed-in person, also before choosing an own password. */
type Need = Action | 'PUBLIC' | 'SELF';
const ACTIONS: Record<string, Record<string, Need>> = {
  'app/(app)/layout.tsx': { signOut: 'SELF' }, // inline: ends only the caller's own session
  'app/(auth)/login/actions.ts': { loginAction: 'PUBLIC' }, 'app/(auth)/setup/actions.ts': { setupAction: 'PUBLIC' }, 'app/(auth)/recover/actions.ts': { recoverAction: 'PUBLIC' },
  'server/actions/billing.ts': { finishBill: 'pos.use', holdCart: 'pos.use', heldBills: 'pos.use', resumeHeld: 'pos.use', removeHeld: 'pos.use', cancelBill: 'invoice.cancel' },
  'server/actions/expenses.ts': { saveExpense: 'expense.manage', cancelExpense: 'expense.manage' },
  'server/actions/lookups.ts': { findParties: 'customer.manage' },
  'server/actions/parties.ts': { saveParty: 'customer.manage', setPartyActive: 'supplier.manage' },
  'server/actions/payments.ts': { saveReceived: 'payment.receive', savePaid: 'payment.pay', cancelPayment: 'payment.pay', loadDues: 'payment.receive' },
  'server/actions/products.ts': { createProduct: 'product.manage', createVariants: 'product.manage', updateProduct: 'product.manage', saveCategory: 'product.manage', issueBarcode: 'product.manage', findBarcode: 'product.view', importProducts: 'product.manage', exportProducts: 'product.manage' },
  'server/actions/purchases.ts': { savePurchase: 'purchase.manage', cancelPurchase: 'purchase.manage', returnPurchase: 'purchase.manage' },
  'server/actions/returns.ts': { saveReturn: 'return.create' },
  'server/actions/settings.ts': { saveShop: 'settings.manage', saveBilling: 'settings.manage', savePrinting: 'settings.manage', saveOther: 'settings.manage', saveSeries: 'settings.manage', saveAccount: 'settings.manage', setOpeningBalance: 'settings.manage', setAccountActive: 'settings.manage' },
  'server/actions/share.ts': { createShareLink: 'invoice.view', revokeShareLink: 'invoice.cancel' },
  'server/actions/stock-admin.ts': { adjustStock: 'stock.adjust' },
  'server/actions/whatsapp.ts': { waStatus: 'settings.manage', waConnect: 'settings.manage', waDisconnect: 'settings.manage', waSendBill: 'pos.use' },
  'server/actions/users.ts': { addStaff: 'user.manage', resetPassword: 'user.manage', setUserActive: 'user.manage', changeOwnPassword: 'SELF' },
};
const PAGES: Record<string, Need> = {
  '': 'PUBLIC', // only sends to /dashboard
  '(app)/audit': 'audit.view', '(app)/customers': 'customer.manage', '(app)/customers/[id]': 'customer.manage', '(app)/customers/[id]/statement': 'customer.manage', '(app)/dashboard': 'report.ownSales', '(app)/expenses': 'expense.manage',
  '(app)/invoices': 'invoice.view', '(app)/invoices/[id]': 'invoice.view', '(app)/invoices/[id]/return': 'return.create', '(app)/not-allowed': 'PUBLIC', '(app)/payments': 'payment.receive', '(app)/payments/new': 'payment.receive',
  '(app)/payments/outstanding': 'payment.receive', '(app)/pos': 'pos.use', '(app)/products': 'product.view', '(app)/purchases': 'purchase.manage', '(app)/purchases/[id]': 'purchase.manage', '(app)/purchases/new': 'purchase.manage',
  '(app)/reports': 'report.ownSales', '(app)/reports/[report]': 'report.all', '(app)/settings': 'settings.manage', '(app)/settings/password': 'SELF', '(app)/stock': 'product.view', '(app)/stock/[id]': 'product.view',
  '(app)/suppliers': 'supplier.manage', '(app)/suppliers/[id]': 'supplier.manage', '(app)/suppliers/[id]/statement': 'supplier.manage', '(app)/users': 'user.manage', '(auth)/login': 'PUBLIC', '(auth)/recover': 'PUBLIC', '(auth)/setup': 'PUBLIC',
  'print/credit-note/[id]': 'invoice.view', 'print/debit-note/[id]': 'purchase.manage', 'print/invoice/[id]': 'invoice.view', 'print/receipt/[paymentId]': 'payment.receive', 'share/[token]': 'PUBLIC',
};
const ROUTES: Record<string, Record<string, Need>> = {
  '(app)/customers/[id]/excel': { GET: 'customer.manage' }, '(app)/suppliers/[id]/excel': { GET: 'supplier.manage' }, '(app)/settings/logo': { GET: 'settings.manage', POST: 'settings.manage', DELETE: 'settings.manage' },
  '(app)/products/[id]/image': { GET: 'product.view', POST: 'product.manage', DELETE: 'product.manage' },
  'api/admin/smoke-test': { POST: 'settings.manage' }, 'api/exports/[report]': { GET: 'report.all' }, 'api/health': { GET: 'PUBLIC' }, 'api/invoices/[id]/pdf': { GET: 'invoice.view' }, 'share/[token]/pdf': { GET: 'PUBLIC' },
};
const open = (n: Need) => n === 'PUBLIC' || n === 'SELF';

const db = testDb(), who = { staff: '', fresh: '', admin: '' };
beforeAll(async () => {
  h.db = db; await wipe(db); const b = (await makeBusiness(db)).id;
  await makeUser(db, b, 'till', 'right-pass-1'); await makeUser(db, b, 'fresh', 'right-pass-1'); await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN');
  await db.user.update({ where: { username: 'fresh' }, data: { mustChangePw: true } });
  for (const [k, identifier] of [['staff', 'till'], ['fresh', 'fresh'], ['admin', 'boss']] as const) who[k] = (await login(db, { identifier, password: 'right-pass-1' })).token;
}, 60_000);
afterAll(() => db.$disconnect());

const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'generated' ? [] : walk(`${d}/${e.name}`)) : /\.tsx?$/.test(e.name) ? [`${d}/${e.name}`] : []));
const files = walk('src'), named = (name: RegExp) => files.filter((f) => f.startsWith('src/app/') && name.test(f)).map((f) => f.replace('src/app/', '').replace(/\/?(page|route)\.tsx?$/, ''));
const load = (path: string) => import(/* @vite-ignore */ `../../${path}`) as Promise<Record<string, unknown>>;
const props = { params: Promise.resolve({ id: uuid(), paymentId: uuid(), token: 'x', report: 'sales' }), searchParams: Promise.resolve({}) };
const as = async <T>(token: string | undefined, f: () => Promise<T>) => { h.token = token; try { return await f(); } finally { h.token = undefined; } };

/** Where a page sends this person: "/login", "/not-allowed", … or "shown" (a 404 for an unknown id also means the check let them in). */
async function visit(page: (p: unknown) => unknown): Promise<string> {
  try {
    const out = await page(props);
    if (isValidElement(out) && typeof out.type === 'function' && out.type.constructor.name === 'AsyncFunction') await (out.type as (p: unknown) => unknown)((out as ReactElement).props);
    return 'shown';
  } catch (e) {
    const m = (e as Error).message;
    if (m === 'NOT FOUND') return 'shown';
    if (m.startsWith('REDIRECT ')) return m.slice(9);
    throw e;
  }
}

describe('every entry point is in the table', () => {
  it('Server Actions', () => {
    const found = Object.fromEntries(files.filter((f) => /^\s*(['"])use server\1/m.test(readFileSync(f, 'utf8'))).map((f) => {
      const src = readFileSync(f, 'utf8'), whole = /^(['"])use server\1/.test(src);
      if (whole) expect(src, `${f}: only "export async function"`).not.toMatch(/^export (?!async function|interface|type)/m);
      return [f.slice(4), [...src.matchAll(whole ? /^export async function (\w+)/gm : /function (\w+)\([^)]*\) \{\s*(['"])use server\2/g)].map((m) => m[1]).sort()];
    }));
    expect(found).toEqual(Object.fromEntries(Object.entries(ACTIONS).map(([f, a]) => [f, Object.keys(a).sort()])));
  });
  it('pages and routes', () => {
    expect(named(/(^|\/)page\.tsx?$/).sort()).toEqual(Object.keys(PAGES).sort()); expect(named(/(^|\/)route\.tsx?$/).sort()).toEqual(Object.keys(ROUTES).sort());
  });
});

describe('every entry point checks it', () => {
  for (const [file, list] of Object.entries(ACTIONS)) for (const [name, need] of Object.entries(list)) if (!open(need)) it(`action ${name}: ${need}`, async () => {
    const run = (await load(`src/${file}`))[name] as (v: unknown) => Promise<{ ok: boolean; code?: string }>, code = async (t?: string) => (await as(t, () => run({}))).code;
    expect([await code(), await code(who.fresh)]).toEqual(['SESSION_EXPIRED', 'NOT_ALLOWED']);
    expect(await code(who.staff) === 'NOT_ALLOWED').toBe(!can({ role: 'STAFF' }, need as Action)); expect(await code(who.admin)).not.toBe('NOT_ALLOWED');
  });
  for (const [path, need] of Object.entries(PAGES)) if (!open(need)) it(`page ${path}: ${need}`, async () => {
    const page = (await load(`src/app/${path}/page.tsx`)).default as (p: unknown) => unknown, go = (t?: string) => as(t, () => visit(page));
    expect([await go(), await go(who.fresh)]).toEqual(['/login', '/settings/password']);
    expect(await go(who.staff)).toBe(can({ role: 'STAFF' }, need as Action) ? 'shown' : '/not-allowed'); expect(await go(who.admin)).toBe('shown');
  });
  for (const [path, list] of Object.entries(ROUTES)) for (const [method, need] of Object.entries(list)) if (!open(need)) it(`${method} ${path}: ${need}`, async () => {
    const route = await load(`src/app/${path}/route.ts`), site = 'http://shop.test';
    expect(Object.keys(route).filter((k) => /^[A-Z]+$/.test(k)).sort()).toEqual(Object.keys(list).sort());
    const go = (t?: string, origin = site) => as(t, async () => (await (route[method] as (r: Request, p: unknown) => Promise<Response>)(new Request(`${site}/x`, { method, headers: { host: 'shop.test', origin } }), props)).status);
    expect([await go(), await go(who.fresh)]).toEqual([401, 403]); expect((await go(who.staff)) === 403).toBe(!can({ role: 'STAFF' }, need as Action)); expect([401, 403]).not.toContain(await go(who.admin));
    if (method !== 'GET') expect(await go(who.admin, 'https://evil.example')).toBe(403); // SEC-09
  });
  it('changing the own password needs a sign-in, and works before one is chosen', async () => {
    const { changeOwnPassword } = await import('@/server/actions/users'), v = { current: '', password: '', confirm: '' };
    expect(await as(undefined, () => changeOwnPassword(v))).toMatchObject({ code: 'SESSION_EXPIRED' }); expect(await as(who.fresh, () => changeOwnPassword(v))).toMatchObject({ code: 'VALIDATION' });
  });
  it('the supplier side of shared screens is Admin only', async () => {
    const { loadDues } = await import('@/server/actions/payments'), { findParties } = await import('@/server/actions/lookups'), { saveParty } = await import('@/server/actions/parties');
    const supplier = { kind: 'SUPPLIER' as const, name: 'S', phone: '', gstin: '', stateCode: '', address: '', openingBalance: '' };
    for (const f of [() => loadDues({ kind: 'SUPPLIER', partyId: uuid() }), () => findParties({ kind: 'SUPPLIER', text: '' }), () => saveParty(supplier as never)]) expect(await as(who.staff, f as () => Promise<unknown>)).toMatchObject({ code: 'NOT_ALLOWED' });
    for (const p of ['payments/new', 'payments/outstanding']) {
      const page = (await load(`src/app/(app)/${p}/page.tsx`)).default as (x: unknown) => unknown;
      expect(await as(who.staff, () => visit(() => page({ searchParams: Promise.resolve({ kind: 'SUPPLIER' }) })))).toBe('/not-allowed');
    }
  });
  it('Billing Staff can download one report: their own sales', async () => {
    const { GET } = await import('@/app/api/exports/[report]/route'), got: string[] = [];
    for (const report of Object.keys(REPORTS)) if ((await as(who.staff, () => GET(new Request('http://shop.test/x'), { params: Promise.resolve({ report }) } as never))).status !== 403) got.push(report);
    expect(got).toEqual(['my-sales']);
  });
});

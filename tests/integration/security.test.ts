// Phase 8 security review: sessions against a reset, what is logged, odd input, other shops' ids, cost in staff replies, share links.
import { randomUUID as uuid } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { proxy } from '@/proxy';
import { login } from '@/server/auth/auth-service';
import { verifyPassword } from '@/server/auth/password';
import { recoverAdmin } from '@/server/auth/setup-service';
import { toResult } from '@/server/errors';
import { discardHeld, getInvoice, holdBill, listHeld, listInvoices, openHeld } from '@/server/services/billing';
import type { Actor } from '@/server/services/core';
import { listAudit } from '@/server/services/audit-view';
import { cancelPayment, listPayments } from '@/server/services/payments';
import { getParty, partyDocs, partySchema } from '@/server/services/parties';
import { printableInvoice, printableReceipt } from '@/server/services/print';
import { listProducts, listStock, productByBarcode, productsById, stockSummary } from '@/server/services/products';
import { createPurchase, getPurchase } from '@/server/services/purchases';
import { getLogo, imageType, saveLogo, shopSchema } from '@/server/services/settings';
import { revokeShare, sharedInvoice, shareInvoice } from '@/server/services/share';
import { adjustStock, stockHistory } from '@/server/services/stock-admin';
import { resetPassword, setUserActive } from '@/server/services/users';
import { toCsv } from '@/lib/csv';
import { ymd } from '@/lib/dates';
import { kit } from './billing-kit';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const db = testDb(), k = kit(db); let b = '', admin: Actor, staff: Actor;
beforeEach(async () => {
  await wipe(db); b = (await makeBusiness(db)).id;
  admin = { id: (await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN')).id, businessId: b, role: 'ADMIN' }; staff = { id: (await makeUser(db, b, 'till', 'right-pass-2')).id, businessId: b, role: 'STAFF' }; k.use(admin);
});
afterAll(() => db.$disconnect());
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e) => (e as { code?: string }).code ?? String(e));

describe('sessions', () => {
  it('a password reset or switch-off while a sign-in is being checked leaves no session behind', async () => {
    const during = (change: () => Promise<unknown>) => code(login(db, { identifier: 'till', password: 'right-pass-2' }, new Date(), async (p, hash) => { const ok = await verifyPassword(p, hash); await change(); return ok; }));
    expect(await during(() => resetPassword(db, admin, { id: staff.id, password: 'fresh-pass-1' }))).toBe('INVALID_LOGIN'); expect(await db.session.count()).toBe(0);
    await db.user.update({ where: { id: staff.id }, data: { passwordHash: (await makeUser(db, b, 'copy', 'right-pass-2')).passwordHash } });
    expect(await during(() => setUserActive(db, admin, { id: staff.id, active: false }))).toBe('INVALID_LOGIN'); expect(await db.session.count()).toBe(0);
  });
  it('recovery changes the password and ends the sessions', async () => {
    await login(db, { identifier: 'boss', password: 'right-pass-1' }); const token = 'r'.repeat(40);
    await recoverAdmin(db, { token, username: 'boss', password: 'fresh-pass-1', confirm: 'fresh-pass-1' }, { ADMIN_RECOVERY_TOKEN: token }); expect(await db.session.count()).toBe(0);
  });
});

describe('logs and messages', () => {
  it('an unexpected database error never shows or logs what was typed', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {}), secret = 'scrypt$32768$SECRET', phone = '9825012345';
    const bad = [
      () => db.party.create({ data: { businessId: b, kind: 'CUSTOMER', name: 'Asha Patel', phone, passwordHash: secret } as never }), () => db.$queryRawUnsafe(`SELECT '${phone}'::uuid`),
      () => db.user.create({ data: { businessId: b, username: 'till', name: 'Asha Patel', role: 'STAFF', passwordHash: secret } }),
    ];
    try {
      for (const f of bad) { const r = toResult(await f().then(() => { throw new Error('should fail'); }, (e: unknown) => e)); expect(r).toMatchObject({ code: 'INTERNAL' }); expect(JSON.stringify(r)).not.toMatch(/Asha|98250|SECRET|prisma/i); }
      const lines = log.mock.calls.flat().join('\n'); expect(log).toHaveBeenCalledTimes(3); expect(lines).not.toMatch(/Asha|98250|SECRET/); expect(lines).toMatch(/"ref":"\w+"/);
    } finally { log.mockRestore(); }
  });
});

describe('odd input', () => {
  it('without a cookie a Save reaches its own check (SESSION_EXPIRED on screen); pages and the API stay closed', () => {
    const ask = (path: string, method: string, headers = {}) => { const r = proxy(new NextRequest(`http://shop.test${path}`, { method, headers })); return [r.status, r.headers.get('x-middleware-next')]; }, action = { 'next-action': 'x' };
    expect(ask('/pos', 'POST', action)).toEqual([200, '1']); expect([ask('/pos', 'GET', action), ask('/pos', 'GET'), ask('/pos', 'POST')]).toEqual(Array(3).fill([307, null])); expect(ask('/api/admin/smoke-test', 'POST', action)).toEqual([401, null]);
  });
  it('a zero byte in the address is refused before any page runs', () => {
    const ask = (q: string) => proxy(new NextRequest(`http://shop.test/invoices?q=${q}`, { headers: { cookie: 'yc_session=x' } })).status;
    expect([ask('%00'), ask('50%25')]).toEqual([400, 200]);
  });
  it('names every object has are not GST states', () => {
    const shop = { name: 'S', address: '', phone: '', email: '', gstRegistered: false, gstin: '' }, party = { kind: 'CUSTOMER', name: 'A', phone: '', gstin: '', address: '', openingBalance: '' };
    for (const stateCode of ['toString', '__proto__', 'constructor']) { expect(shopSchema.safeParse({ ...shop, stateCode }).success).toBe(false); expect(partySchema.safeParse({ ...party, stateCode }).success).toBe(false); }
    expect(shopSchema.safeParse({ ...shop, stateCode: '24' }).success).toBe(true); expect(partySchema.safeParse({ ...party, stateCode: '24' }).success).toBe(true);
  });
  it('the logo is judged by its bytes: SVG, HTML and GIF are refused', async () => {
    for (const t of ['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', '<html><script>alert(1)</script>', 'GIF89a']) { const x = new TextEncoder().encode(t); expect(imageType(x)).toBeNull(); expect(await code(saveLogo(db, admin, x))).toBe('VALIDATION'); }
  });
  it('a CSV cell never starts a formula', () => {
    for (const v of ['=1+1', '+1+1', '-1+1', '@SUM(A1)', '\t=1', '\r=1', '=HYPERLINK("http://evil.example","x")']) expect(toCsv([[v]]).replace(/^\uFEFF?"?/, '')[0], v).toBe("'");
  });
});

/** One of everything, with a cost (₹77.77) that must not reach Billing Staff. */
async function everything() {
  const p = await k.product({ price: 100, stock: 10, cost: 77.77 }), customer = await k.customer({ name: 'Asha' }); await db.product.update({ where: { id: p.id }, data: { barcode: '8901234567890' } });
  const supplier = (await db.party.create({ data: { businessId: b, kind: 'SUPPLIER', name: 'Secret Mills' } })).id, day = ymd();
  const purchase = await createPurchase(db, admin, { clientRequestId: uuid(), supplierId: supplier, supplierBillNo: 'S1', billDate: day, gstNotClaimable: false, billTotal: null, lines: [{ productId: p.id, qty: 1000, price: 7777, discount: null, gstRate: 0 }], payment: { mode: 'CASH', amount: 7777, reference: '' }, confirmDuplicate: false } as never);
  const bill = await k.sell(p, { partyId: customer }), held = await holdBill(db, admin, { clientRequestId: uuid(), isGst: false, lines: [{ productId: p.id, qty: 1000, price: 10_000, gstRate: 0, discount: null }], partyId: customer, billDiscount: null } as never);
  const pay = await db.payment.findFirstOrThrow({ where: { invoiceId: bill.id } }), paid = await db.payment.findFirstOrThrow({ where: { purchaseId: purchase.id } });
  return { p, customer, supplier, purchase, bill, held, pay, paid, token: (await shareInvoice(db, admin, bill.id)).path.split('/')[2]! };
}

it('another shop reaches nothing by id', async () => {
  const x = await everything(), o = (await makeBusiness(db)).id, far: Actor = { id: (await makeUser(db, o, 'far', 'right-pass-3', 'ADMIN')).id, businessId: o, role: 'ADMIN' };
  await saveLogo(db, admin, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]));
  expect(await Promise.all([getInvoice(db, far, x.bill.id), printableInvoice(db, o, x.bill.id), printableReceipt(db, o, x.pay.id, true), getPurchase(db, o, x.purchase.id), getParty(db, o, 'CUSTOMER', x.customer), productByBarcode(db, far, '8901234567890'), getLogo(db, o)])).toEqual(Array(7).fill(null));
  expect(await productsById(db, far, [x.p.id])).toEqual([]); expect(await listHeld(db, o)).toEqual([]); expect((await stockHistory(db, far, x.p.id, 1, 50)).total).toBe(0);
  expect(JSON.stringify(await listAudit(db, o, {} as never))).not.toContain(x.bill.id);
  for (const tab of ['bills', 'returns', 'payments'] as const) expect((await partyDocs(db, o, { id: x.customer, kind: 'CUSTOMER' }, tab)).total).toBe(0);
  const tries = [openHeld(db, o, x.held.id), discardHeld(db, far, x.held.id), shareInvoice(db, far, x.bill.id), revokeShare(db, far, x.bill.id), cancelPayment(db, far, { id: x.pay.id, reason: 'not mine' }), resetPassword(db, far, { id: staff.id, password: 'fresh-pass-1' }),
    adjustStock(db, far, { productId: x.p.id, reason: 'LOST', qty: 1000, shown: 10_000, note: '', clientRequestId: uuid() } as never)];
  expect(await Promise.all(tries.map(code))).not.toContain('OK');
  expect(await sharedInvoice(db, x.token)).toMatchObject({ id: x.bill.id }); expect(await db.invoice.count({ where: { status: 'HELD' } })).toBe(1);
});

it('no cost, stock value, profit or supplier in anything Billing Staff can read', async () => {
  const x = await everything(), all = { text: '', category: '', show: 'active' as const }, read = async (a: Actor) => JSON.stringify(await Promise.all([
    getInvoice(db, a, x.bill.id), listInvoices(db, a, { q: x.bill.number }), listProducts(db, a, all, 1, 50), listStock(db, a, all, 1, 50), stockSummary(db, a), productByBarcode(db, a, '8901234567890'), stockHistory(db, a, x.p.id, 1, 50),
    listPayments(db, a, { page: 1 }), openHeld(db, b, x.held.id), printableInvoice(db, b, x.bill.id), printableReceipt(db, b, x.paid.id, a.role === 'ADMIN'),
  ]));
  const secrets = /77\.?77|"cost"|profit|avg4|Secret Mills/i; expect(await read(admin)).toMatch(secrets); expect(await read(staff)).not.toMatch(secrets);
});

it('a share link is 128 random bits and dies when stopped', async () => {
  const { token, bill } = await everything(); expect(Buffer.from(token, 'base64url')).toHaveLength(16);
  await revokeShare(db, admin, bill.id); expect(await sharedInvoice(db, token)).toBeNull(); expect((await shareInvoice(db, admin, bill.id)).path).not.toContain(token);
});

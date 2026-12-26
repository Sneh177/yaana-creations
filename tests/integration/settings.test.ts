// Settings (SET-01..06): Admin only, checks, locks, document numbers, money accounts, logo, audit without picture bytes.
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inTx, type Actor } from '@/server/services/core';
import { nextDocNumber } from '@/server/services/numbering';
import { reconcile } from '@/server/services/catalog';
import { fyCode } from '@/lib/numbering';
import * as s from '@/server/services/settings';
import { makeBusiness, testDb, wipe } from '../helpers';

const db = testDb(); let b = '', admin: Actor, staff: Actor;
beforeEach(async () => {
  await wipe(db); b = (await makeBusiness(db)).id;
  const user = async (n: string, role: 'ADMIN' | 'STAFF') => ({ id: (await db.user.create({ data: { businessId: b, username: n, name: n, role, passwordHash: 'x' } })).id, businessId: b, role });
  admin = await user('boss', 'ADMIN'); staff = await user('till', 'STAFF');
});
afterAll(() => db.$disconnect());
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e) => (e as { code: string }).code);
const bad = (schema: { safeParse: (x: unknown) => { success: boolean } }, x: object) => !schema.safeParse(x).success;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe('shop, billing, printing, other', () => {
  const shop = { name: 'Yaana', address: '', stateCode: '24', phone: '', email: '', gstRegistered: false, gstin: '' };
  it('checks what is typed', () => {
    expect(bad(s.shopSchema, shop)).toBe(false); expect(bad(s.shopSchema, { ...shop, gstRegistered: true })).toBe(true); expect(bad(s.shopSchema, { ...shop, email: 'x' })).toBe(true);
    expect(s.shopSchema.parse({ ...shop, gstRegistered: true, gstin: '27AAPFU0939F1ZV' }).stateCode).toBe('27');
    const other = { whatsappGroupUrl: '', sessionIdleMinutes: '30' };
    for (const m of ['29', '1441', '', '60.5']) expect(bad(s.otherSchema, { ...other, sessionIdleMinutes: m })).toBe(true);
    for (const u of ['http://chat.whatsapp.com/AbC', 'https://chat.whatsapp.com.evil.example/AbC', 'https://chat.whatsapp.com/', 'javascript:alert(1)']) expect(bad(s.otherSchema, { ...other, whatsappGroupUrl: u })).toBe(true);
    expect(bad(s.otherSchema, { whatsappGroupUrl: 'https://chat.whatsapp.com/AbC123', sessionIdleMinutes: '1440' })).toBe(false);
    const print = { receiptFormat: 'A4', autoPrint: true, invoiceFooter: '', bankDetails: '', upiId: 'shop.1@okbank', labelLayout: 'A4_24' };
    expect(bad(s.printingSchema, print)).toBe(false); expect(bad(s.printingSchema, { ...print, upiId: 'shop' })).toBe(true);
  });
  it('saves and audits only what changed; staff are refused', async () => {
    await s.saveSettings(db, admin, s.shopSchema.parse({ ...shop, phone: '9825012345' }));
    expect(await s.getSettings(db, b)).toMatchObject({ name: 'Yaana', phone: '9825012345' });
    expect((await db.auditLog.findMany()).map((a) => [a.before, a.after])).toEqual([[{ name: 'Test Shop', phone: null }, { name: 'Yaana', phone: '9825012345' }]]);
    await s.saveSettings(db, admin, { name: 'Yaana' }); expect(await db.auditLog.count()).toBe(1);
    const id = uuid();
    expect(await Promise.all([s.saveSettings(db, staff, { name: 'x' }), s.saveLogo(db, staff, PNG), s.saveSeries(db, staff, { type: 'INVOICE', prefix: 'A', next: 5 }), s.saveAccount(db, staff, { name: 'x' }), s.setAccountActive(db, staff, { id, active: true }), s.setOpeningBalance(db, staff, { id, amount: 1 })].map(code))).toEqual(Array(6).fill('NOT_ALLOWED'));
  });
  it('P7: "prices include GST" is fixed once a product exists; the rest still saves', async () => {
    const v = { pricesIncludeTax: false, roundOffEnabled: false, negativeStock: 'BLOCK' as const, staffCanEditPrice: true };
    await s.saveSettings(db, admin, v); await db.product.create({ data: { businessId: b, name: 'Kurta', salePrice: 1 } });
    expect(await code(s.saveSettings(db, admin, { ...v, pricesIncludeTax: true, roundOffEnabled: true }))).toBe('CONFLICT');
    expect(await s.getSettings(db, b)).toMatchObject(v); expect(await code(s.saveSettings(db, admin, { ...v, staffCanEditPrice: false }))).toBe('OK');
  });
  it('logo: by content, at most 1 MB, never in the audit', async () => {
    expect(await code(s.saveLogo(db, admin, new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')))).toBe('VALIDATION');
    const big = new Uint8Array(s.LOGO_MAX + 1); big.set(PNG); expect(await code(s.saveLogo(db, admin, big))).toBe('VALIDATION'); expect(await code(s.saveLogo(db, admin, big.slice(0, s.LOGO_MAX)))).toBe('OK');
    await s.saveLogo(db, admin, PNG); const l = await s.getLogo(db, b); expect([l?.mime, [...l!.bytes]]).toEqual(['image/png', [...PNG]]);
    expect(JSON.stringify((await db.auditLog.findMany({ select: { before: true, after: true } }))).length).toBeLessThan(300);
    await s.saveLogo(db, admin, null); expect(await s.getLogo(db, b)).toBeNull(); expect(s.imageType(new Uint8Array())).toBeNull();
  });
});

describe('document numbers', () => {
  const set = (o: object) => { const r = s.seriesSchema.safeParse({ type: 'INVOICE', prefix: 'YC/26-', next: '1', ...o }); return r.success ? code(s.saveSeries(db, admin, r.data)) : Promise.resolve('INVALID'); };
  const issue = () => inTx(db, async (tx) => {
    const n = await nextDocNumber(tx, b, 'INVOICE');
    await tx.invoice.create({ data: { businessId: b, status: 'FINAL', number: n.number, seq: n.seq, fyCode: n.fyCode, isGst: false, date: new Date(), pricesIncludeTax: true, clientRequestId: uuid(), createdById: admin.id } }); return n.number;
  });
  it('only letters, digits, - and /, and at most 16 characters in all', async () => {
    expect([await set({ prefix: 'A B' }), await set({ prefix: 'A_1' }), await set({ prefix: 'ABCDEFGHIJK' }), await set({ next: '0' }), await set({ next: '1000000' }), await set({ next: '1.5' })]).toEqual(Array(6).fill('INVALID'));
    expect(await set({ prefix: 'ABCDEFGHIJ', next: '999999' })).toBe('OK'); expect((await issue()).length).toBe(16);
  });
  it('the next number only goes up; the prefix is fixed after the first bill; prefixes differ', async () => {
    expect(await set({ prefix: 'yc/26-', next: '51' })).toBe('OK'); expect(await set({ next: '50' })).toBe('VALIDATION'); expect(await set({ next: '51', prefix: 'YB/' })).toBe('OK');
    expect(await set({ type: 'CREDIT_NOTE', prefix: 'YB/' })).toBe('VALIDATION');
    expect(await issue()).toBe('YB/0051'); expect(await set({ prefix: 'ZZ/', next: '52' })).toBe('CONFLICT'); expect(await set({ prefix: 'YB/', next: '60' })).toBe('OK'); expect(await issue()).toBe('YB/0060');
    expect((await s.getSeries(db, b)).list).toMatchObject([{ next: 61, prefixLocked: true, example: 'YB/0061' }, { type: 'CREDIT_NOTE', next: 1, prefixLocked: false }, { type: 'DEBIT_NOTE' }]);
    expect((await db.numberSeries.findMany()).every((x) => x.fyCode === fyCode(new Date()))).toBe(true);
  });
  it('raising the number while bills are being made never repeats a number', async () => {
    const all = await Promise.all([...Array.from({ length: 8 }, issue), set({ prefix: `INV/${fyCode(new Date()).slice(0, 2)}-${fyCode(new Date()).slice(2)}/`, next: '100' })]);
    expect(all.pop()).toBe('OK'); expect(new Set(all).size).toBe(8); expect(Number((await issue()).slice(-4))).toBeGreaterThanOrEqual(100);
  });
});

describe('money accounts', () => {
  it('adds, renames, switches off (never Cash); opening balance once', async () => {
    const [x, y] = [await s.saveAccount(db, admin, { name: 'HDFC' }), await s.saveAccount(db, admin, { name: 'SBI' })];
    expect(await code(s.saveAccount(db, admin, { name: 'hdfc' }))).toBe('VALIDATION'); await s.saveAccount(db, admin, { id: y.id, name: 'SBI main' });
    expect((await Promise.all([1, 2].map(() => code(s.setOpeningBalance(db, admin, { id: x.id, amount: 5000 }))))).sort()).toEqual(['CONFLICT', 'OK']);
    await s.setOpeningBalance(db, admin, { id: y.id, amount: -300 }); await s.setAccountActive(db, admin, { id: y.id, active: false });
    const list = await s.listAccounts(db, b); expect(list.map((a) => [a.code, a.name, a.balance, a.active, a.hasOpening])).toEqual([['CASH', 'Cash', 0, true, false], ['BANK_1', 'Bank', 0, true, false], ['BANK_2', 'HDFC', 5000, true, true], ['BANK_3', 'SBI main', -300, false, true]]);
    const cash = list[0]!.id; expect(await code(s.setAccountActive(db, admin, { id: cash, active: false }))).toBe('VALIDATION'); expect(await code(s.setOpeningBalance(db, admin, { id: cash, amount: -1 }))).toBe('VALIDATION');
    const sales = (await db.account.findFirstOrThrow({ where: { code: 'SALES' } })).id; expect(await code(s.setOpeningBalance(db, admin, { id: sales, amount: 1 }))).toBe('NOT_FOUND');
    const other = { ...admin, businessId: (await makeBusiness(db)).id }; expect([await code(s.saveAccount(db, other, { id: x.id, name: 'z' })), await code(s.setAccountActive(db, other, { id: x.id, active: false })), await code(s.setOpeningBalance(db, other, { id: x.id, amount: 1 }))]).toEqual(Array(3).fill('NOT_FOUND'));
    expect(await reconcile(db, b)).toEqual([]);
  });
});

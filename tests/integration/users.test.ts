// Users (USR-02) and the audit history (USR-04).
import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { login, validateSession } from '@/server/auth/auth-service';
import type { Actor } from '@/server/services/core';
import { auditFilters, actionWords, changes, listAudit } from '@/server/services/audit-view';
import { addStaff, changeOwnPassword, listUsers, newUserSchema, ownPasswordSchema, resetPassword, resetSchema, setUserActive } from '@/server/services/users';
import { ymd, addDays } from '@/lib/dates';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const db = testDb(); let b = '', admin: Actor, staff: Actor;
beforeEach(async () => {
  await wipe(db); b = (await makeBusiness(db)).id;
  admin = { id: (await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN')).id, businessId: b, role: 'ADMIN' };
  staff = { id: (await makeUser(db, b, 'till', 'right-pass-2')).id, businessId: b, role: 'STAFF' };
});
afterAll(() => db.$disconnect());
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e) => (e as { code: string }).code);
const signIn = (identifier: string, password: string) => login(db, { identifier, password });
const alive = async (t: string) => (await validateSession(db, t)) !== null;

describe('staff accounts', () => {
  it('adds Billing Staff who must choose a password; names are unique', async () => {
    const v = newUserSchema.parse({ name: 'Ravi', username: 'Ravi.K', email: '', password: 'first-pass-1' }); await addStaff(db, admin, v);
    expect((await signIn('ravi.k', 'first-pass-1')).user).toMatchObject({ role: 'STAFF', mustChangePw: true });
    await expect(addStaff(db, admin, v)).rejects.toMatchObject({ code: 'CONFLICT', fieldErrors: { username: 'Already used' } });
    for (const o of [{ username: 'a b' }, { username: 'ab' }, { password: 'password1' }, { password: 'short' }, { email: 'x' }]) expect(newUserSchema.safeParse({ name: 'R', username: 'ravi', email: '', password: 'first-pass-1', ...o }).success).toBe(false);
    expect(JSON.stringify(await listUsers(db, b))).not.toContain('scrypt'); expect(JSON.stringify(await db.auditLog.findMany({ select: { after: true } }))).not.toMatch(/scrypt|first-pass/);
  });
  it('a reset ends the sessions, lifts the sign-in block and asks for a new password', async () => {
    const { token } = await signIn('till', 'right-pass-2'); for (let i = 0; i < 20; i++) await code(signIn('till', 'bad')); expect(await code(signIn('till', 'right-pass-2'))).toBe('RATE_LIMITED');
    await resetPassword(db, admin, resetSchema.parse({ id: staff.id, password: 'fresh-pass-1' }));
    expect(await alive(token)).toBe(false); expect((await signIn('till', 'fresh-pass-1')).user.mustChangePw).toBe(true);
    expect(await code(resetPassword(db, admin, { id: admin.id, password: 'fresh-pass-1' }))).toBe('VALIDATION');
  });
  it('switching off ends the sessions; you cannot switch yourself off', async () => {
    const { token } = await signIn('till', 'right-pass-2'); await setUserActive(db, admin, { id: staff.id, active: false });
    expect(await alive(token)).toBe(false); expect(await code(signIn('till', 'right-pass-2'))).toBe('INVALID_LOGIN');
    await setUserActive(db, admin, { id: staff.id, active: true }); expect(await code(signIn('till', 'right-pass-2'))).toBe('OK');
    expect(await code(setUserActive(db, admin, { id: admin.id, active: false }))).toBe('VALIDATION');
  });
  it('two Admins switching each other off at once: one Admin stays', async () => {
    const two: Actor = { ...admin, id: (await makeUser(db, b, 'boss2', 'right-pass-3', 'ADMIN')).id };
    const r = await Promise.all([code(setUserActive(db, admin, { id: two.id, active: false })), code(setUserActive(db, two, { id: admin.id, active: false }))]);
    expect(r.sort()).toEqual(['CONFLICT', 'OK']); expect(await db.user.count({ where: { role: 'ADMIN', active: true } })).toBe(1);
  });
  it('staff and other shops are refused', async () => {
    const other: Actor = { ...admin, id: (await makeUser(db, (await makeBusiness(db)).id, 'far', 'right-pass-4', 'ADMIN')).id }; other.businessId = (await db.user.findUniqueOrThrow({ where: { id: other.id } })).businessId;
    const v = newUserSchema.parse({ name: 'R', username: 'ravi', email: '', password: 'first-pass-1' });
    expect(await Promise.all([addStaff(db, staff, v), resetPassword(db, staff, { id: admin.id, password: 'fresh-pass-1' }), setUserActive(db, staff, { id: admin.id, active: false })].map(code))).toEqual(Array(3).fill('NOT_ALLOWED'));
    expect(await Promise.all([resetPassword(db, other, { id: staff.id, password: 'fresh-pass-1' }), setUserActive(db, other, { id: staff.id, active: false })].map(code))).toEqual(Array(2).fill('NOT_FOUND'));
    expect((await listUsers(db, other.businessId)).map((u) => u.username)).toEqual(['far']);
  });
});

describe('own password', () => {
  it('needs the current one, keeps this session, ends the others, clears "must change"', async () => {
    await db.user.update({ where: { id: staff.id }, data: { mustChangePw: true } });
    const here = (await signIn('till', 'right-pass-2')).token, there = (await signIn('till', 'right-pass-2')).token, go = (current: string, password = 'brand-new-1') => changeOwnPassword(db, staff, ownPasswordSchema.parse({ current, password, confirm: password }), { sessionToken: here });
    expect([await code(go('wrong')), await code(go('right-pass-2', 'right-pass-2')), await code(go('right-pass-2'))]).toEqual(['VALIDATION', 'VALIDATION', 'OK']);
    expect([await alive(here), await alive(there)]).toEqual([true, false]); expect((await signIn('till', 'brand-new-1')).user.mustChangePw).toBe(false);
    expect(ownPasswordSchema.safeParse({ current: 'a', password: 'brand-new-1', confirm: 'brand-new-2' }).success).toBe(false);
  });
  it('guessing the current password is limited, and does not block sign-in', async () => {
    const t = (await signIn('till', 'right-pass-2')).token, r: string[] = [];
    for (let i = 0; i < 6; i++) r.push(await code(changeOwnPassword(db, staff, { current: 'bad', password: 'brand-new-1', confirm: 'brand-new-1' }, { sessionToken: t })));
    expect(r).toEqual([...Array(5).fill('VALIDATION'), 'RATE_LIMITED']); expect(await code(signIn('till', 'right-pass-2'))).toBe('OK');
  });
});

describe('history', () => {
  it('filters by person, type and day, for one shop only', async () => {
    await setUserActive(db, admin, { id: staff.id, active: false }); await db.auditLog.create({ data: { businessId: b, userId: staff.id, action: 'invoice.cancel', entityType: 'Invoice', entityId: 'x', at: new Date('2026-01-05T19:00:00Z') } });
    await db.auditLog.create({ data: { businessId: (await makeBusiness(db)).id, action: 'user.create', entityType: 'User', entityId: 'y' } });
    const n = async (f: object) => (await listAudit(db, b, f)).rows.map((r) => `${r.who}: ${r.what}`);
    expect(await n({})).toEqual(['till: Cancelled a bill', 'boss: Switched a user off']); expect(await n({ type: 'User' })).toEqual(['boss: Switched a user off']); expect(await n({ userId: staff.id })).toEqual(['till: Cancelled a bill']);
    expect(await n({ from: '2026-01-06', to: '2026-01-06' })).toEqual(['till: Cancelled a bill']); // 00:30 in India
    expect(await n({ from: addDays(ymd(), 1) })).toEqual([]);
  });
  it('the type filter offers exactly the types the services write', async () => {
    const src = readdirSync('src/server', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(`src/server/${f}`, 'utf8')).join('\n'), calls = src.match(/await audit\(/g)!.length;
    const written = [...src.matchAll(/await audit\(\w+, \w+, .+?, '([A-Z]\w+)', /g)].map((m) => m[1]!); expect(written).toHaveLength(calls); // a call written another way must not slip past
    const direct = [...src.matchAll(/entityType: '(\w+)'/g)].map((m) => m[1]!);
    expect((await auditFilters(db, b)).types.map((t) => t.value).sort()).toEqual([...new Set([...written, ...direct])].sort());
  });
  it('plain words, and never a code or its fingerprint', () => {
    expect(actionWords('till.open')).toBe('Open till'); expect(changes(null, { role: 'STAFF' })).toEqual([{ field: 'Role', before: null, after: 'Billing Staff' }]);
    expect(changes({ active: true, phone: null }, { active: false, tokenHash: 'abc', lines: [{ name: 'Kurta', qty: 2 }] })).toEqual([{ field: 'Active', before: 'Yes', after: 'No' }, { field: 'Phone', before: '—', after: null }, { field: 'Lines', before: null, after: 'Name: Kurta, Qty: 2' }]);
  });
});

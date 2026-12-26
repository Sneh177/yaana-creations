// H9: first-Admin setup and Admin recovery (docs/PHASE6_PLAN.md §1b).
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { login, validateSession } from '@/server/auth/auth-service';
import { completeSetup, configuredToken, isAvailable, recoverAdmin } from '@/server/auth/setup-service';
import { AppError } from '@/server/errors';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const db = testDb();
afterAll(() => db.$disconnect());
beforeEach(() => wipe(db));

const TOKEN = 'a'.repeat(20) + 'setup-code-1234567890'; // 41 characters
const RTOKEN = 'r'.repeat(20) + 'recover-code-123456789';
const env = { SETUP_TOKEN: TOKEN, ADMIN_RECOVERY_TOKEN: RTOKEN };
const setupInput = (over: Partial<Parameters<typeof completeSetup>[1]> = {}) => ({
  token: TOKEN, shopName: 'Asha Stores', stateCode: '24', adminName: 'Asha Patel', username: 'Asha', password: 'good-pass-123', confirm: 'good-pass-123', ip: null, ...over,
});
const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { return e instanceof AppError ? e.code : String(e); } };

describe('first-Admin setup', () => {
  it('off when the code is unset or shorter than 32 characters', async () => {
    expect(configuredToken('setup', {})).toBeNull();
    expect(configuredToken('setup', { SETUP_TOKEN: 'short-code' })).toBeNull();
    expect(await isAvailable(db, 'setup', {})).toBe(false);
    expect(await code(completeSetup(db, setupInput(), { SETUP_TOKEN: 'short-code' }))).toBe('NOT_FOUND');
    expect(await isAvailable(db, 'setup', env)).toBe(true);
  });

  it('creates the shop and its Admin, who can then sign in; the code then stops working (page 404)', async () => {
    await completeSetup(db, setupInput(), env);
    const u = await db.user.findUniqueOrThrow({ where: { username: 'asha' }, include: { business: true } });
    expect([u.role, u.business.name]).toEqual(['ADMIN', 'Asha Stores']);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: 'setup.first_admin' } });
    expect(JSON.stringify(audit.after)).not.toContain(TOKEN); // only its hash is stored
    expect((await login(db, { identifier: 'asha', password: 'good-pass-123' })).user.role).toBe('ADMIN');
    expect(await isAvailable(db, 'setup', env)).toBe(false);
    expect(await code(completeSetup(db, setupInput({ username: 'second' }), env))).toBe('NOT_FOUND');
  });

  it('a used code stays dead even if every user is later removed', async () => {
    await completeSetup(db, setupInput(), env);
    await db.$executeRawUnsafe('TRUNCATE "Session", "LoginAttempt"');
    // users cannot be deleted while history exists (RESTRICT); prove the audit check on its own instead
    await db.user.updateMany({ data: { active: false } });
    expect(await isAvailable(db, 'setup', env)).toBe(false);
  });

  it('two setups at the same moment → exactly one Admin', async () => {
    const r = await Promise.all([completeSetup(db, setupInput({ username: 'one' }), env), completeSetup(db, setupInput({ username: 'two' }), env)].map(code));
    expect(r.sort()).toEqual(['NOT_FOUND', 'OK']);
    expect(await db.user.count()).toBe(1);
    expect(await db.business.count()).toBe(1);
  });

  it('refuses a wrong or missing code, a weak password and mismatched passwords', async () => {
    expect(await code(completeSetup(db, setupInput({ token: TOKEN + 'x' }), env))).toBe('VALIDATION');
    expect(await code(completeSetup(db, setupInput({ token: '' }), env))).toBe('VALIDATION');
    expect(await code(completeSetup(db, setupInput({ password: 'password1', confirm: 'password1' }), env))).toBe('VALIDATION');
    expect(await code(completeSetup(db, setupInput({ confirm: 'other-pass-123' }), env))).toBe('VALIDATION');
    expect(await db.user.count()).toBe(0);
  });

  it('is off once any user exists', async () => {
    const b = await makeBusiness(db);
    await makeUser(db, b.id, 'someone', 'some-pass-123');
    expect(await isAvailable(db, 'setup', env)).toBe(false);
    expect(await code(completeSetup(db, setupInput(), env))).toBe('NOT_FOUND');
  });

  it('attempt limit: 5 wrong codes from one IP, then refused even with the right code', async () => {
    for (let i = 0; i < 5; i++) expect(await code(completeSetup(db, setupInput({ token: 'wrong', ip: '9.9.9.9' }), env))).toBe('VALIDATION');
    expect(await code(completeSetup(db, setupInput({ ip: '9.9.9.9' }), env))).toBe('RATE_LIMITED');
    expect(await code(completeSetup(db, setupInput({ ip: '1.1.1.1' }), env))).toBe('OK');
  });
});

describe('Admin recovery', () => {
  let adminId: string;
  beforeEach(async () => {
    const b = await makeBusiness(db);
    adminId = (await makeUser(db, b.id, 'owner', 'old-pass-123', 'ADMIN')).id;
    await makeUser(db, b.id, 'clerk', 'clerk-pass-123', 'STAFF');
  });
  const input = (over = {}) => ({ token: RTOKEN, username: 'owner', password: 'new-pass-456', confirm: 'new-pass-456', ip: null, ...over });

  it('sets a new password, ends every session of that Admin, writes an audit row, and works once', async () => {
    const { token } = await login(db, { identifier: 'owner', password: 'old-pass-123' });
    await recoverAdmin(db, input(), env);
    expect(await validateSession(db, token)).toBeNull();
    expect(await code(login(db, { identifier: 'owner', password: 'old-pass-123' }))).toBe('INVALID_LOGIN');
    expect(await code(login(db, { identifier: 'owner', password: 'new-pass-456' }))).toBe('OK');
    expect(await db.auditLog.count({ where: { action: 'admin.recover', userId: adminId } })).toBe(1);
    expect(await isAvailable(db, 'recover', env)).toBe(false);
    expect(await code(recoverAdmin(db, input({ password: 'third-pass-789', confirm: 'third-pass-789' }), env))).toBe('NOT_FOUND');
  });

  it('refuses a Staff user, an inactive Admin and a wrong code', async () => {
    expect(await code(recoverAdmin(db, input({ username: 'clerk' }), env))).toBe('VALIDATION');
    expect(await code(recoverAdmin(db, input({ token: 'nope' }), env))).toBe('VALIDATION');
    await db.user.update({ where: { id: adminId }, data: { active: false } });
    expect(await isAvailable(db, 'recover', env)).toBe(false); // no active Admin left → page off
    expect(await code(recoverAdmin(db, input(), env))).toBe('NOT_FOUND');
  });

  it('off when the variable is unset; attempt limit applies', async () => {
    expect(await isAvailable(db, 'recover', {})).toBe(false);
    for (let i = 0; i < 5; i++) await code(recoverAdmin(db, input({ token: 'wrong', ip: '8.8.8.8' }), env));
    expect(await code(recoverAdmin(db, input({ ip: '8.8.8.8' }), env))).toBe('RATE_LIMITED');
  });
});

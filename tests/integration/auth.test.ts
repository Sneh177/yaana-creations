// Login, sessions and rate limiting against a real PostgreSQL test database.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { login, logout, revokeAllSessions, validateSession, LOGIN_LIMITS } from '@/server/auth/auth-service';
import { verifyPassword } from '@/server/auth/password';
import { AppError } from '@/server/errors';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const db = testDb();
afterAll(() => db.$disconnect());
let businessId: string;
beforeEach(async () => {
  await wipe(db);
  businessId = (await makeBusiness(db, { sessionIdleMinutes: 60 })).id;
  await makeUser(db, businessId, 'asha', 'right-password-1', 'STAFF');
});

const code = async (p: Promise<unknown>) => { try { await p; return 'OK'; } catch (e) { return e instanceof AppError ? e.code : String(e); } };

describe('login', () => {
  it('signs in with username (any case) and stores only the token hash', async () => {
    const { token, user } = await login(db, { identifier: '  ASHA ', password: 'right-password-1', ip: '1.2.3.4' });
    expect(user.username).toBe('asha');
    const s = await db.session.findFirstOrThrow();
    expect(s.tokenHash).not.toBe(token);
    expect(s.tokenHash).toHaveLength(64);
    expect((await validateSession(db, token))?.user.id).toBe(user.id);
  });

  it('gives the same message for unknown user, wrong password and deactivated user', async () => {
    expect(await code(login(db, { identifier: 'nobody', password: 'x' }))).toBe('INVALID_LOGIN');
    expect(await code(login(db, { identifier: 'asha', password: 'wrong' }))).toBe('INVALID_LOGIN');
    await db.user.update({ where: { username: 'asha' }, data: { active: false } });
    expect(await code(login(db, { identifier: 'asha', password: 'right-password-1' }))).toBe('INVALID_LOGIN');
  });

  it('never returns the password hash or the shop logo (H6)', async () => {
    const { token, user } = await login(db, { identifier: 'asha', password: 'right-password-1' });
    expect(user).not.toHaveProperty('passwordHash');
    const s = await validateSession(db, token);
    expect(s?.user).not.toHaveProperty('passwordHash');
    expect(s?.user.business).not.toHaveProperty('logo');
    expect(Object.keys(s!.user.business).sort()).toEqual(['name', 'sessionIdleMinutes', 'staffCanEditPrice']);
  });
});

/** Counts how many attempts reach the slow password check (H1 proof). */
function countingVerify() {
  const v = Object.assign(async (pw: string, hash: string) => { v.calls++; return verifyPassword(pw, hash); }, { calls: 0 });
  return v;
}
const t0 = new Date('2026-12-25T10:00:00Z');
const at = (min: number) => new Date(t0.getTime() + min * 60_000);
const wrong = (ip: string | null, now = t0, v = verifyPassword, identifier = 'asha') =>
  code(login(db, { identifier, password: 'wrong', ip }, now, v));
const right = (ip: string | null, now = t0, identifier = 'asha', password = 'right-password-1') =>
  code(login(db, { identifier, password, ip }, now));

describe('sign-in limits (H1, H2, D-031)', () => {
  it('30 parallel wrong tries from one IP: at most 5 reach the password check', async () => {
    const v = countingVerify();
    const r = await Promise.all(Array.from({ length: 30 }, () => wrong('9.9.9.9', t0, v)));
    expect(v.calls).toBeLessThanOrEqual(LOGIN_LIMITS.userIp);
    expect(r.filter((x) => x === 'RATE_LIMITED').length).toBeGreaterThanOrEqual(30 - LOGIN_LIMITS.userIp);
  });

  it('30 parallel wrong tries from 30 IPs: at most 20 reach the password check (per-username limit)', async () => {
    const v = countingVerify();
    await Promise.all(Array.from({ length: 30 }, (_, i) => wrong(`10.0.0.${i}`, t0, v)));
    expect(v.calls).toBeLessThanOrEqual(LOGIN_LIMITS.user);
  });

  it('sequential: exactly 5 reach the check and the 6th is refused; a right password under the limit signs in', async () => {
    const v = countingVerify();
    for (let i = 0; i < 4; i++) expect(await wrong('9.9.9.9', t0, v)).toBe('INVALID_LOGIN');
    expect(await right('9.9.9.9')).toBe('OK'); // under the limit, so "refuse everything" cannot pass this test
    for (let i = 0; i < 5; i++) expect(await wrong('9.9.9.9', t0, v)).toBe('INVALID_LOGIN'); // the success cleared the count
    expect(await wrong('9.9.9.9', t0, v)).toBe('RATE_LIMITED');
    expect(v.calls).toBe(9);
  });

  it('an attacker cannot lock the owner out: attacker IP refused, owner from another IP signs in', async () => {
    for (let i = 0; i < 8; i++) await wrong('6.6.6.6');
    expect(await right('6.6.6.6')).toBe('RATE_LIMITED');
    expect(await right('1.1.1.1')).toBe('OK');
  });

  it("another user's success does not clear the victim's count, and no success clears the IP count", async () => {
    await makeUser(db, businessId, 'mallory', 'mallory-pass-1');
    for (let i = 0; i < 4; i++) await wrong('6.6.6.6');
    expect(await right('6.6.6.6', t0, 'mallory', 'mallory-pass-1')).toBe('OK');
    expect(await wrong('6.6.6.6')).toBe('INVALID_LOGIN'); // 5th
    expect(await wrong('6.6.6.6')).toBe('RATE_LIMITED'); // 6th: mallory's sign-in did not reset asha's count

    await wipe(db); businessId = (await makeBusiness(db)).id; await makeUser(db, businessId, 'mallory', 'mallory-pass-1');
    for (let i = 0; i < 29; i++) await wrong('7.7.7.7', t0, verifyPassword, `ghost${i}`); // 29 wrong, all different names
    expect(await right('7.7.7.7', t0, 'mallory', 'mallory-pass-1')).toBe('OK');
    expect(await wrong('7.7.7.7', t0, verifyPassword, 'ghost-a')).toBe('INVALID_LOGIN'); // 30th counted failure
    expect(await wrong('7.7.7.7', t0, verifyPassword, 'ghost-b')).toBe('RATE_LIMITED'); // IP limit not reset by the success
  });

  it('refused tries do not extend the lock', async () => {
    for (let i = 0; i < 5; i++) await wrong('9.9.9.9', t0);
    for (let m = 1; m <= 14; m++) expect(await wrong('9.9.9.9', at(m))).toBe('RATE_LIMITED');
    expect(await right('9.9.9.9', at(16))).toBe('OK'); // 15 minutes after the real failures, not after the refused ones
  });

  it('with no trusted IP, only the per-username limit (20) applies', async () => {
    const v = countingVerify();
    for (let i = 0; i < 20; i++) expect(await wrong(null, t0, v)).toBe('INVALID_LOGIN');
    expect(await wrong(null, t0, v)).toBe('RATE_LIMITED');
    expect(v.calls).toBe(20);
    expect(await db.loginAttempt.count({ where: { result: 'REFUSED' } })).toBe(1);
  });
});

describe('sessions', () => {
  it('expire after the idle limit and are deleted', async () => {
    const t0 = new Date('2026-12-25T10:00:00Z');
    const { token } = await login(db, { identifier: 'asha', password: 'right-password-1' }, t0);
    expect(await validateSession(db, token, new Date(t0.getTime() + 59 * 60 * 1000))).not.toBeNull();
    // last activity was refreshed at +59 min; 61 idle minutes after that it is gone
    expect(await validateSession(db, token, new Date(t0.getTime() + 121 * 60 * 1000))).toBeNull();
    expect(await db.session.count()).toBe(0);
  });

  it('expire after 7 days even when used constantly', async () => {
    await db.business.update({ where: { id: businessId }, data: { sessionIdleMinutes: 60 * 24 * 30 } });
    const t0 = new Date('2026-12-01T10:00:00Z');
    const { token } = await login(db, { identifier: 'asha', password: 'right-password-1' }, t0);
    expect(await validateSession(db, token, new Date(t0.getTime() + 6 * 86400_000))).not.toBeNull();
    expect(await validateSession(db, token, new Date(t0.getTime() + 7 * 86400_000 + 1000))).toBeNull();
  });

  it('end at once when the user is deactivated or all sessions are revoked (SEC-03)', async () => {
    const a = await login(db, { identifier: 'asha', password: 'right-password-1' });
    const b = await login(db, { identifier: 'asha', password: 'right-password-1' });
    await revokeAllSessions(db, a.user.id);
    expect(await validateSession(db, a.token)).toBeNull();
    expect(await validateSession(db, b.token)).toBeNull();
    const c = await login(db, { identifier: 'asha', password: 'right-password-1' });
    await db.user.update({ where: { id: c.user.id }, data: { active: false } });
    expect(await validateSession(db, c.token)).toBeNull();
  });

  it('logout deletes the session; unknown tokens are rejected', async () => {
    const { token } = await login(db, { identifier: 'asha', password: 'right-password-1' });
    await logout(db, token);
    expect(await validateSession(db, token)).toBeNull();
    expect(await validateSession(db, 'made-up-token')).toBeNull();
    expect(await validateSession(db, undefined)).toBeNull();
  });
});

describe('housekeeping at sign-in', () => {
  it('removes ended sessions and old attempts, keeps the current ones', async () => {
    const user = await db.user.findFirstOrThrow(); const now = new Date(), old = new Date(now.getTime() - 25 * 3600_000);
    await db.session.create({ data: { userId: user.id, tokenHash: 'ended', expiresAt: old } });
    await db.session.create({ data: { userId: user.id, tokenHash: 'live', expiresAt: new Date(now.getTime() + 3600_000) } });
    await db.loginAttempt.createMany({ data: [{ identifier: 'gone', result: 'FAILED', at: old }, { identifier: 'recent', result: 'FAILED', at: now }] });
    await login(db, { identifier: 'asha', password: 'right-password-1' });
    expect(await db.session.count({ where: { tokenHash: 'ended' } })).toBe(0); expect(await db.session.count({ where: { tokenHash: 'live' } })).toBe(1);
    expect(await db.loginAttempt.count({ where: { identifier: 'gone' } })).toBe(0); expect(await db.loginAttempt.count({ where: { identifier: 'recent' } })).toBe(1);
  });
});

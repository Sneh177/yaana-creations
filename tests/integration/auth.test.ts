// Login, sessions and rate limiting against a real PostgreSQL test database.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { login, logout, revokeAllSessions, validateSession, LOGIN_MAX_FAILURES } from '@/server/auth/auth-service';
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

  it(`locks out after ${LOGIN_MAX_FAILURES} wrong attempts in 15 minutes, then allows again (SEC-04)`, async () => {
    const t0 = new Date('2026-12-25T10:00:00Z');
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) await code(login(db, { identifier: 'asha', password: 'wrong' }, t0));
    expect(await code(login(db, { identifier: 'asha', password: 'right-password-1' }, t0))).toBe('RATE_LIMITED');
    const later = new Date(t0.getTime() + 16 * 60 * 1000);
    expect(await code(login(db, { identifier: 'asha', password: 'right-password-1' }, later))).toBe('OK');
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

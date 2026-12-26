// Login, sessions and rate limiting (TECHNICAL_ARCHITECTURE §4, SEC-02…SEC-04). No framework: Node crypto + our tables.
// Framework-free on purpose (takes the Prisma client as an argument) so integration tests can call it directly.
import { createHash, randomBytes } from 'node:crypto';
import type { PrismaClient } from '@/generated/prisma/client';
import { AppError } from '@/server/errors';
import { dummyHash, verifyPassword } from './password';

export const SESSION_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days, whatever the activity
const TOUCH_EVERY_MS = 5 * 60 * 1000; // write lastSeenAt at most every 5 minutes
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
// D-031: wrong passwords allowed per 15 minutes. Username limits reset on a successful sign-in; the IP limit never does.
export const LOGIN_LIMITS = { userIp: 5, user: 20, ip: 30 } as const;
/** @deprecated kept for older tests: the per-username + IP limit */
export const LOGIN_MAX_FAILURES = LOGIN_LIMITS.userIp;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Only what pages need: never the password hash or the shop logo (H6). */
const USER_SELECT = {
  id: true, businessId: true, name: true, username: true, email: true, role: true, active: true, mustChangePw: true,
  business: { select: { name: true, staffCanEditPrice: true, sessionIdleMinutes: true } },
} as const;

/** `ip` must come from a header the hosting platform sets (see clientIp); null = unknown → per-username limit only. */
export interface LoginInput { identifier: string; password: string; ip?: string | null; userAgent?: string | null }

const RATE_MSG = 'Too many wrong attempts. Please wait 15 minutes and try again.';

export interface AttemptLimits { userIp: number; user: number; ip: number }

/** Records an attempt for `id` and counts it, in one short transaction serialised per id by an advisory lock, so parallel
 *  attempts cannot all pass (H1). Over the limit → the row is marked REFUSED (never counted) and RATE_LIMITED is thrown.
 *  Otherwise returns the PENDING row id: call finishAttempt after the slow check. No lock is held during that check. */
export async function startAttempt(db: PrismaClient, id: string, ip: string | null | undefined, now: Date, limits: AttemptLimits = LOGIN_LIMITS) {
  const since = new Date(now.getTime() - LOGIN_WINDOW_MS);
  const attempt = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'login:' + id}))`;
    const row = await tx.loginAttempt.create({ data: { identifier: id, ip: ip ?? null, result: 'PENDING', at: now } });
    // a success clears the username-based counts only: count attempts made after it (by row order, exact)
    const lastOk = await tx.loginAttempt.findFirst({ where: { identifier: id, result: 'SUCCESS' }, orderBy: { id: 'desc' }, select: { id: true } });
    const afterOk = lastOk ? { id: { gt: lastOk.id } } : {};
    const counted = { result: { in: ['PENDING', 'FAILED'] as ('PENDING' | 'FAILED')[] }, at: { gte: since } }; // refused never count (R6)
    const [byUser, byUserIp, byIp] = await Promise.all([
      tx.loginAttempt.count({ where: { ...counted, ...afterOk, identifier: id } }),
      ip ? tx.loginAttempt.count({ where: { ...counted, ...afterOk, identifier: id, ip } }) : 0,
      ip ? tx.loginAttempt.count({ where: { ...counted, ip } }) : 0,
    ]);
    // counts include this attempt, so "> limit" lets exactly `limit` tries through
    const over = byUser > limits.user || byUserIp > limits.userIp || byIp > limits.ip;
    if (over) await tx.loginAttempt.update({ where: { id: row.id }, data: { result: 'REFUSED' } });
    return { id: row.id, over };
  }, { maxWait: 10_000, timeout: 10_000 }); // short, but many parallel sign-ins may queue for the small pool
  if (attempt.over) throw new AppError('RATE_LIMITED', RATE_MSG);
  return attempt.id;
}

export const finishAttempt = (db: PrismaClient, attemptId: bigint, ok: boolean) =>
  db.loginAttempt.update({ where: { id: attemptId }, data: { result: ok ? 'SUCCESS' : 'FAILED' } });

/** Lifts the limit on one account after a proven recovery or an Admin's password reset. Per-IP counts are untouched. */
export const clearAccountLimit = (db: Pick<PrismaClient, 'loginAttempt'>, username: string) =>
  db.loginAttempt.create({ data: { identifier: username, ip: null, result: 'SUCCESS' } });

export async function login(db: PrismaClient, { identifier, password, ip, userAgent }: LoginInput, now = new Date(), verify = verifyPassword) {
  const id = identifier.trim().toLowerCase();
  const found = await db.user.findFirst({ where: { OR: [{ username: id }, { email: id }] }, select: { ...USER_SELECT, passwordHash: true } });
  // counted per account, not per typed text: username and email of one person share one limit
  const attemptId = await startAttempt(db, found?.username ?? id, ip, now);
  const ok = found ? await verify(password, found.passwordHash) : (await verify(password, await dummyHash()), false);
  const success = ok && !!found?.active;
  await finishAttempt(db, attemptId, success);
  // Same message for unknown user, wrong password and deactivated account (SEC-04: no account probing)
  if (!found || !success) throw new AppError('INVALID_LOGIN', 'Wrong username or password.');
  const { passwordHash, ...user } = found;

  const token = randomBytes(32).toString('base64url');
  await db.$transaction(async (tx) => {
    // The row lock makes a password reset or switch-off during the slow check win: otherwise the old password would leave a live session behind.
    const same = await tx.$queryRaw<unknown[]>`SELECT id FROM "User" WHERE id = ${user.id}::uuid AND active AND "passwordHash" = ${passwordHash} FOR SHARE`;
    if (!same.length) throw new AppError('INVALID_LOGIN', 'Wrong username or password.');
    await tx.session.create({
      data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + SESSION_ABSOLUTE_MS), lastSeenAt: now, ip: ip ?? null, userAgent: userAgent?.slice(0, 300) ?? null },
    });
  }, { maxWait: 10_000, timeout: 10_000 });
  // housekeeping: ended sessions and attempts far outside the 15-minute window (they hold IP addresses)
  await db.session.deleteMany({ where: { expiresAt: { lte: now } } });
  await db.loginAttempt.deleteMany({ where: { at: { lt: new Date(now.getTime() - 96 * LOGIN_WINDOW_MS) } } });
  return { token, user };
}

/** Returns the signed-in user, or null when the token is unknown, expired or idle too long (and then deletes it). */
export async function validateSession(db: PrismaClient, token: string | undefined, now = new Date()) {
  if (!token) return null;
  const s = await db.session.findUnique({ where: { tokenHash: hashToken(token) }, select: { id: true, expiresAt: true, lastSeenAt: true, user: { select: USER_SELECT } } });
  if (!s) return null;
  const idleMs = s.user.business.sessionIdleMinutes * 60 * 1000;
  if (s.expiresAt <= now || now.getTime() - s.lastSeenAt.getTime() > idleMs || !s.user.active) {
    await db.session.deleteMany({ where: { id: s.id } });
    return null;
  }
  if (now.getTime() - s.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await db.session.updateMany({ where: { id: s.id }, data: { lastSeenAt: now } }); // updateMany: no error if signed out meanwhile (L7)
  }
  return { sessionId: s.id, user: s.user };
}

export async function logout(db: PrismaClient, token: string | undefined) {
  if (token) await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}

/** SEC-03: deactivating a user or changing a password ends every session of that user at once. */
export async function revokeAllSessions(db: Pick<PrismaClient, 'session'>, userId: string) {
  await db.session.deleteMany({ where: { userId } });
}

export type SignedInUser = NonNullable<Awaited<ReturnType<typeof validateSession>>>['user'];

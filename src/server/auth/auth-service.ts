// Login, sessions and rate limiting (TECHNICAL_ARCHITECTURE §4, SEC-02…SEC-04). No framework: Node crypto + our tables.
// Framework-free on purpose (takes the Prisma client as an argument) so integration tests can call it directly.
import { createHash, randomBytes } from 'node:crypto';
import type { PrismaClient } from '@/generated/prisma/client';
import { AppError } from '@/server/errors';
import { dummyHash, verifyPassword } from './password';

export const SESSION_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days, whatever the activity
const TOUCH_EVERY_MS = 5 * 60 * 1000; // write lastSeenAt at most every 5 minutes
export const LOGIN_WINDOW_MS = 15 * 60 * 1000, LOGIN_MAX_FAILURES = 5;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export interface LoginInput { identifier: string; password: string; ip?: string | null; userAgent?: string | null }

export async function login(db: PrismaClient, { identifier, password, ip, userAgent }: LoginInput, now = new Date()) {
  const id = identifier.trim().toLowerCase();
  const since = new Date(now.getTime() - LOGIN_WINDOW_MS);
  const [byId, byIp] = await Promise.all([
    db.loginAttempt.count({ where: { identifier: id, success: false, at: { gte: since } } }),
    ip ? db.loginAttempt.count({ where: { ip, success: false, at: { gte: since } } }) : 0,
  ]);
  if (byId >= LOGIN_MAX_FAILURES || byIp >= LOGIN_MAX_FAILURES * 4) {
    throw new AppError('RATE_LIMITED', 'Too many wrong attempts. Please wait 15 minutes and try again.');
  }
  const user = await db.user.findFirst({ where: { OR: [{ username: id }, { email: id }] }, include: { business: true } });
  const ok = user ? await verifyPassword(password, user.passwordHash) : (await verifyPassword(password, await dummyHash()), false);
  await db.loginAttempt.create({ data: { identifier: id, ip: ip ?? null, success: ok && !!user?.active, at: now } });
  // Same message for unknown user, wrong password and deactivated account (SEC-04: no account probing)
  if (!user || !ok || !user.active) throw new AppError('INVALID_LOGIN', 'Wrong username or password.');

  const token = randomBytes(32).toString('base64url');
  await db.session.create({
    data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + SESSION_ABSOLUTE_MS), lastSeenAt: now, ip: ip ?? null, userAgent: userAgent?.slice(0, 300) ?? null },
  });
  return { token, user };
}

/** Returns the signed-in user, or null when the token is unknown, expired or idle too long (and then deletes it). */
export async function validateSession(db: PrismaClient, token: string | undefined, now = new Date()) {
  if (!token) return null;
  const s = await db.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: { include: { business: true } } } });
  if (!s) return null;
  const idleMs = s.user.business.sessionIdleMinutes * 60 * 1000;
  if (s.expiresAt <= now || now.getTime() - s.lastSeenAt.getTime() > idleMs || !s.user.active) {
    await db.session.deleteMany({ where: { id: s.id } });
    return null;
  }
  if (now.getTime() - s.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await db.session.update({ where: { id: s.id }, data: { lastSeenAt: now } });
  }
  return { sessionId: s.id, user: s.user };
}

export async function logout(db: PrismaClient, token: string | undefined) {
  if (token) await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}

/** SEC-03: deactivating a user or changing a password ends every session of that user at once. */
export async function revokeAllSessions(db: PrismaClient, userId: string) {
  await db.session.deleteMany({ where: { userId } });
}

export type SignedInUser = NonNullable<Awaited<ReturnType<typeof validateSession>>>['user'];

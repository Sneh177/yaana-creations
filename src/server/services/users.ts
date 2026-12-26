// Users (USR-02): Billing Staff accounts, password resets, and everyone's own password.
import { z } from 'zod';
import type { Db } from '@/server/db';
import { AppError } from '@/server/errors';
import { can } from '@/server/auth/permissions';
import { clearAccountLimit, finishAttempt, hashToken, startAttempt } from '@/server/auth/auth-service';
import { hashPassword, passwordProblem, verifyPassword } from '@/server/auth/password';
import { audit, inTx, isUniqueViolation, zText, type Actor } from './core';

const zPassword = z.string().superRefine((p, ctx) => { const m = passwordProblem(p); if (m) ctx.addIssue({ code: 'custom', message: m }); });
export const newUserSchema = z.object({
  name: zText(120).min(1, 'Enter a name'), password: zPassword, email: z.union([z.literal(''), z.email('Enter a valid email')]).transform((s) => s.toLowerCase() || null),
  username: z.string().trim().min(3, 'Use at least 3 characters').max(40, 'Use 40 characters or fewer').regex(/^[a-zA-Z0-9._-]+$/, 'Use letters, numbers, dot, dash or underscore').transform((s) => s.toLowerCase()),
});
export const resetSchema = z.object({ id: z.uuid(), password: zPassword });
export const ownPasswordSchema = z.object({ current: z.string().min(1, 'Enter your current password').max(200), password: zPassword, confirm: z.string().max(200) })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'The two passwords do not match' });

function adminOnly(actor: Actor) { if (!can(actor, 'user.manage')) throw new AppError('NOT_ALLOWED', 'You do not have permission to do this.'); }
const missing = () => new AppError('NOT_FOUND', 'This user was not found.');

export async function listUsers(db: Db, businessId: string) {
  const rows = await db.user.findMany({
    where: { businessId }, orderBy: [{ active: 'desc' }, { role: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true, username: true, email: true, role: true, active: true, mustChangePw: true, sessions: { orderBy: { lastSeenAt: 'desc' }, take: 1, select: { lastSeenAt: true } } },
  });
  return rows.map(({ sessions, ...u }) => ({ ...u, lastSeen: sessions[0]?.lastSeenAt ?? null }));
}
export type UserView = Awaited<ReturnType<typeof listUsers>>[number];

/** Always Billing Staff. The password is a first one: the person chooses their own at the first sign-in. */
export async function addStaff(db: Db, actor: Actor, v: z.output<typeof newUserSchema>) {
  adminOnly(actor);
  const passwordHash = await hashPassword(v.password);
  try {
    return await inTx(db, async (tx) => {
      const u = await tx.user.create({ data: { businessId: actor.businessId, name: v.name, username: v.username, email: v.email, role: 'STAFF', passwordHash, mustChangePw: true } });
      await audit(tx, actor, 'user.create', 'User', u.id, { after: { name: v.name, username: v.username, email: v.email, role: 'STAFF' } });
      return { id: u.id };
    });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const taken = (await db.user.findUnique({ where: { username: v.username }, select: { id: true } })) ? 'username' : 'email';
    throw new AppError('CONFLICT', `This ${taken} is already used.`, { [taken]: 'Already used' });
  }
}

/** Ends every session of the user and lifts a sign-in block. Your own password is changed on /settings/password, where the current one is asked. */
export async function resetPassword(db: Db, actor: Actor, v: z.output<typeof resetSchema>) {
  adminOnly(actor);
  if (v.id === actor.id) throw new AppError('VALIDATION', 'Change your own password on the “Change password” page.');
  const passwordHash = await hashPassword(v.password);
  await inTx(db, async (tx) => {
    const u = await tx.user.findFirst({ where: { id: v.id, businessId: actor.businessId } });
    if (!u) throw missing();
    await tx.user.update({ where: { id: u.id }, data: { passwordHash, mustChangePw: true } });
    await tx.session.deleteMany({ where: { userId: u.id } });
    await clearAccountLimit(tx, u.username);
    await audit(tx, actor, 'user.reset_password', 'User', u.id, { after: { name: u.name } });
  });
}

export async function setUserActive(db: Db, actor: Actor, v: { id: string; active: boolean }) {
  adminOnly(actor);
  if (v.id === actor.id && !v.active) throw new AppError('VALIDATION', 'You cannot switch off your own account.');
  await inTx(db, async (tx) => {
    // lock all Admins first: two Admins switching each other off at once must not leave the shop without one
    await tx.$queryRaw`SELECT id FROM "User" WHERE "businessId" = ${actor.businessId}::uuid AND role = 'ADMIN' ORDER BY id FOR UPDATE`;
    const u = await tx.user.findFirst({ where: { id: v.id, businessId: actor.businessId } });
    if (!u) throw missing();
    if (u.active === v.active) return;
    if (!v.active && u.role === 'ADMIN' && (await tx.user.count({ where: { businessId: actor.businessId, role: 'ADMIN', active: true, id: { not: u.id } } })) === 0)
      throw new AppError('CONFLICT', 'This is the last active Admin. The shop needs at least one.');
    await tx.user.update({ where: { id: u.id }, data: { active: v.active } });
    if (!v.active) await tx.session.deleteMany({ where: { userId: u.id } });
    await audit(tx, actor, v.active ? 'user.activate' : 'user.deactivate', 'User', u.id, { after: { name: u.name } });
  });
}

/** Any signed-in user. Needs the current password (limited like sign-in) and ends that user's other sessions. */
export async function changeOwnPassword(db: Db, me: { id: string; businessId: string }, v: z.output<typeof ownPasswordSchema>, o: { sessionToken: string; ip?: string | null }) {
  const u = await db.user.findFirst({ where: { id: me.id, businessId: me.businessId, active: true }, select: { username: true, passwordHash: true } });
  if (!u) throw missing();
  const attempt = await startAttempt(db, `${u.username}!password`, o.ip, new Date(), { userIp: 5, user: 5, ip: 30 }); // "!" cannot be in a username, so this never blocks sign-in
  const ok = await verifyPassword(v.current, u.passwordHash);
  await finishAttempt(db, attempt, ok);
  if (!ok) throw new AppError('VALIDATION', 'The current password is not right.', { current: 'This is not your current password' });
  if (v.password === v.current) throw new AppError('VALIDATION', 'Choose a password different from the current one.', { password: 'Choose a different password' });
  const passwordHash = await hashPassword(v.password);
  await inTx(db, async (tx) => {
    // the old hash in the filter: if an Admin reset the password meanwhile, that reset wins
    const n = await tx.user.updateMany({ where: { id: me.id, active: true, passwordHash: u.passwordHash }, data: { passwordHash, mustChangePw: false } });
    if (n.count !== 1) throw new AppError('CONFLICT', 'Your password was changed meanwhile. Please sign in again.');
    await tx.session.deleteMany({ where: { userId: me.id, tokenHash: { not: hashToken(o.sessionToken) } } });
    await audit(tx, me, 'user.change_password', 'User', me.id);
  });
}

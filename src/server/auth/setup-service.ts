// H9 (docs/PHASE6_PLAN.md §1b): first-Admin setup and Admin password recovery on a live site, without a seed script.
// Each is switched on by a one-time code in the server environment (SETUP_TOKEN / ADMIN_RECOVERY_TOKEN, ≥ 32 characters).
// The code is sent in the form body only, compared in constant time, limited like sign-in, and works once: its SHA-256 is
// stored in the audit row the action writes (append-only), and a code with an audit row is never accepted again.
// Framework-free (takes the Prisma client and the environment) so integration tests call it directly.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { PrismaClient } from '@/generated/prisma/client';
import { AppError } from '@/server/errors';
import { clearAccountLimit, finishAttempt, revokeAllSessions, startAttempt } from './auth-service';
import { hashPassword, passwordProblem } from './password';

export type SetupKind = 'setup' | 'recover';
type Env = Record<string, string | undefined>;
export const TOKEN_MIN_LENGTH = 32;
const ENV_NAME: Record<SetupKind, string> = { setup: 'SETUP_TOKEN', recover: 'ADMIN_RECOVERY_TOKEN' };
const AUDIT_ACTION: Record<SetupKind, string> = { setup: 'setup.first_admin', recover: 'admin.recover' };
// 5 per IP and 20 in total per 15 minutes (the "username" bucket is the page itself)
const LIMITS = { userIp: 5, user: 20, ip: 30 };
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const warned = new Set<SetupKind>();

/** The configured code, or null when unset or too short (then the page is 404 and a warning is logged, without the code). */
export function configuredToken(kind: SetupKind, env: Env = process.env): string | null {
  const t = env[ENV_NAME[kind]]?.trim();
  if (!t) return null;
  if (t.length < TOKEN_MIN_LENGTH) {
    if (!warned.has(kind)) {
      warned.add(kind);
      console.warn(JSON.stringify({ level: 'warn', msg: `${ENV_NAME[kind]} is shorter than ${TOKEN_MIN_LENGTH} characters; the ${kind} page stays off` }));
    }
    return null;
  }
  return t;
}

async function tokenUsed(db: Pick<PrismaClient, 'auditLog'>, kind: SetupKind, token: string) {
  return (await db.auditLog.count({ where: { action: AUDIT_ACTION[kind], after: { path: ['tokenHash'], equals: sha256(token) } } })) > 0;
}

/** Whether the page exists right now: code set and long enough, not used yet, and (setup) no user / (recover) an active Admin. */
export async function isAvailable(db: PrismaClient, kind: SetupKind, env: Env = process.env) {
  const token = configuredToken(kind, env);
  if (!token || (await tokenUsed(db, kind, token))) return false;
  return kind === 'setup' ? (await db.user.count()) === 0 : (await db.user.count({ where: { role: 'ADMIN', active: true } })) > 0;
}

const gone = () => new AppError('NOT_FOUND', 'This page is not available.');

/** Checks availability, the attempt limit and the code (constant time). Returns the attempt id to finish afterwards. */
async function checkCode(db: PrismaClient, kind: SetupKind, given: string, ip: string | null | undefined, env: Env, now: Date) {
  const token = configuredToken(kind, env);
  if (!token || !(await isAvailable(db, kind, env))) throw gone();
  const attemptId = await startAttempt(db, `${kind}!code`, ip, now, LIMITS); // "!" cannot appear in a username
  const ok = timingSafeEqual(Buffer.from(sha256(given.trim())), Buffer.from(sha256(token)));
  if (!ok) {
    await finishAttempt(db, attemptId, false);
    throw new AppError('VALIDATION', 'That code is not right.', { token: 'That code is not right.' });
  }
  return { attemptId, token };
}

function checkPassword(password: string, confirm: string) {
  const problem = passwordProblem(password) ?? (password === confirm ? null : 'The two passwords do not match.');
  if (problem) throw new AppError('VALIDATION', problem, { password: problem });
}

export interface SetupInput {
  token: string; shopName: string; stateCode: string; adminName: string; username: string; password: string; confirm: string; ip?: string | null;
}

/** Creates the shop and its first Admin. Only while no user exists; two at once → exactly one succeeds (advisory lock). */
export async function completeSetup(db: PrismaClient, input: SetupInput, env: Env = process.env, now = new Date()) {
  const { attemptId, token } = await checkCode(db, 'setup', input.token, input.ip, env, now);
  checkPassword(input.password, input.confirm);
  const username = input.username.trim().toLowerCase();
  const passwordHash = await hashPassword(input.password);
  const admin = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('yc:setup'))`;
    if ((await tx.user.count()) > 0 || (await tokenUsed(tx, 'setup', token))) throw gone();
    const business = await tx.business.create({ data: { name: input.shopName.trim(), stateCode: input.stateCode } });
    const user = await tx.user.create({ data: { businessId: business.id, name: input.adminName.trim(), username, role: 'ADMIN', passwordHash } });
    await tx.auditLog.create({ data: {
      businessId: business.id, userId: user.id, action: AUDIT_ACTION.setup, entityType: 'User', entityId: user.id, ip: input.ip ?? null,
      after: { tokenHash: sha256(token), username, shopName: business.name },
    } });
    return user;
  });
  await finishAttempt(db, attemptId, true);
  return { userId: admin.id, username };
}

export interface RecoverInput { token: string; username: string; password: string; confirm: string; ip?: string | null }

/** Sets a new password for an active Admin and ends all that Admin's sessions (SEC-03). The code works once. */
export async function recoverAdmin(db: PrismaClient, input: RecoverInput, env: Env = process.env, now = new Date()) {
  const { attemptId, token } = await checkCode(db, 'recover', input.token, input.ip, env, now);
  const id = input.username.trim().toLowerCase();
  const admin = await db.user.findFirst({ where: { OR: [{ username: id }, { email: id }], role: 'ADMIN', active: true }, select: { id: true, businessId: true, username: true } });
  if (!admin) {
    await finishAttempt(db, attemptId, false);
    throw new AppError('VALIDATION', 'No active Admin has that username.', { username: 'No active Admin has that username.' });
  }
  checkPassword(input.password, input.confirm);
  const passwordHash = await hashPassword(input.password);
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('yc:recover'))`;
    if (await tokenUsed(tx, 'recover', token)) throw gone();
    await tx.user.update({ where: { id: admin.id }, data: { passwordHash, mustChangePw: false } });
    await revokeAllSessions(tx, admin.id);
    await clearAccountLimit(tx, admin.username);
    await tx.auditLog.create({ data: {
      businessId: admin.businessId, userId: admin.id, action: AUDIT_ACTION.recover, entityType: 'User', entityId: admin.id, ip: input.ip ?? null,
      after: { tokenHash: sha256(token) },
    } });
  });
  await finishAttempt(db, attemptId, true);
  return { userId: admin.id };
}

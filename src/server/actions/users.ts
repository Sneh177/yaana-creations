'use server';
import { cookies, headers } from 'next/headers';
import { z } from 'zod';
import { runAction } from '@/server/action';
import { clientIp } from '@/server/auth/client-ip';
import { getCurrentUser, SESSION_COOKIE } from '@/server/auth/current-user';
import { getDb } from '@/server/db';
import { AppError, toResult, type Result } from '@/server/errors';
import * as s from '@/server/services/users';

export async function addStaff(input: z.input<typeof s.newUserSchema>) { return runAction('user.manage', s.newUserSchema, input, ({ db, user }, v) => s.addStaff(db, user, v)); }
export async function resetPassword(input: z.input<typeof s.resetSchema>) { return runAction('user.manage', s.resetSchema, input, async ({ db, user }, v) => { await s.resetPassword(db, user, v); return null; }); }
export async function setUserActive(input: { id: string; active: boolean }) {
  return runAction('user.manage', z.object({ id: z.uuid(), active: z.boolean() }), input, async ({ db, user }, v) => { await s.setUserActive(db, user, v); return null; });
}
/** Not runAction: authorize() refuses people who must first choose their own password, and this is where they do it. */
export async function changeOwnPassword(input: z.input<typeof s.ownPasswordSchema>): Promise<Result<null>> {
  try {
    const user = await getCurrentUser(), sessionToken = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!user || !sessionToken) throw new AppError('SESSION_EXPIRED', 'Your session has ended. Please sign in again.');
    const p = s.ownPasswordSchema.safeParse(input);
    if (!p.success) throw new AppError('VALIDATION', p.error.issues[0]!.message, Object.fromEntries(p.error.issues.map((i) => [i.path.join('.'), i.message])));
    await s.changeOwnPassword(await getDb(), user, p.data, { sessionToken, ip: clientIp(await headers()) });
    return { ok: true, data: null };
  } catch (e) { return toResult(e, { action: 'change-password' }); }
}

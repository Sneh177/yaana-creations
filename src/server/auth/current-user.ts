// Request-level helpers: read the session cookie, and enforce sign-in + permissions in pages and actions.
import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb } from '@/server/db';
import { AppError } from '@/server/errors';
import { validateSession, SESSION_ABSOLUTE_MS } from './auth-service';
import { can, type Action } from './permissions';
import { cookieSecure } from './cookie';

export const SESSION_COOKIE = 'yc_session';

export async function setSessionCookie(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure(),
    path: '/',
    maxAge: SESSION_ABSOLUTE_MS / 1000,
  });
}

export async function clearSessionCookie() { (await cookies()).delete(SESSION_COOKIE); }

/** The signed-in user for this request (deduplicated per request), or null. */
export const getCurrentUser = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const s = await validateSession(await getDb(), token);
  return s?.user ?? null;
});

/** For pages: send to /login when signed out. */
export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return user;
}

/** For pages: the user may see this page, otherwise show the "not allowed" page. */
export async function requirePermission(action: Action) {
  const user = await requireUser();
  if (user.mustChangePw) redirect('/settings/password'); // a password set by the Admin must be replaced first
  if (!can(user, action)) redirect('/not-allowed');
  return user;
}

/** For Server Actions / Route Handlers: throws AppError instead of redirecting. */
export async function authorize(action: Action) {
  const user = await getCurrentUser();
  if (!user) throw new AppError('SESSION_EXPIRED', 'Your session has ended. Please sign in again.');
  if (user.mustChangePw) throw new AppError('NOT_ALLOWED', 'Please choose your own password first.');
  if (!can(user, action)) throw new AppError('NOT_ALLOWED', 'You do not have permission to do this.');
  return user;
}

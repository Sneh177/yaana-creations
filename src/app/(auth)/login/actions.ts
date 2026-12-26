'use server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getDb } from '@/server/db';
import { login } from '@/server/auth/auth-service';
import { setSessionCookie } from '@/server/auth/current-user';
import { toResult } from '@/server/errors';
import { safeNext } from '@/lib/safe-next';
import { clientIp } from '@/server/auth/client-ip';

const schema = z.object({
  identifier: z.string().trim().min(1, 'Enter your username or email').max(120),
  password: z.string().min(1, 'Enter your password').max(200),
  next: z.string().max(4000).optional(), // safeNext drops anything over 200 characters (L6)
});

export interface LoginState { message?: string; fieldErrors?: Record<string, string>; identifier?: string }

export async function loginAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const raw = { identifier: String(form.get('identifier') ?? ''), password: String(form.get('password') ?? ''), next: String(form.get('next') ?? '') };
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0])] ??= i.message;
    return { fieldErrors, identifier: raw.identifier }; // keep what the user typed (never the password)
  }
  const h = await headers();
  const ip = clientIp(h);
  let dest = '/dashboard';
  try {
    const { token, user } = await login(await getDb(), { identifier: parsed.data.identifier, password: parsed.data.password, ip, userAgent: h.get('user-agent') });
    await setSessionCookie(token);
    // only same-site paths; staff start on Billing
    dest = safeNext(parsed.data.next) ?? (user.role === 'STAFF' ? '/pos' : '/dashboard');
  } catch (e) {
    const r = toResult(e, { action: 'login' });
    return { message: r.ok ? undefined : r.message, identifier: raw.identifier };
  }
  redirect(dest);
}

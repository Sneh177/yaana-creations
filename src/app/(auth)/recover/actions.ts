'use server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getDb } from '@/server/db';
import { clientIp } from '@/server/auth/client-ip';
import { recoverAdmin } from '@/server/auth/setup-service';
import { toResult } from '@/server/errors';
import type { FormState } from '../form-state';

const schema = z.object({
  token: z.string().trim().min(1, 'Enter the recovery code').max(500),
  username: z.string().trim().min(1, 'Enter the Admin username').max(120),
  password: z.string().min(1, 'Enter a new password').max(200),
  confirm: z.string().max(200),
});

// The code is read from the form body only — never from the URL (H9).
export async function recoverAction(_prev: FormState, form: FormData): Promise<FormState> {
  const raw = Object.fromEntries(Object.keys(schema.shape).map((k) => [k, String(form.get(k) ?? '')]));
  const values = { username: raw.username! };
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0])] ??= i.message;
    return { fieldErrors, values };
  }
  try {
    await recoverAdmin(await getDb(), { ...parsed.data, ip: clientIp(await headers()) });
  } catch (e) {
    const r = toResult(e, { action: 'recover' });
    return r.ok ? {} : { message: r.message, fieldErrors: r.fieldErrors, values };
  }
  redirect('/login');
}

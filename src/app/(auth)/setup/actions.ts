'use server';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getDb } from '@/server/db';
import { clientIp } from '@/server/auth/client-ip';
import { completeSetup } from '@/server/auth/setup-service';
import { toResult } from '@/server/errors';
import type { FormState } from '../form-state';

const schema = z.object({
  token: z.string().trim().min(1, 'Enter the setup code').max(500),
  shopName: z.string().trim().min(1, 'Enter the shop name').max(120),
  stateCode: z.string().trim().regex(/^\d{2}$/, 'Enter the 2-digit GST state code, e.g. 24 for Gujarat'),
  adminName: z.string().trim().min(1, 'Enter your name').max(120),
  username: z.string().trim().min(3, 'Use at least 3 characters').max(40).regex(/^[a-zA-Z0-9._-]+$/, 'Use letters, numbers, dot, dash or underscore'),
  password: z.string().min(1, 'Enter a password').max(200),
  confirm: z.string().max(200),
});

// The code is read from the form body only — never from the URL (H9).
export async function setupAction(_prev: FormState, form: FormData): Promise<FormState> {
  const raw = Object.fromEntries(Object.keys(schema.shape).map((k) => [k, String(form.get(k) ?? '')]));
  const values = { shopName: raw.shopName!, stateCode: raw.stateCode!, adminName: raw.adminName!, username: raw.username! }; // never codes or passwords
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0])] ??= i.message;
    return { fieldErrors, values };
  }
  try {
    await completeSetup(await getDb(), { ...parsed.data, ip: clientIp(await headers()) });
  } catch (e) {
    const r = toResult(e, { action: 'setup' });
    return r.ok ? {} : { message: r.message, fieldErrors: r.fieldErrors, values };
  }
  redirect('/login');
}

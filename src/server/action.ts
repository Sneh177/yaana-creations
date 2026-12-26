// One wrapper for every Server Action (API_SPECIFICATION §1): sign-in + permission → validation → service → plain Result.
import 'server-only';
import type { z } from 'zod';
import { getDb, type Db } from './db';
import { AppError, toResult, type Result } from './errors';
import { authorize } from './auth/current-user';
import type { Action } from './auth/permissions';

export type ActionUser = Awaited<ReturnType<typeof authorize>>;
export interface Ctx { db: Db; user: ActionUser }

/** Usage in a 'use server' file: `export async function saveX(input: unknown) { return runAction('x.manage', schema, input, (ctx, v) => saveXService(ctx, v)); }` */
export async function runAction<S extends z.ZodType, T>(permission: Action, schema: S, input: unknown, fn: (ctx: Ctx, value: z.infer<S>) => Promise<T>): Promise<Result<T>> {
  try {
    const user = await authorize(permission);
    if (JSON.stringify(input)?.includes('\\u0000')) throw new AppError('VALIDATION', 'Please remove the unreadable character and try again.'); // PostgreSQL cannot store it
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const i of parsed.error.issues) fieldErrors[i.path.join('.')] ??= i.message;
      throw new AppError('VALIDATION', parsed.error.issues[0]?.message ?? 'Please check the form.', fieldErrors);
    }
    return { ok: true, data: await fn({ db: await getDb(), user }, parsed.data) };
  } catch (e) {
    return toResult(e, { permission });
  }
}

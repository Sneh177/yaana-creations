// Stable error codes (TECHNICAL_ARCHITECTURE §14). Services throw AppError; actions return a Result.
export type ErrorCode =
  | 'VALIDATION' | 'NOT_ALLOWED' | 'NOT_FOUND' | 'STOCK_INSUFFICIENT' | 'CONFLICT' | 'ALREADY_CANCELLED'
  | 'RETURN_QTY_EXCEEDED' | 'SESSION_EXPIRED' | 'RATE_LIMITED' | 'INVALID_LOGIN' | 'INTERNAL'
  | 'NEEDS_CONFIRM'; // nothing saved: show `details`, ask, and send again with the confirmation

export class AppError extends Error {
  constructor(public code: ErrorCode, message: string, public fieldErrors?: Record<string, string>, public details?: unknown) { super(message); }
}

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; code: ErrorCode; message: string; fieldErrors?: Record<string, string>; details?: unknown };

/** What may be logged of an unexpected error. Database messages can quote what was typed (names, phones, even a password hash):
 *  only the last line is kept, without quoted values, plus where in our code it happened. */
function forLog(e: unknown) {
  if (!(e instanceof Error)) return { error: typeof e };
  const last = e.message.trim().split('\n').pop()!.replace(/"[^"]*"|'[^']*'/g, '…').slice(0, 300);
  return { error: `${e.name}: ${last}`, code: (e as { code?: unknown }).code, at: /at .*[\\/]src[\\/](?!generated).*/.exec(e.stack ?? '')?.[0] };
}

/** Map anything thrown to a Result. Unexpected errors are logged with a reference the user can quote. */
export function toResult(e: unknown, context: Record<string, unknown> = {}): Result<never> {
  if (e instanceof AppError) return { ok: false, code: e.code, message: e.message, fieldErrors: e.fieldErrors, details: e.details };
  const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
  // SEC-15: log the error and context ids only — never passwords, tokens or customer data
  console.error(JSON.stringify({ level: 'error', ref, ...context, ...forLog(e) }));
  return { ok: false, code: 'INTERNAL', message: `Something went wrong. Please try again (ref ${ref}).` };
}

// Stable error codes (TECHNICAL_ARCHITECTURE §14). Services throw AppError; actions return a Result.
export type ErrorCode =
  | 'VALIDATION' | 'NOT_ALLOWED' | 'NOT_FOUND' | 'STOCK_INSUFFICIENT' | 'CONFLICT' | 'ALREADY_CANCELLED'
  | 'RETURN_QTY_EXCEEDED' | 'SESSION_EXPIRED' | 'RATE_LIMITED' | 'INVALID_LOGIN' | 'INTERNAL';

export class AppError extends Error {
  constructor(public code: ErrorCode, message: string, public fieldErrors?: Record<string, string>) { super(message); }
}

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; code: ErrorCode; message: string; fieldErrors?: Record<string, string> };

/** Map anything thrown to a Result. Unexpected errors are logged with a reference the user can quote. */
export function toResult(e: unknown, context: Record<string, unknown> = {}): Result<never> {
  if (e instanceof AppError) return { ok: false, code: e.code, message: e.message, fieldErrors: e.fieldErrors };
  const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
  // SEC-15: log the error and context ids only — never passwords, tokens or customer data
  console.error(JSON.stringify({ level: 'error', ref, ...context, error: e instanceof Error ? e.message : String(e) }));
  return { ok: false, code: 'INTERNAL', message: `Something went wrong. Please try again (ref ${ref}).` };
}

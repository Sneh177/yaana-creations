// SEC-09 / H3: every POST Route Handler must come from our own pages. (Server Actions get Next's own origin check.)
/** True only when the Origin header's host equals the request's Host header. Missing, "null" or malformed Origin → false. */
export function sameOrigin(req: Request, trustForwardedHost = process.env.TRUST_FORWARDED_HOST === 'true'): boolean {
  const origin = req.headers.get('origin');
  // x-forwarded-host only once the hosting platform is confirmed to set it (Phase 9)
  const host = (trustForwardedHost && req.headers.get('x-forwarded-host')) || req.headers.get('host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host.split(',')[0]!.trim().toLowerCase();
  } catch {
    return false; // "null" and other unparsable values
  }
}

export const forbidden = () => Response.json({ ok: false, code: 'NOT_ALLOWED', message: 'Not allowed.' }, { status: 403 });

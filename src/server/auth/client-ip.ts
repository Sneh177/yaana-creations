// D-031 / H2: the client IP is trusted only from a header the hosting platform is confirmed to set (TRUSTED_IP_HEADER).
// Unset (local today; Amplify until checked in Phase 9) → null, and sign-in uses only the per-username limit.
// Never the first X-Forwarded-For value: the browser can write that.
export function clientIp(h: Headers, header = process.env.TRUSTED_IP_HEADER): string | null {
  const name = header?.trim().toLowerCase();
  if (!name) return null;
  // a proxy appends the address it saw, so the last value is the one it vouches for
  const v = h.get(name)?.split(',').pop()?.trim();
  return v ? v.slice(0, 64) : null;
}

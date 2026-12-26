// Where to go after sign-in: only a path on this site. Browsers treat "\" and tabs/newlines in URLs loosely,
// so a plain startsWith('/') check can be tricked into another site ("/\evil.example") — parse like a browser instead.
const ORIGIN = 'http://same-site.invalid';

const MAX_NEXT = 200; // longer links are dropped, not an error (L6)

export function safeNext(next: string | null | undefined): string | null {
  if (!next || next.length > MAX_NEXT || !next.startsWith('/')) return null;
  let u: URL;
  try { u = new URL(next, ORIGIN); } catch { return null; }
  if (u.origin !== ORIGIN) return null;
  const path = u.pathname + u.search + u.hash;
  // "/.//evil.example" parses to pathname "//evil.example", which a browser would read as another host
  if (!path.startsWith('/') || path.startsWith('//')) return null;
  return path;
}

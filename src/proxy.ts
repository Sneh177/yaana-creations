// Fast first check only: no session cookie → go to /login. The real check (valid, unexpired session; role)
// runs on the server in every page, Server Action and Route Handler (requireUser / authorize).
import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  // PostgreSQL text cannot hold a zero byte: refuse it here instead of an error page from every search box
  if (request.url.includes('%00')) return new NextResponse('Bad request', { status: 400 });
  if (!request.cookies.has('yc_session')) {
    // API callers get a plain 401, not a redirect to an HTML page (L13)
    if (request.nextUrl.pathname.startsWith('/api/')) {
      return NextResponse.json({ ok: false, code: 'SESSION_EXPIRED', message: 'Please sign in.' }, { status: 401 });
    }
    // A Server Action refuses with SESSION_EXPIRED itself, which the screen can show; a redirect would look like a lost connection
    if (request.method === 'POST' && request.headers.has('next-action')) return NextResponse.next();
    const url = new URL('/login', request.url);
    if (request.nextUrl.pathname !== '/') url.searchParams.set('next', request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // everything except the sign-in, first-Admin setup and recovery pages (H9), shared bill links (secret token, PRT-05), health check, static files and brand assets
  matcher: ['/((?!login$|setup$|recover$|share/|api/health|_next/static|_next/image|brand/|favicon.ico|icon|apple-icon|manifest.webmanifest).*)'],
};

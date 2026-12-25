// Fast first check only: no session cookie → go to /login. The real check (valid, unexpired session; role)
// runs on the server in every page, Server Action and Route Handler (requireUser / authorize).
import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  if (!request.cookies.has('yc_session')) {
    const url = new URL('/login', request.url);
    if (request.nextUrl.pathname !== '/') url.searchParams.set('next', request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // everything except the login page, health check, static files and brand assets
  matcher: ['/((?!login|api/health|_next/static|_next/image|brand/|favicon.ico|icon|apple-icon|manifest.webmanifest).*)'],
};

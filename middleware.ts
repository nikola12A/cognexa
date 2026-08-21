import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, sessionToken, timingSafeEqual } from '@/lib/auth/gate';
import { buildNextParam } from '@/lib/auth/redirect';

const PUBLIC_PATHS = new Set(['/login', '/api/auth/login']);

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();

  const password = process.env.APP_PASSWORD;
  if (!password) {
    return NextResponse.json({ error: 'Server is not configured.' }, { status: 500 });
  }

  const presented = req.cookies.get(SESSION_COOKIE)?.value ?? '';
  const expected = await sessionToken(password);
  if (presented && timingSafeEqual(presented, expected)) return NextResponse.next();

  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = `?next=${encodeURIComponent(buildNextParam(pathname, search))}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};

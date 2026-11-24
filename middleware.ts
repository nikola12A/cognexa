import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE } from '@/lib/auth/gate';
import { ROLE_HEADER, guestMayAccess, roleForCookie } from '@/lib/auth/roles';
import { buildNextParam } from '@/lib/auth/redirect';

const PUBLIC_PATHS = new Set(['/login', '/api/auth/login', '/api/auth/logout']);

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();

  const passwords = { admin: process.env.APP_PASSWORD, guest: process.env.GUEST_PASSWORD };
  if (!passwords.admin) {
    return NextResponse.json({ error: 'Server is not configured.' }, { status: 500 });
  }

  const role = await roleForCookie(req.cookies.get(SESSION_COOKIE)?.value, passwords);

  if (!role) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = `?next=${encodeURIComponent(buildNextParam(pathname, search))}`;
    return NextResponse.redirect(url);
  }

  // Guests: read-only. Admin-only APIs answer 403; admin-only pages send the guest
  // back to the chat rather than showing an error page.
  if (role === 'guest' && !guestMayAccess(pathname, req.method)) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'Само администратор може да прави това. / Admin only.' },
        { status: 403 },
      );
    }
    const url = req.nextUrl.clone();
    url.pathname = '/chat';
    url.search = '';
    return NextResponse.redirect(url);
  }

  // Pass the verified role to server components. Set on the REQUEST headers and
  // always overwritten, so a client-supplied header of the same name is ignored.
  const headers = new Headers(req.headers);
  headers.set(ROLE_HEADER, role);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};

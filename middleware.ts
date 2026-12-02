import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE } from '@/lib/auth/gate';
import { verifySession } from '@/lib/auth/codes';
import {
  IDENTITY_HEADERS, OWNER_HEADER, ROLE_HEADER, TENANT_HEADER, TENANT_NAME_HEADER, USER_HEADER, USER_NAME_HEADER,
  guestMayAccess, ownerOnlyPath, permissionLevel, type AccountRole,
} from '@/lib/auth/roles';
import { buildNextParam } from '@/lib/auth/redirect';

const PUBLIC_PATHS = new Set(['/login', '/api/auth/login', '/api/auth/logout', '/register', '/api/auth/register']);

type Live = { active: boolean; firmActive: boolean; epoch: number; tenantId: string; role: AccountRole; name: string; tenantName: string };

/**
 * The person's CURRENT row, so a deactivation or a code reset ends a session within
 * CACHE_MS rather than at cookie expiry. Cached per server instance to keep a database
 * round trip off most requests. Plain fetch to PostgREST: no SDK in the request path.
 */
const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; live: Live | null }>();

async function livePerson(userId: string): Promise<Live | null> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.live;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase environment variables are not set');
  const res = await fetch(`${url}/rest/v1/app_users?id=eq.${userId}&select=active,session_epoch,tenant_id,role,name,tenants(name,active)`, {
    headers: { apikey: key, authorization: `Bearer ${key}` },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`identity lookup ${res.status}`);
  const rows = (await res.json()) as { active: boolean; session_epoch: number; tenant_id: string; role: AccountRole; name: string; tenants: { name: string; active: boolean } | null }[];
  const r = rows[0];
  const live = r ? { active: r.active, firmActive: r.tenants?.active !== false, epoch: r.session_epoch, tenantId: r.tenant_id, role: r.role, name: r.name, tenantName: r.tenants?.name ?? '' } : null;
  if (cache.size > 5000) cache.clear();
  cache.set(userId, { at: Date.now(), live });
  return live;
}

function signIn(req: NextRequest, clearCookie: boolean) {
  const { pathname, search } = req.nextUrl;
  let res: NextResponse;
  if (pathname.startsWith('/api/')) {
    res = NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  } else {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = `?next=${encodeURIComponent(buildNextParam(pathname, search))}`;
    res = NextResponse.redirect(url);
  }
  if (clearCookie) res.cookies.set(SESSION_COOKIE, '', { path: '/', maxAge: 0 });
  return res;
}

function forbidden(req: NextRequest, message: string) {
  if (req.nextUrl.pathname.startsWith('/api/')) return NextResponse.json({ error: message }, { status: 403 });
  const url = req.nextUrl.clone();
  url.pathname = '/chat';
  url.search = '';
  return NextResponse.redirect(url);
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Identity headers are the server's to set. Strip any a client sent, on every path.
  const headers = new Headers(req.headers);
  for (const h of IDENTITY_HEADERS) headers.delete(h);
  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next({ request: { headers } });
  // TEMPORARY (to be reverted): jury-account restore page, preview only (behind Vercel Authentication).
  if (process.env.VERCEL_ENV === 'preview' && (pathname === '/restore-jury' || pathname === '/api/restore-jury')) {
    return NextResponse.next({ request: { headers } });
  }

  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) return NextResponse.json({ error: 'Server is not configured.' }, { status: 500 });

  const cookie = req.cookies.get(SESSION_COOKIE)?.value;
  const session = await verifySession(cookie, secret);
  if (!session) return signIn(req, Boolean(cookie));

  let live: Live | null;
  try {
    live = await livePerson(session.u);
  } catch (err) {
    console.error('[AUTH] identity lookup failed', err);
    return NextResponse.json({ error: 'Временна грешка. Опитайте отново.' }, { status: 503 });
  }
  // Deactivated (the person or the whole firm), code reset since sign-in, moved firm, or deleted: the session is over.
  if (!live || !live.active || !live.firmActive || live.epoch !== session.e || live.tenantId !== session.t) return signIn(req, true);

  const role = permissionLevel(live.role);
  if (ownerOnlyPath(pathname) && live.role !== 'owner') return forbidden(req, 'Само собственикът на платформата.');
  if (role === 'guest' && !guestMayAccess(pathname, req.method)) return forbidden(req, 'Само администратор може да прави това.');

  headers.set(ROLE_HEADER, role);
  headers.set(TENANT_HEADER, live.tenantId);
  headers.set(USER_HEADER, session.u);
  headers.set(OWNER_HEADER, live.role === 'owner' ? '1' : '0');
  headers.set(USER_NAME_HEADER, encodeURIComponent(live.name));
  headers.set(TENANT_NAME_HEADER, encodeURIComponent(live.tenantName));
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};

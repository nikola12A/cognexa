/**
 * Two-password access: an ADMIN password (`APP_PASSWORD`, the original gate) and an
 * optional GUEST password (`GUEST_PASSWORD`).
 *
 * - admin: everything.
 * - guest: ask questions and search — nothing that uploads, edits, deletes or
 *   manages clients. Meant for demos and for handing a read-only login to someone.
 *
 * The session cookie holds a role-specific SHA-256 token derived from the
 * password, so the cookie alone says which role it is, and changing either
 * password signs out everyone holding that role. The admin token keeps the
 * original `cognexa-v1:` derivation, so sessions issued before roles existed stay
 * valid as admin sessions.
 *
 * Pure and runtime-agnostic (Web Crypto only): imported by the middleware, the
 * login route, the header, and the tests. Never import `server-only` here.
 */

export type Role = 'admin' | 'guest';

/**
 * Request header carrying the caller's verified role from the middleware to server
 * components. The middleware ALWAYS overwrites it, so a client cannot forge it.
 */
export const ROLE_HEADER = 'x-cognexa-role';

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** The cookie value for a role. Admin keeps the pre-roles derivation. */
export function roleToken(role: Role, password: string): Promise<string> {
  return sha256Hex(role === 'admin' ? `cognexa-v1:${password}` : `cognexa-guest-v1:${password}`);
}

/** Length-independent, value-constant-time string compare. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type Passwords = { admin: string | undefined; guest: string | undefined };

/**
 * The guest password is honoured only when it is set AND differs from the admin
 * password: if both were equal, one password would map to two roles.
 */
function guestEnabled(p: Passwords): p is { admin: string; guest: string } {
  return Boolean(p.admin && p.guest && p.guest !== p.admin);
}

/** Which role a typed password grants, or null. Admin is checked first. */
export async function roleForPassword(presented: string, p: Passwords): Promise<Role | null> {
  if (!p.admin || !presented) return null;
  const typedAdmin = await roleToken('admin', presented);
  if (timingSafeEqual(typedAdmin, await roleToken('admin', p.admin))) return 'admin';
  if (guestEnabled(p)) {
    const typedGuest = await roleToken('guest', presented);
    if (timingSafeEqual(typedGuest, await roleToken('guest', p.guest))) return 'guest';
  }
  return null;
}

/** Which role a session cookie carries, or null for no/invalid session. */
export async function roleForCookie(cookie: string | undefined, p: Passwords): Promise<Role | null> {
  if (!cookie || !p.admin) return null;
  if (timingSafeEqual(cookie, await roleToken('admin', p.admin))) return 'admin';
  if (guestEnabled(p) && timingSafeEqual(cookie, await roleToken('guest', p.guest))) return 'guest';
  return null;
}

/**
 * The guest allowlist. Everything not listed is admin-only — new routes are
 * closed to guests by default, so forgetting to classify a route fails safe.
 *
 * Pages: the chat (landing) and the retrieval search.
 * APIs: asking (chat), searching, and signing out.
 */
const GUEST_PAGES = new Set(['/', '/chat', '/search']);
const GUEST_API = new Set([
  'POST /api/chat',
  'POST /api/search',
  'POST /api/auth/logout',
  // The one warehouse write open to guests (owner's decision, 2026-11-26): sending a
  // purchase request. It moves no stock; only an admin can act on it.
  'POST /api/sklad/requests',
]);

/**
 * Warehouse module: guests may VIEW it (owner's decision, 2026-11-25) but never
 * change it. Screens whose only purpose is to change data stay closed, and every
 * /api route outside GUEST_API — including /api/sklad/* — stays closed too.
 */
const SKLAD_EDIT_SEGMENTS = new Set(['nov', 'nova', 'izpisvane']);

function guestMayViewSklad(path: string): boolean {
  if (path !== '/sklad' && !path.startsWith('/sklad/')) return false;
  return !path.split('/').some((seg) => SKLAD_EDIT_SEGMENTS.has(seg));
}

/** Read-only warehouse API for guests: the state, and receipt originals. GET only. */
const SKLAD_RECEIPT_FILE = /^\/api\/sklad\/receipts\/[0-9a-f-]{36}\/file$/i;
function guestMayReadSkladApi(path: string, method: string): boolean {
  if (method.toUpperCase() !== 'GET') return false;
  return path === '/api/sklad/state' || SKLAD_RECEIPT_FILE.test(path);
}

export function guestMayAccess(pathname: string, method: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path.startsWith('/api/')) return GUEST_API.has(`${method.toUpperCase()} ${path}`) || guestMayReadSkladApi(path, method);
  if (method.toUpperCase() !== 'GET' && method.toUpperCase() !== 'HEAD') return GUEST_PAGES.has(path);
  return GUEST_PAGES.has(path) || guestMayViewSklad(path);
}

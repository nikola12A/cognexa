/**
 * Who may do what. Pure and runtime-agnostic: imported by the middleware, the header
 * and the tests. Never import `server-only` here.
 *
 * Since 2026-11-27 people sign in with personal access codes (lib/auth/codes.ts), each
 * tied to a firm and a role. The PERMISSION model underneath is unchanged and has two
 * levels:
 *
 * - admin: everything inside their firm (account roles `owner` and `admin`);
 * - guest: ask, search, view the warehouse, send requests — nothing that uploads,
 *   edits, deletes or manages people (account role `staff`, shown as „Служител").
 *
 * `owner` additionally runs the platform (creates firms) — see `ownerOnlyPath`.
 */

export type Role = 'admin' | 'guest';
export type AccountRole = 'owner' | 'admin' | 'staff';

export const permissionLevel = (r: AccountRole): Role => (r === 'staff' ? 'guest' : 'admin');

/**
 * Request headers carrying the verified identity from the middleware to server code.
 * The middleware ALWAYS overwrites every one of them, so a client cannot forge them.
 * Names are URI-encoded (header values are ASCII).
 */
export const ROLE_HEADER = 'x-cognexa-role';
export const TENANT_HEADER = 'x-cognexa-tenant';
export const USER_HEADER = 'x-cognexa-user';
export const OWNER_HEADER = 'x-cognexa-owner';
export const USER_NAME_HEADER = 'x-cognexa-user-name';
export const TENANT_NAME_HEADER = 'x-cognexa-tenant-name';
export const IDENTITY_HEADERS = [ROLE_HEADER, TENANT_HEADER, USER_HEADER, OWNER_HEADER, USER_NAME_HEADER, TENANT_NAME_HEADER];

/** The platform console: creating firms. Owner only, whatever the permission level. */
export function ownerOnlyPath(pathname: string): boolean {
  return pathname === '/platform' || pathname.startsWith('/platform/') || pathname.startsWith('/api/platform/') || pathname === '/api/platform';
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
  'POST /api/warehouse/requests',
]);

/**
 * Warehouse module: guests may VIEW it (owner's decision, 2026-11-25) but never
 * change it. Screens whose only purpose is to change data stay closed, and every
 * /api route outside GUEST_API — including /api/warehouse/* — stays closed too.
 */
const SKLAD_EDIT_SEGMENTS = new Set(['new', 'issue', 'edit']);

/**
 * Purchasing is the admin's business (owner's decision, 2026-11-27): suppliers' firm
 * data, what was delivered at what price, and the invoices themselves stay closed to
 * staff — the pages here, and the prices and supplier details in the data they receive
 * (lib/warehouse/redact.ts).
 *
 * 2026-12-11: the recipe book (`recipes`) joins them — its costing shows last delivery
 * prices, document numbers and suppliers, so it is admin only too. Its API
 * (/api/warehouse/recipes*) is closed to guests by default: it is not in GUEST_API.
 *
 * 2026-12-11, stage 2: the waste / yield norm directory (`waste-norms`) — norms show
 * their sources and the firm's own figures, so admin only. Its API
 * (/api/warehouse/waste-norms*, /api/warehouse/profile) is not in GUEST_API either.
 */
export const SKLAD_ADMIN_SECTIONS = new Set(['suppliers', 'deliveries', 'invoices', 'recipes', 'waste-norms']);

function guestMayViewSklad(path: string): boolean {
  if (path !== '/warehouse' && !path.startsWith('/warehouse/')) return false;
  return !path.split('/').some((seg) => SKLAD_EDIT_SEGMENTS.has(seg) || SKLAD_ADMIN_SECTIONS.has(seg));
}

/** Read-only warehouse API for guests: the state (redacted for them), GET only. Invoice originals are admin-only. */
function guestMayReadSkladApi(path: string, method: string): boolean {
  const m = method.toUpperCase();
  // Staff may correct or withdraw a request still waiting for a decision (the server
  // refuses once it is decided, and for automatic requests).
  if ((m === 'PUT' || m === 'DELETE') && /^\/api\/warehouse\/requests\/[0-9a-f-]{36}$/i.test(path)) return true;
  if (m !== 'GET') return false;
  return path === '/api/warehouse/state';
}

export function guestMayAccess(pathname: string, method: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path.startsWith('/api/')) return GUEST_API.has(`${method.toUpperCase()} ${path}`) || guestMayReadSkladApi(path, method);
  if (method.toUpperCase() !== 'GET' && method.toUpperCase() !== 'HEAD') return GUEST_PAGES.has(path);
  return GUEST_PAGES.has(path) || guestMayViewSklad(path);
}

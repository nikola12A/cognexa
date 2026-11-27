import 'server-only';
import { headers } from 'next/headers';
import { OWNER_HEADER, ROLE_HEADER, TENANT_HEADER, TENANT_NAME_HEADER, USER_HEADER, USER_NAME_HEADER, type Role } from './roles';

/**
 * The current request's role, as verified by the middleware. Falls back to 'guest'
 * (least privilege) if the header is somehow absent.
 */
export async function currentRole(): Promise<Role> {
  const value = (await headers()).get(ROLE_HEADER);
  return value === 'admin' ? 'admin' : 'guest';
}

export type Identity = { userId: string; tenantId: string; role: Role; owner: boolean; name: string; tenantName: string };

const dec = (v: string | null) => {
  try {
    return v ? decodeURIComponent(v) : '';
  } catch {
    return '';
  }
};

/** The signed-in person, or null on a public path. Middleware-verified; never client-controlled. */
export async function currentIdentity(): Promise<Identity | null> {
  const h = await headers();
  const userId = h.get(USER_HEADER);
  const tenantId = h.get(TENANT_HEADER);
  if (!userId || !tenantId) return null;
  return {
    userId, tenantId, role: h.get(ROLE_HEADER) === 'admin' ? 'admin' : 'guest', owner: h.get(OWNER_HEADER) === '1',
    name: dec(h.get(USER_NAME_HEADER)), tenantName: dec(h.get(TENANT_NAME_HEADER)),
  };
}

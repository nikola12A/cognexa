import 'server-only';
import { headers } from 'next/headers';
import { ROLE_HEADER, type Role } from './roles';

/**
 * The current request's role, as verified by the middleware. Server components
 * only. Falls back to 'guest' (least privilege) if the header is somehow absent —
 * the middleware already blocked anything a guest may not reach, so this only
 * decides what the UI shows.
 */
export async function currentRole(): Promise<Role> {
  const value = (await headers()).get(ROLE_HEADER);
  return value === 'admin' ? 'admin' : 'guest';
}

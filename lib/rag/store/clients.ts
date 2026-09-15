import 'server-only';

import { RagError } from '../errors';
import { resolveTenantId } from '../tenant';
import { ragClient } from './client';

/**
 * Reads of `public.clients`.
 *
 * `ragClient()` uses the service-role key and bypasses RLS, so — exactly as in
 * `documents.ts` — the explicit tenant filter in application code IS the tenancy
 * boundary. Every function here resolves its tenant through `resolveTenantId()`,
 * which falls back to the ambient one when the optional argument is omitted
 * (D-03, the evaluation seam).
 *
 * Milestone v1.1 note: this module currently exposes only the shared-tier lookup
 * that `0004_clients.sql` made mandatory. The client list, archive and restore
 * operations land with the rest of SCOPE-06/SCOPE-10.
 */

/**
 * SCOPE-03. The id of a tenant's firm-wide shared client row.
 *
 * Resolved by calling the SQL function `public.shared_client_id(uuid)` rather than
 * re-deriving the digest here. That function is the single source of truth for this
 * id: `0004_clients.sql` seeds the row with it and backfilled every pre-existing
 * document against it, so a second implementation in TypeScript could drift from the
 * rows that already reference it — the same failure mode the migration's own comment
 * gives for refusing to configure this id through the environment. It is `immutable`
 * and reads no row, so the round trip cannot return a stale answer.
 *
 * The migration revokes execute from `public` and grants it to `service_role` only,
 * which is the key `ragClient()` holds.
 */
export async function sharedClientId(
  /** D-03 evaluation seam. Omitted in the product; supplied by an evaluation run. */
  explicitTenantId?: string,
): Promise<string> {
  const tenantId = await resolveTenantId(explicitTenantId);

  const { data, error } = await ragClient().rpc('shared_client_id', { p_tenant_id: tenantId });

  if (error) {
    console.error('[DATABASE] sharedClientId', error);
    throw new RagError('DATABASE', 'Could not resolve the shared client.', error);
  }
  if (!data) {
    throw new RagError('DATABASE', 'Could not resolve the shared client.');
  }
  return data;
}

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

// Single unbroken literal — concatenation widens it to `string` and the inferred row type
// collapses to GenericStringError. The same Phase 1 scar as every column list in this
// directory.
// prettier-ignore
const CLIENT_NAME_COLUMNS = 'id, name';

/**
 * SCOPE-13. The display name of each client in a resolved scope.
 *
 * Read here rather than widened onto the retrieval function's `RETURNS TABLE` — the D-10
 * precedent — so `RetrievedChunk`'s producer is the only thing that changes and the
 * generated row type Phase 4 consumes does not. The honest cost is stated where the
 * composition happens, in `listChunkHeadingPaths`: the name a citation chip displays comes
 * from a different query than the predicate that admitted the chunk.
 *
 * Tenant-filtered like everything else in this directory, which also makes it the place a
 * client id belonging to another tenant silently resolves to no name rather than to
 * somebody else's. 06-05 rejects such an id at the request boundary; this is the backstop
 * that stops it rendering in the meantime.
 */
export async function listClientNames(
  clientIds: readonly string[],
  /** D-03 evaluation seam. The caller forwards the tenant it actually queried. */
  explicitTenantId?: string,
): Promise<Map<string, string>> {
  if (clientIds.length === 0) return new Map();
  const tenantId = await resolveTenantId(explicitTenantId);

  const { data, error } = await ragClient()
    .from('clients')
    .select(CLIENT_NAME_COLUMNS)
    .eq('tenant_id', tenantId)
    .in('id', [...clientIds]);

  if (error) {
    console.error('[DATABASE] listClientNames', error);
    throw new RagError('DATABASE', 'Could not load the client names.', error);
  }

  return new Map((data ?? []).map((r) => [r.id, r.name]));
}

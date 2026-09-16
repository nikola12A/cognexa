import 'server-only';

import { RagError } from '../errors';
import { MESSAGES } from '../messages';
import { deriveSharedClientId } from '../retrieve/scope';
import { resolveTenantId } from '../tenant';
import type { ClientSummary } from '../types';
import { ragClient } from './client';
import { countDocumentsByClient } from './documents';

/**
 * Every read and write of `public.clients` lives in this file.
 *
 * `ragClient()` uses the service-role key and bypasses RLS, so — exactly as in
 * `documents.ts` — the explicit tenant filter in application code IS the tenancy
 * boundary. Every function here resolves its tenant through `resolveTenantId()`,
 * which falls back to the ambient one when the optional argument is omitted
 * (D-03, the evaluation seam).
 *
 * The star projection is banned here for the same reason it is banned in `documents.ts`:
 * an explicit column list means a future column cannot silently start flowing to the UI.
 * (Spelled out in words rather than in code because `tests/clients.test.mjs` greps this
 * file for the literal form — the eighth time in this project that a prescribed docblock
 * has broken the check it describes.)
 *
 * THE IMPORT CYCLE WITH `documents.ts` IS DELIBERATE AND IS THE ONE-FILE-PER-TABLE RULE
 * COSTING SOMETHING. Two facts span both tables and each must be read by the file that
 * owns its table: a client's document count (a read of `documents`, so it is
 * `countDocumentsByClient` over there) and a reassignment's ownership check (a read of
 * `clients`, so it is `assertClientInTenant` over here). The alternative — letting one
 * file read the other's table, or a PostgREST embed — is precisely what makes a tenant
 * filter forgettable, which is the property this directory exists to protect. Both sides
 * import only hoisted `function` declarations and call them from inside function bodies,
 * so neither module observes the other mid-evaluation.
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

// ------------------------------------------------------------------ SCOPE-01: CRUD

/** Every column of `clients`, in schema order. The explicit alternative to `*`. */
// Single unbroken literal — the same Phase 1 scar as every column list in this directory.
// prettier-ignore
const CLIENT_COLUMNS = 'id, tenant_id, name, archived_at, created_at, updated_at';

const UNIQUE_VIOLATION = '23505';

/** Max length of a client name, mirrored by the zod schema on the route. */
const CLIENT_NAME_MAX = 120;

/**
 * Validates and normalises a submitted client name.
 *
 * Runs BEFORE the tenant is resolved and before any round trip, deliberately: an empty
 * name is a user mistake with a Bulgarian answer already written for it, and making the
 * user wait on a database to be told so is pure latency. `tests/clients.test.mjs` asserts
 * the ordering by deleting the tenant variable, so the cheap path cannot quietly move
 * behind the expensive one.
 */
function normalizeClientName(name: string): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) throw new RagError('VALIDATION', MESSAGES.clientNameRequired);
  if (trimmed.length > CLIENT_NAME_MAX) {
    throw new RagError('VALIDATION', MESSAGES.clientNameRequired);
  }
  return trimmed;
}

/** `clients_tenant_name_key` is `unique (tenant_id, name)`. Nothing else in this table
 *  can raise 23505, so the mapping is unambiguous. The raw Postgres message names the
 *  constraint and the value; it goes to the server log and nowhere else. */
function mapWriteError(label: string, error: { code?: string }): never {
  if (error.code === UNIQUE_VIOLATION) {
    throw new RagError('DUPLICATE', MESSAGES.clientNameDuplicate, error);
  }
  console.error(`[DATABASE] ${label}`, error);
  throw new RagError('DATABASE', MESSAGES.clientSaveFailed, error);
}

/**
 * SCOPE-01 / SCOPE-10. Every client the tenant has, ARCHIVED ONES INCLUDED.
 *
 * The archived rows are here on purpose: `/clients` is the screen that offers
 * „Възстанови", and a list that hid them would make archiving indistinguishable from
 * deletion at exactly the surface that promises it is not. The pickers that must not
 * offer an archived client filter on `archivedAt` at their own call site.
 *
 * Ordering is `archived_at nulls first, name` — the live clients as one alphabetical
 * block, the archived ones after them, so the page needs no grouping logic.
 */
export async function listClients(
  /** D-03 evaluation seam. Omitted in the product; supplied by an evaluation run. */
  explicitTenantId?: string,
): Promise<ClientSummary[]> {
  const tenantId = await resolveTenantId(explicitTenantId);

  const { data, error } = await ragClient()
    .from('clients')
    .select(CLIENT_COLUMNS)
    .eq('tenant_id', tenantId)
    .order('archived_at', { ascending: true, nullsFirst: true })
    .order('name', { ascending: true });

  if (error) {
    console.error('[DATABASE] listClients', error);
    throw new RagError('DATABASE', MESSAGES.clientListFailed, error);
  }

  // The count comes from the file that owns `documents`, for the reason stated in this
  // module's header. A client with no documents is absent from that map, not zero in it.
  const counts = await countDocumentsByClient(tenantId);
  const sharedId = deriveSharedClientId(tenantId);

  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    archivedAt: row.archived_at,
    documentCount: counts.get(row.id) ?? 0,
    isShared: row.id === sharedId,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

/**
 * SCOPE-01. Creates a client in the caller's tenant.
 *
 * `tenant_id` is written from the resolved tenant and is never taken from a caller — a
 * client row is the thing scoping is enforced against, so a request body that could name
 * its own tenant would hand an attacker the whole boundary in one field.
 */
export async function createClient(
  name: string,
  /** D-03 evaluation seam. */
  explicitTenantId?: string,
): Promise<ClientSummary> {
  const clean = normalizeClientName(name);
  const tenantId = await resolveTenantId(explicitTenantId);

  const { data, error } = await ragClient()
    .from('clients')
    .insert({ tenant_id: tenantId, name: clean })
    .select(CLIENT_COLUMNS)
    .single();

  if (error) mapWriteError('createClient', error);

  return {
    id: data.id,
    name: data.name,
    archivedAt: data.archived_at,
    // A brand-new client owns nothing. Stated rather than counted: a round trip to learn
    // a number the insert already determines is a round trip for nothing.
    documentCount: 0,
    isShared: data.id === deriveSharedClientId(tenantId),
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

/**
 * SCOPE-01. Renames a client.
 *
 * A rename is the only edit this product offers on a client, and it is safe precisely
 * because nothing keys on the name: `documents.client_id` references the id, and the
 * firm-wide sentinel is derived from the tenant id. Renaming the shared row is therefore
 * permitted by the database and discouraged by the UI rather than blocked here — SCOPE-03
 * freezes the string it SHIPS with, not the column.
 */
export async function renameClient(
  id: string,
  name: string,
  /** D-03 evaluation seam. */
  explicitTenantId?: string,
): Promise<void> {
  const clean = normalizeClientName(name);
  const tenantId = await resolveTenantId(explicitTenantId);

  const { data, error } = await ragClient()
    .from('clients')
    .update({ name: clean })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .select('id')
    .maybeSingle();

  if (error) mapWriteError('renameClient', error);
  // Identical response whether the row is absent or belongs to another tenant: a
  // distinguishable 403 would confirm the id exists. The `documents.ts` precedent.
  if (!data) throw new RagError('NOT_FOUND', 'Client not found.');
}

/**
 * SCOPE-10. Archives a client. NOTHING IS REMOVED.
 *
 * The documents keep their `client_id`, keep their chunks, and stay retrievable under a
 * scope naming this client. `0004_clients.sql` backs the promise from the other side with
 * `on delete restrict` on `documents.client_id`, so even a hand-written statement cannot
 * turn a departed client's documents into firm-wide ones by dropping the row.
 *
 * `tests/clients.test.mjs` asserts this file contains no hard-deletion call at all. That
 * absence IS the requirement — there is no route that performs one, and there is no helper
 * here that could be called by one.
 */
export async function archiveClient(
  id: string,
  /** D-03 evaluation seam. */
  explicitTenantId?: string,
): Promise<void> {
  const tenantId = await resolveTenantId(explicitTenantId);

  const { data, error } = await ragClient()
    .from('clients')
    .update({ archived_at: new Date().toISOString() })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .select('id')
    .maybeSingle();

  if (error) {
    console.error('[DATABASE] archiveClient', id, error);
    throw new RagError('DATABASE', MESSAGES.clientArchiveFailed, error);
  }
  if (!data) throw new RagError('NOT_FOUND', 'Client not found.');
}

/**
 * SCOPE-10's other half. Clears the archive stamp; the documents never moved, so there is
 * nothing to restore except the client's visibility in the pickers.
 *
 * Written out rather than folded into `archiveClient` with a boolean. The two are read far
 * more often than they are edited, and the pair of literal update payloads is what makes
 * "archiving stamps a column, it does not remove anything" checkable at a glance — and, in
 * `tests/clients.test.mjs`, checkable mechanically.
 */
export async function restoreClient(
  id: string,
  /** D-03 evaluation seam. */
  explicitTenantId?: string,
): Promise<void> {
  const tenantId = await resolveTenantId(explicitTenantId);

  const { data, error } = await ragClient()
    .from('clients')
    .update({ archived_at: null })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .select('id')
    .maybeSingle();

  if (error) {
    console.error('[DATABASE] restoreClient', id, error);
    throw new RagError('DATABASE', MESSAGES.clientArchiveFailed, error);
  }
  if (!data) throw new RagError('NOT_FOUND', 'Client not found.');
}

/**
 * SCOPE-02 / Pitfall 7(c). A CLIENT-SUPPLIED UUID IS NOT A SCOPE.
 *
 * This is the single check standing between a hand-crafted request body and another
 * tenant's documents. There is no RLS and no auth in Milestone 1, `ragClient()` holds the
 * service-role key, and the retrieval function will happily filter on any uuid it is
 * handed — including one belonging to somebody else's firm. (It is not named here: a
 * comment naming it is how a second call site gets rationalised later, which is what
 * `tests/rag-boundary.test.mjs` surface 2 exists to stop.) Nothing downstream of this
 * check re-checks, because nothing downstream KNOWS: by the time the id is an element of
 * `p_client_ids` it is indistinguishable from a legitimate one.
 *
 * A `head: true` count rather than a row read: the answer is a boolean and the columns
 * are nobody's business at this call site.
 *
 * ARCHIVED CLIENTS PASS. Archiving hides a client from the pickers; it does not revoke a
 * scope that is already selected, and a request naming an archived client of the caller's
 * own tenant is asking for documents the caller owns. SCOPE-10 says those documents stay
 * reachable, so refusing here would contradict it.
 */
export async function assertClientInTenant(
  id: string,
  /** D-03 evaluation seam. */
  explicitTenantId?: string,
): Promise<void> {
  const tenantId = await resolveTenantId(explicitTenantId);

  const { count, error } = await ragClient()
    .from('clients')
    .select('id', { head: true, count: 'exact' })
    .eq('tenant_id', tenantId)
    .eq('id', id);

  if (error) {
    console.error('[DATABASE] assertClientInTenant', id, error);
    throw new RagError('DATABASE', 'Could not verify the client.', error);
  }
  if (!count) {
    // 404, never 403: a distinguishable response would confirm that the id exists in
    // some other tenant, which is a membership oracle over every firm on the platform.
    throw new RagError('NOT_FOUND', 'Client not found.');
  }
}

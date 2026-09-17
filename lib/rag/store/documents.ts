import 'server-only';

import { PROCESSING_STALE_AFTER_MS, STORAGE_BUCKET } from '../config';
import { RagError } from '../errors';
import { MESSAGES } from '../messages';
import { getTenantId, resolveTenantId } from '../tenant';
import type { DocumentSummary } from '../types';
import { ragClient, type DocumentRow } from './client';
// SCOPE-02. The ownership check lives with the table it reads; see `clients.ts`'s header
// for why the cycle between these two files is the one-file-per-table rule costing
// something rather than a mistake.
import { assertClientInTenant } from './clients';
import { buildStoragePath } from './paths';

/**
 * Every read and write of `documents` lives in this file.
 *
 * `ragClient()` uses the service-role key, so it bypasses RLS entirely and there
 * is no database safety net until Milestone 2. The `.eq('tenant_id', tenantId)`
 * on every query below IS the tenancy boundary. Every function resolves the tenant
 * itself; `listDocuments` and `deleteDocumentRow` take an OPTIONAL trailing tenant
 * argument and resolve it through `resolveTenantId()`, which falls back to
 * `getTenantId()` when it is omitted (D-03, the evaluation seam). A product call
 * site passes nothing, so it still cannot pass the wrong one or forget it.
 *
 * `select('*')` is banned here: an explicit column list means a future column
 * (an API key, a raw extraction blob) cannot silently start flowing to the UI.
 */

/** Every column of `documents`, in schema order. The explicit alternative to `*`. */
// Must stay a single string literal: supabase-js infers the row type from the
// literal, and a `+`-concatenated string degrades to `string` and loses it.
// prettier-ignore
const DOCUMENT_COLUMNS = 'id, tenant_id, client_id, title, filename, mime_type, byte_size, storage_bucket, storage_path, status, error_message, page_count, char_count, chunk_count, language, content_hash, created_at, updated_at, processed_at';

/** The subset the documents list UI needs. Nothing sensitive, nothing large. */
// Same single-literal rule as DOCUMENT_COLUMNS above — do not wrap or concatenate.
// `updated_at` is here for D-05: the list compares it against
// PROCESSING_STALE_AFTER_MS to decide whether a `processing` row is dead.
// prettier-ignore
const SUMMARY_COLUMNS = 'id, client_id, title, filename, mime_type, byte_size, status, error_message, chunk_count, created_at, updated_at';

const UNIQUE_VIOLATION = '23505';

type SummaryRow = Pick<
  DocumentRow,
  | 'id'
  | 'client_id'
  | 'title'
  | 'filename'
  | 'mime_type'
  | 'byte_size'
  | 'status'
  | 'error_message'
  | 'chunk_count'
  | 'created_at'
  | 'updated_at'
>;

function toSummary(row: SummaryRow): DocumentSummary {
  return {
    id: row.id,
    // `client_id` is NOT NULL since 0004's backfill, but typegen cannot express that,
    // so the column reads as nullable here. The empty-string fallback is unreachable
    // in practice and exists only so the camelCase projection stays non-optional —
    // "this document has no client" is not a state this product has.
    clientId: row.client_id ?? '',
    title: row.title,
    filename: row.filename,
    mimeType: row.mime_type,
    byteSize: row.byte_size,
    status: row.status,
    errorMessage: row.error_message,
    chunkCount: row.chunk_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * DOC-05. `documents_tenant_hash_idx` is a partial unique index on
 * `(tenant_id, content_hash) where content_hash is not null`, so this lookup is
 * an index probe rather than a scan.
 */
export async function findByContentHash(contentHash: string): Promise<DocumentRow | null> {
  const tenantId = await getTenantId();
  const { data, error } = await ragClient()
    .from('documents')
    .select(DOCUMENT_COLUMNS)
    .eq('tenant_id', tenantId)
    .eq('content_hash', contentHash)
    .maybeSingle();

  if (error) {
    console.error('[DATABASE] findByContentHash', error);
    throw new RagError('DATABASE', 'Could not check for an existing document.', error);
  }
  return data;
}

/**
 * `clientId` is REQUIRED, and required as a plain parameter rather than resolved
 * inside this function. `0004_clients.sql` made `documents.client_id` NOT NULL with
 * no default, so an insert that omits it fails outright — the constraint working.
 * Making the caller name the client means the choice is visible at the call site
 * instead of hidden behind a fallback that would silently file a client's document
 * under the firm-wide shared tier, which is the leak per-client scoping exists to
 * prevent.
 */
export async function createDocument(input: {
  title?: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  contentHash: string;
  clientId: string;
}): Promise<{ id: string; storagePath: string }> {
  const tenantId = await getTenantId();

  // The id is generated here rather than by Postgres so the storage path — which
  // embeds it — is known before the insert round-trip. One statement, no update.
  const id = crypto.randomUUID();
  const storagePath = buildStoragePath(tenantId, id, input.filename, input.mimeType);

  const { error } = await ragClient()
    .from('documents')
    .insert({
      id,
      tenant_id: tenantId,
      client_id: input.clientId,
      title: input.title?.trim() || input.filename,
      filename: input.filename,
      mime_type: input.mimeType,
      byte_size: input.byteSize,
      storage_bucket: STORAGE_BUCKET,
      storage_path: storagePath,
      status: 'uploaded',
      content_hash: input.contentHash,
    });

  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      throw new RagError(
        'DUPLICATE',
        'This exact file was already uploaded. Duplicate uploads are blocked by content_hash.',
        error,
      );
    }
    // The raw Postgres message can name columns, constraints and values. It goes
    // to the server log and nowhere else.
    console.error('[DATABASE] createDocument', error);
    throw new RagError('DATABASE', 'Could not save the document.', error);
  }

  return { id, storagePath };
}

/**
 * SCOPE-09. The `clientId` filter is applied HERE, on the same query the tenant filter
 * already sits on, and never by filtering an already-fetched array in the browser: the
 * browser form would ship every client's document titles to a page that asked for one
 * client's, which is the disclosure this phase exists to prevent, and it would also grow
 * without bound as a firm's corpus does.
 *
 * It is an options object rather than a second positional parameter because
 * `explicitTenantId` is already positional and passed that way by five eval scripts —
 * widening it positionally would make a forgotten argument a silently wrong tenant.
 *
 * THE FIELD INSIDE THAT OBJECT IS REQUIRED AND EXPLICITLY NULLABLE, never optional.
 * `tests/rag-boundary.test.mjs` surface 6 forbids the optional form anywhere under `lib/`,
 * `app/` and `components/` with no allow-list, and it is right to: a caller that wants
 * every client must SAY so by passing `null`, so "show everything" can never be the
 * result of a field that quietly went missing. The whole `filter` argument stays optional
 * because omitting it is a different, visible statement — the eval scripts that pass only
 * a tenant are not filtering at all.
 */
export async function listDocuments(
  /** D-03 evaluation seam. Omitted in the product; supplied by an evaluation run. */
  explicitTenantId?: string,
  filter?: { clientId: string | null },
): Promise<DocumentSummary[]> {
  const tenantId = await resolveTenantId(explicitTenantId);
  let query = ragClient().from('documents').select(SUMMARY_COLUMNS).eq('tenant_id', tenantId);

  // A null client is "every client OF THIS TENANT" — the tenant filter above is already on
  // the query and is never the thing being relaxed here. This is a management convenience,
  // not a retrieval scope, and it grants nothing.
  if (filter?.clientId) query = query.eq('client_id', filter.clientId);

  const { data, error } = await query.order('created_at', { ascending: false });

  if (error) {
    console.error('[DATABASE] listDocuments', error);
    throw new RagError('DATABASE', 'Could not load your documents.', error);
  }
  return (data ?? []).map(toSummary);
}

export async function getDocument(id: string): Promise<DocumentRow> {
  const tenantId = await getTenantId();
  const { data, error } = await ragClient()
    .from('documents')
    .select(DOCUMENT_COLUMNS)
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .maybeSingle();

  if (error) {
    console.error('[DATABASE] getDocument', error);
    throw new RagError('DATABASE', 'Could not load the document.', error);
  }
  if (!data) {
    // Identical response whether the row is absent or belongs to another tenant:
    // a distinguishable 403 would confirm the id exists.
    throw new RagError('NOT_FOUND', 'Document not found.');
  }
  return data;
}

// ---------------------------------------------------------------- lifecycle
// The three writes that move a document through uploaded -> processing -> ready
// | failed. Nothing else in the codebase may write `documents.status`.

/**
 * D-05 + D-07. ONE conditional UPDATE is the claim: if it matches no row, someone
 * else owns the document and this caller must not touch it.
 *
 * Returns the claimed row, already stamped `processing`.
 */
export async function claimForProcessing(id: string): Promise<DocumentRow> {
  const tenantId = await getTenantId();

  // (1) `documents_touch_updated_at` stamps `updated_at = now()` on EVERY update,
  //     so the claim itself refreshes the stale clock. PROCESSING_STALE_AFTER_MS
  //     (10 min) exceeds the /process route's maxDuration (300 s), so a genuinely
  //     live job can never be stolen by a second request — only an abandoned one.
  const staleBefore = new Date(Date.now() - PROCESSING_STALE_AFTER_MS).toISOString();

  const { data, error } = await ragClient()
    .from('documents')
    // (2) `error_message: null` MUST be part of the claim. Without it, a retry that
    //     succeeds leaves the previous Bulgarian failure text sitting on a `ready`
    //     row and the UI shows a document that worked alongside the reason it did
    //     not (research Pitfall 7).
    .update({ status: 'processing', error_message: null, processed_at: null })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    // (3) PostgREST `or` with a nested `and(...)` group is the documented syntax,
    //     and the timestamp goes in unquoted ISO-8601 form.
    .or(
      `status.eq.uploaded,status.eq.ready,status.eq.failed,and(status.eq.processing,updated_at.lt.${staleBefore})`,
    )
    .select(DOCUMENT_COLUMNS)
    .maybeSingle();

  if (error) {
    console.error('[DATABASE] claimForProcessing', id, error);
    throw new RagError('DATABASE', 'Could not start processing.', error);
  }

  if (!data) {
    // No row matched. That is either "the id does not exist / belongs to another
    // tenant" or "a run already owns it". Distinguish them, so a typo'd id yields
    // an honest 404 instead of a misleading 409.
    await getDocument(id); // throws NOT_FOUND (404) when the row is genuinely absent
    throw new RagError('CONFLICT', MESSAGES.alreadyProcessing);
  }

  return data;
}

/**
 * D-07. Terminal success. Stamps `processed_at` and every derived count.
 *
 * The `stats` parameter has EXACTLY these four fields. It deliberately does NOT
 * take `emptyPages`: there is no column for it and this phase adds no migration,
 * so D-16's exact empty-page list lives only in the `[PROCESS]` console.info line
 * written by `lib/rag/process.ts`. Do not widen this signature.
 */
export async function markReady(
  id: string,
  stats: {
    pageCount: number | null;
    charCount: number;
    chunkCount: number;
    language: 'bg' | 'en' | null;
  },
): Promise<void> {
  const tenantId = await getTenantId();

  const { error } = await ragClient()
    .from('documents')
    .update({
      status: 'ready',
      // A successful retry must clear whatever the previous failure wrote. The
      // claim already nulls it; doing it again here means a partial claim path
      // can never leave stale copy on a green row.
      error_message: null,
      page_count: stats.pageCount,
      char_count: stats.charCount,
      chunk_count: stats.chunkCount,
      language: stats.language,
      processed_at: new Date().toISOString(),
    })
    .eq('tenant_id', tenantId)
    .eq('id', id);

  if (error) {
    console.error('[DATABASE] markReady', id, error);
    throw new RagError('DATABASE', 'Could not finish processing the document.', error);
  }
}

/**
 * D-07 + D-18. Terminal failure. `message` is the SAME user-facing text the HTTP
 * response carries, so the red pill in the UI and the API body can never disagree.
 *
 * `documents_failed_has_reason` (`status <> 'failed' or error_message is not null`)
 * turns a forgotten message into a database error rather than a mute red pill —
 * the schema enforcing D-18. Never pass an empty string: it satisfies the CHECK
 * and defeats the guarantee.
 */
export async function markFailed(id: string, message: string): Promise<void> {
  const tenantId = await getTenantId();

  const { error } = await ragClient()
    .from('documents')
    .update({
      status: 'failed',
      error_message: message,
      // A failed run owns no chunks: replaceChunks may have deleted the previous
      // set before failing, so the count must not keep claiming the old number.
      chunk_count: 0,
      processed_at: new Date().toISOString(),
    })
    .eq('tenant_id', tenantId)
    .eq('id', id);

  if (error) {
    console.error('[DATABASE] markFailed', id, error);
    throw new RagError('DATABASE', 'Could not record the processing failure.', error);
  }
}

/**
 * SCOPE-06. The document ids a client scope admits, with the owning client on each.
 *
 * It lives HERE, not beside its only caller, because of this file's first rule: every read
 * and write of `documents` lives in one file, so the tenant filter cannot be forgotten at a
 * call site. `lib/rag/store/chunks.ts` composes this with its own scoped chunk read; the
 * alternative — a PostgREST `documents!inner(...)` embed from inside the chunks read —
 * would have put a second reader of this table in another file and nested the generated
 * row type, which the single-unbroken-string-literal rule makes awkward to name.
 *
 * `clientIds` comes from `resolveScopeIds`, which never returns an empty array, so the
 * emptiness guard below is a defence against a future caller rather than a live branch.
 */
// Single unbroken literal — the same rule as the two column lists at the top of this file.
// prettier-ignore
const DOCUMENT_SCOPE_COLUMNS = 'id, client_id';

export async function listDocumentIdsForClients(
  clientIds: readonly string[],
  /** D-03 evaluation seam. `searchChunks` forwards the tenant it actually queried. */
  explicitTenantId?: string,
): Promise<Map<string, string>> {
  if (clientIds.length === 0) return new Map();
  const tenantId = await resolveTenantId(explicitTenantId);

  const { data, error } = await ragClient()
    .from('documents')
    .select(DOCUMENT_SCOPE_COLUMNS)
    .eq('tenant_id', tenantId)
    .in('client_id', [...clientIds]);

  if (error) {
    console.error('[DATABASE] listDocumentIdsForClients', error);
    throw new RagError('DATABASE', 'Could not resolve the documents for this client.', error);
  }

  // `client_id` is NOT NULL since 0004's backfill, so the filter below removes nothing
  // today. It exists because typegen cannot express that to the map's value type, and a
  // null slipping into it would surface as a document with no owner rather than as a
  // type error.
  return new Map(
    (data ?? [])
      .filter((r): r is { id: string; client_id: string } => r.client_id !== null)
      .map((r) => [r.id, r.client_id]),
  );
}

/**
 * SCOPE-01. How many documents each client of the tenant owns.
 *
 * Read here, and composed by `listClients`, because of this file's first rule: every read
 * of `documents` lives in one file so the tenant filter cannot be forgotten at a call site.
 * See `clients.ts`'s header for why the resulting import cycle is the honest cost of that
 * rule rather than an accident.
 *
 * Grouped in TypeScript over one projection rather than asked of PostgREST as an aggregate:
 * a tenant has tens of clients and hundreds of documents, the column is indexed by
 * `documents_tenant_client_idx`, and a `Map` here costs less than the aggregate syntax
 * costs in readability. Revisit if a tenant ever has enough documents for this to matter —
 * and it will be visible, because this is the only unbounded read in the file.
 *
 * A client with no documents is ABSENT from the map, not zero in it. `listClients` supplies
 * the zero, because it is the one that knows which clients exist.
 */
export async function countDocumentsByClient(
  /** D-03 evaluation seam. `listClients` forwards the tenant it actually queried. */
  explicitTenantId?: string,
): Promise<Map<string, number>> {
  const tenantId = await resolveTenantId(explicitTenantId);

  const { data, error } = await ragClient()
    .from('documents')
    .select(DOCUMENT_SCOPE_COLUMNS)
    .eq('tenant_id', tenantId);

  if (error) {
    console.error('[DATABASE] countDocumentsByClient', error);
    throw new RagError('DATABASE', 'Could not count the documents per client.', error);
  }

  const counts = new Map<string, number>();
  for (const row of data ?? []) {
    if (!row.client_id) continue;
    counts.set(row.client_id, (counts.get(row.client_id) ?? 0) + 1);
  }
  return counts;
}

/**
 * SCOPE-02. Moves a document to a different client.
 *
 * THE OWNERSHIP CHECK IS FIRST AND IS NOT OPTIONAL. `assertClientInTenant` runs before the
 * update, so a client id from another tenant is a 404 rather than a foreign reference
 * written onto one of our rows. The route handler calls the same check on its own body —
 * that is not redundancy to be tidied away later: the route protects the HTTP boundary and
 * this protects every future call site, including the ones that will not be route handlers.
 *
 * ONE STATEMENT, and there is nothing to keep in agreement with it. `06-PROBE.md`'s
 * `DECISION: shape = join` means the client lives on `documents` alone and NOT on `chunks`,
 * so a reassignment cannot half-succeed the way it could under the denormalised shape —
 * which matters, because `replaceChunks` already documents in this codebase that a
 * multi-step write here shares no transaction, and a half-finished reassignment is exactly
 * the leak this phase exists to prevent (Pitfall 6).
 */
export async function assignDocumentClient(
  documentId: string,
  clientId: string,
  /** D-03 evaluation seam. */
  explicitTenantId?: string,
): Promise<void> {
  const tenantId = await resolveTenantId(explicitTenantId);

  await assertClientInTenant(clientId, tenantId);

  const { data, error } = await ragClient()
    .from('documents')
    .update({ client_id: clientId })
    .eq('tenant_id', tenantId)
    .eq('id', documentId)
    .select('id')
    .maybeSingle();

  if (error) {
    console.error('[DATABASE] assignDocumentClient', documentId, error);
    throw new RagError('DATABASE', MESSAGES.documentReassignFailed, error);
  }
  // Identical response whether the document is absent or belongs to another tenant.
  if (!data) throw new RagError('NOT_FOUND', 'Document not found.');
}

/** Deletes the row only. `chunks` cascade; the Storage object does NOT — see storage.ts. */
export async function deleteDocumentRow(
  id: string,
  /** D-03 evaluation seam. The corpus rebuild deletes only in the eval tenant. */
  explicitTenantId?: string,
): Promise<void> {
  const tenantId = await resolveTenantId(explicitTenantId);
  const { error } = await ragClient()
    .from('documents')
    .delete()
    .eq('tenant_id', tenantId)
    .eq('id', id);

  if (error) {
    console.error('[DATABASE] deleteDocumentRow', error);
    throw new RagError('DATABASE', 'Could not delete the document.', error);
  }
}

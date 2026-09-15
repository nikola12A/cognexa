import 'server-only';

import type { ChunkDraft } from '../chunk/types';
import {
  CHUNK_INSERT_BATCH_SIZE,
  EMBEDDING_DIMS,
  EMBEDDING_MODEL,
  EMBED_WRITE_CONCURRENCY,
} from '../config';
import { RagError } from '../errors';
import { MESSAGES } from '../messages';
import { deriveSharedClientId, resolveScopeIds, type ClientScope } from '../retrieve/scope';
import { getTenantId, resolveTenantId } from '../tenant';
import type { ChunkEmbeddingStatus, ChunkForEmbedding, ChunkListItem } from '../types';
import { ragClient, type ChunkInsert } from './client';
import { listClientNames } from './clients';
import { listDocumentIdsForClients } from './documents';

/**
 * Every read and write of `chunks` lives in this file.
 *
 * `ragClient()` uses the service-role key and bypasses RLS, so the
 * `.eq('tenant_id', tenantId)` on every query below IS the tenancy boundary — it
 * is application code, not a database guarantee, until Milestone 2 adds policies.
 * Every function here resolves the tenant itself. Two of them — the pair an
 * evaluation run reaches — take an OPTIONAL trailing tenant argument and resolve it
 * through `resolveTenantId()`, which falls back to `getTenantId()` when it is
 * omitted (D-03). A product call site therefore still cannot pass the wrong tenant
 * by accident, because it passes nothing at all.
 *
 * Wildcard column selection is banned here, exactly as in documents.ts: `content`
 * alone is large, and `embedding` is 1536 floats that must never travel to a
 * browser. Name the columns, always.
 */

// Single unbroken literal — concatenation collapses the inferred row type to
// `string` and the result degenerates to GenericStringError.
// `embedding` is deliberately absent, for the reason above.
// `page_from` / `page_to` are projected even though the debug table renders them
// only as a display string: plan 05 re-derives the empty-page approximation from
// exactly these two columns, because D-16's exact list is never persisted.
// prettier-ignore
const CHUNK_COLUMNS = 'id, chunk_index, content, token_count, page_from, page_to, heading_path, char_start, char_end, created_at';

// The Phase 3 projections. Same single-unbroken-literal rule as above.
// None of them selects `embedding`: it is written, never read back.
// prettier-ignore
const CHUNK_EMBED_COLUMNS = 'id, content, heading_path';
// prettier-ignore
const CHUNK_BACKFILL_COLUMNS = 'id, document_id, content, heading_path';
// prettier-ignore
const CHUNK_HEADING_COLUMNS = 'id, heading_path, document_id';

/**
 * D-06. Idempotent replace: a retry can never leave a mix of old and new chunks.
 *
 * Honest caveat: the `delete` and the `insert` are two PostgREST round trips with
 * no shared transaction. If the insert fails after the delete, the document is
 * left with zero chunks. That is exactly why the caller's `catch` marks the
 * document `failed` and why D-04's retry button exists — do NOT paper over it
 * with a migration; Phase 2 deliberately adds none.
 *
 * Returns the number of chunks actually present afterwards.
 */
export async function replaceChunks(
  documentId: string,
  drafts: readonly ChunkDraft[],
): Promise<number> {
  const tenantId = await getTenantId();
  const client = ragClient();

  const { error: deleteError } = await client
    .from('chunks')
    .delete()
    .eq('tenant_id', tenantId)
    .eq('document_id', documentId);

  if (deleteError) {
    console.error('[DATABASE] replaceChunks delete', documentId, deleteError);
    throw new RagError('DATABASE', MESSAGES.chunkWriteFailed, deleteError);
  }

  const rows: ChunkInsert[] = drafts.map((d) => ({
    tenant_id: tenantId,
    document_id: documentId,
    chunk_index: d.chunkIndex,
    content: d.content,
    token_count: d.tokenCount,
    page_from: d.pageFrom,
    page_to: d.pageTo,
    heading_path: d.headingPath,
    char_start: d.charStart,
    char_end: d.charEnd,
    content_hash: d.contentHash,
    // LEX-02. Written EXPLICITLY on every insert, never left to a default — the same
    // discipline `embedding_model` / `embedding_dims` needed after the schema defaults
    // were found claiming a model for 55 rows that carried no vector. The column has no
    // default precisely so that a row this code forgot would be NULL and therefore
    // findable, instead of silently claiming to be normalised.
    //
    // `content_tsv` is deliberately ABSENT: it is GENERATED ALWAYS in the database, and
    // naming it in an insert is an error, not an optimisation. The generated Insert type
    // lists it because the type generator cannot see the difference; the database can.
    content_norm: d.contentNorm,
    // `embedding` is left UNDEFINED (not null) — Phase 3 owns it, and an explicit
    // null would be an assertion that this row has been considered and has none.
    // `embedding_model` and `embedding_dims` take their schema defaults.
  }));

  // Batched because Phase 3 will add 1536 floats (~20 KB) per row to this same
  // payload shape; at that size one request per document stops being safe.
  for (let i = 0; i < rows.length; i += CHUNK_INSERT_BATCH_SIZE) {
    const batch = rows.slice(i, i + CHUNK_INSERT_BATCH_SIZE);
    const { error } = await client.from('chunks').insert(batch);
    if (error) {
      console.error('[DATABASE] replaceChunks insert', documentId, `batch@${i}`, error);
      throw new RagError('DATABASE', MESSAGES.chunkWriteFailed, error);
    }
  }

  // The count that gets written to `documents.chunk_count` is read back from the
  // table rather than assumed from the payload length: with no transaction around
  // the delete and the batches, the database is the only honest source.
  const { count, error: countError } = await client
    .from('chunks')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('document_id', documentId);

  if (countError) {
    console.error('[DATABASE] replaceChunks count', documentId, countError);
    throw new RagError('DATABASE', MESSAGES.chunkWriteFailed, countError);
  }

  if (count !== rows.length) {
    console.error(
      '[DATABASE] replaceChunks count mismatch',
      documentId,
      `expected ${rows.length}, found ${count}`,
    );
    throw new RagError('DATABASE', MESSAGES.chunkWriteFailed);
  }

  return count ?? 0;
}

/** The debug view's chunk table (D-24). Ordered by `chunk_index` ascending. */
export async function listChunks(documentId: string): Promise<ChunkListItem[]> {
  const tenantId = await getTenantId();

  const { data, error } = await ragClient()
    .from('chunks')
    .select(CHUNK_COLUMNS)
    .eq('tenant_id', tenantId)
    .eq('document_id', documentId)
    .order('chunk_index', { ascending: true });

  if (error) {
    console.error('[DATABASE] listChunks', documentId, error);
    throw new RagError('DATABASE', 'Could not load the document chunks.', error);
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    chunkIndex: row.chunk_index,
    content: row.content,
    tokenCount: row.token_count,
    pageFrom: row.page_from,
    pageTo: row.page_to,
    headingPath: row.heading_path,
    charStart: row.char_start,
    charEnd: row.char_end,
  }));
}

// ------------------------------------------------------------------ Phase 3
// Embedding read/write. Same tenancy rule as everything above: `.eq('tenant_id',
// tenantId)` on every query IS the boundary, because ragClient() bypasses RLS.

/**
 * D-01. The rows just written by replaceChunks — which returns a COUNT, not ids.
 * Ordered by chunk_index so the caller's positional mapping is deterministic.
 */
export async function listChunksForEmbedding(documentId: string): Promise<ChunkForEmbedding[]> {
  const tenantId = await getTenantId();
  const { data, error } = await ragClient()
    .from('chunks')
    .select(CHUNK_EMBED_COLUMNS)
    .eq('tenant_id', tenantId)
    .eq('document_id', documentId)
    .order('chunk_index', { ascending: true });

  if (error) {
    console.error('[DATABASE] listChunksForEmbedding', documentId, error);
    throw new RagError('DATABASE', MESSAGES.chunkWriteFailed, error);
  }

  return (data ?? []).map((r) => ({
    id: r.id,
    documentId: null,
    content: r.content,
    headingPath: r.heading_path,
  }));
}

/**
 * D-02. The backfill predicate, and the ONLY skip logic in the phase (D-04 forbids a
 * cache on the inline path).
 *
 * All THREE arms are required. `embedding_model <> $model` alone matches NOTHING on
 * Phase-2 rows: the column DEFAULT already says 'text-embedding-3-small' on rows that
 * were never embedded at all, so the columns currently claim a model that never ran.
 * The `embedding is null` arm is what catches them.
 *
 * Rows stop matching as soon as they are updated, so the caller loops on page 0 until
 * this returns an empty array — no offset arithmetic, and an interrupted run resumes.
 */
export async function listChunksNeedingEmbedding(limit: number): Promise<ChunkForEmbedding[]> {
  const tenantId = await getTenantId();
  const { data, error } = await ragClient()
    .from('chunks')
    .select(CHUNK_BACKFILL_COLUMNS)
    .eq('tenant_id', tenantId)
    .or(
      `embedding.is.null,embedding_model.neq.${EMBEDDING_MODEL},embedding_dims.neq.${EMBEDDING_DIMS}`,
    )
    .order('document_id', { ascending: true })
    .order('chunk_index', { ascending: true })
    .limit(limit);

  if (error) {
    console.error('[DATABASE] listChunksNeedingEmbedding', error);
    throw new RagError('DATABASE', MESSAGES.chunkWriteFailed, error);
  }

  return (data ?? []).map((r) => ({
    id: r.id,
    documentId: r.document_id,
    content: r.content,
    headingPath: r.heading_path,
  }));
}

/**
 * The vector write-back. Per-row UPDATE, deliberately NOT a bulk insert-on-conflict:
 * PostgREST builds the full INSERT tuple before conflict resolution, and `chunks` has
 * NOT NULL columns without defaults (`content`, `token_count`), so the INSERT arm of
 * ON CONFLICT blows up (PostgREST#4046). Per-row also keeps each request ~30 KB —
 * 1536 float64s serialise to roughly 30 KB of JSON, so CHUNK_INSERT_BATCH_SIZE = 200
 * would build a ~6 MB request.
 */
export async function updateChunkEmbeddings(
  rows: readonly { id: string; embedding: number[] }[],
): Promise<void> {
  if (rows.length === 0) return;
  const tenantId = await getTenantId();
  const client = ragClient();

  for (let i = 0; i < rows.length; i += EMBED_WRITE_CONCURRENCY) {
    const slice = rows.slice(i, i + EMBED_WRITE_CONCURRENCY);
    const results = await Promise.all(
      slice.map((r) =>
        client
          .from('chunks')
          .update({
            // REQUIRED: the generated type is `string | null`. A number[] does not compile.
            embedding: JSON.stringify(r.embedding),
            // Explicit, NEVER the column default. The defaults already lie about
            // Phase-2 rows, and the D-02 staleness predicate is only trustworthy if
            // the claim is made exclusively by code that actually called the API.
            embedding_model: EMBEDDING_MODEL,
            embedding_dims: EMBEDDING_DIMS,
          })
          .eq('tenant_id', tenantId)
          .eq('id', r.id),
      ),
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      console.error('[DATABASE] updateChunkEmbeddings', `batch@${i}`, failed.error);
      throw new RagError('DATABASE', MESSAGES.embeddingFailed, failed.error);
    }
  }
}

// ------------------------------------------------------------------ Phase 5
// LEX-02. The lexical column's read/write pair. Same tenancy rule as everything
// above, and the same D-03 evaluation seam: the trailing tenant argument is what
// lets a backfill target EVAL_TENANT_ID without the product being able to pass a
// tenant by accident, because the product passes nothing.

// prettier-ignore
const CHUNK_LEXICAL_COLUMNS = 'id, content';

/**
 * Chunks whose normalised text is missing or stale.
 *
 * THREE ARMS ARE REQUIRED, for the same reason `listChunksNeedingEmbedding` needs three:
 * a row can be un-normalised, or normalised by an OLDER VERSION of the normaliser, or
 * normalised under a DIFFERENT TRUNCATION LENGTH. Only the first is expressible here.
 *
 * WHY THE OTHER TWO ARE SCRIPT-SIDE, AND WHAT THE CALLER MUST DO ABOUT IT. `chunks` has
 * no column recording which normaliser version or which `N` produced a row, so arms two
 * and three are a comparison against the CONFIG STAMP rather than against a column:
 * `scripts/lexical-backfill.mjs` takes `--all`, which re-normalises every row regardless
 * of `content_norm`. **A change to `LEXICAL_NORMALIZER_VERSION`, to `LEXICAL_TRUNCATION_N`
 * or to either stop-word list therefore requires `npm run lexical:backfill -- --all`.**
 * This function alone will report zero rows and be wrong.
 *
 * Two version columns were the alternative and were NOT taken: the `N` sweep in 05-09
 * re-runs the backfill wholesale anyway, and a per-row version column would be written
 * from exactly one place and read from exactly one place — a schema commitment bought to
 * express something the config stamp already says out loud on every results file.
 *
 * Rows stop matching as soon as they are updated, so the caller loops on page 0 until this
 * returns an empty array — no offset arithmetic, and an interrupted run resumes. That is
 * false for `--all` (every row always matches), which is why `opts.offset` exists and is
 * used only on that path.
 */
export async function listChunksNeedingLexical(
  limit: number,
  /** D-03 evaluation seam. Omitted in the product; supplied by a backfill run. */
  tenantId?: string,
  /** `all` disables the `content_norm is null` filter; `offset` pages a run that
   *  therefore never clears its own predicate. Both are backfill-only. */
  opts: { all?: boolean; offset?: number } = {},
): Promise<Array<{ id: string; content: string }>> {
  const tenant = await resolveTenantId(tenantId);

  let query = ragClient()
    .from('chunks')
    .select(CHUNK_LEXICAL_COLUMNS)
    .eq('tenant_id', tenant);

  if (!opts.all) query = query.is('content_norm', null);

  const offset = opts.offset ?? 0;
  const { data, error } = await query
    .order('document_id', { ascending: true })
    .order('chunk_index', { ascending: true })
    .range(offset, offset + limit - 1);

  if (error) {
    console.error('[DATABASE] listChunksNeedingLexical', error);
    throw new RagError('DATABASE', MESSAGES.chunkWriteFailed, error);
  }

  return (data ?? []).map((r) => ({ id: r.id, content: r.content }));
}

/**
 * The normalised-text write-back. Per-row UPDATE at bounded concurrency, deliberately NOT
 * a bulk insert-on-conflict, for the reason `updateChunkEmbeddings` records: PostgREST
 * builds the full INSERT tuple before conflict resolution and `chunks` has NOT NULL
 * columns without defaults, so the INSERT arm blows up (PostgREST#4046).
 *
 * `content_tsv` is never named: the database generates it from `content_norm` inside this
 * same UPDATE. That is the whole reason the column is generated rather than written — two
 * writers of one derived value is how index and query drift apart.
 *
 * The normalisation itself is not performed here. It is produced by lib/rag/chunk/, in the
 * pass that already walks the chunk text; this function only persists what it is handed.
 */
export async function updateChunkNormalized(
  rows: readonly { id: string; contentNorm: string }[],
  /** D-03 evaluation seam. Omitted in the product; supplied by a backfill run. */
  tenantId?: string,
): Promise<void> {
  if (rows.length === 0) return;
  const tenant = await resolveTenantId(tenantId);
  const client = ragClient();

  for (let i = 0; i < rows.length; i += EMBED_WRITE_CONCURRENCY) {
    const slice = rows.slice(i, i + EMBED_WRITE_CONCURRENCY);
    const results = await Promise.all(
      slice.map((r) =>
        client
          .from('chunks')
          .update({ content_norm: r.contentNorm })
          .eq('tenant_id', tenant)
          .eq('id', r.id),
      ),
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      console.error('[DATABASE] updateChunkNormalized', `batch@${i}`, failed.error);
      throw new RagError('DATABASE', MESSAGES.chunkWriteFailed, failed.error);
    }
  }
}

/** D-13. Two head counts plus one tiny read for the model/dims actually stored. */
export async function countEmbeddedChunks(documentId: string): Promise<ChunkEmbeddingStatus> {
  const tenantId = await getTenantId();
  const client = ragClient();

  const { count: total, error: totalError } = await client
    .from('chunks')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('document_id', documentId);

  if (totalError) {
    console.error('[DATABASE] countEmbeddedChunks', documentId, totalError);
    throw new RagError('DATABASE', 'Could not load the embedding status.', totalError);
  }

  const { count: embedded, error: embeddedError } = await client
    .from('chunks')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('document_id', documentId)
    .not('embedding', 'is', null);

  if (embeddedError) {
    console.error('[DATABASE] countEmbeddedChunks', documentId, embeddedError);
    throw new RagError('DATABASE', 'Could not load the embedding status.', embeddedError);
  }

  // The model/dims that are actually stored, read off a row that genuinely carries a
  // vector — never off a row whose columns are still the schema default.
  const { data, error } = await client
    .from('chunks')
    .select('embedding_model, embedding_dims')
    .eq('tenant_id', tenantId)
    .eq('document_id', documentId)
    .not('embedding', 'is', null)
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('[DATABASE] countEmbeddedChunks', documentId, error);
    throw new RagError('DATABASE', 'Could not load the embedding status.', error);
  }

  return {
    total: total ?? 0,
    embedded: embedded ?? 0,
    model: data?.embedding_model ?? null,
    dims: data?.embedding_dims ?? null,
  };
}

/**
 * Eval-fixture preflight. Returns which of the given content hashes actually exist
 * for this tenant, so the runner can refuse to score against a stale fixture —
 * a recall number computed against dangling keys is worse than no number.
 *
 * `content_hash` is the ONLY stable key an eval fixture may use. `chunks.id` is not:
 * `replaceChunks` deletes and re-inserts with fresh uuids on every reprocess, and the
 * D-21 model swap triggers exactly that. A uuid-keyed fixture would read recall 0.0
 * after a swap and the phase would look catastrophically failed for a reason that has
 * nothing to do with embeddings.
 */
export async function findExistingContentHashes(
  hashes: readonly string[],
  /** D-03 evaluation seam. Omitted in the product; supplied by an evaluation run. */
  explicitTenantId?: string,
): Promise<Set<string>> {
  if (hashes.length === 0) return new Set();
  const tenantId = await resolveTenantId(explicitTenantId);
  const { data, error } = await ragClient()
    .from('chunks')
    .select('content_hash')
    .eq('tenant_id', tenantId)
    .in('content_hash', [...hashes]);

  if (error) {
    console.error('[DATABASE] findExistingContentHashes', error);
    throw new RagError('DATABASE', 'Could not verify the eval fixture.', error);
  }

  return new Set(
    (data ?? []).map((r) => r.content_hash).filter((h): h is string => h !== null),
  );
}

/** SCOPE-13. What the second read returns per chunk, now that it also carries ownership. */
export type ChunkHeadingInfo = {
  headingPath: string | null;
  clientId: string;
  clientName: string;
};

/**
 * D-10 / Open Question 2. The retrieval function does not return `heading_path`, and
 * 05-10's rewrite of it deliberately kept that so: widening the RETURNS TABLE would also
 * widen the generated row type that Phase 4 consumes. So the caller gets it from a second
 * read, joined in TypeScript. No schema risk.
 *
 * THIS IS THE SECOND, NON-RETRIEVAL READ OF `chunks`, and SCOPE-06 named it as the most
 * easily missed hole in Phase 6: a per-client filter added to the retrieval function alone
 * would have left this one reading everything the tenant has, while it is precisely this
 * read that supplies the document titles and quoted passages a customer sees.
 * `tests/rag-boundary.test.mjs` surface 3 proves it is the only such read, which is what
 * made closing the hole a change to one function rather than an audit.
 *
 * `clientScope` is REQUIRED, with no default, for the same reason it is required on
 * `searchChunks`: an optional scope here would silently re-open the hole the required one
 * over there closed, and nothing downstream would look any different.
 *
 * THE IMPLEMENTATION IS AN EXPLICIT ID-SET INTERSECTION, not a PostgREST
 * `documents!inner(...)` embed. Resolving the admitted document ids first keeps every
 * column list in this directory a named, single, unbroken string literal and keeps each
 * table read inside the one file that owns it. It costs one extra round trip on a path
 * that already made two.
 *
 * THE HONEST TRADE-OFF, stated here rather than discovered later: the client name a
 * citation chip displays comes from a DIFFERENT QUERY than the predicate that admitted the
 * chunk. The two read the same resolved id set in the same request, so they can only
 * disagree if the data changes between them — but "can only" is not "cannot", and plan
 * 06-09's isolation test assertion 5 is what keeps the two agreeing.
 */
export async function listChunkHeadingPaths(
  chunkIds: readonly string[],
  clientScope: ClientScope,
  /** D-03 evaluation seam. `searchChunks` forwards the tenant it actually queried. */
  explicitTenantId?: string,
): Promise<Map<string, ChunkHeadingInfo>> {
  if (chunkIds.length === 0) return new Map();
  const tenantId = await resolveTenantId(explicitTenantId);

  // Throws on an absent or malformed scope. Not belt-and-braces: this function is exported
  // from the barrel and `tsconfig.json` never sees a `.mjs` caller.
  const clientIds = resolveScopeIds(clientScope, deriveSharedClientId(tenantId));

  const [allowedDocs, clientNames] = await Promise.all([
    listDocumentIdsForClients(clientIds, tenantId),
    listClientNames(clientIds, tenantId),
  ]);
  if (allowedDocs.size === 0) return new Map();

  const { data, error } = await ragClient()
    .from('chunks')
    .select(CHUNK_HEADING_COLUMNS)
    .eq('tenant_id', tenantId)
    .in('id', [...chunkIds])
    // THE SCOPE, applied as an intersection with the ids the scope admits. A chunk whose
    // document belongs to a client outside the scope simply has no entry in the returned
    // map — the caller sees an absence, never another client's heading.
    .in('document_id', [...allowedDocs.keys()]);

  if (error) {
    console.error('[DATABASE] listChunkHeadingPaths', error);
    throw new RagError('DATABASE', 'Could not load the chunk headings.', error);
  }

  const out = new Map<string, ChunkHeadingInfo>();
  for (const r of data ?? []) {
    const clientId = allowedDocs.get(r.document_id);
    // Unreachable via the `.in()` above; kept because an entry without an owning client
    // would have to invent a name, and inventing one is how a chip ends up labelled with
    // a client that does not own the passage under it.
    if (!clientId) continue;
    out.set(r.id, {
      headingPath: r.heading_path,
      clientId,
      clientName: clientNames.get(clientId) ?? '',
    });
  }
  return out;
}

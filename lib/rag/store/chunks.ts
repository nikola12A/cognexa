import 'server-only';

import type { ChunkDraft } from '../chunk/types';
import { CHUNK_INSERT_BATCH_SIZE } from '../config';
import { RagError } from '../errors';
import { MESSAGES } from '../messages';
import { getTenantId } from '../tenant';
import type { ChunkListItem } from '../types';
import { ragClient, type ChunkInsert } from './client';

/**
 * Every read and write of `chunks` lives in this file.
 *
 * `ragClient()` uses the service-role key and bypasses RLS, so the
 * `.eq('tenant_id', tenantId)` on every query below IS the tenancy boundary — it
 * is application code, not a database guarantee, until Milestone 2 adds policies.
 * No function here accepts a tenant argument; each resolves it via `getTenantId()`.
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

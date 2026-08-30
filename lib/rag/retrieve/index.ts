import 'server-only';
import { EMBEDDING_DIMS, MIN_SIMILARITY, SEARCH_DEFAULT_TOP_K } from '../config';
import { embedQuery } from '../embed/query';
import { RagError } from '../errors';
import { MESSAGES } from '../messages';
import { listChunkHeadingPaths } from '../store/chunks';
import { ragClient } from '../store/client';
import { resolveTenantId } from '../tenant';
import type { RetrievedChunk, SearchOptions, SearchResult } from './types';

/**
 * THE only file in this repository that names 'match_chunks'.
 *
 * Distance is never computed here. `similarity` is derived in SQL from the `<=>`
 * operator, so "higher is better" is decided in exactly one line of the migration
 * and the sign can only be wrong in one place. A similarity helper in TypeScript is
 * banned by the project instructions — OpenAI vectors are already L2-normalised, so
 * it would be a slower, sign-error-prone duplicate of the operator.
 *
 * NO LLM is involved (EMB-06). The only outbound call is the embeddings API.
 */
export async function searchChunks(opts: SearchOptions): Promise<SearchResult> {
  const startedAt = Date.now();
  const tenantId = await resolveTenantId(opts.tenantId);
  // Not decoration. A probe that hides which request it actually sent produces
  // numbers describing a configuration nobody chose (the 260822-rk7 lesson), and
  // the difference between the eval tenant and the UI tenant is invisible in every
  // other output this function produces.
  console.log('[SEARCH] tenant', tenantId, opts.tenantId ? '(explicit)' : '(default)');

  // D-07: normalised, no heading prefix. Same representation as the corpus.
  const vector = opts.queryVector ?? (await embedQuery(opts.query));
  console.log('[SEARCH] vector', opts.queryVector ? 'frozen' : 'live');
  if (vector.length !== EMBEDDING_DIMS) {
    console.error('[EMBEDDING] query vector dims', vector.length, 'expected', EMBEDDING_DIMS);
    throw new RagError('EMBEDDING', MESSAGES.embeddingFailed);
  }

  const documentIds = opts.documentIds?.length ? opts.documentIds : undefined;

  const { data, error } = await ragClient().rpc('match_chunks', {
    // Required and defaultless by design: Postgres errors on a caller that forgets
    // it, converting a silent cross-tenant leak into a hard failure. Omitting it
    // here is also a TypeScript error — Args.p_tenant_id has no `?`.
    p_tenant_id: tenantId,
    // JSON.stringify is REQUIRED: the generated type is `string`. A raw number[]
    // arrives at Postgres as a JSON array, which will not implicitly cast to vector.
    p_query_embedding: JSON.stringify(vector),
    p_match_count: opts.topK ?? SEARCH_DEFAULT_TOP_K,
    p_min_similarity: opts.minSimilarity ?? MIN_SIMILARITY,
    p_document_ids: documentIds,
  });

  if (error) {
    console.error('[DATABASE] match_chunks', error);
    throw new RagError('DATABASE', MESSAGES.searchFailed, error);
  }

  const rows = data ?? [];
  // D-10 / Open Question 2: match_chunks does not return heading_path, and Phase 3
  // adds NO migration — changing the RPC's RETURNS TABLE would also change
  // MatchChunksResult, which Phase 4 consumes. One extra tenant-filtered read on an
  // operator-only page is the cheaper trade.
  // The SAME tenantId the RPC was given, never re-resolved: re-resolving would read
  // the ambient tenant while the search read the explicit one, and the join would
  // silently return no heading for every row.
  const headings = await listChunkHeadingPaths(
    rows.map((r) => r.chunk_id),
    tenantId,
  );

  const results: RetrievedChunk[] = rows.map((r) => ({
    chunkId: r.chunk_id,
    documentId: r.document_id,
    documentTitle: r.document_title,
    chunkIndex: r.chunk_index,
    content: r.content,
    headingPath: headings.get(r.chunk_id) ?? null,
    // Typed non-null by typegen, but the columns ARE nullable (DOCX/TXT/MD have no
    // pages) — typegen cannot infer nullability of RETURNS TABLE columns.
    pageFrom: r.page_from as number | null,
    pageTo: r.page_to as number | null,
    similarity: r.similarity,
  }));

  return { results, tookMs: Date.now() - startedAt };
}

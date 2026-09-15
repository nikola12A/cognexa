import 'server-only';
import {
  EMBEDDING_DIMS,
  LEXICAL_ARM_DEPTH,
  LEXICAL_ARM_ENABLED,
  MIN_SIMILARITY,
  RERANK_CANDIDATE_DEPTH,
  RERANK_MODEL,
  RRF_K,
  SEARCH_DEFAULT_TOP_K,
  SEMANTIC_ARM_DEPTH,
} from '../config';
import { embedQuery } from '../embed/query';
import { RagError } from '../errors';
import { MESSAGES } from '../messages';
import { isRerankEnabled, RerankError, rerankChunks } from '../rerank';
import { listChunkHeadingPaths } from '../store/chunks';
import { ragClient } from '../store/client';
import { resolveTenantId } from '../tenant';
import { normalizeForLexical } from '../text/lexical';
import { deriveSharedClientId, resolveScopeIds } from './scope';
import type { RetrievedChunk, SearchOptions, SearchResult } from './types';

/**
 * THE only file in this repository that calls the retrieval RPC named by `RETRIEVAL_FUNCTION`.
 *
 * BOTH ARMS ARE FUSED IN SQL, not here. The 0003 migration computes the reciprocal
 * rank fusion, so Phase 6 has exactly one predicate location in which to enforce
 * per-client scoping — a fusion assembled in TypeScript would give it two.
 * `lib/rag/retrieve/rrf.ts` mirrors that arithmetic for testing and is deliberately NOT
 * on this path.
 *
 * Distance is never computed here. `similarity` is derived in SQL from the `<=>`
 * operator, so "higher is better" is decided in exactly one line of the migration and the
 * sign can only be wrong in one place. A similarity helper in TypeScript is banned by the
 * project instructions — OpenAI vectors are already L2-normalised, so it would be a
 * slower, sign-error-prone duplicate of the operator.
 *
 * The lexical terms are produced by the SAME normaliser that wrote `chunks.content_norm`,
 * imported rather than re-implemented. That symmetry is the whole reason the arm can
 * match anything: a query normalised at one truncation length against a column written at
 * another matches only where the shorter prefix happens to equal the longer, which looks
 * like it works.
 *
 * NO LLM is involved (EMB-06). The only outbound call is the embeddings API.
 */
export async function searchChunks(opts: SearchOptions): Promise<SearchResult> {
  const startedAt = Date.now();

  // SCOPE-05, THE RUNTIME HALF, and it is deliberately the first statement in the
  // function — before the tenant is resolved, before the embedding call, before the RPC.
  // A throw, never a default: if the scope is somehow absent at run time it must fail,
  // not fall back to a wider id set. `tsconfig.json`'s `include` covers `.ts`/`.tsx` only
  // and three of this function's five real call sites are `.mjs` evaluation scripts, so
  // for those three this is not belt-and-braces — it is the whole belt.
  const scope = opts.clientScope;
  if (!scope || typeof scope !== 'object' || (scope.kind !== 'shared' && scope.kind !== 'client')) {
    console.error('[SEARCH] no client scope', scope);
    throw new RagError('DATABASE', MESSAGES.searchFailed, { scope });
  }

  const tenantId = await resolveTenantId(opts.tenantId);
  // Not decoration. A probe that hides which request it actually sent produces
  // numbers describing a configuration nobody chose (the 260822-rk7 lesson), and
  // the difference between the eval tenant and the UI tenant is invisible in every
  // other output this function produces.
  console.log('[SEARCH] tenant', tenantId, opts.tenantId ? '(explicit)' : '(default)');

  // The shared tier is per-tenant, so this can only be resolved once the tenant is.
  // The resolver is pure and lives in `./scope`; the ENFORCEMENT is the SQL predicate
  // this array is handed to, not this line.
  const clientIds = resolveScopeIds(scope, deriveSharedClientId(tenantId));
  // The second axis of "which request did this probe actually send". `[SEARCH] tenant`
  // exists because a run that hides its own configuration produces numbers describing a
  // configuration nobody chose (the 260822-rk7 lesson); the scope is now exactly as
  // capable of being wrong and exactly as invisible in every other output.
  console.log('[SEARCH] scope', scope.kind, clientIds.length);

  // D-07: normalised, no heading prefix. Same representation as the corpus.
  const vector = opts.queryVector ?? (await embedQuery(opts.query));
  console.log('[SEARCH] vector', opts.queryVector ? 'frozen' : 'live');
  if (vector.length !== EMBEDDING_DIMS) {
    console.error('[EMBEDDING] query vector dims', vector.length, 'expected', EMBEDDING_DIMS);
    throw new RagError('EMBEDDING', MESSAGES.embeddingFailed);
  }

  const documentIds = opts.documentIds?.length ? opts.documentIds : undefined;

  // FUSE-08. Reranking changes HOW MANY ROWS ARE FETCHED, not only their order, so the
  // decision has to be made before the RPC. A caller asking for eight rows and reranking
  // eight rows has reordered a top eight — it has not reached the population 05-06 measured
  // as retrieved-but-mis-ranked, which is the entire reason the lever exists. So the fetch
  // widens to the reranker's candidate depth and the list is truncated to `topK` AFTER the
  // reordering.
  const topK = opts.topK ?? SEARCH_DEFAULT_TOP_K;
  const wantRerank = opts.rerank ?? isRerankEnabled();
  const matchCount = wantRerank ? Math.max(topK, RERANK_CANDIDATE_DEPTH) : topK;

  // Logged on every call, because a query that normalises to ZERO terms means the
  // lexical arm contributes nothing at all for that question and the result is pure
  // vector search wearing a hybrid label. That must be visible rather than inferred from
  // a flat number later.
  //
  // AMENDMENT A-2 (2026-09-04) made `off` a declared value of the mechanism knob. Disabling
  // the arm is passing an EMPTY term array — not a second code path: 05-10's `zzzqqq` control
  // measured the fusion with no terms as byte-identical to pure vector search at all ten
  // positions, every `lexical_rank` NULL. So the SQL below is unchanged and the difference is
  // an input value, which is why the comparison between the two is honest.
  //
  // THE DEFAULT IS OFF, and the default is set HERE rather than left to 05-15, because the
  // freeze forbids `lib/rag/` changing afterwards: leaving the flip to a later plan would
  // guarantee either a voided freeze or a shipped configuration nobody measured.
  const lexicalOn = opts.lexical ?? LEXICAL_ARM_ENABLED;
  const terms = lexicalOn ? normalizeForLexical(opts.query) : [];
  console.log('[SEARCH] terms', terms.length, lexicalOn ? '' : '(lexical arm OFF)');

  const { data, error } = await ragClient().rpc('search_chunks_scoped', {
    // Required and defaultless by design: Postgres errors on a caller that forgets
    // it, converting a silent cross-tenant leak into a hard failure. Omitting it
    // here is also a TypeScript error — Args.p_tenant_id has no `?`.
    p_tenant_id: tenantId,
    // SCOPE-04/SCOPE-05, and the same mechanism as the line above for the same reason:
    // defaultless in SQL, so Postgres errors on a caller that forgets it and typegen
    // emits the key without a `?`. The caller's `ClientScope` reached this array through
    // one pure resolver; the filtering itself happens inside the function's `allowed_docs`
    // CTE, which both fusion arms read from.
    p_client_ids: clientIds,
    // JSON.stringify is REQUIRED: the generated type is `string`. A raw number[]
    // arrives at Postgres as a JSON array, which will not implicitly cast to vector.
    p_query_embedding: JSON.stringify(vector),
    p_query_terms: terms,
    p_match_count: matchCount,
    p_document_ids: documentIds,
    // All three FIXED by 05-SEARCH-SPACE.md. The arm depths are passed explicitly and are
    // deliberately independent of match_count: an arm sized from the requested row count
    // would make recall@5 and recall@20 describe two different retrieval systems.
    p_rrf_k: RRF_K,
    p_lex_depth: LEXICAL_ARM_DEPTH,
    p_vec_depth: SEMANTIC_ARM_DEPTH,
  });

  if (error) {
    console.error('[DATABASE] search_chunks_scoped', error);
    throw new RagError('DATABASE', MESSAGES.searchFailed, error);
  }

  const rows = data ?? [];
  // Pitfall 2, made visible rather than inferred. `client_id` is the first predicate in
  // this system with real selectivity, and pgvector applies filters AFTER the index scan —
  // so a scoped search can come back short of the depth it asked for while every other
  // signal this function logs looks healthy, and the only later symptom is a flat recall
  // number nobody can attribute. Plan 06-11 turns this into a hard failure inside the eval
  // harness; here it is a warning, because a customer request must still be served.
  if (rows.length < matchCount) {
    console.warn('[SEARCH] under-return', rows.length, 'of', matchCount);
  }

  // D-10 / Open Question 2: the retrieval function does not return heading_path, and the
  // decision to keep it out of the RETURNS TABLE survives the rewrite — adding it would
  // change the generated Returns type that Phase 4 consumes. One extra tenant-filtered
  // read on an operator-only page is the cheaper trade.
  // The SAME tenantId the RPC was given, never re-resolved: re-resolving would read
  // the ambient tenant while the search read the explicit one, and the join would
  // silently return no heading for every row.
  // The SAME clientScope as well, for exactly the same reason: re-deriving it would read
  // one scope while the search read another, and a second read that admits fewer documents
  // than the first returns no heading — and now no owning client — for every row.
  const headings = await listChunkHeadingPaths(
    rows.map((r) => r.chunk_id),
    scope,
    tenantId,
  );

  // A row the RPC admitted but the second read did not is SCOPE DRIFT between two reads of
  // the same id set, and it is dropped rather than rendered. Fail closed: the alternative
  // is displaying a passage whose owning client could not be confirmed, in the one phase
  // whose entire purpose is that no such passage reaches a customer. Loud, because at a
  // steady corpus this should never fire.
  const undersupplied = rows.filter((r) => !headings.has(r.chunk_id));
  if (undersupplied.length > 0) {
    console.error('[SEARCH] scope drift — dropped', undersupplied.length, 'of', rows.length);
  }

  const results: RetrievedChunk[] = rows.flatMap((r) => {
    const info = headings.get(r.chunk_id);
    if (!info) return [];
    return [
      {
        chunkId: r.chunk_id,
        documentId: r.document_id,
        documentTitle: r.document_title,
        chunkIndex: r.chunk_index,
        content: r.content,
        headingPath: info.headingPath,
        // SCOPE-13. From the SAME scoped read that admitted the chunk's document, not from a
        // widened RETURNS TABLE — the D-10 precedent, which keeps the citation and sources
        // components off this change's blast radius.
        clientId: info.clientId,
        clientName: info.clientName,
        // Typed non-null by typegen, but the columns ARE nullable (DOCX/TXT/MD have no
        // pages, and a row only one arm returned has no rank or score from the other) —
        // typegen cannot infer nullability of RETURNS TABLE columns.
        pageFrom: r.page_from as number | null,
        pageTo: r.page_to as number | null,
        similarity: r.similarity as number | null,
        lexicalRank: r.lexical_rank as number | null,
        lexicalScore: r.lexical_score as number | null,
        semanticRank: r.semantic_rank as number | null,
        fusedScore: r.fused_score,
      },
    ];
  });

  // The similarity floor, applied HERE and no longer inside the SQL.
  //
  // It cannot live in the vector arm any more: truncating a candidate list before fusion
  // would delete rows the lexical arm might rank first, which is the one thing fusion
  // exists to prevent. So it is applied to the fused output, and a lexical-only row —
  // which carries no vector similarity to compare — is never dropped by it. Dropping
  // those would remove precisely the arm's unique contribution: 05-09 measured `n18` as
  // retrieved by nothing else in this system at any depth.
  //
  // 0 must survive as an explicit choice, so `??` and not `||` — the eval runner passes
  // 0 deliberately, because the threshold is an OUTPUT of that measurement.
  const floor = opts.minSimilarity ?? MIN_SIMILARITY;
  const kept = results.filter((r) => r.similarity === null || r.similarity >= floor);
  if (kept.length !== results.length) {
    console.log('[SEARCH] floor', floor, 'dropped', results.length - kept.length);
  }

  if (!wantRerank) {
    return { results: kept.slice(0, topK), tookMs: Date.now() - startedAt };
  }

  // FUSE-08 / D-12. AFTER the floor, deliberately: the floor is a vector-similarity gate on
  // the fused output (05-10) and reordering does not change which rows clear it, so applying
  // it first keeps its meaning unchanged and keeps this call off the path of rows that were
  // going to be dropped anyway.
  //
  // NOT hidden behind the stream. This happens before the first generated token — the design
  // streams citations before tokens and the reranker decides which citations exist — so its
  // latency is fully additive to TTFT. That is why the criterion is re-measured rather than
  // inherited whenever this is on.
  const depth = Math.min(kept.length, RERANK_CANDIDATE_DEPTH);

  // THE RERANKER IS NOT A HARD DEPENDENCY, and this branch exists because the alternative
  // was MEASURED failing. Running `chat:ttft` locally against a rate-limited key, six
  // consecutive rerank calls returned 429 after their retry, the error propagated out of
  // `searchChunks`, and SIX CHAT REQUESTS THAT WOULD OTHERWISE HAVE REFUSED CORRECTLY
  // returned an error instead — a vendor rate limit turned into a broken product surface.
  //
  // So a rerank failure degrades to the fused order, which is a real ranking that this phase
  // has measured end to end, rather than to an exception. The failure is NOT swallowed: it is
  // logged by CLASS (never with the response body, which is where a credential ends up echoed
  // into a log) and reported on the result as `rerank.failed`, so a caller that must not
  // accept a degraded ranking can refuse it. `eval-retrieval.mjs` does exactly that and stops
  // the run — the product prefers a slightly worse ordering to an error, and the instrument
  // prefers no number to a number whose configuration is not what it says.
  let reranked;
  try {
    reranked = await rerankChunks(opts.query, kept, { depth: RERANK_CANDIDATE_DEPTH });
  } catch (err) {
    const kind = err instanceof RerankError ? err.kind : 'network';
    console.error('[SEARCH] rerank FAILED', kind, '— falling back to the fused order');
    return {
      results: kept.slice(0, topK),
      tookMs: Date.now() - startedAt,
      rerank: {
        model: RERANK_MODEL,
        depth,
        tookMs: 0,
        waitedMs: 0,
        retries: 0,
        searchUnits: null,
        failed: kind,
      },
    };
  }

  console.log(
    '[SEARCH] rerank',
    RERANK_MODEL,
    'depth',
    depth,
    'took',
    reranked.tookMs,
    'ms retries',
    reranked.retries,
  );
  return {
    results: reranked.results.slice(0, topK),
    tookMs: Date.now() - startedAt,
    rerank: {
      model: RERANK_MODEL,
      depth,
      failed: null,
      tookMs: reranked.tookMs,
      // Added AFTER gate run 2 was measured, which is why `rerank-p6.json` and
      // `rerank-nap.json` carry `rerankWaitedMs: null`. `rerankTookMs` in those files is
      // already the clean vendor figure; only this diagnostic was missing, and re-running
      // sixty rate-limited vendor calls to populate a field whose value is arithmetic
      // (the configured spacing minus the call) would have been spending for nothing.
      waitedMs: reranked.waitedMs,
      retries: reranked.retries,
      searchUnits: reranked.searchUnits,
    },
  };
}

/**
 * Retrieval result shapes. Pure types — deliberately NO `server-only` here, so a
 * client component can `import type { RetrievedChunk }` without dragging the
 * service-role Supabase client into its bundle.
 */

// `import type`, so this stays a types-only module even though `./scope` has a runtime
// export: the specifier is erased at compile time and pulls nothing into any bundle.
import type { ClientScope } from './scope';

/** One row of a retrieval result, camelCased. Every score below comes from SQL — the
 *  fusion is computed in the retrieval RPC and nothing in TypeScript recomputes it.
 *  `lib/rag/retrieve/rrf.ts` mirrors the arithmetic for testing and is not on this path. */
export type RetrievedChunk = {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  chunkIndex: number;
  content: string;
  /** D-10. NOT returned by the retrieval function; joined in from a second
   *  tenant- and client-scoped read. */
  headingPath: string | null;
  /**
   * SCOPE-13. The client that owns this chunk's document, and that client's display name.
   *
   * Non-optional: `documents.client_id` is `NOT NULL` since 0004, so every retrieved chunk
   * has an owning client and a row that cannot name one is dropped rather than rendered.
   *
   * Both arrive from the SAME scoped second read that supplies `headingPath`, deliberately
   * rather than from a widened `RETURNS TABLE` — the D-10 precedent. The cost is that the
   * displayed name comes from a different query than the predicate that admitted the
   * chunk; `lib/rag/store/chunks.ts` states that trade-off where it is made.
   */
  clientId: string;
  clientName: string;
  pageFrom: number | null;
  pageTo: number | null;
  /**
   * Cosine similarity from the vector arm, derived in SQL from the `<=>` operator —
   * higher is better.
   *
   * NULL SINCE 05-10, and the nullability is the honest shape rather than an
   * inconvenience. A row the lexical arm found and the vector arm did not return has no
   * vector similarity at all, and this is exactly the population the lexical arm exists
   * for: measured in 05-09, its two genuine wins are `n02` and `n18`, and `n18` is
   * retrieved by nothing else in this system at any depth. Coercing that to 0 would make
   * it read as "maximally dissimilar", which is the opposite of true; coercing it to 1
   * would be a fabricated measurement. Every consumer handles the null.
   */
  similarity: number | null;
  /** FUSE-02. 1-based placement in the lexical arm, or null if that arm did not return
   *  this chunk within its declared depth. */
  lexicalRank: number | null;
  /** FUSE-02. The raw `ts_rank_cd` score at the declared normalisation bitmask. Null
   *  whenever `lexicalRank` is. Not comparable across queries — it has no inverse
   *  document weighting — so it is a diagnostic, never a threshold. */
  lexicalScore: number | null;
  /** FUSE-02. 1-based placement in the vector arm, or null if that arm did not return
   *  this chunk within its declared depth. Null exactly when `similarity` is. */
  semanticRank: number | null;
  /** FUSE-01. Σ 1/(k + rank) over the arms that returned this chunk. The ONLY field the
   *  final ordering is derived from, and the one that ties constantly — which is why the
   *  SQL carries a deterministic secondary sort (HARN-04). */
  fusedScore: number;
};

export type SearchOptions = {
  query: string;
  /**
   * SCOPE-05, SATISFIED HERE. Required — no `?`, and no default anywhere downstream.
   *
   * `search_chunks_scoped`'s `p_client_ids` has no SQL default, so `scripts/gen-types.mjs`
   * emits it without a `?` and omitting this at a `.ts` call site is a `tsc --noEmit`
   * error, which `npm run test` runs first. `searchChunks` additionally throws on an
   * absent or malformed value before it makes any network call, because three of this
   * function's five real call sites are `.mjs` evaluation scripts and `tsconfig.json`'s
   * `include` never sees them — for those three the throw is the only protection there is.
   *
   * A scope that can be forgotten is a scope that leaks, and the leak is another firm's
   * client documents in a paying customer's answer.
   */
  clientScope: ClientScope;
  topK?: number;
  /**
   * The vector-similarity floor. MOVED IN 05-10 from inside the SQL to the fused output,
   * and that is a behaviour change worth reading before relying on it.
   *
   * It may not be applied inside the vector arm any more: truncating a candidate list
   * before fusion is the one place a floor must not go, because a chunk the vector arm
   * scores weakly may be the chunk the lexical arm ranks first. So it is applied here,
   * after the fusion has already ordered and limited the rows — which means a run can
   * now return fewer than `topK` rows where the old SQL would have back-filled them.
   *
   * A LEXICAL-ONLY ROW IS NOT SUBJECT TO IT. It has no vector similarity to compare, and
   * dropping it at a vector floor would delete precisely the arm's unique contribution.
   */
  minSimilarity?: number;
  documentIds?: string[] | null;
  /**
   * D-03, the evaluation seam. Omitted everywhere in the product; supplied only by
   * an evaluation run that must not read the tenant the UI writes to. Optional, so
   * the default path is unchanged.
   *
   * The deliberate contrast with `clientScope` above, which this comment used to
   * anticipate and which 06-04 discharged: this one is optional because omitting it
   * resolves to the ambient tenant, which is a NARROWING every product call site wants.
   * Omitting a scope would be a WIDENING, so that one has no optional form at all.
   */
  tenantId?: string;
  /** Evaluation-only bypass of the embedding call (HARN-02). Production NEVER sets it.
   *  `query` stays required because the lexical arm needs the raw text. */
  queryVector?: number[];
  /**
   * FUSE-08 / D-12. Run the cross-encoder reranker over the fused candidates.
   *
   * Defaults to `isRerankEnabled()`, which reads one environment variable that is set
   * nowhere — so the product path is OFF unless somebody turns it on deliberately. The
   * evaluation runner passes `true` EXPLICITLY rather than exporting the variable, because
   * a measurement whose configuration depends on an ambient variable is a measurement
   * nobody can reproduce from the committed files.
   *
   * Setting it also widens the SQL fetch to `RERANK_CANDIDATE_DEPTH` before truncating to
   * `topK`, so a top-8 search really does rerank a top 20.
   */
  rerank?: boolean;
  /**
   * The lexical arm. `true` (the default, and the shipped behaviour) or `false` to run pure
   * vector retrieval through the same fused function.
   *
   * `05-SEARCH-SPACE.md` AMENDMENT A-2 added `off` as a declared value of the mechanism knob;
   * before that it was FIXED by omission. Setting it false sends an empty `p_query_terms`,
   * which 05-10's `zzzqqq` control measured as byte-identical to pure vector search — so this
   * is an input value, not a bypass, and both configurations are produced by the same SQL.
   */
  lexical?: boolean;
};

export type SearchResult = {
  results: RetrievedChunk[];
  /** Milliseconds spent in embedQuery + the RPC, plus the reranker when it ran. Displayed
   *  on /search; it is the only latency signal the operator has while calibrating. */
  tookMs: number;
  /**
   * FUSE-08. Present ONLY when the reranker actually ran, so its absence is "it did not
   * run" rather than "it ran and produced nothing" — the same discipline `similarity`'s
   * nullability follows. Carries the vendor's own cost unit so per-question cost is a
   * measurement rather than an estimate, and the retry count so a latency figure quoted
   * without it cannot silently be describing a throttle.
   */
  rerank?: {
    model: string;
    depth: number;
    /**
     * `null` when the reranker ran. A failure CLASS when it did not and the fused order was
     * returned instead — `'rate-limited'`, `'no-credential'`, `'http-error'`, `'bad-response'`
     * or `'network'`.
     *
     * It is a field rather than an exception because a vendor blip must not break a customer
     * request, and it is a field rather than silence because a MEASUREMENT must never quietly
     * be taken on a configuration other than the one it claims. The evaluation runner stops on
     * a non-null value.
     */
    failed: string | null;
    /** The VENDOR call only. Excludes any deliberate rate-limit spacing — see `waitedMs`. */
    tookMs: number;
    /** Deliberate rate-limit spacing before the call. Always 0 on the product path. */
    waitedMs: number;
    retries: number;
    searchUnits: number | null;
  };
};

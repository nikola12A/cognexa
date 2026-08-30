/**
 * Retrieval result shapes. Pure types — deliberately NO `server-only` here, so a
 * client component can `import type { RetrievedChunk }` without dragging the
 * service-role Supabase client into its bundle.
 */

/** One row of a retrieval result, camelCased. `similarity` comes from SQL, derived
 *  there from the `<=>` operator — higher is better. Nothing in TypeScript computes it. */
export type RetrievedChunk = {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  chunkIndex: number;
  content: string;
  /** D-10. NOT returned by match_chunks; joined in from a second tenant-filtered read. */
  headingPath: string | null;
  pageFrom: number | null;
  pageTo: number | null;
  similarity: number;
};

export type SearchOptions = {
  query: string;
  topK?: number;
  minSimilarity?: number;
  documentIds?: string[] | null;
  /**
   * D-03, the evaluation seam. Omitted everywhere in the product; supplied only by
   * an evaluation run that must not read the tenant the UI writes to. Optional, so
   * the default path is unchanged.
   *
   * Phase 6's `clientScope` is the same shape and will be REQUIRED (SCOPE-05) — a
   * scope that can be forgotten is a scope that leaks. Written down here so Phase 6
   * inherits a deliberate difference rather than an optional field it has to tighten.
   */
  tenantId?: string;
  /** Evaluation-only bypass of the embedding call (HARN-02). Production NEVER sets it.
   *  `query` stays required because the lexical arm needs the raw text. */
  queryVector?: number[];
};

export type SearchResult = {
  results: RetrievedChunk[];
  /** Milliseconds spent in embedQuery + the RPC. Displayed on /search; it is the
   *  only latency signal the operator has while calibrating. */
  tookMs: number;
};

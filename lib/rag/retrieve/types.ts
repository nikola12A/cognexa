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
};

export type SearchResult = {
  results: RetrievedChunk[];
  /** Milliseconds spent in embedQuery + the RPC. Displayed on /search; it is the
   *  only latency signal the operator has while calibrating. */
  tookMs: number;
};

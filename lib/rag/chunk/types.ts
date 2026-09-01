/**
 * The chunking contract: what plan 03 produces and plan 04 persists.
 */

/** One row-to-be of `chunks`. Field names map 1:1 to columns that exist in
 *  supabase/migrations/0001_init.sql, plus `contentNorm` from 0002_lexical_columns.sql. */
export type ChunkDraft = {
  chunkIndex: number; // -> chunk_index, 0-based, gapless
  content: string; // -> content, display text. heading_path is NOT prepended here;
  //    Phase 3 composes `${heading_path}\n\n${content}` at embed time.
  tokenCount: number; // -> token_count, from cl100k_base
  pageFrom: number | null; // -> page_from
  pageTo: number | null; // -> page_to (pageFrom < pageTo when the chunk spans a break)
  headingPath: string | null; // -> heading_path
  charStart: number; // -> char_start, offset into the canonical document text
  charEnd: number; // -> char_end
  contentHash: string; // -> content_hash, sha256 hex of `content`

  /**
   * -> content_norm. LEX-02. The lexically normalised form of `content`, produced by the
   * ONE normaliser in lib/rag/text/lexical.ts — the same function that produces the query
   * terms. `chunks.content_tsv` is generated from this column by the database, so a
   * document processed from now on lands searchable by the lexical arm with no backfill.
   *
   * It is a REQUIRED field and not `string | null`. The column is nullable so that NULL
   * can mean "never normalised", but nothing on the ingestion path is ever allowed to
   * produce that state: a draft that reaches the store has been normalised, and the type
   * is what makes forgetting it a compile error rather than a silently unsearchable
   * document. An EMPTY STRING is a legitimate value — a chunk of pure punctuation, or one
   * whose every token is shorter than LEXICAL_MIN_TERM_LENGTH, normalises to '' and HAS
   * been normalised.
   */
  contentNorm: string; // -> content_norm
};

export type ChunkStats = {
  chunkCount: number;
  tokenMin: number;
  tokenMean: number;
  tokenMax: number;
};

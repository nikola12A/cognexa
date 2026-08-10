/**
 * The chunking contract: what plan 03 produces and plan 04 persists.
 */

/** One row-to-be of `chunks`. Field names map 1:1 to the columns that already exist
 *  in supabase/migrations/0001_init.sql — no migration is needed in this phase. */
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
};

export type ChunkStats = {
  chunkCount: number;
  tokenMin: number;
  tokenMean: number;
  tokenMax: number;
};

/**
 * chunkDocument — turns an ExtractedDocument into ChunkDraft[].
 *
 * D-11's split hierarchy, in order: paragraph (one ExtractedBlock) -> sentence
 * (splitSentences) -> a hard token window, used only when a single sentence is
 * itself larger than the ceiling. Packing is greedy to CHUNK_TARGET_TOKENS with
 * an overlap of WHOLE trailing units, never a character slice — slicing text to
 * land on an exact overlap budget is precisely how a chunk ends up starting
 * mid-word.
 *
 * One parameter set serves Bulgarian and English alike (D-09). Nothing in this
 * file branches on which of the two it is looking at; that is what makes the
 * phase's third success criterion — comparable token histograms — checkable at
 * all. Every threshold is imported from ../config (D-12); none is inlined.
 *
 * Sizing is by cl100k_base token count, never by string length (CHUNK-01).
 * Bulgarian measures ~2.1 chars/token against English's ~4.5, so a
 * character-sized splitter yields Bulgarian chunks roughly twice as coarse —
 * degrading exactly the corpus this product exists to serve, and silently.
 *
 * REGRESSION TARGET. The research prototype ran this pipeline end-to-end over a
 * real 15-page Bulgarian services contract (43 171 characters, 415 sentence
 * units) and measured:
 *
 *     chunks 75 | tokens min 199 / mean 442 / max 506
 *     spanning a page break        18 of 75
 *     not ending on sentence punctuation 4 of 75  (all of them headings)
 *
 * Those five figures are MEASUREMENTS of one document, not tunables — the only
 * tunables are the four CHUNK_* imports below. If a future change moves the mean
 * far off 442 or drives the "not ending on sentence punctuation" share above a
 * handful, sentence segmentation has regressed even though nothing threw.
 *
 * Measured by `npm run chunks -- tests/fixtures/prilojenie-6.pdf` once this file
 * and the extraction adapters were both in place: 15 pages, 42 922 characters,
 * 55 chunks, tokens min 287 / mean 446 / max 506, page spans 15 of 55, open
 * endings 2 of 55. Fewer but fuller chunks than the prototype, because de-wrapping
 * and the abbreviation merge yield longer sentence units, so packing leaves less
 * headroom unused (min 287 against the prototype's 199). Mean and max match.
 */
import { createHash } from 'node:crypto';

import {
  CHUNK_MAX_TOKENS,
  CHUNK_MIN_TOKENS,
  CHUNK_OVERLAP_TOKENS,
  CHUNK_TARGET_TOKENS,
} from '../config';
import type { ExtractedDocument } from '../extract/types';
import { lexicalContent } from '../text/lexical';
import { splitSentences } from '../text/sentences';
import { countTokens, decodeTokens, encodeTokens } from '../text/tokens';
import type { ChunkDraft, ChunkStats } from './types';

/** The canonical document text is every block joined by this. char_start /
 *  char_end are offsets into THAT string, so the separator must be counted. */
const BLOCK_SEPARATOR = '\n\n';
/** Units are rejoined with a single space inside a chunk... */
const UNIT_SEPARATOR = ' ';
/** ...except across a heading unit, which keeps its own line in the debug view. */
const HEADING_SEPARATOR = '\n';

const WHITESPACE = /\s/;
/** A token-space cut can land mid-UTF-8; the decoder emits U+FFFD for the tail. */
const TRAILING_REPLACEMENT = /�+$/u;

/** The atom of packing: a sentence, a heading line, or a hard-window slice. */
type Unit = {
  text: string;
  tokens: number;
  /** From the owning ExtractedPage. Null for formats that have no pages (D-20). */
  pageNumber: number | null;
  headingPath: string | null;
  isHeading: boolean;
  charStart: number;
  charEnd: number;
};

/** A chunk before rendering. `carried` counts the leading units that arrived as
 *  overlap from the previous chunk — they must not claim the heading path. */
type PackedChunk = { units: Unit[]; carried: number };

// ---------------------------------------------------------------------------
// Step 1 — canonical text and units
// ---------------------------------------------------------------------------

function buildUnits(doc: ExtractedDocument): Unit[] {
  const units: Unit[] = [];
  let offset = 0;
  let isFirstBlock = true;

  for (const page of doc.pages) {
    for (const block of page.blocks) {
      if (!isFirstBlock) offset += BLOCK_SEPARATOR.length;
      isFirstBlock = false;

      const blockStart = offset;
      offset += block.text.length;
      if (block.text.trim() === '') continue;

      // A heading is never split: it is the shortest unit there is and cutting it
      // would strand half a title at a chunk edge.
      if (block.isHeading) {
        pushUnit(units, block.text, blockStart, page.pageNumber, block.headingPath, true);
        continue;
      }

      // Advance a cursor with indexOf so offsets survive the trim inside
      // splitSentences — re-searching the whole block would match a repeated
      // sentence at the wrong place.
      let cursor = 0;
      for (const sentence of splitSentences(block.text)) {
        const found = block.text.indexOf(sentence, cursor);
        const at = found === -1 ? cursor : found;
        cursor = at + sentence.length;
        pushUnit(units, sentence, blockStart + at, page.pageNumber, block.headingPath, false);
      }
    }
  }

  return units;
}

function pushUnit(
  units: Unit[],
  raw: string,
  rawStart: number,
  pageNumber: number | null,
  headingPath: string | null,
  isHeading: boolean,
): void {
  const leading = raw.length - raw.trimStart().length;
  const text = raw.trim();
  if (text === '') return;

  const start = rawStart + leading;
  const tokens = countTokens(text);
  if (tokens <= CHUNK_MAX_TOKENS) {
    units.push({
      text,
      tokens,
      pageNumber,
      headingPath,
      isHeading,
      charStart: start,
      charEnd: start + text.length,
    });
    return;
  }

  for (const piece of hardWindow(text, start)) {
    units.push({ ...piece, pageNumber, headingPath, isHeading });
  }
}

// ---------------------------------------------------------------------------
// Step 2 — the hard token window (D-11's last resort)
// ---------------------------------------------------------------------------

/**
 * Cuts a single oversize unit in token space, then SNAPS each cut back to the
 * last whitespace in the decoded slice. The cut point is chosen by token count
 * (CHUNK-01) but the boundary that is actually taken is a word boundary
 * (CHUNK-03) — the remainder is carried forward, so nothing is lost.
 */
function hardWindow(
  source: string,
  sourceStart: number,
): Pick<Unit, 'text' | 'tokens' | 'charStart' | 'charEnd'>[] {
  const pieces: Pick<Unit, 'text' | 'tokens' | 'charStart' | 'charEnd'>[] = [];
  let remaining = source;
  let offset = sourceStart;

  while (remaining.length > 0) {
    const ids = encodeTokens(remaining);
    let slice: string;

    if (ids.length <= CHUNK_MAX_TOKENS) {
      slice = remaining;
    } else {
      // BPE operates on bytes and a Cyrillic character spans two of them, so a
      // slice boundary can land inside a character. Drop the replacement tail
      // first — what is left is still an exact prefix of `remaining`.
      slice = decodeTokens(ids.slice(0, CHUNK_TARGET_TOKENS)).replace(TRAILING_REPLACEMENT, '');
      const cut = lastWhitespaceIndex(slice);
      if (cut > 0) slice = slice.slice(0, cut);
    }
    if (slice.length === 0) break; // unreachable; guards against a spin

    const leading = slice.length - slice.trimStart().length;
    const text = slice.trim();
    if (text !== '') {
      const charStart = offset + leading;
      pieces.push({
        text,
        tokens: countTokens(text),
        charStart,
        charEnd: charStart + text.length,
      });
    }

    offset += slice.length;
    remaining = remaining.slice(slice.length);
  }

  return pieces;
}

function lastWhitespaceIndex(text: string): number {
  for (let i = text.length - 1; i > 0; i -= 1) {
    if (WHITESPACE.test(text[i])) return i;
  }
  return -1;
}

// ---------------------------------------------------------------------------
// Step 3 — greedy pack with whole-unit overlap (D-08)
// ---------------------------------------------------------------------------

function pack(units: readonly Unit[]): PackedChunk[] {
  const packed: PackedChunk[] = [];
  let current: Unit[] = [];
  let carried = 0;
  let currentTokens = 0;

  for (const unit of units) {
    if (current.length > 0 && currentTokens + unit.tokens > CHUNK_TARGET_TOKENS) {
      if (current.length > carried) {
        packed.push({ units: current, carried });
        const tail = overlapTail(current);
        current = tail;
        carried = tail.length;
        currentTokens = tail.reduce((sum, u) => sum + u.tokens, 0);
      } else {
        // `current` holds nothing but overlap carried from the chunk just emitted,
        // and the incoming unit will not fit beside it. Emitting now would publish
        // a chunk that is a verbatim copy of the previous chunk's tail. Drop the
        // overlap for this one boundary instead.
        current = [];
        carried = 0;
        currentTokens = 0;
      }
    }
    current.push(unit);
    currentTokens += unit.tokens;
  }

  if (current.length > carried) packed.push({ units: current, carried });
  return packed;
}

/** Trailing units of an emitted chunk that fit inside the overlap budget, taken
 *  from the END and kept in order. Never the whole chunk — leaving at least one
 *  unit behind is what guarantees forward progress. */
function overlapTail(chunk: readonly Unit[]): Unit[] {
  const tail: Unit[] = [];
  let total = 0;
  for (let i = chunk.length - 1; i >= 1; i -= 1) {
    const unit = chunk[i];
    if (total + unit.tokens > CHUNK_OVERLAP_TOKENS) break;
    tail.unshift(unit);
    total += unit.tokens;
  }
  return tail;
}

// ---------------------------------------------------------------------------
// Step 4 — render
// ---------------------------------------------------------------------------

function joinUnits(units: readonly Unit[]): string {
  let content = '';
  for (let i = 0; i < units.length; i += 1) {
    const unit = units[i];
    if (i > 0) {
      content += unit.isHeading || units[i - 1].isHeading ? HEADING_SEPARATOR : UNIT_SEPARATOR;
    }
    content += unit.text;
  }
  return content.trim();
}

function render(chunk: PackedChunk, chunkIndex: number): ChunkDraft {
  const { units, carried } = chunk;
  const content = joinUnits(units);
  const pages = units
    .map((u) => u.pageNumber)
    .filter((p): p is number => p !== null);

  // The heading path belongs to the first unit that is genuinely NEW here; the
  // carried overlap still belongs to the previous section.
  const anchor = units[Math.min(carried, units.length - 1)];

  return {
    chunkIndex,
    content,
    // Recounted on the joined string: the join characters tokenise too, so the
    // sum of the unit counts is only an approximation.
    tokenCount: countTokens(content),
    pageFrom: pages.length > 0 ? Math.min(...pages) : null,
    pageTo: pages.length > 0 ? Math.max(...pages) : null,
    headingPath: anchor.headingPath,
    charStart: units[0].charStart,
    charEnd: units[units.length - 1].charEnd,
    // sha256 of the CHUNK TEXT. Unrelated to documents.content_hash, which is the
    // sha256 of the raw file bytes computed in the browser (DOC-05).
    contentHash: createHash('sha256').update(content).digest('hex'),
    // LEX-02. Computed HERE, in the pass that already walks the chunk text, beside the
    // hash that already reads the same string — not in a second traversal of the corpus
    // and not in the store. One place produces it, so `content_norm` cannot be written by
    // one code path and forgotten by another, and `chunks.content_tsv` follows from it in
    // the database automatically.
    contentNorm: lexicalContent(content),
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function chunkDocument(doc: ExtractedDocument): ChunkDraft[] {
  const packed = pack(buildUnits(doc));
  if (packed.length === 0) return [];

  // Step 5 — a trailing scrap embeds into noise. Fold it back into its
  // predecessor rather than shipping a fragment, skipping the units the
  // predecessor already holds as overlap so nothing is duplicated.
  if (packed.length > 1) {
    const last = packed[packed.length - 1];
    if (countTokens(joinUnits(last.units)) < CHUNK_MIN_TOKENS) {
      const previous = packed[packed.length - 2];
      const held = new Set(previous.units);
      previous.units = [...previous.units, ...last.units.filter((u) => !held.has(u))];
      packed.pop();
    }
  }

  // chunk_index is renumbered last: chunks_doc_index_key is unique on
  // (document_id, chunk_index), so a gap or a repeat is an insert failure.
  return packed.map(render);
}

export function chunkStats(chunks: readonly ChunkDraft[]): ChunkStats {
  if (chunks.length === 0) return { chunkCount: 0, tokenMin: 0, tokenMean: 0, tokenMax: 0 };

  const counts = chunks.map((c) => c.tokenCount);
  const total = counts.reduce((sum, n) => sum + n, 0);
  return {
    chunkCount: chunks.length,
    tokenMin: Math.min(...counts),
    tokenMean: Math.round(total / chunks.length),
    tokenMax: Math.max(...counts),
  };
}

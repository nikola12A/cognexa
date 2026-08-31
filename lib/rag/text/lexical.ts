import { LEXICAL_TRUNCATION_N } from '../config';
import { STOPWORDS_LEXICAL } from './stopwords-bg';

/**
 * LEX-01 — THE single producer of both the indexed lexemes and the query terms.
 *
 * WHY THIS FILE EXISTS AT ALL. PostgreSQL's `simple` configuration lowercases Cyrillic
 * correctly and tokenises it correctly, and then does zero morphology: `договор`,
 * `договора`, `договорът`, `договори` and `договорите` are five unrelated lexemes. No
 * Bulgarian dictionary can be installed on this platform — probe P2 answered with the
 * server naming the `tsearch_data` file it failed to open — no maintained Bulgarian
 * stemmer exists on npm, and Snowball has no Bulgarian algorithm. Morphology happens
 * here or nowhere.
 *
 * WHY ONE FUNCTION AND NOT TWO. The characteristic failure of the lexical arm is silence.
 * If the column and the query are normalised differently, `@@` is false for every row,
 * the arm contributes nothing, and the fused ranking is byte-identical to pure vector
 * search — which is indistinguishable from "hybrid did not help". The worst variant is
 * not the total mismatch but the partial one: two different truncation lengths match
 * wherever the shorter prefix happens to equal the longer, so it looks like it works.
 * Symmetry is therefore structural, not a convention: `lexicalContent` (index side) and
 * `lexicalTerms` (query side) are both thin names over `normalizeForLexical`, and neither
 * re-implements a step.
 *
 * WHY NOTHING SERVER-RESTRICTED IS IMPORTED. `language.ts` in this directory is already
 * imported directly by the client component `AnswerBody`, and preserving that property
 * here keeps the normaliser trivially unit-testable and reusable. This module reaches only
 * `../config` and `./stopwords-bg`, neither of which is restricted to the server runtime.
 *
 * The filtering set is `STOPWORDS_LEXICAL` from `./stopwords-bg` — `STOPWORDS_BG` merged
 * with the English list, because the corpus is mixed and an English chunk with no English
 * list is matched by `the` on every query.
 */

/**
 * Bumped whenever the pipeline changes shape. It enters the config stamp, so a normaliser
 * change without a backfill re-run is visible as a different stamp rather than as a
 * mysterious recall movement.
 */
export const LEXICAL_NORMALIZER_VERSION = 1;

/**
 * The shortest term this function may emit. NOT A TUNABLE, which is why it is here rather
 * than in `config.ts`: the SQL side builds its query by joining terms and handing the
 * result to `websearch_to_tsquery`, and that construction is free of an injection surface
 * only because no emitted term can ever be one of the two-letter English words that
 * function reads as operators. Lowering this would silently reopen that surface.
 * `tests/lexical.test.mjs` asserts the guarantee as its own named case.
 */
export const LEXICAL_MIN_TERM_LENGTH = 3;

/** Anything that is not a Unicode letter or digit is a boundary. The `u` flag is what
 *  makes `p{L}` match Cyrillic; the ASCII-only shorthand class would shred every
 *  Bulgarian word into nothing. */
const BOUNDARY = /[^\p{L}\p{N}]+/u;

/**
 * Steps 1-3 of the pipeline: NFC, lowercase, split on boundaries. No filtering and no
 * truncation.
 *
 * Exported for exactly one caller — `scripts/lexical-stopwords.mjs`, which counts document
 * frequency in order to DERIVE the stop-word list and therefore cannot apply it. Writing a
 * second splitter inside that script is precisely the drift this file exists to prevent.
 */
export function lexicalSplit(s: string): string[] {
  return s
    .normalize('NFC')
    .toLocaleLowerCase('bg')
    .split(BOUNDARY)
    .filter((t) => t !== '');
}

/**
 * THE producer. NFC -> lowercase -> split -> drop stop words -> drop tokens shorter than
 * `LEXICAL_MIN_TERM_LENGTH` -> truncate to `n`.
 *
 * The stop-word filter runs BEFORE truncation and that order is deliberate: a stop word
 * shorter than the minimum is removed by either rule, but a stop word of three or more
 * characters (`като`, `този`) must go before truncation, or its truncated prefix survives
 * as a high-frequency token that no list can then catch.
 *
 * `n` defaults to `LEXICAL_TRUNCATION_N` and exists as a parameter only so plan 05-09 can
 * sweep it on MRR. Every production call site takes the default.
 */
export function normalizeForLexical(s: string, n: number = LEXICAL_TRUNCATION_N): string[] {
  if (!Number.isInteger(n) || n < LEXICAL_MIN_TERM_LENGTH) {
    throw new RangeError(
      `truncation length must be an integer of at least ${LEXICAL_MIN_TERM_LENGTH}, got ${n}`,
    );
  }
  const out: string[] = [];
  for (const token of lexicalSplit(s)) {
    if (STOPWORDS_LEXICAL.has(token)) continue;
    if (token.length < LEXICAL_MIN_TERM_LENGTH) continue;
    out.push(token.slice(0, n));
  }
  return out;
}

/**
 * The index side. This is the string written to `chunks.content_norm`, from which the
 * `tsvector` column is generated.
 */
export function lexicalContent(s: string, n?: number): string {
  return normalizeForLexical(s, n).join(' ');
}

/**
 * The query side. Deliberately a name rather than an implementation: it exists so both
 * call sites read symmetrically and neither can drift onto a different function without
 * the drift being visible in one file.
 */
export function lexicalTerms(s: string, n?: number): string[] {
  return normalizeForLexical(s, n);
}

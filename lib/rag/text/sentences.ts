import { BG_ABBREVIATIONS, EN_ABBREVIATIONS, SEGMENTER_LOCALE } from '../config';

/**
 * Sentence segmentation for D-10.
 *
 * Measured: `Intl.Segmenter` output is BYTE-IDENTICAL for locales 'bg', 'en' and
 * 'und'. V8 exposes ICU's sentence BreakIterator but not CLDR's per-locale
 * suppression sets, so no abbreviation exception list is applied at any locale —
 * bare Segmenter splits `в гр. | София`, `ул. | Витоша`, `Prof. | Ivanov` and
 * `excl. | VAT`. The merge pass below IS the abbreviation handling, not a
 * backstop, and `SEGMENTER_LOCALE` is therefore cosmetic. Do not "fix" this by
 * threading `documents.language` through — it changes nothing.
 *
 * What Segmenter does get right and must not be reimplemented: decimals
 * (1250.50), internal-dot abbreviations (т.е.), quotes, and treating `\n` as a
 * break (which is what makes headings and list items their own units).
 */
const SEGMENTER = new Intl.Segmenter(SEGMENTER_LOCALE, { granularity: 'sentence' });

/** Trailing `word.` of the previous segment, allowing internal dots (`т.е.`) and hyphens (`д-р`). */
const ABBR_TAIL = /(?:^|[\s(«„"'])([\p{L}][\p{L}.\-]{0,6})\.\s*$/u;

/**
 * Case-folded union of both sets.
 *
 * The sets are stored in their natural case (`проф`, `Prof`), but real documents
 * capitalise an abbreviation whenever it opens a sentence — the research sample
 * itself contains `Проф. Иванов и доц. Петров`, where only the lowercase form is
 * listed. Matching case-sensitively would split at `Проф.` and leave a chunk
 * ending in a title.
 */
const ABBREVIATIONS_LOWER: ReadonlySet<string> = new Set(
  [...BG_ABBREVIATIONS, ...EN_ABBREVIATIONS].map((a) => a.toLowerCase()),
);

/** True when `text` ends in an abbreviation or a single-letter initial ("Г. Иванов"). */
export function endsWithAbbreviation(text: string): boolean {
  const token = ABBR_TAIL.exec(text)?.[1];
  if (token === undefined) return false;
  // A single letter is an initial; no list can enumerate those.
  return token.length === 1 || ABBREVIATIONS_LOWER.has(token.toLowerCase());
}

/** Splits a paragraph into sentence units, re-joining segments cut at an abbreviation. */
export function splitSentences(paragraph: string): string[] {
  const out: string[] = [];
  for (const { segment } of SEGMENTER.segment(paragraph)) {
    const prev = out.at(-1);
    if (prev !== undefined && endsWithAbbreviation(prev)) {
      out[out.length - 1] = prev + segment;
      continue;
    }
    out.push(segment);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

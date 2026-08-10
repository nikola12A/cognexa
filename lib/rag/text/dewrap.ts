import { endsWithAbbreviation } from './sentences';

const ENDS_SENTENCE = /[.!?:;»”"']\s*$/u;
const LIST_START = /^\s*(?:[-–—•*]|\(?\d+[.)]|\([a-zа-я0-9]+\)|Чл\.|§|[IVXLC]+\.)\s/u;

/** Visual lines -> real paragraphs. MANDATORY before sentence segmentation.
 *  Measured on a real Bulgarian PDF page: 48 raw lines -> 13 paragraphs. Without this
 *  the segmenter produced 68 fragments, most ending mid-sentence — D-11's paragraph
 *  tier can never fire on PDF text, which contains exactly zero "\n\n" (measured
 *  across three real Bulgarian PDFs). */
export function dewrapLines(lines: readonly string[]): string[] {
  const paragraphs: string[] = [];
  let current = '';

  for (const raw of lines) {
    const line = raw.replace(/[^\S\n]+/g, ' ').trim();

    if (!line) {
      if (current) {
        paragraphs.push(current);
        current = '';
      }
      continue;
    }

    if (!current) {
      current = line;
      continue;
    }

    // A line ending in "." is only a paragraph end if that "." actually ends a
    // sentence. `ул.` / `г.` / `Prof.` wrap mid-sentence constantly in real
    // documents, and flushing there produces exactly the mid-sentence break
    // CHUNK-03 forbids.
    const flush = LIST_START.test(line) || (ENDS_SENTENCE.test(current) && !endsWithAbbreviation(current));

    if (flush) {
      paragraphs.push(current);
      current = line;
    } else if (current.endsWith('-')) {
      current = current.slice(0, -1) + line; // de-hyphenate a wrapped word
    } else {
      current += ' ' + line;
    }
  }

  if (current) paragraphs.push(current);
  return paragraphs;
}

/** Convenience wrapper: dewrapLines(pageText.split('\n')). */
export function dewrapText(pageText: string): string[] {
  return dewrapLines(pageText.split('\n'));
}

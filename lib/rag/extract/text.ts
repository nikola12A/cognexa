/**
 * TXT / Markdown -> ExtractedDocument.
 *
 * The interesting half of this file is the DECODER, not the block builder:
 * legacy Bulgarian `.txt` files are cp1251 (windows-1251) far more often than
 * anyone expects, and read as UTF-8 they become a string of pure U+FFFD — a
 * 0.632 replacement ratio, which trips the D-14 mojibake gate and lands a
 * perfectly readable file in `failed`. Loud, and factually wrong.
 */
import { HEADING_PATH_MAX_LEVELS, HEADING_PATH_SEPARATOR } from '../config';
import { normalizeExtractedText } from '../text/normalize';
import type { ExtractedBlock, ExtractedDocument } from './types';

/** ATX headings only. Setext (`===` / `---`) is deliberately unsupported: it is
 *  rare, and `---` collides with YAML front-matter and thematic breaks. */
const ATX_HEADING = /^(#{1,6})\s+(.*)$/;

export function decodeTextFile(bytes: Uint8Array): string {
  // UTF-16 BOMs FIRST — a UTF-8 decode mangles UTF-16 input silently, and a silent
  // mangle is precisely the failure mode this phase exists to eliminate.
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    // Strict mode. TextDecoder strips a UTF-8 BOM itself (verified).
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Real Bulgarian Cyrillic in cp1251 is invalid UTF-8 with overwhelming
    // probability, so a throw here is near-proof of a legacy Windows encoding.
    // Without this fallback every such file hits the mojibake gate and lands in
    // `failed` — technically loud, factually wrong: the product can read it fine.
    return new TextDecoder('windows-1251').decode(bytes);
  }
}

function pushHeading(stack: (string | null)[], level: number, text: string): void {
  stack[level - 1] = text;
  for (let i = level; i < stack.length; i += 1) stack[i] = null;
}

function headingPathOf(stack: readonly (string | null)[]): string | null {
  const parts = stack.filter((entry): entry is string => entry !== null && entry.length > 0);
  return parts.length > 0 ? parts.join(HEADING_PATH_SEPARATOR) : null;
}

export function extractPlainText(
  bytes: Uint8Array,
  mimeType: 'text/plain' | 'text/markdown',
): ExtractedDocument {
  const normalised = normalizeExtractedText(decodeTextFile(bytes));
  const blocks: ExtractedBlock[] = [];
  const stack: (string | null)[] = new Array<string | null>(HEADING_PATH_MAX_LEVELS).fill(null);
  const isMarkdown = mimeType === 'text/markdown';

  // Plain text and Markdown genuinely HAVE blank lines, so D-11's paragraph tier
  // works as written. De-wrapping is a PDF fix and must NOT be applied here: it
  // would glue deliberately short lines (addresses, list items) together.
  for (const paragraph of normalised.split(/\n{2,}/)) {
    if (!isMarkdown) {
      const text = paragraph.trim();
      if (text.length > 0) blocks.push({ text, headingPath: null, isHeading: false });
      continue;
    }

    let pending: string[] = [];
    const flushPending = (): void => {
      const text = pending.join('\n').trim();
      pending = [];
      if (text.length > 0) blocks.push({ text, headingPath: headingPathOf(stack), isHeading: false });
    };

    for (const line of paragraph.split('\n')) {
      const heading = ATX_HEADING.exec(line);
      if (heading === null) {
        pending.push(line);
        continue;
      }
      flushPending();
      const title = heading[2].trim();
      if (title.length === 0) continue;
      pushHeading(stack, Math.min(heading[1].length, HEADING_PATH_MAX_LEVELS), title);
      blocks.push({ text: title, headingPath: headingPathOf(stack), isHeading: true });
    }
    flushPending();
  }

  const charCount = blocks.reduce((sum, block) => sum + block.text.length, 0);

  // D-20: a text file has no pages. No synthetic numbering, ever.
  return {
    pages: [{ pageNumber: null, blocks, charCount }],
    pageCount: null,
    charCount,
    emptyPages: [],
    warnings: [],
  };
}

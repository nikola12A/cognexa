/**
 * DOCX -> ExtractedDocument via mammoth's HTML output.
 *
 * WHY convertToHtml AND NOT THE TWO OBVIOUS ALTERNATIVES (both measured, D-25):
 *
 *  - `convertToMarkdown` backslash-escapes every period and hyphen. Measured output:
 *    `Стоката се връща в 14\-дневен срок ... 1250\.50 лв\.` Those escapes would be
 *    embedded, hashed and shown to the user in a citation. Unrecoverable noise.
 *  - `extractRawText` returns plain text in which a heading is indistinguishable
 *    from a paragraph, which makes D-19's `heading_path` unimplementable for DOCX.
 *
 * mammoth's output vocabulary is small and predictable (h1-h6, p, ul/ol/li,
 * table/tr/td, strong, em, a, br, img, sup/sub), so a ~40-line tag walker is
 * sufficient. Adding a general-purpose HTML/DOM parsing dependency would be pure
 * cost: megabytes of package for a fifteen-tag vocabulary.
 */
import mammoth from 'mammoth';

import { HEADING_PATH_MAX_LEVELS, HEADING_PATH_SEPARATOR } from '../config';
import { RagError } from '../errors';
import { MESSAGES } from '../messages';
import { normalizeExtractedText } from '../text/normalize';
import type { ExtractedBlock, ExtractedDocument } from './types';

/** Table cells are joined into one block per row with this separator. */
const TABLE_CELL_SEPARATOR = ' | ';

/** Matches one tag OR one run of text. Attribute values in mammoth's output never
 *  contain `>` (base64 data URIs are `[A-Za-z0-9+/=]`), so this is safe here and
 *  would not be for arbitrary HTML. */
const TOKEN = /<\/?([a-zA-Z][a-zA-Z0-9]*)[^>]*>|([^<]+)/g;
const HEADING_TAG = /^h([1-6])$/;

/** The five entities mammoth emits. `&amp;` is decoded LAST so `&amp;lt;` does not
 *  collapse to `<`. */
function decodeEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function clean(input: string): string {
  return normalizeExtractedText(decodeEntities(input)).trim();
}

function pushHeading(stack: (string | null)[], level: number, text: string): void {
  stack[level - 1] = text;
  for (let i = level; i < stack.length; i += 1) stack[i] = null;
}

function headingPathOf(stack: readonly (string | null)[]): string | null {
  const parts = stack.filter((entry): entry is string => entry !== null && entry.length > 0);
  return parts.length > 0 ? parts.join(HEADING_PATH_SEPARATOR) : null;
}

function walkHtml(html: string): ExtractedBlock[] {
  const blocks: ExtractedBlock[] = [];
  const stack: (string | null)[] = new Array<string | null>(HEADING_PATH_MAX_LEVELS).fill(null);

  let buffer = '';
  let headingLevel: number | null = null;
  let cells: string[] = [];

  const emitText = (): void => {
    const text = clean(buffer);
    buffer = '';
    if (text.length > 0) blocks.push({ text, headingPath: headingPathOf(stack), isHeading: false });
  };

  let match: RegExpExecArray | null;
  TOKEN.lastIndex = 0;
  while ((match = TOKEN.exec(html)) !== null) {
    const [raw, tagName, text] = match;

    if (text !== undefined) {
      buffer += text;
      continue;
    }

    const tag = (tagName ?? '').toLowerCase();
    const closing = raw.startsWith('</');
    const heading = HEADING_TAG.exec(tag);

    if (heading) {
      if (closing) {
        const title = clean(buffer);
        buffer = '';
        if (title.length > 0 && headingLevel !== null) {
          pushHeading(stack, headingLevel, title);
          blocks.push({ text: title, headingPath: headingPathOf(stack), isHeading: true });
        }
        headingLevel = null;
      } else {
        emitText();
        // h1 -> level 1; h2..h6 all collapse to level 2 (D-19 caps the path at
        // HEADING_PATH_MAX_LEVELS so a citation stays readable).
        headingLevel = Math.min(Number(heading[1]), HEADING_PATH_MAX_LEVELS);
      }
      continue;
    }

    switch (tag) {
      case 'p':
      case 'li':
        emitText();
        break;
      case 'tr':
        if (closing) {
          const row = cells.filter((cell) => cell.length > 0).join(TABLE_CELL_SEPARATOR);
          cells = [];
          if (row.length > 0) {
            blocks.push({ text: row, headingPath: headingPathOf(stack), isHeading: false });
          }
        } else {
          buffer = '';
          cells = [];
        }
        break;
      case 'td':
      case 'th':
        if (closing) {
          cells.push(clean(buffer));
          buffer = '';
        } else {
          buffer = '';
        }
        break;
      case 'br':
        buffer += ' ';
        break;
      case 'img':
        // DROPPED. mammoth inlines images as base64 `data:` URIs; an <img> carries
        // no text content, so discarding the tag discards the image entirely and
        // nothing lands in chunk text.
        break;
      default:
        // Inline and container tags (strong, em, a, sup, sub, ul, ol, table, tbody,
        // ...) contribute only their text content, which is already in `buffer`.
        break;
    }
  }

  emitText();
  return blocks;
}

export async function extractDocx(bytes: Uint8Array): Promise<ExtractedDocument> {
  let html: string;
  const warnings: string[] = [];

  try {
    // A Node Buffer, NOT an ArrayBuffer: the Turbopack/jszip inflate path is
    // sensitive to this (vercel/next.js#72863 — "uncompressed data size mismatch").
    const result = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    html = result.value;
    for (const message of result.messages) {
      warnings.push(typeof message === 'string' ? message : JSON.stringify(message));
    }
  } catch (err) {
    throw new RagError('EXTRACTION', MESSAGES.docxUnreadable, err);
  }

  // mammoth's `messages` is a WARNING channel (unrecognised styles). Never a failure.
  if (warnings.length > 0) console.warn('[extractDocx] mammoth messages:', warnings);

  const blocks = walkHtml(html);
  const charCount = blocks.reduce((sum, block) => sum + block.text.length, 0);

  // D-20: `.docx` has no page concept — pagination is a rendering artefact of the
  // viewer. A citation reading "стр. 7" that maps to nothing in the file is worse
  // than no page number at all, so pageNumber/pageCount stay null. No synthetic
  // numbering, ever.
  return {
    pages: [{ pageNumber: null, blocks, charCount }],
    pageCount: null,
    charCount,
    emptyPages: [],
    warnings,
  };
}

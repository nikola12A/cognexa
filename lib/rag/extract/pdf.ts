/**
 * PDF -> ExtractedDocument, page by page (EXT-05 / D-21).
 *
 * ONE parse, TWO views. `getDocumentProxy` is called exactly once and the same
 * proxy is handed to both `extractText` and `extractTextItems`; `withDocument`
 * inside unpdf destroys only proxies IT created, so destroying a caller-supplied
 * proxy is the caller's job — hence the `finally`.
 *
 * BENIGN pdf.js LOG NOISE. Extracting real Bulgarian PDFs emits, repeatedly:
 *   Warning: TypeError: Math.sumPrecise is not a function
 *   Warning: Cannot substitute the font because of its name: FILZKV+Arial-BoldMT
 *   Warning: TT: undefined function: 23
 * All three are NON-FATAL — text extracted perfectly in every measured case
 * (three documents, three different producers, zero U+FFFD). `Math.sumPrecise`
 * is a TC39 proposal pdf.js catches internally; the font warning exists because
 * unpdf resolves `standardFontDataUrl`/`cMapUrl` from the upstream pdf.js
 * distribution package, which it does not depend on, inside a bare try/catch —
 * and Bulgarian PDFs embed their own ToUnicode maps, so extraction is unaffected.
 * `failed` is decided ONLY by the D-13/D-14 gates in lib/rag/text/integrity.ts,
 * never by log output. Do NOT add that 34.5 MB pdf.js distribution package as a
 * dependency to silence these warnings — CLAUDE.md bans it, and it fixes nothing.
 */
import { getDocumentProxy, extractText, extractTextItems, type StructuredTextItem } from 'unpdf';

import { HEADING_MAX_CHARS, HEADING_PATH_MAX_LEVELS, HEADING_PATH_SEPARATOR } from '../config';
import { RagError } from '../errors';
import { MESSAGES } from '../messages';
import { dewrapLines } from '../text/dewrap';
import { normalizeExtractedText } from '../text/normalize';
import type { ExtractedBlock, ExtractedDocument, ExtractedPage } from './types';

/**
 * Adapter-local heuristics. Deliberately NOT in lib/rag/config.ts: these are
 * internal details of the font-size heading rule, not cross-module tunables,
 * and nothing outside this file may reference them (D-12 concerns call sites
 * sharing a value — there is no second call site here).
 */
/** A line must be this much larger than body text to count as a heading by size. */
const HEADING_FONT_SIZE_FACTOR = 1.05;
/** An all-caps line needs at least this many letters; "А." or "I" is not a heading. */
const HEADING_MIN_CAPS_LETTERS = 3;
/** Locale for the all-caps test — Bulgarian is the corpus language. */
const CAPS_LOCALE = 'bg';

/** One visual line WITH the font size it was drawn at. `extractText` alone cannot
 *  give this: it returns a plain string per page with no metrics attached. */
type SizedLine = { text: string; fontSize: number };

/** Rebuild visual lines from text items, carrying the largest font size seen on
 *  each line. Falls back to splitting `extractText`'s page string when a page
 *  yields no items at all (rare, but possible). */
function buildSizedLines(items: StructuredTextItem[] | undefined, pageText: string): SizedLine[] {
  if (!items || items.length === 0) {
    return pageText.split('\n').map((text) => ({ text, fontSize: 0 }));
  }

  const lines: SizedLine[] = [];
  let text = '';
  let fontSize = 0;

  for (const item of items) {
    text += item.str;
    fontSize = Math.max(fontSize, item.fontSize);
    if (item.hasEOL) {
      lines.push({ text, fontSize });
      text = '';
      fontSize = 0;
    }
  }
  if (text.trim().length > 0) lines.push({ text, fontSize });

  return lines;
}

/** Character-weighted modal font size across the whole document = body text size.
 *  Measured on three real Bulgarian PDFs the body size dominates overwhelmingly,
 *  e.g. 9.0 -> 1381 chars, 11.0 -> 39, 13.0 -> 18 (the 18 being the title
 *  "ГРАЖДАНСКИ ДОГОВОР"). */
function bodyFontSize(pages: readonly SizedLine[][]): number {
  const charsBySize = new Map<number, number>();

  for (const lines of pages) {
    for (const line of lines) {
      const size = Math.round(line.fontSize);
      charsBySize.set(size, (charsBySize.get(size) ?? 0) + line.text.trim().length);
    }
  }

  let modal = 0;
  let modalChars = -1;
  for (const [size, chars] of charsBySize) {
    if (chars > modalChars) {
      modal = size;
      modalChars = chars;
    }
  }
  return modal;
}

/** D-19 adapted. The CONTEXT heuristic's "followed by a blank line" half can NEVER
 *  fire: unpdf's per-page output contains exactly ZERO "\n\n" (measured across all
 *  three research documents). Font size replaces it, with an all-caps arm so a PDF
 *  that reports one uniform size degrades to "short + caps + no terminal period"
 *  rather than to nothing. */
function isHeadingLine(line: SizedLine, body: number): boolean {
  const text = line.text.trim();
  if (text.length === 0 || text.length > HEADING_MAX_CHARS) return false;
  if (text.endsWith('.')) return false;

  if (body > 0 && line.fontSize > body * HEADING_FONT_SIZE_FACTOR) return true;

  const letters = text.match(/\p{L}/gu);
  if (letters === null || letters.length < HEADING_MIN_CAPS_LETTERS) return false;
  return text === text.toLocaleUpperCase(CAPS_LOCALE);
}

/** Largest observed heading size is level 1; every other heading is level 2. */
function headingLevel(fontSize: number, headingSizes: readonly number[]): number {
  const isLargest = headingSizes.length > 0 && Math.round(fontSize) === headingSizes[0];
  return Math.min(isLargest ? 1 : HEADING_PATH_MAX_LEVELS, HEADING_PATH_MAX_LEVELS);
}

/** The heading stack is maintained ACROSS pages — a section started on page 3
 *  still owns the paragraphs on page 4. Setting a level clears everything below it. */
function pushHeading(stack: (string | null)[], level: number, text: string): void {
  stack[level - 1] = text;
  for (let i = level; i < stack.length; i += 1) stack[i] = null;
}

function headingPathOf(stack: readonly (string | null)[]): string | null {
  const parts = stack.filter((entry): entry is string => entry !== null && entry.length > 0);
  return parts.length > 0 ? parts.join(HEADING_PATH_SEPARATOR) : null;
}

export async function extractPdf(bytes: Uint8Array): Promise<ExtractedDocument> {
  let totalPages = 0;
  let pageText: string[] = [];
  let pageItems: StructuredTextItem[][] = [];

  try {
    // COPY. pdf.js TRANSFERS the underlying ArrayBuffer to its worker port, which
    // DETACHES the caller's view: a second call with the same Uint8Array throws
    // `DataCloneError: Cannot transfer object of unsupported type`, surfacing here
    // as the "PDF is corrupt or password-protected" message on a perfectly good
    // file. The pipeline (plan 04) downloads bytes once and may hash or re-read
    // them, so the adapter must not consume its own argument.
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    try {
      // mergePages:false is MANDATORY (EXT-05 / D-21). The `true` mode normalises
      // whitespace for you and destroys page boundaries — that trade is forbidden,
      // so normalising is our job (normalizeExtractedText, below).
      const textResult = await extractText(pdf, { mergePages: false });
      const itemsResult = await extractTextItems(pdf);
      totalPages = textResult.totalPages;
      pageText = textResult.text;
      pageItems = itemsResult.items;
    } finally {
      // `PDFDocumentProxy` has no `destroy()` — the teardown lives on its loading
      // task. This is exactly what unpdf's own `withDocument` calls
      // (`await pdf.loadingTask.destroy()`, dist/index.mjs:95); the plan's
      // `pdf.destroy()` does not exist and fails typecheck.
      await pdf.loadingTask.destroy();
    }
  } catch (err) {
    throw new RagError('EXTRACTION', MESSAGES.pdfUnreadable, err);
  }

  const linesByPage: SizedLine[][] = [];
  for (let i = 0; i < totalPages; i += 1) {
    linesByPage.push(buildSizedLines(pageItems[i], pageText[i] ?? ''));
  }

  const body = bodyFontSize(linesByPage);

  // Distinct heading sizes actually observed, largest first.
  const headingSizes = [
    ...new Set(
      linesByPage
        .flat()
        .filter((line) => isHeadingLine(line, body))
        .map((line) => Math.round(line.fontSize)),
    ),
  ].sort((a, b) => b - a);

  const stack: (string | null)[] = new Array<string | null>(HEADING_PATH_MAX_LEVELS).fill(null);
  const pages: ExtractedPage[] = [];
  const emptyPages: number[] = [];
  let charCount = 0;

  for (let i = 0; i < linesByPage.length; i += 1) {
    const pageNumber = i + 1;
    const blocks: ExtractedBlock[] = [];
    let run: string[] = [];

    // A run of non-heading lines becomes real paragraphs. A heading NEVER enters
    // de-wrapping — glued to the paragraph below it, it would poison both the
    // heading path and the chunk text.
    const flushRun = (): void => {
      if (run.length === 0) return;
      for (const paragraph of dewrapLines(run)) {
        const text = normalizeExtractedText(paragraph).trim();
        if (text.length > 0) {
          blocks.push({ text, headingPath: headingPathOf(stack), isHeading: false });
        }
      }
      run = [];
    };

    for (const line of linesByPage[i]) {
      if (isHeadingLine(line, body)) {
        flushRun();
        const text = normalizeExtractedText(line.text).trim();
        if (text.length === 0) continue;
        pushHeading(stack, headingLevel(line.fontSize, headingSizes), text);
        blocks.push({ text, headingPath: headingPathOf(stack), isHeading: true });
      } else {
        run.push(line.text);
      }
    }
    flushRun();

    const pageChars = blocks.reduce((sum, block) => sum + block.text.length, 0);
    // D-16: a page that yielded nothing is recorded, not fatal. Partial extraction
    // stays `ready` and the loss surfaces in the debug view.
    if (pageChars === 0) emptyPages.push(pageNumber);
    charCount += pageChars;
    pages.push({ pageNumber, blocks, charCount: pageChars });
  }

  return { pages, pageCount: totalPages, charCount, emptyPages, warnings: [] };
}

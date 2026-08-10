/**
 * The extraction contract.
 *
 * This is the interface boundary between plan 02 (which implements the PDF, DOCX
 * and plain-text adapters) and plan 03 (which chunks their output). Both are built
 * in the same wave against these types and neither reads the other's code, so a
 * change here must be made in both places at once.
 */

/** One paragraph of extracted text, already normalised and de-wrapped. */
export type ExtractedBlock = {
  text: string;
  /** Up to HEADING_PATH_MAX_LEVELS levels joined by HEADING_PATH_SEPARATOR,
   *  e.g. 'Раздел 4 > Връщане на стоки'. Null when no heading is in scope. */
  headingPath: string | null;
  /** True when this block IS a heading line (it is still emitted as content). */
  isHeading: boolean;
};

export type ExtractedPage = {
  /** 1-based for PDF. NULL for DOCX/TXT/MD — those formats have no pages (D-20).
   *  No synthetic numbering, ever. */
  pageNumber: number | null;
  blocks: ExtractedBlock[];
  /** Characters on this page after normalisation. Feeds the D-13 chars/page gate. */
  charCount: number;
};

export type ExtractedDocument = {
  pages: ExtractedPage[];
  /** Real page count for PDF; null for DOCX/TXT/MD (D-20). */
  pageCount: number | null;
  charCount: number;
  /** 1-based page numbers that yielded no text. Partial extraction is `ready`,
   *  not `failed` (D-16) — the loss is surfaced in the debug view instead. */
  emptyPages: number[];
  /** Non-fatal adapter notes (e.g. mammoth `messages`). Logged, never a failure. */
  warnings: string[];
};

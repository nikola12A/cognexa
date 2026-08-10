const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g; // ZWSP, ZWNJ, ZWJ, word-joiner, BOM
const SOFT_HYPHEN = /\u00AD/g;

/** Applied to extracted document text AND (in Phase 4) to the user's query.
 *  PITFALLS Pitfall 15: corpus and query MUST be normalised by this same function —
 *  a query normalised differently from the corpus silently degrades every retrieval.
 *  The last three replacements mirror unpdf's own normalizeMergedText, which is
 *  unreachable in the mergePages:false mode that EXT-05 requires. */
export function normalizeExtractedText(input: string): string {
  return input
    .normalize('NFC') // D-15 — before any measuring, chunking or hashing
    .replace(/\r\n?/g, '\n')
    .replace(SOFT_HYPHEN, '')
    .replace(ZERO_WIDTH, '')
    // U+201A/U+201E (the low-9 "quotes) are the OPENING forms in Bulgarian — „ЗОП“.
    // The research snippet listed only the high-9 forms, which normalised „12 март“
    // to „12 март" : the closing quote straightened and its opening partner did not.
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[^\S\n]+/g, ' ') // collapse runs of spaces/tabs, keep newlines
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
}

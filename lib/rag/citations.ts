/**
 * The ordinal map: retrieved chunks in, citable excerpts out.
 *
 * Pure — no I/O, no runtime imports, no server guard — so a client component may
 * import it directly, the same rule that lets it import `@/lib/rag/config`.
 */
import type { RetrievedChunk } from './retrieve/types';
import type { Citation } from './chat/types';

/** Ordinals are assigned by RETRIEVAL RANK, 1-based. The array order out matches
 *  the array order in, so citations[n-1] is always the chunk the model was shown
 *  as excerpt n.
 *
 *  SCOPE-13, AND ITS ONE HONEST CAVEAT. `clientName` is carried through from the
 *  `RetrievedChunk`, where it arrives from `listChunkHeadingPaths` — the same SCOPED
 *  second read that supplies the heading path (06-04). So the name a chip DISPLAYS
 *  comes from a different query than the predicate that ADMITTED the chunk, and
 *  nothing in this pure function can reconcile the two. That is stated rather than
 *  hidden: assertion 5 of 06-09's isolation test is what keeps them agreeing, and if
 *  they ever stop, a chip would name a client whose document was not the one
 *  retrieved — which is the failure this field exists to expose, wearing the costume
 *  of the fix. */
export function buildCitations(chunks: RetrievedChunk[]): Citation[] {
  return chunks.map((c, i) => ({
    ordinal: i + 1,
    chunkId: c.chunkId,
    documentId: c.documentId,
    documentTitle: c.documentTitle,
    clientId: c.clientId,
    clientName: c.clientName,
    chunkIndex: c.chunkIndex,
    headingPath: c.headingPath,
    pageFrom: c.pageFrom,
    pageTo: c.pageTo,
    snippet: c.content,
  }));
}

const ORDINAL_RE = /\[(\d{1,2})\]/g;

/** Which of `validOrdinals` the answer text actually cites. Drives the „не е цитиран"
 *  label in the Източници panel (D-17): every retrieved chunk is listed, and the ones
 *  the model did not cite are marked — at recall 0.500 that is the honest design,
 *  because when retrieval hands over the wrong passage something on screen says so.
 *
 *  The same 1-2 digit pattern the render-time plugin uses, so the panel's label and the
 *  prose can never disagree. Code fences are NOT excluded here on purpose: that is a
 *  render concern handled after markdown parsing, and applying it here would make the
 *  label wrong for a legitimately cited ordinal that also appears in a snippet. */
export function extractCitedOrdinals(text: string, validOrdinals: number[]): number[] {
  const valid = new Set(validOrdinals);
  const found = new Set<number>();
  ORDINAL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ORDINAL_RE.exec(text)) !== null) {
    const n = Number(m[1]);
    if (valid.has(n)) found.add(n);
  }
  return [...found].sort((a, b) => a - b);
}

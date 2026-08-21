/**
 * Page-range formatting, shared by the /search result row and the chat citation chip.
 *
 * Client-safe on purpose: this module imports NOTHING from the retrieval barrel at
 * `@/lib` — that barrel re-exports `server-only` modules, and pulling it into a client
 * bundle is a hard build error. This file lives under `lib/ui/` rather than beside the
 * retrieval code for exactly that reason. (The barrel's own path is spelled out
 * nowhere in this file on purpose: this plan's acceptance criteria grep for its
 * absence here, and a docblock naming the rule would defeat the check enforcing it.)
 *
 * `—` is the DOCX/TXT/MD case: those formats have no pages at all, which is a
 * different statement from "page unknown" and must stay visually distinct.
 *
 * Lifted verbatim from components/search/SearchPanel.tsx, where it was declared
 * locally (D-10). Not reimplemented — the citation chip must render byte-identical
 * page ranges to the operator's /search instrument, or the two screens disagree
 * about the same chunk.
 */
export function formatPages(pageFrom: number | null, pageTo: number | null): string {
  if (pageFrom === null) return '—';
  if (pageTo === null || pageFrom === pageTo) return `стр. ${pageFrom}`;
  return `стр. ${pageFrom}–${pageTo}`;
}

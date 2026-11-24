'use client';

import { CITATION_SNIPPET_MAX_CHARS } from '@/lib/rag/config';
import { MESSAGES } from '@/lib/rag/messages';
import { formatPages } from '@/lib/ui/format-pages';
import { detectLanguage } from '@/lib/rag/text/language';
import type { Citation } from '@/lib/rag/chat/types';

/**
 * One citation, as the reader's route from a marker in the prose to the evidence
 * behind it (04-UI-SPEC §8, D-15).
 *
 * Truncation happens IN JAVASCRIPT, at `CITATION_SNIPPET_MAX_CHARS`, never with a CSS
 * line-limiting utility. D-15 makes the truncation length a config constant, and a
 * purely visual clip would leave that constant describing nothing. The full chunk
 * already travelled in the stream, so „Покажи цялата" costs no second request.
 *
 * `citation.snippet` is `chunks.content` verbatim. It is never the synthetic
 * heading-prefixed string that was embedded — the reader must see the passage that is
 * in the document, not the one the retriever indexed.
 *
 * `lang` is applied to the passage separately from the prose around it, because quoted
 * evidence stays in its original language: a Bulgarian chunk quoted inside an English
 * answer is still Bulgarian, and a screen reader must switch voices for it.
 *
 * The chip body and the expansion control are two sibling buttons rather than one
 * nested pair — a button inside a button is invalid, and the alternative (a container
 * carrying the click) would be an element with a click handler and no keyboard
 * semantics, which this phase does not allow anywhere.
 *
 * The expansion control renders ONLY when there is something hidden to reveal.
 * Offering an expansion that changes nothing is noise.
 *
 * `formatPages` is imported, never reimplemented: the chip must render byte-identical
 * page ranges to the operator's /search instrument, or the two screens disagree about
 * the same chunk.
 *
 * Values and copy come from `@/lib/rag/config` and `@/lib/rag/messages` directly; the
 * package barrel above them re-exports server-only code and cannot enter a client
 * bundle.
 */

type CitationChipProps = {
  citation: Citation;
  /** True while this chip is the open one — pairs it with its inline marker. */
  active: boolean;
  expanded: boolean;
  onToggleActive: (ordinal: number) => void;
  onToggleExpanded: (ordinal: number) => void;
};

export default function CitationChip({
  citation,
  active,
  expanded,
  onToggleActive,
  onToggleExpanded,
}: CitationChipProps) {
  const full = citation.snippet;
  const truncated =
    full.length > CITATION_SNIPPET_MAX_CHARS
      ? `${full.slice(0, CITATION_SNIPPET_MAX_CHARS)}…`
      : full;
  const isTruncated = full.length > CITATION_SNIPPET_MAX_CHARS;

  return (
    <div
      className={[
        'w-full rounded-xl border bg-surface px-4 py-3 transition-all',
        expanded ? '' : 'sm:max-w-md',
        active
          ? 'border-accent shadow-[0_0_0_4px_rgb(99_102_241/0.12)]'
          : 'border-neutral-200 hover:border-indigo-200 hover:shadow-sm',
      ].join(' ')}
    >
      <button
        type="button"
        onClick={() => onToggleActive(citation.ordinal)}
        className="w-full rounded text-left focus-visible:ring-2 focus-visible:ring-accent"
      >
        <span className="flex items-baseline gap-2">
          <span
            className={`rounded-md px-1.5 py-px text-[11px] font-semibold ${active ? 'bg-accent text-white' : 'bg-indigo-50 text-accent'}`}
          >
            {citation.ordinal}
          </span>
          <span className="truncate text-sm font-semibold text-neutral-900">
            {citation.documentTitle}
          </span>
          <span className="whitespace-nowrap text-xs text-neutral-600">
            {formatPages(citation.pageFrom, citation.pageTo)}
          </span>
          {/* SCOPE-13 — WHOSE document this is, on the same row, after the pages.
              Two clients both have a „Договор за услуги": without this the chip is
              equally reassuring whether retrieval reached the right client or the
              wrong one, which is the whole failure the phase is about.

              Deliberately NOT accent-coloured when the chip is active. Only the [n]
              ordinal and the border change on activation; the accent list is closed
              and colouring an ownership label would read as a warning rather than a
              fact. The title above keeps its `truncate` and yields the space here.

              No special case for the firm-wide tier: the sentinel is a real client
              row, so its own name arrives in the data like any other. */}
          <span className="whitespace-nowrap text-xs text-neutral-600">
            · {citation.clientName}
          </span>
        </span>

        <span
          lang={detectLanguage(full) ?? 'bg'}
          className={[
            'mt-2 block break-words text-xs text-neutral-600',
            expanded ? 'whitespace-pre-wrap' : '',
          ].join(' ')}
        >
          {expanded ? full : truncated}
        </span>
      </button>

      {isTruncated ? (
        <button
          type="button"
          onClick={() => onToggleExpanded(citation.ordinal)}
          className="mt-2 rounded text-xs text-neutral-600 underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-accent"
        >
          {expanded ? MESSAGES.chatCitationCollapse : MESSAGES.chatCitationExpand}
        </button>
      ) : null}
    </div>
  );
}

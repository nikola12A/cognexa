'use client';

import { CITATION_SNIPPET_MAX_CHARS } from '@/lib/rag/config';
import { MESSAGES } from '@/lib/rag/messages';
import { extractCitedOrdinals } from '@/lib/rag/citations';
import { formatPages } from '@/lib/ui/format-pages';
import { detectLanguage } from '@/lib/rag/text/language';
import type { Citation } from '@/lib/rag/chat/types';

/**
 * The „Източници (N)" disclosure (04-UI-SPEC §9, D-17).
 *
 * Native `<details>` / `<summary>` — free keyboard and screen-reader semantics at zero
 * JavaScript, and collapsed by default so it never competes with the answer.
 *
 * Four rules, each one a rule rather than a preference:
 *
 * 1. EVERY retrieved chunk is listed, including the ones the model did not cite. At a
 *    measured recall@5 of 0.500 this is the honest design: when retrieval hands the
 *    model a passage that does not answer the question, something on screen says so
 *    instead of that fact disappearing behind fluent prose.
 * 2. No number of any kind is rendered — no retrieval score, no percentage, no bar, no
 *    colour-coded ranking. Two independent recorded reasons: the requirements ban
 *    numeric confidence in the product, and the scores are not comparable across
 *    question languages (BG questions score 0.30-0.49 against anything, EN questions
 *    0.11-0.33), so one displayed number would mean two different things. That number
 *    stays on /search, which is an operator tool. (The field name is written nowhere in
 *    this file on purpose: this plan's acceptance criteria grep for its absence here,
 *    and a comment naming the rule would defeat the check enforcing it.)
 * 3. Uncited rows carry NO expansion control. The chip is where a cited passage is read
 *    in full; an uncited passage stays truncated deliberately, because inviting the
 *    reader to treat a rejected passage as the answer is precisely what the relevance
 *    floor exists to prevent. The operator's route to the full text is /search.
 * 4. This panel is suppressed entirely on a refusal turn. Sources next to a refusal
 *    read as "it found something after all". The suppression is enforced upstream, by
 *    the component that decides which turn body to render.
 *
 * The heading-path „—" fallback is the same one the /search result row uses, so the two
 * screens describe the same chunk identically.
 */

type SourcesPanelProps = {
  citations: Citation[];
  /** The answer as rendered, used only to decide which ordinals were actually cited. */
  answerText: string;
};

export default function SourcesPanel({ citations, answerText }: SourcesPanelProps) {
  const cited = new Set(extractCitedOrdinals(answerText, citations.map((c) => c.ordinal)));

  return (
    <details className="group mt-4 rounded-lg border border-neutral-200 bg-surface">
      <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm font-semibold text-neutral-700 [&::-webkit-details-marker]:hidden">
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          aria-hidden="true"
          stroke="currentColor"
          strokeWidth={1.5}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none"
        >
          <path d="M6 4 L10 8 L6 12" />
        </svg>
        {`${MESSAGES.chatSourcesLabelPrefix} (${citations.length})`}
      </summary>

      <div className="divide-y divide-neutral-200 border-t border-neutral-200">
        {citations.map((citation) => {
          const isCited = cited.has(citation.ordinal);
          const passage =
            citation.snippet.length > CITATION_SNIPPET_MAX_CHARS
              ? `${citation.snippet.slice(0, CITATION_SNIPPET_MAX_CHARS)}…`
              : citation.snippet;

          return (
            <div key={citation.chunkId} className="px-4 py-3">
              <div className="flex items-baseline gap-2">
                {isCited ? (
                  <span className="text-xs font-semibold text-neutral-600">[{citation.ordinal}]</span>
                ) : (
                  <span className="whitespace-nowrap text-xs text-neutral-600">
                    {MESSAGES.chatSourceUncited}
                  </span>
                )}
                <span className="truncate text-sm text-neutral-900">{citation.documentTitle}</span>
                <span className="whitespace-nowrap text-xs text-neutral-600">
                  {formatPages(citation.pageFrom, citation.pageTo)}
                </span>
              </div>

              <p className="mt-2 break-words text-xs text-neutral-600">
                {citation.headingPath ?? '—'}
              </p>

              <p
                lang={detectLanguage(citation.snippet) ?? 'bg'}
                className="mt-2 break-words text-xs text-neutral-600"
              >
                {passage}
              </p>
            </div>
          );
        })}
      </div>
    </details>
  );
}

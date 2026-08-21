'use client';

import Link from 'next/link';
import { MESSAGES } from '@/lib/rag/messages';

/**
 * The refusal state (D-01 / D-02 / D-06 / D-07) — a FIRST-CLASS state, not an
 * error path. „Не открих това в документите" is a better demo moment than a
 * wrong answer, because it is the moment that demonstrates the grounding
 * guarantee that is the entire product promise.
 *
 * Four rules, each one a rule rather than a preference:
 *
 * 1. It wears the answer's clothes — the same card shell, the same padding, the
 *    same white. The only differentiators are the 4px neutral left rule and the
 *    icon.
 * 2. It is content, not a failure. It must not be painted in the colour reserved
 *    for hard failures, must not be amber, and must not announce itself to a
 *    screen reader as an alert — doing so would tell that user the product broke.
 * 3. No citation chips and no sources panel are rendered by or beside this card.
 *    Sources next to a refusal read as "it found something after all". The
 *    suppression itself is enforced upstream, in MessageTurn.
 * 4. Identical rendering for both gates. The user must not be able to tell
 *    whether the SQL floor returned zero rows from `match_chunks` or the model
 *    emitted the abstention marker; the machine-readable signal carries that
 *    distinction, not the UI.
 *
 * The rephrasing hint is not filler. Phase 3's single strongest measured finding
 * is that retrieval succeeds when the user's wording overlaps the document's and
 * fails when it does not, so the hint turns that finding into a behaviour that
 * measurably helps the next attempt.
 *
 * The „Провери в Търсене" escape hatch is neutral, not the brand colour — it is
 * an escape hatch, not the primary action, and the brand-colour list stays at
 * three uses. It is a live destination: the search page reads `q` and pre-fills
 * the panel with the same question.
 *
 * Copy is imported from `@/lib/rag/messages` directly; the package barrel above
 * it re-exports server-only code and cannot enter a client bundle.
 */

export default function RefusalCard({ question }: { question: string }) {
  return (
    <div className="rounded-xl border border-neutral-200 border-l-4 border-l-neutral-400 bg-white p-4">
      <div className="flex items-start gap-2">
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          aria-hidden="true"
          className="mt-1 shrink-0 text-neutral-600"
          stroke="currentColor"
          strokeWidth={1.5}
          fill="none"
          strokeLinecap="round"
        >
          <circle cx="8" cy="8" r="6.25" />
          <path d="M5 8 H11" />
        </svg>
        <p className="text-base font-semibold text-neutral-900">
          {MESSAGES.chatRefusalTitle}
        </p>
      </div>

      <p className="mt-2 text-sm text-neutral-600">
        {MESSAGES.chatRefusalBody}
      </p>

      <p className="mt-2 text-sm text-neutral-600">
        {MESSAGES.chatRefusalRephraseHint}
      </p>

      <Link
        href={`/search?q=${encodeURIComponent(question)}`}
        className="mt-4 inline-block rounded text-sm text-neutral-700 underline underline-offset-4 transition-colors hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
      >
        {MESSAGES.chatRefusalSearchLink}
      </Link>
    </div>
  );
}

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
 *    whether gate 1 judged the retrieved context unable to answer or the model
 *    emitted the abstention marker; the machine-readable signal carries that
 *    distinction, not the UI. Since 05-12 gate 1's data frame also carries a
 *    `reason` from `judgeRelevance`, and rule 4 means NOTHING here reads it: it
 *    exists for logs and verification scripts. The copy below is deliberately
 *    true under every branch that function can ship — it says the documents do
 *    not contain the answer, which is the claim being made, and never describes
 *    the mechanism that reached it.
 *
 * The rephrasing hint is not filler. Phase 3's single strongest measured finding
 * is that retrieval succeeds when the user's wording overlaps the document's and
 * fails when it does not, so the hint turns that finding into a behaviour that
 * measurably helps the next attempt.
 *
 * The escape hatch is an OUTLINE control — a border and padding, no rule under
 * the text. That form is load-bearing, not decoration. Shipped first as a bare
 * text link with a rule beneath it, it sat on screen beside a header nav entry
 * whose label shared its keyword and wore that same rule; a human tester and
 * an automated selector independently followed the wrong one. Bordered reads as
 * "an action about this message", bare text reads as navigation, and that
 * distinction survives any future wording. It stays neutral rather than taking
 * the brand colour: it is an escape hatch, not the primary action, and the
 * brand-colour list stays at three uses.
 *
 * Its copy invites the reader to look for themselves rather than promising to
 * reveal what was retrieved, because rule 4 above forbids the two gates from
 * reading differently and the floor gate has zero rows to show. A label offering
 * to display the findings would be false in exactly that half of the cases.
 *
 * It is a live destination: the search page reads `q` and pre-fills the panel
 * with the same question.
 *
 * Copy is imported from `@/lib/rag/messages` directly; the package barrel above
 * it re-exports server-only code and cannot enter a client bundle.
 */

export default function RefusalCard({ question, warehouse = false }: { question: string; warehouse?: boolean }) {
  return (
    <div className="surface border-l-4 border-l-violet-300 p-4">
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
          {warehouse ? MESSAGES.chatRefusalTitleWarehouse : MESSAGES.chatRefusalTitle}
        </p>
      </div>

      <p className="mt-2 text-sm text-neutral-600">
        {warehouse ? MESSAGES.chatRefusalBodyWarehouse : MESSAGES.chatRefusalBody}
      </p>

      <p className="mt-2 text-sm text-neutral-600">
        {warehouse ? MESSAGES.chatRefusalRephraseHintWarehouse : MESSAGES.chatRefusalRephraseHint}
      </p>

      {warehouse ? null : (
      <Link
        href={`/search?q=${encodeURIComponent(question)}`}
        className="mt-4 inline-block rounded-xl border border-neutral-200 bg-surface px-3 py-2 text-sm font-medium text-neutral-700 shadow-sm transition-colors hover:border-neutral-300 hover:bg-neutral-50 hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
      >
        {MESSAGES.chatRefusalSearchLink}
      </Link>
      )}
    </div>
  );
}

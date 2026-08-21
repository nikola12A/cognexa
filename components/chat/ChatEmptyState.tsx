'use client';

import Link from 'next/link';
import { CHAT_EXAMPLE_QUESTIONS } from '@/lib/rag/config';
import { MESSAGES } from '@/lib/rag/messages';

/**
 * Both first-run screens for /chat (04-UI-SPEC §2 and §3): no documents at all,
 * and documents present but no conversation yet.
 *
 * The three example questions are EVIDENCE, not decoration: Phase 3's strongest
 * measured finding is that retrieval succeeds when the question's wording
 * overlaps the document's and fails when it does not (0.5988-0.6341 for
 * lexically-overlapping questions against a 0.3413 median for paraphrased ones),
 * the first question typed decides how the whole demo reads, and these three
 * demonstrate the lexical shape that works. They are never hardcoded here — they
 * come from `CHAT_EXAMPLE_QUESTIONS`, so the Milestone 2 per-corpus derivation
 * has exactly one place to land.
 *
 * The no-documents variant routes the reader to /documents rather than letting
 * them ask anything: a question against an empty corpus produces a guaranteed
 * refusal, which teaches nothing and burns the demo's first impression on a
 * false negative. The composer is disabled in that same state.
 *
 * "Centred in the transcript area" is satisfied by the transcript column itself,
 * which is `mx-auto max-w-3xl`; the content inside stays left-aligned, which is
 * what the contract's chip container classes (no justify/items centring) call
 * for. Only the `sm:` breakpoint is used anywhere in this phase.
 *
 * Values and copy are imported from `@/lib/rag/config` and `@/lib/rag/messages`
 * directly; the package barrel above them re-exports server-only code and cannot
 * enter a client bundle.
 */

type ChatEmptyStateProps = {
  hasDocuments: boolean;
  /** Fills the composer, whose text value is owned by ChatPanel. */
  onPickExample: (q: string) => void;
};

export default function ChatEmptyState({ hasDocuments, onPickExample }: ChatEmptyStateProps) {
  if (!hasDocuments) {
    return (
      <div className="py-12">
        <p className="text-xl font-semibold text-neutral-900">
          {MESSAGES.chatEmptyNoDocsTitle}
        </p>
        <p className="mt-2 text-sm text-neutral-600">
          {MESSAGES.chatEmptyNoDocsBody}
        </p>
        <Link
          href="/documents"
          className="mt-4 inline-block rounded-lg border border-neutral-300 px-4 py-3 text-sm text-neutral-900 transition-colors hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
        >
          {MESSAGES.chatEmptyNoDocsCta}
        </Link>
      </div>
    );
  }

  return (
    <div className="py-12">
      <p className="text-xl font-semibold text-neutral-900">
        {MESSAGES.chatEmptyTitle}
      </p>
      <p className="mt-2 text-sm text-neutral-600">
        {MESSAGES.chatEmptyBody}
      </p>
      <p className="mt-6 text-xs text-neutral-600">
        {MESSAGES.chatEmptyExamplesLabel}
      </p>

      {/* Real <button> elements, never a clickable container, so keyboard
          operation and focus order come for free. */}
      <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {CHAT_EXAMPLE_QUESTIONS.map((question) => (
          <button
            key={question}
            type="button"
            onClick={() => onPickExample(question)}
            className="rounded-lg border border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-700 transition-colors hover:border-neutral-300 hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
          >
            {question}
          </button>
        ))}
      </div>
    </div>
  );
}

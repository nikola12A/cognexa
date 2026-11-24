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
      <div className="py-12 text-center sm:py-16">
        <div aria-hidden="true" className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 shadow-[0_12px_30px_-10px_rgb(124_58_237/0.7)]">
          <svg viewBox="0 0 24 24" className="h-7 w-7 text-white" fill="currentColor">
            <path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 2.5z" />
            <path d="M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z" opacity=".75" />
          </svg>
        </div>
        <p className="text-2xl font-semibold tracking-tight text-neutral-900">
          {MESSAGES.chatEmptyNoDocsTitle}
        </p>
        <p className="mx-auto mt-2 max-w-md text-sm text-neutral-600">
          {MESSAGES.chatEmptyNoDocsBody}
        </p>
        <Link
          href="/documents"
          className="mt-4 inline-block rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm font-medium text-neutral-800 shadow-sm transition-colors hover:border-neutral-300 hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
        >
          {MESSAGES.chatEmptyNoDocsCta}
        </Link>
      </div>
    );
  }

  return (
    <div className="py-10 text-center sm:py-16">
      <div aria-hidden="true" className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 shadow-[0_12px_30px_-10px_rgb(124_58_237/0.7)]">
        <svg viewBox="0 0 24 24" className="h-7 w-7 text-white" fill="currentColor">
          <path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 2.5z" />
          <path d="M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z" opacity=".75" />
        </svg>
      </div>
      <p className="text-2xl font-semibold tracking-tight sm:text-3xl">
        <span className="text-brand-gradient">{MESSAGES.chatEmptyTitle}</span>
      </p>
      <p className="mx-auto mt-3 max-w-lg text-sm text-neutral-600">
        {MESSAGES.chatEmptyBody}
      </p>
      <p className="mt-8 text-xs font-medium tracking-wide text-neutral-500 uppercase">
        {MESSAGES.chatEmptyExamplesLabel}
      </p>

      {/* Real <button> elements, never a clickable container, so keyboard
          operation and focus order come for free. */}
      <div className="mx-auto mt-3 grid max-w-2xl gap-2 text-left sm:grid-cols-2">
        {CHAT_EXAMPLE_QUESTIONS.map((question) => (
          <button
            key={question}
            type="button"
            onClick={() => onPickExample(question)}
            className="group flex items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white/90 px-4 py-3 text-sm text-neutral-700 shadow-sm transition-all hover:-translate-y-0.5 hover:border-indigo-200 hover:text-neutral-900 hover:shadow-md focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
          >
            <span className="text-left">{question}</span>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0 text-neutral-300 transition-colors group-hover:text-accent">
              <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}

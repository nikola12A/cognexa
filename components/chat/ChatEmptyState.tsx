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
        <div aria-hidden="true" className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-accent shadow-[0_12px_30px_-10px_rgb(124_92_255/0.8),inset_0_1px_0_rgb(255_255_255/0.3)]">
          <svg viewBox="0 0 24 24" className="h-7 w-7 text-white" fill="currentColor">
            <path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 2.5z" />
            <path d="M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z" opacity=".75" />
          </svg>
        </div>
        <p className="font-display text-2xl font-bold tracking-tight text-neutral-900">
          {MESSAGES.chatEmptyNoDocsTitle}
        </p>
        <p className="mx-auto mt-2 max-w-md text-sm text-neutral-600">
          {MESSAGES.chatEmptyNoDocsBody}
        </p>
        <Link
          href="/documents"
          className="mt-4 inline-block rounded-xl border border-neutral-200 bg-surface px-4 py-3 text-sm font-medium text-neutral-800 shadow-sm transition-colors hover:border-neutral-300 hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
        >
          {MESSAGES.chatEmptyNoDocsCta}
        </Link>
      </div>
    );
  }

  return (
    <div className="py-8 sm:py-14">
      <p className="eyebrow flex items-center justify-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-brand-green shadow-[0_0_12px_rgb(34_197_94/0.9)]" />
        AI асистент · BG / EN
      </p>
      <p className="mx-auto mt-5 max-w-2xl text-center font-display text-[1.75rem] leading-[1.15] font-bold tracking-tight sm:text-[2.5rem]">
        <span className="text-brand-gradient">{MESSAGES.chatEmptyTitle}</span>
      </p>
      <p className="mx-auto mt-4 max-w-lg text-center text-sm text-neutral-600 sm:text-base">
        {MESSAGES.chatEmptyBody}
      </p>

      <p className="eyebrow mt-10 text-center">
        <span className="text-accent">◆</span> {MESSAGES.chatEmptyExamplesLabel.replace(/:$/, '')}
      </p>

      {/* Real <button> elements, never a clickable container, so keyboard
          operation and focus order come for free. Numbered cards with a coloured
          top rule, one colour per card. */}
      <div className="mx-auto mt-4 grid max-w-3xl gap-3 sm:grid-cols-3">
        {CHAT_EXAMPLE_QUESTIONS.map((question, i) => (
          <button
            key={question}
            type="button"
            onClick={() => onPickExample(question)}
            className="group relative flex items-center gap-4 overflow-hidden rounded-2xl border border-white/[0.07] bg-surface/70 px-4 py-3 sm:flex-col sm:items-start sm:gap-3 sm:p-4 text-left backdrop-blur transition-all hover:-translate-y-0.5 hover:border-white/15 hover:bg-surface focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none sm:min-h-32"
          >
            <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-0.5 ${EXAMPLE_ACCENTS[i % EXAMPLE_ACCENTS.length].bar}`} />
            <span className={`font-display text-lg font-bold sm:text-2xl ${EXAMPLE_ACCENTS[i % EXAMPLE_ACCENTS.length].text}`}>
              {String(i + 1).padStart(2, '0')}
            </span>
            <span className="flex-1 text-sm font-medium text-neutral-800">{question}</span>
            <span className="mt-auto hidden items-center gap-1 font-mono sm:inline-flex text-[11px] tracking-wider text-neutral-500 uppercase transition-colors group-hover:text-neutral-900">
              Попитай
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5">
                <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** One accent per example card: violet, amber, green. */
const EXAMPLE_ACCENTS = [
  { bar: 'bg-[#7c5cff]', text: 'text-[#a78bfa]' },
  { bar: 'bg-[#f59e0b]', text: 'text-[#fbbf24]' },
  { bar: 'bg-[#22c55e]', text: 'text-[#4ade80]' },
] as const;

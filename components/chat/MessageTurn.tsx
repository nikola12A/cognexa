'use client';

import Link from 'next/link';
import { useRef, useState, type ReactNode } from 'react';
import { MESSAGES } from '@/lib/rag/messages';
import { extractCitedOrdinals } from '@/lib/rag/citations';
import RefusalCard from './RefusalCard';
import AnswerBody from './AnswerBody';
import CitationChip from './CitationChip';
import ScopeBadge from './ScopeBadge';
import SourcesPanel from './SourcesPanel';
import type { ChatMessage } from '@/lib/rag/chat/types';

/**
 * One conversation turn (04-UI-SPEC §5, §10, §11, §13): the user's question, the
 * assistant's cited answer, a refusal, or an answer whose generation died partway.
 *
 * THREE RULES THIS FILE OWNS, and it owns them because it is the only place where
 * both halves are in scope:
 *
 * 1. A REFUSAL TURN RENDERS THE REFUSAL CARD AND NOTHING ELSE. No chips, no
 *    sources disclosure — even though the retrieved passages may already have
 *    been streamed before the model abstained, because the second gate fires
 *    mid-stream and the evidence goes out ahead of the first token. Suppressing
 *    them is the entire point: evidence shown beside a refusal reads as "it found
 *    something after all", which destroys the exact guarantee the refusal exists
 *    to demonstrate. Both gates render identically; the reader must not be able to
 *    tell which one fired.
 * 2. A MID-STREAM FAILURE KEEPS THE PARTIAL PROSE. Deleting text the reader has
 *    already read is worse than an honest truncation. The hook's own message list
 *    does not drop the partial assistant message when an error frame arrives, so
 *    this works by construction — provided the turn is LABELLED „незавършен
 *    отговор" and the retry re-sends the question as a NEW turn rather than
 *    mutating this one, so the record of what happened survives.
 * 3. EVERY ASSISTANT TURN WEARS ITS OWN SCOPE BADGE — answered, refused, or
 *    truncated (SCOPE-11 / SCOPE-12). It is rendered by `AssistantTurn` below, which
 *    every one of those branches returns through, so "the badge is on the refusal
 *    too" is structural rather than three separate remembered calls.
 *
 *    The badge reads the turn's OWN `data-scope` part, never current picker state.
 *    Reading the picker would re-label every turn on screen the moment the reader
 *    switches client — a lie that looks exactly like a correct answer, on the one
 *    surface whose entire purpose is to make a wrong scope visible.
 *
 *    It sits ABOVE the answer card rather than inside it, which is what lets the
 *    refusal branch carry it without `RefusalCard` being modified at all: the refusal
 *    copy stays byte-identical and the badge is an added surface beside it, not a
 *    change to what a refusal says.
 *
 * Chips already streamed stay visible through a failure. They describe what was
 * retrieved, and a dying generation does not make that untrue. The label is what
 * stops the partial from being read as complete.
 *
 * The colour reserved for hard failure is used in exactly one place in this phase:
 * the notice below. Nowhere else, in this file or any other.
 *
 * Copy is imported from `@/lib/rag/messages` directly — the package barrel one
 * level above it re-exports server-only code and cannot enter a client bundle.
 */

type MessageTurnProps = {
  message: ChatMessage;
  /** The user question this assistant turn answered — the refusal's /search link. */
  question: string;
  /** Set when THIS is the last assistant turn and the chat hook is in its error state. */
  failure: string | null;
  onRetry: () => void;
};

/**
 * The failure notice, shared by both cases so the reserved colour has exactly one
 * call site. `inCard` is the only difference: inside the answer card it is ruled
 * off from the prose above it; standing alone (no tokens ever arrived) there is
 * nothing to rule off from.
 */
function FailureNotice({
  message,
  onRetry,
  inCard,
}: {
  message: string;
  onRetry: () => void;
  inCard: boolean;
}) {
  return (
    <div className={inCard ? 'mt-4 border-t border-neutral-200 pt-4' : ''}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <p role="alert" className="min-w-0 flex-1 text-sm text-destructive">
          {message}
        </p>
        {/* Neutral, never the failure colour and never the brand colour: the retry
            is a recovery affordance, not the screen's primary action. It sends a
            NEW turn, so this one stays on screen as the record. */}
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 rounded-xl border border-neutral-200 bg-surface px-4 py-3 text-sm font-medium text-neutral-800 shadow-sm transition-colors hover:border-neutral-300 hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
        >
          {MESSAGES.chatRetry}
        </button>
      </div>
    </div>
  );
}

/**
 * The single seam every assistant branch returns through, so the scope badge cannot be
 * forgotten on one of them. Rule 3.
 *
 * `scope === null` renders NO badge rather than a shared-tier one, and the difference
 * matters: a turn whose stream never opened (an HTTP failure before the first frame)
 * has no scope to report, and guessing „Общи документи на кантората" there would state
 * a search that never happened. An unlabelled failure is honest; a mislabelled one is
 * not.
 */
function AssistantTurn({
  scope,
  children,
}: {
  scope: { clientName: string | null } | null;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-3">
      {/* The assistant's avatar: the brand spark, so an answer reads as Cognexa's. */}
      <span
        aria-hidden="true"
        className="mt-0.5 hidden h-8 w-8 shrink-0 place-items-center rounded-xl bg-accent shadow-[0_6px_18px_-6px_rgb(124_92_255/0.9),inset_0_1px_0_rgb(255_255_255/0.3)] sm:grid"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 text-white" fill="currentColor">
          <path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 2.5z" />
        </svg>
      </span>
      <div className="min-w-0 flex-1">
        {scope ? <ScopeBadge clientName={scope.clientName} /> : null}
        {children}
      </div>
    </div>
  );
}

export default function MessageTurn({ message, question, failure, onRetry }: MessageTurnProps) {
  // The marker/chip pairing is per-turn state, so two answers on screen can each
  // have their own open passage without fighting over one shared value. A single
  // `expandedOrdinal` gives "one chip open at a time" for free.
  const [activeOrdinal, setActiveOrdinal] = useState<number | null>(null);
  const [expandedOrdinal, setExpandedOrdinal] = useState<number | null>(null);
  const chipRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const parts = message.parts;
  const text = parts
    .filter((p) => p.type === 'text')
    .map((p) => p.text)
    .join('');

  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        {/* Capped so the right-alignment still reads as alignment rather than as
            full-width text — the same cap on mobile, where it matters most. */}
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-accent bg-[linear-gradient(135deg,rgb(255_255_255/0.18),transparent_60%)] px-4 py-3 text-base whitespace-pre-wrap break-words text-white shadow-[0_10px_30px_-12px_rgb(124_92_255/0.9),inset_0_1px_0_rgb(255_255_255/0.2)]">
          {text}
        </div>
      </div>
    );
  }

  const refusal = parts.find((p) => p.type === 'data-refusal');
  // Written by the route before any other part, so it is present on an answered turn
  // and a refused one alike. Absent only when the stream never opened at all.
  const scope = parts.find((p) => p.type === 'data-scope')?.data ?? null;

  // RULE 1. This return sits above every line that could render a chip or the
  // sources disclosure, which is what makes the suppression structural instead of
  // a condition someone can forget to repeat.
  //
  // RULE 3 rides along: the badge is outside `RefusalCard`, so SCOPE-12 is satisfied
  // with that component and its copy left untouched.
  if (refusal) {
    return (
      <AssistantTurn scope={scope}>
        {/* The warehouse was searched too when the route opened its source list for this turn. */}
        <RefusalCard question={question} warehouse={parts.some((p) => p.type === 'data-warehouse')} />
      </AssistantTurn>
    );
  }

  const allCitations = parts.find((p) => p.type === 'data-citations')?.data ?? [];
  // The warehouse pages the read-only tools consulted. Its own provenance surface: warehouse
  // facts carry no [n] marker, so these chips are where „откъде е това число" is answered.
  const warehouseSources = parts.find((p) => p.type === 'data-warehouse')?.data.sources ?? [];
  // A warehouse answer that cites no document excerpt shows no document chips: the
  // excerpts retrieval returned beside it were not used, and listing them under a stock
  // figure reads as if the figure came from those files. Document answers are untouched —
  // with no warehouse source, every retrieved excerpt is still listed (SourcesPanel rule 1).
  const citations =
    warehouseSources.length > 0 && extractCitedOrdinals(text, allCitations.map((c) => c.ordinal)).length === 0
      ? []
      : allCitations;

  // Case B — the generation died before a single token arrived. Replace the turn
  // outright; an empty card is never left on screen.
  if (failure !== null && text.length === 0) {
    return (
      <AssistantTurn scope={scope}>
        <FailureNotice message={failure} onRetry={onRetry} inCard={false} />
      </AssistantTurn>
    );
  }

  const partial = failure !== null;

  function selectFromMarker(ordinal: number) {
    setActiveOrdinal(ordinal);
    setExpandedOrdinal(ordinal);
    // `block: 'nearest'` scrolls the transcript the minimum distance that brings
    // the chip into view, instead of yanking it to the top of the viewport.
    chipRefs.current[ordinal]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  return (
    <AssistantTurn scope={scope}>
      <div className="surface rounded-tl-md p-5 space-y-4">
        {/* Case A's label. Without it a truncated answer reads as a complete one,
            which is the only thing that makes keeping the prose the wrong call. */}
        {partial ? (
          <p className="text-xs text-neutral-600">{MESSAGES.chatPartialAnswerLabel}</p>
        ) : null}

        <AnswerBody
          text={text}
          citations={citations}
          activeOrdinal={activeOrdinal}
          onSelectOrdinal={selectFromMarker}
        />

        {citations.length > 0 ? (
          <div className="flex flex-wrap gap-2 border-t border-neutral-200 pt-4">
            {citations.map((citation) => (
              // The wrapper carries the ref because the chip is a plain function
              // component with no forwarded ref, and it mirrors the chip's own width
              // rules so it adds no layout of its own.
              <div
                key={citation.chunkId}
                ref={(el) => {
                  chipRefs.current[citation.ordinal] = el;
                }}
                className={expandedOrdinal === citation.ordinal ? 'w-full' : 'w-full sm:max-w-md'}
              >
                <CitationChip
                  citation={citation}
                  active={activeOrdinal === citation.ordinal}
                  expanded={expandedOrdinal === citation.ordinal}
                  onToggleActive={(ordinal) =>
                    setActiveOrdinal((current) => (current === ordinal ? null : ordinal))
                  }
                  onToggleExpanded={(ordinal) =>
                    setExpandedOrdinal((current) => (current === ordinal ? null : ordinal))
                  }
                />
              </div>
            ))}
          </div>
        ) : null}

        {warehouseSources.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-neutral-200 pt-4">
            <span className="text-xs text-neutral-600">Данни от склада:</span>
            {warehouseSources.map((src) => (
              <Link
                key={src.href}
                href={src.href}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent ring-1 ring-accent/30 transition-colors hover:bg-accent/20"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5" aria-hidden="true">
                  <path d="M3 9l9-5 9 5v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9z" strokeLinejoin="round" />
                </svg>
                {src.label}
              </Link>
            ))}
          </div>
        ) : null}

        {citations.length > 0 ? <SourcesPanel citations={citations} answerText={text} /> : null}

        {failure !== null ? <FailureNotice message={failure} onRetry={onRetry} inCard /> : null}
      </div>
    </AssistantTurn>
  );
}

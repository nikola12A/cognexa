'use client';

import { useRef, useState } from 'react';
import { MESSAGES } from '@/lib/rag/messages';
import RefusalCard from './RefusalCard';
import AnswerBody from './AnswerBody';
import CitationChip from './CitationChip';
import SourcesPanel from './SourcesPanel';
import type { ChatMessage } from '@/lib/rag/chat/types';

/**
 * One conversation turn (04-UI-SPEC §5, §10, §11, §13): the user's question, the
 * assistant's cited answer, a refusal, or an answer whose generation died partway.
 *
 * TWO RULES THIS FILE OWNS, and it owns them because it is the only place where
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
          className="shrink-0 rounded-lg border border-neutral-300 px-4 py-3 text-sm text-neutral-900 transition-colors hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
        >
          {MESSAGES.chatRetry}
        </button>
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
        <div className="max-w-[85%] rounded-2xl bg-neutral-100 px-4 py-3 text-base whitespace-pre-wrap break-words text-neutral-900">
          {text}
        </div>
      </div>
    );
  }

  const refusal = parts.find((p) => p.type === 'data-refusal');

  // RULE 1. This return sits above every line that could render a chip or the
  // sources disclosure, which is what makes the suppression structural instead of
  // a condition someone can forget to repeat.
  if (refusal) {
    return <RefusalCard question={question} />;
  }

  const citations = parts.find((p) => p.type === 'data-citations')?.data ?? [];

  // Case B — the generation died before a single token arrived. Replace the turn
  // outright; an empty card is never left on screen.
  if (failure !== null && text.length === 0) {
    return <FailureNotice message={failure} onRetry={onRetry} inCard={false} />;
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
    <div className="rounded-xl border border-neutral-200 bg-white p-4 space-y-4">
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

      {citations.length > 0 ? <SourcesPanel citations={citations} answerText={text} /> : null}

      {failure !== null ? <FailureNotice message={failure} onRetry={onRetry} inCard /> : null}
    </div>
  );
}

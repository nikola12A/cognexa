'use client';

import { useState } from 'react';
import { SEARCH_MAX_QUERY_CHARS } from '@/lib/rag/config';
import { MESSAGES } from '@/lib/rag/messages';

/**
 * The chat composer — 04-UI-SPEC §1. It renders four states: idle, streaming,
 * disabled-because-there-are-no-documents, and the two-step reset confirm.
 *
 * Values and copy are imported from `@/lib/rag/config` and `@/lib/rag/messages`
 * directly. The package barrel one level above those two modules re-exports
 * server-only code, so pulling it into a client bundle is a hard build error —
 * the rule Phase 1 recorded and every client component in this repo follows.
 *
 * The question text is LIFTED to the parent (`value` / `onValueChange`) for two
 * reasons: the example-question chips in ChatEmptyState fill this box, and
 * `useChat` from @ai-sdk/react@4 carries no input state of its own (the
 * `input` + `handleInputChange` pair is a pre-v5 API that no longer exists), so
 * the text is ordinary React state owned by ChatPanel.
 *
 * The accent colour appears here on exactly two things: the send control (the
 * single primary action on the screen) and focus rings. „Нов разговор" and the
 * document filter are deliberately neutral — the accent list is closed at three
 * uses phase-wide.
 */

type DocumentOption = { id: string; title: string; status: string };

type ComposerProps = {
  documents: DocumentOption[];
  hasDocuments: boolean;
  /** status === 'submitted' || 'streaming' */
  busy: boolean;
  /** The transcript is non-empty, so „Нов разговор" has something to clear. */
  canReset: boolean;
  /** '' means the whole corpus. */
  documentId: string;
  onDocumentIdChange: (id: string) => void;
  onSubmit: (text: string) => void;
  onReset: () => void;
  /** Set by the parent to push an example question into the box. */
  value: string;
  onValueChange: (v: string) => void;
};

export default function Composer({
  documents,
  hasDocuments,
  busy,
  canReset,
  documentId,
  onDocumentIdChange,
  onSubmit,
  onReset,
  value,
  onValueChange,
}: ComposerProps) {
  const [confirming, setConfirming] = useState(false);

  const canSend = hasDocuments && !busy && value.trim().length > 0;

  function send() {
    if (!canSend) return;
    onSubmit(value.trim());
  }

  return (
    <div className="shrink-0 border-t border-neutral-200 bg-white pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto w-full max-w-3xl px-6 py-4">
        <div className="mb-2 flex items-center justify-between gap-4">
          {/* Left slot. Always rendered so `justify-between` keeps the filter on
              the right even before there is a transcript to clear. */}
          <div className="flex items-center gap-2">
            {canReset && !confirming ? (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="rounded text-xs text-neutral-600 hover:underline focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
              >
                {MESSAGES.chatNewConversation}
              </button>
            ) : null}

            {/* Two-step INLINE confirm, no modal: the project has no dialog
                primitive and adding one is out of scope. Neutral, never the
                destructive colour — the conversation is client-held and never
                persisted, so nothing durable is lost. The confirm exists only
                because losing the answer on screen mid-demo is a real cost. */}
            {canReset && confirming ? (
              <>
                <span className="text-xs text-neutral-600">
                  {MESSAGES.chatNewConversationConfirm}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onReset();
                    setConfirming(false);
                  }}
                  className="rounded text-xs text-neutral-600 hover:underline focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
                >
                  {MESSAGES.chatNewConversationYes}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="rounded text-xs text-neutral-600 hover:underline focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
                >
                  {MESSAGES.chatNewConversationNo}
                </button>
              </>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="chat-document" className="text-xs text-neutral-600">
              {MESSAGES.chatDocumentFilterLabel}
            </label>
            <select
              id="chat-document"
              value={documentId}
              disabled={busy}
              onChange={(e) => onDocumentIdChange(e.target.value)}
              className="rounded-lg border border-neutral-300 px-2 py-1 text-xs text-neutral-900 outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="">{MESSAGES.chatDocumentFilterAll}</option>
              {documents.map((doc) => (
                // A document that is not `ready` has no searchable chunks at all —
                // the retrieval function filters on `d.status = 'ready'` on BOTH
                // arms — so offering it
                // returns nothing and reads as a retrieval failure.
                <option key={doc.id} value={doc.id} disabled={doc.status !== 'ready'}>
                  {doc.status === 'ready' ? doc.title : `${doc.title} (не е готов)`}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* text-base (16px) is mandatory, not stylistic: iOS Safari auto-zooms any
            focused input below 16px, which on a dvh-sized layout throws the whole
            composer off screen.
            No auto-grow — rows stays at 2 and a long question scrolls inside the
            box. A resize observer is not worth the surface for a demo composer. */}
        <textarea
          id="chat-question"
          rows={2}
          value={value}
          maxLength={SEARCH_MAX_QUERY_CHARS}
          disabled={!hasDocuments}
          aria-label={MESSAGES.chatComposerPlaceholder}
          placeholder={
            hasDocuments
              ? MESSAGES.chatComposerPlaceholder
              : MESSAGES.chatComposerPlaceholderNoDocs
          }
          onChange={(e) => onValueChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            const withModifier = e.ctrlKey || e.metaKey;
            // Shift+Enter inserts a newline. Ctrl/Cmd+Enter also sends, a superset
            // of plain Enter, so muscle memory from /search still works.
            if (e.shiftKey && !withModifier) return;
            e.preventDefault();
            send();
          }}
          className="w-full resize-none rounded-lg border border-neutral-300 px-4 py-3 text-base text-neutral-900 outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:bg-neutral-50"
        />

        <div className="mt-2 flex items-center justify-between gap-4">
          <p className="text-xs text-neutral-600">
            {value.length} / {SEARCH_MAX_QUERY_CHARS} · {MESSAGES.chatComposerHintSuffix}
          </p>

          {/* No stop-generation control in Milestone 1: while busy the send button
              is disabled and reads „Отговарям…". `stop()` is a Milestone 2 nicety
              and the composer stays a single control. */}
          <button
            type="button"
            onClick={send}
            disabled={!canSend}
            className="min-h-11 rounded-lg bg-accent px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? MESSAGES.chatSubmitBusy : MESSAGES.chatSubmit}
          </button>
        </div>
      </div>
    </div>
  );
}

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
 * client picker are deliberately neutral — the accent list is closed at three
 * uses phase-wide.
 *
 * SCOPE-08 / D-01, since 06-08: the control on the right of the top row is the
 * CLIENT PICKER, and it REPLACED the per-file dropdown that used to stand there
 * rather than joining it. Two controls narrowing retrieval independently would
 * leave the badge above each turn able to name only one of them, and a badge that
 * names half the scope is worse than no badge. The real workflow is "ask about
 * this client", not "ask about this file"; per-client retrieval tuning knobs are
 * out of scope by requirement.
 *
 * THE PICKER'S WIDEST SCOPE IS ONE CLIENT PLUS THE FIRM-WIDE TIER. There is no
 * every-client option here and none is ever added — an escape hatch that searches
 * across clients is the single accident the phase exists to prevent, and one
 * accidental click of it is the leak. The management list on /documents does
 * carry such an option; that screen retrieves nothing, so the two controls look
 * alike and must not be harmonised.
 *
 * The firm-wide tier is its OWN labelled row, never a blank option and never an
 * unlabelled absence (SCOPE-03), and it is the default. Its label comes from the
 * sentinel client row's own `name` when the list has loaded, because that row is
 * real data; `MESSAGES.sharedClientName` is the fallback for the moment before it
 * arrives.
 */

/** A row of `GET /api/clients`, narrowed to what the picker needs. */
type ClientOption = {
  id: string;
  name: string;
  /** Derived server-side by id, never by matching the tier's display name. */
  isShared: boolean;
  archivedAt: string | null;
};

type ComposerProps = {
  clients: ClientOption[];
  hasDocuments: boolean;
  /** status === 'submitted' || 'streaming' */
  busy: boolean;
  /** The transcript is non-empty, so „Нов разговор" has something to clear. */
  canReset: boolean;
  /**
   * '' means the firm-wide shared tier.
   *
   * Required, with no optional form: 06-04's boundary SURFACE 6 fails the build on
   * an optional scope declaration anywhere under `components/`, because "the caller
   * chose the firm-wide tier" and "the caller forgot to choose" must never be the
   * same value.
   */
  clientId: string;
  onClientChange: (id: string) => void;
  onSubmit: (text: string) => void;
  onReset: () => void;
  /** Set by the parent to push an example question into the box. */
  value: string;
  onValueChange: (v: string) => void;
};

export default function Composer({
  clients,
  hasDocuments,
  busy,
  canReset,
  clientId,
  onClientChange,
  onSubmit,
  onReset,
  value,
  onValueChange,
}: ComposerProps) {
  const [confirming, setConfirming] = useState(false);

  // Never locked for want of documents: since 2026-11-27 the chat also answers from
  // the warehouse, and staff cannot upload a document to unlock it anyway.
  const canSend = !busy && value.trim().length > 0;

  const shared = clients.find((c) => c.isShared);
  const sharedName = shared?.name ?? MESSAGES.sharedClientName;
  // Archived clients are not offered. Their documents stay listed and reachable on
  // /documents — archiving is not deletion — but a scope nobody can pick any more
  // has no business being pickable here (SCOPE-10).
  const selectable = clients.filter((c) => !c.isShared && c.archivedAt === null);

  function send() {
    if (!canSend) return;
    onSubmit(value.trim());
  }

  return (
    <div className="shrink-0 border-t border-neutral-900/5 bg-surface/50 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
      <div className="mx-auto w-full max-w-3xl px-4 pt-3 pb-4 sm:px-6">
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
            <label htmlFor="chat-client" className="text-xs text-neutral-600">
              {MESSAGES.chatClientFilterLabel}
            </label>
            <select
              id="chat-client"
              value={clientId}
              disabled={busy}
              onChange={(e) => onClientChange(e.target.value)}
              className="field px-2.5 py-1.5 text-xs text-neutral-900 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {/* The firm-wide tier, first and named. SCOPE-03 freezes the wording,
                  and the row carries its own name out of the data because the
                  sentinel is a real client row rather than an absence. */}
              <option value="">{sharedName}</option>
              {selectable.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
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
          className="w-full resize-none rounded-2xl border border-neutral-900/10 bg-surface px-4 py-3.5 text-base text-neutral-900 shadow-[0_8px_30px_-12px_rgb(15_23_42/0.25)] outline-none transition placeholder:text-neutral-400 focus-visible:border-accent focus-visible:shadow-[0_0_0_4px_rgb(99_102_241/0.15),0_8px_30px_-12px_rgb(15_23_42/0.25)] disabled:cursor-not-allowed disabled:bg-neutral-50"
        />

        <div className="mt-2 flex items-center justify-end gap-4 sm:justify-between">
          <p className="hidden text-xs text-neutral-500 sm:block">
            {value.length} / {SEARCH_MAX_QUERY_CHARS} · {MESSAGES.chatComposerHintSuffix}
          </p>

          {/* No stop-generation control in Milestone 1: while busy the send button
              is disabled and reads „Отговарям…". `stop()` is a Milestone 2 nicety
              and the composer stays a single control. */}
          <button
            type="button"
            onClick={send}
            disabled={!canSend}
            className="min-h-11 btn-primary inline-flex items-center gap-2 whitespace-nowrap px-5 py-2.5 text-sm focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? MESSAGES.chatSubmitBusy : MESSAGES.chatSubmit}
            {busy ? null : (
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
                <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

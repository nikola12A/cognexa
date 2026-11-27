'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { CHAT_AUTOSCROLL_THRESHOLD_PX } from '@/lib/rag/config';
import { MESSAGES } from '@/lib/rag/messages';
import ChatEmptyState from './ChatEmptyState';
import Composer from './Composer';
import MessageTurn from './MessageTurn';
import StageIndicator, { type ChatStage } from './StageIndicator';
import type { ChatMessage } from '@/lib/rag/chat/types';

/**
 * The /chat screen's client half: it owns the conversation, the retrieval scope,
 * the composer's text, the stage row and the transcript's scroll behaviour.
 *
 * Four things here are decisions rather than plumbing:
 *
 * 1. THE TRANSPORT'S REQUEST BODY IS A FUNCTION, not an object. An object literal
 *    captures the scope's value at construction time and goes stale the moment
 *    the reader picks a different client, so the second turn would silently
 *    search the scope the first turn was sent with. The function reads a ref that
 *    an effect keeps current, which means a scope change lands on the NEXT
 *    request without the chat being torn down and rebuilt.
 * 2. THROTTLING, NOT BUFFERING. The markdown renderer re-parses the whole
 *    accumulated answer on every delta — correct, and quadratic. `throttle` limits
 *    how often React re-renders WITHOUT holding the stream back, which is why it
 *    is the right lever; buffering the markdown would defeat the sub-2s
 *    first-token criterion this phase is measured on.
 * 3. TRANSIENT STAGE PARTS ARRIVE THROUGH `onData` ONLY. They are deliberately
 *    excluded from `message.parts`, which is exactly what makes the three-stage
 *    row vanish instead of lingering in the transcript as a permanent artefact of
 *    a finished turn.
 * 4. AUTO-SCROLL IS CONDITIONAL. The transcript pins to the bottom only while the
 *    reader is already within the configured distance of it. Yanking the viewport
 *    away from someone re-reading a cited passage is the standard way a streaming
 *    chat UI becomes unusable, and a smooth scroll on every delta at this throttle
 *    interval is an animation fighting itself.
 *
 * No stop-generation control in Milestone 1: `stop()` exists on the hook and is
 * deliberately not wired, so the composer stays a single control.
 *
 * The conversation is client-held and never persisted, so „Нов разговор" is the
 * whole reset — there is no server state to clear.
 *
 * Values come from `@/lib/rag/config` directly and the message type through a
 * type-only import that is erased at compile time; the package barrel above them
 * re-exports server-only code and cannot enter a client bundle.
 */

type DocumentOption = { id: string; title: string; status: string };

/** A row of `GET /api/clients`, narrowed to what this screen reads. */
type ClientOption = {
  id: string;
  name: string;
  isShared: boolean;
  archivedAt: string | null;
};

/**
 * SCOPE-08. The picker's selection must survive the next question, a „Нов разговор"
 * reset, a stream error AND a page reload, so it lives outside React's lifetime.
 *
 * One key, named once. It holds a client id or nothing; '' (the firm-wide tier) is
 * stored as the ABSENCE of the key rather than as an empty string, so "never chose"
 * and "chose the firm-wide tier" read identically on rehydration — which they should,
 * because the firm-wide tier is the default either way.
 *
 * The stored id is NOT trusted on the way back in: see `useEffect` below. It is a
 * browser-held preference, and the client it names may since have been archived,
 * renamed away from this user, or deleted from another tab. The server re-validates
 * it too (`assertClientInTenant`), and both layers are deliberate — this one keeps a
 * stale pick from silently widening what the user sees on screen, that one keeps a
 * forged id from reaching a query.
 */
const CLIENT_SCOPE_STORAGE_KEY = 'cognexa.chat.clientId';

/** Every text part of a message, concatenated. Used for the user's question. */
function textOf(message: ChatMessage | undefined): string {
  if (!message) return '';
  return message.parts
    .filter((p) => p.type === 'text')
    .map((p) => p.text)
    .join('');
}

/**
 * The failure string as a reader can actually read it.
 *
 * Two different failures reach the same place. A failure INSIDE an open stream
 * arrives as the route's classified Bulgarian sentence verbatim and passes through
 * untouched. A failure BEFORE the stream opens is an HTTP status, and the transport
 * throws with the raw response body as the message — which for this route is a JSON
 * envelope, not a sentence. Rendering that envelope would put braces and an English
 * field name in front of the operator on the product's most visible screen, so the
 * sentence is unwrapped here. The envelope's shape is this project's own.
 */
function readableFailure(err: Error | undefined): string | null {
  if (!err) return null;
  const raw = err.message.trim();
  if (raw.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (
        parsed !== null &&
        typeof parsed === 'object' &&
        'error' in parsed &&
        typeof parsed.error === 'string' &&
        parsed.error.length > 0
      ) {
        return parsed.error;
      }
    } catch {
      // Not JSON after all — fall through and show what we were given.
    }
  }
  return raw.length > 0 ? raw : MESSAGES.generationInterrupted;
}

export default function ChatPanel({
  documents,
  clients,
  canUpload,
}: {
  documents: DocumentOption[];
  clients: ClientOption[];
  canUpload: boolean;
}) {
  // '' is the firm-wide shared tier, and it is the default. It is a real, named,
  // selectable row in the picker rather than an absence (SCOPE-03) — the empty
  // string is only how THIS component spells "the tier that is not a client".
  const [clientId, setClientId] = useState('');
  // Rehydration from localStorage happens in an effect, which means the first
  // render is always the server-rendered default. Persisting before that effect
  // has run would write the default over a stored pick on every mount.
  const [hydrated, setHydrated] = useState(false);
  const [input, setInput] = useState('');
  const [stage, setStage] = useState<ChatStage>('idle');

  // The transport is constructed ONCE. The scope reaches it through this ref, so
  // changing the picker between turns cannot recreate the chat and lose the
  // transcript.
  const clientIdRef = useRef('');
  useEffect(() => {
    clientIdRef.current = clientId;
  }, [clientId]);

  // SCOPE-08, half one: read the stored pick back exactly once, on mount.
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(CLIENT_SCOPE_STORAGE_KEY);
    } catch {
      // Private mode, a disabled storage partition, a quota error — every one of
      // them means "no stored preference", which is a legitimate state and not a
      // failure worth showing anyone. The default tier is the fallback.
      stored = null;
    }
    if (stored) setClientId(stored);
    setHydrated(true);
  }, []);

  /**
   * SCOPE-08, half two: VALIDATE, then persist. In that order, and never the reverse.
   *
   * The stored id is a browser-held preference and the client it names may since have
   * been archived or deleted — from /documents in another tab, or on another machine.
   * An id that no longer resolves to a selectable client falls back to the shared tier
   * HERE, so the picker cannot display a blank selection and the ref cannot hand a dead
   * id to the next request. The server re-validates the same id independently
   * (`assertClientInTenant`), and both layers are deliberate: this one keeps a stale
   * pick from quietly changing what the reader believes was searched, that one keeps a
   * forged id from reaching a query.
   *
   * It runs on `clients` as well as on `clientId`, so an archive performed elsewhere is
   * caught on this screen's next server render rather than only at mount.
   */
  useEffect(() => {
    if (!hydrated) return;
    const selectable =
      clientId === '' ||
      clients.some((c) => c.id === clientId && !c.isShared && c.archivedAt === null);
    if (!selectable) {
      setClientId('');
      return;
    }
    try {
      // The shared tier is stored as the ABSENCE of the key, so "never chose" and
      // "chose the firm-wide tier" rehydrate identically — which is correct, because
      // the firm-wide tier is the default either way.
      if (clientId) window.localStorage.setItem(CLIENT_SCOPE_STORAGE_KEY, clientId);
      else window.localStorage.removeItem(CLIENT_SCOPE_STORAGE_KEY);
    } catch {
      // A preference that could not be saved is not worth interrupting a conversation
      // over. The selection still holds for this session.
    }
  }, [clientId, clients, hydrated]);

  const transport = useMemo(
    () =>
      new DefaultChatTransport<ChatMessage>({
        api: '/api/chat',
        body: () => ({
          /**
           * SCOPE-05. The scope the picker currently holds, read through the ref at the
           * moment the request is built — which is what makes a scope change land on the
           * NEXT request rather than retroactively on the open one.
           *
           * `/api/chat` requires this field as of 06-05 and no longer accepts a
           * per-document filter at all (D-01): the two answer the same question — "what
           * may this question reach?" — and a badge that can name only one of two active
           * filters is worse than no badge.
           *
           * The badge above each turn is NOT built from this value. It is read from the
           * server's own `data-scope` part on that turn's stream, so switching the picker
           * afterwards cannot retro-label an answer that was already given.
           */
          clientScope: clientIdRef.current
            ? { kind: 'client', clientId: clientIdRef.current }
            : { kind: 'shared' },
        }),
      }),
    [],
  );

  const { messages, sendMessage, status, error, setMessages, clearError } = useChat<ChatMessage>({
    transport,
    throttle: 50,
    onData: (part) => {
      if (part.type === 'data-stage') setStage(part.data.stage);
    },
  });

  const busy = status === 'submitted' || status === 'streaming';
  // A document that is not `ready` has no searchable chunks, so a corpus of
  // unprocessed uploads is an empty corpus as far as this screen is concerned.
  const hasDocuments = documents.some((d) => d.status === 'ready');

  const transcriptRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = transcriptRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distance <= CHAT_AUTOSCROLL_THRESHOLD_PX) el.scrollTop = el.scrollHeight;
  }, [messages]);

  function ask(text: string) {
    clearError();
    setStage('retrieving');
    setInput('');
    sendMessage({ text });
  }

  function retry(text: string) {
    // A NEW turn. The failed one is never mutated, so the record of what happened
    // stays on screen above it.
    clearError();
    setStage('retrieving');
    sendMessage({ text });
  }

  /**
   * „Нов разговор" clears the MESSAGES, not the SCOPE (SCOPE-08).
   *
   * There is deliberately no `setClientId('')` here. Resetting the conversation is how
   * a reader moves to the next question about the SAME client — re-picking the client
   * every time is the friction that makes the picker feel like a filter to be defeated
   * rather than a scope to be trusted, and a silent widening back to the firm-wide tier
   * is exactly the accident this phase exists to prevent.
   */
  function reset() {
    setMessages([]);
    clearError();
    setInput('');
    setStage('idle');
  }

  const failureText = readableFailure(error);

  // The index of the last assistant turn — the only one that can carry a failure.
  let lastAssistantIndex = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'assistant') {
      lastAssistantIndex = i;
      break;
    }
  }

  const lastMessage = messages.at(-1);
  const lastQuestion = lastMessage?.role === 'user' ? textOf(lastMessage) : textOf(messages.at(-2));

  // A request that fails before the stream opens at all (an HTTP error — a missing
  // credential, for instance) produces no assistant message to hang the notice on.
  // Without this, the question would vanish into silence. The synthetic empty turn
  // routes it through MessageTurn's zero-token branch, so the notice and its retry
  // keep their single call site.
  const orphanFailure = status === 'error' && lastMessage?.role !== 'assistant';

  // The stage row disappears the instant the first token exists, rather than
  // sitting under prose that is already streaming.
  const lastTurnHasText =
    lastMessage?.role === 'assistant' && lastMessage.parts.some((p) => p.type === 'text');

  return (
    <div className="flex h-full flex-col">
      <div
        ref={transcriptRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {/* Narrower than /documents and /search on purpose: that column is ~110
            characters of 16px prose per line, past the readable ceiling, and this
            is the one screen in the product with sustained long-form reading. */}
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 py-8">
          {messages.length === 0 ? (
            <ChatEmptyState hasDocuments={hasDocuments} canUpload={canUpload} onPickExample={setInput} />
          ) : null}

          {messages.map((message, index) => {
            // The refusal's /search link needs the question this turn answered,
            // which is the text of the user message immediately before it.
            const question =
              message.role === 'assistant' ? textOf(messages[index - 1]) : textOf(message);
            return (
              <MessageTurn
                key={message.id}
                message={message}
                question={question}
                failure={index === lastAssistantIndex ? failureText : null}
                onRetry={() => retry(question)}
              />
            );
          })}

          {orphanFailure ? (
            <MessageTurn
              message={{ id: 'pending-failure', role: 'assistant', parts: [] }}
              question={lastQuestion}
              failure={failureText}
              onRetry={() => retry(lastQuestion)}
            />
          ) : null}

          <StageIndicator stage={busy && !lastTurnHasText ? stage : 'idle'} />
        </div>
      </div>

      <Composer
        clients={clients}
        hasDocuments={hasDocuments}
        busy={busy}
        canReset={messages.length > 0}
        clientId={clientId}
        onClientChange={setClientId}
        onSubmit={ask}
        onReset={reset}
        value={input}
        onValueChange={setInput}
      />
    </div>
  );
}

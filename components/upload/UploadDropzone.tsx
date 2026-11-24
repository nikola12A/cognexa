'use client';

import { useCallback, useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ALLOWED_MIME_TYPES, MAX_UPLOAD_BYTES } from '@/lib/rag/config';
// Direct, not through the `@/lib/rag` barrel: the barrel re-exports `server-only` modules
// and pulling it into a client component is a build error. Same rule as the config import
// above.
import { MESSAGES } from '@/lib/rag/messages';
// Type-only, so it is erased at compile time and drags no `server-only` module into
// the client bundle — the same exemption `DocumentList` relies on.
import type { ClientSummary } from '@/lib/rag';
import { hashFile } from '@/lib/upload/hashFile';
import { putWithProgress } from '@/lib/upload/putWithProgress';

/**
 * DOC-01 — the whole point of this component.
 *
 * Vercel caps a request body at 4.5 MB and that cap is infrastructure-level and
 * NOT configurable. So the file never touches a Next.js route: this component
 * asks `/api/documents/upload-url` for a signed URL (a ~200 byte JSON exchange)
 * and then PUTs the bytes straight at `*.supabase.co`.
 *
 * There is deliberately no multipart form body anywhere in this file. If one ever
 * appears, the bytes are going through Vercel again and a >4.5 MB upload will 413
 * in front of a customer. A repo-wide grep for that API across `components/upload/`
 * must return nothing — that grep is the standing structural guard.
 *
 * Constants come from `@/lib/rag/config` — the same module the server validator
 * reads — so the client pre-check and the server check cannot drift. The barrel
 * `@/lib/rag` cannot be used here: it re-exports `server-only` modules, which is
 * a build error inside a client component.
 */

/** Extension -> mime, derived from the config map. Never hand-written. */
const EXTENSION_TO_MIME: Record<string, string> = Object.fromEntries(
  Object.entries(ALLOWED_MIME_TYPES).map(([mime, ext]) => [ext, mime]),
);

/** Both the mime types and the extensions, so the OS file picker behaves. */
const ACCEPT = [...Object.keys(ALLOWED_MIME_TYPES), ...Object.values(ALLOWED_MIME_TYPES)].join(',');

/**
 * Sent instead of a real hash when the client already knows the server will
 * reject the file on type or size. `validateUploadRequest` checks mime, then
 * size, then hash — in that order — so this value is never reached for a file
 * that failed an earlier check, and we avoid reading a 500 MB file into memory
 * just to be told it is too large. Both checks read the same constants, so the
 * ordering assumption cannot drift.
 */
const UNHASHED = '0'.repeat(64);

type Phase = 'idle' | 'hashing' | 'uploading' | 'done';

function resolveMimeType(file: File): string {
  if (Object.prototype.hasOwnProperty.call(ALLOWED_MIME_TYPES, file.type)) return file.type;
  // Windows in particular reports '' for .md and sometimes for .docx.
  const dot = file.name.lastIndexOf('.');
  const ext = dot === -1 ? '' : file.name.slice(dot).toLowerCase();
  return EXTENSION_TO_MIME[ext] ?? file.type;
}

export default function UploadDropzone({ onUploaded }: { onUploaded?: () => void }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [percent, setPercent] = useState(0);
  const [current, setCurrent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const busy = phase === 'hashing' || phase === 'uploading';

  /**
   * SCOPE-02 + SCOPE-03. The client is chosen HERE, above the drop target, BEFORE a file is
   * picked (D-03) — never deferred to an "assign it later" step. A document that lands in
   * the wrong tier is readable by every other client's questions from the moment it is
   * indexed, so the choice belongs in front of the upload rather than behind it.
   *
   * `POST /api/documents/upload-url` requires a `clientId` as of 06-05 and defaults nothing
   * server-side — a default there would file a client's document under the firm-wide tier
   * whenever a caller forgot the field, silently. The default therefore lives in this
   * selector, where the user can see it: the firm-wide shared client, found by the
   * `isShared` flag the API computes and never by matching the tier's Bulgarian name. The
   * name is frozen by SCOPE-03 but it is still a display string, and recognising a security
   * boundary by a display string is how a rename becomes an outage.
   *
   * The shared tier is rendered as its own named option, labelled from its own row's `name`.
   * There is never a blank option and never an unlabelled absence — SCOPE-03.
   *
   * ARCHIVED CLIENTS ARE ABSENT from this selector (the UI spec's Interaction Contract):
   * archiving is how a firm says "we no longer work with these people", and offering them a
   * fresh upload contradicts that. Their existing documents stay listed and reassignable on
   * `/documents`.
   */
  const [clients, setClients] = useState<ClientSummary[] | null>(null);
  const [clientsFailed, setClientsFailed] = useState(false);
  const [clientId, setClientId] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/clients');
        const body = (await res.json().catch(() => null)) as { clients?: ClientSummary[] } | null;
        if (!res.ok || !body?.clients) throw new Error('client list unavailable');
        if (cancelled) return;

        // Shared first, then every other non-archived client by name. `localeCompare('bg')`
        // because Cyrillic does not sort correctly under the default collation.
        const shared = body.clients.find((c) => c.isShared) ?? null;
        const selectable = body.clients
          .filter((c) => !c.isShared && c.archivedAt === null)
          .sort((a, b) => a.name.localeCompare(b.name, 'bg'));

        setClients(shared ? [shared, ...selectable] : selectable);
        setClientId(shared?.id ?? selectable[0]?.id ?? '');
        setClientsFailed(!shared && selectable.length === 0);
      } catch {
        if (cancelled) return;
        // An upload that cannot name a client cannot be created at all now that
        // `documents.client_id` is NOT NULL. Saying so is better than letting a file be
        // dropped into a state the server will reject with an English schema message.
        setClientsFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /** No client can be named -> no upload can be created. The drop target goes dead. */
  const dropDisabled = busy || clientsFailed || clientId === '';

  useEffect(() => {
    if (phase !== 'done') return;
    const timer = setTimeout(() => {
      setPhase('idle');
      setCurrent(null);
    }, 4000);
    return () => clearTimeout(timer);
  }, [phase]);

  const upload = useCallback(
    async (file: File) => {
      setError(null);
      setPercent(0);
      setCurrent(file.name);

      try {
        if (!clientId) {
          setPhase('idle');
          setError(MESSAGES.clientListFailed);
          return;
        }

        const mimeType = resolveMimeType(file);
        const willBeRejected =
          !Object.prototype.hasOwnProperty.call(ALLOWED_MIME_TYPES, mimeType) ||
          file.size > MAX_UPLOAD_BYTES;

        // 1. Hash the raw bytes in the browser (DOC-05) — skipped when the file
        //    is already known to be rejected.
        setPhase('hashing');
        const contentHash = willBeRejected ? UNHASHED : await hashFile(file);

        // 2. Authorise the upload. The server owns every rejection message
        //    (DOC-06); rendering `body.error` verbatim is what keeps one copy of
        //    each limit in the codebase instead of two that drift.
        const res = await fetch('/api/documents/upload-url', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            filename: file.name,
            mimeType,
            byteSize: file.size,
            contentHash,
            clientId,
          }),
        });

        // `documentId` is part of the response and was previously discarded. It is
        // what step 4 posts to, so the type is widened rather than the value refetched.
        const body = (await res.json().catch(() => null)) as
          | { documentId?: string; signedUrl?: string; error?: string }
          | null;

        if (!res.ok || !body?.signedUrl) {
          setPhase('idle');
          setError(body?.error ?? 'Качването беше отказано.');
          return;
        }

        // 3. The bytes. Straight to Supabase Storage — this request must show up
        //    in DevTools against a `supabase.co` host, never the Vercel domain.
        setPhase('uploading');
        const put = await putWithProgress(body.signedUrl, {
          method: 'PUT',
          headers: { 'content-type': mimeType, 'x-upsert': 'false' },
          body: file,
          onProgress: setPercent,
        });

        if (!put.ok) {
          setPhase('idle');
          setError(`Качването към хранилището се провали (HTTP ${put.status}).`);
          return;
        }

        // 4. D-01 — fire-and-forget. Processing takes seconds to minutes; awaiting it
        //    would freeze the dropzone and, worse, tie the user's tab to a 300 s
        //    serverless function. The documents list polls the status instead.
        //    A rejected promise is swallowed on purpose: the document row is already
        //    `uploaded`, and D-04's „Опитай пак“ button is the recovery path.
        //    The response BODY is discarded too — which is precisely why
        //    `ProcessResult.emptyPages` never reaches the browser and
        //    `/documents/[id]` has to re-derive it from the chunk rows (D-16).
        if (body.documentId) {
          void fetch(`/api/documents/${body.documentId}/process`, { method: 'POST' }).catch(
            () => {},
          );
        }

        setPercent(100);
        setPhase('done');
        onUploaded?.();
        router.refresh();
      } catch (err) {
        setPhase('idle');
        setError(err instanceof Error ? err.message : 'Възникна грешка при качването.');
      }
    },
    [clientId, onUploaded, router],
  );

  const handleFiles = useCallback(
    (files: FileList | null) => {
      const file = files?.[0];
      if (file && !dropDisabled) void upload(file);
    },
    [dropDisabled, upload],
  );

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    handleFiles(e.dataTransfer.files);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!dropDisabled) inputRef.current?.click();
    }
  }

  return (
    <section>
      {/* D-03. The selector sits ABOVE the drop target and is rendered before a file is
          picked. Neutral geometry, identical to the composer's filter — the accent list is
          closed and this control is not on it. */}
      <div className="mb-3">
        <label htmlFor="upload-client" className="text-xs text-neutral-600">
          {MESSAGES.uploadClientLabel}
        </label>
        <select
          id="upload-client"
          value={clientId}
          disabled={busy || clientsFailed || clients === null}
          onChange={(e) => setClientId(e.target.value)}
          className="mt-1 block field px-2.5 py-1.5 text-xs text-neutral-900 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {/* No blank option, ever — SCOPE-03. Until the list arrives the only entry is the
              one currently selected, which is nothing, so the control is disabled above
              rather than offered with an empty row. */}
          {clients?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-neutral-600">{MESSAGES.uploadClientHelper}</p>
      </div>

      <div
        role="button"
        tabIndex={0}
        aria-busy={busy}
        aria-disabled={dropDisabled}
        onClick={() => !dropDisabled && inputRef.current?.click()}
        onKeyDown={onKeyDown}
        onDragOver={(e) => e.preventDefault()}
        onDragEnter={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-all outline-none focus-visible:ring-4 focus-visible:ring-indigo-200 ${
          dragging
            ? 'border-accent bg-indigo-50/80 shadow-[0_0_0_6px_rgb(99_102_241/0.08)]'
            : 'border-indigo-200 bg-surface/70 hover:border-indigo-300 hover:bg-indigo-50/40'
        } ${busy ? 'cursor-wait opacity-70' : ''} ${
          dropDisabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            // Without this, re-picking the same file fires no change event.
            e.target.value = '';
          }}
        />

        <span aria-hidden="true" className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-indigo-50 text-accent ring-1 ring-indigo-100">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6">
            <path d="M12 16V4M7 9l5-5 5 5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" strokeLinecap="round" />
          </svg>
        </span>
        <p className="text-sm font-semibold text-neutral-900">Пуснете файл тук или кликнете, за да изберете</p>
        <p className="mt-1 text-xs text-neutral-500">
          PDF, DOCX, TXT, Markdown · до {MAX_UPLOAD_BYTES / (1024 * 1024)} MB
        </p>

        {phase !== 'idle' ? (
          <div className="mt-5 w-full max-w-sm" aria-live="polite">
            <p className="truncate text-xs text-neutral-600">{current}</p>
            <p className="mt-1 text-sm font-medium">
              {phase === 'hashing' ? 'Изчисляване на контролна сума…' : null}
              {phase === 'uploading' ? `Качване… ${percent}%` : null}
              {phase === 'done' ? 'Готово' : null}
            </p>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-neutral-200">
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  phase === 'done' ? 'bg-green-600' : 'bg-gradient-to-r from-[#7c5cff] to-[#a855f7]'
                }`}
                style={{ width: `${phase === 'hashing' ? 4 : percent}%` }}
              />
            </div>
          </div>
        ) : null}
      </div>

      {/* The client list failing is not a transient poll — nothing can be uploaded until it
          loads — so it is stated in place of, not beneath, whatever the last upload said. */}
      {clientsFailed ? (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {MESSAGES.clientListFailed}
        </p>
      ) : error ? (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </section>
  );
}

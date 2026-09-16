'use client';

import { useCallback, useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ALLOWED_MIME_TYPES, MAX_UPLOAD_BYTES } from '@/lib/rag/config';
// Direct, not through the `@/lib/rag` barrel: the barrel re-exports `server-only` modules
// and pulling it into a client component is a build error. Same rule as the config import
// above.
import { MESSAGES } from '@/lib/rag/messages';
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
   * SCOPE-02, INTERIM. `POST /api/documents/upload-url` requires a `clientId` as of 06-05
   * and defaults nothing server-side — a default there would file a client's document
   * under the firm-wide tier whenever a caller forgot the field, silently.
   *
   * So the choice has to be made on this side, and until plan 06-07 puts a real selector
   * above the drop target this component makes the same choice the selector will DEFAULT
   * to: the firm-wide shared client. It is found by the `isShared` flag the API computes,
   * never by matching the tier's Bulgarian name — the name is frozen by SCOPE-03 but it is
   * still a display string, and recognising a security boundary by a display string is how
   * a rename becomes an outage.
   *
   * 06-07 replaces this `useEffect` and this state with the selector. What it must NOT
   * replace is the requirement on the wire.
   */
  const [sharedClientId, setSharedClientId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/clients');
        const body = (await res.json().catch(() => null)) as {
          clients?: { id: string; isShared: boolean }[];
        } | null;
        const shared = body?.clients?.find((c) => c.isShared);
        if (!cancelled && shared) setSharedClientId(shared.id);
      } catch {
        // Left null. `upload` below surfaces the Bulgarian copy rather than posting a
        // request the server will reject with an English schema message.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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
        if (!sharedClientId) {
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
            clientId: sharedClientId,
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
    [onUploaded, router, sharedClientId],
  );

  const handleFiles = useCallback(
    (files: FileList | null) => {
      const file = files?.[0];
      if (file && !busy) void upload(file);
    },
    [busy, upload],
  );

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    handleFiles(e.dataTransfer.files);
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      inputRef.current?.click();
    }
  }

  return (
    <section>
      <div
        role="button"
        tabIndex={0}
        aria-busy={busy}
        aria-disabled={busy}
        onClick={() => !busy && inputRef.current?.click()}
        onKeyDown={onKeyDown}
        onDragOver={(e) => e.preventDefault()}
        onDragEnter={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${
          dragging
            ? 'border-neutral-900 bg-neutral-100'
            : 'border-neutral-300 bg-white hover:border-neutral-400'
        } ${busy ? 'cursor-wait opacity-70' : 'cursor-pointer'}`}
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

        <p className="text-sm font-medium">Пуснете файл тук или кликнете, за да изберете</p>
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
                  phase === 'done' ? 'bg-green-600' : 'bg-neutral-900'
                }`}
                style={{ width: `${phase === 'hashing' ? 4 : percent}%` }}
              />
            </div>
          </div>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </section>
  );
}

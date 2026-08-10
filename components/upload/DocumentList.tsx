'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DOCUMENTS_POLL_INTERVAL_MS, PROCESSING_STALE_AFTER_MS } from '@/lib/rag/config';
import type { DocumentSummary } from '@/lib/rag';
import StatusPill from './StatusPill';

/**
 * DOC-03 (list with status), DOC-04 (delete) and Phase 2's D-03/D-04/D-05.
 *
 * Server-rendered once from `listDocuments()` and then kept live on the client.
 * `initialDocuments` is re-supplied whenever a `router.refresh()` re-runs the
 * page's server component (which is what the dropzone does after an upload), so
 * the effect below re-syncs rather than treating the prop as write-once.
 *
 * Polling is D-03: Phase 2 flips the status from a fire-and-forget code path with
 * no way to push, and PITFALLS names a stuck-looking spinner as a demo killer.
 * The `hasPending` gate means the poll costs nothing once every document is
 * terminal (`ready` or `failed`).
 *
 * Both intervals come from `@/lib/rag/config` — a VALUE import of the `@/lib/rag`
 * barrel is impossible here, because the barrel re-exports `server-only` modules
 * and pulling one into a client bundle is a hard build error. The
 * `import type { DocumentSummary }` above is erased at compile time and is safe.
 */

const BYTES_PER_MB = 1024 * 1024;

const PENDING: ReadonlyArray<DocumentSummary['status']> = ['uploaded', 'processing'];

/** D-05. A `processing` row whose updated_at is older than the stale window is not running -
 *  the function died or was killed. Offering a retry here is what closes the "endless
 *  spinner" failure mode in Success Criterion 4. The same threshold guards the server side,
 *  so the button can never steal a live job. */
function isStale(doc: DocumentSummary): boolean {
  return (
    doc.status === 'processing' &&
    Date.now() - new Date(doc.updatedAt).getTime() > PROCESSING_STALE_AFTER_MS
  );
}

const dateFormatter = new Intl.DateTimeFormat('bg-BG', {
  dateStyle: 'short',
  timeStyle: 'short',
});

function formatSize(byteSize: number): string {
  return `${(byteSize / BYTES_PER_MB).toFixed(1)} MB`;
}

export default function DocumentList({
  initialDocuments,
}: {
  initialDocuments: DocumentSummary[];
}) {
  const router = useRouter();
  const [documents, setDocuments] = useState<DocumentSummary[]>(initialDocuments);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDocuments(initialDocuments);
  }, [initialDocuments]);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/documents', { cache: 'no-store' });
      if (!res.ok) return;
      const body = (await res.json()) as { documents?: DocumentSummary[] };
      if (body.documents) setDocuments(body.documents);
    } catch {
      // A dropped poll is not worth an error banner — the next tick retries.
    }
  }, []);

  const hasPending = documents.some((doc) => PENDING.includes(doc.status));

  useEffect(() => {
    if (!hasPending) return;
    const timer = setInterval(() => void refresh(), DOCUMENTS_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [hasPending, refresh]);

  /**
   * D-04. The recovery path for both failure shapes: a document that ended
   * `failed`, and one that is nominally `processing` but whose function died
   * (`isStale`). The route re-claims and re-runs; `replaceChunks` is idempotent
   * (D-06), so pressing this twice cannot duplicate chunks.
   */
  async function onRetry(doc: DocumentSummary) {
    setRetryingId(doc.id);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${doc.id}/process`, { method: 'POST' });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? 'Обработката не можа да бъде стартирана.');
        return;
      }
      await refresh();
      router.refresh();
    } catch {
      setError('Обработката не можа да бъде стартирана.');
    } finally {
      setRetryingId(null);
    }
  }

  async function onDelete(doc: DocumentSummary) {
    if (!window.confirm(`Да изтрия ли „${doc.title}“? Действието е необратимо.`)) return;

    setDeletingId(doc.id);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${doc.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? 'Изтриването се провали.');
        return;
      }
      await refresh();
      router.refresh();
    } catch {
      setError('Изтриването се провали.');
    } finally {
      setDeletingId(null);
    }
  }

  if (documents.length === 0) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center text-sm text-neutral-500">
        Още няма качени документи.
      </div>
    );
  }

  return (
    <div>
      {error ? (
        <p role="alert" className="mb-3 text-sm text-red-600">
          {error}
        </p>
      ) : null}

      <ul className="divide-y divide-neutral-200 overflow-hidden rounded-xl border border-neutral-200 bg-white">
        {documents.map((doc) => (
          <li
            key={doc.id}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:flex-nowrap"
          >
            <div className="min-w-0 flex-1">
              {/* The row is the entrance to the D-23/D-24 chunk debug view — the
                  page a human reads to confirm the extracted Cyrillic is correct. */}
              <Link
                href={`/documents/${doc.id}`}
                aria-label={`Виж частите на ${doc.title}`}
                className="hover:underline"
              >
                <p className="truncate text-sm font-medium">{doc.title}</p>
              </Link>
              <p className="truncate text-xs text-neutral-500">
                {doc.filename} · {formatSize(doc.byteSize)}
                {doc.chunkCount > 0 ? ` · ${doc.chunkCount} части` : ''}
                {isStale(doc) ? ' · заседнал' : ''}
              </p>
            </div>

            <StatusPill status={doc.status} errorMessage={doc.errorMessage} stale={isStale(doc)} />

            <time
              dateTime={doc.createdAt}
              // Server renders in UTC, the browser in the visitor's zone —
              // a guaranteed text mismatch without this.
              suppressHydrationWarning
              className="text-xs whitespace-nowrap text-neutral-500"
            >
              {dateFormatter.format(new Date(doc.createdAt))}
            </time>

            {doc.status === 'failed' || isStale(doc) ? (
              <button
                type="button"
                onClick={() => void onRetry(doc)}
                disabled={retryingId === doc.id}
                className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium text-neutral-900 transition-colors hover:border-neutral-400 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {retryingId === doc.id ? 'Стартиране…' : 'Опитай пак'}
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => void onDelete(doc)}
              disabled={deletingId === doc.id}
              className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium text-red-600 transition-colors hover:border-red-300 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {deletingId === doc.id ? 'Изтриване…' : 'Изтрий'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

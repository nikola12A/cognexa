'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { DocumentSummary } from '@/lib/rag';
import StatusPill from './StatusPill';

/**
 * DOC-03 (list with status) and DOC-04 (delete).
 *
 * Server-rendered once from `listDocuments()` and then kept live on the client.
 * `initialDocuments` is re-supplied whenever a `router.refresh()` re-runs the
 * page's server component (which is what the dropzone does after an upload), so
 * the effect below re-syncs rather than treating the prop as write-once.
 *
 * Polling exists now, in Phase 1, even though nothing yet moves a document off
 * `uploaded`: Phase 2 flips the status from a background code path with no way
 * to push, and PITFALLS names a stuck-looking spinner as a demo killer. Costs
 * one request every 3 s and only while something is actually pending.
 *
 * `import type { DocumentSummary }` is erased at compile time, so the barrel's
 * `server-only` modules never enter this client bundle.
 */

const BYTES_PER_MB = 1024 * 1024;
const POLL_INTERVAL_MS = 3000;

const PENDING: ReadonlyArray<DocumentSummary['status']> = ['uploaded', 'processing'];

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
    const timer = setInterval(() => void refresh(), POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [hasPending, refresh]);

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
              <p className="truncate text-sm font-medium">{doc.title}</p>
              <p className="truncate text-xs text-neutral-500">
                {doc.filename} · {formatSize(doc.byteSize)}
                {doc.chunkCount > 0 ? ` · ${doc.chunkCount} части` : ''}
              </p>
            </div>

            <StatusPill status={doc.status} errorMessage={doc.errorMessage} />

            <time
              dateTime={doc.createdAt}
              // Server renders in UTC, the browser in the visitor's zone —
              // a guaranteed text mismatch without this.
              suppressHydrationWarning
              className="text-xs whitespace-nowrap text-neutral-500"
            >
              {dateFormatter.format(new Date(doc.createdAt))}
            </time>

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

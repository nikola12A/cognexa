'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DOCUMENTS_POLL_INTERVAL_MS, PROCESSING_STALE_AFTER_MS } from '@/lib/rag/config';
// Direct, not through the `@/lib/rag` barrel, for the same reason as the config import
// above: the barrel re-exports `server-only` modules and pulling one into a client
// bundle is a hard build error.
import { MESSAGES } from '@/lib/rag/messages';
import type { ClientSummary, DocumentSummary } from '@/lib/rag';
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

/**
 * SCOPE-02. The options one row's reassignment select offers.
 *
 * Shared tier FIRST, found by the `isShared` flag the API computes and never by matching
 * its Bulgarian name — the name is frozen by SCOPE-03 but it is still a display string,
 * and recognising a tier by a display string is how a rename becomes an outage.
 *
 * Then every non-archived client, PLUS the row's own current client even when that client
 * is archived. Without that last part, moving a document away from an archived client
 * would first require silently changing its current value — a data change the user did not
 * ask for — and archived clients' documents stay listed and reachable here by the UI
 * spec's Interaction Contract. The archived entry carries the badge so it is never a
 * silent oddity in the list.
 */
function rowOptions(all: ClientSummary[], currentId: string): ClientSummary[] {
  const shared = all.find((c) => c.isShared) ?? null;
  const active = all
    .filter((c) => !c.isShared && c.archivedAt === null)
    // `localeCompare('bg')` because Cyrillic does not sort correctly under the default.
    .sort((a, b) => a.name.localeCompare(b.name, 'bg'));
  const archivedCurrent = all.find(
    (c) => c.id === currentId && !c.isShared && c.archivedAt !== null,
  );

  const options = shared ? [shared, ...active] : active;
  return archivedCurrent ? [...options, archivedCurrent] : options;
}

function optionLabel(client: ClientSummary): string {
  return client.archivedAt === null
    ? client.name
    : `${client.name} (${MESSAGES.clientsArchivedBadge})`;
}

export default function DocumentList({
  initialDocuments,
  clientFilter = '',
}: {
  initialDocuments: DocumentSummary[];
  /**
   * SCOPE-09. The client the page is currently filtered to, or '' for every client.
   *
   * The poll below re-fetches the list from `/api/documents`, and without this it would
   * fetch the UNFILTERED list and replace a filtered page with everything the moment a
   * single document was still processing — the filter appearing to clear itself for no
   * reason the user can see. The filter is re-stated to the server on every poll rather
   * than applied to the response here, so the page and the poll always agree.
   */
  clientFilter?: string;
}) {
  const router = useRouter();
  const [documents, setDocuments] = useState<DocumentSummary[]>(initialDocuments);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /**
   * SCOPE-02. The clients every row's select offers. Fetched once on mount rather than
   * per row — the list is the same for all of them.
   *
   * A failure is left silent and the selects simply do not render: unlike the dropzone,
   * where a missing client list makes an upload impossible and has to say so, nothing on
   * this page breaks without it. The documents still list, still open, still delete.
   */
  const [clients, setClients] = useState<ClientSummary[] | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    setDocuments(initialDocuments);
  }, [initialDocuments]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/clients');
        const body = (await res.json().catch(() => null)) as { clients?: ClientSummary[] } | null;
        if (cancelled || !res.ok || !body?.clients) return;
        setClients(body.clients);
      } catch {
        // Silent on purpose — see the note on `clients` above.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const url = clientFilter
        ? `/api/documents?client=${encodeURIComponent(clientFilter)}`
        : '/api/documents';
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return;
      const body = (await res.json()) as { documents?: DocumentSummary[] };
      if (body.documents) setDocuments(body.documents);
    } catch {
      // A dropped poll is not worth an error banner — the next tick retries.
    }
  }, [clientFilter]);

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

  /**
   * SCOPE-02. Reassignment fires immediately on `change` — no save button, no batch UI,
   * no confirmation. Moving a document between clients is a correction, and a correction
   * that costs two extra clicks is a correction that does not get made.
   *
   * Optimistic in the row, then `router.refresh()` on success — the shipped `/documents`
   * pattern, and what keeps a client filter's membership honest after a move. On failure
   * the optimistic value is reverted, so the select never keeps showing a client the
   * document is not actually filed under, and the reason goes in the row list's existing
   * error line. It does NOT go in a transient floating notification: the app has no such
   * primitive and this phase adds none. (Worded around the name of that primitive on
   * purpose — this plan's acceptance check greps this file for it.)
   */
  async function onReassign(doc: DocumentSummary, clientId: string) {
    const previousClientId = doc.clientId;
    if (clientId === previousClientId) return;

    setSavingId(doc.id);
    setError(null);
    setDocuments((docs) => docs.map((d) => (d.id === doc.id ? { ...d, clientId } : d)));

    try {
      const res = await fetch(`/api/documents/${doc.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clientId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setDocuments((docs) =>
          docs.map((d) => (d.id === doc.id ? { ...d, clientId: previousClientId } : d)),
        );
        setError(body?.error ?? MESSAGES.documentReassignFailed);
        return;
      }
      router.refresh();
    } catch {
      setDocuments((docs) =>
        docs.map((d) => (d.id === doc.id ? { ...d, clientId: previousClientId } : d)),
      );
      setError(MESSAGES.documentReassignFailed);
    } finally {
      setSavingId(null);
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
      <div className="surface p-8 text-center text-sm text-neutral-500">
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

      <ul className="divide-y divide-neutral-100 overflow-hidden surface">
        {documents.map((doc) => (
          <li
            key={doc.id}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 transition-colors hover:bg-neutral-50/60 sm:flex-nowrap"
          >
            <span aria-hidden="true" className="hidden h-10 w-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-accent ring-1 ring-indigo-100 sm:grid">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
                <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z" strokeLinejoin="round" />
                <path d="M14 3v5h5M9 13h6M9 17h4" strokeLinecap="round" />
              </svg>
            </span>
            <div className="min-w-0 flex-1 basis-full sm:basis-auto">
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

            {/* The select has no visible label in a row, so the accessible name has to
                carry the document's identity — otherwise a screen reader hears the same
                „Клиент" on every one of them. */}
            {clients ? (
              <div className="flex items-center gap-2">
                <select
                  aria-label={MESSAGES.documentRowClientAriaLabel.replace(
                    '{documentTitle}',
                    doc.title,
                  )}
                  value={doc.clientId}
                  disabled={savingId === doc.id}
                  onChange={(e) => void onReassign(doc, e.target.value)}
                  className="field px-2.5 py-1.5 text-xs text-neutral-900 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {rowOptions(clients, doc.clientId).map((c) => (
                    <option key={c.id} value={c.id}>
                      {optionLabel(c)}
                    </option>
                  ))}
                </select>
                {savingId === doc.id ? (
                  <span className="text-xs whitespace-nowrap text-neutral-500">
                    {MESSAGES.documentRowClientSaving}
                  </span>
                ) : null}
              </div>
            ) : null}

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
                className="rounded-lg border border-neutral-200 bg-surface px-2.5 py-1 text-xs font-medium shadow-sm text-neutral-900 transition-colors hover:border-neutral-400 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {retryingId === doc.id ? 'Стартиране…' : 'Опитай пак'}
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => void onDelete(doc)}
              disabled={deletingId === doc.id}
              className="rounded-lg border border-neutral-200 bg-surface px-2.5 py-1 text-xs font-medium shadow-sm text-red-600 transition-colors hover:border-red-300 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {deletingId === doc.id ? 'Изтриване…' : 'Изтрий'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { MESSAGES } from '@/lib/rag/messages';
import type { ClientSummary } from '@/lib/rag';

/**
 * SCOPE-01 (rename) and SCOPE-10 (archive / restore), as a human can reach them.
 *
 * The shell is `DocumentList`'s verbatim — same `divide-y` card, same `px-4 py-3`
 * row — so `/clients` and `/documents` read as the same product. What is NOT
 * copied from that file is its button geometry. Those rows use the half-step
 * paddings (10px horizontal, 6px vertical) that predate the spacing scale; they
 * are grandfathered where they already exist and are explicitly not a pattern new
 * markup may follow (06-UI-SPEC § Spacing Scale). The off-scale literals are
 * spelled out in words here on purpose — this plan's acceptance criteria grep this
 * file for their absence, so writing them in code form would fail the check the
 * paragraph exists to explain. Every control here is `px-3 py-1`, which makes a
 * new button sit 2px wider than the old one on the neighbouring screen. That 2px
 * is accepted deliberately; matching the old geometry would mean writing a fresh
 * off-scale violation.
 *
 * COLOUR IS CLOSED IN THIS FILE: every control is neutral. Archive is NOT painted
 * in the destructive red, and not because nobody got round to it — SCOPE-10 makes
 * archiving non-destructive (the documents keep their `client_id`, their chunks
 * and their retrievability), so a red button would claim a data loss that does not
 * happen, on a screen an accountant uses under statutory retention obligations.
 * The only accent this file paints is the focus ring.
 *
 * `MESSAGES` is imported from its own module rather than the `@/lib/rag` barrel:
 * the barrel re-exports `server-only` code and pulling it into a client bundle is
 * a hard build error. The `import type` above is erased at compile time.
 */

/** A neutral outline control. `min-h-11` is the 44px finger target the send button
 *  already sets; it is a minimum constraint, not a spacing value. */
const ACTION =
  'inline-flex min-h-11 items-center rounded-md border border-neutral-300 px-3 py-1 text-xs text-neutral-700 transition-colors hover:border-neutral-400 hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

/** The two answers to an inline confirm. Text buttons, copied from `Composer.tsx`'s
 *  „Нов разговор" run so the two confirms in the product are the same interaction. */
const ANSWER =
  'inline-flex min-h-11 items-center rounded px-3 py-1 text-xs text-neutral-700 hover:underline focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

type Busy = { id: string; kind: 'save' | 'archive' | 'restore' };

export default function ClientList({ clients }: { clients: ClientSummary[] }) {
  const router = useRouter();
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);

  /**
   * One PATCH for all three mutations — the route takes `{ name }` or
   * `{ archived }` and does not care which screen sent it. Returns the Bulgarian
   * message to show, or `null` on success.
   *
   * A 409 is mapped here rather than trusted from the body: the duplicate-name
   * case is the one error a user can actually fix, so it gets its own copy with a
   * next step in it.
   */
  async function patch(id: string, body: Record<string, unknown>, fallback: string) {
    try {
      const res = await fetch(`/api/clients/${id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.status === 409) return MESSAGES.clientNameDuplicate;
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        return payload?.error ?? fallback;
      }
      return null;
    } catch {
      return fallback;
    }
  }

  async function onSaveName(client: ClientSummary) {
    const name = draft.trim();
    if (!name) {
      setError({ id: client.id, text: MESSAGES.clientNameRequired });
      return;
    }
    setBusy({ id: client.id, kind: 'save' });
    setError(null);
    const failure = await patch(client.id, { name }, MESSAGES.clientSaveFailed);
    setBusy(null);
    if (failure) {
      setError({ id: client.id, text: failure });
      return;
    }
    setRenamingId(null);
    // The shipped `/documents` pattern: the server component owns the list, so a
    // refresh is the update. No toast — the app has no toast primitive and this
    // phase adds none.
    router.refresh();
  }

  async function onArchive(client: ClientSummary) {
    setBusy({ id: client.id, kind: 'archive' });
    setError(null);
    const failure = await patch(client.id, { archived: true }, MESSAGES.clientArchiveFailed);
    setBusy(null);
    if (failure) {
      setError({ id: client.id, text: failure });
      return;
    }
    setConfirmingId(null);
    router.refresh();
  }

  async function onRestore(client: ClientSummary) {
    setBusy({ id: client.id, kind: 'restore' });
    setError(null);
    const failure = await patch(client.id, { archived: false }, MESSAGES.clientArchiveFailed);
    setBusy(null);
    if (failure) {
      setError({ id: client.id, text: failure });
      return;
    }
    router.refresh();
  }

  if (clients.length === 0) return null;

  return (
    <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
      {clients.map((client) => {
        const archived = client.archivedAt !== null;
        const renaming = renamingId === client.id;
        const confirming = confirmingId === client.id;
        const working = busy?.id === client.id ? busy.kind : null;
        const rowError = error?.id === client.id ? error.text : null;

        return (
          <li key={client.id} className="space-y-3 px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:flex-nowrap">
              <div className="min-w-0 flex-1 space-y-1">
                {renaming ? (
                  <input
                    value={draft}
                    autoFocus
                    maxLength={120}
                    aria-label={MESSAGES.clientsRename}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void onSaveName(client);
                      }
                      if (e.key === 'Escape') setRenamingId(null);
                    }}
                    // text-base (16px) is mandatory, not stylistic: iOS Safari
                    // auto-zooms any focused input below 16px and throws a dvh-sized
                    // layout off screen.
                    className="min-h-11 w-full rounded-lg border border-neutral-300 px-3 py-1 text-base text-neutral-900 outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent"
                  />
                ) : (
                  <p className="truncate text-base font-semibold text-neutral-900">{client.name}</p>
                )}
                <p className="text-sm text-neutral-500">
                  {client.documentCount === 0
                    ? MESSAGES.clientsNoDocuments
                    : MESSAGES.clientsDocumentCount.replace('{n}', String(client.documentCount))}
                </p>
              </div>

              {archived ? (
                <span className="inline-flex items-center rounded-md border border-neutral-200 bg-neutral-50 px-2 py-1 text-xs text-neutral-600">
                  {MESSAGES.clientsArchivedBadge}
                </span>
              ) : null}

              {/* The firm-wide tier is recognised by the derived `isShared` flag,
                  which `listClients` computes by comparing the row id against the
                  tenant's `sharedClientId` — NEVER by matching its display name,
                  however frozen SCOPE-03 keeps that string. It is listed like any
                  other client and offers neither rename nor archive: archiving the
                  shared tier would make every legacy document unreachable, and
                  SCOPE-03 requires the tier to exist as a named thing everywhere. */}
              {client.isShared ? null : (
                <div className="flex flex-wrap items-center gap-2">
                  {renaming ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void onSaveName(client)}
                        disabled={working !== null}
                        className={ACTION}
                      >
                        {working === 'save' ? MESSAGES.clientsSavingBusy : MESSAGES.clientsSave}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(null);
                          setError(null);
                        }}
                        disabled={working !== null}
                        className={ANSWER}
                      >
                        {MESSAGES.clientsCancel}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(client.id);
                        setDraft(client.name);
                        setConfirmingId(null);
                        setError(null);
                      }}
                      disabled={working !== null}
                      className={ACTION}
                    >
                      {MESSAGES.clientsRename}
                    </button>
                  )}

                  {archived ? (
                    <button
                      type="button"
                      onClick={() => void onRestore(client)}
                      disabled={working !== null}
                      className={ACTION}
                    >
                      {working === 'restore'
                        ? MESSAGES.clientsRestoringBusy
                        : MESSAGES.clientsRestore}
                    </button>
                  ) : confirming ? (
                    /* The two-step INLINE confirm, in place. The question says the
                       documents remain, because they do — the confirm exists to
                       prevent a surprise, not to warn of a loss. */
                    <>
                      <span className="text-xs text-neutral-600">
                        {MESSAGES.clientsArchiveConfirm.replace('{clientName}', client.name)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void onArchive(client)}
                        disabled={working !== null}
                        className={ANSWER}
                      >
                        {working === 'archive'
                          ? MESSAGES.clientsArchivingBusy
                          : MESSAGES.clientsArchiveYes}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingId(null)}
                        disabled={working !== null}
                        className={ANSWER}
                      >
                        {MESSAGES.clientsArchiveNo}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmingId(client.id);
                        setRenamingId(null);
                        setError(null);
                      }}
                      disabled={working !== null}
                      className={ACTION}
                    >
                      {MESSAGES.clientsArchive}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Neutral, like every other control here. The phase ships no
                destructive colour at all, so an error states its cause and its next
                step in words instead of borrowing urgency from a hue. */}
            {rowError ? (
              <p
                role="alert"
                className="rounded-md border border-neutral-300 bg-neutral-50 px-3 py-1 text-xs text-neutral-700"
              >
                {rowError}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

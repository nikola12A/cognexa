'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { MESSAGES } from '@/lib/rag/messages';

/**
 * SCOPE-01, the create half. One row in the same card shell the list uses, so the
 * page reads as a single object rather than a form bolted above a table.
 *
 * THIS FILE HOLDS THE ONE NEW ACCENT-FILLED CONTROL PHASE 6 ADDS. „Добави клиент"
 * is the single primary action on `/clients`, exactly as the send control is the
 * single primary action on `/chat` (06-UI-SPEC § Color). The accent list is
 * otherwise closed — the send control, focus rings, and the active citation chip's
 * border and ordinal. The rule being kept is "one accent-filled primary per
 * screen", not a count, and this screen's quota is spent here. Nothing else under
 * `components/clients/` may reach for it; the plan's acceptance criteria count the
 * accent-filled lines in this directory and expect exactly this one.
 *
 * `MESSAGES` comes from its own module, never the `@/lib/rag` barrel: the barrel
 * re-exports `server-only` code and pulling it into a client bundle is a hard
 * build error. Every string on screen comes from it — no inline copy in JSX.
 */

/** The primary action. `min-h-11` is the 44px finger target — a minimum constraint,
 *  not a spacing value, so it is not a spacing-scale exception. Both accent classes
 *  stay on this one line deliberately. */
const PRIMARY =
  'inline-flex min-h-11 shrink-0 items-center rounded-lg bg-accent px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

export default function ClientCreateRow() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit() {
    const clean = name.trim();
    if (!clean) {
      // The one error the user can fix without leaving the row, so it is checked
      // here rather than round-tripping to the route for the same answer.
      setError(MESSAGES.clientNameRequired);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/clients', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: clean }),
      });

      // 409 is mapped from the status, not trusted from the body: a duplicate name
      // is the failure a user can actually act on, so it gets copy with a next step.
      if (res.status === 409) {
        setError(MESSAGES.clientNameDuplicate);
        return;
      }
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(payload?.error ?? MESSAGES.clientSaveFailed);
        return;
      }

      setName('');
      // The server component owns the list, so the refresh IS the update. No toast —
      // the app has no toast primitive and this phase adds none.
      router.refresh();
    } catch {
      setError(MESSAGES.clientSaveFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
        <input
          value={name}
          maxLength={120}
          disabled={busy}
          placeholder={MESSAGES.clientsNamePlaceholder}
          aria-label={MESSAGES.clientsNamePlaceholder}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void onSubmit();
            }
          }}
          // text-base (16px) is mandatory, not stylistic: iOS Safari auto-zooms any
          // focused input below 16px and throws a dvh-sized layout off screen.
          className="min-h-11 w-full min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 py-1 text-base text-neutral-900 outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
        />
        <button type="button" onClick={() => void onSubmit()} disabled={busy} className={PRIMARY}>
          {busy ? MESSAGES.clientsSavingBusy : MESSAGES.clientsAddCta}
        </button>
      </div>

      {/* Neutral, like every other message this phase ships: there is no destructive
          colour in Phase 6 at all, so an error states its cause and its next step in
          words instead of borrowing urgency from a hue. */}
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-neutral-300 bg-neutral-50 px-3 py-1 text-xs text-neutral-700"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

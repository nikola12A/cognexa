import { listClients, MESSAGES } from '@/lib/rag';
import type { ClientSummary } from '@/lib/rag';
import ClientCreateRow from '@/components/clients/ClientCreateRow';
import ClientList from '@/components/clients/ClientList';

/**
 * `/clients` — D-02. The screen where SCOPE-01 and SCOPE-10 become something a human
 * can do: create a client, rename it in place, archive it without losing a document,
 * restore it.
 *
 * A SERVER component that calls `listClients()` directly rather than fetching its own
 * API: the route handler exists for the browser, and a server component fetching its
 * own origin pays a second HTTP hop to re-run code it could have called. The tenant is
 * resolved inside `lib/rag/` and never travels through this file, so this page cannot
 * forget to pass one.
 *
 * NO SKELETON AND NO SPINNER. The first paint is the finished list — there is no
 * polling on this screen and nothing to wait for. That is the `/documents` precedent
 * and the UI spec's explicit ruling; a loading shell here would be motion invented to
 * fill a gap that does not exist.
 */

// The list changes from this very page — create, rename, archive, restore each end in a
// `router.refresh()` that must re-run this component for real. A cached render would show
// a client under the name it had before the rename.
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Клиенти · Cognexa',
};

export default async function ClientsPage() {
  let clients: ClientSummary[] = [];
  let failed = false;

  try {
    clients = await listClients();
  } catch {
    // `listClients` already logged the Postgres detail server-side. The screen gets the
    // Bulgarian sentence with a next step in it and nothing from the database.
    failed = true;
  }

  // The firm-wide tier is excluded from this count through the derived `isShared` flag —
  // which `listClients` computes by comparing each row id against the tenant's
  // `sharedClientId`, never by matching the tier's display name. A firm that has only the
  // sentinel row has no clients yet in every sense the user means, and must be told so in
  // words rather than shown a list with one row it did not create.
  const ownClients = clients.filter((client) => !client.isShared);

  return (
    // The centred column lives in the page, not the layout: the layout owns HEIGHT only,
    // so `/chat` can be a full-height shell. The consequence, stated so nobody "fixes" it
    // later — this screen scrolls an inner container, not the document body.
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="space-y-8">
          <div>
            <p className="eyebrow mb-3"><span className="text-accent">◆</span> 03 / Клиенти</p>
            <h1 className="text-2xl font-bold tracking-tight text-neutral-900 sm:text-3xl">{MESSAGES.clientsTitle}</h1>
            <p className="mt-1 text-sm text-neutral-500">{MESSAGES.clientsSubtitle}</p>
          </div>

          {failed ? (
            <p
              role="alert"
              className="surface p-4 text-sm text-neutral-700"
            >
              {MESSAGES.clientListFailed}
            </p>
          ) : (
            <>
              <ClientCreateRow />

              {ownClients.length === 0 ? (
                <div className="space-y-1 py-12 text-center">
                  <h2 className="text-base font-semibold text-neutral-900">
                    {MESSAGES.clientsEmptyHeading}
                  </h2>
                  <p className="text-sm text-neutral-500">{MESSAGES.clientsEmptyBody}</p>
                </div>
              ) : null}

              {/* The shared tier is listed like any other client even before the firm has
                  one of its own, because SCOPE-03 requires it to exist as a named thing
                  everywhere the user can see their documents. `ClientList` withholds its
                  rename and archive actions. */}
              <ClientList clients={clients} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

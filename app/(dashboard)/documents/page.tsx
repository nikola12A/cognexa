import { listClients, listDocuments, MESSAGES } from '@/lib/rag';
import DocumentList from '@/components/upload/DocumentList';
import DocumentsClientFilter from '@/components/upload/DocumentsClientFilter';
import UploadDropzone from '@/components/upload/UploadDropzone';

// The list changes on every upload and delete, and the dropzone triggers a
// `router.refresh()` that must re-run this component for real. A cached render
// would show a stale list immediately after an upload.
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Документи · Cognexa',
};

export default async function DocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string }>;
}) {
  // Next.js 16: searchParams is a Promise and must be awaited, exactly like `params`.
  const { client } = await searchParams;

  // Server-side, service-role, tenant-filtered inside lib/rag — the page never
  // sees a tenant id and cannot forget to pass one. The client filter is applied
  // in the same query as the tenant filter, not over a fetched array.
  const [documents, clients] = await Promise.all([
    listDocuments(undefined, { clientId: client ?? null }),
    listClients(),
  ]);

  const shared = clients.find((c) => c.isShared) ?? null;
  const rest = clients
    .filter((c) => !c.isShared)
    // `localeCompare('bg')` because Cyrillic does not sort correctly under the default.
    .sort((a, b) => a.name.localeCompare(b.name, 'bg'));

  /**
   * The filter's options, in the order they are offered.
   *
   * „Всички клиенти" exists on /documents and ONLY on /documents. /documents is a
   * management list that retrieves nothing; the chat picker is the retrieval scope, and
   * an "all clients" option there would be a cross-client answer by default — precisely
   * what this phase exists to prevent. The two controls look alike and that difference is
   * the point. Do not harmonise them, and do not copy this option into components/chat/.
   *
   * The shared tier is second and named by its own row, never blank and never an
   * unlabelled absence (SCOPE-03), and it is found by the `isShared` flag rather than by
   * matching its Bulgarian name — the name is frozen but it is still a display string.
   *
   * ARCHIVED CLIENTS ARE PRESENT here, suffixed with the badge, unlike the upload
   * selector where they are absent: their documents are still listed on this page, so a
   * filter that could not name them would make those documents unreachable by filter.
   */
  const filterOptions = [
    { value: '', label: MESSAGES.documentsClientFilterAll },
    ...(shared ? [{ value: shared.id, label: shared.name }] : []),
    ...rest.map((c) => ({
      value: c.id,
      label: c.archivedAt === null ? c.name : `${c.name} (${MESSAGES.clientsArchivedBadge})`,
    })),
  ];

  // A `?client=` naming a client this tenant does not have filters to nothing rather than
  // silently showing everything, but the select must not then claim a selection it has no
  // option for — that would render as a blank row.
  const selected = client && filterOptions.some((o) => o.value === client) ? client : '';

  return (
    // The centred column moved OUT of app/(dashboard)/layout.tsx and down into each
    // page, so /chat can be a full-height shell. The consequence, stated so nobody
    // "fixes" it later: this screen scrolls an inner container, not the document body.
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="space-y-8">
          <div>
            <p className="eyebrow mb-3"><span className="text-accent">◆</span> 02 / Документи</p>
            <h1 className="text-2xl font-bold tracking-tight text-neutral-900 sm:text-3xl">Документи</h1>
            <p className="mt-1 text-sm text-neutral-500">
              Качете документите на компанията. Файловете отиват директно към хранилището — без
              посредник.
            </p>
          </div>

          <UploadDropzone />

          <section className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h2 className="text-sm font-medium text-neutral-700">Качени документи</h2>
              <div>
                <label htmlFor="documents-client-filter" className="text-xs text-neutral-600">
                  {MESSAGES.documentsClientFilterLabel}
                </label>
                <DocumentsClientFilter
                  id="documents-client-filter"
                  value={selected}
                  options={filterOptions}
                />
              </div>
            </div>
            <DocumentList initialDocuments={documents} clientFilter={selected} />
          </section>
        </div>
      </div>
    </div>
  );
}

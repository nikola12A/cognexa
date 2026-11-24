import { listDocuments, SEARCH_MAX_QUERY_CHARS } from '@/lib/rag';
import SearchPanel from '@/components/search/SearchPanel';

// The document filter's options must reflect uploads made seconds ago.
export const dynamic = 'force-dynamic';

export const metadata = { title: 'Търсене · Cognexa' };

/**
 * D-09 / EMB-06 — the retrieval-only debug page.
 *
 * Standalone rather than an extension of /documents/[id], because the cross-lingual
 * criterion requires searching the WHOLE corpus (a Bulgarian question against an
 * English document), which a single-document view cannot express.
 *
 * D-11: the sliders here do NOT violate the project's "no user-facing tuning knobs"
 * boundary. That rule governs the customer-facing product. This is an operator tool
 * behind the shared password, and it is the instrument the MIN_SIMILARITY threshold
 * is calibrated with.
 *
 * middleware.ts already gates this path — its matcher covers everything.
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  // Next.js 16: searchParams is a Promise and must be awaited, exactly like `params`
  // in documents/[id]/page.tsx. D-06 — the chat refusal links here with the same
  // question, so the operator can see the raw retrieval in one click. Without this
  // parameter that link is a dead end.
  const { q } = await searchParams;
  const documents = await listDocuments();
  return (
    // The centred column moved OUT of app/(dashboard)/layout.tsx and down into each
    // page, so /chat can be a full-height shell. The consequence, stated so nobody
    // "fixes" it later: this screen scrolls an inner container, not the document body.
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="space-y-6">
          <div>
            <p className="eyebrow mb-3"><span className="text-accent">◆</span> 04 / Търсене</p>
            <h1 className="text-2xl font-bold tracking-tight text-neutral-900 sm:text-3xl">Търсене в базата знания</h1>
            <p className="mt-1 text-sm text-neutral-500">
              Само извличане — без AI отговор. Резултатите показват близостта на всяка част.
            </p>
          </div>
          <SearchPanel
            documents={documents.map((d) => ({ id: d.id, title: d.title, status: d.status }))}
            // The slice is deliberate: `?q=` is attacker-controllable in principle and
            // the textarea's maxLength does not clamp an INITIAL value, only typing.
            initialQuery={typeof q === 'string' ? q.slice(0, SEARCH_MAX_QUERY_CHARS) : ''}
          />
        </div>
      </div>
    </div>
  );
}

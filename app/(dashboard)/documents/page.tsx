import { listDocuments } from '@/lib/rag';
import DocumentList from '@/components/upload/DocumentList';
import UploadDropzone from '@/components/upload/UploadDropzone';

// The list changes on every upload and delete, and the dropzone triggers a
// `router.refresh()` that must re-run this component for real. A cached render
// would show a stale list immediately after an upload.
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Документи · Cognexa',
};

export default async function DocumentsPage() {
  // Server-side, service-role, tenant-filtered inside lib/rag — the page never
  // sees a tenant id and cannot forget to pass one.
  const documents = await listDocuments();

  return (
    // The centred column moved OUT of app/(dashboard)/layout.tsx and down into each
    // page, so /chat can be a full-height shell. The consequence, stated so nobody
    // "fixes" it later: this screen scrolls an inner container, not the document body.
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-6 py-8">
        <div className="space-y-8">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Документи</h1>
            <p className="mt-1 text-sm text-neutral-500">
              Качете документите на компанията. Файловете отиват директно към хранилището — без
              посредник.
            </p>
          </div>

          <UploadDropzone />

          <section className="space-y-3">
            <h2 className="text-sm font-medium text-neutral-700">Качени документи</h2>
            <DocumentList initialDocuments={documents} />
          </section>
        </div>
      </div>
    </div>
  );
}

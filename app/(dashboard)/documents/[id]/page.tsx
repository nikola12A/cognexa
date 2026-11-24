import Link from 'next/link';
import { notFound } from 'next/navigation';
import { countEmbeddedChunks, getDocument, listChunks, RagError } from '@/lib/rag';
import ChunkTable from '@/components/documents/ChunkTable';
import DocumentSummaryHeader from '@/components/documents/DocumentSummaryHeader';

/**
 * D-23 — the chunk debug view. Reached by clicking a document in the list, already
 * behind the Phase 1 password gate, and extendable by Phase 3 with embedding status
 * rather than replaced by a second page.
 *
 * A SERVER component, exactly like `app/(dashboard)/documents/page.tsx`: it calls
 * `getDocument` and `listChunks` through the `@/lib/rag` barrel directly. There is
 * deliberately no client fetch here — a document has tens of chunks of full text and
 * shipping them through a JSON endpoint would buy nothing but a loading state.
 */

// A document changes status while this page is open (the list polls, the operator
// reloads). A cached render would show yesterday's chunk count.
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Части на документа · Cognexa',
};

export default async function DocumentChunksPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  let doc;
  try {
    doc = await getDocument(id);
  } catch (err) {
    // An unknown id and another tenant's id are indistinguishable by design
    // (getDocument throws the same NOT_FOUND for both) — so is the 404 here.
    if (err instanceof RagError && err.code === 'NOT_FOUND') notFound();
    throw err;
  }

  const chunks = await listChunks(id);

  // D-13. Read from the chunk rows themselves — there is no per-document embedding
  // column and Phase 3 adds no migration.
  const embedding = await countEmbeddedChunks(id);

  // The token distribution D-24 asks for. Computed here, on the server, from the
  // rows themselves — there is no persisted stats blob and there does not need to be.
  const tokenCounts = chunks.map((c) => c.tokenCount);
  const tokenMin = tokenCounts.length ? Math.min(...tokenCounts) : null;
  const tokenMax = tokenCounts.length ? Math.max(...tokenCounts) : null;
  const tokenMean = tokenCounts.length
    ? Math.round(tokenCounts.reduce((sum, n) => sum + n, 0) / tokenCounts.length)
    : null;

  // D-16 / D-24. Chunk-derived APPROXIMATION of the true empty-page set. Extraction computes the
  // exact list (ExtractedDocument.emptyPages) but it is NOT persisted: there is no column for it,
  // Phase 2 adds no migration, markReady does not accept it, and the fire-and-forget /process
  // response that carries it is never read by the browser (D-01). The [PROCESS] console.info line
  // in lib/rag/process.ts is its only durable record. This recomputation is therefore the UI's
  // only available source, and it is an approximation - say so, do not present it as authoritative.
  const covered = new Set<number>();
  for (const c of chunks) {
    if (c.pageFrom == null || c.pageTo == null) continue;
    // Expand the CLOSED range [pageFrom, pageTo] to EVERY page integer it covers. An
    // endpoint-only check (covered.add(pageFrom); covered.add(pageTo);) mis-classifies a page
    // swallowed whole inside a chunk that spans it - a chunk with pageFrom 3 and pageTo 5 covers
    // page 4, and page 4 would otherwise be reported as empty. That is exactly the class of
    // silently-slightly-wrong number this phase exists to eliminate.
    for (let p = c.pageFrom; p <= c.pageTo; p += 1) covered.add(p);
  }

  // emptyPages = every integer in [1, page_count] not present in the union above.
  // `null` (no page_count) means "this format has no pages at all" — DOCX, TXT, MD
  // per D-20 — and is NOT the same statement as an empty array, which means "every
  // page produced at least one chunk". The two stay distinct all the way to the label.
  const emptyPages: number[] | null =
    doc.page_count == null
      ? null
      : Array.from({ length: doc.page_count }, (_, i) => i + 1).filter((p) => !covered.has(p));

  return (
    // The centred column moved OUT of app/(dashboard)/layout.tsx and down into each
    // page, so /chat can be a full-height shell. The consequence, stated so nobody
    // "fixes" it later: this screen scrolls an inner container, not the document body.
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="space-y-8">
          <div>
            <Link href="/documents" className="text-xs text-neutral-500 hover:underline">
              ← Документи
            </Link>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-neutral-900 break-words">{doc.title}</h1>
            <p className="mt-1 text-sm text-neutral-500 break-all">{doc.filename}</p>
          </div>

          <DocumentSummaryHeader
            status={doc.status}
            errorMessage={doc.error_message}
            pageCount={doc.page_count}
            charCount={doc.char_count}
            chunkCount={doc.chunk_count}
            language={doc.language}
            processedAt={doc.processed_at}
            tokenMin={tokenMin}
            tokenMean={tokenMean}
            tokenMax={tokenMax}
            emptyPages={emptyPages}
            embeddedCount={embedding.embedded}
            embeddingModel={embedding.model}
            embeddingDims={embedding.dims}
          />

          <section className="space-y-3">
            <h2 className="text-sm font-medium text-neutral-700">Части ({chunks.length})</h2>
            <ChunkTable chunks={chunks} />
          </section>
        </div>
      </div>
    </div>
  );
}

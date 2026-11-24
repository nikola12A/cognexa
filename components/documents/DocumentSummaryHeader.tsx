import type { DocumentStatus } from '@/lib/rag';
import StatusPill from '@/components/upload/StatusPill';

/**
 * D-24's summary header for the chunk debug view.
 *
 * Every number here is supplied by the page — this component computes nothing. In
 * particular it does NOT derive `emptyPages`: that derivation belongs next to the
 * chunk rows it reads, in `app/(dashboard)/documents/[id]/page.tsx`, so there is
 * exactly one implementation of it in the codebase.
 *
 * No `'use client'`: this is static markup over server-supplied props.
 */

const dateFormatter = new Intl.DateTimeFormat('bg-BG', {
  dateStyle: 'short',
  timeStyle: 'short',
});

const LANGUAGE_LABELS: Record<string, string> = {
  bg: 'Български',
  en: 'English',
};

const DASH = '—';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 bg-surface px-4 py-3">
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="text-sm font-medium break-words">{children}</dd>
    </div>
  );
}

/**
 * `—` when the format has no pages at all (DOCX/TXT/MD — D-20, `emptyPages === null`),
 * the count otherwise, with the page numbers themselves appended when it is non-zero:
 * D-16 asks for both, because "3 empty pages" without knowing WHICH three is not
 * actionable.
 */
function formatEmptyPages(emptyPages: number[] | null): string {
  if (emptyPages === null) return DASH;
  if (emptyPages.length === 0) return '0';
  return `${emptyPages.length} (стр. ${emptyPages.join(', ')})`;
}

export default function DocumentSummaryHeader({
  status,
  errorMessage,
  pageCount,
  charCount,
  chunkCount,
  language,
  processedAt,
  tokenMin,
  tokenMean,
  tokenMax,
  emptyPages,
  embeddedCount,
  embeddingModel,
  embeddingDims,
}: {
  status: DocumentStatus;
  errorMessage: string | null;
  pageCount: number | null;
  charCount: number | null;
  chunkCount: number;
  language: string | null;
  processedAt: string | null;
  tokenMin: number | null;
  tokenMean: number | null;
  tokenMax: number | null;
  emptyPages: number[] | null;
  embeddedCount: number;
  embeddingModel: string | null;
  embeddingDims: number | null;
}) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-neutral-200 bg-neutral-200 sm:grid-cols-3">
      <Row label="Статус">
        <StatusPill status={status} errorMessage={errorMessage} />
      </Row>

      {/* D-18: the reason a document failed is shown in full, not hidden in a
          tooltip — the operator has to be able to read and quote it. */}
      {status === 'failed' ? (
        <Row label="Причина">
          <span className="text-red-600">{errorMessage ?? DASH}</span>
        </Row>
      ) : null}

      {/* D-20: DOCX, TXT and Markdown have no pages. `—` is the correct answer for
          them, not `0`. */}
      <Row label="Страници">{pageCount ?? DASH}</Row>

      <Row label="Символи">{charCount ?? DASH}</Row>

      <Row label="Части">{chunkCount}</Row>

      {/* D-13. `embedded / total` is the only honest phrasing: D-03 makes a partial
          state unreachable for anything processed from now on, but chunks written by
          Phase 2 sat at NULL until the backfill ran, and a re-model swap (D-21)
          reproduces exactly that transient. Showing the model and dims next to it is
          what makes a stale corpus visible at a glance instead of by SQL. */}
      <Row label="Вектори">{`${embeddedCount} / ${chunkCount}`}</Row>

      <Row label="Embedding модел">
        {embeddingModel === null || embeddingDims === null
          ? DASH
          : `${embeddingModel} · ${embeddingDims}D`}
      </Row>

      {/* This row is what closes Success Criterion 3 without a hand-written SQL query:
          the operator opens a Bulgarian and an English document and compares two lines. */}
      <Row label="Токени">
        {tokenMin === null || tokenMean === null || tokenMax === null
          ? DASH
          : `мин ${tokenMin} · средно ${tokenMean} · макс ${tokenMax}`}
      </Row>

      <Row label="Език">{language === null ? DASH : (LANGUAGE_LABELS[language] ?? language)}</Row>

      {/* D-16 makes partial extraction `ready`, not `failed` — a non-zero value here is a
          visible, expected outcome rather than an error. The value is a CHUNK-DERIVED
          APPROXIMATION of the exact list the extractor logged in its [PROCESS] line; the
          exact list is never persisted, so this is the best the UI can honestly show. */}
      <Row label="Празни страници">{formatEmptyPages(emptyPages)}</Row>

      <Row label="Обработен на">
        {processedAt === null ? (
          DASH
        ) : (
          // Server renders in UTC, the browser in the visitor's zone — a guaranteed
          // text mismatch without this, exactly as in DocumentList.
          <time dateTime={processedAt} suppressHydrationWarning>
            {dateFormatter.format(new Date(processedAt))}
          </time>
        )}
      </Row>
    </dl>
  );
}

import type { DocumentStatus } from '@/lib/rag';

/**
 * The document lifecycle, as a badge.
 *
 * Phase 1 only ever produces `uploaded` — there is no processor yet. The other
 * three states are rendered anyway so Phase 2 (extraction) and Phase 3
 * (embeddings) need no UI change: they flip the `status` column and this pill
 * follows. PITFALLS: "upload with no progress and no status" is what kills the
 * demo, so the status column is surfaced from the first phase, not the last.
 *
 * Type-only import from `@/lib/rag`: `import type` is erased before bundling, so
 * the `server-only` guarded modules behind that barrel are not pulled in.
 */

const STYLES: Record<DocumentStatus, { className: string; label: string; pulse: boolean }> = {
  uploaded: {
    className: 'bg-neutral-100 text-neutral-700 ring-neutral-200',
    label: 'Качен / Uploaded',
    pulse: false,
  },
  processing: {
    className: 'bg-blue-100 text-blue-700 ring-blue-200',
    label: 'Обработва се / Processing',
    pulse: true,
  },
  ready: {
    className: 'bg-green-100 text-green-700 ring-green-200',
    label: 'Готов / Ready',
    pulse: false,
  },
  failed: {
    className: 'bg-red-100 text-red-700 ring-red-200',
    label: 'Грешка / Failed',
    pulse: false,
  },
};

/**
 * D-05's visible half. A `processing` row that has stopped being touched is not
 * working any more, and rendering the same pulsing blue pill for it is exactly the
 * endless spinner PITFALLS warns about. The caller decides staleness (it owns the
 * clock and the threshold); this component only renders the verdict.
 */
const STALLED = {
  className: STYLES.failed.className,
  label: 'Заседнал / Stalled',
  pulse: false,
};

export default function StatusPill({
  status,
  errorMessage,
  stale = false,
}: {
  status: DocumentStatus;
  errorMessage?: string | null;
  stale?: boolean;
}) {
  const stalled = stale && status === 'processing';
  const style = stalled ? STALLED : STYLES[status];

  return (
    <span
      // The reason a document failed is the single most useful thing on the row;
      // without it "Грешка" is unexplainable. Phase 2 fills error_message.
      title={
        stalled
          ? 'Обработката изглежда прекъсната. Натиснете „Опитай пак“.'
          : status === 'failed' && errorMessage
            ? errorMessage
            : undefined
      }
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${style.className}`}
    >
      {style.pulse ? (
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" aria-hidden="true" />
      ) : null}
      {style.label}
    </span>
  );
}

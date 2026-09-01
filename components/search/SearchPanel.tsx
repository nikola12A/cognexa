'use client';

import { useState } from 'react';
import {
  SEARCH_DEFAULT_TOP_K,
  SEARCH_MIN_TOP_K,
  SEARCH_MAX_TOP_K,
  SEARCH_MAX_QUERY_CHARS,
  SEARCH_SLIDER_MIN_SIMILARITY,
  SEARCH_SLIDER_MAX_SIMILARITY,
  SEARCH_SLIDER_SIMILARITY_STEP,
} from '@/lib/rag/config';
import { formatPages } from '@/lib/ui/format-pages';
import type { RetrievedChunk } from '@/lib/rag';

/**
 * D-09 / D-10 / D-11 — the operator's retrieval instrument.
 *
 * The constants come from `@/lib/rag/config` DIRECTLY: a VALUE import of the
 * `@/lib/rag` barrel here is a hard build error, because the barrel re-exports
 * `server-only` modules. The `import type { RetrievedChunk }` above is erased at
 * compile time and is safe (the same rule DocumentList.tsx follows).
 *
 * No generation model is reachable from this component. It posts to /api/search,
 * which is retrieval-only by construction (EMB-06).
 */

type DocumentOption = { id: string; title: string; status: string };

// D-10's page formatting was LIFTED to @/lib/ui/format-pages (imported above), not
// copied: the chat citation chip needs the identical `—` / single-page / range
// behaviour, and two copies drift.

export default function SearchPanel({
  documents,
  // D-06: the chat refusal links here with the question already typed, so the
  // operator can see the raw retrieval in one click. The page is a server component,
  // so a new `?q=` produces a fresh mount — no useEffect syncing this prop.
  initialQuery = '',
}: {
  documents: DocumentOption[];
  initialQuery?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [topK, setTopK] = useState(SEARCH_DEFAULT_TOP_K);
  const [minSimilarity, setMinSimilarity] = useState(0);
  // '' means the whole corpus — the cross-lingual criterion needs that to be the default.
  const [documentId, setDocumentId] = useState('');
  const [results, setResults] = useState<RetrievedChunk[] | null>(null);
  const [count, setCount] = useState(0);
  const [tookMs, setTookMs] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runSearch() {
    if (!query.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: query.trim(),
          topK,
          minSimilarity,
          documentIds: documentId ? [documentId] : null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Търсенето се провали.');
        setResults(null);
        return;
      }
      setResults(body.results as RetrievedChunk[]);
      setCount(body.count as number);
      setTookMs(body.tookMs as number);
    } catch {
      setError('Търсенето се провали.');
      setResults(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch();
        }}
        className="space-y-4 rounded-xl border border-neutral-200 bg-white p-4"
      >
        <div className="space-y-1">
          <label htmlFor="search-query" className="text-xs text-neutral-500">
            Въпрос
          </label>
          <textarea
            id="search-query"
            rows={3}
            value={query}
            maxLength={SEARCH_MAX_QUERY_CHARS}
            onChange={(e) => setQuery(e.target.value)}
            // Ctrl/Cmd+Enter submits: the operator runs the same question at five
            // thresholds in a row while calibrating, and reaching for the mouse each
            // time is the difference between a usable instrument and an abandoned one.
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void runSearch();
              }
            }}
            placeholder="Например: Какъв е срокът за плащане по договора?"
            className="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-500"
          />
          <p className="text-xs text-neutral-400">
            {query.length} / {SEARCH_MAX_QUERY_CHARS} · Ctrl+Enter търси
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="search-topk" className="text-xs text-neutral-500">
              Брой резултати (top-k): {topK}
            </label>
            <input
              id="search-topk"
              type="range"
              min={SEARCH_MIN_TOP_K}
              max={SEARCH_MAX_TOP_K}
              step={1}
              value={topK}
              onChange={(e) => setTopK(Number(e.target.value))}
              className="w-full"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="search-minsim" className="text-xs text-neutral-500">
              Минимална близост: {minSimilarity.toFixed(2)}
            </label>
            <input
              id="search-minsim"
              type="range"
              min={SEARCH_SLIDER_MIN_SIMILARITY}
              max={SEARCH_SLIDER_MAX_SIMILARITY}
              step={SEARCH_SLIDER_SIMILARITY_STEP}
              value={minSimilarity}
              onChange={(e) => setMinSimilarity(Number(e.target.value))}
              className="w-full"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="search-document" className="text-xs text-neutral-500">
              Документ
            </label>
            <select
              id="search-document"
              value={documentId}
              onChange={(e) => setDocumentId(e.target.value)}
              className="w-full rounded-md border border-neutral-300 px-2 py-1.5 text-sm outline-none focus:border-neutral-500"
            >
              <option value="">Всички документи</option>
              {documents.map((doc) => (
                // A document that is not `ready` has no searchable chunks at all —
                // the retrieval function filters on `d.status = 'ready'` on BOTH
                // arms — so offering it would
                // return zero results and read as a retrieval failure.
                <option key={doc.id} value={doc.id} disabled={doc.status !== 'ready'}>
                  {doc.status === 'ready' ? doc.title : `${doc.title} (не е готов)`}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="submit"
          disabled={loading || query.trim().length === 0}
          className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-900 transition-colors hover:border-neutral-400 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? 'Търси…' : 'Търси'}
        </button>
      </form>

      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}

      {results !== null ? (
        <div className="space-y-3">
          <p className="text-xs text-neutral-500">
            {count} резултата за {tookMs} ms
          </p>

          {count === 0 ? (
            <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center text-sm text-neutral-500">
              Няма части над избрания праг на близост.
            </div>
          ) : null}

          {results.map((r, i) => (
            <article
              key={r.chunkId}
              className="space-y-2 rounded-xl border border-neutral-200 bg-white p-4"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {/* Four decimals on purpose: the whole point of this page is to
                    distinguish 0.4231 from 0.4187 while calibrating MIN_SIMILARITY.
                    „—" is NOT a formatting fallback: since the retrieval became hybrid,
                    a row the lexical arm found and the vector arm did not has no cosine
                    similarity at all, and printing 0.0000 for it would read as
                    "maximally dissimilar" — the opposite of what it means. */}
                <span className="rounded-md bg-neutral-100 px-2 py-0.5 font-mono text-xs font-medium">
                  {r.similarity === null ? '—' : r.similarity.toFixed(4)}
                </span>
                {/* Which arms produced this row, and where. This is the operator tool for
                    calibrating retrieval, so the fusion must not be a black box on it:
                    „L4/V33" is the whole diagnosis of why a chunk is at this position. */}
                <span
                  className="rounded-md bg-neutral-50 px-2 py-0.5 font-mono text-xs text-neutral-500"
                  title="лексикален ранг / векторен ранг · сборен резултат"
                >
                  L{r.lexicalRank ?? '—'}/V{r.semanticRank ?? '—'} · {r.fusedScore.toFixed(5)}
                </span>
                <span className="text-xs text-neutral-400">#{i + 1}</span>
                <span className="truncate text-sm font-medium">{r.documentTitle}</span>
                <span className="text-xs whitespace-nowrap text-neutral-500">
                  {formatPages(r.pageFrom, r.pageTo)}
                </span>
                <span className="text-xs text-neutral-400">част {r.chunkIndex}</span>
              </div>

              <p className="text-xs break-words text-neutral-500">{r.headingPath ?? '—'}</p>

              {/* Rendered in FULL, never truncated: a shortened chunk cannot be
                  checked against an eval fixture, which is what this page is for. */}
              <p className="text-sm break-words whitespace-pre-wrap">{r.content}</p>
            </article>
          ))}
        </div>
      ) : null}
    </div>
  );
}

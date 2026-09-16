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
// FUSE-04. Imported from the module DIRECTLY, never through the `@/lib/rag` barrel: the
// barrel re-exports server-only modules and a value import of it here is a build error.
// `attribution.ts` itself imports nothing but a type, so it is safe in a browser bundle.
// This is the SAME function plan 05-13's evaluation calls, which is the whole point — a
// badge on this page and a count in a results file must not be two different rules.
import { attributeArm, ATTRIBUTION_K, type ArmAttribution } from '@/lib/rag/retrieve/attribution';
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

/**
 * „—" IS A VALUE, NOT A FORMATTING FALLBACK, and every place it appears below means the
 * same thing: that arm did not return this chunk at all. Printing `0` instead would be a
 * fabricated measurement — `0` is a rank no row can hold and a similarity that means
 * "maximally dissimilar", which is the opposite of "not measured". Leaving the cell blank
 * would be worse still: an empty cell reads as a rendering bug, and the operator would
 * spend the tuning loop wondering whether the page or the retrieval was broken.
 */
const EM_DASH = '—';

const armLabel: Record<ArmAttribution, string> = {
  'lexical-only': 'лексикален',
  'vector-only': 'векторен',
  both: 'и двата',
  'fusion-only': 'само сливане',
};

/** Light-only, per the phase UI contract — no `dark:` variant exists anywhere in this
 *  project. The colours carry no meaning a colour-blind reader would lose: the word in
 *  the badge is the information, and the three numbers beside it say the same thing. */
const armStyle: Record<ArmAttribution, string> = {
  'lexical-only': 'bg-amber-50 text-amber-800',
  'vector-only': 'bg-sky-50 text-sky-800',
  both: 'bg-neutral-100 text-neutral-700',
  'fusion-only': 'bg-violet-50 text-violet-800',
};

/** A rank the arm did not produce prints as „—". */
function formatRank(rank: number | null): string {
  return rank === null ? EM_DASH : String(rank);
}

/** A score the arm did not produce prints as „—". Four decimals for the same reason the
 *  cosine similarity has four: this page exists to distinguish 0.4231 from 0.4187. */
function formatScore(score: number | null): string {
  return score === null ? EM_DASH : score.toFixed(4);
}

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
          // SCOPE-05. Required by /api/search as of 06-05 — an absent scope is a 400.
          // This is the operator debug page and it deliberately has no client picker: its
          // job is to isolate retrieval behaviour, and the firm-wide tier is the scope
          // every measurement in milestone v1.1 was taken at. The `documentIds` filter
          // above is unaffected — it narrows WITHIN the scope, it does not replace it.
          clientScope: { kind: 'shared' },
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
            {/* The floor is applied to the FUSED output, and a row the vector arm never
                scored is EXEMPT from it — a vector threshold cannot judge a row there is
                no vector measurement for, and dropping those would delete precisely the
                lexical arm's unique contribution. Said out loud in the label, because a
                row surviving a threshold it appears to violate otherwise reads as a bug. */}
            <label htmlFor="search-minsim" className="text-xs text-neutral-500">
              Минимална близост: {minSimilarity.toFixed(2)}
              <span className="block text-neutral-400">
                не важи за части без векторна оценка („близост {EM_DASH}")
              </span>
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

          {/* The legend is not decoration. This page is the instrument the retrieval
              tuning is watched through, and three unlabelled numbers per row are three
              numbers nobody trusts. */}
          {count > 0 ? (
            <p className="text-xs text-neutral-400">
              лекс. = ранг в лексикалното рамо · вект. = ранг във векторното рамо · сливане =
              позиция след RRF · „{EM_DASH}" = рамото не е върнало тази част · етикетът
              показва кое рамо я класира в собствената си топ {ATTRIBUTION_K}
            </p>
          ) : null}

          {count === 0 ? (
            <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center text-sm text-neutral-500">
              Няма части над избрания праг на близост.
            </div>
          ) : null}

          {results.map((r, i) => {
            // FUSE-04. Computed with the SHARED rule at the SHARED depth, so this badge and
            // 05-13's per-arm counts cannot disagree. Note that the fused position below is
            // `i + 1` — this row's place in the list as displayed — while the two arm ranks
            // are each arm's own placement, which is why a row can read „лекс. 1" and still
            // sit at „сливане 9".
            const arm = attributeArm(r, ATTRIBUTION_K);
            return (
              <article
                key={r.chunkId}
                className="space-y-2 rounded-xl border border-neutral-200 bg-white p-4"
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {/* THE THREE RANKS — the drill-down this page exists for. A fusion that is
                      a black box on the operator's own instrument cannot be calibrated, and
                      „лекс. 1 · вект. — · сливане 9" is the entire diagnosis of why a chunk
                      is where it is. */}
                  <span
                    className="rounded-md bg-neutral-100 px-2 py-0.5 font-mono text-xs font-medium whitespace-nowrap"
                    title={`ранг в лексикалното рамо / ранг във векторното рамо / позиция в слетия резултат (атрибуция при k = ${ATTRIBUTION_K})`}
                  >
                    лекс. {formatRank(r.lexicalRank)} · вект. {formatRank(r.semanticRank)} ·
                    сливане {i + 1}
                  </span>
                  <span
                    className={`rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${armStyle[arm]}`}
                    title={`рамо, което е класирало тази част в собствената си топ ${ATTRIBUTION_K}`}
                  >
                    {armLabel[arm]}
                  </span>
                  <span className="truncate text-sm font-medium">{r.documentTitle}</span>
                  <span className="text-xs whitespace-nowrap text-neutral-500">
                    {formatPages(r.pageFrom, r.pageTo)}
                  </span>
                  <span className="text-xs text-neutral-400">част {r.chunkIndex}</span>
                </div>

                {/* Secondary detail: the two arms' raw scores and the fused sum. Four and
                    five decimals on purpose — this page exists to distinguish 0.4231 from
                    0.4187 while calibrating the similarity floor.

                    THE FUSED SUM IS SHOWN HERE AND NOWHERE A CUSTOMER CAN REACH. This page
                    sits behind the shared password gate and is a builder's instrument. The
                    standing v1.0 decision that no retrieval number is ever presented to an
                    end user is enforced one layer down, by the Citation type carrying no
                    score field and by tests/citations.test.mjs asserting each score-shaped
                    key ABSENT rather than undefined. */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-neutral-500">
                  <span>близост {formatScore(r.similarity)}</span>
                  <span>лекс. точки {formatScore(r.lexicalScore)}</span>
                  <span>сборно {r.fusedScore.toFixed(5)}</span>
                </div>

                <p className="text-xs break-words text-neutral-500">
                  {r.headingPath ?? EM_DASH}
                </p>

                {/* Rendered in FULL, never truncated: a shortened chunk cannot be
                    checked against an eval fixture, which is what this page is for. */}
                <p className="text-sm break-words whitespace-pre-wrap">{r.content}</p>
              </article>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

---
phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
plan: 03
subsystem: api
tags: [retrieval, pgvector, hnsw, search-ui, operator-tools, tenancy, server-only, bulgarian, d-10, d-13]

# Dependency graph
requires:
  - phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
    plan: 01
    provides: "embedQuery, the SEARCH_* / SEARCH_SLIDER_* constants, MIN_SIMILARITY"
  - phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
    plan: 02
    provides: "listChunkHeadingPaths, countEmbeddedChunks, and the 55/55 embedded corpus this plan queries"
  - phase: 01-foundation-upload-full-schema
    provides: "the match_chunks RPC, chunks_embedding_hnsw_idx, ragClient, the middleware password gate"
provides:
  - "searchChunks — the ONE vector-search RPC call site in the repository"
  - "RetrievedChunk / SearchOptions / SearchResult — the retrieval shapes Phase 4 consumes"
  - "POST /api/search — zod-validated, nodejs runtime, retrieval only (no generation model)"
  - "/search — the operator debug page with top-k, min-similarity and document-filter controls"
  - "The D-13 embedding-status rows on /documents/[id]"
affects: [03-04, 03-05-eval-fixtures, 03-06-exit-gate, phase-04-chat]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "The similarity number is produced exclusively in SQL. No file under lib/rag/retrieve/ contains Math.sqrt, a dot product, or the expression that turns a distance into a similarity — the sign can only be wrong in one line of 0001_init.sql."
    - "heading_path is joined in TypeScript from a second tenant-filtered read (listChunkHeadingPaths), NOT added to the RPC's RETURNS TABLE — changing that shape would also change MatchChunksResult, which Phase 4 consumes, and Phase 3 adds no migration."
    - "page_from / page_to are cast to `number | null` at the mapper. Typegen types RETURNS TABLE columns as non-null because Postgres does not expose nullability there; the underlying columns are nullable for DOCX/TXT/MD."
    - "The route handler passes `minSimilarity` through undefined-preserving, never defaulting it itself: `?? MIN_SIMILARITY` lives in searchChunks alone, so the eval runner can pass an explicit 0."

key-files:
  created:
    - lib/rag/retrieve/index.ts
    - lib/rag/retrieve/types.ts
    - app/api/search/route.ts
    - app/(dashboard)/search/page.tsx
    - components/search/SearchPanel.tsx
  modified:
    - lib/rag/index.ts
    - lib/rag/messages.ts
    - app/(dashboard)/layout.tsx
    - app/(dashboard)/documents/[id]/page.tsx
    - components/documents/DocumentSummaryHeader.tsx

key-decisions:
  - "Reworded two prescribed docblocks so the plan's own grep acceptance criteria are mechanically true: the phrase `1 - (embedding <=> q)` would have tripped the `no distance math in TypeScript` grep, and the citation `(CLAUDE.md)` would have tripped the `no LLM` grep via the substring `claude`. Same meaning, criteria now pass."
  - "The corpus was verified present BEFORE any code was written (55/55 embedded, document e8e6a519). No re-seed was needed."
  - "chunkIndex is rendered on each result card as `част N` even though the plan listed only five D-10 fields — it is the join key back to the chunk table on /documents/[id] and to an eval fixture, and it costs one span."
  - "The `<select>` disables non-ready documents because match_chunks filters `d.status = 'ready'`: offering one would return zero results and read as a retrieval failure rather than a filter."

requirements-completed: [EMB-05, EMB-06]

# Metrics
duration: 14min
completed: 2026-08-19
---

# Phase 3 Plan 03: Retrieval & the Operator Search Page Summary

**`searchChunks` is now the single vector-search call site in the repository — it embeds a query, hands Postgres a stringified 1536-float vector with the tenant id, and returns ranked chunks whose similarity was computed exclusively in SQL — and `/search` puts that behind a query box with live top-k and min-similarity sliders so the Bulgarian retrieval question stops being a feeling and becomes a number.**

## Performance

- **Duration:** ~14 min wall clock
- **Started:** 2026-08-19T18:08:59Z
- **Completed:** 2026-08-19T18:22:54Z
- **Tasks:** 3 of 3
- **Files modified:** 10 (5 created, 5 modified — excluding planning docs)

## Accomplishments

- **The HNSW index served its first query.** Plan 03-02 built and filled it but explicitly noted it had never answered anything. It has now, against the live hosted project, returning ranked Bulgarian chunks in ~0.3 s of RPC time.
- **The sign trap is closed structurally, not by care.** `grep -rn "Math.sqrt\|cosine\|dotProduct\|1 - (" lib/rag/retrieve/` returns nothing. The only place in the codebase that can invert "higher is better" is one line of `0001_init.sql`.
- **`heading_path` reached the UI with no migration.** `match_chunks` cannot return it, and changing the RPC's shape would ripple into `MatchChunksResult` and Phase 4. A second tenant-filtered read joined in TypeScript costs one round trip on an operator-only page and zero schema risk.
- **The threshold slider was proven to actually filter, not decorate.** The same question at `minSimilarity: 0` returns 3 of 3; at `0.59` it returns 1. That is the mechanism plan 03-06 calibrates `MIN_SIMILARITY` with.
- **No generation model entered the project.** `grep -rni "anthropic\|@ai-sdk\|claude-sonnet" lib/ app/ components/` returns nothing across the whole repository. The Phase 3/Phase 4 boundary holds: a bad answer in Phase 4 is unambiguously a generation problem.

## Task Commits

1. **Task 1: `lib/rag/retrieve/` — the only `match_chunks` call site** — `ad702b5` (feat)
2. **Task 2: `POST /api/search` + the `/search` debug page** — `6c7ae5b` (feat)
3. **Task 3: D-13 embedding status on `/documents/[id]`** — `942f5d6` (feat)

## The measured numbers

Every number below is actual output against the hosted project, not an expectation.

### Corpus state, checked before writing any code

```
documents: [ { id: 'e8e6a519-27fe-48a6-889b-a74bd4077401', filename: 'prilojenie-6.pdf',
               status: 'ready', chunk_count: 55, page_count: 15, language: 'bg' } ]
chunks total: 55  embedded: 55
```

The corpus survived. **No re-seed was necessary** — the upstream warning that it might be gone did not materialise.

### `searchChunks` called directly (Node, real Supabase, real OpenAI)

Query: `Какъв е срокът за плащане по договора?` — top-k 5, minSimilarity 0, `tookMs: 1484` (cold OpenAI connection).

| # | similarity | page | heading path (truncated) |
| --- | --- | --- | --- |
| 1 | **0.5988** | стр. 2 | `за възлагане на обществена поръчка за услуги > I. ПРЕДМЕТ НА ДОГОВОРА` |
| 2 | 0.5809 | стр. 4 | `… > BIC: […………………………….]` |
| 3 | 0.5691 | стр. 9 | `… > VI. ПРЕДАВАНЕ И ПРИЕМАНЕ НА ИЗПЪЛНЕНИЕТО` |
| 4 | 0.5669 | стр. 5 | `… > ИЗПЪЛНИТЕЛЯ;` |
| 5 | 0.5484 | стр. 11 | `… > VIII. ПРЕКРАТЯВАНЕ НА ДОГОВОРА` |

**This is the first Bulgarian similarity data the project has.** A monolingual Bulgarian question against a Bulgarian corpus tops out at **~0.60** and the top-5 band is **0.55–0.60** — narrow. Two observations for plan 03-06, neither of them a conclusion:

- The pre-2024 blog-post thresholds (0.7–0.8) that `config.ts` already warns about would refuse *every one of these*, confirming that warning empirically rather than by citation.
- A 0.05-wide top-5 band means the threshold and the ranking are near-orthogonal knobs here: raising `MIN_SIMILARITY` past ~0.55 discards results wholesale rather than trimming a tail. Whether that is a property of this document or of Bulgarian is exactly what 03-05's fixtures and the D-19b second document exist to separate.

### `POST /api/search` through the real gate (dev server, port 3100)

| Request | Result |
| --- | --- |
| no cookie, `{"query":"тест"}` | **401** `{"error":"Unauthorized"}` — the middleware gate is in front |
| with cookie, top-k 3, minSimilarity 0 | **200**, keys `results,count,tookMs`, `count: 3`, `tookMs: 980` |
| with cookie, `minSimilarity: 0.59` | **200**, `count: 1` — the threshold filters |
| with cookie, `documentIds: [e8e6a519…]` | **200**, `count: 3` — the document filter round-trips |
| `{"query":""}` | **400** `{"error":"Невалидна заявка за търсене."}` |
| `documentIds: ["nope"]` | **400** — `z.uuid()` rejects |
| `topK: 999` | **400** — `SEARCH_MAX_TOP_K` enforced |
| `GET /search` with cookie | **200**, 16,906 bytes, contains `href="/search"` |
| `GET /search` no cookie | **307** → `/login?next=%2Fsearch` |

Result rows carried `pageFrom`/`pageTo`, a non-null `headingPath` and full `content` (795 / 745 / 909 chars — untruncated).

### D-13, the rendered strings off `/documents/e8e6a519…`

Extracted from the served HTML, verbatim:

```
Статус           ->  Готов / Ready
Страници         ->  15
Символи          ->  43444
Части            ->  55
Вектори          ->  55 / 55
Embedding модел  ->  text-embedding-3-small · 1536D
Токени           ->  мин 287 · средно 446 · макс 506
Език             ->  Български
Празни страници  ->  0
Обработен на     ->  19.08.26 г., 20:55
```

Both new rows render exactly as the plan's acceptance criterion specified.

## Deviations from Plan

### Auto-fixed issues

**1. [Rule 1 - Bug] The plan's prescribed docblock defeated its own "no distance math" grep**

- **Found during:** Task 1
- **Issue:** the prescribed comment for `searchChunks` (and for `RetrievedChunk`) contains the literal expression `1 - (embedding <=> q)`. The same task's acceptance criterion requires `grep -rn "Math.sqrt\|cosine\|dotProduct\|1 - (" lib/rag/retrieve/` to return **no match**. The prose describing the rule violated the grep enforcing it.
- **Fix:** reworded both to "`similarity` is derived in SQL from the `<=>` operator". Identical meaning; the criterion is now mechanically true.
- **Files modified:** `lib/rag/retrieve/index.ts`, `lib/rag/retrieve/types.ts`
- **Commit:** `ad702b5`

**2. [Rule 1 - Bug] The prescribed citation `(CLAUDE.md)` tripped the "no LLM" grep**

- **Found during:** Task 1
- **Issue:** the criterion is `grep -rni "anthropic\|claude\|streamText\|@ai-sdk" lib/rag/retrieve/` → no match. The prescribed docblock cites the ban's source as `(CLAUDE.md)`, and `-i` makes `CLAUDE` match `claude`. Exactly the same class of self-contradiction as plan 03-02's "upsert".
- **Fix:** the docblock now says "banned by the project instructions". The rule is unchanged and still attributed; the grep is clean.
- **Files modified:** `lib/rag/retrieve/index.ts`
- **Commit:** `ad702b5`

### Judgement calls worth recording

- **`chunkIndex` is rendered on each result card** (`част N`) beyond the five D-10 fields. It is the join key back to `/documents/[id]`'s chunk table and to an eval fixture; without it, matching a search result to a specific row means reading text. One span, no cost.
- **Non-`ready` documents are `disabled` in the filter, not hidden.** Hiding them would make an uploaded-but-unprocessed document simply absent with no explanation; disabling with the suffix „(не е готов)" says why.
- **`formatPages` also guards `pageTo === null`.** The plan specified only the `pageFrom === null` case, but the columns are independently nullable and a `pageFrom` with a null `pageTo` would have rendered `стр. 5–null`.

## Acceptance criteria — literal results

Task 1:

| Criterion | Result |
| --- | --- |
| `rpc('match_chunks'` call sites in `lib/ app/ components/` | **exactly one** — `lib/rag/retrieve/index.ts:35` |
| `JSON.stringify(vector)` present | ✅ line 42 |
| `p_tenant_id: tenantId` present | ✅ line 39 |
| no distance math in `lib/rag/retrieve/` | ✅ no match |
| `listChunkHeadingPaths` called | ✅ lines 6, 58 |
| `searchChunks` exported from the barrel | ✅ `lib/rag/index.ts:103` |
| no LLM identifiers in `lib/rag/retrieve/` | ✅ no match |
| `npx tsc --noEmit` | ✅ exit 0 |

Task 2: `runtime = 'nodejs'` ✅ · no LLM identifiers across the route, the page and `components/search/` ✅ · the only `from '@/lib/rag'` line in `SearchPanel.tsx` is line 13, `import type { RetrievedChunk } from '@/lib/rag';` ✅ · `@/lib/rag/config` imported directly ✅ · `toFixed(4)` present ✅ · all five D-10 fields referenced ✅ · `href="/search"` in the layout ✅ · `npm run build` exit 0 ✅ · the curl pair behaved as specified ✅ · `SearchPanel.tsx` is 230 lines (min 120) ✅

Task 3: `countEmbeddedChunks` in the page ✅ · all three props in both the type and the JSX ✅ · both new row labels present ✅ · `npm run build` exit 0 ✅ · rendered strings recorded above ✅

**One criterion needs a note.** `grep -rn "embedd" components/upload/StatusPill.tsx components/upload/DocumentList.tsx` is required to return no match, and it returns **one**: a pre-existing Phase-2 comment in `StatusPill.tsx` reading *"Phase 3's states (embeddings) need no UI change"*. That comment is the D-13 decision stated in advance, not a violation of it. No file under `components/upload/` was touched by this plan (`git show --stat` on all three commits confirms it).

## Verification

The plan's `<verification>` block, all re-run at close:

- `npm run build` — **exit 0**; `/search` and `/api/search` both appear as `ƒ (Dynamic)` routes. No `server-only` module reached a client bundle.
- `npm test` — **PASS**: `tsc --noEmit` clean, **69 tests, 0 failures** (unchanged from 03-02 — this plan adds no unit test; its surface is I/O and JSX, and it was verified live instead).
- `rpc('match_chunks'` — **one call site**.
- `grep -rni "anthropic\|@ai-sdk\|claude-sonnet" lib/ app/ components/` — **no match**.
- `git status --porcelain supabase/migrations/` — **empty**. No migration added.

## Success Criteria

| # | Criterion | Status |
| --- | --- | --- |
| 1 | A query on `/search` returns top-k chunks ranked with similarity, tenant- and threshold-filtered, no LLM | **PASS** — measured through the HTTP route above |
| 2 | `searchChunks` is the only `match_chunks` call site, passes `p_tenant_id` from `getTenantId()`, stringifies the vector | **PASS** |
| 3 | Every result carries all five D-10 fields including `heading_path`, without a migration | **PASS** — non-null heading paths observed on all five results |
| 4 | `/documents/[id]` reports embedded/total, model and dims | **PASS** — „Вектори 55 / 55", „Embedding модел text-embedding-3-small · 1536D" |

## Requirements Evaluated

| ID | Requirement | Verdict | Evidence |
| --- | --- | --- | --- |
| **EMB-05** | Similarity search returns the top-k most relevant chunks for a query, tenant-filtered | **COMPLETE** | `POST /api/search` returned 3 ranked results (0.5988 / 0.5809 / 0.5691) for a Bulgarian question. `p_tenant_id` comes from `getTenantId()` and is defaultless in SQL; the heading join filters `tenant_id` independently. top-k, min-similarity and document filters all observed changing the result set. |
| **EMB-06** | Retrieval is exercisable with NO LLM in the loop | **COMPLETE** | `grep -rni "anthropic\|@ai-sdk\|claude-sonnet" lib/ app/ components/` returns nothing repository-wide. The only outbound call in the request is `embeddings.create` (one call site, `lib/rag/embed/index.ts:30`). `/search` is a standalone page, so the whole corpus is searchable — which is what plan 03-05's cross-lingual fixtures need. |

## Known Stubs

None. No placeholder values, no hardcoded empty collections, no unwired components. Every control on `/search` is wired to a real parameter of the real RPC.

`MIN_SIMILARITY = 0.0` in `lib/rag/config.ts` remains a deliberate placeholder owned by plan 03-06 and is untouched here — but it is now *reachable*: the slider on `/search` is the instrument that will produce the number written over it.

## Next Phase Readiness

**Ready for plans 03-04 / 03-05 / 03-06.** `searchChunks` is importable from the `@/lib/rag` barrel and `POST /api/search` accepts an explicit `minSimilarity: 0`, which is what an eval runner needs in order to measure recall without a threshold silently truncating the candidate list.

**Carried concerns:**

1. **The corpus is still not durable.** It was intact this time (checked, not assumed), but nothing protects it. The re-seed recipe in the 03-02 SUMMARY remains the recovery path.
2. **The two deferred documents remain outstanding** (real-size English, niche Bulgarian accounting). Unchanged by this plan; the deadline is still 03-05. Cross-lingual retrieval was **not** attempted here — `tests/fixtures/sample-en.md` yields exactly one chunk, so any cross-lingual number measured against it would be arithmetically guaranteed and would prove nothing. Running it would have produced a misleading data point, so it was deliberately not run.
3. **One document, one genre, one language.** Every similarity number in this SUMMARY comes from a single 15-page parliamentary contract. It is the first Bulgarian retrieval data the project has, and it is not yet evidence about Bulgarian.
4. **The `/search` page was verified by fetching served HTML, not by a human in a browser.** Status codes, the nav link and the full `<dt>/<dd>` row set were read off the response, and the panel's client interactivity (sliders re-rendering their labels, Ctrl+Enter) is unexercised. Low risk — it is ordinary controlled-input React — but it is inference, not observation.

## Self-Check: PASSED

All five created files verified present on disk; all three commits verified in `git log`.

---
*Phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate*
*Completed: 2026-08-19*

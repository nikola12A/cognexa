---
phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
plan: 02
subsystem: api
tags: [embeddings, pgvector, hnsw, backfill, tenancy, server-only, bulgarian, d-21]

# Dependency graph
requires:
  - phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
    plan: 01
    provides: "embedTexts, composeEmbedText, EMBED_WRITE_CONCURRENCY / EMBED_BACKFILL_PAGE_SIZE, RagErrorCode.EMBEDDING"
  - phase: 02-text-extraction-chunking
    provides: "replaceChunks, chunkDocument, the processDocument pipeline the embedding step is inserted into"
  - phase: 01-foundation-upload-full-schema
    provides: "chunks.embedding vector(1536), chunks_embedding_hnsw_idx, embedding_model/embedding_dims columns, the store/client.ts service-role pattern"
provides:
  - "listChunksForEmbedding / listChunksNeedingEmbedding / updateChunkEmbeddings / countEmbeddedChunks / listChunkHeadingPaths — the five chunk-store functions the rest of Phase 3 runs on"
  - "The inline embedding step in processDocument: `status = 'ready'` now MEANS every chunk carries a current-model vector"
  - "ProcessResult.embeddedCount, and `embedded: N` in the [PROCESS] log line"
  - "npm run embed:backfill (+ --dry) — the D-02 escape hatch AND the complete D-21 model-swap migration path"
  - "tests/server-only-stub.mjs + the ts-resolve hook: scripts and node --test can now import real lib/rag/store source"
  - "A live, fully embedded corpus: prilojenie-6 at 55/55 chunks x 1536 dims in the hosted project"
affects: [03-03-retrieval-search, 03-04, 03-05-eval-fixtures, 03-06-exit-gate, phase-04-chat]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "The vector write-back is a per-row UPDATE at EMBED_WRITE_CONCURRENCY = 8, never a bulk insert-on-conflict: PostgREST builds the full INSERT tuple before conflict resolution and `chunks` has NOT NULL columns without defaults, and 200 rows x ~30 KB of serialised float64 would be a ~6 MB request."
    - "`embedding_model` / `embedding_dims` are written explicitly on every vector write and NEVER left to the column default. The defaults actively lie about un-embedded rows, so the staleness predicate is only trustworthy if the claim is made exclusively by code that actually called the API."
    - "The backfill drains by re-querying page 0 until it returns empty — rows stop matching the predicate as soon as they are updated, so there is no offset arithmetic and an interrupted run resumes for free."
    - "`embedding` is written but never selected back into the application. None of the three new column projections names it."

key-files:
  created:
    - scripts/embed-backfill.mjs
    - tests/server-only-stub.mjs
  modified:
    - lib/rag/store/chunks.ts
    - lib/rag/types.ts
    - lib/rag/index.ts
    - lib/rag/process.ts
    - tests/ts-resolve.mjs
    - package.json

key-decisions:
  - "The plan's prescribed docblock said 'deliberately NOT a bulk upsert' while its own acceptance criterion required `grep upsert` to return nothing. Reworded to 'deliberately NOT a bulk insert-on-conflict' — identical meaning, criterion now mechanically true."
  - "The hosted database contained ZERO documents and ZERO chunks. The 03-01 SUMMARY's claim that prilojenie-6 was 'already processed and in the database' was false — smoke-process.mjs deletes every document it creates at step 7, so no smoke run ever left a corpus behind. Reconstructed it through the real pipeline rather than working around the absence."
  - "Because processDocument now embeds inline, re-seeding prilojenie-6 produced chunks that ALREADY had vectors — which would have left the backfill nothing to prove. Deliberately reconstructed the exact Phase-2 condition (embedding = NULL, embedding_model/embedding_dims still at their misleading defaults) with a one-off SQL UPDATE, so the backfill was tested against precisely the state it exists to fix."
  - "EMB-01, EMB-02 and EMB-03 are all marked COMPLETE. Unlike plan 03-01, this plan writes vectors and every claim is measured in Postgres, not inferred from code."

patterns-established:
  - "Pattern: the one-reader invariant is `grep -rn 'process.env.OPENAI_API_KEY'`, not `grep -rn 'OPENAI_API_KEY'`. The loose form now also matches the Bulgarian copy in messages.ts and the required-env assertion list in the backfill script — both legitimate. The precise form still returns exactly one match."

requirements-completed: [EMB-01, EMB-02, EMB-03]

# Metrics
duration: 28min
completed: 2026-08-19
---

# Phase 3 Plan 02: Vector Write-Back Summary

**`status = 'ready'` now means every chunk of that document carries a current-model vector — enforced by an embedding step inside `processDocument`'s try/catch, backed by five tenant-filtered chunk-store functions, with `npm run embed:backfill` as both the NULL-vector escape hatch and the entire D-21 model-swap migration path.**

## Performance

- **Duration:** ~28 min wall clock (including a ~20 min human gate to restore a paused Supabase project)
- **Started:** 2026-08-19T17:32:27Z
- **Completed:** 2026-08-19T18:00:08Z
- **Tasks:** 3 of 3
- **Files modified:** 8 (2 created, 6 modified — excluding planning docs)

## Accomplishments

- **The silent-failure mode is designed out.** `match_chunks` filters `c.embedding is not null`, so a `ready` document with some NULL vectors would simply have its missing content skipped by every search, with no error anywhere. The embedding step therefore sits *inside* the try, between `replaceChunks` and `markReady`: any embedding failure routes through the existing catch to `markFailed` with Bulgarian copy and the „Опитай пак" button.
- **The read-back count is asserted before any API spend.** `listChunksForEmbedding` must return exactly the count `replaceChunks` reported, or the document fails before a single token is sent to OpenAI.
- **The D-02 staleness predicate was proven against the exact condition it exists for.** Phase-2 rows carry `embedding_model = 'text-embedding-3-small'` and `embedding_dims = 1536` *by column default* while having no vector at all — the columns claim a model that never ran. Reconstructed that state on all 55 rows and confirmed the predicate found every one of them, which isolates the `embedding is null` arm as the load-bearing one.
- **The D-21 model-swap path is not a claim in a docblock — it was executed.** Relabelled 3 rows to `text-embedding-ada-002`, the dry run found exactly those 3, the backfill re-embedded them and restored the label, and the next dry run reported 0. That is the whole migration, with no schema change and no index rebuild.
- **Scripts can now import real `lib/rag/store` source.** `server-only` is `throw new Error(...)` under Node's default condition; a loader hook redirects the bare specifier to an empty stub, so the backfill calls the same tenant-filtered store functions the product does instead of reimplementing them.

## Task Commits

1. **Task 1: the five chunk-store embedding functions** — `38fec3b` (feat)
2. **Task 2: the inline embedding step in `processDocument`** — `b395163` (feat)
3. **Task 3: `npm run embed:backfill` + the `server-only` loader stub** — `852e8c9` (feat)
4. **Deviation fix: directory imports in the ts-resolve loader** — `63c58c7` (fix)

## Step C — the measured numbers

Every number below is the actual output, not the expectation.

### Inline embedding (the real `processDocument`)

```
[PROCESS] e8e6a519… pages: 15 chars: 43444 chunks: 55 embedded: 55
          tokens min/mean/max: 287/446/506 language: bg emptyPages: 0 []
processDocument took 5.6s
```

`pages 15 / chars 43444 / chunks 55 / language bg` match Phase 2's exit-gate numbers exactly. `embedded: 55` is new.

### The backfill sequence

| # | Command | Result | Elapsed |
| --- | --- | --- | --- |
| 1 | `embed:backfill -- --dry` (corpus fully embedded) | **0 chunks** | 0.3 s |
| 2 | *(reconstructed the Phase-2 state: 55 rows set to `embedding = NULL`)* | 55 rows | — |
| 3 | `embed:backfill -- --dry` | **55 chunks would be embedded**, 1 document | 0.3 s |
| 4 | `embed:backfill` | **embedded 55 chunks in 1 pass**, exit 0 | **2.2 s** |
| 5 | `embed:backfill -- --dry` | **0 chunks** | 0.2 s |
| 6 | *(relabelled 3 rows to `text-embedding-ada-002`)* | 3 rows | — |
| 7 | `embed:backfill -- --dry` | **3 chunks** — the model arm fires | 0.3 s |
| 8 | `embed:backfill` | **embedded 3 chunks in 1 pass** | ~1 s |
| 9 | `embed:backfill -- --dry` | **0 chunks** | 0.2 s |

Rows 3→5 are the plan's idempotency requirement. Rows 6→9 are the D-21 escape hatch, exercised.

### Final database state (measured in Postgres, not inferred)

```json
{ "filename": "prilojenie-6.pdf", "status": "ready", "chunk_count": 55,
  "page_count": 15, "char_count": 43444, "language": "bg",
  "chunks": 55, "embedded": 55, "mn": 1536, "mx": 1536,
  "models": ["text-embedding-3-small"], "dims": [1536] }
```

`mn`/`mx` are `extensions.vector_dims(embedding)` — the dimensionality of the stored vector itself, not the value of the `embedding_dims` column. Both agree at 1536, which is what makes `embedding_dims` trustworthy.

Schema, confirmed live:

```
embedding column type: vector(1536)
chunks_embedding_hnsw_idx  USING hnsw (embedding vector_cosine_ops) WITH (m='16', ef_construction='64')
```

## Deviations from Plan

### Auto-fixed issues

**1. [Rule 3 - Blocking] The ts-resolve loader could not resolve directory imports**

- **Found during:** Task 3, Step C
- **Issue:** `registerHooks` only retried the `.ts` / `/index.ts` suffix walk on `ERR_MODULE_NOT_FOUND`. A directory specifier throws `ERR_UNSUPPORTED_DIR_IMPORT` instead, so `import './extract'` inside `lib/rag/process.ts` crashed the loader outright. Nothing had ever imported the pipeline under Node before, so the gap was latent — the backfill script itself was unaffected because it imports `../lib/rag/embed/index.ts` explicitly.
- **Fix:** added `ERR_UNSUPPORTED_DIR_IMPORT` to a `RETRYABLE` set; the existing `/index.ts` candidate then resolves it.
- **Files modified:** `tests/ts-resolve.mjs`
- **Commit:** `63c58c7`

**2. [Rule 1 - Bug] The plan's own acceptance criterion contradicted its prescribed code**

- **Found during:** Task 1
- **Issue:** the prescribed `updateChunkEmbeddings` docblock contains the word "upsert", while the same task's acceptance criterion requires `grep -n "upsert" lib/rag/store/chunks.ts` to return no match.
- **Fix:** reworded to "deliberately NOT a bulk insert-on-conflict". Identical meaning; the criterion and the phase-level verification line are now mechanically true.
- **Files modified:** `lib/rag/store/chunks.ts`
- **Commit:** `38fec3b`

## Issues Encountered

**The Supabase project was paused, and the corpus did not exist.**

Two separate problems surfaced at Step C, and only the first was visible at first.

1. **Paused project (resolved by the user).** `yttujpeftwtxfhlifxly.supabase.co` returned `ENOTFOUND` while `supabase.com`, the shared pooler and `api.openai.com` all resolved; the pooler additionally reported `tenant/user postgres.yttujpeftwtxfhlifxly not found`. That is the signature of a paused free-tier project. No automation path existed (no `SUPABASE_ACCESS_TOKEN` — a deliberate Phase 1 decision), so execution stopped at a `human-action` checkpoint. The user restored the project.

2. **The database came back empty — and that was not caused by the pause.** After restore: 1 tenant (the seed), **0 documents, 0 chunks, 0 storage objects**. The schema and all migrations were intact. The 03-01 SUMMARY stated that plans 03-02/03/04 were unblocked because "prilojenie-6.pdf is already processed and in the database". **That was false.** `scripts/smoke-process.mjs` deletes every document it creates at step 7, so no smoke run has ever left a corpus behind; the Phase 2 gate document is likewise gone.

   Rather than work around it, the corpus was rebuilt through the real product path — `createDocument` → `createSignedUpload` → PUT → `processDocument` — using the committed `tests/fixtures/prilojenie-6.pdf`. The seeding script lived in the scratchpad and is **not committed**; nothing was added to the repo to make this work.

**Consequence for later plans:** plans 03-03 through 03-06 now have a real corpus to run against, and it is embedded. But it exists only because this plan rebuilt it, and nothing prevents it from being deleted again. Recorded as a concern below.

## Decisions Made

- **Re-seed through the real pipeline, then deliberately un-embed.** Seeding with the Task 2 code in place produced chunks that already carried vectors, which would have left the backfill nothing to demonstrate. Setting `embedding = NULL` on all 55 rows — while leaving `embedding_model`/`embedding_dims` at their defaults — reproduces the Phase-2 condition *exactly*, including the part that makes the naive one-arm predicate wrong. Testing the backfill against a synthetic-but-faithful state is strictly better evidence than testing it against a state that no longer existed.
- **`embedding_model` / `embedding_dims` written explicitly, never defaulted.** The whole D-02 predicate rests on those columns being an assertion made by code that actually called the API. The schema defaults already demonstrate the failure: they claimed `text-embedding-3-small` on 55 rows with no vector.
- **`countEmbeddedChunks` reads model/dims off a row that genuinely carries a vector** (`.not('embedding','is',null)`), never off an arbitrary row, for the same reason — otherwise the D-13 status line would report the default on a document with zero embeddings.
- **EMB-01/EMB-02/EMB-03 marked complete.** See the table below; each is backed by a Postgres measurement rather than by reading the code that was supposed to produce it.

## Requirements Evaluated

| ID | Requirement | Verdict | Evidence |
| --- | --- | --- | --- |
| **EMB-01** | Each chunk embedded with `text-embedding-3-small` at 1536 dims | **COMPLETE** | 55/55 chunks embedded; `vector_dims(embedding)` min = max = **1536** measured in Postgres; `dimensions: EMBEDDING_DIMS` sent explicitly. Produced by both paths (inline and backfill). |
| **EMB-02** | Stored in a pgvector column with an HNSW index using cosine distance | **COMPLETE** | Column type is `vector(1536)` (not text — `vector_dims()` operates on it). `chunks_embedding_hnsw_idx USING hnsw (embedding vector_cosine_ops) WITH (m='16', ef_construction='64')`. Phase 1 built this index on an empty table; it now contains 55 live vectors. *Caveat: the index has not yet served a query — that is plan 03-03.* |
| **EMB-03** | Each row records which model and dims produced its vector | **COMPLETE** | Written explicitly by `updateChunkEmbeddings`, never defaulted. All 55 rows read `text-embedding-3-small` / `1536`. Proven *meaningful* rather than merely present: relabelling 3 rows to `ada-002` made the predicate select exactly those 3, and the backfill restored the label. |

## Verification

The plan's `<verification>` block, all re-run at close:

- `npm test` — **PASS**: `tsc --noEmit` clean, **69 tests, 0 failures** (also re-run after the loader fix)
- `npm run embed:backfill -- --dry` — **0 chunks needing embedding**
- `git status --porcelain supabase/migrations/` — **empty**; no migration added
- `grep -rn "upsert" lib/rag/store/chunks.ts` — **0 matches**
- `grep -rn "process.env.OPENAI_API_KEY" lib/ app/ scripts/` — **exactly one match**, `lib/rag/embed/client.ts:22`. *Note: the plan's looser `grep -rn "OPENAI_API_KEY"` now returns 4, matching the Bulgarian copy in `messages.ts` and the required-env assertion list in `embed-backfill.mjs` that the plan itself prescribed. The one-reader invariant is the precise form.*
- `grep -rn "embeddings.create" lib/ app/ scripts/` — **exactly one call site**, `lib/rag/embed/index.ts:30`

Task-level acceptance criteria:

- `grep -c "eq('tenant_id', tenantId)" lib/rag/store/chunks.ts` — **11** (required: ≥ 8)
- `JSON.stringify(r.embedding)`, `embedding_model: EMBEDDING_MODEL`, `embedding_dims: EMBEDDING_DIMS`, and the three-arm predicate — all present
- No projection selects `embedding` into the application
- All five functions exported from `lib/rag/index.ts`
- `embedTexts` at `process.ts:114`, between `replaceChunks` (:91) and `markReady` (:126)
- `maxDuration = 300` and `runtime = 'nodejs'` unchanged in the process route
- `node --import ./tests/ts-resolve.mjs --experimental-strip-types -e "import('./lib/rag/store/chunks.ts')…"` prints all seven store exports with no `server-only` throw

## Success Criteria

| # | Criterion | Status |
| --- | --- | --- |
| 1 | Reprocessing produces chunks that all carry vectors; `ready` only afterwards | **PASS** — 55 chunks, `embeddedCount: 55`, `status: ready` |
| 2 | An embedding failure leaves the document `failed` with a Bulgarian message | **PASS by construction** — the step is inside the try; `embedTexts` throws `RagError('EMBEDDING', MESSAGES.embeddingFailed)`. *Not fault-injected in this plan.* |
| 3 | `embedding_model` / `embedding_dims` written explicitly on every vector write | **PASS** |
| 4 | prilojenie-6's 55 chunks embedded, count recorded | **PASS** — 55/55, recorded above |
| 5 | `npm run embed:backfill` is idempotent | **PASS** — second run embeds 0 |

## Known Stubs

None. No placeholder values, no hardcoded empty collections, no unwired components.

`MIN_SIMILARITY = 0.0` in `lib/rag/config.ts` remains a deliberate placeholder, but it is owned by plan 03-06 and untouched here.

## Next Phase Readiness

**Ready for plan 03-03** (retrieval / `/search`): the corpus is live and fully embedded, `listChunkHeadingPaths` is in place for the D-10 heading join that `match_chunks` cannot supply, and `countEmbeddedChunks` is ready for the D-13 status line. Plan 03-03 will be the first thing to actually exercise `chunks_embedding_hnsw_idx`.

**Carried concerns:**

1. **The corpus is not durable.** It exists because this plan rebuilt it. `smoke-process.mjs` deletes what it creates, so running the smoke suite will not remove *this* document (different id) — but nothing guarantees the corpus survives. If plans 03-03+ find an empty database again, re-seed from `tests/fixtures/prilojenie-6.pdf`.
2. **The two deferred documents remain outstanding** (real-size English, niche Bulgarian accounting), unchanged by this plan. Deadline is still 03-05. See `deferred-items.md`.
3. **Success Criterion 2 was reasoned, not fault-injected.** The catch path is the same one Phase 2 proved with `downloadObject` failures, so confidence is high, but no embedding failure was actually forced.

## Self-Check: PASSED

Both created files verified present on disk (`scripts/embed-backfill.mjs`, `tests/server-only-stub.mjs`); all four commits verified in `git log`.

---
*Phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate*
*Completed: 2026-08-19*

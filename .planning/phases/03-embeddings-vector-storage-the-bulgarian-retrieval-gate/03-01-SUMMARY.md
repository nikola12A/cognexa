---
phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
plan: 01
subsystem: api
tags: [openai, embeddings, text-embedding-3-small, batching, tokens, cl100k_base, server-only, tdd, bulgarian]

# Dependency graph
requires:
  - phase: 02-text-extraction-chunking
    provides: "countTokens (cl100k_base singleton), normalizeExtractedText, the chunk record shape carrying heading_path + content"
  - phase: 01-foundation-upload-full-schema
    provides: "lib/rag/config.ts, lib/rag/errors.ts (RagError + STATUS_BY_CODE), lib/rag/messages.ts, lib/rag/store/client.ts (the server-only lazy-singleton pattern), lib/rag/index.ts barrel"
provides:
  - "openai@7.4.0 as a pinned runtime dependency — the only new one Phase 3 adds"
  - "OPENAI_API_KEY documented in .env.example, live in .env.local, and live on Vercel for Production AND Preview"
  - "18 Phase 3 constants in lib/rag/config.ts — embedding budgets, retrieval defaults, the /search sliders, and the gate thresholds (D-12: no call site inlines any of them)"
  - "RagErrorCode.EMBEDDING -> HTTP 502, distinguishable from EXTRACTION -> 422"
  - "Four Bulgarian message strings: embeddingFailed, embeddingKeyMissing, embeddingChunkTooLarge, searchEmptyQuery"
  - "composeEmbedText — the D-05 heading_path + content composition, pure and unit-tested"
  - "planBatches — the token-budgeted batch planner returning INDICES, pure and unit-tested with no API key"
  - "embedTexts — the single OpenAI embeddings call site in the codebase, mapping results by item.index"
  - "embedQuery — the D-07 heading-free, normalize-first query embedding"
affects: [03-02-embedding-writeback, 03-03-retrieval-search, 03-05-eval-fixtures, 03-06-exit-gate, phase-04-chat]

# Tech tracking
tech-stack:
  added: ["openai@7.4.0"]
  patterns:
    - "The pure/server-only split inside a module directory is load-bearing, not stylistic: `server-only` throws under plain Node, so any file that transitively imports it is untestable by `node --test`. compose.ts and batch.ts stay clean; client.ts, index.ts and query.ts carry the import."
    - "Embedding results are mapped by the API's own `item.index` into a pre-sized output array, never by array position — a positional pairing would hand every chunk someone else's vector with no error anywhere."
    - "Retry/backoff is delegated entirely to the OpenAI SDK (maxRetries), which already honours Retry-After; no hand-rolled loop."
    - "The batch budget is TOKENS first, input count second — the binding API limit is 300k tokens per request, not the memorable 2048-input cap."

key-files:
  created:
    - lib/rag/embed/compose.ts
    - lib/rag/embed/batch.ts
    - lib/rag/embed/client.ts
    - lib/rag/embed/index.ts
    - lib/rag/embed/query.ts
    - tests/embed.test.mjs
    - .planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/deferred-items.md
  modified:
    - package.json
    - package-lock.json
    - .env.example
    - lib/rag/config.ts
    - lib/rag/errors.ts
    - lib/rag/messages.ts
    - lib/rag/index.ts

key-decisions:
  - "The user deferred both prerequisite documents (`отлагам 3 и 4`). Success Criterion 3 (cross-lingual, LANG-03) and the D-19b second gate run are therefore explicitly OPEN, not met — recorded in STATE.md Blockers and in the phase deferred-items.md, not just here."
  - "EMB-01 and EMB-03 are NOT marked complete by this plan. It builds the embedding primitives but writes no vector to any row; nothing is observable until plan 03-02's write-back. Same call the project already made for EXT-04/EXT-06/CHUNK-01/CHUNK-03 after plan 02-01."
  - "MIN_SIMILARITY ships at the placeholder 0.0 on purpose — plan 03-06 writes the calibrated number from 03-RESULTS.md. Importing a threshold from pre-2024 advice would be wrong by ~2x, since text-embedding-3-* similarities run at roughly half of ada-002's."
  - "EMBEDDING is a new error code rather than a reuse of EXTRACTION, because 422 tells the user their file is unreadable when the real fault is that OpenAI is down. 502 like STORAGE: a failing upstream."

patterns-established:
  - "Pattern: one external provider, one call site. `grep -rn 'process.env.OPENAI_API_KEY' lib/ app/ scripts/` and `grep -rn 'embeddings.create' lib/ app/` must each return exactly one match — both are standing verification lines, not one-off checks."
  - "Pattern: the OpenAI client singleton is LAZY, mirroring lib/rag/store/client.ts. Eager module-level construction would make a missing key crash routes that never embed anything."

requirements-completed: []

# Metrics
duration: 14min
completed: 2026-08-19
---

# Phase 3 Plan 01: Embedding Foundation Summary

**`openai@7.4.0` plus `lib/rag/embed/` — the codebase's single OpenAI call site, with a pure token-budgeted batcher and D-05 composer unit-tested at zero API cost, and 18 Phase 3 constants centralised ahead of the retrieval work.**

## Performance

- **Duration:** ~14 min wall clock (~2 min of code across the three commits; the remainder was the Task 3 human gate)
- **Started:** 2026-08-19T16:09:00Z
- **Completed:** 2026-08-19T17:26:00Z (spanning the human gate and a continuation agent)
- **Tasks:** 3 of 3
- **Files modified:** 13 (7 created, 6 modified — excluding planning docs)

## Accomplishments

- **`lib/rag/embed/` is the only place in the product that talks to OpenAI.** Verified by grep, not by convention: exactly one read of `process.env.OPENAI_API_KEY` (`client.ts:22`) and exactly one `embeddings.create` (`index.ts:30`).
- **The mispaired-corpus failure is designed out.** `embedTexts` asserts the response length matches the batch, asserts every vector's dimensionality, maps by `item.index` into a pre-sized array, and finally rejects any hole in the result. This is the one Phase 3 failure with no symptom: a corpus where every chunk carries a foreign vector reads *exactly* like "the embedding model is bad at Bulgarian" at the exit gate.
- **The two pieces most likely to be wrong are pure and tested with no API key.** `planBatches` and `composeEmbedText` are free of `server-only`, so `node --test` imports the real `.ts` source. 69 tests pass, `tsc --noEmit` clean.
- **Token-budgeted batching, not input-count batching.** The binding OpenAI limit is 300k tokens per request; 2048 inputs at 800 tokens would be 1.6M and a hard 400. Batches cap at 100k tokens / 96 inputs — 3x and 20x headroom respectively.
- **The `OPENAI_API_KEY` is live in both environments** the phase needs (local and Vercel Production + Preview), confirmed by the user.

## Task Commits

1. **Task 1: Dependency, environment, constants, error code and Bulgarian copy** — `0dab333` (feat)
2. **Task 2 (RED): failing tests for `composeEmbedText` and `planBatches`** — `8c44ff1` (test)
3. **Task 2 (GREEN): `lib/rag/embed/` — the only OpenAI call site** — `a611b37` (feat)
4. **Task 3: prerequisite gate** — no code commit; a blocking human gate, closed by the user's reply (recorded below)

## Files Created/Modified

- `lib/rag/embed/compose.ts` — `composeEmbedText`: `heading_path` + `\n\n` + `content` (D-05). Pure. `chunks.content` is never modified (D-06) — only the string handed to OpenAI.
- `lib/rag/embed/batch.ts` — `planBatches`: returns arrays of **indices**, budgeted by tokens then count. Throws `RagError('EMBEDDING', …)` on any input over 8,000 tokens rather than letting the API silently truncate at 8192 (D-08). Pure.
- `lib/rag/embed/client.ts` — the lazy `OpenAI` singleton, `import 'server-only'`, the only reader of `OPENAI_API_KEY`.
- `lib/rag/embed/index.ts` — `embedTexts`: N texts in, N positionally-aligned vectors out, `dimensions: EMBEDDING_DIMS` explicit so the D-21 model-swap escape hatch changes one constant.
- `lib/rag/embed/query.ts` — `embedQuery`: normalises through the *same* `normalizeExtractedText` the corpus passed through (D-07), sends no heading prefix, rejects an empty query as `VALIDATION`.
- `tests/embed.test.mjs` — covers every case in the plan's `<behavior>` block; imports nothing that pulls in `server-only`.
- `lib/rag/config.ts` — +18 constants with the reasoning preserved in comments.
- `lib/rag/errors.ts` — `EMBEDDING` in the union and `EMBEDDING: 502` in `STATUS_BY_CODE`.
- `lib/rag/messages.ts` — four Bulgarian strings, each naming the cause and the next step.
- `lib/rag/index.ts` — barrel: pure helpers in the safe region, `embedTexts`/`embedQuery` in the server-only region.
- `.env.example` — `OPENAI_API_KEY=` with the never-`NEXT_PUBLIC_` warning.
- `package.json` / `package-lock.json` — `"openai": "7.4.0"`, exact pin matching the existing style.

## Decisions Made

- **`EMBEDDING` is a new error code, not a reuse of `EXTRACTION`.** 422 tells the user their document is unreadable; when OpenAI is down that is a lie about their file. 502, like `STORAGE`: a failing upstream dependency.
- **Retry is the SDK's, not ours.** `maxRetries: 4` (the SDK default is 2). It already retries 408/409/429/5xx and connection errors with exponential backoff *and honours `Retry-After`*; a hand-rolled loop that ignores `Retry-After` gets rate-limited harder. `timeout: 60s` because the SDK default of 10 minutes is far too slow to fail.
- **`MIN_SIMILARITY` ships at `0.0`.** It is a placeholder that plan 03-06 overwrites with the calibrated value from `03-RESULTS.md`. Deliberately not seeded from published advice: `text-embedding-3-*` similarities run at roughly **half** of ada-002's (~0.43 vs ~0.85), so pre-2024 numbers (0.7–0.8) are wrong by about 2x and would produce a refusal gate that refuses everything.
- **`requirements-completed` is empty. `EMB-01` and `EMB-03` are left Pending.** This plan builds the machinery to embed at 1536 dims and record the model, but no chunk row is touched and no vector is written — that is plan 03-02. Marking them here would make the requirements table claim behaviour that cannot be observed. This matches the precedent already set in phase 2, where `EXT-04`/`EXT-06`/`CHUNK-01`/`CHUNK-03` were held open after plan 02-01 for the same reason.

## Task 3 — the prerequisite gate, and what the user deferred

The gate asked for four things. **The user's reply, verbatim, across three messages:**

> `key-local: yes`

> `key-vercel: yes`

> `отлагам 3 и 4`

(Bulgarian: *"I am deferring 3 and 4."*)

### Confirmed

1. **`key-local: yes`** — a live `OPENAI_API_KEY` in `.env.local`. Corroborated during execution *without printing, logging or committing the value*: the line is present, 164 characters, `sk-`-prefixed, and matches no placeholder pattern.
2. **`key-vercel: yes`** — `OPENAI_API_KEY` set on the Vercel `cognexa` project for **both** Production and Preview, and not under a `NEXT_PUBLIC_` name.

### Deferred, and what that leaves open

The user was told what each deferral costs and accepted it. Both deferrals are final for this plan.

| Deferred item | What it holds OPEN | Required by |
| --- | --- | --- |
| **3. A real-size ENGLISH document** (10+ pages, digital, 40+ chunks) | **Phase 3 Success Criterion 3 — cross-lingual retrieval, both directions (`LANG-03`).** The only English fixture is `tests/fixtures/sample-en.md`, which yields **exactly one chunk**; with a single candidate the correct answer is rank 1 by definition, so the measurement is arithmetically guaranteed and carries no information. | Plan **03-05** (`eval-crosslingual-bg-en.json`, `eval-crosslingual-en-bg.json`), scored in **03-06** |
| **4. A niche Bulgarian (accounting) document** | **The D-19b second gate run.** D-19 specifies two runs on purpose — `prilojenie-6` for the fast loop, a real niche document before the phase closes — because *whether the number holds across genres is itself the evidence*. One run on parliamentary legal prose measures parliamentary legal prose. | Plan **03-05** (`eval-bg-niche.json`), scored in **03-06** |

**Not blocked by the deferral:** plans **03-02**, **03-03** and **03-04**. All three run against `prilojenie-6.pdf`, which is already processed and in the database.

**The deadline is plan 03-05**, where the fixtures are authored and both documents become genuinely required. Supplying either one earlier costs nothing: phase 2's pipeline processes an upload to `ready` with `embedding = NULL`, and plan 03-02's backfill fills the vectors afterwards.

If 03-05 is reached without them, plan 03-05 already prescribes the honest fallback — write the fixture with a `"_blocked": "awaiting the niche document (D-19b, plan 03-01 Task 3)"` key and say so loudly, rather than scoring the four available fixtures and calling the gate passed.

Also recorded in `.planning/STATE.md` (Blockers/Concerns) and `deferred-items.md` in this phase directory, so it surfaces in `/gsd:progress` rather than being buried here.

## Deviations from Plan

None — plan executed exactly as written. No auto-fixes were needed; no architectural questions arose.

## Issues Encountered

None. The one structural constraint the plan called out in advance — that `server-only` throws under plain Node, so the pure modules must not import it even transitively — was designed for up front and did not bite.

## Verification

The plan's `<verification>` block, all re-run at close:

- `npm test` — **PASS**: `tsc --noEmit` clean, **69 tests, 0 failures**
- `grep -rn "process.env.OPENAI_API_KEY" lib/ app/ scripts/` — **exactly one match**, `lib/rag/embed/client.ts:22`
- `grep -rn "embeddings.create" lib/ app/ scripts/` — **exactly one call site**, `lib/rag/embed/index.ts:30` (the second hit at `:40` is the error log string)
- `git status --porcelain supabase/migrations/` — **empty**; no migration was added
- `.env.example` — contains `OPENAI_API_KEY=` (1 match), contains `NEXT_PUBLIC_OPENAI` (**0** matches)

## Success Criteria

| # | Criterion | Status |
| --- | --- | --- |
| 1 | `openai@7.4.0` pinned, the only new runtime dependency | PASS |
| 2 | All 18 Phase 3 constants in `config.ts`; no call site inlines any | PASS |
| 3 | `RagError('EMBEDDING', …)` -> HTTP 502 with Bulgarian copy | PASS |
| 4 | `composeEmbedText` and `planBatches` pure and unit-tested with no API key | PASS |
| 5 | `embedTexts` asserts count, dimensions, and maps by `index` | PASS |
| 6 | `embedQuery` normalises and sends no heading prefix | PASS |
| 7 | User confirmed the Vercel key **and named both prerequisite documents** | **PARTIAL** — key confirmed for Production and Preview; **both documents deferred by the user** (see above) |

## User Setup Required

Completed during Task 3: `OPENAI_API_KEY` is set in `.env.local` and in the Vercel `cognexa` project for Production and Preview.

Outstanding, deferred by the user, due before plan **03-05**:
- A real-size English document (10+ pages, digital, 40+ chunks) — path or upload
- A niche Bulgarian accounting document — path or upload

## Next Phase Readiness

**Ready for plan 03-02** (wave 2): `embedTexts` and `composeEmbedText` are exported from the `lib/rag` barrel and are exactly what the inline embedding step and `npm run embed:backfill` consume. `EMBED_WRITE_CONCURRENCY`, `EMBED_BACKFILL_PAGE_SIZE` and `EMBED_HEADING_SEPARATOR` are already in `config.ts` waiting for it.

**Ready for plan 03-03**: `embedQuery`, `SEARCH_DEFAULT_TOP_K`, `SEARCH_MIN_TOP_K`, `SEARCH_MAX_TOP_K`, `SEARCH_MAX_QUERY_CHARS` and the three slider constants are in place, along with `MIN_SIMILARITY` at its placeholder.

**Carried concern:** the two deferred documents. They do not block 03-02, 03-03 or 03-04, but plan **03-05 cannot author `eval-bg-niche.json` or either cross-lingual fixture without them**, and plan 03-06's gate table has a row for each.

**Standing reminder for every subsequent plan in this phase:** the two greps above (`OPENAI_API_KEY`, `embeddings.create`) must keep returning exactly one match each. The moment a second appears, the "one seam to OpenAI" property is gone.

## Self-Check: PASSED

All seven created files verified present on disk; all three task commits verified in `git log`.

---
*Phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate*
*Completed: 2026-08-19*

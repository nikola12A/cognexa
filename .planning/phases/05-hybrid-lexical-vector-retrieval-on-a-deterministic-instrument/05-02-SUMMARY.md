---
phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
plan: 02
subsystem: testing
tags: [evaluation-harness, determinism, embeddings-cache, fingerprint, pgvector, rag]

# Dependency graph
requires:
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 01
    provides: eval/ at the repository root, the frozen 40 labelled questions, the tenant seam, the D-01 corpus rebuild
  - phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
    provides: eval-retrieval.mjs, the content_hash key, the 0.600 / 0.550 baselines
provides:
  - eval/cache/query-embeddings.json — 40 committed query vectors, the question side of the pipeline held still
  - npm run eval:freeze — the writer, and the one owner of the cache key formula
  - scripts/lib/fingerprint.mjs — corpusFingerprint (halts) and configStamp (records), deliberately separate
  - eval:retrieval --frozen / --repeat N --assert-identical / --expect-fingerprint / --write-fingerprint
  - RETRIEVAL_TIEBREAK — the declared secondary sort key, stamped into every results file
  - a runner that reports and no longer judges
affects: [05-03, 05-04, 05-05, 05-06, 05-07, 05-10, 05-15, HARN-04, HARN-05, HARN-06, HARN-07]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "One file owns a key formula and is imported by both its writer and its reader, so the two cannot drift"
    - "A stamp that HALTS and a stamp that RECORDS are separate functions in the same module, and the docblock says which is which and why"
    - "A measured value is read from the deployed object (pg_proc.proconfig), never re-declared as a constant in the tool that reports it"
    - "An identity assertion compares ranks and content hashes; never floats, never aggregates"

key-files:
  created:
    - eval/cache/query-embeddings.json
    - scripts/eval-freeze-queries.mjs
    - scripts/lib/fingerprint.mjs
    - tests/frozen-queries.test.mjs
  modified:
    - scripts/eval-retrieval.mjs
    - lib/rag/retrieve/index.ts
    - lib/rag/retrieve/types.ts
    - lib/rag/config.ts
    - eval/fixtures/eval-bg-prilojenie6.json
    - eval/fixtures/eval-bg-niche.json
    - package.json
    - .planning/phases/05-.../deferred-items.md

key-decisions:
  - "The fixtures are stamped with the DEFAULT tenant's fingerprint (6 documents / 144 chunks), not the eval tenant's rebuilt 4 / 138 — re-baselining before HARN-07 re-confirms the v1.0 numbers would have destroyed the comparison this phase exists to make"
  - "--write-fingerprint stamps expected_corpus_fingerprint_parts alongside the hex, because a hash alone cannot name the field that drifted and the plan required the halt to name it"
  - "The fixture writer preserves each file's own line endings — eval-bg-niche.json is CRLF, so a normalising write would have turned an 11-line stamp into a 177-line diff"
  - "loadFrozenVectors refuses a missing file, a foreign model, foreign dimensions and a short vector — every one of those would otherwise report itself downstream as an ordinary cache miss"
  - "hnswEfSearch is read from pg_proc.proconfig on every run rather than written into the stamp as a constant"

patterns-established:
  - "A frozen artefact is proved frozen by breaking the live path: the baseline was reproduced with a deliberately invalid OPENAI_API_KEY"
  - "The runner reports; the plan judges — no measurement tool in this repo renders a gate verdict or recommends a remedy"

requirements-completed: [HARN-01, HARN-02, HARN-03]

# Metrics
duration: 12min
completed: 2026-08-30
---

# Phase 5 Plan 02: The Reproducible Instrument Summary

**The 40 gate questions now carry committed vectors, a run refuses to score against a corpus it was not written for and names the field that moved, three consecutive runs of both fixtures are bit-identical on ranks and content hashes, and the runner stopped rendering verdicts.**

## Performance

- **Duration:** 12 min
- **Started:** 2026-08-30T17:15:00Z
- **Completed:** 2026-08-30T17:27:00Z
- **Tasks:** 3 of 3
- **Files modified:** 12 (4 created, 8 edited)

## Accomplishments

- **The single most important measurement of this plan: the frozen vectors reproduce the v1.0 baselines exactly.** `recall@5 = 0.600 / recall@1 = 0.200 / MRR = 0.337` on `eval-bg-prilojenie6` and `0.550 / 0.200 / 0.348` on `eval-bg-niche` — the shipped `-small` numbers, digit for digit. The cache is therefore a faithful stand-in for the live embed, not a new measurement wearing the old one's name.
- **HARN-01 closed with `identical: 3/3 runs, 20/20 questions` on both fixtures.** The comparison key is `id|rank|ordered content hashes` and nothing else. Three runs reaching 12/20 by three different routes would fail it, and last-bit float drift cannot.
- **HARN-02 closed, and proved by breaking the live path.** A full scoring run with `OPENAI_API_KEY=sk-deliberately-invalid-…` and `--frozen` produced the exact baseline. If a single question had fallen through to a live embed the run would have died on a 401. Zero `[SEARCH] vector live` lines appear in a frozen run; every call logs which branch it took.
- **HARN-03 closed with its negative control run, not merely written.** `--expect-fingerprint deadbeefdeadbeef` exits 1, prints both hex values and dumps the corpus the database actually holds. A second, stronger control was run on a scratch fixture with drifted `parts`: the halt named `nChunks` and `chunkHashes` and printed was/now for each.
- **The runner stopped recommending a known-wrong fix.** It used to compare recall against the phase-3 threshold, exit non-zero, and print an instruction to swap the embedding model — an action v1.0 executed for real and reverted because it scored *worse* on Bulgarian at 6.5× the cost. That message is gone, the gate comparison is gone, and the non-zero exit is gone. `grep -rn "text-embedding-3-large" scripts/` now returns nothing.
- **`match_chunks` and `supabase/migrations/` are untouched**, as the ROADMAP's step-2 rule requires. `git diff df375ef..HEAD -- supabase/ lib/rag/store/` is empty.

## Task Commits

1. **Task 1 (RED): failing tests for the frozen cache** — `46e1d9d` (test)
2. **Task 1 (GREEN): the cache, the writer and the `searchChunks` bypass (HARN-02)** — `7caddfc` (feat)
3. **Task 2: the corpus fingerprint that halts and the config stamp that records (HARN-03)** — `3e4a1ba` (feat)
4. **Task 3: repeat-run identity and the declared tiebreak (HARN-01, HARN-04)** — `91f81b5` (feat)

## Files Created/Modified

- `eval/cache/query-embeddings.json` — 40 entries × 1536 dims, 1.2 MB, **48 lines** (one line per vector, full float precision)
- `scripts/eval-freeze-queries.mjs` (320 lines) — `npm run eval:freeze`; owns `frozenKey`, `loadFrozenVectors`, `resolveFrozenPairs`, `serialiseCache`
- `scripts/lib/fingerprint.mjs` (232 lines) — `openDatabase`, `corpusFingerprint`, `diffParts`, `configStamp`
- `tests/frozen-queries.test.mjs` — 11 tests; the suite is now 182 pass / 0 fail
- `scripts/eval-retrieval.mjs` — four new flags, the two stamps, the identity assertion, the diagnosis ladder; the verdict removed
- `lib/rag/retrieve/index.ts` — `opts.queryVector ?? (await embedQuery(opts.query))`, with the branch logged
- `lib/rag/retrieve/types.ts` — `SearchOptions.queryVector`, evaluation-only
- `lib/rag/config.ts` — `RETRIEVAL_TIEBREAK`, with its reason in its own docblock
- `eval/fixtures/eval-bg-{prilojenie6,niche}.json` — `expected_corpus_fingerprint` + `_parts`, 11 added lines each
- `package.json` — `eval:freeze`

## Decisions Made

1. **The fixtures are stamped with the DEFAULT tenant's corpus, not the eval tenant's.** 05-01 built and populated the eval tenant (4 documents / 138 chunks); the fixtures' `0.600` / `0.550` baselines were measured against the live corpus (6 documents / 144 chunks, fingerprint `474e2cc87853…`). Stamping the rebuilt corpus would have made every number in this plan a new measurement rather than a reproduction of the old one, and HARN-07's whole job is to re-confirm the old one first. Recorded in `deferred-items.md` for 05-06, together with the fact that `eval-retrieval.mjs` has no `--tenant` flag yet.
2. **The stamp carries `expected_corpus_fingerprint_parts` as well as the hex.** The plan's acceptance criterion requires the halt to name "the differing `parts` field", and a 64-character hash carries no field-level information. With the parts stored, a mismatch prints `differing fields: nChunks, chunkHashes` and a was/now for each; without them the run says so explicitly rather than guessing.
3. **`hnswEfSearch` is read from the deployed function's `proconfig` on every run.** A constant in the stamp would keep reporting 100 after somebody redeployed `match_chunks` without its `SET` clause — which loses recall silently and is precisely the drift the stamp exists to expose.
4. **The identity check does not compare `tookMs`, similarities or any aggregate.** Latency and floats move for reasons that have nothing to do with retrieval, and an assertion that fires on noise is one everybody learns to ignore.
5. **`EVAL_RECALL_AT_5_GATE = 0.8` was left in `config.ts` untouched and is now referenced by nothing in the runner.** Lowering it here would have pre-empted 05-04's declared search space and 05-15's verdict.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] A hex-only stamp cannot name what drifted**

- **Found during:** Task 2
- **Issue:** The plan stamps `expected_corpus_fingerprint` (a hash) into the fixture, and in the same task requires the halt message to name "the differing `parts` field". Those two cannot both be true: a sha256 of the canonical string is one-way, so with only the expected hex there is nothing to diff against.
- **Fix:** `--write-fingerprint` stamps `expected_corpus_fingerprint_parts` alongside the hex, and `diffParts()` names the fields that moved. When the expected side is a hex alone — which is exactly the `--expect-fingerprint` case — the message says so and prints the corpus as it now reads, instead of implying a comparison it did not make.
- **Files modified:** `scripts/lib/fingerprint.mjs`, `scripts/eval-retrieval.mjs`, both fixtures
- **Verification:** a scratch fixture with `nChunks` and `chunkHashes` altered halts with `differing fields: nChunks, chunkHashes` and was/now lines
- **Committed in:** `3e4a1ba`

**2. [Rule 1 - Bug] A normalising fixture writer would have rewritten 177 lines to add one key**

- **Found during:** Task 2
- **Issue:** `eval-bg-niche.json` is CRLF; `eval-bg-prilojenie6.json` is LF. A plain `JSON.stringify(fixture, null, 2)` write would have converted the first file wholesale, hiding an 11-line stamp inside a whole-file diff and destroying the readability of `git log -p` on a measurement fixture.
- **Fix:** `writeFixture()` detects the file's own line endings and preserves them. Measured: both fixtures show `12 +++++++++++-` in `git diff --stat`.
- **Files modified:** `scripts/eval-retrieval.mjs`
- **Committed in:** `3e4a1ba`

**3. [Rule 3 - Blocking] `SUPABASE_DB_URL` is now a required environment variable for the runner**

- **Found during:** Task 2
- **Issue:** The corpus fingerprint needs `string_agg` and `md5` over every chunk row. Through PostgREST that means shipping 144 rows to the client and folding them in JavaScript — a second, divergent implementation of the hash. The direct connection was already the pattern (`retrieval-verify.mjs`, `db-verify.mjs --remote`), but `eval-retrieval.mjs` did not need it before.
- **Fix:** Added to `REQUIRED_ENV` with the reason in a comment, and `openDatabase()` copies retrieval-verify's `max: 1` pool with the load-bearing comment intact. The pool is closed in a `.finally()`, because it holds the event loop open and a run that forgot would hang after printing a perfectly good result.
- **Files modified:** `scripts/eval-retrieval.mjs`, `scripts/lib/fingerprint.mjs`
- **Committed in:** `3e4a1ba`

**4. [Rule 2 - Missing critical functionality] `resolveFrozenPairs` was not in the plan's export list**

- **Found during:** Task 1
- **Issue:** The plan specifies `loadFrozenVectors` and `frozenKey` and then requires the runner to resolve every key *before the loop starts* and stop with a named error listing the missing ids. Leaving that logic inline in the runner would have made the plan's own behaviour bullet ("a cache miss throws a named error; it never falls back to a live embed") untestable without a database.
- **Fix:** A third export, `resolveFrozenPairs(cache, pairs)`, throwing `FrozenCacheMissError`. Two of the eleven unit tests drive it directly.
- **Files modified:** `scripts/eval-freeze-queries.mjs`
- **Committed in:** `7caddfc`

---

**Total deviations:** 4 auto-fixed (2× Rule 2 missing functionality, 1× Rule 1 correctness, 1× Rule 3 blocking)
**Impact on plan:** No scope creep. Deviations 1 and 4 are the plan's own acceptance criteria made reachable; 2 and 3 are consequences of touching real files and a real database. Every stated acceptance criterion is met as written, with one deliberate addition (`expected_corpus_fingerprint_parts`) and no criterion weakened.

## Issues Encountered

**The plan's Task 1 grep trap fired, and the warning in the plan is why it did not cost anything.** `scripts/eval-freeze-queries.mjs` had to explain, in a docblock, that it must never force the process down — while `grep -c "process.exit(" scripts/eval-freeze-queries.mjs` must return 0. This is occurrence fifteen-plus of the project's most reliable planning defect, it was anticipated in the plan text, and the wording ("forcing the process down is banned here") was chosen at authoring time rather than discovered at verification. `scripts/lib/fingerprint.mjs` carries the same construction for the same reason. **Neither grep was weakened.**

**The first negative-control attempt was vacuous and had to be redone.** Deleting "an entry" from a scratch copy of the cache removed one belonging to the *niche* fixture, so the prilojenie-6 run still reported `frozen: 20/20` and exited 0 — a clean pass that proved nothing. The control was re-run by computing `frozenKey(pairs[0].question)` and deleting exactly that line; it then exited 1 and named `p6-01 (2a98b6de20f6…)`. Recorded because a negative control that passes for the wrong reason is worse than none.

**The default tenant holds six documents, not the four the frozen corpus declares.** `headings-bg.docx` and `Terms of Service Template (PDF).pdf` are in it. This is visible in the fingerprint's `docs` part and is exactly the kind of thing the fingerprint exists to make visible; it is deferred to 05-06, not fixed here.

## Known Stubs

None. Every artefact was executed against the hosted project: the freeze wrote 40 real vectors, the fingerprint was computed six times against the live database, both fixtures were run three times each, and both negative controls exited non-zero for the reason claimed.

## Requirement state (P7) — confirmed, not assumed

- **HARN-01 — CLOSED.** `identical: 3/3 runs, 20/20 questions` on both fixtures, compared on ranks and `content_hash` values.
- **HARN-02 — CLOSED.** 40 vectors committed; a miss is a hard failure; the branch is logged per call; the baseline reproduces with the live embed path deliberately broken.
- **HARN-03 — CLOSED.** A fingerprint mismatch halts before scoring, fires under `--preflight-only`, and names the differing field when the fixture carries parts.
- **HARN-04 — PENDING, on purpose.** The key is declared, documented with its reason and stamped into every results file, but **no SQL ordering site applies it and none can until the fusion function exists.** The requirement's own wording is "threaded through fusion", so ticking it now would be false. It closes in 05-10, where the fusion function must apply it at **three** sites — the inner `ORDER BY … LIMIT depth`, the `row_number() OVER (ORDER BY …)`, and the final `ORDER BY fused_score DESC` — because `Σ 1/(k+rank)` produces genuine exact ties constantly. This is the tenth instance of the project's primitives-then-observability precedent.
- **HARN-07 — still open.** Both v1.0 numbers were reproduced here incidentally, on the *default* tenant, as evidence that the cache is faithful. That is not the same act as re-confirming the baseline on the declared instrument and committing a baseline file, which 05-06 owns.

## Next Phase Readiness

**Ready for 05-03.** The instrument holds still: the query side is a committed constant, the corpus side refuses to move without saying so, and a run that disagrees with itself now fails loudly with a diagnosis ladder instead of being explained away.

**One decision 05-06 must make, now recorded in two places:** which tenant the baseline is measured on. Pointing a run at `EVAL_TENANT_ID` will trip the fingerprint gate — correctly — and both fixtures will need `--write-fingerprint` and a re-measured baseline. That is a re-baseline event, and the runner says so in the halt message.

**Untouched, as required:** `supabase/migrations/`, `match_chunks`, `lib/rag/store/`. `git diff df375ef..HEAD -- supabase/ lib/rag/store/` is empty.

## Self-Check: PASSED

All four created files exist on disk; all four task commits (`46e1d9d`, `7caddfc`, `3e4a1ba`, `91f81b5`) are in `git log`.

Measured, not asserted:

- `npm run typecheck` — exits 0
- `npm test` — 182 pass / 0 fail
- `npm run eval:retrieval -- eval/fixtures/eval-bg-prilojenie6.json --frozen eval/cache/query-embeddings.json --repeat 3 --assert-identical` — exit 0, `identical: 3/3 runs, 20/20 questions`
- the same on `eval-bg-niche.json` — exit 0, `identical: 3/3 runs, 20/20 questions`
- `npm run eval:retrieval -- eval/fixtures/eval-bg-prilojenie6.json --preflight-only --expect-fingerprint deadbeefdeadbeef` — exit 1, both hex values printed **(the HARN-03 negative control, run)**
- a `--frozen` cache with `p6-01` removed — exit 1, names `p6-01`
- `--json` output carries `corpusFingerprint`, `configStamp`, `repeat: 3`, `identical: true`, `configStamp.hnswEfSearch === 100`, `configStamp.retrievalTiebreak === "document_id, chunk_index"`
- `wc -l eval/cache/query-embeddings.json` — 48
- `grep -rn "text-embedding-3-large" scripts/` — nothing
- `grep -c "EVAL_RECALL_AT_5_GATE" scripts/eval-retrieval.mjs` — 0
- `grep -c "process.exit(" scripts/eval-freeze-queries.mjs scripts/lib/fingerprint.mjs` — 0 and 0
- `git diff df375ef..HEAD --stat -- supabase/ lib/rag/store/` — empty

---
*Phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument*
*Completed: 2026-08-30*

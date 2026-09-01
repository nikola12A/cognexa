---
phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
plan: 10
subsystem: retrieval
tags: [rrf, fusion, migration, tiebreak, determinism, full-outer-join, regression, hub-chunks]

# Dependency graph
requires:
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 09
    provides: "the settled mechanism (ts_rank_cd), N=6, bitmask 33, arm depth 60, and the 0.625 ceiling this plan builds under"
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 08
    provides: "the retrieval boundary test, whose RPC pattern already covered the new name"
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 07
    provides: "content_norm, content_tsv and the GIN index the lexical arm reads"
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 06
    provides: "the accepted baseline (23/40) and HARN-04's two evidenced halves"
provides:
  - "supabase/migrations/0003_hybrid_search.sql — search_chunks_hybrid, pushed; match_chunks DROPPED"
  - "FUSE-02: both arms' ranks and scores returned as columns, so attribution needs no second query"
  - "lib/rag/retrieve/rrf.ts + tests/rrf.test.mjs — a pure reference pinned to a REAL recorded RPC result"
  - "tests/fixtures/rrf-rpc-result.json — 20 rows captured live through PostgREST"
  - "HARN-04 CLOSED: the tiebreak at three SQL ordering sites, identical 3/3 on both fixtures"
  - "eval/baselines/fused-p6.json, fused-nap.json — the first fused measurement, committed in full"
  - "MEASURED: the fusion is a REGRESSION — 15/40 against 23/40, b=0, c=8"
  - "MEASURED: across all 40 questions, ZERO lexical-only rows reach the top 5"
  - "MEASURED: at k=60 with both depths 60, a both-arms row at rank 60/60 out-scores a single-arm row at rank 1"
  - "the pgvector-must-be-loaded trap that makes hnsw.ef_search unsettable for a non-superuser"
affects: [05-11, 05-12, 05-13, 05-14, 05-15, FUSE-06, FUSE-08, FUSE-09, SCOPE-06]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A rename plus a drop turns a weak schema assertion (exactly one X) into a strong one (zero X AND exactly one Y)"
    - "A second implementation of a formula is only safe when a test pins it to the first on real recorded data"
    - "A unit test can measure the property that later explains an integration result — behaviour 3 predicted the regression before it was run"
    - "A floor that must not truncate a candidate list moves to the fused output, and never applies to a row from the arm it cannot measure"

key-files:
  created:
    - supabase/migrations/0003_hybrid_search.sql
    - lib/rag/retrieve/rrf.ts
    - tests/rrf.test.mjs
    - tests/fixtures/rrf-rpc-result.json
    - eval/baselines/fused-p6.json
    - eval/baselines/fused-nap.json
  modified:
    - lib/rag/retrieve/index.ts
    - lib/rag/retrieve/types.ts
    - lib/rag/store/client.ts
    - lib/rag/store/chunks.ts
    - lib/rag/config.ts
    - lib/rag/index.ts
    - lib/rag/chat/types.ts
    - lib/rag/process.ts
    - lib/database.types.ts
    - components/search/SearchPanel.tsx
    - components/chat/Composer.tsx
    - components/chat/RefusalCard.tsx
    - scripts/gen-types.mjs
    - scripts/eval-retrieval.mjs
    - scripts/lib/fingerprint.mjs
    - tests/schema.test.sql
    - tests/citations.test.mjs
    - tests/rag-boundary.test.mjs
    - .gitignore
    - .planning/phases/05-.../deferred-items.md

key-decisions:
  - "The regression was REPORTED, not tuned away — every knob that could change it (rrf_k, arm weights, arm depths) is FIXED by 05-SEARCH-SPACE.md, and turning one after seeing the number is exactly the post-hoc move that file exists to prevent"
  - "The similarity floor moved from inside the SQL to the fused output, and a lexical-only row is exempt from it — a vector floor cannot judge a row the vector arm never scored"
  - "similarity became nullable rather than coerced to 0 — 0 reads as 'maximally dissimilar', which is the opposite of 'not measured'"
  - "tests/schema.test.sql now asserts ZERO match_chunks AND exactly one search_chunks_hybrid, which a re-added overload could not satisfy"
  - "No row was appended to gate-runs.md, per the plan's explicit instruction; the tension with 'a gate run that is not logged did not happen' is recorded for 05-13 rather than resolved here"

patterns-established:
  - "A migration that pins a GUC from an extension must load that extension's library first; naming its type in a signature does not"

requirements-completed: [FUSE-01, FUSE-02, FUSE-03, FUSE-07, HARN-04]

# Metrics
duration: ~40min
completed: 2026-09-01
---

# Phase 5 Plan 10: RRF Fusion in SQL Summary

**One SQL function now fuses both arms with reciprocal rank fusion, returns every per-arm rank and score as a column, applies the declared tiebreak at three ordering sites and reproduces bit-identically across three runs — and the first measurement of that function is a REGRESSION: 15/40 against the accepted 23/40 baseline, `b = 0`, `c = 8`, not one question recovered.**

## The sentence this plan is obliged to put first

**Fusion did not help. It hurt, and the amount is eight questions.**

| | prilojenie-6 | НАП | combined |
|---|---|---|---|
| baseline (05-06, accepted) | 0.600 (12/20) | 0.550 (11/20) | **0.575 (23/40)** |
| fused, this plan | 0.350 (7/20) | 0.400 (8/20) | **0.375 (15/40)** |
| `b` (miss → hit) | **0** | **0** | **0** |
| `c` (hit → miss) | **5** | **3** | **8** |
| exact two-sided McNemar | p = 0.0625 | p = 0.2500 | — |
| mid-p | 0.0313 | 0.1250 | — |

The lost questions, by name: **`p6-02`, `p6-03`, `p6-10`, `p6-12`, `p6-16`, `n01`, `n17`, `n19`.**
`eval:compare` printed **SUBGROUP REGRESSION** on both fixtures — concrete lost 3 and 3, and each
document lost 5 and 3, against a clause that permits at most one.

**Not a single question moved miss → hit.** `b = 0` on both fixtures. The lexical arm's two genuine
wins were not recovered: `n02` fused to **rank 6**, one place outside the cutoff, and `n18` to
**rank 11**.

This is the `c`-not-`b` warning, carried since 05-06 and repeated in 05-09 § 8, firing at full
strength. It was written down before the fusion existed, and the fusion produced exactly it.

## Why, measured rather than guessed — and a unit test predicted it

`fuseRrf`'s third behaviour test is not decoration. At `k = 60` with **both arm depths at 60**:

```
a row in BOTH arms at the WORST ranks (60, 60)   2/120 = 0.0166667
a row in ONE arm at the BEST rank    (1,  —)     1/61  = 0.0163934
```

**Agreement between the arms dominates depth within an arm, across the entire declared search
space.** A chunk both arms merely *noticed* out-scores a chunk one arm ranked first. Two consequences,
both now measured on the real 40:

- **Zero lexical-only rows reach the top 5. Not one, across all forty questions.** Of the 200 top-5
  slots, 127 are two-arm rows and 73 are vector-only (from the 9 questions where the lexical arm
  returns nothing at all). The lexical-only column is empty.
- **The double hub compounded, exactly as 05-09 warned.** On the НАП fixture `#29` went from 0 to 6
  top-5 slots and `#30` from 0 to 5, while `#35` fell from 7 to 0 and `#31` from 6 to 0. On
  `prilojenie-6`, `#31` went 0 → 4 and `#45` 0 → 3 while `#49` fell 5 → 0. The hub problem did not
  average away; it moved to a different set of hubs.

`n18` is the clean illustration. Its gold chunk is **lexical rank 1 and vector rank 40** — so at arm
depth 60 it *is* in both arms — and it fuses to `1/61 + 1/100 = 0.026393`, which the recorded
`goldFusedScore` matches to the digit. Nineteen two-arm rows scored above it. 05-09's statement
that "the vector arm does not retrieve `n18` at any depth" was true at the **reporting** depth of 20;
at the arm depth of 60 it sits at rank 40, and that is the depth fusion sees.

**The 0.625 complementarity ceiling is an upper bound that RRF does not approach.** It assumed a
fusion that takes the *union* of the two arms' top fives. The realised fusion is 0.375 — below the
baseline, not merely below the ceiling. That gap is the finding.

## What was NOT done about it, and why that is the correct action

**Nothing was tuned.** `rrf_k` is FIXED at 60, arm weights are FIXED at 1:1, arm depths are FIXED at
60/60, the bitmask is FIXED at 33 and `N` is FIXED at 6 — all by `05-SEARCH-SPACE.md`, written at
step 2 before any retrieval code existed, which "fixes by omission anything it does not list" and
names arm weighting as "the single fastest way to inflate `m`". Turning any of them after seeing
15/40 would substitute a post-hoc criterion for a declared one, which is the exact move that file
exists to prevent. The number is reported; the knobs stayed where they were declared.

**The implementation was checked before the result was accepted as real**, because a regression this
size is also what a broken function looks like:

- the `zzzqqq` sanity call returns the pure vector ordering with every `lexical_rank` NULL (below)
- the TypeScript reference reproduces every SQL `fused_score` to within 1e-9 on a real RPC result
- `n18`'s fused score equals `1/61 + 1/100` by hand
- three repeat runs are bit-identical on both fixtures

The arithmetic is right. The outcome is a property of RRF at these declared parameters on this
corpus, not a defect.

## Performance

- **Duration:** ~40 min (first commit 21:19, last 21:30 local, plus verification)
- **Tasks:** 3 of 3
- **Files modified:** 26 (6 created, 20 edited)

## Task Commits

1. **Task 1: migration 0003 — the fusion function and the drop** — `89c3088` (feat)
2. **Task 2 RED: failing tests for the RRF reference** — `5f9e38a` (test)
3. **Task 2 GREEN: `fuseRrf` and the agreement test** — `a3405cc` (feat)
4. **Task 3: rewire `searchChunks`, repair the rename's blast radius** — `d957cfe` (feat)

## The `zzzqqq` sanity output, quoted as required

`search_chunks_hybrid(tenant, <a real chunk embedding>, array['zzzqqq'], 10)` — the lexical CTE is
empty, so the fused ordering must be byte-identical to pure vector search. It is, at all ten
positions:

| pos | doc #chunk | similarity | lexical_rank | semantic_rank | fused_score | pure-vector pos | same chunk |
|---|---|---|---|---|---|---|---|
| 1 | p516.pdf #0 | 1.000000 | **null** | 1 | 0.016393443 | 1 | **true** |
| 2 | p516.pdf #1 | 0.730255 | **null** | 2 | 0.016129032 | 2 | **true** |
| 3 | p516.pdf #9 | 0.695372 | **null** | 3 | 0.015873016 | 3 | **true** |
| 4 | p516.pdf #2 | 0.691276 | **null** | 4 | 0.015625000 | 4 | **true** |
| 5 | p516.pdf #11 | 0.681669 | **null** | 5 | 0.015384615 | 5 | **true** |
| 6 | p516.pdf #34 | 0.679490 | **null** | 6 | 0.015151515 | 6 | **true** |
| 7 | p516.pdf #8 | 0.675421 | **null** | 7 | 0.014925373 | 7 | **true** |
| 8 | p516.pdf #5 | 0.659135 | **null** | 8 | 0.014705882 | 8 | **true** |
| 9 | p516.pdf #12 | 0.659119 | **null** | 9 | 0.014492754 | 9 | **true** |
| 10 | p516.pdf #22 | 0.656614 | **null** | 10 | 0.014285714 | 10 | **true** |

Rank 1's `fused_score` is exactly `1/61`. That single table proves three things at once: the
`coalesce` on the lexical arm is right, the full outer join drops no vector row, and an arm that
matches nothing coalesces to zero rather than to NULL.

## The live RPC call behind the committed fixture

`tests/fixtures/rrf-rpc-result.json`, captured **2026-09-01T18:22:41Z** through PostgREST (not
through a direct SQL connection — the `JSON.stringify(vector)` cast is a PostgREST-specific
requirement and a SQL probe would not exercise it):

- **question:** `n18` — *"ако дейността ми е в една страна, а живея в друга, къде подавам?"*
- **terms** (from the shared normaliser, N = 6): `дейнос, страна, живея, подава`
- **tenant:** `…0000e7` (eval), `p_match_count = 20`, `p_rrf_k = 60`, both depths 60
- **rows returned: 20** — 19 carrying both arms' ranks, **1 lexical-only**, 0 vector-only,
  **0 adjacent exact ties**

`n18` was chosen deliberately: it is the one question in the frozen 40 whose result exercises the
full outer join's lexical-only branch on real data rather than on a constructed example. The
agreement test reproduces all 20 `fused_score` values to within 1e-9 and the ordering of every
untied row. `RRF_LIVE=1 npm run test:rrf` re-runs the live call and asserts the committed rows are
still what the database returns; it passed.

## HARN-04 — closed, with the evidence it was owed

Both halves 05-06 recorded are now addressed:

- `p6-18`'s cosine tie at position 18/19 — the tiebreak now sorts it
- `Σ 1/(k+rank)`'s constant exact ties — the tiebreak now sorts those too, at every position

`RETRIEVAL_TIEBREAK` ('document_id, chunk_index') was stamped from 05-02 and applied at **no** SQL
site. It is now applied at three, and `grep -c "c.document_id, c.chunk_index"` on the migration
returns 3.

**`identical: 3/3 runs, 20/20 questions` on BOTH fixtures**, through a fusion that produces exact
ties routinely. That is the evidence, not the assertion.

## Requirement state (P7) — confirmed, not assumed

- **FUSE-01 — CLOSED.** RRF is computed inside one SQL function. Not in TypeScript, not by a
  package. `lib/rag/retrieve/rrf.ts` is a reference for testing and is not on the production path;
  its docblock says so and `searchChunks` does not import it.
- **FUSE-02 — CLOSED.** `lexical_rank`, `lexical_score`, `semantic_rank`, `similarity` and
  `fused_score` all come back as columns. `scripts/eval-retrieval.mjs` writes all four onto every
  candidate **and** the gold chunk's own arm ranks onto each record, so 05-13's attribution needs no
  second query. Demonstrated: the `n18`/`n02` analysis above was computed from a committed results
  file.
- **FUSE-03 — CLOSED.** A pure fifteen-line function reproduces the SQL's arithmetic and ordering on
  a recorded real result. Five tests, all offline, plus a live path behind a flag that was exercised.
- **FUSE-07 — CLOSED.** `public.match_chunks(uuid, extensions.vector, integer, double precision,
  uuid[])` dropped by its full argument list, non-recursively. `pg_proc` returns exactly one row for
  the two names and it is `search_chunks_hybrid`. `grep -rn "match_chunks" lib/ app/ components/
  scripts/gen-types.mjs` returns nothing.
- **HARN-04 — CLOSED.** Three ordering sites, `identical: 3/3` on both fixtures.
- **FUSE-06 — Pending, and `npm run retrieval:verify` FAILS RIGHT NOW.** Expected, and the plan said
  so in advance: `✖ 1) match_chunks is pinned and has not drifted — expected exactly one
  public.match_chunks, found 0`, failing after 0/4 assertions. **This is not a regression.** 05-11
  repairs it without weakening it — the assertion count goes UP, 4 to at least 6.
- **FUSE-09 — Pending.** See the budget note below.
- **`m` = 0 of 5.** `eval/baselines/gate-runs.md` has zero data rows and was not touched.

## The budget question this plan deliberately did not answer

15/40 is the first `recall@5` ever measured on a **fused** configuration. It exists because HARN-04's
determinism proof requires running the fixtures and the runner prints `recall@5` unconditionally.

`05-10-PLAN.md` explicitly forbids appending a row to `gate-runs.md` ("no configuration has been
scored on recall@5 yet; plan 05-13 owns the budget"), and no row was appended. But
`05-SEARCH-SPACE.md` § 9 says "a gate run that is not logged did not happen", and pretending this
number was not produced would be worse than the bookkeeping question it avoids.

**So it is recorded loudly instead of quietly.** The full results are committed as
`eval/baselines/fused-p6.json` and `fused-nap.json` with their config stamps, and
`deferred-items.md` names the decision 05-13 owes: does
`(ts_rank_cd, N = 6, bitmask 33, reranker off)` at 15/40 count as `m = 1`? That decision belongs to
the plan that owns the budget, made on the committed measurement rather than on a memory of it.

## Decisions Made

1. **The regression is reported, not tuned.** Every lever is FIXED by a file written before the data
   existed. This is the same discipline 05-09 applied when its declared rule picked the value the
   morphology table liked least.
2. **The similarity floor moved from the SQL to the fused output, and lexical-only rows are exempt.**
   It may not truncate an arm before fusion — that is the one place a floor destroys the point of
   fusing. And a *vector* floor cannot judge a row the vector arm never scored; dropping those would
   delete the lexical arm's only unique contribution by construction. Consequence, stated because it
   is a behaviour change: a run can now return fewer than `topK` rows where the old SQL back-filled
   them.
3. **`similarity` is nullable, not coerced.** `0` reads as "maximally dissimilar", which is the
   opposite of "not measured"; `1` would be a fabricated measurement. Every consumer handles the
   null — `/search` prints „—" — and no site used a non-null assertion or a cast to silence it
   (`grep -cE "as number\)|!\." lib/rag/retrieve/index.ts` is **0**, unchanged from the previous
   commit).
4. **The schema assertion was strengthened rather than translated.** It now demands **zero**
   `match_chunks` AND exactly one `search_chunks_hybrid`. The old "exactly one `match_chunks`" form
   would still pass if somebody re-added the overload; this one cannot.
5. **Two paths added to the boundary test's mention inventory, deliberately.** The suite failed and
   named them — `lib/rag/config.ts` (which holds `RETRIEVAL_FUNCTION`, and the name has to be a
   value somewhere) and `lib/rag/retrieve/rrf.ts` (a reference implementation that does not say what
   it mirrors is how two implementations silently diverge). That is the workflow 05-08 designed, and
   it fired.
6. **`/search` now shows `L{lexicalRank}/V{semanticRank} · {fusedScore}` per row.** It is the
   operator's calibration tool; a fusion that is a black box on it cannot be calibrated. `L4/V33` is
   the whole diagnosis of why a chunk sits where it does.
7. **The first fused results are committed to `eval/baselines/`.** A measurement that lives only in a
   gitignored scratch file did not happen. Named for what they measure, following 05-07's rule.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] The migration cannot pin `hnsw.ef_search` unless pgvector is already loaded**

- **Found during:** Task 1, on the first `supabase db push`
- **Issue:** The push failed with `42501 permission denied to set parameter "hnsw.ef_search"`, and
  the message names the wrong cause. The GUC is registered by pgvector's shared library, which
  Postgres loads lazily on first use of a vector **value**; naming `extensions.vector` in the drop's
  type list reads the catalog only. Until the library is loaded the parameter is an unrecognised
  *placeholder*, and only a superuser may put a placeholder in a function's SET clause — and on
  Supabase the migration role `postgres` is not a superuser. `0001_init.sql` never hit it because it
  built an HNSW index over real vectors before reaching its own SET clause.
- **Fix:** `do $$ begin perform '[0]'::extensions.vector; end $$;` immediately before the create,
  with the reason in the migration.
- **Verification:** Measured both ways on the same role and connection — `set hnsw.ef_search = 100`
  at session level SUCCEEDS while the CREATE fails; the CREATE succeeds once a vector literal is
  evaluated first. The push then applied and `db:verify:remote` exits 0.
- **Note:** The whole migration rolled back on the failure, so `match_chunks` was never left
  dropped-without-a-replacement.
- **Committed in:** `89c3088`

**2. [Rule 3 - Blocking] `tests/schema.test.sql` asserted the existence of the function this plan drops**

- **Issue:** Task 1's own verification is `npm run db:verify:remote`, and two of its assertion blocks
  name `match_chunks` — including one that calls it. The task was unverifiable as written.
- **Fix:** Rewritten onto `search_chunks_hybrid`, and **strengthened** rather than translated: a new
  FUSE-07 block demands zero of the old name and exactly one of the new. The sentinel row now names
  the retrieval function so the run's output says what it proved.
- **Verification:** `db:verify:remote` exits 0 and prints `retrieval_function search_chunks_hybrid`.
- **Committed in:** `89c3088`

**3. [Rule 1 - Bug] The plan's third behaviour bullet asserted something arithmetically false**

- **Found during:** Task 2, GREEN
- **Issue:** The plan's "not a penalty" behaviour was implemented as "a single-arm row at rank 3
  out-ranks a two-arm row at ranks 40/40". That is false: `1/63 = 0.01587` against
  `2/100 = 0.02000`. The implementation was correct; the assertion was wrong.
- **Fix:** Replaced with the true and much sharper statement — at `k = 60` with both depths at 60, a
  two-arm row at ranks **60/60** out-scores a single-arm row at rank **1**. Agreement between the
  arms dominates depth within an arm across the whole declared space.
- **Why it matters:** this is the property that **explains the regression measured one task later**,
  and it names the mechanism by which RRF compounds a double-arm hub instead of averaging it away.
  A unit test predicted the integration result.
- **Committed in:** `a3405cc`

**4. [Rule 2 - Missing critical] The citation score-absence test would not have caught the four new fields**

- **Found during:** Task 3 (f)
- **Issue:** `tests/citations.test.mjs` asserts `'similarity' in c === false` in its strong form, but
  the spread source gained **four more score-shaped fields** — `lexicalRank`, `lexicalScore`,
  `semanticRank`, `fusedScore` — and a `{...chunk}` spread would carry every one of them into the
  model's view of a citation while the existing assertion stayed green.
- **Fix:** All six score-shaped keys asserted absent by name, **plus** an exact `Object.keys()`
  comparison so a seventh field nobody listed also fails. The local fixture gained the new fields,
  including a lexical-only row, so the assertion runs against the shape 05-10 actually produces.
- **Verification:** `node --test tests/citations.test.mjs` — 13 pass.
- **Committed in:** `d957cfe`

**5. [Rule 2 - Missing critical] `.gitignore` named extensions where the convention is a prefix**

- **Issue:** 05-09 ended with two scratch `.tmp-*.log` files surviving into the working tree because
  the rule listed `.json` and `.log`; this plan added `.tmp-*.mjs` and `.tmp-*.sql`.
- **Fix:** Widened to `.tmp-*`, with a targeted `!tests/fixtures/rrf-rpc-result.json` negation
  (named exactly, never `*.json`, because that directory is also where downloaded artefacts land).
- **Committed in:** `89c3088` / `5f9e38a`

### Not a deviation, recorded for the record

**Occurrence #20 of this project's most reliable planning defect.**
`grep -c "normalizeForLexical" lib/rag/retrieve/index.ts` was required to return **1** and is
arithmetically unsatisfiable at 1 — importing the function and calling it are two lines. The
committed count is **2**, the floor: the docblock sentence that named it a third time was reworded
rather than the check weakened. Same shape as 05-07's `n_normed` (#19). Running total: twenty.

---

**Total deviations:** 5 auto-fixed (1× Rule 1, 2× Rule 2, 2× Rule 3)
**Impact on plan:** No acceptance criterion was weakened. Two were strengthened (the schema
assertion, the citation key-set assertion) and one plan-stated behaviour was corrected because it
was false. No measurement was altered and no fixed knob was turned.

## Issues Encountered

**The `retrieval:verify` failure is expected and is documented in advance** (see Requirement state).
It is the single most likely thing to be mistaken for a regression by whoever runs the suite next.

**`lib/database.types.ts` still lists generated columns in `Insert`/`Update`**, carried from 05-07 and
unchanged here. `content_tsv` remains a trap for a future write path.

**Replay-from-zero is still unproven.** Docker is absent from this machine, so `supabase db reset` is
unavailable; `0003` is written replay-safe but has never been replayed from an empty database. It is
also the first migration in this project with an **ordering** dependency inside itself — the vector
literal must be evaluated before the create — which a replay would exercise and nothing here does.

## Known Stubs

None. Every export added is called: `fuseRrf` by `tests/rrf.test.mjs`, the five new config constants
by the migration's callers and by `configStamp`, and all four new `RetrievedChunk` fields by
`/search`, by `eval-retrieval.mjs` and by the agreement test.

The empty `b` column is **not** a stub. It is a measured zero on 40 questions, reported as such.

## Next Phase Readiness

- **05-11 (FUSE-06)** — `retrieval:verify` is broken and repairing it is the whole plan. Its
  four-fragment body-drift list, A2's hand-written body copy and A4's direct call all name the
  dropped function. The rule stands: the assertion count goes **UP**, 4 → ≥6. The boundary test's
  mention inventory is its worklist and is now **two entries longer and eight entries stale** — six
  of the original ten no longer name any retrieval function at all, so they can leave freely.
- **05-12 (REFUSE)** — gate 1 still fires on `results.length === 0`, but the similarity floor that
  produces that emptiness now runs in TypeScript on the fused output, and a **lexical-only row is
  exempt from it**. A question whose lexical arm matches noise can therefore return rows where the
  old SQL returned none. Read `lib/rag/retrieve/types.ts` § `minSimilarity` before measuring
  refusal.
- **05-13 (tuning)** — three things. (1) The budget decision above, in writing, before spending.
  (2) The user's standing direction holds and is now *strongly* supported by measurement: the `m ≤ 5`
  budget goes to **D-12, the reranker**, not to RRF tuning. Fusion did not merely fail to reach the
  gate; it fell 8 questions below the baseline. (3) The reranker ceiling on the FUSED lists is
  **0.550 on `prilojenie-6`** and **0.450 on НАП** — higher than the baseline's 0.300/0.350, but that
  is arithmetic on a lower floor, not an improvement.
- **The live option nobody has costed yet:** the baseline retrieval is still one constant away —
  `search_chunks_hybrid` with an empty `p_query_terms` array is byte-identical to pure vector search,
  proved by the `zzzqqq` table above. If 05-15 closes `gate: fail — accept`, shipping the fusion with
  the lexical arm disabled is a one-line change and it restores 23/40 exactly.

## Self-Check: PASSED

Files created — all present on disk:

- `supabase/migrations/0003_hybrid_search.sql`, `lib/rag/retrieve/rrf.ts`, `tests/rrf.test.mjs`,
  `tests/fixtures/rrf-rpc-result.json`, `eval/baselines/fused-p6.json`, `eval/baselines/fused-nap.json`

Commits — all present in `git log`: `89c3088`, `5f9e38a`, `a3405cc`, `d957cfe`

Measured, not asserted:

- `npm test` — **228 pass / 0 fail** (222 before this plan, +6: five in `tests/rrf.test.mjs`, one
  from splitting the citation assertion)
- `npm run typecheck` — exit 0; `npm run build` — exit 0
- `npm run db:verify:remote` — exit 0, prints `retrieval_function search_chunks_hybrid`
- hosted `pg_proc` — exactly one row for the two names, and it is `search_chunks_hybrid`
- migration greps — `drop function if exists public.match_chunks(` 1, `full outer join` 1, both
  `coalesce(1.0 / (p_rrf_k + …), 0.0)` forms 1 each, `c.content_tsv @@` 1, `security invoker` 1,
  `c.document_id, c.chunk_index` **3**; `cascade` 0, `p_min_similarity` 0, `inner join` 0, `strip(` 0,
  `least\(p_match_count` 0, `bm25|paradedb|pg_search` (case-insensitive) 0
- `grep -rn "match_chunks" lib/ app/ components/ scripts/gen-types.mjs` — **nothing**
- `lib/database.types.ts` — contains `search_chunks_hybrid`, does not contain `match_chunks`
- `rrf.ts` greps — `export function fuseRrf` 1, `^import` **0**, `server-only` **0**
- `tests/rrf.test.mjs` — contains `0.032786885`; `npm run test:rrf` 5 pass, and
  `RRF_LIVE=1 npm run test:rrf` 5 pass against the live database
- `node --test tests/citations.test.mjs` — 13 pass, `'similarity' in` still in its strong form
- `node --test tests/rag-boundary.test.mjs` — 7 pass
- `--repeat 3 --assert-identical` — **`identical: 3/3 runs, 20/20 questions` on BOTH fixtures**
- `records[].results[]` — `lexicalRank`, `lexicalScore`, `semanticRank`, `fusedScore` all present
- `eval/baselines/gate-runs.md` — **zero data rows**, `m = 0 of 5`
- `git status --porcelain` — clean; no `.tmp-*` scratch file survived

---
*Phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument*
*Completed: 2026-09-01*

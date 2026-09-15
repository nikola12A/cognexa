---
phase: 06-per-client-document-scoping
plan: 01
subsystem: retrieval / schema
tags: [scope-14, pgvector, hnsw, explain, probe, schema-decision]
requires: []
provides:
  - "06-PROBE.md — six explain (analyze, buffers) plans x two variants, and three grep-able DECISION lines"
  - "DECISION: shape = join"
  - "DECISION: iterative_scan = strict_order"
  - "DECISION: shared_tier = sentinel"
  - "npm run scope:probe — re-runnable, self-cleaning"
affects:
  - "06-02 (the migration shape), 06-03 and every later plan in this phase"
tech-stack:
  added: []
  patterns:
    - "Extends scripts/retrieval-verify.mjs's machinery (max:1 connection, settings-stuck guard, summarisePlan, pg_get_functiondef body-drift check, D-25 cleanup) rather than building a second harness"
    - "The decision text is DERIVED from the measured plans by the script, never typed by hand"
key-files:
  created:
    - scripts/scope-probe.mjs
    - .planning/phases/06-per-client-document-scoping/06-PROBE.md
  modified:
    - package.json
decisions:
  - "shape = join — the denormalised shape showed no measured advantage, so ARCHITECTURE.md's reassignment-atomicity argument breaks the tie"
  - "iterative_scan = strict_order — restores the full arm depth that both shapes lose without it"
  - "shared_tier = sentinel — not overturned by measurement; the probe never built the NULL shape"
metrics:
  tasks: 3
  files: 3
  commits: 3
  completed: 2026-09-15
---

# Phase 6 Plan 01: The SCOPE-14 Probe Summary

Measured `explain (analyze, buffers)` output settles the Phase 6 schema shape before any migration is written: **filter `client_id` by join, and pin `hnsw.iterative_scan = 'strict_order'`** — because under a 12%-selectivity client predicate *both* candidate shapes lose 70–75% of the vector arm's declared depth without that GUC, and *both* recover fully with it.

## What Was Built

`scripts/scope-probe.mjs` (1390 lines, `npm run scope:probe`) and its committed output `06-PROBE.md` (5179 lines).

The probe seeds 4000 chunks across 10 clients in the existing `ZZZ TEST` tenant, with the target client owning 480 of them (12% — pgvector's documented failure selectivity), builds the **same rows in both candidate shapes**, EXPLAINs six cases twice each, derives three decision lines from the numbers, and drops everything again on every exit path.

## The Measurement

The headline, from the forced-index control (the plan a real corpus will use once it is large enough for HNSW to win on cost):

| `hnsw.iterative_scan` | join shape | denormalised shape |
|---|---|---|
| unset | **15 / 60** rows | **15 / 60** rows |
| `strict_order` | **60 / 60** rows | **60 / 60** rows |

Two conclusions, neither of which was the prior:

1. **`research/STACK.md`'s claim that a join predicate defeats iterative scan is NOT supported.** The join shape recovers to full depth under `strict_order` exactly as the denormalised shape does. `06-RESEARCH.md` flagged this as LOW confidence and named the counter-mechanism — `limit p_vec_depth` sits *inside* `vec_raw`, above the join, so the executor keeps pulling — and the measurement went that way.
2. **The under-return is real and it is silent.** At 12% selectivity the arm returns a quarter of the candidates it claims to and nothing raises. This is Pitfall 2, observed directly rather than accepted on documentation.

Predicate placement differs between the shapes and does **not** decide it: the join shape lands the predicate on the docmap scan (`SEPARATE`), the denormalised shape on the chunk scan itself (`PUSHED`). Since both return the same rows under `strict_order`, placement is a description, not a cost. The lexical (GIN) arm was measured too — 60/60 in both shapes, no under-return at this selectivity, same placement asymmetry.

The tie therefore goes to **join** on `research/ARCHITECTURE.md`'s reassignment-atomicity argument: `client_id` lives on `documents` only, a reassignment is a one-row update, and **Pitfall 6 does not come into force for 06-02**.

## The Most Important Caveat

**2 of 6 cases disagree between the natural and forced plans, and the report says so.** At 4000 rows the planner chose a sequential scan for 4 of 6 natural plans and returned the full depth every time — because a brute-force scan is exact. The under-returns are only visible under the forced-index control. The forced variant describes production; the natural variant describes today's corpus. Both are committed; neither was picked silently.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The settings-stuck guard rejected a setting that had landed perfectly**
- **Found during:** Task 1
- **Issue:** The guard set `statement_timeout = '600s'` and compared `current_setting()` against `'600s'`. Postgres normalises the unit on the way in and answers `'10min'`, so the guard failed on a healthy session.
- **Fix:** Set and assert `'10min'`. The project default is `'2min'`, so the assertion is still a real observation.
- **Commit:** 8ad03d6

**2. [Rule 1 - Bug] The prescribed embedding cast cannot work**
- **Found during:** Task 1
- **Issue:** The plan prescribed `(select array_agg(random())::text from generate_series(1,1536))::extensions.vector(1536)`. `double precision[]::text` renders `{a,b,c}`; pgvector's text input parser wants `[a,b,c]`.
- **Fix:** `('[' || array_to_string(array_agg(...), ',') || ']')::extensions.vector(1536)`.
- **Commit:** 8ad03d6

**3. [Rule 1 - Bug] Two correlation defects that would each have produced a fixture that measures nothing**
- **Found during:** Task 1
- **Issue (a):** `array_agg(random() + (g - g))` raised `42803 column "g.g" must appear in the GROUP BY clause`. With an outer-level Var as the only Var in the argument, PostgreSQL assigns the aggregate to the *outer* query level.
- **Issue (b):** The token-soup LATERAL was uncorrelated, so PostgreSQL evaluated it **once** and handed all 4000 chunks the identical 40 tokens — the lexical query then matched **0 of 4000**. Volatility alone does not force re-evaluation of an uncorrelated subquery; the outer reference does. This is the same InitPlan hazard the embedding expression was already guarded against, in the place it was not.
- **Fix:** `0 * (s + g)` in both — `g` forces correlation, `s` keeps the aggregate at the inner level. Both reasons are written into the code.
- **Commit:** 8ad03d6

**4. [Rule 2 - Missing critical functionality] The lexical predicate was not selective, so cases 5 and 6 would have measured nothing**
- **Found during:** Task 1
- **Issue:** Drawing 40 tokens from 16 stems made every chunk contain every stem — the lexical query matched **4000 of 4000**. At 100% selectivity a sequential scan is the correct plan, so the GIN cases would have shown the absence of a GIN scan rather than where the client predicate lands inside one.
- **Fix:** Numeric suffixes give a 16 × 40 = 640-token vocabulary (~17% selectivity measured). Added a guard that **fails** if the match rate is 0% or above 60% — both ends were observed while building this.
- **Commit:** 8ad03d6

**5. [Rule 1 - Bug] The predicate classifier scored the join shape's answer backwards**
- **Found during:** Task 2
- **Issue:** The relation list used for "is the predicate PUSHED?" included the docmap, so the join shape reported `PUSHED` on every case — while the plan underneath showed `Index Scan on zzz_probe_docmap` carrying the predicate and the HNSW scan carrying nothing. That would have inverted the probe's headline answer in a committed evidence file.
- **Fix:** Only the relation carrying the embedding/tsvector counts as `PUSHED`; the docmap case is reported as its own `SEPARATE` category so the report names which node did the work.
- **Commit:** e5c3c3a

**6. [Rule 1 - Bug] The report answered a question the lexical queries never asked**
- **Found during:** Task 2
- **Issue:** "Sort node above vec_raw" was computed for all six cases, so the lexical cases reported `yes` for a CTE that does not exist in them.
- **Fix:** Tri-state — `yes` / `no` for the vector arm, `n/a` for the lexical arm.
- **Commit:** e5c3c3a

**7. [Rule 2 - Missing critical functionality] The probe left stale planner statistics behind**
- **Found during:** Task 3 verification
- **Issue:** `retrieval:verify` **failed assertion 6** immediately after a probe run and passed on the next attempt. Cause: the seed runs `analyze public.chunks` at 4282 rows, cleanup deletes 4000 of them, and until something re-analyses the planner costs every query in the product against a table 15× larger than it is. The plan's must-have is "leaves no scratch objects behind"; stale statistics are residue too.
- **Fix:** `cleanup()` re-runs `analyze public.chunks` and reports it. Verified: `retrieval:verify` now passes 6/6 immediately after a probe run.
- **Commit:** 427c0c9

### Judgement Calls

- **The raw plan JSON has the 1536-dim probe vector redacted.** It appears in every `Sort Key` / `Order By` / `Index Cond` at ~19 KB a time; six cases × two variants would have buried the plans under roughly a megabyte of digits. The JSON *structure* is untouched — only the literal is replaced, and the redaction is stated in the code and the file.
- **The vector cases EXPLAIN `vec_raw` + `vec` together**, not `vec_raw` alone. That is what the shipped function evaluates, and it is the only way to observe the plan's `Sort` node rather than assert it by reading SQL. The inner Index Scan node stays visible, so questions 1–3 are unaffected.
- **`06-RESEARCH.md` § Open Question 5 expected `pgroonga` to be installed as pre-existing drift. It is not.** Recorded in `## Notes` with the full extension list, so nobody later reads its absence as something this phase did.

## Verification

- `npm run scope:probe -- --seed-only` exits 0, seeds and cleans without running any EXPLAIN
- `npm run scope:probe` exits 0; six cases × two variants written; three `DECISION:` lines appended
- Each `DECISION:` line is followed within 3 lines by a sentence containing a digit — checked mechanically
- `npm run retrieval:verify` passes **6/6** immediately after a probe run
- `git diff --stat package-lock.json` is empty — **zero new dependencies**, as the research requires
- Cleanup verified in-run on every exit path: 0 test tenants, 0 test chunks, 0 scratch tables, statistics re-analysed
- Decisions are stable across runs: three consecutive full runs produced the same three lines from independently randomised seeds

## Known Stubs

None.

## What 06-02 Inherits

1. `hnsw.iterative_scan = 'strict_order'` must be pinned in the retrieval function's `SET` clause, preceded by `do $$ begin perform '[0]'::extensions.vector; end $$;` — without that line the migration fails `42501`.
2. `retrieval-verify.mjs` assertion 1 must assert the new GUC from `pg_proc.proconfig`, exactly as it already asserts `hnsw.ef_search=100`.
3. The config stamp must **read** the GUC from `proconfig`, never write it as a constant.
4. **Pitfall 6 does not apply** — `client_id` lives on `documents` only.

## Self-Check: PASSED

Files claimed created, all present:
- `scripts/scope-probe.mjs`
- `.planning/phases/06-per-client-document-scoping/06-PROBE.md`
- `.planning/phases/06-per-client-document-scoping/06-01-SUMMARY.md`

Commits claimed, all present in `git log`:
- `8ad03d6` — Task 1, seed the fixture in both shapes
- `e5c3c3a` — Task 2, EXPLAIN six cases against a drift-checked copy
- `427c0c9` — Task 3, derive the three DECISION lines

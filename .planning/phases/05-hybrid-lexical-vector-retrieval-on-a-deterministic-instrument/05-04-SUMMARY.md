---
phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
plan: 04
subsystem: infrastructure
tags: [platform-probes, postgres, pgroonga, pg_trgm, pgvector, search-space, selection-bias, evaluation]

# Dependency graph
requires:
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 03
    provides: the reporting instrument — exact McNemar, mid-p, Wilson, the four nested cutoffs, the reranker ceiling, eval:compare
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 01
    provides: 05-FREEZE.md — the frozen 40, the 23/40 baseline and the four numbers that must not be confused
provides:
  - scripts/platform-probes.mjs + npm run probes:platform — six capability probes, read-only apart from two create-extension attempts
  - 05-PLATFORM-PROBES.md — the verbatim captured session and the seven-row verdicts table
  - "measured: pgvector extversion = 0.8.2 on the hosted project"
  - "measured: PGroonga bigram-splits Cyrillic on the default TokenBigram — the LEX-05 third arm stays alive"
  - "measured: the Bulgarian dictionary branch is closed by an F0000 naming the exact tsearch_data path it tried"
  - 05-SEARCH-SPACE.md — EVAL-02, the dated and capped configuration space (m <= 5)
  - eval/baselines/gate-runs.md — the append-only gate log, open with zero rows
affects: [05-05, 05-06, 05-07, 05-09, 05-10, 05-13, 05-14, 05-15, EVAL-02, LEX-05, FUSE-08]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A branch argued from documentation is not settled; it is settled by captured output from THIS database, committed unedited"
    - "The probe's own run produces the verdicts table, so the committed document's summary cannot drift from the evidence beneath it"
    - "An error is a RESULT, not a crash — P2's entire answer is an error message, so the runner catches and records rather than failing"
    - "A search space is a defence only if it is dated earlier than the code it constrains; that is checkable with git log, and it was checked"

key-files:
  created:
    - scripts/platform-probes.mjs
    - .planning/phases/05-.../05-PLATFORM-PROBES.md
    - .planning/phases/05-.../05-SEARCH-SPACE.md
    - eval/baselines/gate-runs.md
  modified:
    - package.json
    - .planning/phases/05-.../deferred-items.md

key-decisions:
  - "The committed document is the captured stdout spliced in programmatically, not retyped — a hand-copied 'verbatim' result is a transcription, and the P5 token list is exactly the kind of thing a transcription quietly tidies"
  - "P3 is deliberately read BEFORE P5 and P6 create their extensions, so the same run carries both the before-state and the proof that it changed; a re-run can never reproduce that ordering and the document says so"
  - "The extensions installed by the probe are recorded as schema drift in deferred-items.md rather than reverted — dropping them would discard the very capability the phase is about to measure, and unrecorded drift is the actual danger"
  - "Anything not named in the twelve-knob table is FIXED by omission, and adding a knob mid-phase is a dated amendment to the file rather than a free move"
  - "EVAL_RECALL_AT_5_GATE = 0.8 is named in the search space as stale and explicitly NOT lowered; editing it would silently rewrite a recorded Phase 3 failure"

patterns-established:
  - "The verdicts table is emitted by the script, so the summary at the top of the artefact and the raw output below it have one source"
  - "A probe that changes platform state says so in its own artefact, in its own section, with the before-state quoted from the same run"

requirements-completed: [EVAL-02]

# Metrics
duration: 9min
completed: 2026-08-30
---

# Phase 5 Plan 04: Platform Probes and the Declared Search Space Summary

**Six capability probes were run once against the hosted project and their raw output committed unedited — closing the Bulgarian-configuration, Bulgarian-dictionary and unavailable-extension branches by evidence, measuring pgvector at 0.8.2, and answering the phase's one genuinely open platform question with human-readable tokens: PGroonga does bigram-split Cyrillic — and the configuration search space is now declared, capped at `m <= 5`, dated 2026-08-30, and committed before one line of retrieval code exists, with an append-only gate log open at zero rows.**

## Performance

- **Duration:** 9 min
- **Started:** 2026-08-30T17:45:00Z
- **Completed:** 2026-08-30T17:54:00Z
- **Tasks:** 2 of 2
- **Files modified:** 6 (4 created, 2 edited)

## Accomplishments

- **The one genuinely unknown platform fact is now known, and it went the good way.** PGroonga's default `TokenBigram` **does** bigram-split Bulgarian: `договорът за възлагане на обществена поръчка` came back as 44 tokens, 33 of them overlapping two-character Cyrillic pairs — `до · ог · го · ов · во · ор · ръ · ът`. Research rated this MEDIUM confidence because Groonga's own documentation gives Japanese as its only worked example and never names Cyrillic. The fallback tokeniser (`TokenBigramSplitSymbolAlphaDigit`) was never needed. **This keeps LEX-05's third arm alive; it does not make it the winner** — the positive control still decides, and it still costs one configuration whether it wins or loses.
- **The dictionary branch is closed by an error message that names its own path.** `F0000: could not open dictionary file "/usr/lib/postgresql/share/postgresql/tsearch_data/bg_bg.dict": No such file or directory`. That is not an inference from "managed Postgres probably hides the filesystem" — it is the server stating which file it tried and failed to open.
- **P1 returned 29 text-search configurations, `russian` and `serbian` among them, and no `bulgarian`.** Snowball's coverage exactly. Morphology happens in TypeScript, symmetrically, or not at all.
- **The extension that would provide true term-frequency-saturated ranking returns no row from `pg_available_extensions`** on this project. The branch is closed the way STACK.md § 1.1 predicted, and now by measurement rather than by a build manifest read second-hand.
- **`pgvector` is `0.8.2`, read from `extversion`.** ≥ 0.8.0, so `hnsw.iterative_scan` exists here. Phase 5 still leaves it unset; what P4 settles is that Phase 6 *has* the option instead of having to plan around its absence.
- **`pg_trgm` on Cyrillic works with a number, not a hope.** 8 hashed trigrams from `show_trgm('договор')` and `strict_word_similarity('договор', 'този договор за възлагане') = 1`, at the documented default threshold `0.5` read from the session rather than assumed.
- **EVAL-02 is satisfied in the only way it can be.** `05-SEARCH-SPACE.md` is dated 2026-08-30 and committed at `5d582e7`; `lib/rag/text/lexical.ts` does not exist, there is no `supabase/migrations/0002*`, and `git log -- lib/rag/retrieve/` shows nothing newer than 05-02. The declaration genuinely precedes the code it constrains, and that is checkable rather than asserted.
- **`eval/baselines/gate-runs.md` exists with the exact prescribed header and zero data rows.** `m` is now a count anybody can verify by reading a file.

## Task Commits

1. **Task 1: the six capability probes, run once and captured verbatim** — `6a1afd3` (feat)
2. **Task 2: EVAL-02 — the declared, dated search space and the gate-run log** — `5d582e7` (docs)

## Files Created/Modified

- `scripts/platform-probes.mjs` (405 lines) — `npm run probes:platform`. Connects over `SUPABASE_DB_URL` through `@supabase/postgres-meta` with `max: 1` (the `retrieval-verify.mjs` path; Docker and psql are absent from this machine). Emits the seven-row verdicts table itself.
- `.planning/phases/05-.../05-PLATFORM-PROBES.md` (463 lines) — verdicts table, the three facts 05-07 and 05-09 consume, the state-change section, then the captured session unedited.
- `.planning/phases/05-.../05-SEARCH-SPACE.md` (198 lines) — nine sections: the cap, the twelve-knob table, what counts as a configuration, the gate, the statistical reporting, the subgroup rule, the falsification commitment, the four terminal states, the log.
- `eval/baselines/gate-runs.md` (7 lines) — header only.
- `package.json` — `probes:platform`.
- `deferred-items.md` — one new entry (the extension drift).

## Decisions Made

1. **The captured session was spliced into the document programmatically, not retyped.** The document claims the output is unedited; a hand-copied 44-token PGroonga result is a transcription, and a transcription is exactly where a "verbatim" claim quietly stops being true. Only the two-line npm wrapper banner was removed, and the document says so.
2. **P3 is read before P5 and P6 create their extensions, and that ordering is load-bearing.** The same run therefore carries both the before-state (`installed_version: null` for `pgroonga` and `pg_trgm`) and the proof that the run changed it. A re-run can never reproduce that ordering — verified: re-running now prints `3.2.5` and `1.6` in those cells and is otherwise identical, with `unaccent` still `null`. The document states this rather than leaving a future reader to discover that the committed output and a fresh run disagree.
3. **The extensions the probe installed are recorded as drift, not reverted.** Dropping `pgroonga` and `pg_trgm` would discard the capability the next three plans are about to measure and would have to be undone immediately. Unrecorded drift is the real hazard, so it is written into `deferred-items.md` with the reconciliation named: the LEX-05 migration carries the `create extension if not exists` for the arm that wins, and `db-verify.mjs` asserts the final state.
4. **`unaccent` was not installed and the document says why in one line.** Its shipped rules file carries exactly two Cyrillic rules, `Ё→Е` and `ё→е`, and `ё` is not a letter of the Bulgarian alphabet. Verifiably inert; installing it would add a moving part that cannot help.
5. **Anything not named in the twelve-knob table is FIXED by omission.** Without that clause the table is a list of things someone thought of on 2026-08-30, and a knob discovered in 05-10 would be outside the cap by default. Adding one is a dated amendment to the file.
6. **`EVAL_RECALL_AT_5_GATE = 0.8` is named as stale in the search space and explicitly not lowered.** 05-02 already stopped the runner reading it. Editing the constant to 0.75 would silently rewrite a recorded Phase 3 failure; leaving it untouched and unread costs nothing and preserves the record.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] The probe installs two extensions on the hosted project and nothing was going to record it**

- **Found during:** Task 1
- **Issue:** The plan describes the script as "read-only except for one `create extension` attempt (probe 5)", but P6's prescribed SQL also carries `create extension if not exists pg_trgm`. Both statements succeeded — P3, taken moments earlier in the same run, shows `installed_version: null` for each. So the run left two extensions installed on the hosted project that **no migration under `supabase/migrations/` declares**. A replay from zero would produce a database the hosted project no longer matches, and nothing in the plan's artefacts would have mentioned it.
- **Fix:** The probes document gained a `## What this run changed on the hosted project` section quoting the before-state from the same run, and `deferred-items.md` gained an entry naming the reconciliation point (the LEX-05 migration in 05-07 / 05-09, with `db-verify.mjs` asserting the end state). Nothing was dropped: reverting would discard the capability the next plans measure.
- **Files modified:** `05-PLATFORM-PROBES.md`, `deferred-items.md`
- **Verification:** a second run prints `installed_version` `3.2.5` and `1.6` where the committed run printed `null`, and is otherwise identical
- **Committed in:** `6a1afd3`

**2. [Rule 3 - Blocking] `current_setting('pg_trgm.strict_word_similarity_threshold')` can raise before the module is loaded into the session**

- **Found during:** Task 1
- **Issue:** P6's prescribed SQL asks for a `pg_trgm` GUC in the same statement that first calls a `pg_trgm` function. The GUC is registered when the module is loaded into the backend, and a statement that reads it before any `pg_trgm` function has executed raises `unrecognized configuration parameter` — which would have been recorded as "the probe failed" when the real answer is "the extension had not been loaded yet". Recording that as evidence would have closed the `pg_trgm` branch for the wrong reason.
- **Fix:** The prescribed SQL is run exactly as written; **only if it errors** does the script re-run it split into two statements and print all three results, saying in the output that it did so. On the committed run the prescribed form succeeded and the fallback never fired, so the document carries the SQL exactly as the plan wrote it.
- **Files modified:** `scripts/platform-probes.mjs`
- **Committed in:** `6a1afd3`

---

**Total deviations:** 2 auto-fixed (1× Rule 2 missing functionality, 1× Rule 3 blocking)
**Impact on plan:** No scope creep and no criterion weakened. Deviation 1 is a consequence of running the plan's own SQL against a real database, documented rather than hidden. Deviation 2 is a guard that did not fire; its existence is what makes the branch's verdict trustworthy either way. **Every stated acceptance criterion is met as written.**

## Issues Encountered

**The project's most reliable planning defect was anticipated and did not cost anything.** This plan requires `grep -c "process.exit(" scripts/platform-probes.mjs` to return 0 while the same file must explain in prose that it never forces the process down — the exact shape that has fired fifteen-plus times here. The docblock was worded at authoring time as *"Forcing the process down is banned in this file"*, following the phrasing 05-01, 05-02 and 05-03 arrived at by correction. The grep returns 0 on the first attempt and was never weakened. The same discipline applied to the wording constraint: the package name appears in the probes document **once**, inside P3's verbatim SQL, and nowhere in prose — hand-checked with `grep -n`, as the plan instructed, rather than by widening a pattern.

**The re-run is not byte-identical to the committed run, and that is the probe working.** Two cells of P3 change because P5 and P6 changed them. A verification phrased as "re-run and diff" would have looked like a failure; the honest form is that the run exits 0, every verdict is unchanged, and the only fields that move are the two the document already says the run moved.

**Nothing in this plan measured retrieval.** No fixture was scored, no recall number was produced, and `eval/baselines/gate-runs.md` is deliberately empty. That is the plan's point: the space is declared before there is anything to fit it to.

## Known Stubs

None. Both artefacts are complete as written. `eval/baselines/gate-runs.md` having zero rows is not a stub — it is the required state of an append-only log at the moment it opens, and a row in it now would mean a gate run had happened before the space was declared.

## Requirement state (P7) — confirmed, not assumed

- **EVAL-02 — CLOSED.** The requirement's wording is "the configuration search space is declared **in writing before the first gate run**, and every gate re-run is logged with its configuration and date". Both halves are satisfiable now and both are satisfied: `05-SEARCH-SPACE.md` carries `**Declared:** 2026-08-30`, enumerates twelve knobs with the cap arithmetic, and `eval/baselines/gate-runs.md` exists with the prescribed header and zero rows. A declaration is complete when it is written and dated; there is no later observation that could close it more.
- **LEX-05 — not closed, and its inputs got better.** All three arms are confirmed *runnable* on this platform. Which one wins is measured in 05-07 onward.
- **EVAL-01 / EVAL-04 / EVAL-06 / HARN-07 — untouched.** No measurement was taken.
- **Nothing else closes. No code was written.** `lib/`, `app/`, `components/` and `supabase/` are byte-identical to `5d582e7`'s parent for those paths.

## Next Phase Readiness

**Ready for 05-05.** The three facts 05-07 and 05-09 were told to expect are all measured and committed:

1. **`pgvector extversion = 0.8.2`** (P4).
2. **PGroonga bigram-splits Cyrillic — yes, on the default `TokenBigram`** (P5), so the third arm survives to its time-boxed session.
3. **P2's error text confirms the dictionary branch closed** (P2), naming the exact `tsearch_data` path.

**One thing 05-07 / 05-09 inherit, recorded in `deferred-items.md`:** `pgroonga` and `pg_trgm` are installed on the hosted project and no migration declares them. The migration that adopts the winning arm is where that is reconciled.

**Untouched, as required:** `supabase/migrations/`, `lib/`, `app/`, `components/`. `npm test` is 197 pass / 0 fail, unchanged from 05-03.

## Self-Check: PASSED

All four created files exist on disk; both task commits (`6a1afd3`, `5d582e7`) are in `git log`.

Measured, not asserted:

- `npm run probes:platform` — **exit 0**, six probe headings (`P1`…`P6`), verdicts table printed
- `grep -c "probes:platform" package.json` — 1
- `wc -l 05-PLATFORM-PROBES.md` — **463** (minimum 60)
- literals present in the probes document: `pg_available_extensions` 1, `pgroonga_tokenize` 1, `show_trgm` 3, `extversion` 4
- the probes document records `extversion = 0.8.2`, the value P4 returned
- `grep -c "process.exit(" scripts/platform-probes.mjs` — **0**
- `grep -rniE "\bbm25\b|paradedb"` over `05-PLATFORM-PROBES.md`, `05-SEARCH-SPACE.md`, `eval/baselines/gate-runs.md` — **nothing**
- `grep -n "pg_search" 05-PLATFORM-PROBES.md` — **exactly one line**, P3's verbatim SQL; never in prose. Hand-checked, not grep-widened
- `wc -l 05-SEARCH-SPACE.md` — **198** (minimum 70); line 3 is `**Declared:** 2026-08-30`
- twelve knob rows: **4 `IN THE SPACE` + 8 `FIXED`**
- literals in the search space: `m = 5`, `30/40`, `23/40`, `0.75`, `exact two-sided`, `pMid`, `Wilson`, `SUBGROUP`, `held-out`, `rrf_k`, `gate: fail — accept` — all present; the plan's own `node -e` verification prints `ok`
- `eval/baselines/gate-runs.md` — header row exactly `| run | date | commit | mechanism | N | bitmask | reranker | recall@5 | N/40 | b | c | p | notes |`, **zero data rows**
- `git log -2 --format=%s | grep -niE "\bbm25\b|paradedb|pg_search"` — nothing
- `git status --short -- lib app components supabase` — **empty**
- `git log --oneline -- lib/rag/text/lexical.ts 'supabase/migrations/0002*'` — **empty**; neither path exists, so the search space's date precedes them by construction
- `npm test` — **197 pass / 0 fail** (unchanged from 05-03)

---
*Phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument*
*Completed: 2026-08-30*

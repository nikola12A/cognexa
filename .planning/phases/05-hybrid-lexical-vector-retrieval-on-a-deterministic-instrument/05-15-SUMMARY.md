---
phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
plan: 15
subsystem: testing
tags: [held-out, eval-03, eval-01, refuse-04, fuse-09, gate-verdict, phase-close, d-10]

# Dependency graph
requires:
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 14
    provides: "eval/fixtures/heldout-bg-prilojenie6.json, eval/fixtures/heldout-bg-niche.json — 20 user-reworded questions, D-09/D-10 guard machinery"
provides:
  - "eval/baselines/heldout-bg-prilojenie6-result.json, heldout-bg-niche-result.json, heldout-bg-result.json (merged) — the one scored held-out run"
  - "eval/receipts/heldout-01db4a8d….json, heldout-c43b5ba4….json — the two committed run-once receipts"
  - "eval/baselines/gate-runs.md row 4 — the held-out run logged, not counted against m<=5"
  - "05-RESULTS.md — the phase verdict against all five ROADMAP success criteria"
  - "REQUIREMENTS.md — all 34 Phase 5 requirement IDs closed with measured outcomes"
affects: [Phase 6]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A held-out set that diverges from its frozen-40 counterpart at non-overlapping Wilson intervals is reported as D-10 overfitting, not re-tuned against"
    - "A criterion written with two declared passing outcomes (met, or honestly-unmet-with-evidence) closes as Complete on either outcome — the checkbox tracks whether the measurement happened and was honest, not whether the favorable branch fired"

key-files:
  created:
    - eval/baselines/heldout-bg-prilojenie6-result.json
    - eval/baselines/heldout-bg-niche-result.json
    - eval/baselines/heldout-bg-result.json
    - eval/receipts/heldout-01db4a8d1c7c367c61de819322d8ba43f7c4cdf2dbac53fea8abbe57c495824b.json
    - eval/receipts/heldout-c43b5ba455ca736e08d6b6e29ef1fb840d1151ff369a9c012f28384207d6cde6.json
    - .planning/phases/05-.../05-RESULTS.md
  modified:
    - eval/baselines/gate-runs.md
    - .planning/REQUIREMENTS.md
    - .planning/ROADMAP.md
    - .planning/STATE.md

key-decisions:
  - "The held-out result (8/20=0.400, Wilson [0.219,0.613]) is reported against the frozen 40's own interval ([0.652,0.895]) as non-overlapping and named explicitly as overfitting (D-10), rather than treated as a smaller/noisier version of the same number — the two populations are questions, not repeated draws of the same test"
  - "gate:fail — accept closes the phase without touching EVAL_RECALL_AT_5_GATE in lib/rag/config.ts, holding the same precedent Phase 3 set (0.8 gate recorded failed, not lowered to 0.7)"
  - "REFUSE-04 is marked Complete, not Pending or failed, because 05-REFUSAL.md's honestly-unmet outcome is one of the criterion's two pre-declared passing forms — ticking it tracks the measurement being honest, not a specific branch winning"
  - "The fusion-only=10 count reported in the frozen-40 arm attribution is named explicitly in 05-RESULTS.md as the reranker's work, not RRF's, because the lexical arm is off in the shipped/frozen configuration — the label is produced by unmodified attribution code and would be misread as hybrid fusion without this note"

patterns-established:
  - "A phase that fails its own held-out gate still gets a full, positive-toned MET verdict on every criterion that measures the process (instrument trustworthy, arm proven, attributable, refusal honestly measured) — only the outcome that was declared conditional on the held-out result (FUSE-09) is marked Not met"

requirements-completed: [EVAL-01, EVAL-03, REFUSE-04]

# Metrics
duration: ~1h10min (this session, Task 1 authorization through Task 3 close)
completed: 2026-09-14
---

# Phase 5 Plan 15: The Gate Run, Reported in Full, and the Phase Verdict — Summary

**Gate decision: `gate: fail — accept`.** The frozen 40 reached `32/40 = 0.800` (b=10, c=1, McNemar p=0.0117) — a real pass on its own. The held-out set of 20 new, user-reworded, post-freeze questions — run exactly once, as EVAL-03 requires — scored `8/20 = 0.400`, Wilson 95% [0.219, 0.613], which does **not** overlap the frozen 40's own [0.652, 0.895]. Per D-10 this is named overfitting, not noise, and the phase does not pass. `N/40` with `b`/`c`/`p`: **32/40, b=10, c=1, p=0.0117** (frozen 40) against **8/20** (held-out, blocks the gate). REFUSE-04 closes **honestly unmet (D-16)**: all four candidate refusal signals scored AUC ≤ 0.50 (three below chance), no usable operating point, gate 1 unchanged from v1.0 — a declared-passing outcome. **3 of 5** configurations were spent against the `m ≤ 5` budget on the frozen 40; the held-out run does not count against it.

## Performance

- **Duration:** ~1h10min, this session, start to phase close (Task 1 checkpoint authorization through Task 3 checkpoint close)
- **Tasks:** 3 of 3
- **Files modified:** 10 (6 created, 4 edited)

## Accomplishments

- **The held-out set was scored exactly once, per fixture, as designed.** `heldout-bg-prilojenie6.json` (12 questions) scored `4/12 = 0.333`; `heldout-bg-niche.json` (8 questions) scored `4/8 = 0.500`; merged via `eval:merge` (the same tool that combines the frozen 40's own two halves) to `8/20 = 0.400`. Both runs reported `identical: 3/3` on their `--repeat 3 --assert-identical` determinism proof. Each spent its own D-10 receipt (`eval/receipts/heldout-01db4a8d….json`, `heldout-c43b5ba4….json`), both committed.
- **The run-once guarantee was verified live, not assumed.** Immediately after scoring, re-running the identical `heldout-bg-prilojenie6.json` command was mechanically refused: `D-10 REFUSAL — this held-out set has already been scored on this corpus under this configuration`, naming the exact committed receipt and its `scoredAt` timestamp, exit code 1. Observed fresh, matching the same "observed, not asserted" discipline 05-14's negative controls established.
- **`05-RESULTS.md` (321 lines) reports the verdict against all five ROADMAP success criteria in full**, each opening `MET` / `NOT MET` / `MET, with the caveat…`. Sections 1–3 (instrument trustworthy, lexical arm proven alone, one-function attributability) all close MET with quoted evidence from the phase's own committed documents. Section 4 (the gate) is NOT MET — it carries the full EVAL-01 reporting form on both the frozen 40 and the held-out set: named `b`/`c` ids, exact and pMid McNemar p, both Wilson intervals with an explicit overlap statement, `m = 3 of 5`, per-subgroup and per-document `b`/`c`, hub-chunk histograms before/after, and arm attribution with the `fusion-only = 10` count explicitly relabeled as the reranker's contribution (the lexical arm is off in this configuration, so there is no RRF fusion happening under that label). Section 5 renders REFUSE-04 as honestly unmet with the four signals' AUCs and bootstrap CIs quoted. The automated verify check (required substrings, forbidden `bm25`/`paradedb`/`pg_search` wording) passed clean.
- **All 34 Phase 5 requirement IDs now carry a measured, non-Pending status** in `REQUIREMENTS.md`'s traceability table. 32 are Complete; `FUSE-09` is marked **Not met**, with an inline annotation naming the exact numbers and pointing at `05-RESULTS.md §4/§8`; `REFUSE-04` is marked Complete with an inline note that it closed via the honestly-unmet branch. The checkbox list above the traceability table carries the same annotations inline, not just in the table.
- **`ROADMAP.md` marks Phase 5 complete** with `exit gate FAILED and accepted`, the plan count at 15/15, and the Progress table row updated to match — mirroring the exact form Phase 3's own failed-and-accepted close used, per the plan's explicit instruction not to invent a new format.
- **`EVAL_RECALL_AT_5_GATE = 0.8` in `lib/rag/config.ts` was not touched** — verified by `grep -c` returning `1` — and the v1.1 gate threshold that failed lives untouched in `05-SEARCH-SPACE.md`, exactly as Phase 3's own precedent required.
- **The user's three checkpoint answers were recorded item by item, not collapsed**, both for Task 1 (pre-run conditions confirmed / run authorized / result accepted as final regardless of outcome) and Task 3 (gate result accepted / REFUSE-04 verdict accepted / gate decision accepted and phase closed) — see the two checkpoint exchanges in this session's transcript for the verbatim Bulgarian text.

## Task 1 checkpoint — verbatim record

**(a)** Yes — all three pre-run conditions confirmed satisfied: freeze holds (`git diff <frozen_at_commit> HEAD -- lib/rag/ supabase/migrations/` exit 0), no receipt existed for either fixture, corpus fingerprint unchanged on live preflight for both.
**(b)** Yes — authorized the single scored run for both fixtures, each with its own receipt, combined via `eval:merge`.
**(c)** Yes — accepted the result as final regardless of outcome, explicitly stating in advance that a result materially below 0.800 would be treated as an overfitting finding closing `gate: fail — accept`, with no second round of tuning and no second held-out set.

## Task 3 checkpoint — verbatim record

**(a)** Accepted §4's gate result as reported — 32/40 on the frozen 40, 8/20 on held-out, non-overlapping intervals, confirmed as real overfitting rather than noise; this is exactly what the held-out set exists to catch.
**(b)** Accepted §5's REFUSE-04 verdict (honestly unmet / D-16) as a valid, pre-declared outcome — none of the four signals separate the populations in Bulgarian; gate 2 (the model's own marker) remains the only real net, as in production today.
**(c)** Accepted §8's gate decision (`gate: fail — accept`) and closed the phase, holding the Phase 3 precedent of not lowering the threshold retroactively; the reranker remains available as a future lever pending a production key.

## Next Phase Readiness

Phase 6 (Per-Client Document Scoping) is next. It inherits, unresolved on purpose: the `hnsw.iterative_scan` question (settled by Phase 6's own `explain` probe, SCOPE-14), `listChunkHeadingPaths` as SCOPE-06's one-file target, and `SCOPE-15`'s obligation to re-run these exact fixtures — now including the held-out 20, not just the frozen 40 — once scoping ships. The reranker stays measured-not-shipped pending a production Cohere key (D-12, still open, unrelated to this close). `05-RESULTS.md §9` is the authoritative carried-forward list.

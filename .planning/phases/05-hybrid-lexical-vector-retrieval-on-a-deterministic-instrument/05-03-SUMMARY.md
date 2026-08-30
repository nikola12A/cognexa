---
phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
plan: 03
subsystem: testing
tags: [evaluation-harness, statistics, mcnemar, wilson, recall, reporting, rag]

# Dependency graph
requires:
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 02
    provides: the frozen query-embedding cache, the corpus fingerprint gate, the config stamp, the declared tiebreak, a runner that reports rather than judges
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 01
    provides: eval/ at the repository root, the 40 questions labelled concrete/conceptual, the frozen corpus
provides:
  - scripts/lib/stats.mjs — exact two-sided McNemar, mid-p, Wilson intervals, hub histogram; pure and dependency-free
  - tests/stats.test.mjs — the arithmetic pinned to the values PITFALLS.md committed
  - EVAL_REPORT_TOP_K / EVAL_RECALL_CUTOFFS — one retrieval per question, sliced for every cutoff
  - recall@1/@5/@10/@20 nested by construction, the named reranker ceiling, mrrAt20, the concrete/conceptual split
  - the hub-chunk histogram, printed and serialised on every scored run
  - npm run eval:compare — the seven-block named A/B between two committed baseline files
  - records[].questionType — the label eval:compare needs to name WHICH questions flipped
affects: [05-04, 05-05, 05-06, 05-07, 05-10, 05-13, 05-14, 05-15, EVAL-01, EVAL-02, EVAL-04, EVAL-06, FUSE-08]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "The number the milestone closes on is computed by a file with zero imports, so the arithmetic is auditable by reading it rather than by trusting a changelog"
    - "One retrieval, sliced — nested metrics are a property of the code path, not of a convention anyone has to remember"
    - "A statistic that existed before a widening keeps its old definition and the new one gets a new name (mrr / mrrAt20)"
    - "A subgroup block is OMITTED when a label is missing, never bucketed as 'other' — a silent bucket is how a non-regression rule stops covering half its rows"
    - "A reporting tool refuses only when no honest comparison exists; a bad result is still exit 0"

key-files:
  created:
    - scripts/lib/stats.mjs
    - tests/stats.test.mjs
    - scripts/eval-compare.mjs
  modified:
    - lib/rag/config.ts
    - scripts/eval-retrieval.mjs
    - package.json
    - .planning/phases/05-.../deferred-items.md

key-decisions:
  - "`mrr` stays truncated at the headline cutoff and `mrrAt20` is a NEW field — redefining `mrr` at depth 20 would have made v1.0's 0.337 and every future figure incomparable while both were called MRR"
  - "The config stamp records topK = 20, the depth actually searched, not the headline cutoff — a stamp saying 5 while retrieving 20 makes two genuinely different runs compare as identical"
  - "records[].questionType was added to the runner's output: eval:compare is a pure function of two committed files, so a label living only in the fixture cannot reach it"
  - "eval:compare exits 0 for any completed comparison in either direction; non-zero is reserved for refusals (fingerprint mismatch, unreadable file, disjoint id sets)"
  - "recall@10 and @20 are reported as `n/a (depth)` for a file whose run searched shallower, rather than counted from ranks that could not exceed 5"
  - "The per-question hit cell has THREE states — ✓ / ~ / ✖ — because `~` (retrieved but below the headline) is exactly the population the reranker ceiling aggregates"

patterns-established:
  - "A control that only ever exercises the null case is vacuous: the b/c, McNemar and SUBGROUP REGRESSION paths were driven with a synthesised after-file carrying real flips, not only with a file compared against itself"
  - "An override flag writes its warning into the report BODY, not only to stderr, so it survives a redirect into a committed file"

requirements-completed: [HARN-05, HARN-06, EVAL-05]

# Metrics
duration: 27min
completed: 2026-08-30
---

# Phase 5 Plan 03: The Instrument's Reporting Summary

**A scored run now retrieves once at depth 20 and reports recall@1/@5/@10/@20 nested by construction, the reranker's ceiling as its own named figure, the concrete/conceptual split and the hub-chunk histogram; and `npm run eval:compare` turns two committed baseline files into a report that names which questions flipped in each direction, gives the exact McNemar p-value and both Wilson intervals, and refuses outright across a corpus change.**

## Performance

- **Duration:** 27 min
- **Started:** 2026-08-30T17:33:00Z
- **Completed:** 2026-08-30T18:00:00Z
- **Tasks:** 3 of 3
- **Files modified:** 7 (3 created, 4 edited)

## Accomplishments

- **The single most important measurement of this plan: widening the retrieval from depth 5 to depth 20 did not move a single reported number.** `recall@5 = 0.600 / recall@1 = 0.200 / MRR = 0.337` on `eval-bg-prilojenie6` and `0.550 / 0.200 / 0.348` on `eval-bg-niche` — the same digits 05-02 committed, and the same digits v1.0 shipped. The one-retrieval-sliced change is therefore a pure widening of what is *observed*, not a change to what is *measured*.
- **HARN-06 closed, and it produced a real finding rather than a formality.** The reranker ceiling — `recall@20 − recall@5` — is **0.300** on prilojenie-6 (6 of 20 questions are retrieved and merely ranked 6-20) and **0.350** on the НАП document (7 of 20). HARN-06 existed to answer one question in advance: if the ceiling were 0, FUSE-08 could recover nothing and D-13 would apply without spending a session. **It is not 0.** The full-depth picture is `@1 0.200 → @5 0.600 → @10 0.800 → @20 0.900` on prilojenie-6; nine questions in ten are somewhere in the list.
- **A second, unasked-for finding fell out of the subgroup split.** `eval-bg-niche` divides **concrete 13 @ 0.769 / conceptual 7 @ 0.143** — one hit in seven on the conceptual half of the document the target customer actually works with. `prilojenie-6` is far flatter (0.636 / 0.556). The v1.0 claim that "misses cluster on conceptual" is not uniform across documents; on the НАП document it is close to total. Recorded, not acted on.
- **HARN-01 got stricter for free.** The identity key compares the ordered list of content hashes, so it now compares **20** hashes per question instead of 5. `--repeat 3 --assert-identical` still reports `identical: 3/3 runs, 20/20 questions` on both fixtures — the determinism 05-02 established holds four times deeper into the result list than it was ever tested.
- **EVAL-01's machinery is committed and unit-tested against numbers that were computed elsewhere.** `tests/stats.test.mjs` transcribes the Wilson intervals and the McNemar table from `research/PITFALLS.md` §§ 0.2 and 0.4 by hand rather than recomputing them, so a drift in the implementation fails the test instead of quietly agreeing with itself. The suite went 182 → 197 pass, 0 fail.
- **`match_chunks` and `supabase/migrations/` are untouched**, as the ROADMAP's step-2 rule requires. `git diff 762b793..HEAD -- supabase/migrations/ lib/rag/retrieve/index.ts` is empty; the only retrieval-adjacent change in this plan is the pair of config constants the plan authorised.

## Task Commits

1. **Task 1 (RED): failing tests for the gate's statistical arithmetic** — `4504cd5` (test)
2. **Task 1 (GREEN): exact McNemar, mid-p, Wilson and the hub histogram** — `408b113` (feat)
3. **Task 2: at-1/5/10/20 from one retrieval, reranker ceiling, hub histogram, subgroups** — `3f9d9b3` (feat)
4. **Task 3: `npm run eval:compare` — the named A/B report** — `a0bd5f7` (feat)
5. **Four deferred findings recorded** — `2691fb2` (docs)

No REFACTOR commit: the GREEN implementation is the arithmetic verbatim from 05-RESEARCH § 6.1 plus one new function, and there was nothing to clean up that would not have been a change to the numbers.

## Files Created/Modified

- `scripts/lib/stats.mjs` (127 lines) — `mcnemarExact`, `wilson`, `hubHistogram`. Zero imports, zero dependencies, verified by grep.
- `tests/stats.test.mjs` (217 lines) — 15 tests. Includes the anti-vacuity pair and a 441-case sweep asserting `p >= pMid` and both in `[0, 1]`.
- `scripts/eval-compare.mjs` (476 lines) — `npm run eval:compare`; seven blocks; no database, no retrieval.
- `lib/rag/config.ts` — `EVAL_REPORT_TOP_K = 20` and `EVAL_RECALL_CUTOFFS`, each with its reason in its own docblock.
- `scripts/eval-retrieval.mjs` — one retrieval at the declared depth, the four cutoffs, the ceiling, `mrrAt20`, the subgroup block, the hub histogram (on the unanswerable branch too), `records[].questionType`, a three-state hit cell, and a fifth design rule in the file docblock.
- `package.json` — `eval:compare`.
- `deferred-items.md` — four new entries (see § Deferred Issues).

## Decisions Made

1. **`mrr` keeps its old meaning; `mrrAt20` is a new field.** The headline MRR is computed with the reciprocal rank truncated at the headline cutoff, which is exactly what every MRR figure recorded before this plan meant — v1.0's `0.337` was taken from a depth-5 run. Redefining `mrr` at depth 20 would have produced `0.373` under the same name, and the next person to compare a v1.0 note against a v1.1 file would have read a 0.036 "improvement" that is entirely an artefact of the harness. `mrrAt20` is the figure to tune on, per PITFALLS § 0.6's recommendation to use a development signal that is not the gate metric.
2. **The config stamp records `topK: 20`, the depth actually searched.** It previously recorded the requested `--k`. Leaving it would have meant a 05-02 baseline (searched at 5) and a 05-03 baseline (searched at 20) comparing as "config stamp: identical in every field" across a genuinely different retrieval. The stamp's job is to record HOW the run searched.
3. **`recall@10` and `@20` print `n/a (depth)` for a file that searched shallower.** `eval-compare` derives every cutoff from `record.rank`, and in a depth-5 file no rank can exceed 5 — so counting would print recall@5 three more times under three different names. The tool reads the depth out of `summary.reportTopK ?? configStamp.topK ?? summary.k` and refuses to report past it.
4. **The subgroup block is omitted, never bucketed.** If a single pair lacks `question_type` the whole block is dropped with a count of how many are unlabelled. Verified on `eval-crosslingual-en-bg.json`: `subgroup omitted — 10/10 pairs carry no question_type`. A silent "other" bucket is how the non-regression clause would stop covering half its rows without erroring.
5. **`eval:compare` exits 0 for any completed comparison, in either direction.** The runner already stopped rendering verdicts in 05-02; a comparison tool that exits 1 on a bad result is the same defect one layer up, and would make `eval:compare` unusable inside any script. Non-zero is reserved for three refusals: fingerprint mismatch without the override, an unreadable or record-less file, and disjoint question-id sets.
6. **The `--allow-fingerprint-mismatch` warning is written into the report body.** Not only to stderr. A comparison redirected into a committed baselines note would otherwise carry no trace that it spanned a corpus change.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `eval:compare` cannot name a question's `question_type` — the label was not in the file**

- **Found during:** Task 3
- **Issue:** The plan requires the discordant block to "print each id with its `question_type` beside it", and in the same paragraph requires `eval-compare.mjs` to be a **pure function of two committed `--json` files**. Those two could not both be true: the runner's records carried `id`, `question`, `note`, `expected_content_sha256`, `expected_excerpt`, `rank`, `top1`, `hitSim`, `hit`, `tookMs` and `results` — and no label. The label existed only in the fixture (which the compare tool is forbidden to read, and which may have moved since) and as an *aggregate* in `summary.subgroups` (which names no questions).
- **Fix:** `records[].questionType` is now written by `eval-retrieval.mjs`, copied from the pair. `eval-compare.mjs` reads it from whichever side has it. This also makes the per-subgroup `b`/`c` split possible at all, which EVAL-04's non-regression clause needs.
- **Files modified:** `scripts/eval-retrieval.mjs`
- **Verification:** `p6-01 (concrete), p6-06 (concrete), p6-08 (conceptual), …` printed in the discordant block of the synthesised control comparison
- **Committed in:** `a0bd5f7`

**2. [Rule 2 - Missing critical functionality] A depth-blind `eval:compare` would have printed recall@5 three times under three names**

- **Found during:** Task 3
- **Issue:** The plan's aggregate block asks for recall@1/@5/@10/@20 before and after. Every baseline file written before this plan — including the two `eval/baselines/v1.0/` sets and anything 05-02 produced — was measured at depth 5. Deriving @10 and @20 from ranks in such a file returns exactly the @5 figure, because no rank can exceed the depth searched. A reader comparing an old baseline against a new one would have seen `recall@20  0.600 → 0.900  +0.300` and read it as a retrieval improvement, when 0.600 is not a measurement at all.
- **Fix:** `depthOf(file)` reads the searched depth from the file's own stamp; any cutoff beyond it reports `n/a (depth)` in the text report and `null` in the JSON.
- **Files modified:** `scripts/eval-compare.mjs`
- **Committed in:** `a0bd5f7`

**3. [Rule 2 - Missing critical functionality] The hub histogram was specified only for the recall branch**

- **Found during:** Task 2
- **Issue:** The plan's must-have says "the hub-chunk histogram is reported on **every** scored run", but the summary object it prescribes lives in the `kind === 'recall'` branch. `kind: 'unanswerable'` runs are scored too — they produce the negative population the D-15 separator is calibrated against — and they are the runs where hub concentration is most diagnostic, since a hub chunk that absorbs top-5 slots for questions with no answer is a hub chunk absorbing them for everything.
- **Fix:** `hubHistogram` is computed once, before the branch, and both branches serialise and print it. Verified on `eval-unanswerable-bg.json`: the top slot is `prilojenie-6.pdf #17 x5` — the same chunk that heads the answerable run's histogram at `x6`.
- **Files modified:** `scripts/eval-retrieval.mjs`
- **Committed in:** `3f9d9b3`

**4. [Rule 2 - Missing critical functionality] `--k` past the retrieval depth was silently satisfiable**

- **Found during:** Task 2
- **Issue:** With retrieval fixed at 20, `--k 40` would have computed a "recall@40" from a 20-deep list and printed it as a headline. That is the same class of error as deviation 2, reachable from the command line.
- **Fix:** `--k` greater than `EVAL_REPORT_TOP_K` fails with a named message stating that raising the depth is a change to what is measured, not to how it is reported, and that it is a re-baseline event.
- **Files modified:** `scripts/eval-retrieval.mjs`
- **Committed in:** `3f9d9b3`

---

**Total deviations:** 4 auto-fixed (3× Rule 2 missing functionality, 1× Rule 3 blocking)
**Impact on plan:** No scope creep. Deviation 1 is the plan's own Task 3 requirement made reachable; 2 and 4 are the plan's nesting guarantee defended at the two boundaries it can be crossed; 3 is the plan's own must-have applied to the branch it was written outside of. **Every stated acceptance criterion is met as written**, with one added field (`records[].questionType`) and no criterion weakened.

## Issues Encountered

**The project's most reliable planning defect did not fire this time, and that is worth recording.** This plan prescribes `grep -c "process.exit(" scripts/eval-compare.mjs` returns 0 and `grep -cE "createClient|postgres-meta|SUPABASE"` returns 0, while also asking the file to explain in prose that it opens no database connection and never forces the process down. That is the exact shape of the trap that has fired fifteen-plus times in this project. It was avoided at authoring time by wording the docblock as "forcing the process down is banned in this file" and "it opens no database connection and performs no retrieval" — the same phrasings 05-01 and 05-02 arrived at by correction. **Neither grep was weakened; both return 0 on the first attempt.**

**The self-comparison control is vacuous on its own, and was not relied on.** Comparing `.tmp-a.json` against `.tmp-b.json` gives `b=0, c=0, p=1` — which exercises the McNemar `n === 0` early return, the "no discordant pairs" print path, and nothing else. The `SUBGROUP REGRESSION` token, the named lists, the `pMid` arithmetic and the per-subgroup `b`/`c` split would all have shipped untested. A synthesised "after" file was built in the scratchpad by promoting five real misses to rank 1 and demoting three real hits out of the top 5, giving `b=5, c=3, n=8, exact p = 0.7266, mid-p = 0.5078`, `concrete 0.636 → 0.727 (b=3 c=2)`, `conceptual 0.556 → 0.667 (b=2 c=1)` and a fired `SUBGROUP REGRESSION` naming `p6-02, p6-03`. The p-value was checked by hand: `n=8, x=3`, `Σ C(8,i)/2⁸ for i≤3 = 93/256 = 0.36328`, doubled = `0.72656`. This is the 05-02 lesson applied without having to relearn it — a control that passes for the wrong reason is worse than none.

**The `conceptual` subgroup on the niche fixture is 7 questions and therefore cannot block.** The non-regression clause is "no subgroup of **at least 10** questions may lose more than one". At n=7 the clause is silent by construction, which means the weakest measured half of the corpus (0.143) is the half the rule cannot protect. That is the rule working as specified, not a defect — but it is written down in `deferred-items.md` because it will matter in 05-13.

## Known Stubs

None. Every artefact was executed against the hosted project: both fixtures were scored and repeated three times each, the unanswerable and cross-lingual branches were run, and `eval:compare` was driven through all five of its exit paths plus a synthesised real-flip comparison.

The `attribution` block prints `arm attribution: unavailable (this baseline predates the fused columns)` — that is **not** a stub. The plan requires it printed rather than omitted, because a `fusion-only` count of 0 with recall unchanged is the exact signature of a lexical index that silently matches nothing, and a missing block hides that. It fills in 05-13.

## Requirement state (P7) — confirmed, not assumed

- **HARN-05 — CLOSED.** `npm run eval:compare` produces all seven blocks, names the flipped questions with their types, reports exact McNemar `p` and `pMid` and both Wilson intervals, and refuses across a corpus fingerprint change. All four refusal paths and the override were run.
- **HARN-06 — CLOSED.** @10 and @20 are reported beside @5 from one retrieval, nested by construction (verified `0.200 ≤ 0.600 ≤ 0.800 ≤ 0.900`), with the reranker ceiling as its own named printed figure carrying a one-line interpretation.
- **EVAL-05 — CLOSED.** The hub histogram is printed and serialised on every scored run, answerable and unanswerable, and `eval:compare` diffs the two top-5 lists with a per-chunk count delta.
- **EVAL-01 — PENDING, on purpose.** The reporting format exists and is unit-tested, but **no gate result has been produced to report**. The requirement is about how the *result* is stated; it closes in 05-15. Ticking it now would claim a number that does not exist.
- **EVAL-04 — still open, and its tooling landed here.** The subgroup block and the non-regression clause are implemented and were fired on a synthesised control. EVAL-04 closes in 05-13, where a real before/after exists to apply them to.
- **EVAL-06 — untouched.** Arm attribution needs the fused columns; the block is printed empty and named.

## Next Phase Readiness

**Ready for 05-04.** The instrument now measures four cutoffs from one retrieval, states its own uncertainty, and can be pointed at two files and asked what changed — by name.

**Three things 05-04 and 05-06 inherit, all recorded in `deferred-items.md`:**

1. **The reranker ceiling is 0.300 / 0.350, not 0.** FUSE-08 is not pre-empted and D-13 does not apply on the ceiling alone. 05-04's declared search space (EVAL-02) can be written knowing this.
2. **The per-document subgroup label is fixture-level.** It is exact for one-fixture files and silently degenerates on a combined 40-question file — which is what the milestone gate is actually scored on. The fix is small and belongs where the combined file is first produced.
3. **The tenant question from 05-02 is unchanged.** Every number in this plan was again measured on `DEFAULT_TENANT_ID` (6 documents / 144 chunks, fingerprint `474e2cc87853…`).

**Untouched, as required:** `supabase/migrations/`, `match_chunks`, `lib/rag/store/`, `lib/rag/retrieve/`. The only non-script change is the two config constants the plan authorised.

## Self-Check: PASSED

All three created files exist on disk; all five commits (`4504cd5`, `408b113`, `3f9d9b3`, `a0bd5f7`, `2691fb2`) are in `git log`.

Measured, not asserted:

- `npm run typecheck` — exits 0
- `npm test` — **197 pass / 0 fail** (was 182)
- `node --test tests/stats.test.mjs` — 15 pass / 0 fail
- `npm run eval:retrieval -- eval/fixtures/eval-bg-prilojenie6.json --frozen … --repeat 3 --assert-identical` — exit 0, `identical: 3/3 runs, 20/20 questions`, `recall@5 0.600 (12/20)`, `MRR 0.337`
- the same on `eval-bg-niche.json` — exit 0, `identical: 3/3 runs, 20/20 questions`, `recall@5 0.550 (11/20)`, `MRR 0.348`
- `summary.recallAt` = `{"1":0.2,"5":0.6,"10":0.8,"20":0.9}`, non-decreasing; `rerankerCeiling` equals `recallAt["20"] − recallAt["5"]`; `subgroups.concrete.n + subgroups.conceptual.n === summary.pairs` (11 + 9 = 20)
- stdout carries the literals `recall@10`, `recall@20`, `reranker ceiling`, `hub chunks`
- `eval:compare` on a file against itself — exit 0, `b = 0  c = 0  n = 0`, `exact p = 1.0000`, all seven JSON keys present
- `eval:compare` across a drifted `corpusFingerprint.hex` — **exit 1**; with `--allow-fingerprint-mismatch` — **exit 0** with the warning in the report body
- `eval:compare` on disjoint question ids — **exit 1**; on an unreadable path — **exit 1**
- `eval:compare` on a synthesised real-flip file — exit 0, `b=5 c=3 n=8 p=0.7266 pMid=0.5078`, `SUBGROUP REGRESSION` fired
- `grep -c` on `scripts/lib/stats.mjs`: `export function mcnemarExact` 1, `export function wilson` 1, `export function hubHistogram` 1, `^import` **0**, `require(` **0**
- `grep -c` on `scripts/eval-compare.mjs`: `SUBGROUP REGRESSION` 1, `process.exit(` **0**, `createClient|postgres-meta|SUPABASE` **0**; 476 lines
- `grep -c "EVAL_REPORT_TOP_K = 20" lib/rag/config.ts` — 1; `grep -c "eval:compare" package.json` — 1
- `git diff 762b793..HEAD -- supabase/migrations/ lib/rag/retrieve/index.ts` — empty

---
*Phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument*
*Completed: 2026-08-30*

---
phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
plan: 06
subsystem: testing
tags: [evaluation, baseline, recall, mrr, mcnemar, falsification, lexical-overlap, tenant-isolation, checkpoint]

# Dependency graph
requires:
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 02
    provides: "frozen query-embedding cache, corpus fingerprint gate, config stamp"
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 03
    provides: "recall@1/@5/@10/@20, MRR, reranker ceiling, hub histogram, exact McNemar, eval:compare"
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 05
    provides: "normalizeForLexical — the function the overlap audit imports rather than reimplements"
provides:
  - "eval/baselines/base-40.json — the committed combined baseline on the new instrument, 40 records, stamped"
  - "eval/baselines/base-p6.json, base-nap.json — per-fixture baselines, identical 3/3"
  - "eval/baselines/base-live-vectors-p6.json — the live-embedding control, run exactly once"
  - "scripts/eval-overlap-audit.mjs + npm run eval:overlap — the falsification test"
  - "eval/baselines/overlap-40.json — the overlap cross-tabulation"
  - "05-BASELINE.md — HARN-07's written divergence answer (Q1-Q4)"
  - "05-OVERLAP-AUDIT.md — the verdict on whether a lexical arm can reach the questions that miss"
  - "--tenant eval|<uuid> on eval-retrieval.mjs, threading D-03 through all four readers"
  - "scripts/lib/summarize.mjs — one implementation of the milestone's number, shared by runner and merge"
  - "measured: the miss-set did NOT move; every v1.0 rank reproduces on the new instrument"
  - "measured: the lexical arm is poorly aimed — 28 of 40 questions share no content term with their gold chunk"
  - "measured: the reranker ceiling is 0.325 combined, and the two documents' ceiling SHAPES differ"
affects: [05-07, 05-08, 05-09, 05-10, 05-12, 05-13, 05-15, FUSE-08, FUSE-09, REFUSE-04, HARN-04]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A falsification test is run against the phase's own premise before the phase's code exists"
    - "A degenerate pre-declared split is reported as degenerate, with the post-hoc cut printed beside it and labelled post-hoc"
    - "One implementation of the milestone's headline number, imported by every tool that reports it"
    - "The fingerprint gate is fired as a negative control before it is satisfied"

key-files:
  created:
    - scripts/eval-overlap-audit.mjs
    - scripts/lib/summarize.mjs
    - scripts/eval-merge.mjs
    - eval/baselines/base-40.json
    - eval/baselines/base-p6.json
    - eval/baselines/base-nap.json
    - eval/baselines/base-live-vectors-p6.json
    - eval/baselines/overlap-40.json
    - .planning/phases/05-.../05-BASELINE.md
    - .planning/phases/05-.../05-OVERLAP-AUDIT.md
  modified:
    - scripts/eval-retrieval.mjs
    - package.json
    - eval/fixtures/eval-bg-prilojenie6.json
    - eval/fixtures/eval-bg-niche.json
    - .planning/phases/05-.../deferred-items.md

key-decisions:
  - "The corpus stays at four documents and the unscoped fixtures are NOT re-run here — the frozen 40 are document_title-scoped, and the re-measured baseline proves the haystack size cannot move them"
  - "The baseline is measured on EVAL_TENANT_ID, not the default tenant — a fingerprint taken of one tenant beside ranks taken from another certifies the wrong corpus"
  - "The pre-declared median split is reported as degenerate rather than replaced, with the one non-degenerate cut printed beside it and labelled post-hoc"
  - "This baseline does NOT count against the m <= 5 gate budget; gate-runs.md still has zero rows"

patterns-established:
  - "A measurement that contradicts the project record names both documents and says which one it supports"
  - "b=0, c=0 on aggregates does not license the claim that the identity key agrees — check the identity key"

requirements-completed: [HARN-07]

# Metrics
duration: ~50min execution + one checkpoint round trip
completed: 2026-09-01
---

# Phase 5 Plan 06: The Step-2 Gate Summary

**The v1.0 baseline re-measured on the deterministic instrument with the miss-set unmoved — every individual question that failed in v1.0 fails now, and every rank at or below 5 reproduces — alongside a falsification audit that fired against this phase's own premise and found the lexical arm poorly aimed, with the user unblocking retrieval changes on that known.**

## The two sentences the plan asked to be put at the top rather than buried

**The miss-set did not move.** The symmetric difference between the v1.0 miss ids and the current miss ids is **empty on both fixtures**. There is no divergence to attribute, and `05-BASELINE.md`'s divergence ladder says so explicitly instead of filling itself in.

**The reranker ceiling is not zero — it is 0.325 combined.** 13 of 40 questions are already retrieved at depth 20 and merely ranked 6-20. FUSE-08 / D-12 is not pre-empted, and D-13's honest close is not yet forced.

## Performance

- **Duration:** ~50 min of execution, plus a checkpoint round trip that spanned a session rate-limit reset
- **Tasks:** 3 of 3
- **Files modified:** 15 (10 created, 5 edited)

## Accomplishments

- **HARN-07 closed on its literal wording.** The criterion was never "0.600 again" — it was *the same individual questions failing*. Both hold:
  - `prilojenie-6` misses, v1.0 and now: `p6-01, p6-06, p6-08, p6-09, p6-11, p6-14, p6-17, p6-19`
  - НАП misses, v1.0 and now: `n02, n03, n04, n05, n10, n11, n15, n16, n18`
  - Every individual rank at or below 5 also reproduces.
- **The headline numbers reproduce digit for digit.** `prilojenie-6` **0.600** (12/20, MRR 0.337), НАП **0.550** (11/20, MRR 0.348), combined **23/40 = 0.575** (MRR 0.342). Both frozen fixture runs reported `identical: 3/3 runs, 20/20 questions`.
- **The full ladder is now known for the first time.** Combined: `@1 0.200 → @5 0.575 → @10 0.700 → @20 0.900`. Per document the ceilings are 0.300 and 0.350 — but their **shapes differ, and that is new**: `prilojenie-6` climbs 0.600 → 0.800 → 0.900 across @5/@10/@20, while НАП is nearly flat to @10 (0.550 → 0.600) and then jumps to 0.900. **A top-10 reranker recovers one question on НАП; a top-20 one recovers seven.** That distinction is a 05-13 tuning input, not a footnote.
- **THE FINDING OF THIS PLAN: the falsification test fired against the milestone's own premise.** The audit's verdict, in the declared verbatim form: **"The lexical arm is poorly aimed, and the milestone's premise is wrong for these questions."** 28 of 40 questions share no content term with their gold chunk after normalisation; **12 of the 17 misses have zero lexical purchase.** Stable across the whole declared truncation sweep (N=4 gives 26/11, N=6 gives 28/12), so LEX-06 cannot rescue it.
- **The contradiction in the project record is settled by name.** `MILESTONES.md` § Known Gaps ("the misses are overwhelmingly cases lexical matching would catch") is **contradicted**. `PROJECT.md` and the v1.0 error analysis (misses cluster on conceptual questions) are **supported**: conceptual carries both the higher miss rate (**10/16 = 62.5 %** vs concrete **7/24 = 29.2 %**) and the lower mean overlap (0.0229 vs 0.1606).
- **The arithmetic consequence, recorded now rather than discovered at the gate.** The gate needs **+7**; only **5** of the 17 misses have any lexical purchase at all. **A perfect lexical arm alone reaches 28/40 = 0.700 and does not pass.** The user accepted the phase on exactly this basis — see the checkpoint answers below.
- **The live-embedding measurement this project has never had.** On recall, nothing moved: `b=0, c=0, exact McNemar p=1.0000`. But on the HARN-01 identity key rather than on aggregates, **2 of 20 candidate lists differ**, and the two causes are different in kind. See § The two HARN findings.
- **The D-03 tenant seam is now reachable from the runner.** `--tenant eval|<uuid>` threads through all four readers that accept it — the corpus fingerprint, `listDocuments`, `findExistingContentHashes` and `searchChunks`. The fingerprint gate was **fired as a negative control first** (exit 1, naming all five drifted fields) before it was satisfied at `64a114fe7592…`.
- **No retrieval behaviour changed.** `git diff 944e5c4..HEAD -- supabase/migrations/ lib/` is empty. `match_chunks` is byte-identical to v1.0, `supabase/migrations/` holds only `0001_init.sql`, `eval/baselines/gate-runs.md` still has zero rows, `m = 0 of 5`. Typecheck clean, 215/215 tests pass.

## Task Commits

1. **Task 1: Re-measure the baseline on the new instrument (HARN-07)** — `f121b83` (feat)
2. **Task 2: The lexical-overlap falsification audit** — `8595682` (feat)
3. **Resolve the two parked decisions, record four findings** — `391d1a3` (docs)

**Task 3 is the checkpoint** and produced no code commit by design — its artefact is this summary.

## Step-2 gate — checkpoint answers

Recorded **item by item and verbatim**, per the plan's explicit instruction and the 04-09 precedent. The user was asked to answer (a), (b) and (c) individually rather than as one word, and did.

**(a) Do you accept the re-measured baseline, including any divergence explanation?**
> **APPROVED.** "Да — приемам го." The re-measured baseline is accepted. Miss-set identical to v1.0 on both fixtures, 0.600 / 0.550 / 23-40 reproduced digit for digit, no divergence to attribute. The instrument is comparable to v1.0 and that is now the reference.

**(b) Do you accept the overlap audit's verdict as the expectation the gate will be read against?**
> **APPROVED.** "Да — това е очакването." The verdict *"the lexical arm is poorly aimed, and the milestone's premise is wrong for these questions"* is accepted as the expectation the gate will be read against — **accepted with the arithmetic in full view: a perfect lexical arm alone reaches 28/40 = 0.700 and does not pass.** `MILESTONES.md`'s claim stands contradicted by measurement; `PROJECT.md`'s conceptual-clustering account stands supported. Neither statement is to be softened later in the phase.

**(c) Do you approve unblocking retrieval changes — the lexical columns, the migration and the fusion function?**
> **APPROVED.** "Да — продължавай." Retrieval changes are unblocked. 05-07 onward may proceed.

**Not blocked.** No `BLOCKED:` line applies; all three answers were affirmative and unconditional.

Two directions were attached to the approval and are recorded here because 05-13 reads this summary as its baseline:

1. **The reranker ceiling is the live path to the gate's +7, not the lexical arm** — and the two documents' differing ceiling shapes (above) must reach 05-13's tuning decisions, not merely sit in this file.
2. **`c` is the number to watch, not `b`** — RRF cannot promote a chunk the lexical arm never ranks, but it can demote one the vector arm had correctly placed at 6-11. That framing must survive into 05-13.

## The two HARN findings to carry into 05-10

**HARN-04 has its first observed instance.** `p6-18`'s chunks `#29` and `#9` score `0.3111` and `0.3116` — equal to four decimals in both runs — and swap positions 18 and 19 between the live and frozen runs. Nothing is wrong with the vectors; `match_chunks` has no secondary sort. `RETRIEVAL_TIEBREAK = 'document_id, chunk_index'` has been declared and stamped since 05-02 and **no SQL ordering site applies it.** It is harmless today only because the tie sits at position 18. **05-10's `Σ 1/(k+rank)` produces exact ties constantly, at every position** — which is why the requirement closes there, at three ordering sites.

**Live query embeddings are not bit-reproducible, and this is the standing argument for the frozen cache.**

    p6-17   cosine(frozen, fresh live) = 0.99138787
            4 of 1536 dimensions bit-identical, max per-dimension delta 1.59e-2
            14 of its 20 candidate positions reorder
    p6-06   cosine = 1.00005315, 395/1536 dims bit-identical, max delta 9.16e-5

Per-question maximum similarity delta: `p6-17` at 0.014302, then `p6-18` at 0.000449, and the other eighteen between 0.000037 and 0.000221 — **`p6-17` is 32× the next largest.** So `text-embedding-3-small` is usually reproducible for the same input and is not always. **It cost nothing today; at a gate that turns on one question, that is the draw, not a property.** `b=0, c=0` on aggregates does not license the claim that the identity key agrees.

## The committed numbers

### Combined 40 (`eval/baselines/base-40.json`)

| | @1 | @5 | @10 | @20 | ceiling | MRR | MRR@20 |
|---|---|---|---|---|---|---|---|
| **combined (40)** | 0.200 | **0.575** (23/40) | 0.700 | 0.900 | **0.325** | 0.342 | 0.372 |
| `prilojenie-6` (20) | 0.200 | **0.600** (12/20) | 0.800 | 0.900 | 0.300 | 0.337 | — |
| НАП (20) | 0.200 | **0.550** (11/20) | 0.600 | 0.900 | 0.350 | 0.348 | — |

Subgroups on the combined 40: **concrete** n=24, 17 hits, recall@5 0.708, recall@10 0.792, MRR 0.430. **conceptual** n=16, 6 hits, recall@5 0.375, recall@10 0.563, MRR 0.210.

Corpus fingerprint `64a114fe759214942854e5ac53dc923ec948d5225d828cd95f2447bb005a80b3` — tenant `00000000-0000-0000-0000-0000000000e7` (the **eval** tenant), 4 documents, 138 chunks, 138 embedded, `text-embedding-3-small`, 1536 dims. `configStamp.minSimilarity` is `0`.

**Hub chunks.** The top of the histogram is now three `MAP_Guidance_BG.pdf` chunks tied at 7 appearances each (indices 35, 27, 19) — the НАП document's own hubs, on procedure-for-mutual-agreement text. v1.0's measurement was `prilojenie-6` chunk 37 taking rank 1 for 11 of 68 questions and a top-5 slot for 20 of 68, with only 34 of 60 chunks ever reaching rank 1.

### The overlap audit (`eval/baselines/overlap-40.json`)

Normaliser: `normalizeForLexical` from `lib/rag/text/lexical.ts`, truncation N=5 — **imported, never reimplemented** (the acceptance grep for a local reimplementation returns 0).

Split rule, declared before the run: *HIGH when overlap ≥ the median overlap over all questions.*

**The pre-declared split came out degenerate and is reported as degenerate.** Median overlap over the 40 is **0.0000**, so every question lands in HIGH:

| | High overlap | Low overlap |
|---|---|---|
| hit | 23 | 0 |
| miss | 17 | 0 |

The one non-degenerate cut (overlap > 0) is printed beside it **and labelled post-hoc**, because it was chosen after seeing the data:

| | overlap > 0 | overlap = 0 |
|---|---|---|
| hit | 7 | 16 |
| **miss** | **5** | **12** |

Zero-overlap counts across the declared truncation sweep — all questions / misses: **N=4 → 26 / 11, N=5 → 28 / 12, N=6 → 28 / 12.** The raw control (no stop-word removal, no truncation) gives **1 / 1**: 39 of 40 questions do share *some* token with their gold chunk before filtering. **That confirms the zeros are function-word removal working correctly, not lost evidence.**

Mean overlap: hits 0.1133, misses 0.0951. By type: conceptual mean 0.0229, concrete 0.1606.

## Decisions Made

1. **The corpus stays at four documents, and the unscoped fixtures are NOT re-run here.** The frozen 40 are `document_title`-scoped, so the haystack size cannot move them — and the re-measured baseline *proves* it, reproducing every v1.0 rank on a 138-chunk corpus against the 143/144-chunk one it was taken on. `eval-crosslingual-bg-en.json` targets a document this decision leaves out and would correctly refuse its preflight; the unanswerable fixtures are REFUSE-04's negative population and **05-12 owns them**. Phase 4's rule — no unscoped recall figure may be carried across a corpus change — is why re-running them here would have produced four numbers comparable to nothing.
2. **The baseline is measured on `EVAL_TENANT_ID`.** A fingerprint taken of one tenant beside ranks taken from another certifies the wrong corpus. Both parked decisions from 05-01 and 05-02 are the same decision seen from two sides, and both are now resolved in `deferred-items.md`.
3. **The degenerate split is reported, not replaced.** Silently substituting the non-degenerate cut would have converted a pre-declared analysis into a post-hoc one without saying so. Both are printed; only one is labelled post-hoc.
4. **This baseline does not count against the `m ≤ 5` budget**, and `05-BASELINE.md` states that explicitly so the budget arithmetic stays auditable. `gate-runs.md` has zero rows.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] The runner had no way to reach the eval tenant, which the plan's own acceptance criterion requires**

- **Found during:** Task 1
- **Issue:** The plan requires `base-40.json`'s `configStamp.tenantId` to be the eval tenant, not the default tenant. `searchChunks` took the D-03 seam as of 05-01, but `eval-retrieval.mjs` passed nothing, so the criterion was unreachable as written.
- **Fix:** Added `--tenant eval|<uuid>`, threading the seam through all four readers that accept it — the corpus fingerprint, `listDocuments`, `findExistingContentHashes` and `searchChunks`. A fingerprint of one tenant beside ranks from another would certify the wrong corpus.
- **Verification:** `configStamp.tenantId` is `00000000-…-e7`; the fingerprint gate was fired as a negative control (exit 1, all five drifted fields named) before being satisfied.
- **Committed in:** `f121b83`

**2. [Rule 2 - Missing critical] The combined 40 needed a summary, and computing it twice would have put two implementations of the milestone's headline number in the repo**

- **Found during:** Task 1, step 6
- **Issue:** The plan offers two routes to `base-40.json` — extend the runner, or write a merge. Either way the merge tool would have had to recompute recall, MRR and the ceiling, and a second implementation of the number the whole milestone turns on is a defect waiting to diverge.
- **Fix:** Extracted `scripts/lib/summarize.mjs`; the runner and `eval:merge` both import it. No figure is computed in two places.
- **Verification:** All per-fixture figures reproduce unchanged after the extraction.
- **Committed in:** `f121b83`

---

**Total deviations:** 2 auto-fixed (1× Rule 2, 1× Rule 3)
**Impact on plan:** Both were required to satisfy the plan's own acceptance criteria. No criterion was weakened, no measurement was altered, and no retrieval behaviour was touched.

## Issues Encountered

**The session rate limit interrupted the plan between the user's approval and its recording.** The executor received all three answers, wrote "Recording them item by item", and terminated on a 429 before writing anything. Nothing was lost: the working tree was clean, all three commits were already in place, and the checkpoint answers were preserved verbatim in the orchestrating conversation. This summary was written from that record plus the committed artefacts. The three affirmative answers above are the user's own, not a reconstruction.

**Two extensions remain installed on the hosted project with no migration declaring them.** `pgroonga` 3.2.5 and `pg_trgm` 1.6, installed by 05-04's probe run. Unchanged here — this plan writes no SQL. Still owed a reconciling migration in 05-07 or 05-09.

## Known Stubs

None. The degenerate cross-tabulation is **not** a stub — it is the measured output of a split rule that was declared before the run, and the report says so plainly rather than quietly substituting a cut that looks better.

## Requirement state (P7) — confirmed, not assumed

- **HARN-07 — CLOSED on its literal wording.** "The v1.0 baseline is re-confirmed on the new instrument with the same questions failing, or the divergence is explained in writing with a named cause." The same questions fail; there is no divergence, and the ladder section says that rather than inventing an attribution.
- **HARN-01 — reconfirmed at greater depth.** Both fixtures reported `identical: 3/3 runs, 20/20 questions`, now comparing 20 content hashes per question.
- **HARN-04 — still open, and now evidenced.** The declared tiebreak is stamped but applied at no SQL ordering site. `p6-18` is the first observed case. Closes in 05-10.
- **Nothing else closes.** No retrieval change was made, `gate-runs.md` has zero rows, and `m` is still 0 of 5.
- **The correct statement about the lexical arm is still "the normaliser exists".** Nothing imports it into retrieval; `content_norm` does not exist; `ts_rank_cd` has never returned a non-zero value on this corpus. LEX-03 and LEX-04 prove that in 05-09.

## Next Phase Readiness

**Unblocked by explicit user approval — 05-07 and 05-08 may start.**

What the next plans should carry forward:

- **05-07** — the lexical columns and the backfill. Note the two undeclared extensions still owe a reconciling migration.
- **05-09** — the lexical arm's positive control now has a *measured expectation to fail against*: 12 of the 17 misses have zero lexical purchase, so LEX-03/LEX-04 proving the arm matches *anything at all* is a real gate, not a formality.
- **05-10** — both HARN findings above. The tiebreak must land at three ordering sites, because `Σ 1/(k+rank)` makes exact ties routine.
- **05-13** — the ceiling *shapes*, the `c`-not-`b` warning, and the arithmetic that a perfect lexical arm reaches 0.700. Also carried from 05-03: the conceptual subgroup on the НАП document is 7 questions, below the ≥10 threshold the non-regression clause uses, so the weakest measured half of the corpus is the half the rule cannot protect.
- **05-12** — owns the unanswerable and cross-lingual fixtures this plan deliberately did not re-run.

## Self-Check: PASSED

Measured, not asserted:

- `base-40.json` — 40 records, `recall@5 = 0.575`, `rerankerCeiling = 0.325`, `corpusFingerprint` and `configStamp` present, `configStamp.minSimilarity = 0`, `configStamp.tenantId = 00000000-0000-0000-0000-0000000000e7`
- `overlap-40.json` — 40 question entries; crosstab cells `23 + 0 + 17 + 0 = 40`
- Both frozen fixture runs — `identical: 3/3`
- `npm test` — 215 pass / 0 fail; `npm run typecheck` — exit 0
- `git diff 944e5c4..HEAD -- supabase/migrations/ lib/` — **empty**
- `git log --oneline -- supabase/migrations/` — no commit from this phase
- `05-BASELINE.md` — 422 lines (minimum 70); `05-OVERLAP-AUDIT.md` — 297 lines (minimum 40)
- `eval/baselines/gate-runs.md` — zero rows, `m = 0 of 5`
- This file contains `Step-2 gate`, `(a)`, `(b)` and `(c)` — the plan's own checkpoint assertion

---
*Phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument*
*Completed: 2026-09-01*

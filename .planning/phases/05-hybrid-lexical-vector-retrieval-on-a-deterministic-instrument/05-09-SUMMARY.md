---
phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
plan: 09
subsystem: retrieval
tags: [lexical, ts_rank_cd, pg_trgm, positive-control, sweep, complementarity-ceiling, mrr]

# Dependency graph
requires:
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 07
    provides: "content_norm, content_tsv, the two GIN indexes, and the backfill this plan re-ran at every N"
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 06
    provides: "the accepted baseline (23/40) and the overlap audit's verdict this plan tested against"
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 05
    provides: "normalizeForLexical and the measured N=4/5/6 inflection-collapse table"
provides:
  - "npm run eval:lexical — the arm queried directly in SQL, three mechanisms, positive control and sweep"
  - "eval/baselines/lexical-control.json, eval/baselines/lexical-sweep.json"
  - "05-LEXICAL-ARM.md — the standalone measurement and the ceiling"
  - "LEX-04 PASSED: ts_rank_cd returns a non-zero value on this corpus, rank 1, 30/30 rows"
  - "mechanism decision: ts_rank_cd, by a forty-fold MRR margin — not a noise tie"
  - "LEXICAL_TRUNCATION_N = 6, by the declared MRR sweep, margin labelled as noise"
  - "THE COMPLEMENTARITY CEILING = 0.625 (25/40), BELOW the 0.75 gate"
  - "the third arm dropped by its own positive control; its extension and index removed from the hosted project"
affects: [05-10, 05-11, 05-12, 05-13, 05-14, 05-15, FUSE-08, FUSE-09, EVAL-04]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A mechanism can pass a positive control perfectly and still be useless on real questions — only a measurement on real questions separates the two"
    - "A rule declared before the data is followed even when its winner is one question ahead; the margin is labelled rather than the rule overridden"
    - "The arithmetic ceiling is computed BEFORE the tuning loop, so the loop is never run against an impossibility"

key-files:
  created:
    - scripts/eval-lexical.mjs
    - eval/baselines/lexical-control.json
    - eval/baselines/lexical-sweep.json
    - .planning/phases/05-.../05-LEXICAL-ARM.md
  modified:
    - lib/rag/config.ts
    - tests/lexical.test.mjs
    - package.json

key-decisions:
  - "ts_rank_cd wins LEX-05 on MRR 0.1495 vs the trigram arm's 0.0036 — a forty-fold difference is a decision, not a coin toss"
  - "The third arm was dropped the moment its positive control failed, per its own time-box rule, and its extension and index were removed from the hosted project — which reconciles 05-04's probe drift"
  - "LEXICAL_TRUNCATION_N 5 -> 6 by the declared MRR sweep, with the one-question margin labelled as noise in the constant's own docblock"
  - "Bitmask 33 ships: at N=6 the two candidate bitmasks are byte-identical on all 40 questions, and Phase 3's noise-tie precedent says the simpler option wins"
  - "The positive-control query is taken from the MIDDLE of a chunk, not the first 40 words, because chunk overlap makes a chunk's opening words verbatim its predecessor's closing words"

patterns-established:
  - "Measure the arm alone BEFORE fusion exists — after fusion there is no run that separates 'matches nothing' from 'fusion did not help'"
  - "When two measurements disagree, both stand and the disagreement is the record"

requirements-completed: [LEX-03, LEX-04, LEX-05, LEX-06]

# Metrics
duration: ~65min
completed: 2026-09-01
---

# Phase 5 Plan 09: The Lexical Arm, Measured Alone Summary

**The lexical arm works and is measured: `ts_rank_cd` passes the positive control at rank 1 on 30 of 30 rows — and measured on real questions it reaches 8/40 alone, which puts the complementarity ceiling at 25/40 = 0.625, BELOW the 0.75 gate, so no amount of RRF tuning can reach it and the phase's terminal decision arrives before the tuning loop rather than after it.**

## The sentence this plan exists to have produced

**COMPLEMENTARITY CEILING = 0.625 (25/40). It does not clear the 0.75 gate.**

Reciprocal-rank fusion reorders candidates; it cannot invent one. A gold chunk in neither arm's top 5 has nothing in the fused list to displace anything with. The gate needs 30/40; the two arms between them can supply 25. **Five questions short, and the shortfall is arithmetic, not a tuning problem.**

The value of having this now rather than at step 5: **it saves the step-4 tuning loop from being run against an arithmetic impossibility.** D-12 (the reranker) or D-13 (the honest close) applies immediately.

## Performance

- **Duration:** ~65 min (interrupted by a session rate limit during the write-up; see Issues)
- **Tasks:** 3 of 3
- **Files modified:** 7 (4 created, 3 edited)

## Accomplishments

- **LEX-04 CLOSED — the positive control passes, and the arm is proven to match something.** A query copied verbatim out of a chunk retrieves that chunk at **rank 1** with a score **strictly greater than zero**, unscoped by document, against all 138 chunks. **30 surviving rows, every one PASS.** As of 05-07 the sentence "`ts_rank_cd` returns a non-zero value on this corpus" could not be written; this table is what licenses it. The negative control was observed: with the time-box disabled, the run exits **1** naming both failures.
- **The control needed a correction, and it was measured rather than assumed.** The plan specifies the *first* ~40 words of a chunk as the query. The chunker carries deliberate overlap, so a chunk's opening words are verbatim its predecessor's closing words — measured, `MAP_Guidance_BG.pdf` #38 opens with character-for-character the tail of #37, and the first-40-words control put **#37 at rank 1 at every truncation length, for two mechanisms.** That is the arm behaving correctly on an ill-posed question. The query moved to the **middle** of the chunk and **the assertion stayed at rank 1** rather than being relaxed to `rank <= 3`.
- **LEX-05 CLOSED — `ts_rank_cd` wins, and it is not a noise tie.** MRR **0.1495 vs 0.0036**, recall@10 0.2250 vs 0.0250, nine zero-row questions vs thirty-nine. A forty-fold difference on the declared criterion at n=40 is a decision.
- **The trigram arm is near-dead on real questions, and the summary says why rather than only that.** It passes the positive control at similarity **1.000** — a verbatim extract is trivially a strict-word-similar extent — and then **returns no rows at all for 39 of the 40 fixture questions** at the documented 0.5 threshold. The reason is structural: `strict_word_similarity` compares the whole query against the chunk's best extent, so a six-term paraphrase against an ~1100-character chunk cannot clear 0.5 however well aimed. The threshold is FIXED by omission in `05-SEARCH-SPACE.md` and was not turned. **This is the clean illustration that LEX-04 is a real gate and not a formality: a mechanism can pass the control perfectly and still be useless.**
- **The third arm was dropped by its own positive control, and the schema drift closed with it.** It failed at N=5: `p6#28`'s own verbatim text scores exactly **61**, and so does the unrelated `p6#13`, which wins on the declared tiebreak. A bigram matcher over Cyrillic matches across word boundaries with no length normalisation and no inverse-document weighting, so a chunk cannot reliably out-score its neighbours on its own content — precisely what LEX-04 exists to catch. The run stopped at N=5 and never reached N=6, which is the time-box working. **Its extension and index were then dropped from the hosted project**, closing the drift 05-04's probe run opened and 05-07 deliberately left here: `pg_extension` now holds `pg_trgm 1.6` and `vector 0.8.2` and nothing else, and `chunks` carries exactly the seven indexes the migrations declare. **Hosted schema and migrations agree.**
- **LEX-06 CLOSED at N = 6 — and the margin is labelled as noise rather than dressed as a finding.** `recall@10` is **identical (0.2250) at all three values**, so the declared tiebreak carries no information. The whole MRR difference decomposes into six question movements, and **one question — `n08` from rank 9 to rank 1 — is 58 % of it**; three of the remaining five are rank-1-vs-rank-2 swaps. **The ceiling is 0.625 at every N and every bitmask** — nine configurations, one ceiling, the same two lexical-only wins in all of them.
- **The sweep disagrees with the morphology table, and both measurements stand.** `tests/lexical.test.mjs` measures that N=4 collapses all four inflection groups, N=5 splits `данък` two ways and **N=6 splits it three ways** — so on morphology 6 is the *worst* of the three. 05-05 recorded that and said it would not pre-empt this sweep. It did not: retrieval MRR chose the value the inflection table likes least. **The test was updated to the shipped value and kept, including the assertion the shipped value now sits on the wrong side of.** Overriding a pre-declared rule because its winner is one question ahead would substitute a post-hoc criterion for a declared one.
- **The obligation 05-07 handed over was demonstrated live, not described.** Every N re-normalised the whole corpus through `npm run lexical:backfill -- --all --n <N>`, and `eval-lexical.mjs` re-reads three real chunks and recomputes `lexicalContent(content, n)` in Node before **every** measurement — because the corpus fingerprint cannot catch a forgotten re-run. Across the N 5→6 change the fingerprint **stayed** `4cc812b164cc…`, which is exactly why the guard was needed.
- **Retrieval is unaffected by the re-backfill.** HARN-01 identity key against `base-p6.json`: **0 differences on 20/20 questions**; `recall@5` reproduces at **0.600, MRR 0.337**.

## Task Commits

1. **Task 1: `npm run eval:lexical` — one arm, three mechanisms, queried directly in SQL** — `bc4aeb9` (feat)
2. **Task 2: LEX-04 — the positive control passes, and the third arm is dropped by it** — `4603be1` (feat)
3. **Task 3: LEX-03, LEX-05, LEX-06 — the arm measured alone, and the ceiling** — `60becb4` (feat)

## The numbers 05-10 and 05-13 read

### The arm alone, at `tsrank` / N = 6 / bitmask 33

| | @1 | @5 | @10 | @20 | @60 (arm depth) | MRR | MRR@20 |
|---|---|---|---|---|---|---|---|
| **lexical arm (40)** | 0.100 | **0.200** (8/40) | 0.225 | 0.275 | 0.300 | 0.1425 | 0.1495 |
| vector arm (40) | 0.200 | **0.575** (23/40) | 0.700 | 0.900 | — | 0.342 | 0.372 |

Subgroups: **concrete** n=24, 8 hits, recall@5 **0.333**. **conceptual** n=16, **0 hits, recall@5 0.000**, recall@10 0.0625 (one question, `n11`, at rank 7). **The arm is effectively blind to the conceptual population — which is the population that misses most.**

Per document: **`prilojenie-6` scores 0.000 at every cutoff, on all twenty questions, at the full arm depth of 60.** Not one gold chunk is anywhere in the lexical list. Every hit the arm produces is on the НАП document.

### The ceiling and its arithmetic

```
lexical-arm recall@5        0.200   (8/40)
vector-arm  recall@5        0.575   (23/40)   = the committed baseline, and it agrees exactly
COMPLEMENTARITY CEILING     0.625   (25/40)
gate                        0.750   (30/40)
```

| | count | ids |
|---|---|---|
| **lexical-only wins** | 2 | `n02`, `n18` |
| **vector-only wins** | 17 | `p6-02`…`p6-20` (12), `n01`, `n06`, `n09`, `n17`, `n19` |
| both arms | 6 | `n07`, `n08`, `n12`, `n13`, `n14`, `n20` |
| neither arm | 15 | `p6-01`, `p6-06`, `p6-08`, `p6-09`, `p6-11`, `p6-14`, `p6-17`, `p6-19`, `n03`, `n04`, `n05`, `n10`, `n11`, `n15`, `n16` |

### The sweep

| mechanism | N | bitmask | MRR | recall@10 | zero-row |
|---|---|---|---|---|---|
| tsrank | 4 | 33 | 0.1114 | 0.2250 | 6 |
| tsrank | 5 | 33 | 0.1113 | 0.2250 | 7 |
| **tsrank** | **6** | **33** | **0.1495** | **0.2250** | **9** |
| trgm | 6 | — | 0.0036 | 0.0250 | 39 |

`recall@5` is present in `lexical-sweep.json` — the ceiling cannot be stated without it — and deliberately absent from the selection table, because recall@5 is reserved for gating (D-11).

### The hub warning for 05-10

The lexical arm's own hub histogram is `MAP_Guidance_BG.pdf` **#17 ×5, #19 ×5**, #1 ×4, #32 ×4, #21 ×4. The vector arm's top hubs are #35, #27 and **#19**, each ×7. **`#19` is a hub in BOTH arms**, so reciprocal-rank fusion will **compound** it rather than average it away. An IDF-less lexical arm can make the measured hub-chunk failure worse — which is why the length-normalisation bitmask is in the search space and bitmask 0 is out of it.

## It agrees with the overlap audit, and reality came in under it

The audit ran at step 2 before any retrieval code existed. Every one of its six predictions is confirmed by the measurement, including both named questions:

- every `prilojenie-6` question has zero overlap → **the arm scores 0.000 on all 20, at depth 60**
- conceptual carries near-zero overlap → **conceptual recall@5 exactly 0.000, 0 of 16**
- only 5 of the 17 misses have lexical purchase → **2 reach the lexical top 5** (`n02`, `n18`); the other three land at ranks 7, 14 and 29 — **the audit was the optimistic bound**
- `n18` is "the one genuinely encouraging row" → **lexical rank 1, and the vector arm does not retrieve it at any depth**
- LEX-06 cannot rescue this → **the ceiling is 0.625 at every N and every bitmask**

**There is no disagreement to report.** `MILESTONES.md` § Known Gaps is now contradicted a second time, by a working arm rather than by an overlap statistic. It stays contradicted. `PROJECT.md`'s conceptual-clustering account stays supported, now with a lexical-arm conceptual recall@5 of exactly zero behind it.

## What this plan does NOT say

- **It does not say the lexical arm is worthless.** It finds two questions the vector arm cannot — `n02` at vector rank 20, and `n18` **at no rank at all**, retrieved by nothing else in this system. That is real complementarity; it is two questions wide.
- **It does not say fusion should be skipped.** FUSE-01…04 are still worth building. The ceiling says fusion cannot reach 0.75 *alone*, not that it does nothing. What it does say is that **the step-4 tuning loop must not be run in the expectation that it will find the gate.**
- **It does not describe production.** These 40 questions were deliberately paraphrased to avoid reusing the documents' wording. If real accountants phrase questions lexically — and the user's own browser test did, reusing `срок` and `договор` verbatim — the arm helps them and nothing here argues against it. It says the *gate* cannot see that benefit. **That tension is now measured on one side and still unmeasured on the other.**
- **It does not close FUSE-09**, and **`m` is still 0 of 5.** The unit `m` counts is a *fused* retrieval configuration and none exists. `gate-runs.md` has zero data rows and was not touched.

## Decisions Made

1. **`ts_rank_cd` over the trigram arm**, on a forty-fold MRR margin measured on real questions rather than on the positive control both mechanisms pass.
2. **The third arm dropped at its first control failure**, per its own time-box rule — "if it does not come back at rank 1, drop it and move on". A mechanism kept because the other configurations were close is exactly the softening that rule forbids.
3. **Its extension and index removed from the hosted project**, closing 05-04's probe drift. `pg_trgm` stays because migration 0002 declares and asserts it.
4. **N = 6 by the declared rule, with the margin labelled.** Following a pre-declared rule whose winner is one question ahead is correct; the honest close is to follow it and label the margin, not to override it post hoc.
5. **Bitmask 33.** At N=6 the two candidates are byte-identical on all 40 questions; at N=5 they differ on one (`n13`, rank 2 vs 3). Phase 3's `-small`/`-large` noise-tie precedent says the simpler option wins. Bitmask 0 was never reachable — forbidden by the search space for feeding the hub-chunk problem.
6. **The positive-control query taken from the middle of the chunk**, because chunk overlap makes the first-40-words form ill-posed. The assertion was not relaxed.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The prescribed positive-control query is ill-posed against an overlapping chunker**

- **Found during:** Task 2
- **Issue:** The plan specifies the first ~40 words of a chunk as the control query. The chunker carries deliberate overlap, so those words are verbatim the *predecessor* chunk's closing words. Measured: the first-40-words control put `MAP_Guidance_BG.pdf` #37 at rank 1 for chunk #38, at every truncation length, for two mechanisms — the arm answering an ill-posed question correctly.
- **Fix:** The query is taken from the middle of the chunk. **The rank-1 assertion was kept exactly as LEX-04 states it** rather than relaxed to `rank <= 3`.
- **Verification:** 30 surviving rows, all PASS; negative control exits 1.
- **Committed in:** `4603be1`

**2. [Rule 2 - Missing critical] The sweep needed a guard the fingerprint cannot provide**

- **Found during:** Task 3
- **Issue:** 05-07 handed over the obligation that every N requires a full re-backfill, and that the corpus fingerprint will not catch a forgotten one because `nNormed`'s count does not move — only its content. A sweep that silently measures the previous N reports it as the current one.
- **Fix:** `eval-lexical.mjs` re-reads three real chunks and recomputes `lexicalContent(content, n)` in Node before every measurement, and fails if they disagree with the column.
- **Verification:** The fingerprint stayed `4cc812b164cc…` across the N 5→6 change — the guard's necessity demonstrated live.
- **Committed in:** `60becb4`

---

**Total deviations:** 2 auto-fixed (1× Rule 1, 1× Rule 2)
**Impact on plan:** No assertion was weakened and no fixed knob was turned. The trigram threshold of 0.5 was left alone despite being the obvious lever, because `05-SEARCH-SPACE.md` fixes by omission anything it does not list.

## Issues Encountered

**A session rate limit (HTTP 429) interrupted the executor after Task 2's commit, during Task 3's write-up.** Nothing was lost: the sweep had run, `05-LEXICAL-ARM.md` was written to disk (342 lines), and `lexical-sweep.json` was produced. The orchestrator verified the tree (`npm test` 223/223, `tsc --noEmit` clean), removed two scratch `.tmp-*.log` files the agent had left, committed Task 3 as `60becb4`, and wrote this summary from the committed artefacts. **This is the second rate-limit interruption in this phase**, after 05-06.

**`.gitignore` covers `.tmp-*.json` but not `.tmp-*.log`.** Two scratch logs survived into the working tree. Removed, not committed. Worth widening the rule.

## Known Stubs

None. Every mechanism named in the search space was attempted and measured; the one that failed its control was dropped and its rows are kept in full in `05-LEXICAL-ARM.md` § 1.

## Requirement state (P7) — confirmed, not assumed

- **LEX-03 — CLOSED.** The arm is measured standalone at every cutoff, per document and per subgroup, and the complementarity ceiling is computed and committed.
- **LEX-04 — CLOSED, and it is the sentence this plan earned.** 30/30 rows at rank 1 with strictly positive scores; negative control observed exiting 1. **"The lexical arm works" is now a sentence this phase supports** — with the immediate qualification that working and being well-aimed are different things, and it is measured as the first and not the second.
- **LEX-05 — CLOSED.** `ts_rank_cd`, on a forty-fold margin. The third arm's time-boxed session was spent and it was dropped by its own control.
- **LEX-06 — CLOSED at N = 6**, by the declared rule, with the one-question margin recorded as noise in the constant's own docblock.
- **FUSE-09 — NOT closed, and now bounded.** No fused configuration has been scored. But the ceiling says the target it was written against is unreachable by fusion alone.
- **`m` = 0 of 5.** Untouched.

## Next Phase Readiness

**05-10 (RRF fusion in SQL) should still be built** — the ceiling bounds what it can achieve, it does not make it pointless, and FUSE-01…04 plus the tiebreak at three ordering sites are owed regardless. Carry in: the `#19` double-hub warning, and HARN-04's two evidenced halves from 05-06.

**05-13 (tuning) faces a changed question.** It must not be run in the expectation of finding the gate; 0.625 < 0.750 is arithmetic. The two live options are **D-12 (a reranker over the top 20 — where 05-06 measured 13 of 40 already retrieved and merely mis-ranked, and recall@20 is 0.900)** and **D-13 (the honest close, which `05-SEARCH-SPACE.md` already lists as a legitimate terminal state)**. The `c`-not-`b` warning applies with more force now, not less: for `prilojenie-6` the lexical arm contributes literally nothing but noise on every question.

**A decision for the user before 05-10 starts:** whether the remaining six plans run as written, or whether the phase re-aims at the reranker now that the ceiling is known.

## Self-Check: PASSED

Measured, not asserted:

- `npm test` — **223 pass / 0 fail**; `npm run typecheck` — exit 0
- `eval/baselines/lexical-control.json` — 30 surviving rows, all PASS; `dropped.pgroonga` records the failure verbatim
- `eval/baselines/lexical-sweep.json` — nine configurations, ceiling 0.625 in every one
- `05-LEXICAL-ARM.md` — 342 lines
- HARN-01 identity against `base-p6.json` — 0 differences on 20/20; `recall@5` 0.600, MRR 0.337
- corpus fingerprint across the N 5→6 re-backfill — unmoved at `4cc812b164cc…`
- `eval/baselines/gate-runs.md` — zero data rows, `m = 0 of 5`
- hosted `pg_extension` — `pg_trgm 1.6` and `vector 0.8.2` only; `chunks` carries exactly the seven indexes the migrations declare

---
*Phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument*
*Completed: 2026-09-01*

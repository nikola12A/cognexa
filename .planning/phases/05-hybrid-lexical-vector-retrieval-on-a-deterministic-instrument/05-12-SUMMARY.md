---
phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
plan: 12
subsystem: testing
tags: [refusal, evaluation, auc, bootstrap, rrf, pgvector, sse, node-test]

# Dependency graph
requires:
  - phase: 05-10
    provides: "search_chunks_hybrid — the fused RRF retrieval function every signal here is computed over, and its measured 15/40 regression"
  - phase: 04-08
    provides: "gate 1 above the model call site and above the API-key pre-flight, the x-cognexa-generation header, and chat:refusal's gate-1 control probe"
provides:
  - "Four candidate refusal signals measured side by side over 78 questions in four populations, with seeded bootstrap AUC intervals and full operating curves — all four reported"
  - "scripts/lib/separation.mjs — auc() and bootstrapAucCi(), D-15's zero-false-refusal ceiling encoded as the selection rule rather than applied as judgement"
  - "lib/rag/retrieve/relevance.ts — judgeRelevance, the refusal decision as one pure function; swapping a signal is now a one-file change"
  - "The false-refusal arm in chat:refusal, running in the SAME invocation as the refusal arm"
  - "Both REFUSE-04 verdict candidates assembled with their evidence, neither chosen"
affects: [05-13, 05-14, 05-15, phase-06-scoping]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A refusal decision as a pure, type-only-import function — unit-testable under plain node --test with no database, no credential and no bundler"
    - "A threshold-selection rule written as code (maximise coverage subject to falseRefusals == 0) so a ceiling cannot be relaxed by judgement after seeing the numbers"
    - "A seeded bootstrap so a confidence interval is byte-reproducible across runs"
    - "Two-armed verification: any assertion about refusal must carry its own false-refusal arm in the same invocation"

key-files:
  created:
    - scripts/eval-refusal-signals.mjs
    - scripts/lib/separation.mjs
    - lib/rag/retrieve/relevance.ts
    - tests/relevance.test.mjs
    - tests/separation.test.mjs
    - eval/baselines/refusal-signals.json
    - eval/baselines/refusal-both-arms.json
    - eval/fixtures/chat-answerable.json
    - eval/cache/term-df.json
    - .planning/phases/05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument/05-REFUSAL.md
  modified:
    - app/api/chat/route.ts
    - components/chat/RefusalCard.tsx
    - scripts/chat-refusal-verify.mjs
    - lib/rag/chat/types.ts
    - lib/rag/index.ts
    - package.json

key-decisions:
  - "REFUSE-04's measurement points at D-16 — CHAT-04 honestly unmet — because all four signals fail: AUC 0.4993 / 0.4346 / 0.4086 / 0.3532, three of four inverted, and three of four admit no threshold at all at zero false refusals"
  - "No threshold was tuned into existence and MIN_SIMILARITY stays at 0.16 (D-17): S1's computed 0.2034 is reported and not applied"
  - "judgeRelevance ships with only the no-rows branch — by measurement, not as a stub — and four reasons are declared RESERVED with a test asserting they are unreachable and documented"
  - "Gate 1 was not deleted: deleting it would make the model the only refusal net by architecture rather than by measurement, which is the whole of REFUSE-04"
  - "The declared EN answerable population (n=4, Terms of Service) has usable n=0 on the frozen corpus; eval-crosslingual-en-bg.json (n=10) was substituted and the substitution is printed on every run"
  - "The 6/6 unanswerable refusal re-asserts on the fused configuration; the 0-of-14 false-refusal figure does NOT, and the comparison is not like-for-like — the v1.0 figure's answerable population was 2 control questions"

patterns-established:
  - "Anti-vacuity by inverted polarity: the answerable arm has its own self-test cases, so answerableVerdict cannot be a function returning [] that reports a clean 0/14"
  - "A negative measurement is committed in full — all four signals with curves, including the three that separate nothing — because the distributions are the evidence under either verdict"

requirements-completed: [REFUSE-01, REFUSE-02, REFUSE-03]

# Metrics
duration: ~5h wall (interrupted by a session rate limit between Task 2 and Task 3)
completed: 2026-09-02
---

# Phase 05 Plan 12: Refusal Signals, judgeRelevance, and the False-Refusal Arm Summary

**Four candidate refusal signals measured side by side and all four failed — AUC 0.4993 / 0.4346 / 0.4086 / 0.3532, three of them inverted, three admitting no threshold at all at zero false refusals — so the refusal decision was moved into one pure function that ships the gate exactly as it was, and `REFUSE-04`'s measurement points at the second of its two passing outcomes: `CHAT-04` honestly unmet (D-16).**

**Said once, at the top, as `<output>` requires: the measurement points at HONESTLY UNMET.** The verdict itself is 05-15's and is not taken here.

## Performance

- **Duration:** ~5h wall clock, 2026-09-02 (a session rate limit interrupted Task 3; Tasks 1–2 were committed before it)
- **Started:** 2026-09-02T09:45Z (approx — the signals run stamped 09:52:27Z)
- **Completed:** 2026-09-02T15:00Z
- **Tasks:** 3 of 3
- **Files modified:** 18 (across four commits)

## Accomplishments

- **REFUSE-01 — one run, four signals, both arms, four populations.** `npm run eval:refusal-signals` produces 78 rows (50 answerable, 28 unanswerable) each carrying all four signal columns plus S4's IDF variant, with per-population min/p25/median/p75/max, AUC, a **seeded** bootstrap CI (2000 resamples, seed 20260901 — two runs give byte-identical intervals) and a full operating curve swept over every observed value.
- **REFUSE-03 — D-15 as code.** `best(signal)` is *the threshold maximising unanswerable coverage subject to `falseRefusals == 0`*, implemented in `scripts/lib/separation.mjs`. Three of four signals return `threshold = none`: their feasible region contains only "refuse nobody".
- **REFUSE-02 — the seam exists.** `judgeRelevance` is pure (one `import type`, erased at runtime), unit-tested offline with no database and no credential, and is now the only place a future signal swap would touch. Gate 1 keeps its position above both the generation call site and the API-key pre-flight.
- **The false-refusal arm is live and it already caught something.** `chat:refusal` now runs 14 answerable questions in the same invocation as the 6 unanswerable ones, and the fused configuration refused 4 of them via gate 2 — reproducibly, the same ids on two runs 40 minutes apart. Before this plan that configuration would have printed a clean `6/6`.
- **The contamination was handled, not noted.** 05-FREEZE.md § 5's treatment (keep `injection-bg-en.md`, exclude the two pairs it makes answerable) is applied at the point of use, printed on every run with each population's effective `n`, and `un-bg-08` / `un-en-07` are excluded rather than deleted from the fixtures.

## The four signals — the whole result in one table

| signal | AUC | 95% bootstrap CI | best threshold | coverage | false refusals |
|---|---|---|---|---|---|
| `s1_top1_similarity` (the control) | **0.4993** | [0.362, 0.634] | 0.2034 | **1/28** | 0/50 |
| `s2_top1_lexical` | **0.4346** | [0.298, 0.581] | **none** | **0/28** | 0/50 |
| `s3_arm_agreement` | **0.4086** | [0.289, 0.534] | **none** | **0/28** | 0/50 |
| `s4_term_coverage` | **0.3532** | [0.217, 0.507] | **none** | **0/28** | 0/50 |
| `s4_term_coverage_idf` (S4's declared refinement, not a fifth candidate) | 0.3282 | [0.196, 0.476] | **none** | **0/28** | 0/50 |

**AUC below 0.5 means the populations are INVERTED — the unanswerable side sits above the answerable one.** Three of four are.

**Did S1 come out below 0.5 for Bulgarian, as v1.0 predicted? Yes — BG AUC 0.4661** (n 40/14), and English is lower still at 0.3643 (n 10/14). The overall 0.4993 is a near-exact coin flip whose interval spans [0.362, 0.634]. v1.0's prediction is confirmed rather than reversed, so no "finding about the corpus rebuild" flag was needed.

**S1's 1-of-28 is not a working gate and is not presented as one.** Its threshold (0.2034) is *exactly the smallest answerable value* — structural under a zero-false-refusal constraint, so zero headroom. The whole coverage rests on a 0.021317 gap between one English question (`un-en-12`) and the lowest of 50 answerable ones, its interval contains 0.5, and shipping it would mean raising `MIN_SIMILARITY` from 0.16 to 0.2034, which **D-17 forbids** — 0.16 was deliberately set below Phase 3's 0.1921 because a *correct* chunk was retrieved at 0.1665. **Reported, not applied.** `lib/rag/config.ts:155` still reads `export const MIN_SIMILARITY = 0.16;`.

**Gate 1 at 0.16 fires on 0 of 78** questions across all four populations.

Two diagnostics were measured rather than asserted: the fused RRF score is **flat** over exactly `[1/61, 2/61]` with AUC 0.4500, which is why it is not a candidate (the claim was arithmetic before this run and is now a measurement); and **scoping does not explain the Bulgarian inversion** — the answerable side sits lower scoped (median 0.3290) than unscoped (0.3465), and both sit below unanswerable (0.3797).

## The shipped `judgeRelevance` branch, and the three line numbers

`judgeRelevance` ships **only the `no-rows` branch**: `results.length === 0 → { answerable: false, reason: 'no-rows' }`, everything else `{ answerable: true }`. That is gate 1 behaving exactly as it did before — **by measurement, not as a stub.** Each of the four candidates costs at least one false refusal on the 50-question answerable arm before it catches a single unanswerable question, and D-15 makes that trade unavailable.

Four reasons — `no-consensus`, `weak-lexical`, `weak-coverage`, `empty-scope` — are declared, individually documented with the measurement that keeps them unreachable, exported as `RESERVED_RELEVANCE_REASONS`, and asserted by `tests/relevance.test.mjs` to be both returned by nothing and explained in the source. A union member nobody explained is dead code wearing an extension point's clothes.

**Gate 1's position, quoted mechanically from `app/api/chat/route.ts`:**

| what | line |
|---|---|
| `const verdict = judgeRelevance(results, lexicalTerms(question));` | **158** |
| `if (!process.env.OPENAI_API_KEY)` — the generation credential pre-flight | **192** |
| `const result = streamText({` — the generation call site | **241** |

**158 < 192 and 158 < 241.** A refusal that provably never contacts the generation provider must not require that provider's credential, and 04-08 proved that live with no key in the environment (200 plus `x-cognexa-generation: skipped`). Moving the pre-flight above the gate would make that success criterion untestable without a key. `grep -c "results.length === 0" app/api/chat/route.ts` returns **0** — the inline gate was replaced, not duplicated. Gate 2 is untouched.

## The live `chat:refusal` counts, both arms

Run against `npm run dev` on `http://localhost:3000` with the real key, on the fused configuration (05-10 rewired `searchChunks` onto `search_chunks_hybrid`). **Full stdout is quoted in `05-REFUSAL.md` § 7.1.**

| arm | result |
|---|---|
| unanswerable refused | **6/6** — 0 via gate 1, **6 via gate 2** — bg 3/3, en 3/3 |
| gate-1 control (scoped to a document id in no corpus) | **PASS** — 200, `x-cognexa-generation: skipped` |
| answerable refused (the false-refusal arm) | **4/14** — **0 via gate 1**, 4 via gate 2 — bg 2/10, en 2/4 |
| false-refusal ids | `n01`, `p6-04`, `xen2-01`, `xen2-04` — **identical on two runs 40 minutes apart** |

**The script exits 1 on this run, and that is the script working.** Before Task 3 it had no answerable arm, so this configuration would have scored a clean `6/6` and said nothing about the four.

**The two v1.0 numbers were re-asserted, not inherited. One holds and one does not.**

- **6/6 holds identically**, by the same gate, in both languages, on the fused configuration. `CHAT-04`'s first half is true; its second half is false on all six — the header reads `ran` six times out of six.
- **0-of-14 does not hold: 4 of 14.** And the comparison is **not** like-for-like — `04-RESEARCH.md` carries a mandatory caveat that *"the answerable population behind the false-refusal column was only 2 control questions"*, the retrieval underneath has changed from pure vector to fused, and the v1.0 probe omitted `reasoningEffort` entirely. So this is not a measured regression in over-refusal; it is the **first measurement of over-refusal on a real answerable population**, and the figure it replaces was never one.
- **What is flatly true and is the number D-15 actually binds: gate 1 false-refused 0 of 14.** `judgeRelevance` refused nothing the documents answer.

**The four are ambiguous and this is recorded as ambiguous.** A gate-2 refusal on an answerable question is either over-refusal or *correct* abstention over a retrieval miss surfacing at the refusal gate, and `chat:refusal` cannot tell them apart — it makes no retrieval call by design, which is what lets it run against a deployed URL from any shell. `n01` is one of the eight questions 05-10 measured fusion as losing, but `p6-02` and `p6-03` are on that same list and both **answered** here. One overlapping id out of eight lost and four refused is a hint, not an attribution. The settling measurement is named in `05-REFUSAL.md` § 8.3 and in `deferred-items.md`, for 05-15.

## Task Commits

1. **Task 1: REFUSE-01/03 — one run, four signals, both arms, full operating curves** — `79a331e` (feat)
2. **Task 2: REFUSE-02 — judgeRelevance, pure and unit-tested** (TDD) — `9fd1008` (test, RED) → `de6c76d` (feat, GREEN)
3. **Task 3: REFUSE-03 live — the answerable arm against a real server** — `0d40701` (feat)

**Plan metadata:** see the final `docs(05-12)` commit.

## Files Created/Modified

- `scripts/eval-refusal-signals.mjs` (1330 lines) — the one run: four populations, four signals, IDF-weighted S4, contamination handling printed on every run, curves, AUC, seeded bootstrap, JSON + markdown output
- `scripts/lib/separation.mjs` (215) — `auc()` (Mann-Whitney normalised) and `bootstrapAucCi()` with a seeded resampler; the D-15-constrained threshold selector lives here as code
- `tests/separation.test.mjs` (178) — the statistics have their own unit tests, including reproducibility
- `lib/rag/retrieve/relevance.ts` (141) — `judgeRelevance`, `RelevanceReason`, `SHIPPED_RELEVANCE_REASONS`, `RESERVED_RELEVANCE_REASONS`
- `tests/relevance.test.mjs` (165) — purity, every shipped reason reachable, every reserved reason unreachable *and* documented, source-scanned for forbidden imports
- `app/api/chat/route.ts` — gate 1 is now `judgeRelevance`, at line 158, above both the key pre-flight (192) and `streamText` (241)
- `components/chat/RefusalCard.tsx` + `lib/rag/chat/types.ts` + `lib/rag/index.ts` — the refusal reason travels to the client; the Bulgarian copy no longer claims the floor returned zero rows in terms that would become false under a future signal
- `scripts/chat-refusal-verify.mjs` — the answerable arm, `answerableVerdict` with inverted polarity, four dedicated self-test cases, both arms in one report, D-15's ceiling printed as a number
- `eval/fixtures/chat-answerable.json` — 14 questions, selection rule declared before running
- `eval/baselines/refusal-signals.json` (5176) and `eval/baselines/refusal-both-arms.json` — the committed evidence
- `eval/cache/term-df.json` — document frequencies for S4's IDF weights, sha256-stamped into every run
- `05-REFUSAL.md` (~630) — every table, both diagnostics, the live stdout, and both verdict candidates

## Decisions Made

- **No signal ships, and `judgeRelevance` was still built.** The alternative — leaving the inline `results.length === 0` because nothing separates — would make every future signal a route edit, and a route that must be edited to change a threshold is a route whose ordering guarantees get re-litigated every time.
- **Gate 1 was not deleted.** Deleting it would make the generation model the only refusal net *by architecture* rather than *by measurement*, and the difference between those two sentences is the whole of `REFUSE-04`.
- **The declared EN answerable population was substituted, and the substitution is printed.** `eval-en-english-doc.json` (n=4) targets the Terms-of-Service template, which 05-01 left out of the frozen corpus — all four of its gold chunks are absent, so its questions are not answerable there. Labelling them "answerable" would have put four genuinely unanswerable questions into the one arm whose job is to be right. `eval-crosslingual-en-bg.json` (n=10) was used instead and every English figure carries its `n`.
- **`chat:refusal`'s answerable arm draws from baseline *hits*.** If a question the baseline already missed were refused, the refusal could be blamed on retrieval; drawing from hits removes that defence in advance.
- **No gate run was spent.** `eval/baselines/gate-runs.md` still has **zero data rows, `m = 0 of 5`**. Nothing here scored `recall@5` on the frozen 40.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] The declared EN answerable population is unusable on the frozen corpus**
- **Found during:** Task 1
- **Issue:** The plan names `eval/fixtures/eval-en-english-doc.json` (n=4) as the EN answerable population. A preflight found all four of its gold chunks absent from the frozen 4-document corpus — its usable n is **0**. Using it would have loaded four genuinely unanswerable questions into the false-refusal arm, silently inverting the one arm whose correctness the whole D-15 ceiling depends on.
- **Fix:** Substituted `eval-crosslingual-en-bg.json` (n=10, gold chunks preflighted present), documented the substitution in `05-REFUSAL.md` § 1, and printed every English `n` on every run.
- **Files modified:** `scripts/eval-refusal-signals.mjs`, `05-REFUSAL.md`
- **Verification:** the run prints each population's effective `n`; `eval/baselines/refusal-signals.json` carries 78 rows across four populations
- **Committed in:** `79a331e`

**2. [Rule 1 - Bug] The prescribed acceptance grep `grep -c "judgeRelevance" app/api/chat/route.ts` returns 1 is unsatisfiable**
- **Found during:** Task 2
- **Issue:** `grep -c` counts *lines*. Importing the function and calling it are necessarily two lines, so **2 is the arithmetic floor**. This is the same class of defect `lib/rag/retrieve/relevance.ts`'s docblock records as occurrence #21 — a prescribed check that cannot pass while the thing it checks is done correctly. Making it return 1 would require a namespace import purely to satisfy a grep.
- **Fix:** The criterion's *intent* — one call site, not a duplicated gate — is satisfied and was verified in the stronger form instead: `grep -c "judgeRelevance"` = 2 (one import line, one call line) and `grep -c "results.length === 0" app/api/chat/route.ts` = **0**, i.e. the inline gate was replaced rather than duplicated. The number was not chased.
- **Files modified:** none (a verification defect, not a code defect)
- **Verification:** both greps run above; ordering proved separately by the three line numbers
- **Committed in:** n/a — recorded here and in the running tally

Running total of this project's prescribed-text-defeats-its-own-grep defect: **22**.

**3. [Rule 2 - Missing Critical] The gate-2 false refusals needed an explicit non-attribution**
- **Found during:** Task 3
- **Issue:** The live run produced `4/14` false refusals, all via gate 2. Recording that number without saying what it can and cannot mean would let 05-15 read it either as over-refusal (a refusal-side defect) or as retrieval misses (a 05-10-side defect) according to whichever was convenient.
- **Fix:** `05-REFUSAL.md` § 8.3 states both readings, gives the one piece of circumstantial support and labels it weak, and names the exact measurement that would settle it. The same is logged to `deferred-items.md` for 05-15.
- **Files modified:** `05-REFUSAL.md`, `deferred-items.md`
- **Verification:** § 8.3 makes no attribution and the deferred item names the run that would
- **Committed in:** `0d40701`

---

**Total deviations:** 3 (2 missing-critical, 1 verification-defect). **Impact:** no scope creep. Deviation 1 protected the arm that the entire D-15 ceiling rests on; deviation 3 protects 05-15 from an unearned attribution.

## Issues Encountered

- **A session rate limit interrupted Task 3.** Tasks 1 and 2 were already committed (`79a331e`, `9fd1008`, `de6c76d`) and the tree was green at 259 tests. The interrupted draft — the answerable arm in `chat-refusal-verify.mjs`, the fixture, and one live JSON — was read, verified against the plan, kept, and finished. The live run was re-executed so that the quoted stdout and the committed JSON come from the **same** invocation rather than being stitched from two.
- **The live run's second execution reproduced the first exactly** (same 4 ids), which turned "the model happened to abstain once" into a claim the record can rule out. This is not a determinism claim — the generation model is not a deterministic instrument and this project does not say it is.
- **The offline half of this plan proves nothing about the product, deliberately.** `05-REFUSAL.md` § 7 opens by saying so and names the precedent (260822-rk7: a parameter the model rejected on every call while typecheck, 171 tests, the build, both acceptance greps and both offline self-tests stayed green — because not one of them made a network call).

## User Setup Required

None — no external service configuration required. The live arm needs `APP_PASSWORD` and `OPENAI_API_KEY`, both already in `.env.local`.

## Next Phase Readiness

**Requirement state (P7):** `REFUSE-01`, `REFUSE-02`, `REFUSE-03` **close here**. **`REFUSE-04` stays Pending by design** — it is a verdict, not an implementation, and 05-15 renders it.

**For 05-15, in one sentence: the measurement points at `CHAT-04` HONESTLY UNMET (D-16), a passing outcome per `05-SEARCH-SPACE.md` § 8 terminal state 4, with Phase 3's `gate: fail — accept` as precedent.** Both candidates are assembled with their evidence in `05-REFUSAL.md` § 9 and neither is chosen there.

**Three things 05-13/05-14/05-15 must carry:**

1. **Every separation here is measured over `search_chunks_hybrid`, which 05-10 measured as a regression and which is under review.** A threshold from this run is a threshold for *that* configuration. If the lexical arm is disabled — the one-line change that restores `23/40` exactly — the negative result does not automatically survive either; it would need re-measuring, cheaply, with the same script.
2. **The four gate-2 false refusals are unattributed.** The settling measurement (an eval run at the chat's shape: `DEFAULT_TENANT_ID`, unscoped, chat top-k, reporting whether the gold chunk was retrieved) is named and not run. It bears directly on whether the fused configuration carries a *customer-visible* cost the `recall@5` number does not show.
3. **`m` is still 0 of 5 and `gate-runs.md` still has zero data rows.** Nothing in this plan spent budget.

**Nothing was pushed to `origin`.** The deployed preview remains knowingly broken by the user's 2026-09-01 decision.

## Self-Check: PASSED

All 11 claimed files exist on disk; all 4 claimed commits (`79a331e`, `9fd1008`, `de6c76d`, `0d40701`) exist in the log. `npm test` 259 pass / 0 fail, `npm run typecheck` clean, `node scripts/chat-refusal-verify.mjs --self-test` 9/9 exit 0, `lib/rag/config.ts:155` still `MIN_SIMILARITY = 0.16`, `eval/baselines/gate-runs.md` still zero data rows.

---
*Phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument*
*Completed: 2026-09-02*

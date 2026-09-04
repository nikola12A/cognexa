---
phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
plan: 13
subsystem: retrieval
tags: [reranker, cross-encoder, cohere, gate-runs, budget, attribution, subgroup, freeze, determinism, pre-registration]

# Dependency graph
requires:
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 11
    provides: "attributeArm — the shared arm rule this plan's eval imports rather than reimplements"
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 12
    provides: "chat:refusal's two-armed shape, re-asserted here on the reranked configuration"
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 10
    provides: "search_chunks_hybrid, the fused 15/40, and the zzzqqq control proving an empty term array is pure vector search"
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 09
    provides: "the 0.625 complementarity ceiling that ruled out RRF tuning before this plan started"
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 06
    provides: "the accepted 23/40 baseline, the reranker-ceiling SHAPES that chose depth 20, and the c-not-b warning"
provides:
  - "lib/rag/rerank/ — cohere/rerank-v3.5 over the top 20, plain fetch, zero new dependencies, off by default"
  - "eval:compare's filled attribution block and per-subgroup / per-document b/c with a stop token"
  - "armAttribution on every scored run's own summary"
  - "eval/baselines/gate-runs.md — 3 of 5 spent, every one logged"
  - "eval/baselines/hybrid-40.json (30/40) and vecrerank-40.json (32/40)"
  - "05-SEARCH-SPACE.md AMENDMENT A-1 (transport) and A-2 (lexical arm off), both dated"
  - "05-FREEZE-COMMIT.md — frozen_at_commit afde5112, with the held-out-absence proof"
  - "MEASURED: a cross-encoder reaches the conceptual population the lexical arm scored 0.000 on"
  - "MEASURED: rerank-v3.5 is bit-reproducible here — 9 repeat runs, 2 processes, 0 differences"
affects: [05-14, 05-15, FUSE-09, EVAL-03, phase-06]

# Tech tracking
tech-stack:
  added:
    - "cohere rerank-v3.5 via plain HTTPS to api.cohere.com/v2/rerank — no new npm dependency"
  patterns:
    - "Predictions committed BEFORE the run that tests them, so git log distinguishes a prediction from a description"
    - "THE PRODUCT DEGRADES; THE INSTRUMENT REFUSES — one failure, two correct responses"
    - "A vendor transport change is a DATED amendment to the declared space, not a free move"
    - "A boundary pattern is WIDENED when a transport changes, and both negative controls are observed failing"

key-files:
  created:
    - lib/rag/rerank/index.ts
    - eval/baselines/hybrid-40.json
    - eval/baselines/vecrerank-40.json
    - eval/baselines/fused-40.json
    - eval/baselines/rerank-p6.json
    - eval/baselines/rerank-nap.json
    - eval/baselines/vecrerank-p6.json
    - eval/baselines/vecrerank-nap.json
    - eval/baselines/ttft-control-local.json
    - eval/baselines/ttft-rerank-local.json
    - eval/baselines/refusal-rerank-local.json
    - .planning/phases/05-.../05-FREEZE-COMMIT.md
  modified:
    - lib/rag/config.ts
    - lib/rag/retrieve/index.ts
    - lib/rag/retrieve/types.ts
    - scripts/eval-compare.mjs
    - scripts/eval-retrieval.mjs
    - scripts/lib/summarize.mjs
    - scripts/lib/fingerprint.mjs
    - tests/rag-boundary.test.mjs
    - eval/baselines/gate-runs.md
    - .planning/phases/05-.../05-TUNING.md
    - .planning/phases/05-.../05-SEARCH-SPACE.md
    - .planning/phases/05-.../deferred-items.md

key-decisions:
  - "05-10's fused 15/40 COUNTS as m=1: it meets the declared unit exactly and it steered this plan, and the argument against it is recorded beside the ruling"
  - "The reranker returns the FULL candidate list, not the plan's top_n 5 — truncating there would make recall@10/@20 and the reranker ceiling unmeasurable"
  - "Depth 20 not 10, on 05-06's measured ceiling shapes: top-10 recovers ONE question on the NAP document, top-20 recovers SEVEN"
  - "AMENDMENT A-1: the Gateway was abandoned as a TRANSPORT after a 401 then a 403; the model is unchanged, so the declared point in the space is unchanged"
  - "AMENDMENT A-2: 'off' becomes a declared value of the mechanism knob, justified by all three regressions sitting at pure-vector rank 1"
  - "The freeze goes on gate run 3 because it satisfies section 5's at-most-one-regression clause, NOT because 0.800 > 0.750 — against gate run 2 the difference is p=0.6250"
  - "LEXICAL_ARM_ENABLED = false is flipped BEFORE the freeze, because leaving it to 05-15 would guarantee a voided freeze"
  - "A rerank failure degrades to the fused order in the product and STOPS the run in the eval"

patterns-established:
  - "Pre-register per-question predictions with the arithmetic each rests on; a run then tests a mechanism instead of describing an outcome"
  - "When a coordinating instruction and the committed data disagree, verify against the data and say which was wrong"

requirements-completed: [EVAL-04, EVAL-06, FUSE-08]

# Metrics
duration: ~2 days wall (2026-09-03 to 2026-09-04), three checkpoint round trips, ~6h active
completed: 2026-09-04
---

# Phase 5 Plan 13: Tuning, the Reranker, and the Implementation Freeze Summary

**A cross-encoder over the top 20 took the frozen 40 from 23/40 to 32/40 with one regression, `p = 0.0117` — the first configuration in this phase to satisfy the at-most-one-regression clause declared at step 2 — and the implementation is frozen at `afde5112` on a configuration whose reranker half CANNOT ship, because it was measured on a trial key that forbids production use.**

## Record at the top, as `<output>` requires

| | |
|---|---|
| **frozen configuration** | vector arm only (`LEXICAL_ARM_ENABLED = false`) + `cohere/rerank-v3.5` over the top 20 |
| **N/40** | **32/40 = 0.800**, `b = 10`, `c = 1`, exact McNemar **`p = 0.0117`**, `pMid = 0.0063`, Wilson [0.652, 0.895] |
| **gate measurements spent** | **3 of 5** |
| **`fusion-only` count** | 10 — and with one arm there is no fusion, so all ten are the **reranker's**; the label is stale, the count is right |
| **any subgroup regressed?** | **No.** `non-regression clause: satisfied` on all four subgroups |
| **freeze SHA** | `afde511205294cda31dc5b4891ccc222b60d1ca2` |
| **what the customer receives at that SHA** | **23/40**, not 32/40 — the reranker is not shipped |

## The three sentences that matter most

1. **The lever works, and it works on the population this milestone's premise could not reach.** The conceptual subgroup goes `0.375 → 0.688`. That is the population `PROJECT.md` said the misses cluster on, that the step-2 overlap audit measured at mean overlap 0.0229, and that 05-09 measured the lexical arm scoring **exactly 0.000** on. Six of the ten gained questions are conceptual.
2. **The gate number is not a verdict, and the threshold is not the criterion.** `05-SEARCH-SPACE.md` § 5 said, before any data existed, that a net +7 is real *only if at most one question regresses*. Gate run 2 hit 30/40 with **three** regressions and `p = 0.0923` — worse than the `b=9, c=2` case that file named in advance as noise. It was reported as a failure of the declared criterion, not as a pass.
3. **The frozen configuration and the shipped configuration are not the same thing.** The reranker was measured on a **Cohere trial key**, whose terms forbid production use. `isRerankEnabled()` is false everywhere. **D-12's shipping half is OWED AND UNMET** and is recorded as such in three places rather than implied away by the 0.800.

## Performance

- **Duration:** ~2 days wall, three checkpoint round trips (two credential gates, one freeze decision), ~6 h active
- **Tasks:** 3 of 3 (Task 3 was the blocking checkpoint; its decision is recorded in § Checkpoint below)
- **Files modified:** 52 across 17 commits

## Task Commits

| # | what | commit |
|---|---|---|
| 1 | EVAL-06 + EVAL-04 — attribution filled in, subgroup check made addressable | `a64219f` |
| 2 | Budget ruling, gate run 1 logged, the audit reading | `9df0041` |
| 3 | Reranker pre-flight; the 401 credential gate recorded | `fac34ae`, `2f0511c` |
| 4 | The supplied key authenticates — gate moves 401 → 403 (billing, not identity) | `4dcad82` |
| 5 | **FUSE-08** — the reranker, direct transport, off by default | `28cdcb5` |
| 6 | **Gate run 2** — 30/40, fails the declared clause | `c87f2c8` |
| 7 | A rerank failure must degrade, not break the request | `996d645` |
| 8 | The reranker written up with local latency and refusal arms | `1a0aa77` |
| 9 | Occurrence #23 recorded | `6b9448d` |
| 10 | Blockers marked resolved, with what did NOT resolve named | `6094b0a` |
| 11 | **AMENDMENT A-2 and the PRE-REGISTERED predictions** | `5ffb765` |
| 12 | A-2 as code — the lexical arm's declared off switch | `b5ff452` |
| 13 | **Gate run 3** — 32/40, satisfies the clause | `97e9ae7` |
| 14 | `LEXICAL_ARM_ENABLED = false` — the shipped half of the frozen configuration | **`afde511` ← THE FREEZE** |
| 15 | The freeze record with its six proofs | `4c8d65b` |

## The three gate runs, side by side, with the losing ones not deleted

| | run 1 — hybrid, no reranker | run 2 — hybrid + reranker | **run 3 — vector + reranker (FROZEN)** |
|---|---|---|---|
| recall@5 | 15/40 = 0.375 | 30/40 = 0.750 | **32/40 = 0.800** |
| `b` / `c` vs baseline | 0 / **8** | 10 / **3** | 10 / **1** |
| exact McNemar `p` | 0.0078 | 0.0923 | **0.0117** |
| § 5's at-most-one clause | violated | **violated** | **SATISFIED** |
| `SUBGROUP REGRESSION` | fires ×4 | fires ×2 | **does not fire** |
| recall@20 vs baseline 0.900 | 0.875 | 0.875 | **0.900 (+0.000)** |

**Run 3 against run 2 is `b = 3, c = 1, p = 0.6250` — the two are NOT distinguishable from each other.** The 0.800 is not "better than" the 0.750 on the strength of two questions. What separates them is the pre-declared clause, and that is why the freeze went where it did.

## Pre-registration, and the prediction that contradicted its own instruction

Before gate run 3 executed, five per-question predictions were committed (`5ffb765`), each with the arithmetic it rested on. **All five were confirmed.**

| id | predicted | outcome |
|---|---|---|
| `n01` | recovered (uncertain) | rank 2 — hit |
| `n19` | recovered (uncertain) | rank 2 — hit |
| **`p6-10`** | **still lost, ~rank 12** | **rank 14 — miss** |
| `n02` | recovered at rank 1 | rank 1 — hit |
| `n18` | lost, certain | not retrieved |

`p6-10` is the one that mattered. The instruction authorising the run predicted all three regressions would recover; the committed data said `p6-10` would not, because the reranker had already scored **fourteen** chunks above its gold and **eleven of those fourteen** sit in the vector pool too. A cross-encoder scores pairs independently, so changing the pool could not change its verdict on that document — only its competition. **The data was right and the instruction was wrong, and both are on the record.**

## Determinism — the question a hosted model raises in a phase called *a deterministic instrument*

- `identical: 3/3 runs, 20/20 questions` on **both fixtures, on all three reranked configurations** — nine repeat runs.
- **Zero differences across two independent processes an hour apart** on the full ordered 20-candidate identity key (`ranAt 16:30:23Z` and `17:30:02Z`).
- **0 retries** across all questions, so nothing was quietly reshaped by a rate-limit recovery.

**What it licenses and what it does not:** on this corpus, this candidate set and these queries, `rerank-v3.5` returned the same ordering every time. It is **not** a general claim about cross-encoders and it does not make the reranker part of HARN-01's guarantee — it is a measured property of a vendor that can change without telling anyone. **The mitigation is the measurement: `--repeat 3 --assert-identical` runs on every gate run and will fail loudly the day it stops being true.**

## Cost and latency — measured, and LOCAL is labelled LOCAL

- **Cost:** `billed_units.search_units` = **1 per question**. A 40-question gate run costs about **4 cents**; the whole plan including probes was under **$0.25**.
- **Vendor latency, spaced (n = 40, 0 retries):** median **349 / 371 ms** per fixture, max 916 ms.
- **TTFT, local, with a same-hour control:** 1337 ms reranker-off → **1421 / 1487 ms** reranker-on. The lever costs roughly **+85 to +150 ms** at the median, inside the run-to-run spread at n = 9.
- **Anti-vacuity:** the dev server's log carries **21 `[SEARCH] rerank` lines with 0 failures** during the live arms. The first attempt at this measurement hit a *different* pre-existing dev server, returned `fetch failed` on every run, and **was discarded rather than interpreted**.

**The deployed re-assertion is OWED AND UNMET.** No deployed build runs this phase's retrieval, and the no-push decision stands.

## Refusal, re-asserted like-for-like

| arm | 05-12 (no reranker) | this plan (reranker on) |
|---|---|---|
| unanswerable refused | 6/6 | **6/6** |
| **gate 1 false refusals — what D-15 binds** | **0 of 14** | **0 of 14** |
| gate-2 false refusals | 4 of 14 | **5 of 14** (`p6-02` added) |

One question at n = 14 is not a p-value and is not dressed up as one. 05-12's non-attribution stands: `chat:refusal` makes no retrieval call, so it cannot say whether the gold chunk was in context.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical] A rerank failure broke the entire request**

- **Found during:** Task 2, by the LOCAL `chat:ttft` run — not by reading the code
- **Issue:** Six consecutive rerank calls hit the trial key's 10/min limit, returned 429 after their retry, and `RerankError` propagated out of `searchChunks`. **Six chat requests that would otherwise have refused correctly returned an error instead.** The refusal arm read `0/6 refused`. A vendor rate limit had become a broken product surface, and nothing in the type system, the 260 tests, the typecheck or the build would have caught it.
- **Fix:** `searchChunks` catches it, logs the failure **class** only — never the response body, which is where a credential ends up echoed into a log — and returns the fused order. **THE PRODUCT DEGRADES; THE INSTRUMENT REFUSES:** `eval-retrieval.mjs` stops the run on a non-null `rerank.failed`, because a gate run that scored some questions unreranked would stamp `reranker: on` over a configuration that was partly off.
- **Commit:** `996d645`

**2. [Rule 1 - Bug] `tookMs` was timing my own throttle**

- **Issue:** The rate-limit sleep ran inside the timed region, so the first `prilojenie-6` run reported a median rerank latency of **6663 ms** — an elevenfold overstatement that would have gone straight into a TTFT argument.
- **Fix:** the clock starts after the sleep; `waitedMs` is reported separately. The contaminated run was **discarded and re-run** rather than explained away, which also produced the cross-process determinism evidence.
- **Commit:** `28cdcb5`

**3. [Rule 1 - Bug] The plan's `topN: 5` would have destroyed the instrument**

- **Issue:** The plan's interface sketch requests the top 5 back from the reranker. That truncates the candidate list to 5, making `recall@10`, `recall@20` and the reranker ceiling unmeasurable — and `recall@20` holding still is the only cheap proof that the reranker reordered rather than replaced.
- **Fix:** the **full** candidate list is requested back and the caller truncates to its own `topK`. Measured payoff: `recall@20` moved **+0.000** on the frozen run.
- **Commit:** `28cdcb5`

**4. [Rule 2 - Missing critical] Reranking `topK` rows is not reranking the top 20**

- **Issue:** the chat asks for ~8 rows, so the SQL would have returned 8 and the reranker would have reordered 8 — never reaching the retrieved-but-mis-ranked population the lever exists for.
- **Fix:** `searchChunks` widens its fetch to `RERANK_CANDIDATE_DEPTH` when reranking and truncates **after** the reordering.
- **Commit:** `28cdcb5`

**5. [Rule 2 - Missing critical] The boundary pattern could not see the new transport**

- **Issue:** `RERANK_PATTERN` knew only the Gateway's shapes. A direct HTTPS call matched none of them, so the boundary test would have gone green over a live vendor call.
- **Fix:** pattern **widened**, the emptiness assertion **flipped** into a positive anti-vacuity assertion naming the module, and containment enforced. Tests 8 → 9. **Both negative controls observed failing**: a vendor literal placed outside the allow-list fires containment; blinding the pattern fires anti-vacuity while containment goes green over an empty set.
- **Commit:** `28cdcb5`

**6. [Rule 1 - Bug] `waitedMs` never crossed the `searchChunks` boundary**

- **Issue:** added to the outcome type but not threaded to the caller, so `rerankWaitedMs` was absent from the committed runs. Caught by reading the artefact, not the code.
- **Fix:** threaded, with a comment saying why the two committed gate runs carry `null` and why re-running sixty rate-limited vendor calls to populate a field whose value is arithmetic would have been spending for nothing.
- **Commit:** `c87f2c8`

**7. [Rule 1 - Bug] My own docblock tripped the sibling generation boundary**

- **Issue:** `lib/rag/rerank/index.ts` explained which provider package it deliberately does **not** use, and naming that package matched `tests/llm-boundary.test.mjs`'s import detector. The file has zero such imports.
- **Fix:** the prose was **reworded and no allow-list was widened**; the exact version numbers moved to `deferred-items.md`. The near-miss is recorded in the boundary test's own docblock, because its prediction that a reranker "matches none of those three" was right about code and wrong about prose.
- **Commit:** `28cdcb5`

### Amendments to the declared search space, both dated

- **A-1 (2026-09-03) — transport.** The Gateway is unreachable (401 expired OIDC, then 403 no card). `rerank-v3.5` reached directly is the **same declared point**; the model did not change. Recorded as an amendment rather than slipped in as plumbing.
- **A-2 (2026-09-04) — `off` becomes a declared value of the mechanism knob.** Justified by all three of gate run 2's regressions sitting at pure-vector rank **1**, and by the vector pool's `recall@20` 0.900 against the fused 0.875. **Its cost — `n18` lost outright — was recorded in the amendment BEFORE the run.**

### Occurrence #23 of prescribed-text-defeats-its-own-grep

`grep -c "originalIndex" lib/rag/rerank/index.ts >= 1` names the **AI SDK's** field. The direct REST API returns `index`. Closed in the stronger form the criterion's own sentence states: committed count `originalIndex` **0**, and the rule is not merely followed but **enforced** — `assertIndexCoverage()` throws on a wrong count, an out-of-range index or a duplicate. Running total: **23** (Phase 3: 2, Phase 4: 13, Phase 5: 8).

---

**Total deviations:** 7 auto-fixed (3× Rule 1 as bugs, 4× Rule 2), 2 dated amendments, 1 verification defect. **No acceptance criterion was weakened; three were strengthened** (the boundary test, the reranker's index mapping, the candidate-list breadth). **No FIXED knob was turned** — `rrf_k`, arm weights, arm depths, `hnsw.*`, the embedding model and `MIN_SIMILARITY` are all untouched.

## Checkpoint — Task 3, the freeze decision

Three checkpoints were returned to the user in this plan. All three answers are on the record.

1. **Credential gate (401).** → *"A. The reranker proceeds; TTFT is measured locally and labelled local."*
2. **Credential gate (403, billing).** → the user **declined to add a card** and supplied a free **Cohere trial key** instead, with the direct REST transport.
3. **The freeze (Task 3's `checkpoint:decision`).** → **`spend-more`**, verbatim: *"Run ONE more gate configuration — vector + reranker top-20, lexical arm disabled. m goes to 3 of 5, leaving 2."* With the instruction that if it satisfied § 5, freeze on it.

**It satisfied § 5, so the freeze went on gate run 3.** Both losing configurations are recorded side by side above and neither was deleted. No fourth run was spent; **two remain**.

## Requirement state (P7) — confirmed, not assumed

- **EVAL-06 — CLOSED.** Every hit is attributed by `attributeArm`, the same rule `/search` renders, imported and never reimplemented. Counts are `null`, never `0`, when a file cannot answer. **Honest limit recorded:** the four-way rule predates the third pipeline stage, so its `fusion-only` class now catches the reranker; the count is right, the word is stale, and a fifth value is deferred rather than changed at the freeze.
- **EVAL-04 — CLOSED.** `SUBGROUP REGRESSION` is a printed stop token, `b`/`c` are reported per `question_type` **and per document**, and the per-document split is real for the first time — the compare tool now prefers the record-level label, closing the half of 05-06's deferred item that was left to this plan.
- **FUSE-08 — CLOSED as applied-and-measured, NOT as shipped.** In one sentence, as `<output>` asks: *the reranker was applied, both ceiling checks were recorded before the decision, it is measured across two configurations and three gate runs, and it is **not shipped** because the only available key forbids production use — so D-12's shipping half is owed and unmet.*
- **FUSE-09 — Pending.** The 40's number exists; the held-out set blocks the gate and has not been authored.
- **EVAL-03 — Pending.** No verdict is rendered until 05-15.
- **LEX-01 … LEX-07 — closed as built and measured, AND the arm is not in the shipped path.** Said explicitly in `05-FREEZE-COMMIT.md` § 5 so the checkboxes cannot imply otherwise.
- **`m` = 3 of 5.** Two remain and this plan spends neither.

## Known Stubs

None. Every export added is called: `rerankChunks` and `isRerankEnabled` by `searchChunks`, `RerankError` by its catch, `armAttributionOver` by both the runner and the compare tool, `LEXICAL_ARM_ENABLED` and both `RERANK_*` constants by the retrieval path and the config stamp.

**`LEXICAL_ARM_ENABLED = false` is not a stub and not dead code.** It is a measured decision with the three gate runs behind it, and the machinery it disables is deliberately preserved so a different corpus is a re-measurement rather than a rebuild.

## Issues Encountered

- **Two credential walls and a declined payment method** cost two checkpoint round trips before a single measurement was possible. The 401 → 403 → direct-REST path is recorded in full in `05-TUNING.md` §§ 6, 6.1 and in AMENDMENT A-1.
- **`next dev` refuses a second server for the same directory.** The first TTFT attempt silently measured a pre-existing server on another port and returned `fetch failed` on every run. Discarded, then re-run against a server whose log was checked for `[SEARCH] rerank` lines before any number was quoted.
- **A trial key at 10 requests/minute shapes how everything runs.** Gate runs are spaced at 6.5 s (≈12 min each); the refusal arm needed the same spacing; the TTFT arm deliberately did not, and its tail carries one 2686 ms outlier whose rerank call took 4451 ms with **0 retries** — the key soft-throttling a burst, not a slow model.

## Next Phase Readiness

- **05-14 — author the held-out set now.** The implementation is frozen at `afde5112` and **no file under `lib/rag/` or `supabase/migrations/` has changed since** (`git diff --name-only afde5112 HEAD -- lib/rag/ supabase/migrations/` returns **0**). The fixture must be authored **after** that commit; the proof that it did not exist at it is in `05-FREEZE-COMMIT.md` § 3.
- **05-15 — three things.** (1) The verdict is not the threshold: report `32/40, b=10, c=1, p=0.0117, m=3` and say that § 5's clause is what the freeze turned on. (2) **The customer receives 23/40 at the freeze commit, not 32/40** — the reranker cannot ship on a trial key, and any close that implies otherwise is false. (3) `n18` is lost by the frozen configuration, and a human has seen what that costs end to end.
- **The reranker's shipping path is one production key and one environment variable.** The code is complete, wired, boundary-tested and exercised by three gate runs.
- **Nothing was pushed to `origin`.** The deployed preview remains knowingly broken by the standing decision.

## Self-Check: PASSED

Files claimed created — all present on disk (12/12 verified). Commits claimed — all present in `git log` (17/17 verified).

Measured, not asserted:

- `npm test` — **260 pass / 0 fail**; `npm run typecheck` — exit 0; `npm run build` — exit 0
- `npm run retrieval:verify` — **6/6 assertions passed**
- `eval/baselines/gate-runs.md` — **3 data rows**, cap 5 ✔
- `eval/baselines/hybrid-40.json` — 40 records, `recall@5 = 0.75`, `armAttribution` present
- `eval/baselines/vecrerank-40.json` — 40 records, `recall@5 = 0.80`, `armAttribution` present
- `git cat-file -e afde5112…` — exit 0; `git merge-base --is-ancestor afde5112… HEAD` — exit 0
- `git cat-file -e afde5112…:eval/fixtures/heldout-bg.json` — **fails**; `git ls-tree -r` at that SHA matching `heldout` — **zero paths**
- `git diff --name-only afde5112… HEAD -- lib/rag/ supabase/migrations/` — **0 files**; the freeze holds
- `git status --porcelain` at the freeze — **empty**
- `grep -c "attributeArm" scripts/eval-compare.mjs` — 6; `grep -c "SUBGROUP REGRESSION"` — 1; `grep -c "unavailable (this baseline predates"` — 1
- `grep -rln "api.cohere.com\|rerank-v3.5\|cohere/rerank" lib/ app/ components/` — exactly two files, both allow-listed
- `grep -rn "openai.chat(\|gpt-5" lib/rag/rerank/ lib/rag/retrieve/` — **nothing**
- anti-vacuity on the frozen run — `[SEARCH] terms 0 (lexical arm OFF)` on **60/60** calls per fixture, zero non-empty term lists, `configStamp.lexicalArm = 'off'`
- the API key appears in **no** committed file, log, results JSON or summary

---
*Phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument*
*Completed: 2026-09-04*

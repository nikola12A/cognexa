---
phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
plan: 11
subsystem: retrieval
tags: [schema-drift, negative-control, boundary-test, attribution, search-ui, checkpoint, rrf]

# Dependency graph
requires:
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 10
    provides: "search_chunks_hybrid, the dropped predecessor, the four new RetrievedChunk fields, and the retrieval:verify failure this plan repairs"
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 08
    provides: "the boundary test and its committed 10-path mention inventory — this plan's worklist"
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 09
    provides: "the arm-level win/loss id sets, and n18 as the question retrieved by nothing else at any depth"
provides:
  - "scripts/retrieval-verify.mjs — SIX assertions over the fusion function and BOTH indexes, 6/6 green against the hosted project"
  - "A5: zero pg_proc rows under the superseded name, paired with exactly one of the new"
  - "A6: the lexical GIN index proved usable by @@, with a negative control observed failing in BOTH directions"
  - "tests/rag-boundary.test.mjs — the zero-occurrence assertion 05-08 could not write; 7 -> 8 tests"
  - "lib/rag/retrieve/attribution.ts + tests/attribution.test.mjs — attributeArm, the rule /search and 05-13's eval both read"
  - "/search shows лекс. / вект. / сливане per row with a one-word Bulgarian attribution badge"
  - "OBSERVED BY A HUMAN, first time in this project: n18 at fused position 1 from vector rank 33, and /chat answering it correctly with that chunk as citation [1]"
affects: [05-13, 05-15, FUSE-08, SCOPE-06]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A negative control is only trusted once it has been observed failing under deliberate misdirection — in BOTH directions where the assertion names a specific index"
    - "A rule shared by a page and an evaluation lives in one pure module, so the picture and the number cannot disagree"
    - "A partial human verification is recorded as PARTIAL with the untested half named, never collapsed into an approval"

key-files:
  created:
    - lib/rag/retrieve/attribution.ts
    - tests/attribution.test.mjs
  modified:
    - scripts/retrieval-verify.mjs
    - tests/rag-boundary.test.mjs
    - tests/citations.test.mjs
    - components/search/SearchPanel.tsx

key-decisions:
  - "The assertion count went 4 -> 6 and the body-drift fragment list 4 -> 12; nothing was deleted to make the script pass"
  - "A1 asserts the trigram GUC ABSENT rather than skipping the branch, so a script that only tested the branch that shipped cannot go green on either"
  - "The superseded name is proved gone TWICE — from pg_proc by A5 and from the TypeScript sources by the boundary test — because the two catch opposite failures"
  - "attributeArm throws on a non-positive or fractional k rather than attributing every row to fusion, because that zero is read as a finding"
  - "The three score-shaped keys are named LITERALLY in the `in` form in tests/citations.test.mjs alongside the array loop, so a grep and a reader can both see which fields are forbidden"

patterns-established:
  - "Where an assertion names one specific index, misdirect it BOTH ways: point the positive assertion at the wrong index and the negative control at the index the control genuinely reaches"

requirements-completed: [FUSE-04, FUSE-05, FUSE-06]

# Metrics
duration: ~55min
completed: 2026-09-02
---

# Phase 5 Plan 11: The Strengthened Instrument and the First Human Look at /search Summary

**`retrieval:verify` was repaired by going up rather than down — four assertions to six, four body-drift fragments to twelve, with a new proof that the superseded function is gone from `pg_proc` and a new proof that the lexical arm's index is actually usable, whose negative control was observed failing in both directions — and then a human opened `/search` for the first time in this project's history and watched RRF put `n18` at fused position 1 from vector rank 33, with `/chat` answering it correctly from that chunk.**

## The assertion count, which is how this plan is judged

**`4 -> 6`.** The plan's own rule: a repair that lands at 4 has weakened the net regardless of how the fragments read.

| | before 05-11 | after |
|---|---|---|
| assertions | 4 | **6** |
| body-drift fragments | 4 | **12** |
| `tests/rag-boundary.test.mjs` tests | 7 | **8** |
| `npm test` | 228 | **237** |

`npm run retrieval:verify` → **6/6 assertions passed**, against the hosted project.

- **A1** — exactly one `search_chunks_hybrid`; `hnsw.ef_search=100` pinned; `search_path` includes `extensions`; `prosecdef === false`; **twelve** normalised body fragments present. All seven fragments the plan listed are in the twelve.
- **A2** — the HNSW index usable by `<=>` under `enable_seqscan = off` and `enable_sort = off` on a `max: 1` pool, with its `<->` / `<#>` negative control **kept**.
- **A3** — the foreign-tenant probe with an identical vector, plus its self-hit control. Kept, renamed.
- **A4** — the missing-tenant call, SQLSTATE 42883. Kept, renamed.
- **A5 — NEW** — zero `pg_proc` rows under the superseded name.
- **A6 — NEW** — the lexical `gin (content_tsv)` index usable by `@@`, with a mandatory negative control.

### The trigram branch is asserted in the direction it actually went

A1 does not skip the trigram check because the trigram arm did not ship. It asserts the `pg_trgm.*` `proconfig` entry is **absent**, with the failure message explaining that a returning arm must flip the branch to REQUIRE the entry rather than delete the check. A script that only tested the branch that shipped would go green on either world.

### Why A5 is the strong form and A1's "exactly one" is not

Before the fusion this script asserted *"exactly one function called `<the old name>`"* — which a re-added overload satisfies perfectly. That overload takes no query terms, applies no fusion and, from Phase 6, would take no client scope, so anything reaching it returns unfiltered rows with nothing anywhere raising. **Zero-of-the-old paired with exactly-one-of-the-new cannot be satisfied by a resurrected overload.** That is FUSE-07 mechanised, and it is the assertion a future one would trip.

## A6's negative control, observed failing — in both directions

The plan required the control to be observed failing when deliberately misdirected. It was run twice, on the live project, against a copy of the script that was deleted afterwards.

**Misdirection 1 — the negative control pointed at the index it genuinely reaches.** Changed to require that the `like '%…%'` plan does not name the **trigram** index. It does name it, so:

> `✖ 6) chunks_content_tsv_idx is usable by @@ (the LEXICAL arm)` — NEGATIVE CONTROL FAILED … **failed after 5/6 assertions**

**Misdirection 2 — the positive assertion pointed at the wrong index.** Changed to require that the `@@` plan names the **trigram** index. It does not, so assertion 6 failed again at 5/6, and the plan dump printed what it actually reaches:

```
Bitmap Heap Scan on chunks
  Bitmap Index Scan using chunks_content_tsv_idx
```

**Both halves fire, so assertion 6 is index-SPECIFIC in both directions** rather than "some index was used". This is stronger than A2's control, and it is stronger for a reason worth keeping: the `like '%…%'` predicate genuinely reaches the *unused trigram index over the same column*, so the control proves "an index IS used and it is the wrong one" instead of merely "no index was used". The observation is written into the script's own docblock so the next reader does not have to take it on trust.

The healthy plan, for the record:

```
Limit / Result / CTE Scan / CTE Scan / Sort / Nested Loop
  / Bitmap Heap Scan on chunks / Bitmap Index Scan using chunks_content_tsv_idx
  / Index Scan using documents_pkey on documents
negative control: like '%…%' does NOT name chunks_content_tsv_idx (it reaches chunks_content_norm_trgm_idx instead)
```

## FUSE-05's strongest form, which 05-08 could not write

`tests/rag-boundary.test.mjs` gains **surface 2b**: the superseded function name appears in **zero** files under `lib/`, `app/` and `components/`. 05-08 recorded that this assertion was unwritable while that function still served production — every one of its ten inventoried mentions described live behaviour. Migration 0003 dropped it, so it is writable now, and it passes.

**Both proofs are needed and they catch opposite failures.** A5 catches a resurrected function nothing calls. Surface 2b catches a *caller* — or a comment that rationalises one later — naming a function that no longer exists, which fails at **run time** with PGRST202 on a customer request rather than at build time.

`RPC_PATTERN` still covers **both** names, deliberately and as the plan instructed. Narrowing it to the surviving name would make a future rename silently disarm the anti-vacuity assertion on `lib/rag/retrieve/index.ts` — the exact reason it was written to cover two names before either rename happened.

**Negative control, observed:** a new `lib/rag/_nc-superseded.ts` whose only content is a comment naming the dropped function. **6 pass / 2 fail** — surface 2b and the mention inventory both fired and both named the path. File deleted, tree clean.

## FUSE-04 — the drill-down, and the rule the page and the eval share

`lib/rag/retrieve/attribution.ts` is pure: its only import is a **type**, erased at compile time, so it is safe in a browser bundle and can never drag the service-role client into one. `/search` imports it directly, never through the `@/lib/rag` barrel.

    'lexical-only' | 'vector-only' | 'both' | 'fusion-only'

**Why it is a shared module rather than a helper in the page.** The badge a human reads while tuning and the per-arm counts 05-13 reports must be the same rule. Two functions would disagree, and the disagreement would be discovered *while looking at a tuning result* — the worst possible moment, because it is indistinguishable from the tuning having done something.

**`fusion-only` is the number the phase's Success Criterion 2 turns on**: rows that reached the fused top-k without either arm ranking them in its own top-k. A `fusion-only` count of 0 with recall unchanged is the exact signature of "this is the vector arm with extra steps".

**A non-positive or fractional `k` throws** rather than returning `fusion-only` for every row. That zero would be read as evidence, and a finding must not be producible by a bad argument.

`tests/attribution.test.mjs` — **8 tests, 22 assertions**, all four branches, both null cases, the inclusive boundary at `k` and `k+1`, the default, the throw, and an anti-vacuity test that the same row attributes differently at `k = 1` (every other test uses `k = 5`, so all of them would pass if the parameter were ignored).

On the page, per row: `лекс. N · вект. N · сливане N`, an em-dash wherever an arm did not return the row, a one-word badge (`лексикален` / `векторен` / `и двата` / `само сливане`), and both arm scores plus the fused sum as secondary detail. A legend under the result count explains all of it, because three unlabelled numbers per row are three numbers nobody trusts.

**The fused score is provably absent from the citation layer.** `grep -rn "fusedScore" lib/rag/citations.ts lib/rag/prompt/` returns nothing, and `tests/citations.test.mjs` now names `'similarity' in`, `'lexicalScore' in` and `'fusedScore' in` **literally**, in the strong `in` form, alongside the array loop 05-10 introduced. The loop reads its keys from an array, so no reader and no grep can see from the assertion which fields are forbidden, and a key quietly deleted from that array removes a check. The three literal lines survive that.

## /search checkpoint answers

Recorded item by item, verbatim, as the plan requires. **(b) is PARTIAL and is not collapsed into an approval.**

**(a) — YES.** „Да — трите колони „лекс. / вект. / сливане" се показват правилно, етикетите („лексикален", „само сливане", „и двата") рендерят добре."

**(b) — PARTIAL. Only the first half was verified.** The slider label re-render was confirmed: „Плъзгачът показва „Минимална близост: 0.00" — реагира на смяна." **The second half was NOT tested** — whether rows showing `близост —` survive the filter rather than being silently dropped. The user's own words: „Ще пробвам филтрирането с по-висок праг след малко." See § The one verification still open below.

**(c) — YES, nothing broken.** „Нищо визуално счупено. Всичко изглежда чисто."

### The step-2 observation — the first direct human look at the new arm

Verbatim, and it carries one observation beyond what was asked:

> „Лексикалното рамо ясно намери нещо, което векторното пропусна. За „ако дейността ми е в една страна..." MAP_Guidance_BG стр. 8-9 излезе лекс. 4 · вект. 33 · сливане 1 — векторното само нямаше да го хване (ранг 33 = извън топ-8), а RRF го извади №1 и /chat даде верен отговор с това като цитат [1]."

**Two things 05-13 must read out of that sentence, and neither may be used to soften the other.**

1. **This is `n18`** — the question 05-09 measured as retrieved by **nothing else in this system at any depth**. A human has now seen RRF place it at **fused position 1 from vector rank 33**. 05-10's aggregate remains exactly what it measured: **15/40 against 23/40, `b = 0`, `c = 8`**. Both are true and they are not in contradiction. The regression is an aggregate over forty questions; this is the one case where fusion is the **only** path to the answer. Do not let the regression erase this case, and do not let this case soften the regression.

2. **The user observed the END-TO-END path, not just the ranks:** retrieval → chat → citation `[1]`, with a correct answer. That is stronger evidence than the `/search` table alone, because it shows the chunk fusion promoted actually reaching the customer surface as a cited answer. It was not asked for and it is the most valuable line in the checkpoint.

## The one verification still open

**NAMED AS AN OUTSTANDING ITEM, not carried as an approval.** Per the 04-09 precedent this plan cites: a partial approval recorded as a blanket one hands the next plan a false baseline.

> **OPEN — `/search` similarity slider, second half of (b):** does a row displaying `близост —` (no vector-arm score) survive when the „Минимална близост" slider is raised above 0, rather than being silently filtered out?

The **implementation** is correct and was read: `lib/rag/retrieve/index.ts:136` filters with `r.similarity === null || r.similarity >= floor`, so a null-similarity row is exempt by construction, and the slider label now says so in Bulgarian. **That is code reading, not observation**, and this phase's whole discipline is that the two are different. It is also cheap to close — raise the slider on the `n18` question and confirm the `лекс. 4 · вект. 33` row is still there.

It is recorded in `deferred-items.md` so it surfaces in `/gsd:progress` and `/gsd:audit-uat`, and as a blocker in `STATE.md`. **05-13 should close it in its first minutes**, since `/search` is the instrument its tuning loop is watched through.

## Performance

- **Duration:** ~55 min (this session; a previous run of Task 1 was interrupted by a rate limit and left an uncommitted draft)
- **Tasks:** 3 of 3
- **Files modified:** 6 (2 created, 4 edited)
- **Ran in parallel with 05-12** and touched none of its files.

## Task Commits

1. **Task 1: FUSE-06/FUSE-05 — the drift assertions go from four to six** — `ec3bc7b` (test)
2. **Task 2: FUSE-04 — the /search drill-down and the shared arm rule** — `19890c9` (feat)
3. **Task 3: the checkpoint** — documentation only; its artefact is the answers above, following the 05-08 Task 2 precedent.

## The interrupted draft, and what was done with it

Task 1 had an uncommitted draft from a rate-limited earlier run: `scripts/retrieval-verify.mjs`, +270/−44. It was **read and verified against the plan and against a running database before any of it was trusted**, which is the only correct treatment of work nobody has checked.

**Kept:** the six-assertion structure, A5, A6 with its trigram-index negative control, and the widened fragment list. **All six assertion criteria and all six acceptance greps passed as written** — including the sharp one, `grep -c "match_chunks" scripts/retrieval-verify.mjs` returning exactly **1**, the single occurrence inside A5's must-be-zero query.

**Corrected:** the draft's prose claimed the fragment list went "from four entries to eleven" in two places. It has **twelve** entries. The runtime output was self-consistent (it prints `REQUIRED_FRAGMENTS.length`), so nothing was broken — but a file whose entire purpose is that the written claim matches the deployed reality may not miscount its own assertions. Both places now read TWELVE.

**Verified, not assumed:** nothing in the draft had ever been run against a database. It was, and it passes 6/6.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The draft's docblock miscounted its own fragment list, twice**

- **Found during:** Task 1
- **Issue:** two prose statements said "eleven" fragments where the list has twelve.
- **Fix:** both corrected to TWELVE.
- **Committed in:** `ec3bc7b`

**2. [Rule 2 - Missing critical] The three score-absence assertions no longer existed in the `in` form the plan's criterion greps for**

- **Found during:** Task 2
- **Issue:** 05-10 replaced the literal `'similarity' in c === false` assertion with an array-driven loop. The loop is stronger in coverage and **weaker in legibility**: `grep -c "'similarity' in" tests/citations.test.mjs` returned **0**, and a key silently removed from that array removes a check with no other trace.
- **Fix:** the three keys named literally in the `in` form **alongside** the loop, not instead of it, with the reason written above them.
- **Verification:** all three greps return 1; `node --test tests/citations.test.mjs` passes.
- **Committed in:** `19890c9`

**3. [Rule 2 - Missing critical] The boundary test's docblock said three surfaces where the file tracks five**

- **Issue:** stale since 05-08 (it already tracked four); this plan added the fifth.
- **Fix:** the docblock now enumerates all five by name.
- **Committed in:** `ec3bc7b`

### A finding that is not a deviation, and it nearly became a false defect report

**The lexical arm appeared completely dead on the first pre-flight probe, and it was my own shell.** Probing `/api/search` from Git Bash on Windows with the question passed through `argv`, the server logged `[SEARCH] terms 0` for **both** Bulgarian questions while the Latin nonsense string `zzzqqq wwwvvv` logged `terms 2` — the exact inversion of what should happen — and every `лекс.` cell came back empty with similarities capped at 0.20 instead of the baseline's 0.31–0.48.

That reads precisely like a broken normaliser, and it was one command away from being reported as a blocking defect in the checkpoint. It is **the shell mangling Cyrillic in the request body**. Re-sent as a UTF-8 body written to a file by Node, the same three questions log `terms 3`, `terms 4`, `terms 2` and return real lexical ranks. **Browsers send UTF-8, so the product is unaffected** — but anyone probing `/api/search` from a Windows shell will see a dead lexical arm and believe it.

The governing precedent is quick task 260822-rk7: *a probe that hides which request it actually sent produces numbers describing a configuration nobody chose.* The `[SEARCH] terms N` log line 05-10 added is what caught it, working exactly as its comment says it should.

### Deferred, out of scope

- **`npm run lint` is broken** — the script is `next lint`, removed in Next 16, and it fails with `Invalid project directory provided, no such directory: …\lint`. Pre-existing, unrelated to this plan's changes, not touched. Recorded in `deferred-items.md`.
- **The `middleware` file convention is deprecated** in this Next version (`next dev` prints a codemod hint on every boot). Pre-existing, not touched.

---

**Total deviations:** 3 auto-fixed (1× Rule 1, 2× Rule 2)
**Impact on plan:** No acceptance criterion was weakened. Two were strengthened. No fixed knob was turned and no measurement was altered.

## Requirement state (P7) — confirmed, not assumed

- **FUSE-04 — CLOSED.** `/search` shows lexical rank, vector rank and fused rank per result, with an attribution badge computed by `attributeArm`, the same rule 05-13's eval will call. A human has seen it render, including the em-dash cases.
- **FUSE-05 — CLOSED in its strongest form.** The boundary test now also proves the superseded function name appears in **zero** files under `lib/`, `app/` and `components/`. 8 tests, one new negative control observed failing.
- **FUSE-06 — CLOSED.** The drift assertions are updated to the new body and the count went **4 → 6**. Nothing was deleted to make the script pass.
- **`m` is still 0 of 5.** `eval/baselines/gate-runs.md` has zero data rows and was not touched. No configuration was scored and no knob was turned.
- **Nothing was pushed to `origin`.** The deployed preview remains knowingly broken by the standing user decision.

## Known Stubs

None. Every export added is called: `attributeArm` and `ATTRIBUTION_K` by `components/search/SearchPanel.tsx` and by `tests/attribution.test.mjs`, `ArmAttribution` by both label maps in the page.

**The open half of (b) is not a stub.** It is an untested behaviour of shipped, correct code, named as an open verification rather than hidden.

## Issues Encountered

**A rendering nuance the checkpoint surfaced and the legend now explains.** The badge always judges against each arm's **own top `ATTRIBUTION_K` = 5**, so at top-k 8 a row at fused position 6–8 with `вект. 6` reads „само сливане". That is the specified rule and it is shared with the eval, so it was not changed to be prettier on the page — the legend under the result count states it instead.

## Next Phase Readiness

- **05-13 (tuning)** — three things. (1) **Close the open half of (b) first**; `/search` is the instrument the tuning is watched through and it must not carry an unresolved question into the loop. (2) `attributeArm` is ready to import; the `fusion-only` count is the Success Criterion 2 signature and it must be computed with that function, not re-derived. (3) The `n18` observation above is tuning context and is not a reason to tune RRF — the standing user decision still sends the `m ≤ 5` budget to D-12, the reranker.
- **05-15 (the verdict)** — the checkpoint's step-2 sentence belongs in the record beside 05-10's 15/40. A phase that closes `gate: fail — accept` and disables the lexical arm would lose `n18` outright, and a human has now seen what that costs end-to-end.
- **`retrieval:verify` is green again** and is the strongest safety net in the repository. Its docblock records the misdirection procedure; re-run it before trusting any edit to assertion 2 or 6.

## Self-Check: PASSED

Files created — both present on disk: `lib/rag/retrieve/attribution.ts`, `tests/attribution.test.mjs`

Commits — both present in `git log`: `ec3bc7b`, `19890c9`

Measured, not asserted:

- `npm run retrieval:verify` — **6/6 assertions passed**, exit 0
- A6 misdirected twice — **failed after 5/6** both times, temp copy deleted
- `node --test tests/rag-boundary.test.mjs` — **8 pass**; negative control **6 pass / 2 fail**, file deleted
- `node --test tests/attribution.test.mjs` — **8 pass / 22 assertions**
- `node --test tests/citations.test.mjs` — passes with all three `in`-form assertions
- `npm test` — **237 pass / 0 fail** (228 before this plan, +9)
- `npm run typecheck` — exit 0; `npm run build` — exit 0
- `grep -c "match_chunks" scripts/retrieval-verify.mjs` — **1**
- `grep -c "enable_seqscan" scripts/retrieval-verify.mjs` — **13** (≥ 2 required)
- `grep -cE "<->|<#>" scripts/retrieval-verify.mjs` — **5** (≥ 1 required)
- `grep -c "chunks_content_tsv_idx\|chunks_content_norm_trgm_idx"` — **2** (≥ 2 required)
- `grep -c "max: 1" scripts/retrieval-verify.mjs` — **3** (≥ 1 required)
- `grep -c "full outer join" scripts/retrieval-verify.mjs` — **1**
- `grep -c "export function attributeArm" lib/rag/retrieve/attribution.ts` — **1**
- `grep -c "fusion-only" lib/rag/retrieve/attribution.ts` — **6** (≥ 1 required)
- `grep -c "attributeArm" components/search/SearchPanel.tsx` — **2** (≥ 1 required)
- `components/search/SearchPanel.tsx` contains `лекс.` (7), `вект.` (6), `сливане` (5), `—` (18)
- `grep -rn "fusedScore" lib/rag/citations.ts lib/rag/prompt/` — **nothing**
- `grep -cE "onClick" components/search/SearchPanel.tsx` — **0**; no container carries a handler
- No `as` cast or `!` assertion was added for the nullable similarity — the only two `as number` casts in the file are 05-10's pre-existing `body.count` / `body.tookMs` parses
- `/search` served **200** authenticated; `/api/search` returned 8 rows with real ranks on all three checkpoint questions
- `eval/baselines/gate-runs.md` — **zero data rows**, `m = 0 of 5`
- No `.tmp-*` scratch file survived; no file belonging to 05-12 was touched

---
*Phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument*
*Completed: 2026-09-02*

---
phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
plan: 08
subsystem: testing
tags: [boundary-test, call-site-enforcement, anti-vacuity, negative-control, reranker-decision, tenant-isolation, scope-06]

# Dependency graph
requires:
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 06
    provides: "the step-2 gate — the user's explicit approval to touch retrieval code"
provides:
  - "tests/rag-boundary.test.mjs — 7 offline tests enforcing one retrieval RPC call site and one chunks-read directory"
  - "the RPC pattern already covers search_chunks_hybrid, so plan 05-10's rename cannot silently disarm it"
  - "a committed inventory of the 10 files that NAME the retrieval RPC — 05-11's worklist, produced as a by-product"
  - "the written decision that reranking is inference but not generation, and lives in lib/rag/rerank/"
  - "measured: the plan's own literal RPC pattern was unpassable — 10 matches, 8 of them outside the allow-list"
  - "measured: four negative controls observed failing, including one the call-site pattern alone cannot see"
affects: [05-10, 05-11, 05-13, SCOPE-06, FUSE-07, FUSE-08]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A boundary pattern matches CALL syntax, never prose — and when the broad form is needed too, it becomes a second surface with its own allow-list rather than a widened one"
    - "Allow-list by PREFIX where new files are legitimate; allow-list by EXACT PATH where a new file should be a decision"
    - "An inventory assertion is asymmetric on purpose: a path leaving it is free, a path entering it fails"
    - "An empty set asserted AS empty is a real assertion; a skipped test is not"

key-files:
  created:
    - tests/rag-boundary.test.mjs
  modified: []

key-decisions:
  - "The plan's literal RPC_PATTERN was measured before it was shipped and found unpassable — it matches 10 files, 8 outside the allow-list, including the generated database types which can never stop containing the name"
  - "Reranking is inference but NOT generation: it gets lib/rag/rerank/ and its own tracked surface, because the sibling generation pattern is structurally blind to it"
  - "The RPC mention inventory is allow-listed by exact path, deliberately breaking the file's own prefix idiom, because a new file naming the function should be a decision and not an accident"
  - "Task 2 produced no code commit by design — its artefact is the recorded negative-control output in this summary"

patterns-established:
  - "When a prescribed pattern cannot pass, narrow it to the correct surface AND restore the lost coverage as a second surface — narrowing alone is the weakening the test exists to prevent"

requirements-completed: [FUSE-05]

# Metrics
duration: ~25min
completed: 2026-09-01
---

# Phase 5 Plan 08: The Retrieval Boundary Test Summary

**`lib/rag/retrieve/index.ts` has claimed in prose since Phase 3 that it is the only file reaching the retrieval RPC; that claim is now a committed test with four tracked surfaces, three anti-vacuity guards and four observed failures — and the claim survived contact with measurement only after the plan's own prescribed pattern was found unpassable against the repository it was written for.**

## Performance

- **Duration:** ~25 min
- **Tasks:** 2 of 2
- **Files modified:** 1 (1 created, 0 edited)
- **Ran in parallel with 05-07**, and touched none of its files. `git status --porcelain` was clean at hand-off; 05-07's `115acd6` (migration 0002) landed during this plan and the test stayed green over it.

## Accomplishments

- **FUSE-05 closed on its literal wording.** A committed test enforces exactly one call site for the retrieval RPC and exactly one directory for direct `chunks` reads. `node --test tests/rag-boundary.test.mjs` — **7 pass / 0 fail**, offline, no database, no network. `npm test` — **222 pass / 0 fail** (215 before this plan, +7).
- **THE FINDING OF THIS PLAN: the plan's own prescribed pattern would not have passed, and it was measured before it was written rather than debugged after.** `RPC_PATTERN = /match_chunks|search_chunks_hybrid/` with `ALLOWED_RPC_PREFIXES = ['lib/rag/retrieve/']` matches **10 files** under the three walked roots, **8 of them outside the allow-list** — and one of those eight is `lib/database.types.ts`, the *generated* Supabase types, which cannot stop containing the function's name while the function exists. See § The pattern that could not pass.
- **The narrowing did not cost coverage, because the lost coverage came back as a second surface.** Surface 1 matches the CALL; surface 2 matches the NAME anywhere and is allow-listed by exact path. NC-1b below proves surface 2 earns its place: a bare prose mention in a new file is invisible to surface 1 and fails surface 2.
- **The successor function name is already covered.** `search_chunks_hybrid` is in the pattern today. When 05-10 performs the rename, this test stays green with no edit — which matters because the moment a boundary test must be touched to make a rename compile is the moment it gets widened.
- **The reranker's place is decided in writing.** `lib/rag/rerank/`, tracked as a fourth surface, asserted empty. See § The reranker decision.
- **A by-product 05-11 will want: the exact worklist.** The mention inventory is the committed list of every file that must be cleared for 05-11's "zero occurrences of the superseded name under `lib/`, `app/`, `components/`" assertion. It is 10 paths and it is in the source file, not in a plan.
- **Four negative controls run and recorded**, one more than the plan asked for. All four failure messages are transcribed verbatim below.

## Task Commits

1. **Task 1: `tests/rag-boundary.test.mjs` — the RPC surface and the chunks-read surface** — `fb3141b` (test)

**Task 2 produced no code commit by design.** It is a verification task: it runs negative controls by hand and requires the repository to be left clean afterwards. A commit would have had nothing in it. Its artefact is § The negative controls below, following the 05-06 Task 3 precedent.

## The pattern that could not pass

The plan prescribes, verbatim:

```js
const RPC_PATTERN = /match_chunks|search_chunks_hybrid/;
const ALLOWED_RPC_PREFIXES = ['lib/rag/retrieve/'];
```

Run against the repository as it stands, that pattern matches 10 files and **8 of them are outside the allow-list**:

| Path | What it is |
|---|---|
| `lib/database.types.ts` | **generated** — the `Functions` key for the RPC |
| `lib/rag/store/client.ts` | `MatchChunksArgs` / `MatchChunksResult` derived from those types |
| `lib/rag/store/chunks.ts` | a D-10 comment explaining why `heading_path` is a second read |
| `lib/rag/chat/types.ts` | a comment tracing the citation chain |
| `lib/rag/process.ts` | a comment about the embedding-is-not-null filter |
| `components/chat/Composer.tsx` | a comment about the `status = 'ready'` filter |
| `components/chat/RefusalCard.tsx` | a comment about which gate refused |
| `components/search/SearchPanel.tsx` | the same `status = 'ready'` comment |

The two available repairs were both wrong:

1. **Widen the allow-list to cover those directories.** That permits a real RPC *call* from `components/` and from `lib/rag/process.ts` — the exact thing the requirement forbids. The broad pattern would have bought a longer allow-list and *less* enforcement.
2. **Reword the eight comments.** Impossible for `lib/database.types.ts`, which is generated by `npm run db:types`, and would be a regeneration away from failing again. It also touches files 05-07 was concurrently editing.

**The resolution taken is the sibling test's own precedent applied a second time.** `tests/llm-boundary.test.mjs` records that after generation and embeddings collapsed onto one vendor, "a test that merely swapped the vendor string would become either vacuous or falsely failing", and it split into two patterns rather than one. The same split applies here, along the call/mention axis:

- **Surface 1 — the CALL:** `/\.rpc\(\s*['"`](?:match_chunks|search_chunks_hybrid)['"`]/`, allow-listed by **prefix** to `lib/rag/retrieve/`. This is FUSE-05's "exactly one call site", and it matches call syntax for the same reason the sibling matches `openai.chat(` rather than the vendor's name in prose.
- **Surface 2 — the NAME:** the plan's original broad pattern, allow-listed by **exact path** against a committed 10-entry inventory.

Breaking the file's prefix idiom for surface 2 is deliberate and is stated in the source: a new file *landing beside* an existing caller is legitimate, so callers get a prefix; a new file *naming* the function is not routine, so mentions get an exact path. The inventory is **asymmetric** — a path leaving it passes, a path entering it fails — so 05-11 driving the list toward empty is free, and only the direction that needs review is gated.

**No assertion was weakened.** The narrowed surface 1 is *stronger* than the plan's version, because the plan's version was going to be widened to make it pass.

## The reranker decision, made here rather than allowed to drift

`tests/llm-boundary.test.mjs`'s generation pattern is `/@ai-sdk\/|\bgpt-5|openai\.chat\(/`. A cross-encoder reranker is reached as a plain function import with a bare model string and **matches none of those three sub-patterns**. A reranker landing inside `lib/rag/retrieve/` would therefore leave that file's *"the retrieval pipeline stays free of the generation dependency"* assertion passing green while a hosted vendor call ran in the middle of retrieval. The blindness is structural, not accidental.

**The decision recorded by this plan: reranking is inference, but it is not generation.** It gets its own directory, `lib/rag/rerank/`, and its own tracked surface here with its own allow-list.

Why the line is drawn there: the generation boundary exists so that retrieval stays runnable and diagnosable with **no inference in the loop** — that is what makes a bad answer attributable, and it is precisely the property this project's retired Phase 3 premise cost it once already (`STATE.md`: *"a wrong answer in Phase 4 may be a retrieval failure wearing a generation failure's clothes"*). A reranker is a ranking component with a different failure mode from an answer generator, so collapsing it into the generation surface would be wrong. But it is still a hosted vendor call on the retrieval path, and it must be **visible** at the boundary rather than invisible.

`RERANK_MATCHES` is **exactly empty today**, and is asserted as empty. An empty set asserted as empty is a real assertion; a skipped test is not. The source names plan **05-13** as the place this flips into a positive anti-vacuity assertion if FUSE-08 lands.

## The negative controls

Four run, all observed failing, repository clean afterwards. A boundary test nobody has seen fail is a boundary test nobody knows works.

### NC-1 — a second RPC call site

`app/api/_nc/route.ts` containing `.rpc('match_chunks', { p_tenant_id: 'x' })`. **Result: 5 pass / 2 fail.** Both RPC surfaces fired and both named the path:

> `these files call the retrieval RPC from outside the allow-list [lib/rag/retrieve/]: app/api/_nc/route.ts. The service role bypasses row-level security, so a second call site is a second place the tenant filter — and, from Phase 6, the per-client filter — can be forgotten, with no database backstop.`

> `these files name the retrieval RPC and are not in the committed inventory: app/api/_nc/route.ts.`

### NC-1b — a bare prose mention, which surface 1 cannot see (extra control, not in the plan)

`app/api/_nc2.ts` containing only the comment `// a bare prose reference to match_chunks, no call`. **Result: 6 pass / 1 fail.** The call surface stayed **green** — correctly, there is no call — and the inventory surface fired alone:

> `these files name the retrieval RPC and are not in the committed inventory: app/api/_nc2.ts. Naming it is not itself a violation — the generated types and several explanatory comments do it by right. Landing a NEW one without saying so is the violation, because prose that names the function is how a second call site gets rationalised later.`

**This is the control that justifies the two-surface split.** Without surface 2 this file lands silently, and the plan's broad-pattern intent — "a committed test fails if a second one appears" — would have been lost in the narrowing.

### NC-2 — a second direct chunks read, inside the RPC allow-list

`lib/rag/retrieve/_nc.ts` containing `client.from('chunks').select('id')`. **Result: 6 pass / 1 fail.** The file sits inside `lib/rag/retrieve/`, so both RPC surfaces passed it, and it still failed the chunks rule:

> `these files read the chunks table directly from outside the allow-list [lib/rag/store/]: lib/rag/retrieve/_nc.ts. This is tracked independently of the RPC surface: a file may sit inside the retrieval allow-list and still violate this rule, which is the point of counting two surfaces rather than one.`

That is the whole reason the surfaces are independent rather than fused, observed rather than argued.

### NC-3 — the vacuity guard

`WALKED_ROOTS` temporarily pointed at `['no-such-directory']`. **Result: 3 pass / 4 fail**, restored with `git checkout --`. The guard fired first:

> `expected the three walked roots to hold a real codebase, found 0 files. Every assertion in this file can pass over an empty set, so this one goes first.`

**And it exposed the thing the guard exists for.** On an empty walk, three of the four allow-list assertions go **green** — tests 2, 5 and 7 all pass vacuously, because "no file violates the rule" is trivially true of no files. The four that fired were the walk guard and all three anti-vacuity assertions. **Defence in depth was observed, not assumed:** the suite has four independent ways to notice that it is measuring nothing.

## The fact this test surfaces for Phase 6, not for Phase 5

`lib/rag/store/chunks.ts` exports **`listChunkHeadingPaths`** (L366), the **second, non-retrieval read** of the chunks table. `searchChunks` calls it to join `heading_path` back onto the RPC's rows, because D-10 kept `heading_path` out of `match_chunks`' `RETURNS TABLE` — changing that shape would have rippled into `MatchChunksResult`, which Phase 4 consumes. It renders document titles and quoted passages, and it sits **outside the retrieval function entirely**.

**It is named in SCOPE-06 as the most easily missed hole in Phase 6.** It takes `chunkIds` and an optional tenant, and a per-client filter added to the retrieval function alone would leave it reading unscoped. This test proves two things about it that make SCOPE-06 a one-file change rather than an audit:

1. It is the **only** such read — every `.from('chunks')` in the repository is in one directory, and a second one anywhere fails NC-2's assertion.
2. That directory is `lib/rag/store/`, so Phase 6 knows where to look before it starts looking.

## Decisions Made

1. **Two surfaces for the RPC, split on call-versus-mention.** The plan's single broad pattern was unpassable and its only repairs were weakening or impossible. The split is the sibling boundary test's own documented precedent applied a second time.
2. **The mention inventory is exact-path and asymmetric.** It breaks the file's prefix idiom on purpose, and the source says why.
3. **Reranking is inference but not generation; it lives in `lib/rag/rerank/`.** Recorded above at length because it is a decision, not a formality.
4. **Seven tests, not the plan's six.** The seventh is the mention inventory — the assertion that restores what narrowing surface 1 removed. Counted as a deviation below rather than quietly delivered.
5. **No npm script was added.** `npm test` already globs the test directory, as the plan requires.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The plan's prescribed `RPC_PATTERN` and allow-list are mutually unsatisfiable against this repository**

- **Found during:** Task 1, before the file was written
- **Issue:** `/match_chunks|search_chunks_hybrid/` allow-listed to `lib/rag/retrieve/` matches 10 files under the walked roots, 8 outside the allow-list. One is `lib/database.types.ts`, generated by `npm run db:types` — it cannot stop containing the name while the function exists, so no rewording repairs it. Written as prescribed, the test fails on first run and the only quick repairs are the two wrong ones enumerated in § The pattern that could not pass.
- **Fix:** Split into surface 1 (the call, prefix allow-list — the requirement's literal wording) and surface 2 (the name, exact-path inventory — the plan's broad intent). Neither the requirement nor the plan's stated intent was dropped.
- **Files modified:** `tests/rag-boundary.test.mjs`
- **Verification:** NC-1 fires both surfaces; NC-1b fires surface 2 alone on a case surface 1 cannot see; the plan-literal pattern's 8 offenders were enumerated by measurement before the split was chosen.
- **Committed in:** `fb3141b`

**2. [Rule 2 - Missing critical] Narrowing surface 1 without restoring the lost coverage would have been the weakening this test exists to prevent**

- **Found during:** Task 1
- **Issue:** Deviation 1's narrowing alone satisfies FUSE-05's wording but silently drops the plan's `must_haves` truth *"Exactly one file in the repository names the retrieval RPC, and a committed test fails if a second one appears."* A test that quietly covers less than it was specified to cover is the failure mode the plan's own P6 warning names.
- **Fix:** Added the mention inventory as a seventh test, with its own violation message and its own superset check against the call set.
- **Files modified:** `tests/rag-boundary.test.mjs`
- **Verification:** NC-1b — a new file whose only reference is a comment fails the suite. Without this test it passes.
- **Committed in:** `fb3141b`

**3. [Rule 3 - Blocking] The TDD RED/GREEN cycle inverts for a test whose subject is the existing repository**

- **Found during:** Task 1 (`tdd="true"`)
- **Issue:** The code under test already exists and already complies, so a boundary test is GREEN the moment it is written. A literal RED-first commit would have required committing a deliberate architecture violation.
- **Fix:** The RED phase is Task 2's negative controls, which is how the plan already structures the work — each control was observed failing with its message transcribed, then reverted. Recorded as a decision rather than an omission, following 05-05's "No REFACTOR step" precedent.
- **Verification:** Four controls, four observed failures, § The negative controls.
- **Committed in:** `fb3141b` (the test); the controls left no artefact by design

---

**Total deviations:** 3 auto-fixed (1× Rule 1, 1× Rule 2, 1× Rule 3)
**Impact on plan:** No acceptance criterion was weakened. Every grep criterion passes as written (§ Self-Check). The one numeric criterion that changed is "6 passing tests" → **7**, and the seventh exists to keep a `must_haves` truth the prescribed pattern could not have delivered.

## Issues Encountered

**The eighth occurrence of this project's most reliable planning defect, and the first in the opposite direction.** Every previous instance was *prescribed prose defeating the grep enforcing it* — a docblock containing a word the plan's own check forbade. This one is the inverse: **a prescribed grep defeated by the repository's own existing prose.** The pattern the plan mandated is correct as an expression of intent and wrong as a regular expression, because eight comments and one generated file were already using the token it forbids. The lesson is the same one in a new dress: when a plan prescribes both a pattern and the text it runs against, the two are written at different times and one of them is wrong.

**No conflict with 05-07, as scoped.** This plan wrote one file. 05-07's `115acd6` landed mid-execution and the suite stayed at 222/222. `git status --porcelain` is empty.

**Two extensions remain installed on the hosted project with no migration declaring them** (`pgroonga` 3.2.5, `pg_trgm` 1.6, from 05-04's probe). Unchanged here — this plan writes no SQL. Still owed a reconciling migration; 05-07 or 05-09 owns it.

## Known Stubs

None. Every assertion in the file runs against the real repository on every `npm test`.

**The empty reranker set is not a stub.** It is asserted as exactly empty with a named successor plan, which is a measurement of the current architecture, not unwired work.

## Requirement state (P7) — confirmed, not assumed

- **FUSE-05 — CLOSED on its literal wording.** "A committed boundary test enforces exactly one call site for the retrieval RPC and exactly one directory for direct `chunks` reads." Both hold, both carry anti-vacuity assertions naming the file that must match, and both have been observed failing on a real violation.
- **FUSE-05's strongest form arrives in plan 05-11, not here, and that is a scheduling fact rather than a shortfall.** 05-11 adds the "**zero** occurrences of the superseded function name under `lib/`, `app/`, `components/`" assertion once FUSE-07's drop has landed. **That assertion cannot be written today because the superseded function is still the one serving production** — every one of the 10 inventoried mentions describes live behaviour. When 05-11 runs, the inventory in this file is its worklist: clear the 10 paths, then replace the inventory test with the zero-occurrence assertion. The inventory's asymmetry means paths leaving it never fail the suite, so 05-11 can clear them one at a time.
- **Nothing else closes.** No retrieval behaviour changed, no SQL was written, no measurement was taken. `eval/baselines/gate-runs.md` still has zero rows and **`m = 0 of 5`**.
- **The reranker decision is recorded but FUSE-08 is untouched.** No reranker exists; the surface is asserted empty and 05-13 owns whether one lands.

## Next Phase Readiness

- **05-10** — the rename to `search_chunks_hybrid` is already covered by surface 1's pattern, so it needs no edit to this file. It *will* need the new name added to the mention inventory if the generated types or a new comment pick it up; that is a one-line, deliberate edit and the failure message says so.
- **05-11** — the 10-path inventory is the worklist for the zero-occurrence assertion. Read § Requirement state above before touching this file.
- **05-13** — if a reranker lands, it goes in `lib/rag/rerank/` and the emptiness assertion flips to a positive anti-vacuity assertion naming the file. Do not delete the test to make a reranker compile.
- **Phase 6 / SCOPE-06** — `listChunkHeadingPaths` in `lib/rag/store/chunks.ts` is the second read, and this test proves it is the only one. See § The fact this test surfaces for Phase 6.

## Self-Check: PASSED

`tests/rag-boundary.test.mjs` exists on disk; commit `fb3141b` is in `git log`.

Measured, not asserted:

- `node --test tests/rag-boundary.test.mjs` — **7 pass / 0 fail**
- `npm test` — **222 pass / 0 fail**, exit 0 (215 before this plan)
- `wc -l tests/rag-boundary.test.mjs` — **247** (minimum 120)
- `grep -c "RPC_PATTERN"` — **2** (≥ 2 required)
- `grep -c "CHUNKS_READ_PATTERN"` — **2** (≥ 2 required)
- `grep -c "RERANK_PATTERN"` — **2** (≥ 2 required)
- `grep -c "lib/rag/retrieve/index.ts"` — **4** (≥ 1 required)
- `grep -c "lib/rag/store/chunks.ts"` — **4** (≥ 1 required)
- `grep -c "search_chunks_hybrid"` — **2** (≥ 1 required)
- `grep -c "'tests/'"` — **0** (0 required)
- `WALKED_ROOTS` is exactly `['lib', 'app', 'components']` — line 31
- NC-1 → 5 pass / 2 fail; NC-1b → 6 pass / 1 fail; NC-2 → 6 pass / 1 fail; NC-3 → 3 pass / 4 fail
- `git status --porcelain` — **empty**; `app/api/_nc/`, `app/api/_nc2.ts` and `lib/rag/retrieve/_nc.ts` do not exist
- `git show --stat fb3141b` — one file, `tests/rag-boundary.test.mjs`, +247. **No file outside the test directory changed in this plan.**

---
*Phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument*
*Completed: 2026-09-01*

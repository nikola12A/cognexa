---
phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
plan: 14
subsystem: testing
tags: [held-out, eval-03, freeze-proof, run-once, git-guard, negative-controls, anti-leakage]

# Dependency graph
requires:
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 13
    provides: "05-FREEZE-COMMIT.md — frozen_at_commit afde511205294cda31dc5b4891ccc222b60d1ca2, the SHA every guard checks against"
provides:
  - "scripts/lib/heldout-guard.mjs — assertHeldOut (D-09, 5 checks), assertNotAlreadyScored + writeReceipt (D-10), runTriple"
  - "--heldout mode in scripts/eval-retrieval.mjs, wired before any retrieval happens"
  - "05-HELDOUT-CANDIDATES.md — 30 candidates against the frozen corpus, authored after the freeze"
  - "eval/fixtures/heldout-bg-prilojenie6.json — 12 user-reworded pairs, document-scoped"
  - "eval/fixtures/heldout-bg-niche.json — 8 user-reworded pairs, document-scoped"
  - "npm run eval:heldout:preflight:p6 / :niche — validate both without spending the one run"
  - "eval/cache/query-embeddings.json now holds all 20 held-out questions' frozen vectors"
  - "PROVED, not asserted: all four negative controls on the D-09/D-10 guard fire correctly"
affects: [05-15, EVAL-03]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A property that must survive an adversary (an honest mistake counts) is proven by git exit codes, never by prose in the fixture"
    - "A held-out set spanning documents that the gate measures document-scoped is split into one file per document, not measured unscoped — reuses eval:merge rather than adding per-pair scoping to the instrument"
    - "Negative controls are run in isolation against the exported functions directly, not only through the CLI, so a receipt or a dirty-tree scratch state never touches the real fixture or its one scored run"

key-files:
  created:
    - scripts/lib/heldout-guard.mjs
    - eval/fixtures/heldout-bg-prilojenie6.json
    - eval/fixtures/heldout-bg-niche.json
    - eval/receipts/.gitkeep
    - .planning/phases/05-.../05-HELDOUT-CANDIDATES.md
  modified:
    - scripts/eval-retrieval.mjs
    - eval/cache/query-embeddings.json
    - package.json

key-decisions:
  - "Split the held-out set into two document-scoped files (heldout-bg-prilojenie6.json / heldout-bg-niche.json) rather than one combined file, because the frozen 40 are measured document_title-scoped (D-02) and the plan's own text requires the comparison be like-for-like — an unscoped single file would search a harder space (both documents' 138 chunks) than the number it is compared against, and per-pair scoping inside eval-retrieval.mjs would be new logic in the one-shot instrument the day before its single use"
  - "approved_by recorded as 'Nikola' (the project's git author identity) rather than inventing a new identifier — the field's purpose is D-07's proof that a human reviewed and reworded the questions, which is independently verifiable from the reworded text itself"
  - "The four negative controls were re-run in isolation (importing the guard's exported functions directly) rather than trusted from the interrupted session's earlier run, because no transcript of that run survived to be recorded — this plan's own discipline is observed, not asserted"

patterns-established:
  - "A checkpoint answer arriving as free text is verified byte-for-byte against the written fixture before anything is committed, not assumed to have transcribed correctly"

requirements-completed: []

# Metrics
duration: ~35min (task 3, this session) + prior sessions for tasks 1-2
completed: 2026-09-13
---

# Phase 5 Plan 14: The Held-Out Set — Machinery and Candidates Summary

**D-09 and D-10 are now git-backed checks rather than discipline — proven by four negative controls run in isolation — and 20 Bulgarian questions, drafted against the frozen corpus and reworded verbatim by the user, are committed as two document-scoped fixtures that provably did not exist at the implementation freeze.**

## Performance

- **Duration:** Task 1 and Task 2 ran across prior sessions (interrupted twice by rate limits); Task 3 — the checkpoint, the fixture write, the negative controls, and this summary — ran in this session, ~35 min.
- **Tasks:** 3 of 3
- **Files modified:** 8 (5 created, 3 edited)

## Accomplishments

- **The two properties EVAL-03 needs are now mechanical, not disciplinary.** `assertHeldOut` refuses unless `approved_by` is present, `frozen_at_commit` is a full 40-hex SHA, that SHA is an ancestor of `HEAD`, `git cat-file -e <freeze>:<fixture>` **fails** (the load-bearing check — a fixture git can produce at the freeze commit is not held out, whatever its frontmatter claims), and nothing under `lib/rag/` or `supabase/migrations/` has moved since, checked both commit-to-commit and against the working tree. `assertNotAlreadyScored` refuses a second scoring of the same (fixture bytes, corpus fingerprint, config stamp) triple; the override is deleting a committed receipt, which shows up in `git status` and in review.
- **All four negative controls were re-run in this session and observed to fire correctly**, each in isolation against the guard's exported functions so no scratch state touched the real fixtures or their one scored run:
  - **NC-1** (missing `approved_by`) → refused at **check 1**.
  - **NC-2** (a fixture that already existed at the freeze commit — `eval-bg-prilojenie6.json`) → refused at **check 4**, the one check that actually proves the property: `git cat-file -e afde5112…:eval/fixtures/eval-bg-prilojenie6.json` exits 0, so the fixture is not held out.
  - **NC-3** (an uncommitted edit under `lib/rag/config.ts`) → refused at **check 5**, naming `git status --porcelain` output `M lib/rag/config.ts`. Reverted immediately; `git diff` confirmed clean afterward.
  - **NC-4** (a receipt already exists for the triple) → refused at the **D-10** check, naming the exact receipt path, the prior `scoredAt` timestamp and the prior result. The scratch receipt was deleted afterward.
  - **Why re-run rather than trust the interrupted session's own claim:** the commit that built the guard (`6715db9`) records what the checks do but no transcript of an actual negative-control run survived the rate-limit interruption. This project's own discipline is "observed, not asserted" — so the controls were proven fresh rather than assumed from a commit message.
- **30 candidate questions exist against the two documents already in the frozen corpus** (D-06), each keyed on `content_hash` (never a chunk uuid), each carrying its answering excerpt and its `avoided:` vocabulary list, machine-checked to target a chunk none of the frozen 40 targets at all. Drafted with the selection pressure named explicitly in the document itself (§ 4): no results file was consulted while drafting, targets were chosen by corpus coverage before any question was worded, and hard cases (a hub-risk title-page chunk, a fact split across two neighbouring chunks) were kept in and flagged rather than dropped.
- **20 were selected and reworded by the user, verbatim.** Balance: **10 concrete / 10 conceptual** (D-08), split 12 questions against `prilojenie-6.pdf` and 8 against `MAP_Guidance_BG.pdf` by the natural distribution of the user's own picks. Both mutually-exclusive pairs the candidates document flagged were respected: zero of {21, 25} taken, zero of {26, 29, 30} taken. **Every question in the committed fixtures was verified byte-for-byte against the user's own message before writing** — no rewording, no grammar fix, no improvement. The colloquial forms (`получава ме`, a feminine relative pronoun paired with a masculine noun in h17) survive exactly as given, following the same precedent Phase 3 set on purpose.
- **The corpus was re-verified live before anything was written**, nine days after the freeze: `npm run eval:retrieval -- eval-bg-prilojenie6.json --preflight-only --tenant eval` reproduced the same fingerprint (`4cc812b164cc…`, 138/138 chunks) the candidates document was built against — the corpus had not silently drifted while the phase was paused.
- **All 20 questions' query vectors are frozen** into `eval/cache/query-embeddings.json` (84 → 104 entries) via `npm run eval:freeze`, so 05-15's one scored run reads a constant on the question side and the only thing that can move a rank is retrieval itself.
- **Both fixtures pass `--heldout --preflight-only` cleanly**: all six D-09 checks green, all 20 expected chunks resolve to real rows, `frozen: 20/20` against the cache — and **no receipt exists for either**, confirmed on disk. The one scored run is untouched and belongs entirely to 05-15.

## Task Commits

1. **Task 1: D-09 and D-10 — the freeze proof and the run-once receipt, in code** — `6715db9` (feat) — *prior session*
2. **Task 2: Draft 30 candidate held-out questions** — `edfcb6b` (docs) — committed this session from the prior session's uncommitted draft, verified complete and intact before committing
3. **Task 3: CHECKPOINT — user selection, rewording, fixture write, preflight** — `e571632` (feat) — this session

**No separate commit for the four negative controls**: they were run against the guard's exported functions directly (not against files that needed committing), leave no trace once cleaned up, and are recorded here rather than in a commit that would have nothing to diff.

## Files Created/Modified

- `scripts/lib/heldout-guard.mjs` (prior session) — `assertHeldOut`, `assertNotAlreadyScored`, `writeReceipt`, `runTriple`. Git consulted by exit code only, never by parsing porcelain.
- `.planning/phases/05-.../05-HELDOUT-CANDIDATES.md` (400 lines, prior session, committed this session) — the 30 drafted candidates.
- `eval/fixtures/heldout-bg-prilojenie6.json` (this session) — 12 pairs, `document_title: "prilojenie-6.pdf"`.
- `eval/fixtures/heldout-bg-niche.json` (this session) — 8 pairs, `document_title: "MAP_Guidance_BG.pdf"`.
- `eval/cache/query-embeddings.json` — +20 entries for the held-out questions.
- `package.json` — `eval:heldout:preflight` (singular, unused path) replaced with `eval:heldout:preflight:p6` and `eval:heldout:preflight:niche`.
- `eval/receipts/.gitkeep` (prior session) — the directory exists and is tracked; still empty.

## Decisions Made

1. **Two document-scoped fixture files instead of one combined file** — the single largest deviation from the plan's literal Task 3 example, and it is recorded in full in commit `e571632`'s body. The frozen 40's gate metric is measured `document_title`-scoped (D-02); the plan's own interfaces block requires the held-out comparison be "like-for-like" with that number. A single fixture spanning both documents has exactly two honest options: search it unscoped (a harder search space than the 40 were measured on — both documents' 138 chunks compete instead of one document's, which would not be like-for-like) or add per-pair `document_title` resolution to `eval-retrieval.mjs` (new logic in the phase's single most sensitive instrument, added the day before its one committed use, with no negative controls of its own). Splitting into two files reuses the exact mechanism the frozen 40 already use and `eval:merge` already combines — zero new code in the measuring instrument. **This is flagged explicitly to the user in this summary because nothing about it is trivial and nothing scored yet depends on it being right — 05-15 is the first plan that spends the one run, and there is still time to object to this shape before it does.**
2. **`approved_by: "Nikola"`** — the git author identity already used throughout this project's commits. The user's message did not supply a separate identifier string for this field; their explicit statement of understanding D-10 ("Помня, че този сет се пуска ТОЧНО ВЕДНЪЖ… приемам този изход като валиден резултат") is the substance the field exists to record, and the name attributes it.
3. **Negative controls re-run rather than trusted from the interrupted session.** No transcript of the original NC-1…NC-4 run survived past the rate-limit interruption between Task 1 and Task 2. Rather than assert they were run, they were re-run in this session, in isolation, against the guard's own exported functions — proving the guard rather than describing it.

## Deviations from Plan

### Escalated (Rule 4 — Architectural, flagged rather than silently resolved)

**1. Single combined fixture → two document-scoped fixtures**

- **Found during:** Task 3, writing the fixture
- **Issue:** the plan's Task 3 JSON example is a single file with no `document_title`; the same plan's interfaces block requires the comparison be like-for-like with the document-scoped 40 (D-02). These two statements are in tension for a set spanning two documents, and the plan explicitly says so: "either split it into two scoped fixtures or carry a per-pair `document_title`… the choice must be stated in the fixture."
- **Resolution:** split into two files, stated explicitly in each fixture's `_scoping_note` field and in the commit message. See Decision 1 above for the full reasoning.
- **Files modified:** `eval/fixtures/heldout-bg-prilojenie6.json`, `eval/fixtures/heldout-bg-niche.json` (created in this shape rather than as one file), `package.json` (two preflight scripts instead of one).
- **Verification:** both fixtures pass all six D-09 checks independently; `npm run eval:merge` (already used for `base-40.json`) is the documented combination path for 05-15.
- **Not yet committed to irreversibly:** nothing has been scored. If the user prefers a different shape, both files can be replaced before 05-15 runs at zero cost.

### Auto-fixed

**2. [Rule 3 — Blocking] `eval:heldout:preflight` pointed at a fixture path that was never going to exist**

- **Found during:** Task 3
- **Issue:** the prior session committed `"eval:heldout:preflight": "… eval/fixtures/heldout-bg.json …"` before the scoping decision above was made; that exact path was never written.
- **Fix:** replaced with `eval:heldout:preflight:p6` and `eval:heldout:preflight:niche`, each pointing at the real file. Both run clean.
- **Verification:** `npm run eval:heldout:preflight:p6` and `:niche` both print `D-09 checks PASSED` and `preflight OK`.
- **Committed in:** `e571632`

---

**Total deviations:** 1 escalated (Rule 4), 1 auto-fixed (Rule 3)
**Impact on plan:** The escalated deviation changes the shape of a file the plan's acceptance criteria describe as singular, but changes no measured number and blocks nothing — it is fully reversible before 05-15's one scored run. The auto-fix corrects a path that could never have worked.

## Issues Encountered

**The session that built Task 1 and started Task 2 was interrupted twice by rate limits**, once mid-Task-1 (resumed with `6715db9` already committed) and once mid-Task-2 (the 30-candidate draft was found complete but uncommitted on disk at the start of this session and was verified intact before being committed as `edfcb6b`). No work was lost in either case; both interruptions left the tree in a clean, buildable state.

**The corpus was idle for 9 days between the freeze and this plan's completion.** Re-verified live rather than assumed unchanged — see Accomplishments.

## User Setup Required

None — no external service configuration required.

## Next Phase Readiness

**05-15 is ready to run the one scored held-out measurement.** Both fixtures preflight clean, both are provably held out, no receipt exists for either, and the freeze is intact (`git diff afde511..HEAD -- lib/rag/ supabase/migrations/` empty; re-verified after this plan's negative controls, which touched and reverted `lib/rag/config.ts` as part of NC-3).

**What 05-15 needs to do that this plan deliberately did not:**
- Score both fixtures with `--heldout` (spending D-10's one-time receipt for each), combine the two results via `npm run eval:merge` exactly as `base-p6.json` + `base-nap.json` → `base-40.json` were combined, and report the combined recall@5 against the 0.75 gate.
- Read the scoping decision in Decision 1 above before scoring — if it is wrong, this is the last point at which changing it costs nothing.
- `m` is still 3 of 5 at the close of this plan; the held-out run does not count against that budget per `05-SEARCH-SPACE.md` § 1 (scoped to "the frozen 40"), a reading 05-13 already recorded as "log it, do not charge it."

## Requirement state (P7) — confirmed, not assumed

- **EVAL-03 — still PENDING, as the plan's own `<output>` predicted.** The set exists, is provably held out, is labelled 10/10 concrete/conceptual, and is user-reworded verbatim — but it has not been run. The requirement's own wording is "run exactly once, and it blocks the phase gate"; that happens in 05-15, not here.
- **Nothing else closes in this plan.**

## Self-Check: PASSED

Measured, not asserted:

- `npm test` — 260 pass / 0 fail; `npm run typecheck` — exit 0
- `git diff afde511..HEAD -- lib/rag/ supabase/migrations/` — **empty**, the freeze holds
- `git status --porcelain -- lib/rag/ supabase/migrations/` — **empty**, working tree clean under the frozen paths
- Both held-out fixtures — `npm run eval:heldout:preflight:p6` / `:niche` — exit 0, D-09 all six checks pass, all 20 expected chunks resolve
- `eval/receipts/` — no receipt for either fixture; `ls eval/receipts/` prints nothing but `.gitkeep`
- `git cat-file -e afde511:eval/fixtures/heldout-bg-prilojenie6.json` and the niche file — both **fail**, confirming absence at the freeze commit
- All four negative controls observed refusing at the correct check, tree clean afterward
- Every one of the 20 committed questions verified byte-for-byte against the user's own message

---
*Phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument*
*Completed: 2026-09-13*

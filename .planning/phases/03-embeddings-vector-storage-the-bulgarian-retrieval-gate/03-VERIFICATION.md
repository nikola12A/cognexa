---
phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
verified: 2026-08-20T00:00:00Z
status: gaps_found
accepted_failure: true
score: 3/5 success criteria verified (2 explicitly FAILED — a recorded, user-accepted exit-gate outcome, not an unaddressed defect)
do_not_auto_replan: "The two failed criteria (SC2 recall gate, SC3 cross-lingual bidirectionality) were carried through the project's own human exit-gate process on 2026-08-20 and closed with the verdict `gate: fail — accept`. The user explicitly chose to proceed to Phase 4 rather than iterate Phase 3. Do NOT run /gsd:plan-phase --gaps against this phase on the strength of this report — the remaining levers (chunking, hybrid search, query rewriting, reranking) are recorded in 03-RESULTS.md §5 as a deliberate Milestone-2 scope decision, not a Phase-3 backlog."
gaps:
  - truth: "EXIT GATE — Bulgarian recall@5 >= 0.8 on ~20 {question, expected_chunk} pairs, measured on two different Bulgarian documents (ROADMAP Success Criterion 2)"
    status: failed
    reason: "Measured recall@5 = 0.500 (text-embedding-3-large) and 0.600 (text-embedding-3-small, the model left in place). Both below the 0.8 gate. The D-19b second Bulgarian document (target niche: accounting) was deferred twice by the user and never supplied, so the 'two documents' clause could not even be attempted — only one genre (a 15-page parliamentary contract) was measured. ACCEPTED by the user 2026-08-20 (`gate: fail — accept`) after independently testing /search in a browser; not closed by a code or plan fix."
    artifacts:
      - path: ".planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/03-RESULTS.md"
        issue: "Correctly documents the failure — no issue with the artifact itself. §1, §5, §7.3, §8."
    missing:
      - "NOT a Phase-3 action item. Carried into Phase 4 context: 'a wrong answer in Phase 4 may be a retrieval failure wearing a generation failure's clothes' (03-RESULTS.md §8). The niche Bulgarian document remains the cheapest way to learn whether 0.500 generalizes (deferred-items.md item 5)."
  - truth: "EXIT GATE — cross-lingual retrieval measured in both directions with similarity scores recorded (ROADMAP Success Criterion 3 / LANG-03)"
    status: partial
    reason: "The MEASUREMENT obligation was met: both directions were run and every similarity distribution is written down (03-RESULTS.md §2). The underlying CAPABILITY was not: EN->BG recall@5 = 0.900 (strong), but BG->EN recall@5 = 0.000 across 4 scored pairs and, more decisively, 0 of 95 unscoped top-5 slots returned to Bulgarian questions ever contained an English chunk, on either embedding model. LANG-03 is marked [x] in REQUIREMENTS.md on a literal reading of its own wording ('is measured, and the result is documented', contrasted deliberately with LANG-01/02's 'returns a correct answer' phrasing) — see the honesty assessment below."
    artifacts:
      - path: ".planning/REQUIREMENTS.md"
        issue: "LANG-03 checked [x] with an inline warning immediately beneath it. Defensible on the literal requirement text; see 'Honesty of the record' section below for the one place this checkbox pattern is NOT adequately guarded."
    missing:
      - "NOT a Phase-3 action item. A one-directional cross-lingual retrieval gap is recorded for Phase 4/Milestone 2 (per-language corpora, translated queries, or hybrid retrieval — 03-RESULTS.md §5)."
human_verification: []
---

# Phase 3: Embeddings, Vector Storage & the Bulgarian Retrieval Gate — Verification Report

**Phase Goal:** Chunks are embedded and searchable, and retrieval quality — especially in Bulgarian — is measurably proven with no LLM anywhere in the loop.

**Verified:** 2026-08-20
**Status:** gaps_found — but see `accepted_failure: true` above. Two of five ROADMAP success criteria did not meet their bar. This is a recorded, measured, user-accepted outcome (`gate: fail — accept`, 2026-08-20), not an unaddressed defect requiring a new Phase 3 plan.
**Re-verification:** No — initial verification.

## Summary judgment, up front

Phase 3 delivered exactly what it was built to deliver: a real, reproducible, independently-checkable measurement of Bulgarian retrieval quality, obtained with zero LLM in the loop. That measurement says retrieval does not clear the bar the roadmap set for it (recall@5 = 0.500–0.600 vs a 0.8 gate) and that cross-lingual retrieval is one-directional (EN→BG works, BG→EN is a hard 0 across every unscoped slot measured). The user reviewed this, tested `/search` manually, and made an informed decision to accept the failure and move to Phase 4 rather than iterate further inside Phase 3. Every code-level claim I re-ran (69/69 tests, `tsc --noEmit` clean, `retrieval:verify` 4/4, live-DB chunk/embedding-model/dims counts, the single `match_chunks` and `embeddings.create` call sites, zero LLM identifiers under `lib/ app/ components/`, zero migrations) reproduced exactly as documented. I found no place where a SUMMARY overstates what the code does.

The one finding I flag as a genuine, concrete honesty gap is in **ROADMAP.md's two highest-visibility summary surfaces** — not in the detailed prose. See "Honesty of the record" below.

## Goal Achievement — Observable Truths (ROADMAP Success Criteria, used as must-haves; no PLAN-level phase-wide frontmatter existed, so Option B applied)

| # | Truth (ROADMAP Success Criterion) | Status | Evidence |
|---|---|---|---|
| 1 | Typing a query into a retrieval-only debug page returns top-k chunks ranked with similarity, tenant- and threshold-filtered, no LLM anywhere in the request | ✓ VERIFIED | `/search` + `POST /api/search` exist and are wired (`lib/rag/retrieve/index.ts`, `app/api/search/route.ts`, `app/(dashboard)/search/page.tsx`). `grep -rEin "anthropic|@ai-sdk|claude-sonnet" lib app components` returns nothing (reproduced). `searchChunks` is the sole `rpc('match_chunks'` call site (`lib/rag/retrieve/index.ts:35`, reproduced by grep). 03-03-SUMMARY documents live HTTP round-trips (401 unauthenticated, 200 with filters, 400 on bad input) — plausible and internally consistent with the code read. |
| 2 | **EXIT GATE** — Bulgarian eval set (~20 pairs) achieves recall@5 >= 0.8; below that, model swap to `-large` executed and re-run | ✗ FAILED (measured, accepted) | Re-ran `npm run eval:retrieval -- eval-bg-prilojenie6.json --k 5` live against the current DB: **recall@5 = 0.600 (12/20)** on `text-embedding-3-small`, matching 03-RESULTS.md's baseline row exactly. The `-large` swap was verifiably executed and reverted (60/60 chunks re-embedded twice, 0 migrations, confirmed live in Postgres: 60 rows, 0 null embeddings, single model group `text-embedding-3-small`/1536). Neither model reached 0.8. Verdict `gate: fail — accept`, dated 2026-08-20, is recorded verbatim in 03-RESULTS.md §8. |
| 3 | **EXIT GATE** — cross-lingual retrieval measured in both directions, scores recorded | ⚠️ MEASURED-BUT-FAILS-SUBSTANTIVELY | `eval-crosslingual-en-bg.json` (10 pairs) and `eval-crosslingual-bg-en.json` (4 pairs) both exist, are committed, and both directions were run and written down (03-RESULTS.md §2). But EN→BG recall@5 = 0.900 while BG→EN recall@5 = 0.000, and 0 of 95 unscoped top-5 slots retrieved by any Bulgarian question (answerable or not, across both models) ever contained an English chunk. The *measurement* obligation is met; the underlying *capability* is not, in one direction, absolutely. |
| 4 | `EXPLAIN ANALYZE` shows HNSW Index Scan (not Seq Scan), `hnsw.ef_search` pinned explicitly, every chunk records `embedding_model`/`embedding_dims` | ✓ VERIFIED | Reproduced live: `npm run retrieval:verify` → 4/4 assertions pass, including the `pg_proc.proconfig` check for `hnsw.ef_search=100` and the negative control that `<->`/`<#>` do NOT name the HNSW index. Independent live-DB query confirms all 60 chunk rows carry `embedding_model='text-embedding-3-small'`, `embedding_dims=1536`, 0 nulls. |
| 5 | A foreign tenant's identical-vector chunk is never returned to tenant A; calling the RPC with no `tenant_id` raises rather than silently returning everything | ✓ VERIFIED | Same `retrieval:verify` run, assertions 3 and 4: foreign chunk scores 1.0000 for its own tenant and is absent from tenant A's 20 rows; calling without `tenant_id` raises `SQLSTATE 42883`. |

**Score: 3/5 fully verified; 2 explicitly measured as FAILED and accepted as such by the user, not left as silent unknowns.**

## Required Artifacts

| Artifact | Expected | Status | Details |
|---|---|---|---|
| `.planning/phases/.../03-RESULTS.md` | Recall + 4 language-pair distributions + threshold derivation + verdict | ✓ VERIFIED, substantive (576 lines) | Every number I independently re-ran (recall@5=0.600 on current model, `retrieval:verify` 4/4, live DB counts) matches this file exactly. |
| `lib/rag/config.ts` | `MIN_SIMILARITY` set from data, comment citing 03-RESULTS.md | ✓ VERIFIED, WIRED | `MIN_SIMILARITY = 0.16` (line 154), preceded by a 26-line comment reproducing the derivation, the empirical-floor override, and the Bulgarian-inversion warning verbatim from 03-RESULTS.md §3/§7.2. `EMBEDDING_MODEL = 'text-embedding-3-small'`, `EMBEDDING_DIMS = 1536` (lines 33–34) match the live DB exactly. |
| `lib/rag/retrieve/index.ts` | The one `match_chunks` call site | ✓ VERIFIED, WIRED | `rpc('match_chunks'` appears exactly once repo-wide, at line 35, imported and used by `app/api/search/route.ts`. |
| `lib/rag/embed/index.ts` | The one `embeddings.create` call site | ✓ VERIFIED, WIRED | Only file matching `embeddings.create` repo-wide. |
| `scripts/retrieval-verify.mjs` (`npm run retrieval:verify`) | 4/4 index + tenant-isolation assertions | ✓ VERIFIED | Reproduced live: 4/4 pass against the hosted project. |
| `scripts/eval-retrieval.mjs` + `eval/*.json` fixtures | Recall/MRR/top-1-distribution measurement tool + 6 fixtures | ✓ VERIFIED, mostly substantive | 6 fixture files present. Reproduced `eval-bg-prilojenie6.json` live (0.600 recall, matches). Reproduced `eval-bg-niche.json` live: correctly refuses with `FIXTURE BLOCKED`, exit 1, does not fabricate a score. |
| `eval/eval-bg-niche.json` | Second Bulgarian genre (D-19b) | ✗ intentionally `_blocked` | Never supplied by the user (deferred twice, `отлагам 3 и 4` then `отлагам засега`). The fixture file itself states this honestly and the runner refuses to score it rather than silently omitting it. This is correct behavior for a blocked input, not a stub. |
| `eval/eval-en-english-doc.json` | EN→EN control column | ⚠️ VERIFIED but flagged unreviewed | Exists (4 pairs), authored after the D-18 human review gate closed. `deferred-items.md` item 4 explicitly flags it as never human-reviewed and warns against quoting it for anything load-bearing. Correctly self-disclosed. |
| Migrations | None expected this phase | ✓ VERIFIED | `git status --porcelain supabase/migrations/` empty; `git log -- supabase/migrations/` shows only Phase-1 commits. |

## Data-Flow Trace (Level 4)

`/search` → `POST /api/search` → `searchChunks` → `match_chunks` RPC → Postgres. Traced end to end via live HTTP round-trips documented in 03-03-SUMMARY.md (401/200/400 status codes, `count` changing with `minSimilarity`/`documentIds` filters) and independently reproduced here via `retrieval:verify` and `eval:retrieval` hitting the same RPC against the same hosted database. Data flows genuinely — not static, not hardcoded. `MIN_SIMILARITY` flows from `03-RESULTS.md`'s measured derivation into `lib/rag/config.ts` with no manual re-typing step that could silently diverge (same constant, comment cites the source file and section).

## Key Link Verification

| From | To | Via | Status | Details |
|---|---|---|---|---|
| `03-RESULTS.md` | `lib/rag/config.ts` | `MIN_SIMILARITY` | ✓ WIRED | Value (0.16) and full derivation reasoning present in both places, consistent. |
| `lib/rag/embed/index.ts` | `chunks.embedding` (Postgres) | `embed:backfill` / inline embedding on process | ✓ WIRED | Live DB: 60/60 chunks embedded, 0 nulls, single model/dims group — exactly what the pipeline should produce if wired correctly. |
| `lib/rag/retrieve/index.ts` | `match_chunks` RPC | `.rpc('match_chunks', {...})` with `JSON.stringify` vector + `p_tenant_id` | ✓ WIRED | Reproduced live via `retrieval:verify` and `eval:retrieval`; both return real, non-empty, tenant-scoped results. |
| Phase 3 boundary | Phase 4 (no LLM) | absence of `anthropic`/`@ai-sdk`/`claude-sonnet` under `lib/ app/ components/` | ✓ WIRED (boundary intact) | Reproduced: zero matches repo-wide. |

## Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|---|---|---|---|
| Gate fixture reproduces the documented recall | `npm run eval:retrieval -- eval-bg-prilojenie6.json --k 5` | `recall@5 0.600 (12/20)`, `recall@1 0.200`, `MRR 0.337` | ✓ PASS — matches 03-RESULTS.md's `-small` baseline row exactly |
| Blocked fixture refuses rather than fabricates | `npm run eval:retrieval -- eval-bg-niche.json --k 5` | `FIXTURE BLOCKED — no number was produced`, exit 1 | ✓ PASS |
| Index + tenant isolation | `npm run retrieval:verify` | `4/4 assertions passed` | ✓ PASS |
| Unit tests | `npm test` (69 node:test cases) | `69 pass, 0 fail` | ✓ PASS |
| Typecheck | `npx tsc --noEmit` | exit 0, no output | ✓ PASS |
| Live schema | `npm run db:verify:remote` | `schema assertions passed` | ✓ PASS |
| Live chunk/embedding state | ad hoc Supabase query | 60 rows, 0 null embeddings, 1 model group (`text-embedding-3-small`, dims 1536) | ✓ PASS — matches every SUMMARY/RESULTS claim |
| No LLM in Phase 3 code | `grep -rEin "anthropic\|@ai-sdk\|claude-sonnet" lib app components` | no matches | ✓ PASS |
| No migrations added | `git status --porcelain supabase/migrations/`, `git log` | empty / only Phase-1 commits | ✓ PASS |

## Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|---|---|---|---|---|
| EMB-01 | 03-01, 03-02 | Chunks embedded via `text-embedding-3-small` @ 1536 dims | ✓ SATISFIED | Live DB: all 60 rows, single model/dims group |
| EMB-02 | 03-02, 03-04 | Embeddings in pgvector column with HNSW cosine index | ✓ SATISFIED | `retrieval:verify` assertion 2, reproduced |
| EMB-03 | 03-01, 03-02 | Row records `embedding_model`/`embedding_dims` | ✓ SATISFIED | Live DB confirmed on every row |
| EMB-04 | 03-04 | `hnsw.ef_search` pinned explicitly | ✓ SATISFIED | `retrieval:verify` assertion 1, `pg_proc.proconfig`, reproduced |
| EMB-05 | 03-03, 03-06 | Top-k similarity search, tenant-filtered | ✓ SATISFIED | `/api/search` code + live behavior reproduced |
| EMB-06 | 03-03 | Retrieval exercisable with no LLM in the loop | ✓ SATISFIED | Grep reproduced, zero matches |
| EMB-07 | 03-05, 03-06 | ~20-question Bulgarian eval set exists AND retrieval measurably passes it | ✗ BLOCKED (NOT MET) | Fixture exists (20 pairs, reviewed) — clause 1 met. Clause 2 fails: recall@5 = 0.500–0.600 vs gate 0.8, reproduced live. Correctly left unchecked `[ ]` in REQUIREMENTS.md. |
| LANG-03 | 03-05, 03-06 | Cross-lingual retrieval measured both directions, result documented | ✓/⚠️ SATISFIED on literal wording, capability NOT demonstrated | See truths table row 3 and "Honesty of the record" below. |

No orphaned requirements: every ID mapped to Phase 3 in REQUIREMENTS.md's coverage table (EMB-01…07, LANG-03) is claimed by at least one plan's `requirements:` frontmatter (verified by grep across all six `03-0N-PLAN.md` files).

## Anti-Patterns Found

None. Scanned `lib/rag/embed/`, `lib/rag/retrieve/`, `app/api/search/route.ts`, `scripts/embed-backfill.mjs`, `scripts/retrieval-verify.mjs`, `scripts/eval-retrieval.mjs` for TODO/FIXME/placeholder/stub/console.log-only patterns: zero matches. The one place a "blocked" / empty-array pattern exists (`eval-bg-niche.json`'s `"pairs": []`) is a self-documented, code-enforced refusal-to-score, not a silent stub — the runner explicitly checks for `_blocked` and exits 1 rather than reporting a fabricated recall number, and this was independently reproduced.

## Honesty of the Record — the central question

**Verdict: the detailed prose is honest and unusually thorough. Two specific summary surfaces in ROADMAP.md are not, and one of them makes an affirmatively false claim.**

### 1. The tooling-derived "Complete" status (as instructed to check)

`node gsd-tools.cjs roadmap update-plan-progress 3` (re-run live) returns `{"status": "Complete", "complete": true}`, and `STATE.md`'s `completed_phases: 3`. Confirmed: these counters are mechanically derived from plan/summary file counts (6 plans, 6 summaries), not from gate pass/fail — there is no code path in this tool that inspects a gate verdict.

**Where the failure IS made explicit and prominent enough:**
- `STATE.md` `stopped_at`: *"EXIT GATE: gate: fail — accept. recall@5 = 0.500 vs 0.8. Phase 3 closes on a recorded failure."* — this is the very first line of STATE.md.
- `STATE.md` Current Position: *"ALL 6 PLANS EXECUTED, awaiting phase verification... The exit gate was decided `gate: fail — accept` — Phase 3 closes on a RECORDED FAILURE, not a pass."*
- `REQUIREMENTS.md`: EMB-07 is unchecked `[ ]` with a full explanatory bullet; LANG-03 is checked `[x]` but immediately followed by a bolded, capitalized inline warning.
- `ROADMAP.md` Phase Details, the `03-06-PLAN.md` bullet: carries a large `⚠️ EXECUTED, BUT THE GATE FAILED` warning with the full numeric verdict.
- `03-RESULTS.md`: unambiguous, `**Verdict:** FAIL` in the second line of the file, never softened anywhere in 576 lines.

**Where it is NOT made explicit — the gap:**
- **`ROADMAP.md` line 18** (the top-level phase checklist, the single most skimmable line in the entire planning tree): `- [x] **Phase 3: Embeddings, Vector Storage & the Bulgarian Retrieval Gate** - Chunks become vectors and retrieval is measurably proven on Bulgarian before any LLM enters the loop (completed 2026-08-20)`. This is checked `[x]`, dated "completed", and its description — copied from the phase's own original goal statement — asserts **"retrieval is measurably proven on Bulgarian"**, which is the literal opposite of the measured result (proven NOT to clear the required bar). Nothing on this line signals failure.
- **`ROADMAP.md` line 104**, the Progress summary table: `| 3. Embeddings, Vector Storage & the Bulgarian Retrieval Gate | 6/6 | Complete | 2026-08-20 |`. No annotation, no asterisk, no warning — a bare "Complete."

Both of these sit *above* the "Phase Details" section that contains the honest, detailed warning (which starts ~40 lines further down, under the `03-06-PLAN.md` bullet). A reader — human or agent — who reads only the top checklist and the Progress table (a completely ordinary way to skim a roadmap, and structurally identical to what the automated tooling reports) would conclude Phase 3 succeeded outright. That conclusion would be wrong, and nothing in those two specific lines prevents it.

**Concrete assessment on the specific question asked: is the prose sufficient to stop a future reader from concluding Phase 3 succeeded?** No, not uniformly. It is sufficient in every document I checked *except* these two lines in ROADMAP.md, which are also the two most likely to be the only thing read. This is a real gap, not a rationalization of the failure and not a re-litigation of the accepted gate decision — it is a documentation-completeness issue sitting alongside an otherwise very honest record.

### 2. LANG-03's literal-reading checkbox

Defensible as executed: the requirement's own text ("is measured, and the result is documented") is a measurement obligation, phrased differently and deliberately from LANG-01/02/EMB-07's outcome-based phrasing ("returns a correct answer" / "measurably passes"). The inline warning directly beneath the checkbox is about as prominent as inline Markdown allows — bolded, capitalized, states the BG→EN 0.000 number outright. I consider this checkbox defensible *given that a reader reads the line beneath it*. It shares the same structural risk as item 1 above: a pure checkbox-scan (which is exactly the failure mode item 1 describes) would still misread it. It is not, on its own, worse than the ROADMAP top-checklist problem — it is the same problem, better mitigated here because the warning is immediately adjacent rather than 40 lines removed.

### 3. Places the record is honest to the point of self-flagellation, not self-serving

Consistent with the phase's pattern of hardening rather than weakening checks:
- MIN_SIMILARITY's derivation openly documents a judgement call that deviates from the plan's strict rule (0.1665 empirical floor overriding the 0.1921 D-14 rule result), flags it explicitly as "not applied silently," and states the exact cost of reverting it.
- 03-06-SUMMARY.md itself records its own plan's acceptance-criterion failure in plain language: *"One acceptance criterion could not be met and is recorded as failed, not worked around: the plan requires 'at least two BG→BG rows... There is only one.'"*
- The user's own browser-test observation (0.6341 similarity, felt like a pass) is recorded verbatim, then immediately followed by an analyst's counter-reading explaining why that observation does not overturn the FAIL verdict (lexical overlap vs. paraphrase) — a rare case of the record pushing back on a data point that would have made the phase look better.
- `eval-en-english-doc.json` is self-flagged as unreviewed even though nothing external forced that disclosure.
- I found no instance where a claim is *softer* than the evidence supports (the failure-in-the-other-direction the task asked me to also check for) — every check I could independently verify (test counts, `tsc`, `retrieval:verify`, live DB state, call-site counts, migration absence) matched the documented claims exactly, including in cases where the honest number was unflattering.

## Plan 03-03 — the silent executor death

Confirmed via `STATE.md` line 125: *"Plan 03-03's executor died silently after writing its SUMMARY and before its documentation commit — the orchestrator closed it out via the GSD spot-check fallback (SUMMARY present with Self-Check PASSED, all three task commits in git log)."* I independently re-verified all three task commits exist with the expected file changes (`ad702b5`, `6c7ae5b`, `942f5d6`), that `lib/rag/retrieve/index.ts` contains exactly one `match_chunks` call site, that `tsc --noEmit` is clean, and that `npm test` passes 69/69 including everything built by this plan's dependents. Nothing from plan 03-03 is half-finished; the silent death occurred after the substantive work was committed, and the fallback closure was verifiable rather than assumed.

## Human Verification Required

None outstanding. The one thing that would ordinarily need human eyes — whether `/search` "feels" right — was already performed by the user directly (03-RESULTS.md §8, the browser test at similarity 0.6341), and its interpretation is already recorded with appropriate caveats.

## Gaps Summary

Two of five ROADMAP success criteria for Phase 3 did not meet their bar:

1. **The Bulgarian recall gate (EMB-07, SC2) failed.** recall@5 = 0.500–0.600 against a required 0.8, on both embedding models, measured on the only Bulgarian document available (one of the two D-19 specified). This is not an unaddressed gap — it went through the phase's own exit-gate process, the model-swap escape hatch was genuinely executed and reverted, and the user made an informed decision (`gate: fail — accept`, 2026-08-20) to close the phase and carry the risk into Phase 4 rather than iterate further inside Phase 3.
2. **Cross-lingual retrieval (LANG-03, SC3) is one-directional.** EN→BG is strong (0.900); BG→EN is a hard, structural 0.000 across every unscoped measurement taken. LANG-03 is checked `[x]` on a defensible literal reading of its own wording, with a prominent inline warning; EMB-07 is correctly left unchecked.

**These are not items to feed into `/gsd:plan-phase --gaps` for Phase 3.** The user already exercised the project's designed escalation path for exactly this situation and chose to proceed. The one concrete documentation issue this verification surfaces — ROADMAP.md's top-level phase checklist (line 18) and Progress table (line 104) presenting Phase 3 as an unqualified "Complete" with a description that asserts the opposite of the measured result — is a gap in the *record*, not in the *code*, and is worth a small prose fix wherever the project next touches ROADMAP.md, so that a reader who stops at the top of the file gets the same honest picture as one who reads to the bottom.

---

*Verified: 2026-08-20*
*Verifier: Claude (gsd-verifier)*

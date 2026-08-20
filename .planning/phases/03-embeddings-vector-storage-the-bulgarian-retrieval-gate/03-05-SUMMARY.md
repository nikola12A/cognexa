---
phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
plan: 05
subsystem: tooling
tags: [eval, retrieval, recall, mrr, fixtures, content-hash, bulgarian, cross-lingual, d-15, d-17, d-18, d-19, d-21, lang-03]

# Dependency graph
requires:
  - phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
    plan: 03
    provides: "searchChunks with an explicit minSimilarity: 0, and the first Bulgarian similarity data"
  - phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
    plan: 02
    provides: "the embedded corpus and the ts-resolve script shape"
  - phase: 01-foundation-upload-full-schema
    provides: "chunks.content_hash — the only stable fixture key"
provides:
  - "npm run eval:retrieval — recall@k, recall@1, MRR and the top-1 similarity distribution for one fixture"
  - "npm run eval:dump — every chunk with the exact sha256 a fixture must cite"
  - "findExistingContentHashes — the fixture-integrity preflight"
  - "Six committed fixtures: 49 scoreable questions across 5 files, 1 blocked"
affects: [03-06-exit-gate, phase-04-chat]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "An eval fixture is keyed on chunks.content_hash, NEVER on chunks.id. replaceChunks re-inserts with fresh uuids on every reprocess and the D-21 model swap triggers exactly that; a uuid-keyed fixture would read recall 0.0 after a swap for a reason with nothing to do with embeddings."
    - "The eval runner always passes minSimilarity: 0. The D-15 threshold is an OUTPUT of this measurement, so letting it truncate the candidate list first would be circular."
    - "A cross-lingual fixture carries no document_title. Scoping it to a document pre-answers the question it is asking."
    - "Refusal paths in scripts throw and set process.exitCode instead of calling process.exit(): on Node 24 / Windows, exiting while a Supabase keep-alive socket is closing aborts libuv and the shell sees 127."

key-files:
  created:
    - scripts/eval-retrieval.mjs
    - scripts/eval-corpus-dump.mjs
    - .planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/eval/eval-bg-prilojenie6.json
    - .planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/eval/eval-bg-niche.json
    - .planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/eval/eval-crosslingual-bg-en.json
    - .planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/eval/eval-crosslingual-en-bg.json
    - .planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/eval/eval-unanswerable-bg.json
    - .planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/eval/eval-unanswerable-en.json
  modified:
    - lib/rag/store/chunks.ts
    - lib/rag/index.ts
    - package.json
    - .planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/deferred-items.md

key-decisions:
  - "The user approved all 20 Bulgarian questions with ZERO rewrites, defending p6-19 specifically on retrieval-robustness grounds. Both halves of that fact matter and neither is softened below."
  - "Only ONE of the two cross-lingual directions was ever blocked. EN->BG needs an English question and a Bulgarian document, and the Bulgarian document existed, so that fixture was written on day one. The upstream framing treated both as blocked."
  - "eval-crosslingual-bg-en.json has FOUR pairs, not the 10 the plan specified or the 5 the user offered. Chunk 4 is an advert the user excluded, and the D-09 overlap makes three topics span two chunks each. Padding to 5 would have added an ambiguous question."
  - "document_title was removed from BOTH cross-lingual fixtures. Scoping a cross-lingual fixture to a document pre-answers the question it asks."
  - "[Rule 1] Refusals in eval-retrieval.mjs throw instead of calling process.exit(). Measured: the stale-fixture path exited 127, not 1, and plan 03-06 reads that code."
  - "[Rule 2] Added --preflight-only so a fixture can be validated without scoring it, making the D-18 'no run before review' rule mechanical rather than a matter of self-restraint."

requirements-completed: []

# Metrics
duration: 45min
completed: 2026-08-20
---

# Phase 3 Plan 05: The Eval Harness and the Questions It Measures With Summary

**`npm run eval:retrieval` now reports recall@5, recall@1, MRR and the top-1 similarity distribution for a fixture keyed on `content_hash` and always searched at `minSimilarity: 0` — and 49 reviewed questions across five committed fixtures are waiting for it, with the sixth honestly marked `_blocked` rather than padded with a number nobody could justify.**

## Performance

- **Duration:** ~45 min of execution across two sessions, split by a ~19 h human gate (Task 1+2: 22:38–23:09 on 2026-08-19; Task 3 close-out: 2026-08-20)
- **Tasks:** 3 of 3
- **Files modified:** 12 (8 created, 4 modified)

## Task Commits

1. **Task 1: the eval runner and the corpus dumper** — `e47ffa3` (feat)
2. **Task 2: six fixtures under the anti-leakage rule** — `7e6ec78` (feat)
3. *(record)* **the deferred documents were still absent at their deadline** — `f34ff5c` (docs)
4. *(gate)* **pause handoff at the D-18 question-review gate** — `0bb4b6d` (docs)
5. **Task 3 outcome: unblock BG→EN, unscope both cross-lingual fixtures** — `069889c` (feat)

## The D-18 review — recorded exactly as promised

**The user's reply, verbatim:**

> `questions: approved, 0 пренаписани — прегледах 20-те, добри са. p6-19 нарочно го оставям разговорен (клиент може да пише неграмотно, системата трябва да го разбере).`

Two facts, both of which Phase 4 and plan 03-06 need, stated plainly and neither softened:

**1. Zero questions were rewritten.** This is a materially weaker gate than one where a human reworded the drafts. The anti-leakage rule was applied by the same process that wrote the questions, so nothing independent has confirmed that a question does not quietly share vocabulary with its target chunk. If recall@5 comes back suspiciously high, this is the first thing to suspect.

**2. The review was substantive, not a rubber stamp.** The user read all 20, and gave a specific, technically-grounded defence of one of them: `p6-19` („ако сме без кеш, брои ли се това за извинение?") is kept deliberately colloquial because a real client may write ungrammatically and the system has to cope. That is a retrieval-robustness argument about a specific question, which is not something a rubber stamp produces.

Both are true at once. 03-06 should weigh them together rather than collapsing them into either "unreviewed" or "human-validated".

## What was built

### The runner — `npm run eval:retrieval`

Three design rules decide whether its number means anything, and all three are enforced in code rather than by convention:

| Rule | Enforcement |
| --- | --- |
| The key is `content_hash`, never a row uuid | the hash is recomputed in the runner from the `content` `match_chunks` returns, with the same `createHash('sha256').update(content)` the chunker used; `grep -n "expected_chunk_id\|chunkId ===" scripts/eval-retrieval.mjs` returns nothing |
| `minSimilarity: 0`, always | hardcoded at the single `searchChunks` call site; the D-15 threshold is an output of this measurement, not an input to it |
| A stale fixture is refused, not scored | `findExistingContentHashes` preflight; names the missing pair ids and exits 1 without scoring |

Plus: a banner that always prints `EMBEDDING_MODEL @ EMBEDDING_DIMS` (a recall number is unattributable without it), `--json` for 03-06 to build `03-RESULTS.md` from data rather than console text, and the D-21 swap instruction on the `GATE NOT MET` path.

### The dumper — `npm run eval:dump`

Lists the corpus, or dumps one document chunk-by-chunk with `--from` / `--limit`. Prints the hash with the *same* formula the runner uses, so what is printed is exactly what belongs in a fixture. It served twice, as designed: the implementation drafted from it, and it is the command the user was given for the D-18 review.

### The six fixtures

| File | Pairs | State | What it measures |
| --- | --- | --- | --- |
| `eval-bg-prilojenie6.json` | **20** | scoreable | D-19a, the exit gate itself — BG→BG on the 15-page contract |
| `eval-crosslingual-en-bg.json` | **10** | scoreable | LANG-03, EN→BG |
| `eval-crosslingual-bg-en.json` | **4** | scoreable, small sample | LANG-03, BG→EN |
| `eval-unanswerable-bg.json` | **15** | scoreable | D-15 negative population, BG |
| `eval-unanswerable-en.json` | **15** | scoreable | D-15 negative population, EN |
| `eval-bg-niche.json` | **0** | **`_blocked`** | D-19b — cannot happen |

**49 scoreable questions. One fixture blocked.**

## Deviations from Plan

### Auto-fixed issues

**1. [Rule 1 - Bug] Refusal paths exited 127, not 1**

- **Found during:** Task 1, while deliberately testing that the stale-fixture check could fire
- **Issue:** the stale path printed its message correctly and then exited **127**. Node 24 on Windows aborts with `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), file src\win\async.c, line 76` when `process.exit()` lands while a Supabase keep-alive socket is mid-close. **Plan 03-06 reads this exit code to decide whether the gate was met.** A refusal reporting 127 reports nothing — and worse, an unrecognised code could be misread as a recall failure and trigger a needless D-21 model swap.
- **Fix:** a `StopRun` error class. Refusals throw; the top-level catch sets `process.exitCode = 1` and lets the event loop drain. Measured before and after: **127 → 1**, with the libuv assertion gone.
- **Files modified:** `scripts/eval-retrieval.mjs`
- **Commit:** `e47ffa3`

**2. [Rule 2 - Missing critical functionality] No way to validate a fixture without scoring it**

- **Found during:** Task 2
- **Issue:** the plan's own acceptance criterion says to run the fixture "ONLY as far as the preflight" because D-18 forbids a gate run before the user's review. The runner had no such mode — the only way to check that a freshly drafted fixture resolved was to score it, producing a number nobody was allowed to use and tempting whoever saw it to quote it anyway.
- **Fix:** `--preflight-only`. Validates the fixture, resolves every hash, stops before the first embedding call. Spends nothing at OpenAI.
- **Files modified:** `scripts/eval-retrieval.mjs`
- **Commit:** `7e6ec78`

### Deliberate departures from the plan's letter

**1. Only ONE cross-lingual direction was ever blocked, not both.**

The plan and the upstream briefing both treated `eval-crosslingual-bg-en.json` and `eval-crosslingual-en-bg.json` as jointly blocked on the missing English document. That is wrong for one of them. `EN→BG` needs an English **question** and a Bulgarian **document** — the Bulgarian document existed with 55 embedded chunks. So that fixture was written in full on day one, and half of LANG-03 was measurable before the English document ever arrived. The same reasoning made `eval-unanswerable-en.json` writable: an unanswerable fixture asserts that *nothing* is returned, which needs a haystack to search, not an English corpus to hit.

**2. `eval-crosslingual-bg-en.json` has 4 pairs, not 10 (plan) or 5 (user's offer).**

The user supplied a 6-page Jotform Terms-of-Service template — 5 chunks, against the 40+ the plan assumed — and chose *Вариант А*: accept it, state the caveat. Four, not five, for two independent structural reasons:

- **Chunk 4 is a Jotform advertisement**, excluded by the user as an answer target. With the "no two pairs share a target" rule, 4 usable chunks cap the file at 4 pairs.
- **The D-09 overlap duplicates each chunk's tail into the next chunk's head.** "User Obligations / acceptable use" is in chunks 0 *and* 1; "Fees and Payments" in 1 *and* 2; "Termination" in 2 *and* 3. Those topics cannot be uniquely targeted. Every question written hits a fact in its chunk's non-overlapping interior: eligibility (0), User Content licence (1), the liability cap (2), the "Last Updated" mechanic (3).

Padding to 5 would have required a question two chunks answer equally well, which produces noise rather than a fifth data point.

**3. `document_title` was removed from BOTH cross-lingual fixtures.**

Scoping a cross-lingual fixture to a document **pre-answers the very question it is asking**. Unscoped, a Bulgarian question must surface the right English chunk out of all 60 — 55 Bulgarian and 5 English — and vice versa. This is also what separates this fixture from the rejected `sample-en.md` case: with `sample-en.md` a single candidate made rank 1 *arithmetic*; here the target has to outrank 59 others. **What is weak about BG→EN is the sample size, not the mechanism.** No question text and no expected hash changed.

**4. The adjacency rule could not be honoured on the English fixture.**

`eval-bg-prilojenie6.json` spreads its 20 targets over chunks 2–53 with no two adjacent. On a document with 4 usable chunks, 0/1/2/3 *are* the document. The rule exists to stop 20 questions clustering in one section of a 55-chunk file and has no work to do here. The structural checker was scoped to match the plan's criterion, which names `eval-bg-prilojenie6.json` specifically — and then **proved still falsifiable** by injecting an adjacent target into the BG fixture and confirming it fails.

## The two deferred documents — final accounting

| Document | Outcome |
| --- | --- |
| Real-size **English** (10+ pages, 40+ chunks) | **PARTIALLY SUPPLIED.** A 6-page, 5-chunk Jotform template arrived — enough for 4 directional pairs, far short of the plan's assumption |
| Niche **Bulgarian** accounting | **DEFERRED A SECOND TIME.** Verbatim: `Счетоводен български документ — отлагам засега (bg-niche остава blocked)` |

**D-19b cannot happen.** Phase 3 will close with its recall number measured on **one genre in one language** — parliamentary legal prose — plus a 5-chunk English template. That is the honest scope of the evidence and it must not be presented as more. Whether the number holds across genres is exactly what D-19 wanted to know, and it will remain unknown.

## The corpus, as measured

Re-checked from the live database at close, not assumed:

```
7fd898c1-7645-4fcc-936f-e95cb32fa0e8  Terms of Service Template (PDF).pdf  ready  en   6 pages  10389 chars   5 chunks
e8e6a519-27fe-48a6-889b-a74bd4077401  prilojenie-6.pdf                     ready  bg  15 pages  43444 chars  55 chunks
```

**60 chunks, 60/60 embedded** at `text-embedding-3-small` / 1536.

All 30 unanswerable questions were re-checked against the new English document. **All 30 remain unanswerable**, and four BG plus four EN of them became *stronger* hard negatives: the template adds a real "Fees and Payments" section, so questions about hourly rates, advance-payment discounts, VAT and credit notes now sit next to genuine fee-and-tax language that still does not answer them.

## One measurement worth carrying to 03-06

While smoke-testing the runner, a paraphrased Bulgarian question (`кой подписва от страна на парламента?`) scored a top-1 similarity of **0.2754** — against the **~0.60** plan 03-03 measured. 03-03's question was `Какъв е срокът за плащане по договора?`, which reuses „срок", „плащане" and „договор" verbatim from the corpus. Every question in these fixtures deliberately does not.

**If the anti-leakage rule is what drove 0.60 → 0.28, the exit gate is materially harder than 03-03's number suggested — and that is the rule working, not a defect.** This is one data point from a smoke test, not a prediction. No fixture was scored.

## Acceptance criteria — literal results

**Task 1:**

| Criterion | Result |
| --- | --- |
| both npm entries contain `--import ./tests/ts-resolve.mjs` | ✅ lines 22–23 of `package.json` |
| `findExistingContentHashes` in store + barrel | ✅ `chunks.ts:332`, `index.ts:92` |
| `createHash('sha256')` in both scripts | ✅ |
| `minSimilarity: 0` in the runner | ✅ line 248 |
| `expected_content_sha256` present; no uuid key | ✅ 6 matches / **no match** for `expected_chunk_id\|chunkId ===` |
| `fixture is stale` present | ✅ |
| `EVAL_RECALL_AT_5_GATE` present | ✅ 4 references |
| `eval:dump` lists documents; `--limit 3` prints 64-hex hashes | ✅ |
| `npx tsc --noEmit` | ✅ exit 0 |
| line counts (min 140 / 50) | ✅ 385 and 137 |

**Task 2:**

| Criterion | Result |
| --- | --- |
| six `.json` files present | ✅ |
| every file parses; every pair has `id`/`question`/`note`; recall pairs have hash + excerpt | ✅ |
| every hash is 64 lowercase hex | ✅ |
| no two pairs in a file share a target hash | ✅ |
| no adjacent chunk indices in `eval-bg-prilojenie6.json` | ✅ targets 2,5,7,9,11,13,17,20,23,25,27,29,32,34,36,39,43,45,49,53 — **and the check was proven able to fail** |
| pair counts | ⚠️ 20 ✅ / unanswerable 15 + 15 ✅ / cross-lingual **10 and 4**, not 10 and 10 — see deviation 2 |
| preflight passes for every recall fixture | ✅ all 5 non-blocked fixtures, re-run against the 60-chunk corpus at close |
| forbidden words recorded per question | ✅ in each pair's `note` field, and auditable against `expected_excerpt` |

**Task 3:** the user replied with the resume signal; the reply is recorded verbatim above. ✅

## Verification

- `npm test` — **PASS**, 69 tests, 0 failures, `tsc --noEmit` clean
- `npm run eval:dump` — lists both documents with per-document chunk counts
- preflight on all 5 non-blocked fixtures against the live 60-chunk corpus — **all pass**; `eval-bg-niche.json` correctly refuses with `FIXTURE BLOCKED` and exit 1
- `grep -rn "chunk_id\|expected_chunk_id" .../eval/` — **no match**

## Success Criteria

| # | Criterion | Status |
| --- | --- | --- |
| 1 | `eval:retrieval` reports recall@5, recall@1, MRR and the top-1 distribution, keyed on `content_hash`, always at `minSimilarity: 0` | **PASS** — exercised end-to-end against real OpenAI and Supabase |
| 2 | Exits 1 with the D-21 swap instruction below 0.8 | **PASS** — observed on a deliberately-missing smoke fixture |
| 3 | Refuses a stale fixture and names the missing ids | **PASS** — observed; exit code fixed from 127 to 1 |
| 4 | Six fixtures committed: 2 recall corpora, 2 cross-lingual, 2 unanswerable | **PARTIAL** — six files exist, but the second recall corpus is `_blocked` and BG→EN carries 4 pairs, not 10 |
| 5 | The user has read and, where needed, rewritten every question | **PASS with a caveat that must travel** — read, approved, **zero rewritten** |

## Requirements Evaluated

| ID | Requirement | Verdict | Evidence |
| --- | --- | --- | --- |
| **EMB-07** | A Bulgarian evaluation set of ~20 questions exists, **and retrieval measurably passes it** | **STILL PENDING — deliberately not marked complete** | The first clause is satisfied: 20 reviewed Bulgarian questions exist, committed, every hash resolving to a live chunk. The second clause is untouched — **nothing has been scored.** Plan 03-06 owns it. |
| **LANG-03** | Cross-lingual retrieval works in both directions | **NOT EVALUATED HERE** | Both directions now have fixtures (10 EN→BG, 4 BG→EN), but neither has been run. 03-06 owns the verdict, and must weigh the 4-pair sample on the BG→EN side. |

## Known Stubs

None in code. Two documented gaps, both deliberate and both marked in-file:

1. **`eval-bg-niche.json` carries `_blocked` and zero pairs.** Not a stub to be quietly filled — the input does not exist. The runner refuses it loudly and distinguishes it from a recall failure so nobody swaps the embedding model on the strength of it.
2. **`eval-crosslingual-bg-en.json` carries a `_SMALL_SAMPLE_WARNING`** in the file itself, not only here: over 4 questions recall moves in steps of 0.25, so it can separate "clearly working" from "clearly broken" and nothing finer.

`MIN_SIMILARITY = 0.0` in `lib/rag/config.ts` remains the placeholder plan 03-06 overwrites. Untouched here — but the negative population it will be calibrated from now exists.

## Next Phase Readiness

**Ready for plan 03-06.** It should run, in order: `eval-bg-prilojenie6.json` (the gate), both cross-lingual files, then both unanswerable files with `--json` so `03-RESULTS.md` is built from data.

**Carried concerns:**

1. **Zero questions were rewritten at the D-18 gate.** Weigh the gate's strength accordingly; the counter-evidence is the user's specific defence of `p6-19`.
2. **D-19b never happened.** One genre, one language. The recall number is a fact about a parliamentary translation-services contract.
3. **BG→EN rests on 4 pairs against a 5-chunk template.** Directional, not a measurement.
4. **The 0.28 smoke observation** suggests the gate may be much harder than 03-03's 0.60 implied. If recall@5 lands below 0.8, D-21's `-large` swap is pre-built and `npm run embed:backfill` is the whole migration — but consider first whether the number reflects the model or the anti-leakage rule finally biting.
5. **The corpus is still not durable.** It is now 60 chunks across two documents and nothing protects it.

## Self-Check: PASSED

All 8 created files verified present on disk. All 5 commits (`e47ffa3`, `7e6ec78`, `f34ff5c`, `0bb4b6d`, `069889c`) verified in `git log`. `.continue-here.md` verified deleted.

---
*Phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate*
*Completed: 2026-08-20*

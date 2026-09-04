---
gsd_state_version: 1.0
milestone: v1.1
milestone_name: Retrieval Quality & Client Scoping
status: Ready to execute
stopped_at: Completed 05-13-PLAN.md — implementation FROZEN at afde5112; m=3 of 5; next is 05-14 (author the held-out set AFTER the freeze commit)
last_updated: "2026-09-04T10:27:12.710Z"
progress:
  total_phases: 2
  completed_phases: 0
  total_plans: 15
  completed_plans: 13
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-08-25 at the v1.1 milestone start)

**Core value:** A user uploads their company's documents and gets accurate, cited answers to questions about them — in Bulgarian and in English.
**Current focus:** Phase 05 — hybrid-lexical-vector-retrieval-on-a-deterministic-instrument

## Current Position

Phase: 05 (hybrid-lexical-vector-retrieval-on-a-deterministic-instrument) — EXECUTING
Plan: 14 of 15 (05-01 … 05-12 all complete — 05-11 and 05-12 executed in parallel, as 05-07 and
05-08 did; 05-11's human-verification checkpoint was answered on 2026-09-02 and **one half of one
answer is still open**, see below)

**`retrieval:verify` IS GREEN AGAIN, AND IT WENT UP: 4 ASSERTIONS TO 6.** 05-11 repaired it by
strengthening, never by relaxing. Body-drift fragments 4 → **12**. Two assertions are new and both
are the strong form: **A5** proves the superseded function is absent from `pg_proc` entirely (zero of
the old paired with exactly one of the new — a form a re-added overload cannot satisfy, unlike the
old "exactly one X"), and **A6** proves the lexical `gin (content_tsv)` index is usable by `@@` under
`enable_seqscan = off`. A1 also asserts the trigram `proconfig` entry **absent** rather than skipping
that branch, so a script that only tested the branch that shipped cannot go green on either world.

**A6's negative control was observed failing in BOTH directions**, on the live project: point the
positive assertion at the trigram index and it fails; point the negative control at the trigram index
— which the `like '%…%'` predicate genuinely DOES reach — and it fails too. So assertion 6 is
index-SPECIFIC, not "some index was used". The procedure is written into the script's docblock.

**FUSE-05 reached its strongest form.** `tests/rag-boundary.test.mjs` (7 → **8** tests) now proves the
superseded name appears in **zero** files under `lib/`, `app/`, `components/` — the assertion 05-08
recorded as unwritable while that function still served production. `RPC_PATTERN` still covers BOTH
names deliberately; narrowing it would let a future rename silently disarm the anti-vacuity assertion.

**FUSE-04, FUSE-05 and FUSE-06 all CLOSE.** `npm test` 228 → **237**.

**A HUMAN HAS OPENED `/search` — first time in this project's history — AND SAW RRF EARN ITS KEEP ON
`n18`.** Verbatim: „Лексикалното рамо ясно намери нещо, което векторното пропусна. За „ако дейността
ми е в една страна..." MAP_Guidance_BG стр. 8-9 излезе лекс. 4 · вект. 33 · сливане 1 — векторното
само нямаше да го хване (ранг 33 = извън топ-8), а RRF го извади №1 и /chat даде верен отговор с това
като цитат [1]."

**Two facts, both measured, and neither may be used to soften the other.** `n18` is the question 05-09
measured as retrieved by nothing else in this system at any depth, and a human has now watched fusion
place it at position 1 from vector rank 33 **and the chat answer it correctly citing that chunk** —
an END-TO-END observation, stronger than the `/search` table alone. **And 05-10's aggregate stands
unchanged: 15/40 against 23/40, `b = 0`, `c = 8`.** The regression is an aggregate over forty
questions; this is the one case where fusion is the only path. If 05-15 closes `gate: fail — accept`
and disables the lexical arm, `n18` is lost outright, and the cost of that is now something a human
has seen rather than inferred.

**ONE VERIFICATION IS STILL OPEN and it is recorded as PARTIAL, not as an approval.** Checkpoint
answer (b) was half-tested: the slider label re-render was confirmed („реагира на смяна"), but
whether a row displaying `близост —` **survives** a raised „Минимална близост" threshold was NOT
tested — „Ще пробвам филтрирането с по-висок праг след малко." The implementation is correct and was
read (`lib/rag/retrieve/index.ts:136` exempts null similarity), but reading code is not observing
behaviour. **05-13 must close it in its first minutes** — `/search` is the instrument its tuning loop
is watched through. Full statement in `deferred-items.md` § OPEN VERIFICATION.

**A trap worth knowing before anyone probes `/api/search` by hand.** From a Windows shell with the
question passed through `argv`, Cyrillic is mangled in the request body and the server logs
`[SEARCH] terms 0` for real Bulgarian questions while ASCII nonsense logs `terms 2` — the lexical arm
looks completely dead, with similarities capped at 0.20 instead of 0.31–0.48. It is the shell, not
the product; browsers send UTF-8. Send the body from a UTF-8 file. 05-10's `[SEARCH] terms N` log
line is what caught it.

**ALL FOUR CANDIDATE REFUSAL SIGNALS FAIL, AND THE MEASUREMENT IS COMMITTED.** 05-12 swept four
signals over 78 questions in four populations — 50 answerable (the false-refusal arm) against 28
unanswerable — with seeded bootstrap intervals and full operating curves:

    s1_top1_similarity   AUC 0.4993  [0.362, 0.634]   coverage 1/28   BG 0.4661   THE CONTROL
    s2_top1_lexical      AUC 0.4346  [0.298, 0.581]   coverage 0/28
    s3_arm_agreement     AUC 0.4086  [0.289, 0.534]   coverage 0/28
    s4_term_coverage     AUC 0.3532  [0.217, 0.507]   coverage 0/28   (IDF variant 0.3282)

**AUC below 0.5 means the populations are INVERTED — the unanswerable side sits above the answerable
one. Three of four are.** v1.0's prediction that S1 would come out below 0.5 for Bulgarian is
CONFIRMED (BG 0.4661), not reversed. For s2, s3 and s4 the feasible region at D-15's hard ceiling of
zero false refusals contains only **"refuse nobody"**. S1's `1/28` is one English question
(`un-en-12`) resting on a gap of `0.021317` above the lowest of 50 answerable values, with a CI
containing 0.5 — and shipping it would mean raising `MIN_SIMILARITY` to 0.2034, which **D-17
forbids**. Reported, not applied: `lib/rag/config.ts:155` still reads `0.16`. Gate 1 at 0.16 fires
on **0 of 78**.

**So `REFUSE-04`'s measurement points at D-16 — `CHAT-04` HONESTLY UNMET — which is its SECOND
passing outcome, not a failure.** 05-15 renders the verdict; `05-REFUSAL.md` § 9 assembles both
candidates with their evidence and chooses neither. Nothing supports the "met" candidate.

**Two diagnostics that close old questions.** The fused RRF score is measured **flat** over exactly
`[1/61, 2/61]`, AUC 0.4500 — thresholding it is thresholding a constant, and that claim is now a
measurement rather than arithmetic. And **scoping does NOT explain the Bulgarian inversion**: the
answerable side sits lower scoped (median 0.3290) than unscoped (0.3465), both below unanswerable
(0.3797). The inversion is a property of the corpus and the model.

**`judgeRelevance` EXISTS AND SHIPS ONLY THE `no-rows` BRANCH — by measurement, not as a stub.**
`lib/rag/retrieve/relevance.ts` is pure (one `import type`, erased at runtime), unit-tested offline
with no database and no credential. Four reasons are declared RESERVED, individually documented with
the measurement that keeps them unreachable, and asserted unreachable by test. **Gate 1 was not
deleted** — deleting it would make the model the only refusal net *by architecture* rather than *by
measurement*, and that distinction is the whole of REFUSE-04. Its position is unchanged and quoted
mechanically: `judgeRelevance` at **route L158**, the `OPENAI_API_KEY` pre-flight at **L192**,
`streamText` at **L241**. Gate 2 untouched. A future signal is now a one-FILE change, not a route
change.

**THE FALSE-REFUSAL ARM IS LIVE AND IT CAUGHT SOMETHING ON ITS FIRST RUN.** `npm run chat:refusal`
now runs 14 answerable questions in the SAME invocation as the 6 unanswerable ones. Against
`npm run dev` with the real key, on the fused configuration:

- **unanswerable refused 6/6 — 0 via gate 1, 6 via gate 2**, bg 3/3 and en 3/3. The v1.0 number
  RE-ASSERTED, not inherited. `CHAT-04`'s first half is true; its second half is false on all six —
  the header reads `ran` six times out of six.

- **gate-1 control PASS** (200, `x-cognexa-generation: skipped`), so the branch carrying Success
  Criterion 4 is alive and correct — it is simply not the path a real refusal takes.

- **answerable refused 4/14 — 0 via gate 1, 4 via gate 2**: `n01`, `p6-04`, `xen2-01`, `xen2-04`,
  **identical ids on two runs 40 minutes apart.** Before 05-12 this configuration would have printed
  a clean `6/6` and said nothing about them.

**The v1.0 `0 of 14` false-refusal figure does NOT re-assert, and the comparison is NOT
like-for-like.** `04-RESEARCH.md` carries a mandatory caveat that *the answerable population behind
that column was only 2 control questions*; the retrieval underneath has changed from pure vector to
fused; and that probe omitted `reasoningEffort` entirely. This is the FIRST measurement of
over-refusal on a real answerable population. **What is flatly true is the number D-15 actually
binds: gate 1 false-refused 0 of 14.**

**THE FOUR GATE-2 REFUSALS ARE UNATTRIBUTED AND 05-15 NEEDS THEM ATTRIBUTED.** A gate-2 refusal on
an answerable question is either over-refusal *or* correct abstention over a retrieval miss
surfacing at the refusal gate, and `chat:refusal` cannot tell them apart — it makes no retrieval
call by design, which is what lets it run against a deployed URL from any shell. `n01` is one of the
eight questions 05-10 measured fusion as losing, but `p6-02` and `p6-03` are on that same list and
both **answered** here. One overlapping id out of eight lost and four refused is a hint, not an
attribution. The settling measurement — an eval run at the chat's shape (`DEFAULT_TENANT_ID`,
unscoped, chat top-k, reporting whether the gold chunk was retrieved) — is named in `05-REFUSAL.md`
§ 8.3 and `deferred-items.md`, and is NOT run. It bears directly on whether the fused configuration
carries a **customer-visible** cost that `recall@5` does not show.

**Every separation above is measured over `search_chunks_hybrid` — the configuration under review.**
If 05-15 disables the lexical arm (the one-line change that restores 23/40 exactly), the negative
result does not automatically survive; it needs re-measuring, cheaply, with the same script.

**`m` is still 0 of 5 and `gate-runs.md` still has zero data rows.** 05-12 spent no budget.

**FUSION IS BUILT, AND IT IS A REGRESSION. 15/40 against the accepted 23/40 baseline, `b = 0`,
`c = 8`.** Measured in 05-10 on the frozen 40, deterministically (`identical: 3/3` on both fixtures).
Not one question moved miss → hit. The eight lost: `p6-02`, `p6-03`, `p6-10`, `p6-12`, `p6-16`,
`n01`, `n17`, `n19`. `eval:compare` printed **SUBGROUP REGRESSION** on both fixtures against a
clause that permits at most one lost question per subgroup of ten.

**The mechanism is measured, not guessed.** At `rrf_k = 60` with both arm depths at 60, a row in
BOTH arms at the worst possible ranks (60, 60) scores `2/120 = 0.016667` and out-scores a row one
arm ranked FIRST (`1/61 = 0.016393`). Agreement between the arms dominates depth within an arm
across the entire declared search space. Consequences, both measured on the real 40:
**zero lexical-only rows reach the top 5 — not one, on any question**; and the hub problem
compounded rather than averaging away (НАП `#29` 0→6 top-5 slots and `#30` 0→5 while `#35` 7→0 and
`#31` 6→0). The lexical arm's own two wins were not recovered: `n02` fused to rank 6, `n18` to
rank 11.

**So the 0.625 ceiling is an upper bound RRF does not approach.** It assumed a fusion taking the
UNION of the two arms' top fives. The realised fusion is 0.375 — **below the baseline**, not merely
below the ceiling. That gap is the finding, and it strengthens the reranker-priority decision below
rather than complicating it.

**Nothing was tuned, and that is deliberate.** `rrf_k`, arm weights, arm depths, the bitmask and `N`
are all FIXED by `05-SEARCH-SPACE.md`, written at step 2 before any retrieval code existed. Turning
one after seeing 15/40 would substitute a post-hoc criterion for a declared one. The implementation
was verified correct before the number was accepted: the `zzzqqq` control returns the pure vector
ordering byte-for-byte with every `lexical_rank` NULL, the TypeScript reference reproduces every SQL
`fused_score` to within 1e-9 on a real recorded RPC result, and `n18`'s fused score equals
`1/61 + 1/100` by hand.

**A BUDGET DECISION IS OWED BY 05-13, in writing, before it spends anything.** 15/40 is the first
`recall@5` ever measured on a fused configuration; it exists because HARN-04's determinism proof
requires running the fixtures. `05-10-PLAN.md` explicitly forbade appending a row to
`gate-runs.md`, so none was appended and the file still reads **`m = 0 of 5`** — but
`05-SEARCH-SPACE.md` § 9 says "a gate run that is not logged did not happen". The tension is
recorded, not resolved: 05-13 must decide whether `(ts_rank_cd, N=6, bitmask 33, reranker off)` at
15/40 counts as `m = 1`. Full numbers are committed in `eval/baselines/fused-p6.json` and
`fused-nap.json`.

**HARN-04 IS CLOSED.** `RETRIEVAL_TIEBREAK` was stamped from 05-02 and applied at no SQL site; it is
now applied at three, and three repeat runs are bit-identical through a fusion that produces exact
ties constantly. FUSE-01, FUSE-02, FUSE-03 and FUSE-07 also close. **`match_chunks` is DROPPED** —
`pg_proc` holds exactly one retrieval function and it is `search_chunks_hybrid`; the old name
appears nowhere under `lib/`, `app/`, `components/` or `scripts/gen-types.mjs`.

**`npm run retrieval:verify` FAILED after 05-10 AND THAT WAS EXPECTED — 05-11 CLOSED IT.** The
failure was `expected exactly one public.match_chunks, found 0`, after 0/4 assertions. It was
repaired by strengthening: **6/6 assertions pass** and FUSE-06 is CLOSED. See § Current Position.

**A platform fact every future migration needs.** `supabase db push` first failed on 0003 with
`42501 permission denied to set parameter "hnsw.ef_search"`. The GUC is registered by pgvector's
shared library, loaded lazily on first use of a vector VALUE; naming `extensions.vector` in a
signature reads the catalog only. Until it is loaded the parameter is an unrecognised *placeholder*,
and only a superuser may put a placeholder in a function's SET clause — Supabase's `postgres` is not
one. 0003 evaluates a vector literal immediately before the create. A future redeploy that omits
that line fails the same way, or gets "fixed" by deleting the SET clause, which silently costs
recall on every query.

**The option nobody has costed yet:** `search_chunks_hybrid` with an empty `p_query_terms` is
byte-identical to pure vector search — proved by the `zzzqqq` control. If 05-15 closes
`gate: fail — accept`, shipping the fusion with the lexical arm disabled is a one-line change that
restores 23/40 exactly.

**THE COMPLEMENTARITY CEILING IS 0.625 (25/40) AND IT DOES NOT CLEAR THE 0.75 GATE.** Measured in
05-09, before any fusion function exists — which is the whole reason that ordering was mandated.
RRF reorders candidates; it cannot invent one. A gold chunk in neither arm's top 5 has nothing in
the fused list to displace anything with. The gate needs 30/40; the two arms between them supply

25. **Five questions short, and the shortfall is arithmetic, not a tuning problem.**

Consequence, and it is the phase's live question: **D-12 (a reranker over the top 20) or D-13 (the
honest close) applies NOW, before the step-4 tuning loop rather than after it.** 05-13 must not be
run in the expectation of finding the gate. The reranker is the only lever with the arithmetic to
work — 05-06 measured 13 of 40 already retrieved at depth 20 and merely mis-ranked, recall@20 0.900.

**The lexical arm works, and it is poorly aimed. Those are different findings and both are measured.**
LEX-04 passed 30/30 at rank 1 with strictly positive scores, so "`ts_rank_cd` returns a non-zero
value on this corpus" is now a licensed sentence. Measured on real questions the arm reaches
**8/40 alone**, scores **0.000 on all twenty `prilojenie-6` questions at depth 60**, and has
**conceptual recall@5 of exactly 0.000 (0 of 16)**. Its two genuine wins are `n02` and `n18` — and
`n18` is retrieved by nothing else in this system at any depth. Real complementarity, two questions wide.

Every one of `05-OVERLAP-AUDIT.md`'s six step-2 predictions is confirmed, including both named
questions; where they differ **the audit was the optimistic bound** (2 misses recovered, not 5).
`MILESTONES.md` § Known Gaps is now contradicted a second time, by a working arm rather than by an
overlap statistic.

Settled in 05-09: mechanism **`ts_rank_cd`** (MRR 0.1495 vs the trigram arm's 0.0036 — forty-fold,
not a noise tie); **`LEXICAL_TRUNCATION_N = 6`** by the declared MRR sweep, **margin one question
wide and labelled as noise**; **bitmask 33** on Phase 3's noise-tie precedent. The third arm failed
its own positive control and was dropped, and its extension and index were removed from the hosted
project — **hosted schema and migrations now agree**, closing 05-04's probe drift.

**The 05-10 hub warning — `#19` of MAP_Guidance_BG.pdf is a hub in BOTH arms — CAME TRUE, in a
worse form than predicted.** RRF did not merely compound `#19`; it promoted a different set of hubs
entirely. `#19` itself fell 7 → 5 top-5 slots while `#29` rose 0 → 6 and `#30` 0 → 5. An IDF-less
lexical arm made the measured hub-chunk failure worse, exactly as 05-09 said it could.

**USER DECISION, 2026-09-01, taken with the ceiling in full view: the phase runs as planned, with
reranker priority.** Plans 05-10 through 05-15 execute in their written order. Two directions bind:

1. **05-13 must NOT spend its budget searching for the gate through RRF tuning.** 0.625 < 0.750 is
   arithmetic, not a hypothesis. Its `m ≤ 5` budget goes to **D-12 — a reranker over the top 20**,
   which is the only lever with the arithmetic to work: 13 of 40 are already retrieved at depth 20
   and merely mis-ranked, recall@20 = 0.900. A tuning loop run in the expectation of finding the
   gate would spend the gate budget on an impossibility.

2. **RRF is still built, and 05-10 is not reduced.** FUSE-01…04 and the declared tiebreak at three
   ordering sites are owed regardless of the ceiling, and the lexical arm's two wins (`n02`, `n18`)
   are real — `n18` is retrieved by nothing else in this system at any depth. The ceiling bounds
   what fusion can achieve; it does not make it pointless.

`gate: fail — accept` (D-13) remains a legitimate terminal state per `05-SEARCH-SPACE.md` and was
explicitly kept on the table when this decision was taken — it is not being avoided, it is being
tested against the reranker first.

**KNOWN AND ACCEPTED: the deployed preview is broken, deliberately, until the phase decides what
ships.** Migration `0003` was pushed to the hosted Supabase project and it contains
`drop function ... public.match_chunks`. The deployed Vercel app runs pre-05-10 code that calls
exactly that function, and the local branch is ~60 commits ahead of `origin/master` — so the schema
moved and the code did not. **User decision, 2026-09-01: leave it. Do not push to restore it.**
Pushing now would either ship a measured regression (15/40 against 23/40) or pre-empt part of what
05-15 is supposed to decide. The restore path is known and cheap when it is wanted:
`search_chunks_hybrid` with an empty `p_query_terms` is byte-identical to pure vector search — proved
by 05-10's `zzzqqq` control — so disabling the lexical arm is a one-line change that returns exactly
23/40. **Nothing is to be pushed to `origin` without asking.**

**THE LEXICAL STORAGE EXISTS AND IS POPULATED — and that is the whole of what 05-07 established.**
`0002_lexical_columns.sql` is pushed: `chunks.content_norm` (text, NULLABLE, **no default** — NULL is
the "never normalised" signal), `chunks.content_tsv` **generated always as**
`to_tsvector('simple', coalesce(content_norm,''))` and provably not from raw `content`, a GIN index
over it, and a trigram GIN index over the same column so LEX-05's comparison is a query change
rather than a second backfill. `npm run lexical:backfill` normalised **138/138** eval-tenant chunks
and **144/144** default-tenant chunks, with every count **read back out of Postgres**.

**The check that matters, with its own negative control.** `--dry-run` before the write reported
**0 lexemes** on the largest chunk against a floor of 20; after the write the same check reports
**119**. A bare `content_tsv is not null` count passes on both sides of that write — a generated
column is never null — which is exactly the silent failure the phase exists to avoid.

**Retrieval is unchanged, proven on the identity key and not only on aggregates.** `identical: 3/3
runs, 20/20 questions`; `recall@5` **0.600** and **0.550** reproduce; `eval:compare` gives **b = 0,
c = 0**, p = 1.0000, every subgroup flat, hub histogram unmoved; and all 20 ordered 20-candidate
lists are byte-identical to `eval/baselines/base-p6.json`. The fingerprint gate was fired as a
**negative control first** and named exactly one drifted field — `nNormed`, 0 → 138 — which is itself
the evidence that nothing else about the corpus moved.

**THE SENTENCE THIS PHASE STILL MAY NOT WRITE: the lexical arm does not work.** Nothing queries
`content_tsv`, no `tsquery` has been built, and `ts_rank_cd` has never returned a non-zero value on
this corpus. **LEX-03 and LEX-04 prove that in 05-09**, against 05-06's measured expectation that 12
of the 17 misses have zero lexical purchase. Tenth instance of the primitives-then-observability
precedent.

**Two obligations 05-09 inherits.** (1) **Every `N` in the sweep needs `npm run lexical:backfill --
--all`** — the staleness predicate has one SQL arm (`content_norm is null`); a normaliser-version or
`N` change is a config-stamp comparison, and the corpus fingerprint will NOT catch a forgotten re-run
because `nNormed`'s *count* does not move, only its content. (2) **`pgroonga` still owes a
reconciling decision** — `pg_trgm` is now declared by `0002` and asserted by `db:verify`, but
`pgroonga` remains installed on the hosted project with no migration naming it, deliberately, because
nothing in `0002` uses it.

**Fingerprints have forked, by design.** The two frozen fixtures carry `4cc812b164cc…`; the four
baseline files keep the pre-normalisation `64a114fe…`, which is the correct record of the corpus they
were measured on. Every comparison against a committed baseline now needs
`--allow-fingerprint-mismatch`. Do not "fix" that by re-stamping the baselines.

**FUSE-05 is closed — the retrieval boundary is now a test, not a comment.** `tests/rag-boundary.test.mjs`
(247 lines, 7 offline tests) enforces exactly one call site for the retrieval RPC and exactly one
directory for direct `chunks` reads, with three anti-vacuity guards and four negative controls
observed failing. Three things later plans must carry:

- **05-10's rename is pre-covered.** The pattern already matches `search_chunks_hybrid`, so the
  rename needs no edit to the test — which is the point: a boundary test touched during a rename is
  a boundary test widened during a rename.

- **05-11's worklist is DONE and the assertion is written.** 05-10's rename cleared every one of the
  10 inventoried paths, and 05-11 added surface 2b: the superseded name appears in **zero** files
  under `lib/`, `app/`, `components/`. The file now tracks **five** surfaces in **8** tests. It is
  proved gone twice — from `pg_proc` by `retrieval:verify` A5, and from the TypeScript sources here —
  because the two catch opposite failures: A5 catches a resurrected function nothing calls, and this
  catches a caller naming a function that no longer exists, which fails at RUN TIME with PGRST202.

- **SCOPE-06 is a one-file change in Phase 6.** `listChunkHeadingPaths` (`lib/rag/store/chunks.ts`
  L366) is the second, non-retrieval chunks read, and this test proves it is the *only* one.

**THE STEP-2 GATE IS PASSED. Retrieval changes are unblocked** — the user approved (a), (b) and (c)
individually on 2026-09-01; the three answers are recorded verbatim in `05-06-SUMMARY.md`
§ Step-2 gate. Two facts from that plan govern how every later number in this phase is read:

1. **The baseline re-measured with the miss-set UNMOVED.** Same individual questions fail as in v1.0,
   every rank at or below 5 reproduces. `0.600` / `0.550` / **23/40 = 0.575** combined, `identical: 3/3`
   on both fixtures. There is no divergence to attribute and `05-BASELINE.md` says so rather than
   inventing an attribution.

2. **The falsification audit fired against this milestone's own premise, and it was accepted.**
   Verdict: *"The lexical arm is poorly aimed, and the milestone's premise is wrong for these
   questions."* 28 of 40 questions share no content term with their gold chunk; **12 of the 17 misses
   have zero lexical purchase.** `MILESTONES.md` § Known Gaps is **contradicted by measurement**;
   `PROJECT.md`'s conceptual-clustering account is **supported** (conceptual 62.5 % miss vs concrete
   29.2 %). **Neither statement may be softened later in the phase.**
   **The arithmetic the user accepted the phase on: a perfect lexical arm alone reaches 28/40 = 0.700
   and does not pass the gate.**

**Where the gate's +7 can actually come from: the reranker ceiling, not the lexical arm.** Combined
ceiling is **0.325** — 13 of 40 are already retrieved at depth 20 and merely ranked 6–20;
`@1 0.200 → @5 0.575 → @10 0.700 → @20 0.900`. The two documents' ceiling SHAPES differ and this is a
05-13 tuning input, not a footnote: `prilojenie-6` climbs 0.600 → 0.800 → 0.900, while НАП is nearly
flat to @10 (0.550 → 0.600) then jumps to 0.900. **A top-10 reranker recovers one question on НАП; a
top-20 one recovers seven.**

**For 05-13: watch `c`, not `b`.** RRF cannot promote a chunk the lexical arm never ranks, but it can
demote one the vector arm had correctly placed at 6–11.

**For 05-10: HARN-04 now has observed evidence, both halves.** `p6-18`'s chunks #29/#9 tie at
0.3111/0.3116 and swap positions 18/19 — `match_chunks` has no secondary sort and the declared
`RETRIEVAL_TIEBREAK` is applied at no SQL site; `Σ1/(k+rank)` makes exact ties routine at every
position. Separately, live query embeddings are **not** bit-reproducible: `p6-17` came back at
cosine 0.9914 from its frozen twin and reshuffled 14 of 20 positions, 32× the next largest delta. It
cost nothing this time; at a gate that turns on one question that is the draw, not a property.

`gate-runs.md` still has **zero data rows — `m = 0 of 5`.** The baseline does not count against the budget.

**v1.1 roadmap, written 2026-08-26.** Two phases, numbering continuing from v1.0.

- **Phase 5 — Hybrid Lexical + Vector Retrieval, on a Deterministic Instrument** (34 requirements:
  HARN-01…07, LEX-01…07, FUSE-01…09, REFUSE-01…04, EVAL-01…07). Gated at **recall@5 ≥ 0.75** on the
  frozen 40 questions, reported as `N/40` with `b`/`c` discordant pairs, a McNemar p-value and the count
  of configurations tried — never as a bare 0.750 — and **blocked additionally by a held-out set of ≥20
  new Bulgarian questions authored after implementation freeze and run exactly once.**

- **Phase 6 — Per-Client Document Scoping** (15 requirements: SCOPE-01…15). Closes with the Phase 5
  fixtures re-run, because shared documents compete for the same top-k slots.

**Phase 5 has a hard internal sequence and it is not a preference.** (1) harness → (2) **baseline
re-confirmed on the new instrument, which blocks every retrieval change** → (3) lexical arm measured
alone and past its positive control → (4) RRF fusion in SQL + refusal-signal measurement → (5) freeze,
then author the held-out set, then gate. A plan order that violates this makes the phase's own numbers
unreadable. `EVAL-02` (the declared configuration search space) is written at step 2, before any
retrieval code exists, so it cannot be retrofitted; `EVAL-03` cannot be an early task, because a
held-out set authored before freeze is not held out.

**Two roadmap decisions recorded rather than applied silently:**

1. **Phase count stayed at two.** Splitting the deterministic harness into its own phase was considered
   (34 requirements exceeds anything v1.0 carried, and a phase boundary enforces "instrument before
   change" harder than a plan boundary). It was **not** done, because the user decided this explicitly at
   milestone definition on 2026-08-25: *the harness is the first plan of Phase 5, not a separate phase.*
   The ordering a split would have protected lives in the Hard internal sequence instead.

2. **`SCOPE-14` (client_id by join vs denormalised onto `chunks`) is left open on purpose.**
   `research/STACK.md` and `research/ARCHITECTURE.md` reach opposite conclusions and both name the same
   decider: an `explain (analyze, buffers)` probe against a seeded multi-client fixture. The roadmap
   places that probe **before** the migration shape is committed and picks neither side. It is cheap
   enough to run during Phase 5 step 2.

**Wording constraint, load-bearing.** The mechanism is **"hybrid lexical + vector, fused with RRF."** The
extension that would provide true term-frequency-saturated ranking (`pg_search` / ParadeDB) is absent from
Supabase's build manifest and is not installable, so naming that algorithm in a plan, a commit message or
outreach copy promises what the platform cannot deliver. See REQUIREMENTS.md § Wording note.

**`REFUSE-04` has two passing outcomes, by design.** Gate 1 firing on real unanswerable questions without
calling the model, **or** `CHAT-04` recorded as honestly unmet with the measured distributions as evidence.
A success criterion that could only be met by the gate firing would silently delete the second half of the
requirement. Phase 3 closed `gate: fail — accept`; that precedent stands.

Everything platform-shaped — auth, RLS, session-derived `tenant_id`, persisted conversations, the
background worker — is **deferred until a real paying accountant has used the product.** This is a
deliberate inversion of the user's previous project's failure (built first, sold later), not an oversight.

**Business trigger, stated explicitly by the user:** the day Phase 6 deploys to production and passes
measurement, the outreach emails to accounting firms go out. The prospect list is already built; the
demo video and email copy proceed in parallel with the build.

**v1.0 RAG MVP — SHIPPED AND ARCHIVED 2026-08-24.** 4 phases, 26 plans, 67 tasks, 173 commits over 17 days.
39 / 41 v1 requirements complete.

- Milestone summary, known gaps and key decisions: `.planning/MILESTONES.md`
- Archived roadmap and requirements: `.planning/milestones/v1.0-ROADMAP.md`, `.planning/milestones/v1.0-REQUIREMENTS.md`
- Lessons carried forward: `.planning/RETROSPECTIVE.md`

Phase 4 closed on `gate: pass` (04-RESULTS.md §8) — the FIRST phase in this project to close on a pass;
Phase 3 closed `fail — accept`. All five criteria measured on the deployed preview, human UAT 15 pass /
0 blocking / 1 not reachable. **The pass is on the criteria as written: retrieval did not improve, and
was never this phase's gate.**

**Two requirements ship unmet and accepted** — `EMB-07` (Bulgarian recall@5 0.600 / 0.550 vs a gate of
0.8) and `CHAT-04` (refusal works 6/6, but via the model's own abstention marker, so the "never call the
model" clause is unmet). Both are carried into v1.1: `EMB-07` as `FUSE-09`, `CHAT-04` as `REFUSE-04`.

## Performance Metrics

**Velocity:**

- Total plans completed: 0
- Average duration: —
- Total execution time: —

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

**Recent Trend:**

- Last 5 plans: —
- Trend: —

*Updated after each plan completion*
| Phase 01 P01 | 4 | 3 tasks | 22 files |
| Phase 01 P02 | 35min | 3 tasks | 11 files |
| Phase 01 P03 | 25min | 3 tasks | 12 files |
| Phase 01 P04 | 65min | 3 tasks | 9 files |
| Phase 02 P01 | 11min | 3 tasks | 17 files |
| Phase 02 P03 | 8min | 2 tasks | 4 files |
| Phase 02 P02 | 14min | 3 tasks | 10 files |
| Phase 02 P04 | 30min | 3 tasks | 9 files |
| Phase 02 P05 | 105min | 3 tasks | 14 files |
| Phase 03 P01 | 14min | 3 tasks | 13 files |
| Phase 03 P02 | 28min | 3 tasks | 8 files |
| Phase 03 P04 | 41min | 2 tasks | 2 files |
| Phase 03 P05 | 45min | 3 tasks | 12 files |
| Phase 03 P06 | 95min | 2 tasks | 16 files |
| Phase 04 P01 | 5min | 3 tasks | 9 files |
| Phase 04 P03 | 7min | 2 tasks | 7 files |
| Phase 04 P04 | 5min | 2 tasks tasks | 6 files files |
| Phase 04 P05 | 8min | 3 tasks | 4 files |
| Phase 04 P06 | 10min | 3 tasks tasks | 5 files files |
| Phase 04 P07 | 6min | 3 tasks | 6 files |
| Phase 04 P08 | 13min | 3 tasks tasks | 5 files files |
| Phase 04 P10 | 16min | 2 tasks | 3 files |
| Phase 05 P01 | 13min | 3 tasks tasks | 54 files files |
| Phase 05 P02 | 12min | 3 tasks | 12 files |
| Phase 05 P03 | 27min | 3 tasks tasks | 7 files files |
| Phase 05 P04 | 9min | 2 tasks tasks | 6 files files |
| Phase 05 P05 | 75min | 2 tasks tasks | 8 files files |
| Phase 05 P08 | 25min | 2 tasks tasks | 1 file files |
| Phase 05 P07 | 15min | 3 tasks tasks | 13 files files |
| Phase 05 P10 | 40min | 3 tasks | 26 files |
| Phase 05 P12 | 300 | 3 tasks | 18 files |
| Phase 05 P11 | ~55min | 3 tasks | 6 files |
| Phase 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument P13 | ~6h active / 2 days wall | 3 tasks | 52 files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- [Roadmap]: The **full** `0001_init.sql` lands in Phase 1 — `documents`, `chunks` (nullable `embedding`), the HNSW index and `match_chunks`. HNSW builds on an empty table (unlike ivfflat), which is precisely what makes Phase 2 shippable with no embedding provider.
- [Roadmap]: Browser-direct signed-URL upload is a Phase 1 *structural* decision, not an optimisation — Vercel's 4.5 MB body cap is not configurable, and proxying works on a test PDF and fails mid-demo.
- [Roadmap]: Phase 3 owns the Bulgarian retrieval question as a hard exit gate (recall@5 >= 0.8) with no LLM in the loop, so a bad answer in Phase 4 is unambiguously a generation problem. — **⚠️ SECOND CLAUSE RETIRED 2026-08-20.** The gate ran and was NOT passed (0.500 vs 0.8), so the diagnostic guarantee never came into force: a wrong answer in Phase 4 may be a retrieval failure wearing a generation failure's clothes. The first clause held — the no-LLM boundary is intact, `grep -rni "anthropic|@ai-sdk|claude-sonnet" lib/ app/ components/` still returns nothing. See Blockers/Concerns and 03-RESULTS.md §8.
- [Roadmap]: Page attribution and heading path are captured in Phase 2 — retrofitting them means re-extracting and re-embedding every document.
- [Phase 01]: Kept the deprecated middleware.ts convention over Next 16's proxy.ts — the gate is verified working and plan acceptance criteria name the file; rename deferred to the Milestone 2 auth rewrite
- [Phase 01]: Password gate uses Web Crypto (crypto.subtle) not node:crypto, so one sessionToken() helper serves both the middleware runtime and the Node route handler
- [Phase 01]: Hardened the plan's login route sketch: an unset APP_PASSWORD now 500s instead of hashing the string 'undefined', and malformed bodies return the generic 401 instead of a zod error echoing input
- [Phase 01]: Pushed the migration with `supabase db push --db-url` instead of `link`/`--linked` — the CLI holds no access token, and --db-url authenticates with the connection string alone
- [Phase 01]: Replaced CLI typegen with scripts/gen-types.mjs calling @supabase/postgres-meta directly, because `supabase gen types` runs the generator in a Docker container even for a remote database
- [Phase 01]: Added db:verify --remote so the schema assertions could run without Docker — proves the live schema, explicitly NOT replay-from-zero
- [Phase 01]: slugifyFilename falls back to the 'document' stem unless the slug retains an ASCII letter — a bare emptiness check turns 'Ценоразпис 2026.pdf' into '2026.pdf', failing the plan's own DOC-07 assertion
- [Phase 01]: Browser uploads use a plain fetch PUT to the signed URL — verified at 6 MB against the hosted project; the uploadToSignedUrl fallback exists in the smoke script but was never taken
- [Phase 01]: tests/ts-resolve.mjs (node:module registerHooks) lets node --test import real .ts application source with extensionless imports, so unit tests no longer re-declare the code they test
- [Phase 01]: supabase-js select column lists must be single unbroken string literals — concatenation widens them to string and the row type collapses to GenericStringError
- [Phase 01]: Added lib/upload/putWithProgress.ts (XHR) because fetch cannot observe request-body progress — the plan mandated a Качване… {percent}% display and a fetch PUT in the same task, which is unimplementable
- [Phase 01]: Client components import @/lib/rag/config directly, never the @/lib/rag barrel — the barrel re-exports server-only modules and pulling it into a client bundle is a hard build error; types still come via import type, which is erased
- [Phase 01]: resolveMimeType falls back to an extension→mime lookup derived from ALLOWED_MIME_TYPES, because Windows reports an empty file.type for .md and sometimes .docx
- [Phase 01]: Phase 1's >4.5 MB browser upload was closed on automated evidence (6 MB production smoke) rather than a human test, at the user's explicit request — the byte path never touches Vercel at any size, so what remains unproven is only client-side memory/progress behaviour at size
- [Phase 02]: normalizeExtractedText also straightens U+201E/U+201A — the low-9 quotes are the OPENING forms in Bulgarian, so the research snippet left „12 март" asymmetric
- [Phase 02]: Abbreviation matching is case-folded and shared: endsWithAbbreviation is exported from sentences.ts and reused by dewrap.ts, so a PDF line wrapping after 'ул.' rejoins instead of splitting mid-sentence
- [Phase 02]: Removed EIK/DDS from BG_ABBREVIATIONS (acronyms that END a sentence, they merged two real ones) and added excl/incl to EN_ABBREVIATIONS
- [Phase 02]: EXT-04/EXT-06/CHUNK-01/CHUNK-03 left unchecked after plan 01 — the primitives exist but no document can reach failed and no chunk is written until plans 03/04
- [Phase 02]: chunkDocument never emits a chunk made only of carried overlap — the plan's packing loop would have published a verbatim copy of the previous chunk's tail as an independent row
- [Phase 02]: The D-11 hard window strips a trailing U+FFFD before snapping to whitespace: BPE cuts bytes and Cyrillic is 2 bytes/char, so a token-space cut would otherwise inject the exact mojibake D-14 exists to detect
- [Phase 02]: CHUNK-01/CHUNK-03/EXT-05 marked complete — measured on three real Bulgarian PDFs (prilojenie-6: 55 chunks, mean 446 tokens, 15 page spans, 2 open endings) against the research target of mean 442 / max 506
- [Phase 02]: extractPdf copies its Uint8Array before parsing — pdf.js transfers/detaches the caller's ArrayBuffer, so a second parse of the same bytes reported a valid PDF as corrupt
- [Phase 02]: PDFDocumentProxy has no destroy(); teardown is pdf.loadingTask.destroy(), matching unpdf's own withDocument
- [Phase 02]: gitignore fixed to tests/fixtures/* — git cannot re-include a file whose parent DIRECTORY is excluded, so the committed DOCX fixture was silently ignored
- [Phase 02]: EXT-01/02/03 marked complete after plan 02; EXT-05/EXT-06 left open until a chunk carries a page number and a document can reach failed (plans 03/04)
- [Phase 02]: replaceChunks reads its count back from the table (head:true count filtered by tenant+document) instead of trusting the payload length — delete and batched inserts share no transaction, so documents.chunk_count must be a database fact
- [Phase 02]: The claim sits OUTSIDE the try/catch that marks failed: a refused 409 must never overwrite the status of a run that is genuinely in flight
- [Phase 02]: Pitfall 7 is proven by processing a document BEFORE its bytes are uploaded — downloadObject fails, the row goes failed with a real message, and the retry after upload ends ready with errorMessage null
- [Phase 02]: FOUND-07/DOC-02/EXT-04/EXT-06/CHUNK-02 marked complete — all observable in npm run smoke:process: 15 pages, 43444 chars, 55 chunks, and a text-free PDF landing in failed with the Bulgarian no-text-layer copy
- [Phase 02]: Phase 2 EXIT GATE PASSED — a human read correct Bulgarian Cyrillic on Vercel preview dpl_D4XxyN1LR9RU2y9ieoe73MbjErx6 (15 pages, 43444 chars, 55 chunks, 0 broken characters), matching the local smoke run exactly
- [Phase 02]: The Vercel project is now connected to the GitHub repo — pushing a branch is what produces a preview deployment; before this, Phase 1's deploy went out by another route
- [Phase 02]: git config --local user.email = n75581408@gmail.com — Vercel SILENTLY skips builds whose commit author email is not on the connected GitHub account (no error, no failed deploy); user.name and the global config are untouched
- [Phase 02]: The empty-page count is re-derived from chunk rows by expanding each CLOSED [pageFrom,pageTo] range to every covered integer — an endpoint-only union reports a page swallowed inside a spanning chunk as empty; the exact list is logged by [PROCESS] and never persisted
- [Phase 03]: The user deferred both Task 3 prerequisite documents (отлагам 3 и 4) — Success Criterion 3 (cross-lingual, LANG-03) and the D-19b second gate run are explicitly OPEN, not met; plan 03-05 is the deadline
- [Phase 03]: EMB-01/EMB-03 left Pending after plan 03-01 — it builds the embedding primitives but writes no vector to any row; nothing is observable until 03-02's write-back, matching the EXT-04/CHUNK-01 precedent from phase 2
- [Phase 03]: embedTexts maps results by the API's own item.index into a pre-sized array, never by array position — a positional pairing hands every chunk a foreign vector silently, which reads exactly like 'the model is bad at Bulgarian' at the exit gate
- [Phase 03]: EMBEDDING is a new error code (502) not a reuse of EXTRACTION (422) — 422 tells the user their file is unreadable when the real fault is that OpenAI is down
- [Phase 03]: MIN_SIMILARITY ships at placeholder 0.0 for plan 03-06 to overwrite — text-embedding-3-* similarities run at roughly HALF of ada-002's, so pre-2024 advice (0.7-0.8) is wrong by 2x and would refuse everything
- [Phase 03]: EMB-01/EMB-02/EMB-03 marked COMPLETE — unlike 03-01 every claim is a Postgres measurement: vector_dims min=max=1536 on 55/55 chunks, column type vector(1536), chunks_embedding_hnsw_idx USING hnsw (embedding vector_cosine_ops) m=16 ef_construction=64
- [Phase 03]: embedding_model/embedding_dims are written EXPLICITLY on every vector write, never defaulted — the schema defaults actively lie, claiming text-embedding-3-small on 55 rows that had no vector, which is why the D-02 staleness predicate needs its embedding-is-null arm
- [Phase 03]: The vector write-back is a per-row UPDATE at concurrency 8, deliberately NOT a bulk insert-on-conflict (reworded from the plan's 'upsert' so the plan's own grep acceptance criterion is mechanically true) — PostgREST builds the full INSERT tuple before conflict resolution and chunks has NOT NULL columns without defaults
- [Phase 03]: The hosted database was found EMPTY (0 documents, 0 chunks, 0 storage objects) — 03-01's claim that prilojenie-6 was 'already in the database' was false, because smoke-process.mjs deletes every document it creates at step 7. Corpus rebuilt through the real pipeline from tests/fixtures/prilojenie-6.pdf; the seeding script was scratchpad-only and not committed
- [Phase 03]: EMB-05/EMB-06 marked COMPLETE — POST /api/search returned 3 ranked Bulgarian results through the real middleware gate, and `grep -rni "anthropic|@ai-sdk|claude-sonnet" lib/ app/ components/` returns nothing repository-wide, so the Phase 3/Phase 4 boundary holds by measurement
- [Phase 03]: First Bulgarian similarity data in the project's history — a monolingual BG question against prilojenie-6 tops out at ~0.60 with a 0.55-0.60 top-5 band. The pre-2024 blog thresholds (0.7-0.8) would refuse EVERY result, confirming config.ts's warning empirically. Not yet evidence about Bulgarian: one document, one genre, one language
- [Phase 03]: The similarity number is produced exclusively in SQL — no file under lib/rag/retrieve/ contains distance math, so the "higher is better" sign can only be inverted in one line of 0001_init.sql
- [Phase 03]: heading_path is joined in TypeScript from a second tenant-filtered read, NOT added to match_chunks' RETURNS TABLE — changing that shape would ripple into MatchChunksResult which Phase 4 consumes, and Phase 3 adds no migration
- [Phase 03]: Cross-lingual retrieval was deliberately NOT attempted in 03-03 — sample-en.md yields exactly one chunk, so any number measured against it is arithmetically guaranteed and would be a misleading data point rather than weak evidence
- [Phase 03]: Two plans in a row shipped docblocks that defeated their own grep acceptance criteria (03-02's "upsert", 03-03's "1 - (" and "(CLAUDE.md)" under grep -i) — prescribed prose describing a rule keeps tripping the grep enforcing it; reworded, meaning preserved
- [Phase 03]: retrieval:verify needed `enable_sort = off` in addition to the plan's `enable_seqscan = off` — at 55 rows the planner escaped to a Bitmap Index Scan on chunks_tenant_idx plus a top-N sort and still ignored the vector index. Not a weakened assertion: a negative control through <-> and <#> confirms a vector_cosine_ops index cannot serve them and does not appear in those plans
- [Phase 03]: D-24 closed by human audit — the user read the query plan in the Supabase SQL Editor and reported `Index Scan using chunks_embedding_hnsw_idx on chunks c`. The auto_explain path (needed to see the plan INSIDE match_chunks, which has SET clauses and can never be inlined) was not reported as tried; whether Phase 4 can profile the RPC from the inside is therefore unknown
- [Phase 03]: Plan 03-03's executor died silently after writing its SUMMARY and before its documentation commit — the orchestrator closed it out via the GSD spot-check fallback (SUMMARY present with Self-Check PASSED, all three task commits in git log)
- [Phase 03]: The backfill was tested by deliberately reconstructing the Phase-2 state (embedding=NULL with model/dims left at their misleading defaults) because Task 2's inline embedding meant a fresh seed already had vectors — and the D-21 model swap was then actually executed, not just documented: 3 rows relabelled to ada-002, predicate found exactly 3, backfill re-embedded and restored the label
- [Phase 03]: EMB-04 marked COMPLETE — hnsw.ef_search=100 is read as an exact entry of pg_proc.proconfig on the live project, which is table-size independent and independent of any query plan, so it cannot be satisfied by accident the way a plan-shaped assertion can. The companion search_path assertion is what keeps it usable: setting search_path='' (the Supabase advisor's suggested fix) would break the <=> operator outright
- [Phase 03]: D-18 gate: the user approved all 20 Bulgarian questions with ZERO rewrites, but gave a specific retrieval-robustness defence of p6-19 (kept colloquial because a client may write ungrammatically). Both facts must travel to 03-06 — zero rewrites is a materially weaker gate than a human rewording drafts, AND a specific technical defence of one question is not what a rubber stamp produces
- [Phase 03]: Only ONE cross-lingual direction was ever blocked, not both as the plan assumed — EN->BG needs an English QUESTION and a Bulgarian DOCUMENT, and the Bulgarian document existed, so those 10 pairs were written before the English document ever arrived. Same reasoning made eval-unanswerable-en.json writable: it asserts nothing is returned, which needs a haystack, not an English corpus to hit
- [Phase 03]: eval-crosslingual-bg-en.json carries 4 pairs, not the plan's 10 — the supplied English document is a 6-page Jotform template yielding 5 chunks, chunk 4 is an advert the user excluded, and the D-09 overlap duplicates each chunk's tail into the next so 'acceptable use', 'fees' and 'termination' each span two chunks and cannot be uniquely targeted. Padding to 5 would have added an ambiguous question, which is noise not a data point
- [Phase 03]: document_title was removed from BOTH cross-lingual fixtures — scoping a cross-lingual fixture to a document pre-answers the question it is asking. Unscoped, a target must outrank all 59 other chunks across both languages, which is what separates this from the rejected sample-en.md case where a single candidate made rank 1 arithmetic. What is weak about BG->EN is the SAMPLE SIZE, not the mechanism
- [Phase 03]: eval-retrieval.mjs refusals throw and set process.exitCode instead of calling process.exit() — on Node 24/Windows, exiting while a Supabase keep-alive socket is mid-close aborts libuv and the shell saw 127, not 1. Plan 03-06 reads that exit code, and an unrecognised 127 could be misread as a recall failure and trigger a needless D-21 model swap. Measured 127 -> 1
- [Phase 03]: Added --preflight-only to eval:retrieval so a fixture can be validated without scoring it — D-18 says a run before the user's review does not count, and the runner had no way to honour that except self-restraint. An eval fixture is keyed on content_hash and never on chunks.id, because replaceChunks re-inserts fresh uuids on every reprocess and the D-21 swap triggers exactly that
- [Phase 03]: D-19b is DEAD for Phase 3 — the niche Bulgarian accounting document was deferred a SECOND time (отлагам засега). Phase 3 will close with its recall number measured on one genre in one language (parliamentary legal prose) plus a 5-chunk English template. Whether the number holds across genres, which is what D-19 existed to learn, stays unknown
- [Phase 03]: A paraphrased BG question scored top-1 similarity 0.2754 in a runner smoke test, against the ~0.60 plan 03-03 measured — but 03-03's question reused срок/плащане/договор verbatim from the corpus and every fixture question deliberately does not. If the anti-leakage rule is what drove 0.60 -> 0.28 the exit gate is far harder than 03-03 implied, and that is the rule working, not a defect. One data point; no fixture was scored
- [Phase 03]: EMB-07 left PENDING on purpose after 03-05 — its first clause (a ~20-question Bulgarian eval set exists) is satisfied and committed, but its second clause (retrieval measurably passes it) is untouched because nothing has been scored. LANG-03 likewise has fixtures in both directions and a verdict in neither. Plan 03-06 owns both
- [Phase 03]: EXIT GATE 03-06: gate: fail — accept. recall@5 = 0.500 vs a gate of 0.8 on 20 reviewed Bulgarian questions. Phase 3 closes on a RECORDED FAILURE; the gate was NOT weakened to 0.7. Levers (smaller chunks, hybrid BM25+vector, query rewriting, reranker) deferred to Milestone 2 as a deliberate scope decision
- [Phase 03]: The D-21 swap was EXECUTED, not recommended, then REVERTED: -large scored 0.500 on the BG gate vs -small's 0.600 while winning EN->BG 0.600->0.900. At n=20/n=10 both differences are noise, and when differences are noise the cheaper model wins (-large costs 6.5x). Round trip -small -> -large -> -small cost ZERO migrations, proving the dimensions:1536 escape hatch in both directions
- [Phase 03]: Bulgarian answerable/unanswerable similarity populations are INVERTED on BOTH models (unanswerable median 0.3862 vs answerable 0.3413 on -small) — CHAT-04's refusal gate cannot be a similarity threshold for Bulgarian at ANY value. Hard input to Phase 4's design
- [Phase 03]: MIN_SIMILARITY = 0.16, recalibrated on -small after the revert. All four separators OVERLAPPED so the D-15 midpoint branch was unreachable; the strict D-14 rule gives 0.1921 but was NOT used because a correct chunk was retrieved at 0.1665 and 0.1921 would refuse it. Flagged as a judgement call, not applied silently
- [Phase 03]: BG->EN retrieval is 0.000 on both models — zero English chunks across 95 unscoped top-5 slots from Bulgarian questions. Not a sample-size artifact. LANG-03 marked Complete on its LITERAL wording ('is measured, and the result is documented'), with an inline REQUIREMENTS.md warning that this does NOT mean cross-lingual retrieval works. EMB-07 left NOT MET
- [Phase 03]: The premise 'a bad answer in Phase 4 is unambiguously a generation problem' is RETIRED — it depended on passing a gate that was not passed. If a real user paraphrases, retrieval hands generation the wrong context and the model answers confidently from it
- [Phase 03]: Lexical overlap is the strongest measured predictor of retrieval success — stronger than the embedding model and stronger than whether the question has an answer. Lexically-overlapping questions score 0.5988/0.6341; the 20 paraphrased fixture questions max at 0.4758, median 0.3413. Whether real accountants phrase lexically or semantically is unmeasured and decides whether 0.500 or 0.6341 describes production
- [Phase 04]: AI SDK pinned at ai@7.0.73 / @ai-sdk/anthropic@4.0.40 / @ai-sdk/react@4.0.76, NOT CLAUDE.md's 7.0.56/4.0.34/4.0.59 — @ai-sdk/react declares ai@7.0.73 as an EXACT dependency, so the lower pin would have put two copies of ai in the tree (the documented cause of duplicate-provider type errors). CLAUDE.md was corrected to match the install, in both its Supporting Libraries and Version Compatibility tables
- [Phase 04]: CHAT_MAX_HISTORY_MESSAGES is a message COUNT (20), deliberately not a token budget — the generation model's tokenizer is not cl100k_base, so a js-tiktoken budget would not be the cap it claims to be. CHAT_MAX_OUTPUT_TOKENS = 2000 exists because the provider otherwise defaults max_tokens to the 128k model ceiling, removing the only hard spend ceiling on the route
- [Phase 04]: D-03 and D-04 held under implementation: MIN_SIMILARITY stays 0.16 with no CHAT_MIN_SIMILARITY, and SEARCH_DEFAULT_TOP_K = 8 is reused with no chat-specific top-k. GENERATION is its own 502, not a reuse of EMBEDDING — reusing it would tell the operator their vectors are broken when the generation provider is down
- [Phase 04]: The Phase 3/4 boundary check MUST now be run case-SENSITIVE (grep -rn), never grep -rni. As of 04-01 the -i form matches three lines by design — two English prose comments and the UI-contract-verbatim Bulgarian string naming ANTHROPIC_API_KEY (mirroring embeddingKeyMissing, which names OPENAI_API_KEY the same way). The -i form can never be clean again; the -rn form still exits 1 and is the one that tests for import specifiers rather than prose
- [Phase 04]: Third occurrence of the project's recurring pattern: prescribed prose defeating the grep enforcing it. Both the plan's globals.css comment (contained the literal next/font) and its config.ts comment (named the model's API id) broke the plan's own acceptance criteria. Both reworded, meaning preserved, greps never weakened
- [Phase 04]: app/globals.css went from one line and zero tokens to a Tailwind v4 @theme block — --color-accent #1d4ed8 and --color-destructive #dc2626 pinned as exact hex rather than reached for as blue-700/red-600, because v4's OKLCH-retuned ramps do not round-trip to the v3 hexes. Verified by a clean production build, which is what proves the block parses
- [Phase 04]: CHAT-02 and CHAT-04 left PENDING after plan 04-01 despite being its frontmatter requirements — 04-01 installs the streaming SDK and declares CHAT_ABSTENTION_MARKER but imports neither and builds neither gate, so nothing streams and nothing refuses. Matches the EXT-04/CHUNK-01 (phase 2 plan 01) and EMB-01/EMB-03 (phase 3 plan 01) precedent: primitives declared, requirement unchecked until a call site exists
- [Phase 04]: The dashboard layout now owns HEIGHT only — h-[100dvh] flex-col with an unpadded, unconstrained main. Width, padding and scrolling moved DOWN into each page (h-full overflow-y-auto + mx-auto max-w-4xl px-6 py-8). Any new (dashboard) page that omits its own wrapper renders full-bleed; /chat omits it deliberately (max-w-3xl per the UI contract)
- [Phase 04]: The header lives in exactly one file, components/shell/AppHeader.tsx (server component) — the UI contract's fallback of a sibling route group with a duplicated header and a magic h-[calc(100dvh-57px)] was NOT taken; grep for 57px returns nothing repository-wide
- [Phase 04]: Plan 04-03 hit the prescribed-docblock-defeats-its-own-grep trap TWICE more (layout.tsx spelling out h-screen/100vh, format-pages.ts spelling out the rag barrel path) — instances three and four in this project. Both reworded, meaning preserved. This is now a planning-time smell, not an execution surprise
- [Phase 04]: CHAT-01 left Pending after 04-03 despite being in the plan's requirements frontmatter — the plan ships no chat UI and /chat returns 404 (observed). Same precedent as EXT-04/CHUNK-01 in phase 2 and EMB-01/EMB-03 in phase 3: primitives land in one plan, the requirement closes where it becomes observable
- [Phase 04]: /search?q= verified END TO END against a running dev server through the real middleware password gate, not inferred from source: q=тест renders тест in the textarea with counter 4 / 1000, and a 1500-char q is clamped to exactly 1000 by the SEARCH_MAX_QUERY_CHARS slice (maxLength does not clamp an initial value)
- [Phase 04]: Citation carries NO retrieval-score field, enforced by the TYPE not by discipline — and the test asserts `'similarity' in c === false` rather than `=== undefined`, because a `{ ...chunk }` spread would pass the weaker check. REQUIREMENTS bans numeric confidence, and the scores are not comparable across question languages (BG 0.30-0.49, EN 0.11-0.33), so one displayed number would mean two things
- [Phase 04]: extractCitedOrdinals deliberately does NOT skip code fences — that is the render-time rehype plugin's job after markdown parsing, and applying it here would mislabel an ordinal that is legitimately cited elsewhere in the same answer as „не е цитиран"
- [Phase 04]: lib/rag/chat/marker.ts imports NOTHING at all — not the streaming SDK, not config. The marker arrives as a parameter, which keeps config.ts its single owner and lets the test drive a short synthetic marker to prove the machine rather than a tuned constant
- [Phase 04]: SIXTH occurrence of the prescribed-docblock-defeats-its-own-grep trap — 04-04's marker.ts docblock carried the word its own `grep -rn "similarity" lib/rag/chat/` verification forbids; types.ts had the same defect and was pre-empted at authoring time. Both reworded to "score populations"/"retrieval-score field", measured numbers and reasoning preserved, greps never weakened. This is now a planning-time smell: when a plan prescribes BOTH a docblock and a grep forbidding a word, the docblock is what gets it wrong
- [Phase 04]: CHAT-03/CHAT-04 left PENDING after 04-04 despite being its frontmatter requirements — the plan builds Gate 2's decision logic and the ordinal map, but no answer exists, nothing renders a citation, and the "does not call Claude at all" clause belongs to Gate 1 in a different plan. Fifth instance of the precedent (EXT-04/CHUNK-01, EMB-01/EMB-03, CHAT-02/CHAT-04 after 04-01, CHAT-01 after 04-03)
- [Phase 04]: Gate 2's MECHANISM is now proven offline (30 assertions, no key, no network) but whether claude-sonnet-5 actually emits the marker when it should is untested and untestable until a plan calls the provider. That measurement is the most important thing left in phase 4: at recall@5 0.500 with inverted BG score populations, a model that answers from the wrong chunk instead of abstaining produces a confident, fluent, well-cited WRONG answer
- [Phase 04]: The four dependency-free chat components ship UNWIRED — /chat still 404s, so CHAT-01 and CHAT-04 stay Pending after 04-05. Fourth instance of the project's primitives-then-observability precedent (EXT-04/CHUNK-01, EMB-01/EMB-03, CHAT-02/CHAT-04 after 04-01)
- [Phase 04]: StageIndicator.tsx contains the string 'accent' ZERO times — it has no interactive element, so no focus ring, and the neutrality rule is enforced by absence rather than by a comment a later edit could ignore. The plan's own prescribed sentence ('never accent and never blue') would have broken the plan's own grep
- [Phase 04]: Sixth occurrence of prescribed-prose-defeats-its-own-grep, and the second where the plan warned in advance: StageIndicator (accent/blue), RefusalCard (destructive/red-/role=alert) and the exact message-key LINE COUNTS in RefusalCard (4) and ChatEmptyState (6) all forced rewording. Meaning preserved, no grep weakened
- [Phase 04]: The composer's text value is LIFTED to ChatPanel, not held locally — @ai-sdk/react@4's useChat has no input/handleInputChange (a removed pre-v5 API) and the ChatEmptyState example chips must be able to fill the box
- [Phase 04]: 'Centred in the transcript area' implemented as the transcript column being mx-auto with the empty-state content left-aligned — the UI contract's own chip container carries no justify-center/items-center, so visual centring was never specified. Flagged as a reversible judgement call
- [Phase 04]: The model is handed ORDINALS ONLY and the test proves it with a uuid-shaped REGEX over render(), not a comparison against the two fixture uuids — chunks.id still travels to the client via Citation.chunkId, it just never enters the prompt
- [Phase 04]: sanitize() strips the two CLOSING tokens and deliberately NOT the opening ones — only a closer can terminate a container, and the plan's suggested 'exactly one <document_excerpts> pair' assertion over-specified the contract its own <behavior> bullet states (exactly one closer). Implementation kept as prescribed; the test asserts the real property plus the structural fact that the opening tag is line 1 and unique
- [Phase 04]: SEVENTH occurrence of prescribed-prose-defeats-its-own-grep: 04-06's rule-3 text ('Every sentence that states a fact...') broke the plan's own lowercase case-sensitive grep. Reworded to 'End every sentence that states a fact...', meaning identical, grep never weakened
- [Phase 04]: CHAT-06/CHAT-07/LANG-01/LANG-04 left PENDING after 04-06 despite being its frontmatter requirements — nothing calls buildRagPrompt(), so no prompt is assembled, no document text reaches a model and no answer is written in any language. Sixth instance of the primitives-then-observability precedent
- [Phase 04]: The deviation from Anthropic's tool-result guidance for untrusted content now lives in lib/rag/prompt/context.ts's docblock with the escalation path named, not only in the plan — so it survives independently of the planning documents
- [Phase 04]: The rehype marker test drives the REAL unified pipeline (unified + remark-parse + remark-gfm + remark-rehype) rather than the plan's hand-built-hast fallback — those four resolve as transitive deps of react-markdown@10 while rehype-stringify does NOT, so the markdown is genuinely parsed and the pre>code / inline-code nestings under test are the exact ones react-markdown hands the plugin at runtime; assertions are on node structure instead of a serialised HTML string
- [Phase 04]: AnswerBody imports detectLanguage from @/lib/rag/text/language directly — a THIRD module added to the client-direct-import convention alongside config and messages. Safe by the same test: language.ts imports only ../config and neither carries a server-only guard. The clean production build is what proves it, since a server-only module in a client bundle is a hard build error
- [Phase 04]: The citation chip is a container div holding TWO SIBLING buttons, not the contract's literal shape — a clickable chip body containing an expansion button is a nested button (invalid HTML), and the alternative container-with-onClick is banned outright by the phase accessibility contract. Body button carries rows 1-2 and onToggleActive; toggle button carries row 3 and onToggleExpanded
- [Phase 04]: The unmatched-ordinal hallucination guard lives in the rehype plugin, never in a branch inside CitationMarker — the component is only ever mounted for an ordinal that HAS a matching citation, so the guard cannot be defeated by styling. Proven by execution: validOrdinals [1,2] against 'Няма клауза за [9] предсрочно прекратяване [17].' yields zero marker elements and a byte-identical paragraph
- [Phase 04]: CHAT-02 and CHAT-03 left PENDING after 04-07 despite being its frontmatter requirements — the six files render an answer and its evidence but nothing produces either: no /api/chat route handler, no useChat, no /chat route, no MessageTurn mounting them. Sixth instance of the primitives-then-observability precedent (EXT-04/CHUNK-01, EMB-01/EMB-03, CHAT-02/CHAT-04 after 04-01, CHAT-01 after 04-03, CHAT-03/CHAT-04 after 04-04, CHAT-01/CHAT-04 after 04-05)
- [Phase 04]: Occurrences EIGHT through TWELVE of prescribed-prose-defeats-its-own-grep, all five in plan 04-07: the AnswerBody docblock's rehype-raw, aria-live and href; CitationChip's line-clamp; SourcesPanel's score word. Every one was a rule the plan mandated in prose AND forbade by grep in the same task. All reworded with meaning and measured numbers preserved; no grep weakened. The pattern is now the single most reliable defect in this project's plans
- [Phase 04]: The plan's repo-wide verification 'grep -rn rehype-raw . returns nothing' is unsatisfiable by construction — the string lives in 04-07-PLAN.md and 04-UI-SPEC.md, both committed, plus node_modules. Verified as intended with git grep over lib app components package.json package-lock.json, which returns nothing: the dependency is not installed and no source file references it
- [Phase 04]: The ANTHROPIC_API_KEY pre-flight sits BELOW Gate 1, not above it as plan 04-08 prescribed — a refusal that provably never contacts the generation provider must not require that provider's credential, and the plan's order made Success Criterion 4 untestable without a key. Proven live with no key in the environment: 200 + x-cognexa-generation: skipped, body start/data-refusal{no-match}/finish, server log [CHAT] gate=no-match lang=bg
- [Phase 04]: POST /api/chat rejects role:'system' in the request body (the plan allowed it) — convertToModelMessages faithfully converts a client-supplied system message into a real one, so any caller past the password gate could install instructions alongside the grounding rules, handing D-02 and D-24 to the attacker. Verified: a system-role body returns 400
- [Phase 04]: pumpWithAbstentionGate takes a structural { stream: AsyncIterable<TextStreamPart<TOOLS>> } parameter because StreamTextResult takes THREE type parameters in ai@7.0.73 and the runtime-context one is not re-exported from the package. Nothing was widened to any; the writer stays typed with ChatMessage. APICallError/LoadAPIKeyError likewise come from 'ai' rather than @ai-sdk/provider, which is a hoisted transitive install and not a declared dependency — identity-checked as the SAME class objects
- [Phase 04]: Occurrences THIRTEEN to FIFTEEN of prescribed-text-defeats-its-own-grep, and #15 is the first where prescribed CODE does it: 'topK: SEARCH_DEFAULT_TOP_K' is required by one 04-08 criterion and forbidden by another (grep -qE temperature|topP|topK). The code was kept and the grep re-expressed at EQUAL strength — no temperature/topP anywhere, and exactly ONE topK occurrence, on the retrieval call 68 lines above streamText(). #13 and #14 were docblocks and were reworded with meaning preserved
- [Phase 04]: CHAT-01/02/04/05 left PENDING after 04-08 despite being its frontmatter requirements — no /chat page, no client consumes the route, and everything downstream of streamText is untestable without ANTHROPIC_API_KEY. Gate 1's server half IS proven live; Gate 2's mechanism is proven offline but its TRIGGER (does claude-sonnet-5 emit the marker when it should) remains the single most important untested thing in the phase. Seventh instance of the primitives-then-observability precedent
- [Phase 04]: MEASURED AND NEW: gate 1 fires 0/6 on REAL unanswerable questions in BOTH languages, not only Bulgarian — all three EN questions also cleared MIN_SIMILARITY = 0.16 and reached the model. Phase 3 predicted this only for bg (inverted populations); English was expected to separate. So gate 2 is the only refusal net for the ENTIRE corpus, and Success Criterion 4's 'Claude is never called at all' describes a branch that provably works but that no real question currently takes. Do NOT fix this by raising MIN_SIMILARITY: 0.16 was already chosen below the strict D-14 value (0.1921) because a correct chunk was retrieved at 0.1665
- [Phase 04]: chat:refusal carries a GATE-1 CONTROL PROBE (one question re-sent scoped to a document id in no corpus) because the 'skipped' header assertion is conditional on gate 1 firing and gate 1 fires 0/6 — without the control the script would report a clean sheet while the mechanism carrying Success Criterion 4 was dead. It passed live and keyless: 200 + x-cognexa-generation: skipped. Same non-vacuity discipline as 04-08's llm-boundary test
- [Phase 04]: Both 04-10 scripts carry a permanent --self-test that drives the REAL classifier/parser over recorded SSE frames, replacing the plan's prescribed negative control (temporarily swap in an answerable question), which needs a live generation and therefore a key that does not exist. Proven offline with no model: ttftMs=307 vs firstByteMs=1 on the same stream, a text-delta split across two network chunks is still caught and timed at the SECOND chunk, and a token-less stream yields null rather than a substitute number. NO real TTFT has been measured
- [Phase 04]: CHAT-02/CHAT-04 left PENDING after 04-10 despite being its frontmatter requirements — the plan builds the two measuring instruments and proves them correct offline, but zero tokens have ever been produced and 0/6 real unanswerable questions reach a gate that can fire without the model. EIGHTH instance of the primitives-then-observability precedent
- [Quick 260822-rk7]: The previous generation vendor was REMOVED ENTIRELY — not switched, not flagged — and answers now generate on OpenAI `gpt-5.4-mini` via `@ai-sdk/openai`. Chosen on a measured probe over three candidates against the real prompt and real retrieved chunks (18/18 abstention markers at position 0, 0/14 false refusals, 688 ms median TTFT), all of it LOCAL and none of it from the deployed URL. `gpt-4o` was withdrawn on evidence: `gpt-5` is newer AND cheaper ($0.0113 vs $0.0175/question). **PROVENANCE CORRECTED — see the gap-closure entries below: that probe measured with `reasoningEffort` OMITTED, not with the value this entry's plan shipped**
- [Quick 260822-rk7]: F-1 — `@ai-sdk/openai` is pinned at EXACTLY `4.0.45`, not the `latest` `4.0.46`. 4.0.46 pins `@ai-sdk/provider-utils@5.0.29` while `ai@7.0.73` pins `5.0.28`, both EXACT, so one caret forces a second nested copy into the tree. Same class of trap 04-01 hit with `@ai-sdk/react`. Asserted on the real install, not trusted: `npm ls` shows ONE version of each provider package with every nested entry `deduped`
- [Quick 260822-rk7]: F-2 — the call site is `openai.chat('gpt-5.4-mini')`, deliberately NOT the bare `openai(...)` callable. The callable resolves to the Responses API, which types `reasoningEffort` as a loose `string | null`, so a typo in the ONE setting holding the sub-2s latency would compile and silently restore the default effort; the chat surface types it as a literal union containing `'minimal'`, making that typo a build error. Confirmed against the installed `.d.ts` (chat: `"none" | "minimal" | ... | "max"`, responses: `string | null`). The Responses API also stores responses server-side by default, and these prompts carry customer document excerpts. **OVER-CLAIMED — see the gap-closure entries below: that union is family-wide, not per-model, so it catches a MISSPELLING and nothing else; `'minimal'` is in the union and is rejected by this model at runtime**
- [Quick 260822-rk7]: ONE vendor and ONE credential now serve BOTH generation and embeddings (`OPENAI_API_KEY`). Consequences: the 04-02 credential checkpoint is satisfied without the key ever arriving; `chat:preflight` check 1 now passes for free on any machine that could already embed, and says so in its own output rather than only in a comment; the two 502 error codes (EMBEDDING vs GENERATION) are the only thing left separating "retrieval is broken" from "generation is broken", so `chat:refusal` no longer detects a missing generation key by the env-var name but by the Bulgarian copy that distinguishes them; and `tests/llm-boundary.test.mjs` had to be re-specified, because a single import-specifier pattern could only be made vacuous or falsely-failing once the vendors merged. It now tracks TWO patterns that share a vendor and must never share a directory, and adds a crossing assertion that could not have existed before — the separation used to be held up by the billing account, and is now held up by the test
- [Quick 260822-rk7 gap-closure]: The route shipped `reasoningEffort: 'minimal'`, which `gpt-5.4-mini` rejects with a 400 (`"Unsupported value ... Supported values are: 'none', 'low', 'medium', 'high', and 'xhigh'"`) on EVERY call — so for one plan the product could not answer a single question in either language, and `npm run typecheck`, 171 passing tests, `npm run build`, both acceptance greps and both offline `--self-test` paths ALL stayed green, because not one of them makes a network call. The shipped value is now `'none'`: probed live with no fallback, it returns 200 with zero reasoning tokens, it is the documented no-reasoning value, and it is the honest expression of the intent the removed vendor's thinking-disabled setting used to carry. `'low'` also returns zero reasoning tokens today but does not state that intent. **The lesson is not "pick a different string": a value can typecheck against a family-wide union and be rejected by one model in that family, and only a live call can tell you.**
- [Quick 260822-rk7 gap-closure]: HONESTY CORRECTION, and the error was in the measuring instrument. The Gate 0 probe requested `reasoningEffort: 'minimal'` and, on ANY error, silently retried the same request with the parameter OMITTED, logging nothing about which path it took. Since `'minimal'` 400s on these models, **every number in the Gate 0 table was measured with the parameter OMITTED** — the table was never a measurement of `'minimal'`, and stating that it was is now false wherever it appears. STILL VALID: the abstention behaviour and latency (marker at position 0 18/18, bg 9/9 and en 9/9; false refusals 0/14; 688 ms median TTFT), because omitted and `'none'` both yield zero reasoning tokens. NOT VALID: any sentence claiming `'minimal'` was accepted, supported, or the setting under which the table was taken. A probe that hides which request it actually sent produces numbers describing a configuration nobody chose — any future probe logs its effective parameters or it is not evidence
- [Quick 260822-rk7 gap-closure]: FIRST REAL END-TO-END EVIDENCE THAT THE PRODUCT ANSWERS. Run live 2026-08-22 against a local dev server with the real key and the real corpus: `npm run chat:refusal` → 6/6 known-unanswerable questions refused, ALL via gate 2 (bg 3/3, en 3/3), gate-1 control PASS; `npm run chat:ttft` → 9 measured runs after the discarded warm-up, median TTFT **811 ms**, p90 and max 1775 ms, 9/9 answered with 0 false refusals; and two answerable probes (bg and en) streamed real cited prose, 8 citations each, no error frame. **Gate 2's TRIGGER is therefore no longer untested** — it fired 6/6 on the real corpus, which was the single most important untested thing in Phase 4. Two things this does NOT close: the 811 ms passes through retrieval and Next.js so it is not comparable with Gate 0's 688 ms direct-call figure, and **no TTFT number has still ever been taken from the DEPLOYED URL**, which is what Success Criterion 2 actually asks for
- [Quick 260822-rk7 gap-closure]: `app/api/chat/route.ts` now logs the provider's own `statusCode` and `responseBody` server-side before `classifyGenerationError` flattens them into the generic Bulgarian copy. A provider 400 is a CONFIGURATION bug, not an outage, and it reached the user as an outage message — which is how a dead route survived a full plan and a green test suite. The client-facing copy is unchanged, `lib/rag/chat/pump.ts` and `marker.ts` are untouched, and the log is a diagnosis aid, not a guard: **the only thing that would have caught this before shipping is a live call, and nothing in CI makes one**

- [Phase 04]: The 04-09 checkpoint was answered PARTIALLY — a human approved FOUR items (a cited Bulgarian answer at /chat, the new outline refusal control, and two items belonging to quick 260821-vcf), not the eleven the step asked for. Recorded item by item rather than as "одобрено = all 11", because the shortcut would have handed 04-11 a false baseline for the two behaviours nobody has ever seen work: CHAT-05 and the document filter's effect on an answer's sources
- [Phase 04]: CHAT-01/02/03/05 left PENDING after 04-09 — ninth instance of the primitives-then-observability precedent, and the FIRST where the requirement is genuinely observable: a human saw one Bulgarian question stream a cited answer locally. One question, one document, one language, one dev server is not the requirement. Success Criterion 2 asks for the DEPLOYED URL, and CHAT-05 has never been exercised by anyone
- [Phase 04]: The "broken link" reported at 04-09's checkpoint was NOT a defect and no code was changed — six hypotheses eliminated against real headed Chrome over CDP. The header nav „Търсене" and the card's link were genuinely confusable, and the debug session's own first automated selector made the same mistake the human did. Fixed by FORM, not wording (UI-SPEC A-01, d9ebf89): Bulgarian gives both labels a shared root, so only a bordered control separates "an action about this message" from navigation
- [Phase 04 / quick 260821-vcf]: The EN chunk floor in `chat-preflight.mjs` was lowered 40 → 30 by the user on 2026-08-23, in the constant's own docblock, AFTER `p516.pdf` (15pp, 35 chunks) failed it. The floor is an INPUT-ADEQUACY proxy — too few candidates makes rank 1 arithmetic — and at 35 candidates that failure mode is absent. Explicitly NOT the Phase 3 precedent in reverse: Phase 3 held its 0.8 recall gate and recorded a failure rather than move it, because that gate scored an OUTCOME. Moving a floor that decides whether an input is measurable at all is a different edit, and it is only defensible while it stays written down

- [Phase 04]: **EXIT GATE 04-11: `gate: pass`** — the first phase in this project to close on a pass. All five criteria measured on the deployed preview, SC-1 AMENDED to the measurement rather than to either prediction. Human UAT 15 pass / 0 blocking / 1 not reachable. The pass is on the criteria as written: retrieval did not improve and was never this phase's gate
- [Phase 04]: **CORRECTION — the headline recall number 0.500 is the REVERTED `-large` run's.** The shipped `-small` config measures **0.600 / MRR 0.337**, reproduced BIT-IDENTICALLY by the D-26 re-run on a 2.4× larger corpus. 0.600 still fails the 0.8 gate, so EMB-07 stays unmet and Phase 3 stays `fail — accept` — this changes the number, not the verdict. It had propagated into ROADMAP.md, REQUIREMENTS.md and STATE.md; PROJECT.md and CLAUDE.md never carried a recall figure at all
- [Phase 04]: **CORRECTION — "a Bulgarian query never retrieves an English chunk, 0 of 95 slots, absolute" is FALSE** on the 143-chunk corpus. A BG question pulled three `p516.pdf` chunks into its top-8 and answered correctly, human-confirmed. `eval-crosslingual-bg-en` still scores 0.000 because it targets the 5-chunk Jotform template. The difference is the DOCUMENT, not the direction. Honest wording: unreliable, not zero
- [Phase 04]: MEASURED — scoped recall is immune to corpus growth (bit-identical at 143 chunks) while EVERY unscoped fixture fell (EN→BG 0.600→0.300, EN→EN 0.750→0.500). Direct evidence for per-client document scoping in Milestone 2, and a rule: no unscoped recall figure may be carried across a corpus change
- [Phase 04]: MEASURED — the Phase 3 negative population is contaminated **by our own committed fixture**. `injection-bg-en.md` states a ten-year retention period, making `un-bg-08` and `un-en-07` answerable; max(EN unanswerable) went 0.2714 → 0.5214, above the highest EN answerable top-1. `MIN_SIMILARITY = 0.16`'s English calibration is VOID. Gate 2 is now the only net in BOTH languages, not just Bulgarian
- [Phase 04]: **CHAT-04 deliberately NOT ticked at a passing gate.** 6/6 refused in both languages, but all six via gate 2 — gate 1 fired 0/6 on real questions in either language and exists only as a synthetic control. "Does not call the model at all" describes a branch that works and that nothing reaches
- [Phase 05]: The corpus PDFs were NOT in git — prilojenie-6.pdf was gitignored and MAP_Guidance_BG.pdf / p516.pdf existed ONLY as Supabase Storage objects, the exact single point of failure D-01 was written to remove on a database already found empty once. Recovered from Storage and committed to eval/corpus/; the prilojenie-6.pdf Storage copy is byte-identical (sha256 99f67e6d...51bbbe) to the local copy that produced the v1.0 baseline, and the rebuild reproduces the v1.0 per-document chunk counts exactly (55/42/35/6)
- [Phase 05]: 05-FREEZE.md § 5: injection-bg-en.md STAYS in the frozen corpus and un-bg-08 / un-en-07 are excluded at the point of use instead. Every unanswerable population is therefore 7 BG and 6 EN, not 8 and 7 — a run reporting the larger counts has not applied the decision
- [Phase 05]: EVAL-07 CLOSED: all 40 gate pairs carry question_type (prilojenie-6 11 concrete / 9 conceptual, niche 13 / 7; combined 24/16) with no question text changed. HARN-03 and HARN-07 stay open — the eval tenant is plumbed and populated but nothing has been measured against it, and no caller passes searchChunks a tenantId yet
- [Phase 05]: The plan misnamed chat-ttft.mjs's fixture (chat-language-pairs.json); the script reads chat-unanswerable.json's answerable/unanswerable arrays, which chat-language-pairs.json does not have. Repointed to preserve behaviour, so that ONE acceptance criterion is deliberately unmet. Occurrences 13 and 14 of prescribed-prose-defeats-its-own-grep also appeared (embed/client.ts naming the tenant env var, the seed docblock naming the exit call it forbids) — both reworded, neither grep weakened
- [Phase 05]: Both eval fixtures are stamped with the DEFAULT tenant's corpus fingerprint (6 documents / 144 chunks, 474e2cc87853...), NOT the eval tenant's rebuilt 4 / 138 — the 0.600 / 0.550 baselines were taken on the live corpus and re-baselining before HARN-07 re-confirms them would have destroyed the comparison. Pointing a run at EVAL_TENANT_ID will trip the fingerprint gate, correctly; 05-06 owns that decision
- [Phase 05]: HARN-02 proved by breaking the live path, not by inspection: a full scoring run with a deliberately invalid OPENAI_API_KEY and --frozen reproduced recall@5 0.600 / MRR 0.337 exactly. A single fall-through to a live embed would have died on a 401. The frozen cache is therefore a faithful stand-in for the live embed, not a new measurement wearing the old one's name
- [Phase 05]: The corpus fingerprint (halts) and the config stamp (records) are separate functions on purpose — a fingerprint that halted on RRF_K 60->50 would make the 05-05..05-10 tuning loop unusable and somebody would disable it. hnswEfSearch is READ from pg_proc.proconfig on every run, never written as a constant, so a redeploy of match_chunks without its SET clause is visible instead of silent
- [Phase 05]: eval-retrieval.mjs no longer renders a verdict: the recall-vs-gate comparison, the non-zero exit and the message instructing a swap to the ruled-out larger embedding model are all DELETED. EVAL_RECALL_AT_5_GATE = 0.8 stays in config.ts untouched and is now referenced by nothing in the runner — 05-04 declares the v1.1 gate and 05-15 renders the verdict
- [Phase 05]: HARN-04 left PENDING on purpose after 05-02 (tenth instance of the primitives-then-observability precedent): RETRIEVAL_TIEBREAK = 'document_id, chunk_index' is declared, documented and stamped into every results file, but no SQL ordering site applies it and none can until the fusion function exists. The requirement's own wording is 'threaded through fusion'. It closes in 05-10 at THREE ordering sites
- [Phase 05]: HARN-06 MEASURED: the reranker ceiling (recall@20 - recall@5) is 0.300 on prilojenie-6 and 0.350 on the niche document — NOT 0. Six and seven of twenty questions respectively are retrieved and merely ranked 6-20. FUSE-08 is therefore not pre-empted and D-13 does not apply on the ceiling alone. Full depth picture on prilojenie-6: @1 0.200 -> @5 0.600 -> @10 0.800 -> @20 0.900
- [Phase 05]: Widening retrieval from depth 5 to depth 20 moved NO reported number: 0.600/0.200/0.337 and 0.550/0.200/0.348 reproduce digit for digit, and --repeat 3 --assert-identical still passes while now comparing 20 content hashes per question instead of 5. The one-retrieval-sliced change is a pure widening of what is observed, not of what is measured
- [Phase 05]: MEASURED and new: eval-bg-niche splits concrete 13 @ 0.769 / conceptual 7 @ 0.143 — one hit in seven on the conceptual half of the NAP document. prilojenie-6 is far flatter (0.636 / 0.556). The v1.0 claim that misses cluster on conceptual is NOT uniform across documents. The niche conceptual subgroup is 7 questions, below the >=10 threshold the non-regression clause uses, so the weakest measured half of the corpus is the half the rule cannot protect
- [Phase 05]: mrr keeps its depth-5 truncated definition and mrrAt20 is a NEW field — redefining mrr at depth 20 would have produced 0.373 under the same name as v1.0's 0.337, and the next reader would have seen a 0.036 improvement that is entirely a harness artefact. Same rule applied to the config stamp, which now records topK 20 (the depth searched) rather than the requested --k, or a 05-02 and a 05-03 baseline would compare as 'config stamp: identical in every field' across a genuinely different retrieval
- [Phase 05]: EVAL-01 left PENDING after 05-03 despite being in the plan's frontmatter — the reporting machinery exists and is unit-tested against the values PITFALLS.md computed, but no gate result has been produced to report and the requirement is about how the RESULT is stated. Closes in 05-15. Tenth-plus instance of the primitives-then-observability precedent. EVAL-04's tooling (the subgroup block, the non-regression clause) also lands here and closes in 05-13
- [Phase 05]: 05-04 MEASURED, and the phase's one genuinely open platform question went the good way: PGroonga DOES bigram-split Cyrillic on the default TokenBigram — 44 tokens for 'договорът за възлагане на обществена поръчка', 33 of them overlapping two-character Cyrillic pairs (до/ог/го/ов/во). Research rated this MEDIUM because Groonga's docs give Japanese as their only worked example and never name Cyrillic. The fallback tokeniser was never needed. LEX-05's third arm stays alive for its time-boxed session; it is NOT thereby the winner, and it still costs one configuration whether it wins or loses
- [Phase 05]: 05-04 MEASURED: pgvector extversion = 0.8.2 on the hosted project (read, not assumed), Postgres 17.6. >= 0.8.0 means hnsw.iterative_scan EXISTS here — Phase 5 still leaves it unset, but Phase 6 has the option rather than having to plan around its absence. P1 returned 29 text-search configurations including russian and serbian and NO bulgarian; the Bulgarian dictionary branch is closed by F0000 naming the exact file it tried to open (/usr/lib/postgresql/share/postgresql/tsearch_data/bg_bg.dict); pg_trgm on Cyrillic gives 8 hashed trigrams and strict_word_similarity = 1 at the documented 0.5 threshold
- [Phase 05]: 05-04: the probe run INSTALLED pgroonga (3.2.5) and pg_trgm (1.6) on the hosted project — P3 was deliberately read BEFORE P5/P6 and recorded installed_version null for both, so the same run carries the before-state and the proof it changed. No migration declares either, which is real schema drift; recorded in deferred-items.md rather than reverted, because dropping them would discard the capability the next three plans measure. Reconciled by the LEX-05 migration in 05-07/05-09. unaccent was NOT installed and must not be: two Cyrillic rules, Ё→Е and ё→е, and ё is not a Bulgarian letter
- [Phase 05]: 05-04: EVAL-02 CLOSED — 05-SEARCH-SPACE.md is dated **Declared: 2026-08-30** and committed at 5d582e7, before lib/rag/text/lexical.ts or supabase/migrations/0002* exist at all (checkable with git log, not asserted). m <= 5 recall@5 measurements for the whole phase; 3 mechanisms x 3 truncation N x 2 bitmasks = 18 reachable, 13 of them scored on MRR/recall@10 only. Twelve knobs: 4 IN THE SPACE, 8 FIXED, and anything unlisted is FIXED by omission. ts_rank_cd bitmask 0 FORBIDDEN. EVAL_RECALL_AT_5_GATE = 0.8 named as stale and explicitly NOT lowered. eval/baselines/gate-runs.md opens append-only with zero rows: a gate run that is not logged did not happen
- [Phase 05]: The plan's 'top 150 tokens by document frequency' stop-word rule was MEASURED BEFORE IT WAS APPLIED and would have deleted the domain vocabulary from the lexical arm — договора 0.333, срок 0.319, договор 0.264, изпълнителя, възложителя, споразумение, сиддо, облагане, процедура — including the head noun of the product's own shipped example question. Its 0.5 guard rail can never fire: zero non-vendored tokens reach df 0.5, because the vendored Bulgarian list already absorbs every true function word. Replaced by user decision with a declared auto-add band [0.40, 0.50] in config.ts, which is EMPTY on this corpus. STOPWORDS_BG_CORPUS ships empty as a RESULT, with the ranked table committed in its own docblock
- [Phase 05]: Document frequency alone cannot separate function words from domain terms in a small mixed-language corpus: English function words the conservative vendored list misses (not 0.222, may 0.201, see 0.181) interleave with the corpus's most discriminative terms (страна 0.208, сиддо 0.194, облагане 0.174). This is a property of corpus size and language mix, not a defect in the pass — the pass is committed and re-runnable if the corpus grows
- [Phase 05]: A conservative 108-term English stop list (stopword@3.1.5, MIT) was vendored rather than the 1298-term stopwords-iso sibling of the Bulgarian list, which strips information, state, order, number, use, work and year — content words in a tax or contract document, and measured to delete 'information' (df 0.222) from the arm. Its known gaps (not, will, when, may, does, during, until) are recorded for 05-09
- [Phase 05]: The plan's own inflection table does NOT collapse at the shipped N: данък/данъка truncate to данък while данъци/данъците truncate to данъц, because the velar alternation moves the stem. Measured across the whole declared sweep — N=4 collapses all four groups, N=5 collapses three, N=6 collapses three and degrades the fourth to a three-way split. The test pins the measured behaviour at every value rather than weakening the assertion; LEXICAL_TRUNCATION_N stays 5 and 05-09's MRR sweep still chooses
- [Phase 05]: Stop-word removal runs on the UNTRUNCATED token (step 4 before step 6), which is why a half-applied stop list is worse than none: договор removed and договорът kept both truncate to догов, so the same concept is a term or not depending on the author's inflection. This is the 'looks like it works' asymmetry failure mode, arrived at by execution rather than by reading about it
- [Phase 05]: LEX-01/LEX-07 closed but NOTHING IMPORTS EITHER YET — no chunk carries content_norm, the column does not exist, no query builds terms and ts_rank_cd has never returned a non-zero value on this corpus. The correct statement is 'the normaliser exists', never 'the lexical arm works'; LEX-03/LEX-04 prove that in 05-09. Ninth instance of the primitives-then-observability precedent
- [Phase 05]: Occurrence #16 of prescribed-text-defeats-its-own-grep, and the FIRST that no rewording could satisfy: 05-05 Task 1 prescribes the npm-script string verbatim and, in the same task, requires grep -c 'stopwords-bg' package.json to return 1 — that string contains no such substring. Closed in the stronger form the criterion's own sentence states: the package name appears in package.json ZERO times, so it cannot be a dependency by any route. Literal count recorded as 0, check never weakened
- [Phase 05]: FUSE-05: the plan's prescribed RPC pattern was measured before it was shipped and found UNPASSABLE — /match_chunks|search_chunks_hybrid/ allow-listed to lib/rag/retrieve/ matches 10 files, 8 outside the allow-list, one of them the GENERATED lib/database.types.ts which can never stop containing the name. Split into two surfaces on the call-versus-mention axis (llm-boundary's own precedent): the CALL allow-listed by prefix, the NAME allow-listed by exact path. Eighth occurrence of the prescribed-pattern-vs-prose trap and the FIRST in the inverse direction — a prescribed grep defeated by the repo's existing prose, not a prescribed docblock defeating a grep
- [Phase 05]: Reranking is INFERENCE but NOT generation, decided in writing at 05-08 rather than left to drift: it lives in lib/rag/rerank/ and is tracked as its own surface in tests/rag-boundary.test.mjs. llm-boundary's generation pattern (/@ai-sdk\/|gpt-5|openai.chat(/) is STRUCTURALLY BLIND to a cross-encoder reranker reached as a plain import with a bare model string, so one landing inside lib/rag/retrieve/ would leave 'the retrieval pipeline stays free of the generation dependency' passing green. The surface is asserted EXACTLY EMPTY today; 05-13 flips it to a positive anti-vacuity assertion if FUSE-08 lands
- [Phase 05]: The RPC MENTION inventory in tests/rag-boundary.test.mjs is 10 exact paths and is ASYMMETRIC by design — a path leaving it passes, a path entering it fails. That list is 05-11's worklist for its 'zero occurrences of the superseded function name under lib/, app/, components/' assertion, which CANNOT be written today because the superseded function is still the one serving production. Separately, this test proves lib/rag/store/chunks.ts holds the ONLY direct chunks read, so SCOPE-06's listChunkHeadingPaths hole is a one-file change in Phase 6 rather than an audit
- [Phase 05]: content_norm is nullable with NO default and content_tsv is GENERATED from it — NULL is the unambiguous 'never normalised' signal and '' is a legitimate normalised value; a default would collapse the two exactly as embedding_model's default claimed a model for 55 rows that carried no vector
- [Phase 05]: The lexical backfill is a script and not a migration-time UPDATE — a PL/pgSQL normaliser would be a SECOND implementation of the one function whose entire purpose is symmetry, and 05-09's N sweep re-runs it wholesale, which a migration cannot
- [Phase 05]: listChunksNeedingLexical has ONE SQL arm (content_norm is null); the version and truncation arms are a config-stamp comparison requiring 'lexical:backfill -- --all'. Two version columns on chunks were the alternative and were not taken — they would be written from exactly one place
- [Phase 05]: pg_trgm is declared by 0002 because 0002 uses it; pgroonga is deliberately left undeclared because nothing in 0002 uses it and 05-09 decides whether that arm survives its positive control — half of 05-04's probe drift is reconciled, half is a recorded decision
- [Phase 05]: The default tenant was back-filled too (144/144) alongside the eval tenant (138/138) — LEX-02's wording is 'every existing chunk', and a product corpus invisible to the arm 05-10 builds would surface in a demo rather than in a test
- [Phase 05]: Baseline files keep the pre-normalisation fingerprint 64a114fe by design while the two frozen fixtures move to 4cc812b1 — comparisons now need --allow-fingerprint-mismatch, which makes the re-baseline visible instead of erasing the record of the corpus the baselines were measured on
- [Phase 05]: RRF fusion lives in ONE SQL function (search_chunks_hybrid) so Phase 6 has exactly one predicate location for client scoping; lib/rag/retrieve/rrf.ts is a test reference and is deliberately not on the production path
- [Phase 05]: The measured fusion regression (15/40 vs 23/40, b=0 c=8) was REPORTED, not tuned — rrf_k, arm weights, arm depths, bitmask and N are all FIXED by 05-SEARCH-SPACE.md, and turning one after seeing the number would substitute a post-hoc criterion for a declared one
- [Phase 05]: The similarity floor moved from inside the SQL to the fused output, and a lexical-only row is exempt from it — a vector floor cannot judge a row the vector arm never scored, and dropping those would delete the lexical arm's only unique contribution by construction
- [Phase 05]: RetrievedChunk.similarity became nullable rather than coerced to 0 — 0 reads as 'maximally dissimilar', the opposite of 'not measured'
- [Phase 05]: tests/schema.test.sql asserts ZERO match_chunks AND exactly one search_chunks_hybrid, which the old 'exactly one match_chunks' form could not do — a re-added overload would have passed it
- [Phase 05]: A migration that pins an extension GUC must load that extension's library first: hnsw.ef_search is an unrecognised placeholder until a vector VALUE is evaluated, and only a superuser may put a placeholder in a function SET clause (Supabase's postgres role is not one)
- [Phase 05]: 05-12: all four candidate refusal signals FAIL — AUC 0.4993 / 0.4346 / 0.4086 / 0.3532, three of four inverted, three admitting no threshold at all at zero false refusals. No signal ships; MIN_SIMILARITY stays 0.16 (D-17). REFUSE-04's measurement points at D-16, honestly unmet.
- [Phase 05]: 05-11: retrieval:verify repaired by STRENGTHENING — assertions 4 to 6, body-drift fragments 4 to 12; A5 proves the superseded function absent from pg_proc, A6 proves the lexical GIN index usable by @@ with a negative control observed failing in BOTH directions
- [Phase 05]: 05-11: attributeArm lives in one pure module shared by /search and 05-13's eval, so the badge a human reads and the fusion-only count cannot disagree; a non-positive k throws rather than attributing every row to fusion
- [Phase 05]: 05-11 checkpoint: (a) and (c) approved, (b) recorded PARTIAL with the untested half named as an open verification — a human saw RRF put n18 at fused position 1 from vector rank 33 and /chat answer it correctly citing that chunk, which does not soften 05-10's 15/40 regression and is not softened by it
- [Phase 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument]: 05-13: the implementation is FROZEN at afde5112 on vector-only + cohere/rerank-v3.5 top-20 — 32/40, b=10, c=1, exact McNemar p=0.0117, m=3 of 5. It is the only one of three scored configurations that satisfies 05-SEARCH-SPACE.md section 5's at-most-one-regression clause; against gate run 2 (30/40) the difference is p=0.6250 and NOT significant, so the clause is what decided it, not the size of the number.
- [Phase 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument]: 05-13: LEXICAL_ARM_ENABLED = false ships (AMENDMENT A-2, dated). Not a rollback — LEX-01..LEX-07 stay closed as built and measured — but on this corpus the arm is poorly aimed and every configuration containing it scored worse against the declared clause. Flipped BEFORE the freeze because leaving it to 05-15 would have guaranteed a voided freeze. Costs n18 outright, recorded before the run that confirmed it.
- [Phase 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument]: 05-13: the reranker is MEASURED, NOT SHIPPED. Cohere trial keys forbid production use, so isRerankEnabled() is false everywhere and D-12's shipping half is OWED AND UNMET. The customer receives 23/40 at the freeze commit, not 32/40. Deployed TTFT and refusal re-assertion also owed — every latency figure is LOCAL and labelled local.
- [Phase 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument]: 05-13: 05-10's fused 15/40 counts as m=1 (gate run 1, logged retroactively). The combined-40 comparison nobody had run gives b=0, c=8, p=0.0078 — the fusion regression is significant on the population the gate is scored on, where 05-10's per-fixture p values were not.

### Pending Todos

[From .planning/todos/pending/ — ideas captured during sessions]

None yet.

### Blockers/Concerns

- **✅ CLOSED 2026-08-24 — D-19b IS ANSWERED, and the answer is the unwelcome one.** 20 BG pairs authored against `MAP_Guidance_BG.pdf` (НАП, Mutual Agreement Procedure — a completely different author, genre and subject from the parliamentary procurement contract), user-approved before the run per D-18, scoped, same methodology. **recall@5 = 0.550 (11/20), recall@1 = 0.200, MRR = 0.348** against prilojenie-6's **0.600 / MRR 0.337** — a one-question difference on n=20, i.e. the same number twice. **The hopeful hypothesis is dead: 0.600 was NOT an artifact of one document, and the target-market corpus does not score better.** The limitation is a property of Bulgarian prose + `text-embedding-3-small` + ~500-token chunks, not of the first document anyone measured. Two sub-findings: the misses cluster on CONCEPTUAL questions (roles, rights, "do I lose the option", "how may I argue") while the hits cluster on CONCRETE ones (a count, a currency, an email, a deadline, a named exception) — consistent with Phase 3's lexical-overlap finding; and `n15` carried the HIGHEST top-1 similarity in the whole set (0.5364) while still retrieving the wrong chunk, so similarity remains unusable as a confidence signal in Bulgarian. Evidence: `04-…/eval/results/eval-bg-niche.json`, fixture at `03-…/eval/eval-bg-niche.json`. **Caveat the user accepted explicitly: this is tax-PROCEDURAL prose, not bookkeeping prose — closer to the market than a translation contract, still not the same thing.**
- ~~**⚠️ OPEN — D-19b is unanswered for the THIRD phase running.**~~ **Superseded by the entry above; the original text is kept because it records what was true until 2026-08-24.** `eval-bg-niche.json` is an empty `_blocked` stub (`"pairs": []`). `MAP_Guidance_BG.pdf` (НАП, 18pp, 42 chunks) has been in the corpus since 2026-08-23, so the only missing pieces are ~20 BG question/chunk pairs authored under the anti-leakage rule and **REVIEWED BY THE USER FIRST** — D-18 says a run before the review does not count. **This is the largest missing piece of evidence in the project: it decides whether 0.600 is a fact about Bulgarian or about one parliamentary contract.**
- **⚠️ OPEN — a fluent, well-cited answer from the WRONG DOCUMENT was observed live during the gate run.** Five paragraphs with five resolving citations, all from a parliamentary procurement contract, answering a question about service-provider terms. The same question was REFUSED in the human's browser minutes later on the same deployment. **Non-determinism at the retrieval/abstention boundary is unexplained** and will confound any before/after comparison in Milestone 2.
- **⚠️ OPEN — the latency tail is Bulgarian.** 5 of 27 deployed runs exceeded 2 s and **all five were Bulgarian**; every English run came in under 1.6 s. The 2.19-vs-5.67 chars/token divergence is a HYPOTHESIS, not a finding — nothing isolated it from cold-path variance at n=5. SC-2 is met on the distribution, and "every request is under 2 s" is false.
- **⚠️ OPEN — a VALID Bulgarian question was refused in front of the human** (UAT scenario 12, service termination). Retrieval never surfaced the answering passage. This is the ~0.6 recall limitation as live product behaviour: a customer asking what their own document answers, and being told „Не открих това в документите".
- **⚠️ OPEN — UAT scenario 16 (no-documents empty state) is recorded UNVERIFIED, not passed** — reaching it means deleting the corpus. Scenario 13 ran in device-emulation mode, so its tap-to-zoom clause needs a physical handset.

- **⚠️ OPEN 2026-08-23 — `/chat` has been looked at by a human FOUR times, not eleven.** Never observed by anyone: clicking a `[n]` marker to pair it with its chip, and „Покажи цялата"/„Скрий" expanding a passage; a follow-up answered in context (**CHAT-05**, never exercised anywhere in this project); the document filter narrowing an ANSWER's sources; auto-scroll holding position mid-stream; the no-documents empty state (unreachable without emptying the corpus); chips at ~380px. Full list in `04-09-SUMMARY.md § NOT VERIFIED`. **04-11's UAT covers the follow-up, the scroll and mobile but NOT the pairing interaction, the filter or the empty state — they must be added before it runs. Its scenario 5 also quotes copy that UI-SPEC amendment A-01 deleted („Провери в Търсене"); the control now reads „Потърси сам в документите" and is an outline button, so the scenario is untestable as written.**

- **⚠️ MEASURED 2026-08-20 — Bulgarian retrieval quality: the central unknown now has a number, and the number FAILS the gate. Full evidence: `phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/03-RESULTS.md`.**
  **recall@5 = 0.500** on 20 reviewed Bulgarian questions against a Bulgarian document, versus a gate of **0.8**. The D-21 escape hatch was **executed for real** — `EMBEDDING_MODEL` swapped to `text-embedding-3-large` at `dimensions: 1536`, all 60 chunks re-embedded by `npm run embed:backfill` in one pass with no migration — and the gate **still fails**; on this fixture `-large` scored slightly *worse* than `-small` (0.600 → 0.500, a two-question difference on n=20). 8 of the 10 misses are genuine retrieval failures, not unfair questions; fixing both defensible fixture problems would reach at best 0.600.
  **GATE DECIDED 2026-08-20: `gate: fail — accept`.** Phase 3 closes on a recorded failure. The `-large` swap was **REVERTED** — at n=20/n=10 every model difference is noise, and when differences are noise the cheaper model wins (`-large` costs 6.5x and lost on the primary language). **The live model is `text-embedding-3-small` @ 1536, verified in Postgres: 60/60 embedded, dims min=max=1536, one `embedding_model` group, staleness predicate returns 0.** The gate was NOT weakened to 0.7.
  **Four findings matter more than the headline number, and all four are Phase 4's problem:**
  **(a) ⚠️ THE BULGARIAN SIMILARITY SCORE CARRIES NO USABLE SIGNAL — A HARD INPUT TO PHASE 4's DESIGN, NOT A FOOTNOTE.** The 15 unanswerable BG questions have a HIGHER median top-1 than the 20 answerable ones — **0.3862 vs 0.3413 on `-small`, and 0.3887 vs 0.3845 on `-large`. The populations are INVERTED on BOTH models.** Questions about VAT registration and Excel training beat questions the contract actually answers. **`CHAT-04`'s refusal gate CANNOT be built on a similarity threshold for Bulgarian at any value** — no constant separates the populations, because they are the wrong way round. For English the separation is real and correctly signed. `MIN_SIMILARITY = 0.16`: all four measured separators overlapped, so the D-15 midpoint branch was never reachable; the strict D-14 rule gives 0.1921 on `-small` and was NOT used because the lowest similarity at which a *correct* chunk was actually retrieved is 0.1665 and 0.1921 would refuse it (flagged as a judgement call in 03-RESULTS.md §7.2). Similarity is also **not comparable across question languages** — BG queries score 0.30–0.49 against anything, EN queries 0.11–0.33 — so one global constant means two different effective strictnesses.
  **(b) A Bulgarian query never retrieves an English chunk.** Zero English chunks across 95 unscoped top-5 slots from Bulgarian questions, on both models. BG→EN recall 0.000; EN→BG 0.900 (`-large`) / 0.600 (`-small`). Mixed-language tenants get silently monolingual answers to Bulgarian questions. **LANG-03 was marked Complete on its LITERAL wording — "is measured, and the result is documented" — NOT because cross-lingual retrieval works. It does not, in one direction.** See the annotation on the requirement line itself.
  **(c) Hub chunks dominate ranking.** Chunk 37 of `prilojenie-6` (493 tokens of mixed legal boilerplate) took rank 1 for 11 of 68 questions and a top-5 slot for 20 of 68. Only 34 of 60 chunks ever reached rank 1. A chunking/ranking weakness the model swap did not touch.
  **(d) Lexical overlap, not the model, is the strongest predictor of retrieval success.** The user's browser test („какъв е срокът на договора?", document-scoped, top-k=1) hit #1 at **0.6341** — but that question reuses „срок" and „договор" verbatim, the same lexical shape as 03-03's 0.5988. The 20 *paraphrased* fixture questions max out at 0.4758, median 0.3413. **This is the cleanest population separation found anywhere in the phase.** The honest statement is not "0.500 is an artifact of hard questions" — it is **retrieval is strong when the user's wording overlaps the document's wording and weak when it does not.** The fixtures are paraphrased, not artificially hard; the anti-leakage rule exists to stop a fixture measuring string matching.
  **Remaining levers are Milestone 2 and are a deliberate scope decision, not a patch:** smaller/more coherent chunks (a Phase 2 change), hybrid BM25 + vector search (most directly indicated — the misses are overwhelmingly cases where lexical matching would find the term), query rewriting/HyDE, a reranker.
  **Still unknown, and it is now the most decision-relevant open question in the project: do real accountants phrase questions lexically (like the user's test) or semantically (like the fixtures)?** Nobody has measured it, and it decides whether 0.500 or 0.6341 describes production. Related and still unanswered: whether 0.500 is a fact about Bulgarian, about `text-embedding-3-*`, about 500-token chunks, or about this one parliamentary contract — **D-19b was supposed to answer that and never happened.** The niche accounting document was deferred twice and never measured; legal boilerplate is close to a worst case for embedding retrieval, so the target corpus may well score better. One upload plus `npm run embed:backfill` starts answering both.

- **⚠️ RETIRED 2026-08-20 — the premise "a bad answer in Phase 4 is unambiguously a generation problem" NO LONGER HOLDS.** The roadmap decision that Phase 3 owns Bulgarian retrieval as a hard exit gate "so a bad answer in Phase 4 is unambiguously a generation problem" depended on **passing** that gate. It was not passed (recall@5 = 0.500 vs 0.8). Concretely: **if a real user paraphrases, retrieval will hand the generation step the wrong context and the model will produce a confident, fluent, well-cited answer built on it.** A wrong answer in Phase 4 may be a retrieval failure wearing a generation failure's clothes. Phase 4 must be designed against that failure mode rather than on the assumption it was eliminated upstream. The clean Phase 3/Phase 4 *code* boundary still holds — no LLM identifier exists anywhere under `lib/`, `app/` or `components/` — but the diagnostic guarantee it was meant to buy does not.
- ~~**Phase 2's failure modes are silent and one is environment-specific.**~~ **CLOSED 2026-08-10.** The human read correct Bulgarian Cyrillic on preview `dpl_D4XxyN1LR9RU2y9ieoe73MbjErx6` and reported "0 broken characters"; the deployed numbers (15 pages / 43444 chars / 55 chunks / language bg) match the local smoke run exactly. All five Phase 2 success criteria PASS — see phases/02-text-extraction-chunking/02-HUMAN-UAT.md.
- ~~**The similarity threshold for the refusal gate cannot be researched** — it must be calibrated on real data, separately for BG and EN, during Phase 3. Expect ~0.25–0.40 and expect the two languages to differ.~~ **CLOSED 2026-08-20 by measurement, and the prediction was wrong in an instructive way.** `MIN_SIMILARITY = 0.16`, *below* the predicted band. The languages did differ — but not in the way "calibrate separately for BG and EN" anticipated. **D-14 rejects per-language thresholds** because the correct floor depends on the language PAIR, not the question's language, and the cross-lingual pairs score lowest. More importantly, calibrating separately for Bulgarian is not possible at any value: its answerable and unanswerable populations are inverted. See the central-unknown blocker above and 03-RESULTS.md §3.
- 0001_init.sql has never been replayed from zero — Docker Desktop is not installed, so supabase db reset / npm run db:verify never ran. The assertions DO pass against the hosted project (npm run db:verify:remote), so the live schema is proven correct, but from-zero replay and dashboard-drift detection (supabase db diff) remain unverified. Run npm run db:verify the first time Docker is available.
- Phase 1's human gate covered four items in a real browser (login, upload, delete, wrong-type rejection). Four verification gaps remain — all machine-verified server-side but never eyeballed: a >4.5 MB browser upload, the >20 MB and duplicate rejection messages as rendered in the UI, and a Supabase Dashboard look after delete. Logged in phases/01-foundation-upload-full-schema/deferred-items.md.
- Phase 2's gate passed with three *evidence* gaps (no defects): the `[PROCESS]` log's own `emptyPages` value was never quoted off the deployed function so "log and page agree" is inferred rather than observed; the Node 22.x build-log line was never read (the `engines` pin is committed and the deployment worked); and English chunk boundaries were never eyeballed because `sample-en.md` yields exactly one chunk. Logged in phases/02-text-extraction-chunking/deferred-items.md.
- **⚠️ OPEN — Phase 3's two prerequisite documents are DEFERRED by the user (2026-08-19, plan 03-01 Task 3, verbatim: `отлагам 3 и 4`).** Neither has been supplied, and each holds a specific measurement open:
  **(a) A real-size ENGLISH document** (10+ pages, digital, expected 40+ chunks) — without it **Phase 3 Success Criterion 3, cross-lingual retrieval in both directions (`LANG-03`), CANNOT CLOSE.** The only English fixture, `tests/fixtures/sample-en.md`, yields exactly ONE chunk; with a single candidate the correct answer is rank 1 by definition, so any recall/MRR number measured against it is arithmetically guaranteed and proves nothing. (This is the same document that would close phase 2's deferred English-chunk-boundary gap.)
  **(b) A niche Bulgarian (accounting) document** — without it **the D-19b second gate run cannot happen.** D-19 specifies two runs deliberately: `prilojenie-6` for the fast loop and a real niche document before the phase closes, because whether the recall number holds *across genres* is itself the evidence. One run on parliamentary legal prose measures parliamentary legal prose, not the market.
  **Not blocked:** plans 03-02, 03-03 and 03-04 — all run against the already-processed `prilojenie-6.pdf`. **Deadline: plan 03-05**, where the fixtures `eval-crosslingual-bg-en.json`, `eval-crosslingual-en-bg.json` and `eval-bg-niche.json` are authored and both documents become genuinely required; plan 03-06's gate table has a row for each. Supplying either earlier is free — phase 2's pipeline processes an upload to `ready` with `embedding = NULL` and plan 03-02's backfill fills the vectors afterwards. If 03-05 arrives without them, it must write the `"_blocked"` fixture key and say so loudly rather than score four of six and call the gate passed. Full detail in phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/deferred-items.md.

- The `/search` page has never been opened by a human in a browser. Plan 03-03 verified it by fetching served HTML: status codes, the nav link and the full `<dt>/<dd>` row set were read off the response, but the panel's client interactivity (sliders re-rendering their labels, Ctrl+Enter) is unexercised. Low risk — ordinary controlled-input React — but it is inference, not observation. It is also the instrument plan 03-06 calibrates `MIN_SIMILARITY` with, so the first human to use it will be doing so under time pressure at the gate.
- Whether the plan INSIDE `match_chunks` can be profiled is unknown. `match_chunks` carries two `SET` clauses, so `pg_proc.proconfig` is non-null and PostgreSQL can never inline it — `EXPLAIN ANALYZE select * from match_chunks(...)` returns a bare `Function Scan` with no inner plan. The only route in is `auto_explain` writing to the Postgres logs, and the user did not report whether that path worked or was blocked by a missing role-level grant. D-24 was closed on the equivalent inlined query instead (`Index Scan using chunks_embedding_hnsw_idx on chunks c`, read by the user in the SQL Editor), which proves the opclass matches `<=>`. What stays unproven is Phase 4's ability to profile the RPC from the inside when retrieval is slow.
- The Phase 3 corpus is NOT durable — prilojenie-6 (55 chunks, fully embedded) exists only because plan 03-02 rebuilt it after finding the hosted database completely empty (0 documents, 0 chunks, 0 storage objects). Nothing guarantees it survives. If plans 03-03+ find no chunks, re-seed from tests/fixtures/prilojenie-6.pdf through createDocument -> createSignedUpload -> PUT -> processDocument, which now embeds inline.
- ~~⚠️ OPEN — ANTHROPIC_API_KEY is set NOWHERE (verified 2026-08-21: absent from .env.local, which holds only Supabase / DEFAULT_TENANT_ID / APP_PASSWORD / OPENAI_API_KEY; and not in Vercel). Asked for at 04-02's checkpoint, not yet supplied.~~ **CLOSED 2026-08-22 by vendor replacement, NOT by the key arriving.** The key was never supplied and never will be: quick task 260822-rk7 removed the previous generation vendor entirely and generation now runs on OpenAI `gpt-5.4-mini` through the SAME `OPENAI_API_KEY` the embeddings client already uses. **What this changes and what it does not:** the seven claims 04-08 deferred (listed with their closing commands in 04-08-SUMMARY.md § DEFERRED PENDING ANTHROPIC_API_KEY) are now **MEASURABLE — and every one of them is still UNMEASURED.** Quick task 260822-rk7 deliberately took of them; it needs a running server and a live corpus, and the corpus-durability warning above still stands. **Gate 2's TRIGGER remains the single most important untested thing in the phase:** whether the generation model emits `[[NO_ANSWER_IN_DOCS]]` when the excerpts do not answer is evidenced only by a pre-swap local probe over 18 replies (18/18 markers at position 0, 0/14 false refusals) against the committed fixture — not the real corpus, not the deployed URL. With recall@5 = 0.500 and inverted Bulgarian score populations, gate 2 is the only net, so an unfired gate 2 still means a confident, fluent, well-cited WRONG answer. **No TTFT number has ever been taken from the deployed URL**, which is what Success Criterion 2 actually asks for; the 688 ms median on record is from a local machine. Closing commands: `npm run chat:preflight`, then `npm run dev` + `npm run chat:refusal` + `npm run chat:ttft`, then `npm run chat:ttft -- --base https://<preview-url>`.
  - **SUPERSEDED THE SAME DAY, 2026-08-22, by the 260822-rk7 gap closure — the paragraph above is left unedited as the record of what was true for a few hours.** Two of its claims are now false. (1) *"every one of them is still UNMEASURED"* — the measurements were taken: `npm run chat:refusal` 6/6 refused all via gate 2 (bg 3/3, en 3/3) with the gate-1 control passing, `npm run chat:ttft` median 811 ms over 9 measured runs with 9/9 answered and 0 false refusals, and two answerable probes streaming real cited prose in both languages. (2) *"Gate 2's TRIGGER remains the single most important untested thing in the phase"* — it fired 6/6 on the REAL corpus through the REAL route, so it is tested. What made those measurements possible was not the swap alone: as shipped, the route sent a `reasoningEffort` value this model rejects with a 400, so until that was corrected to `''` every question failed. **Still true and still open:** no TTFT number has been taken from the DEPLOYED URL (Success Criterion 2), the corpus-durability warning above still stands, and 811 ms is not comparable with the 688 ms direct-probe figure.
  - *The original wording of the blocker above, left unedited because it records what was proven on 2026-08-21 without a key. Its "until the key exists" framing was superseded on 2026-08-22, not its evidence:* Plan 04-08 shipped POST /api/chat complete and type-checked and PROVED Gate 1 live without a key (200 + x-cognexa-generation: skipped, zero generation requests). SEVEN claims stay DEFERRED until the key exists, each listed with its closing command in 04-08-SUMMARY.md § DEFERRED PENDING ANTHROPIC_API_KEY. The load-bearing one: whether claude-sonnet-5 actually emits [[NO_ANSWER_IN_DOCS]] when the excerpts do not answer. Gate 2's MECHANISM is proven offline (04-04, 30 assertions); its TRIGGER is not — and with recall@5 = 0.500 and inverted Bulgarian score populations Gate 2 is the only net for Bulgarian, so an unfired Gate 2 means a confident, fluent, well-cited WRONG answer. Set it in .env.local AND Vercel Production AND Preview.
- OPEN VERIFICATION (05-11 checkpoint answer (b), second half): on /search, does a row displaying 'близост —' survive when the Минимална близост slider is raised above 0, rather than being silently filtered out? The label re-render WAS confirmed; the filtering half was not tested. Correct by code reading (lib/rag/retrieve/index.ts:136 exempts null similarity) but not observed. 05-13 must close it first — /search is the instrument its tuning loop is watched through. See deferred-items.md.
- ~~RESOLVED 2026-09-03 (routed around, not fixed — see the entry below)~~ 05-13 FUSE-08 BLOCKED on an AI Gateway credential: VERCEL_OIDC_TOKEN in .env.local expired 2026-08-10 (24 days stale), AI_GATEWAY_API_KEY absent, Vercel CLI not logged in on this machine — verified by one live rerank() call returning 401 GatewayAuthenticationError. m = 1 of 5. Second, independent blocker: the mandatory fresh chat:ttft on a DEPLOYED URL cannot be run — the deployment runs pre-05-10 code against the dropped match_chunks and pushing is forbidden by the 2026-09-01 decision.
- ~~RESOLVED 2026-09-03 — the Vercel AI Gateway was ABANDONED as the transport, not unblocked. A free Cohere trial key reaches `rerank-v3.5` directly (05-SEARCH-SPACE.md AMENDMENT A-1, dated). Gate run 2 is spent: 30/40, b=10, c=3, p=0.0923; m = 2 of 5. `lib/rag/rerank/` EXISTS and is off by default. TWO OBLIGATIONS SURVIVE AND ARE NOT RESOLVED: the trial key forbids production use, so D-12's shipping half is OWED AND UNMET; and the deployed TTFT/refusal re-assertion is still impossible while the no-push decision stands — both recorded in deferred-items.md.~~ 05-13 FUSE-08 STILL BLOCKED after the key was supplied — the gate MOVED from 401 to 403. AI_GATEWAY_API_KEY authenticates correctly; the Vercel AI Gateway account has no credit card on file and refuses to serve ('add a card and unlock your free credits'). Reproduced on two consecutive calls. No @ai-sdk/cohere and no COHERE key, so there is no route around the Gateway inside the declared stack. m stays 1 of 5; lib/rag/rerank/ still does not exist.

### Quick Tasks Completed

| # | Description | Date | Commit | Status | Directory |
|---|-------------|------|--------|--------|-----------|
| 260821-vcf | Preserve the query string in the login redirect and refuse an off-origin `next` | 2026-08-23 | 3d559dd | Verified by human in browser | [260821-vcf-preserve-the-query-string-in-the-login-r](./quick/260821-vcf-preserve-the-query-string-in-the-login-r/) |
| 260822-rk7 | Replace the generation vendor with OpenAI `gpt-5.4-mini` for chat answers | 2026-08-22 | 36477cd | Verified after gap closure | [260822-rk7-replace-anthropic-with-openai-gpt-5-4-mi](./quick/260822-rk7-replace-anthropic-with-openai-gpt-5-4-mi/) |

*On `260821-vcf`'s evidence: the human made TWO browser observations — the pre-filled field after an auth bounce, and `next=https://evil.com` landing back on `/chat`. The `//evil.com` and `/\evil.com` variants were NOT separately observed; they are covered by unit tests on `safeNextPath`, which is where the validation lives and is the same code path the observed case exercised. Step 9 (a no-parameter login) was likewise not separately reported — the `/chat` landing was seen through the refused-`next` path, which returns the same constant.*

*On `260822-rk7`'s status: the verifier returned `gaps_found` on a CRITICAL live-behaviour defect — the route shipped a `reasoningEffort` value the model rejects with a 400, so every question failed while every offline check passed. Closed in `90a118b`…`36477cd` and re-proven live through the real route. The verifier was not re-run; the closing evidence is the instruments' own output (`chat:refusal` 6/6, `chat:ttft` 9/9), which is stronger for this defect than a re-verify would be.*

## Session Continuity

Last session: 2026-09-04T10:27:12.704Z
Stopped at: Completed 05-13-PLAN.md — implementation FROZEN at afde5112; m=3 of 5; next is 05-14 (author the held-out set AFTER the freeze commit)

**RESUME POINT, exact.** Plan 05-13 is at **1.5 of 3 tasks**. Tasks 0, 1 and 2a/2b are committed
(`5256844`, `a64219f`, `9df0041`, `fac34ae`, `2f0511c`, `4dcad82`). Working tree clean, `npm test`
259 pass, typecheck 0. **`m` = 1 of 5**, `gate-runs.md` has one data row.

**What blocks Task 2c (FUSE-08, the reranker), measured twice and in two different places:**

    before the key   401  GatewayAuthenticationError   "No authentication provided."
    after  the key   403  GatewayInternalServerError   "AI Gateway requires a valid credit card
                                                        on file to service requests."

`AI_GATEWAY_API_KEY` was created by the user on 2026-09-03 and IS in `.env.local` (gitignored via
`.gitignore:5`). It **authenticates correctly** — the remaining blocker is that the Vercel account
has no payment method on file, so the Gateway will not service requests. Reproduced on two
consecutive calls; not transient. `lib/rag/rerank/` deliberately DOES NOT EXIST — writing a module
against a service returning 403 would create a surface the boundary test must police in exchange for
no measurement.

No workaround was taken and none should be: there is no `@ai-sdk/cohere` in `node_modules` and no
`COHERE_*` credential, so going direct is a stack change mid-phase, not an execution detail.
`OPENAI_API_KEY` stays unused — LLM-as-reranker is the plan's explicitly rejected option.

**The user's decision on 2026-09-03 was to DEFER, not to choose.** Adding a payment method is a
financial action on an account belonging to a 15-year-old builder, so it routes through a parent or
guardian rather than being clicked through. Two live options remain, unchanged and both legitimate:

- **A′** — a card is added to the Vercel account, then 05-13 resumes at Task 2c: build
  `lib/rag/rerank/`, spend **gate run 2** on fused + rerank **top-20** (`--repeat 3
  --assert-identical`), report per-question movement on the eight `c` questions, measure TTFT and
  refusal against `npm run dev` **labelled local**, and record the deployed re-assertion as owed and
  unmet. Cost ≈ 120 rerank calls, ~$0.25 at list price, plausibly $0 against the free credits a card
  unlocks. Depth 20 not 10 — the ceiling shapes settle it: top-10 recovers ONE question on НАП,
  top-20 recovers SEVEN.

- **C** — freeze with `m = 1`. FUSE-08 closes as **explicitly not applied**, with both ceiling checks
  and the full 401→403 record. The correct wording is **untested hypothesis, not failed lever**. The
  phase then heads for `gate: fail — accept` (D-13), a declared legitimate terminal state.

**Budget ruling made in this plan, so it is not re-litigated later:** 05-10's fused 15/40 IS `m = 1`
— it meets § 3's definition exactly, and the argument against it is recorded beside the ruling rather
than suppressed. **4 gate runs remain.** The held-out set is NOT the frozen 40, so on the letter of
§ 1 it does not charge the cap; its exactly-once property comes from D-10 and the runner's freeze
check. Ruling: **log it, do not charge it.** Both readings are written down in `05-TUNING.md` § 7.

**The measurement 05-13 added that nobody had, and it is worse than 05-10 reported.** On the combined
40 the RRF regression is **statistically significant**: 23/40 → 15/40, `b = 0`, `c = 8`, exact
McNemar **p = 0.0078**, pMid 0.0039. 05-10 reported only per-fixture p values (0.0625, 0.2500 —
neither significant) and was too generous to itself. EVAL-06 attribution of the 15 hits: vector-only
**9**, both **6**, lexical-only **0**, fusion-only **0**. Fusion produced not one hit by itself — and
this is NOT the "index matches nothing" signature, because the arm returns rows on 31 of 40. The
accurate sentence is worse: it is the vector arm with extra steps that cost it eight questions.
`SUBGROUP REGRESSION` fires on all four subgroups and **both documents regress** — it does not trade
one genre for another. All eight lost questions have zero question-to-gold overlap AND the lexical
arm never returned their gold chunk at any rank within depth 60; five sat at vector rank 1–3, and
`n01`/`n19` fell from rank 1 to outside the top 20.

**Still owed regardless of which option is chosen:** the deployed TTFT/refusal re-assertion has no
deployed URL to run against, because the deployment runs pre-05-10 code calling the dropped
`match_chunks` and pushing is forbidden by the 2026-09-01 decision. A local number must never be
labelled deployed.

Plans 05-14 and 05-15 have not started.

**2026-09-01 — 05-06's summary was written by the orchestrator, not its executor.** The executor
received the user's three checkpoint answers and terminated on a session rate limit (HTTP 429) before
recording them. Nothing was lost: the working tree was clean, all three task commits were already in
place at `391d1a3`, and the answers were preserved verbatim in the orchestrating conversation. The
summary was reconstructed from that record plus the committed artefacts, and every figure in it was
re-read from `base-40.json` / `overlap-40.json` rather than copied from prose.

**2026-08-28 — Phase 5 planning COMPLETE.** `/gsd:plan-phase 5 --skip-research` produced 15 `*-PLAN.md`
files across 13 waves, committed at `f374582`. All 34 requirement IDs are covered (verified mechanically:
34 unique IDs claimed, 34 required, no strays). `gsd-plan-checker` returned **VERIFICATION PASSED** on the
first iteration, including all eight phase-specific checks — ordering integrity against the hard internal
sequence, EVAL-02 declared before any retrieval code exists, the no-BM25/pg_search/ParadeDB wording
constraint, checkpoint honesty on the five `autonomous: false` plans, and the honest-outcome terminal
state for REFUSE-04.

Waves 1–6 are strictly sequential by design; genuine parallelism exists only at 05-07 ‖ 05-08 (wave 7) and
05-11 ‖ 05-12 (wave 10). Five plans are checkpointed and cannot run unattended: 05-06 (baseline gate,
blocks all retrieval change), 05-11 (first human look at `/search`), 05-13 (implementation freeze),
05-14 (held-out authoring — the user rewords 20 questions), 05-15 (the gate, run exactly once).

Two deliberate deviations the planner recorded rather than hid: LEX-01/LEX-07 land at sequence step 5.2
instead of 5.3, because the step-2 overlap audit must use the real `normalizeForLexical` rather than a
throwaway copy; and HARN-04 / FUSE-05 / EVAL-01 / EVAL-03 are each split across two plans on the
primitives-then-observability pattern, with the first plan's expected `Pending` state stated in its own
output block.

The planner's first attempt died mid-run to a connection error after reading all context but before
writing anything; it was resumed from its own transcript rather than re-spawned cold, and instructed to
write one file per call. That is why the work survived.

*Prior entry, left as the record of the interrupted attempt:* `05-RESEARCH.md` (2218 lines) committed at
`309005a`; the first `gsd-planner` spawn was killed by a session limit after 8 tool calls and wrote
nothing. The research doc is organised in the ROADMAP's hard-internal-sequence order with a
requirement→section map at the top.

*Prior entry, left as the record of where the milestone stood before Phase 5 work began:*
`.planning/milestones/`, `REQUIREMENTS.md` deleted for a fresh one, PROJECT.md evolved,
RETROSPECTIVE.md written, tagged `v1.0`. On 2026-08-25 `master` and the `v1.0` tag were pushed to
`origin` — 81 commits that had never left the machine, including the whole of Phase 4. `origin/master`
is now `ab1012f` with 0 unpushed commits.
Resume file: None

**One loose end, deliberately left:** local `gsd/phase-4` diverges from `origin/gsd/phase-4` because the
archive commit's message was amended. `master` carries everything that branch had, so the remote branch
is simply stale — pushing it would need `--force-with-lease`, and deleting it is equally valid.

~~Two independent answers are awaited~~ — **both closed.** (1) The eval questions were reviewed by the
user and the gate runs counted. (2) Both deferred documents arrived: `p516.pdf` (IRS Publication 516,
15 pp / 35 chunks, EN) and `MAP_Guidance_BG.pdf` (НАП, 18 pp / 42 chunks, BG). The niche Bulgarian
fixture D-19b was finally authored and run on 2026-08-24 (`1b60827`, `dafa3f3`): **recall@5 = 0.550 on
the niche document against 0.600 on the parliamentary contract** — so 0.600 is a fact about Bulgarian
retrieval at this chunk size, not about one document, and the document closest to the target market
scores slightly *worse*.

**2026-08-25 — milestone v1.1 defined; `/gsd:new-milestone` is MID-RUN, stopped in the research step.**

PROJECT.md carries a Current Milestone section and STATE.md is reset (`3ce18e0`). The v1.0 research was
archived to `.planning/milestones/v1.0-research/` (`970577b`) so the v1.1 researchers could write fresh
files. **REQUIREMENTS.md and ROADMAP.md are NOT yet written** — ROADMAP.md still says "next milestone
not yet planned". Scope and the four definition decisions are under Current Position above.

**Research: 4 of 4 COMPLETE, all committed.** Session limits killed researchers twice; no work was lost
the second time because the re-launched agents were told to write their file early and append.

- ✅ `.planning/research/FEATURES.md` (483 lines) — `a48de49`
- ✅ `.planning/research/PITFALLS.md` (878 lines) — `a48de49`
- ✅ `.planning/research/ARCHITECTURE.md` (786 lines) — `81bf028`
- ✅ `.planning/research/STACK.md` (732 lines) — `9153969`
- ⏳ `.planning/research/SUMMARY.md` — synthesizer running 2026-08-26

### Research findings that CHANGE the milestone as defined

**1. Requirements must not say "BM25".** `pg_search` (ParadeDB) is not in Supabase's extension build
manifest and cannot be installed. The lexical arm will be `ts_rank_cd` or PGroonga scoring — neither is
BM25. The milestone was defined saying "BM25 + вектор + RRF"; the mechanism changes, the intent does not.

**2. Bulgarian stemming moves to the application layer.** Every data-driven Postgres dictionary template
(`ispell`/hunspell, `synonym`, `thesaurus`, and `simple`'s stop-word file) needs files in
`$SHAREDIR/tsearch_data` on the DB server filesystem, which Supabase does not expose. **And there is no
maintained Bulgarian stemmer on npm** — `bulstem`, `bulgarian-stemmer`, `node-bulstem`, `nlp-bg` are all
404, and Snowball has no Bulgarian algorithm. STACK.md recommends starting with truncation stemming
(prefix normalisation at N≈5) in `lib/rag/text/`, applied symmetrically at index and query time, with
BulStem (Nakov 2003) as the documented escalation rather than the starting point.

**3. The reranker is nearly free.** `rerank()` is already exported by the installed `ai@7.0.73` and
`@ai-sdk/gateway@4.0.59` is already deduped in the tree. `cohere/rerank-v3.5` via Vercel AI Gateway =
zero new npm packages and zero new vendor accounts. **Cohere is the only reranker vendor that names
Bulgarian in its own documentation.** This materially de-risks the agreed in-phase fallback lever.

**4. PGroonga is a third option nobody had costed.** `pgroonga@3.2.5` IS in Supabase's manifest with an
official docs page. Language-agnostic n-gram FTS — needs no stemmer at all. Worth one time-boxed session
as a third arm in the already-agreed "choose by measurement" comparison.

### Open disagreements between the research documents — each settled by a probe, not by argument

- **`client_id` placement.** STACK.md § "Where this document DISAGREES" argues a predicate on the JOINED
  `documents` table cannot be pushed into the HNSW index scan, so `hnsw.iterative_scan` (PITFALLS' own
  recommended fix for under-return) cannot compensate — therefore **denormalise `client_id` onto `chunks`**
  mirroring `tenant_id`. Settled by one `explain (analyze, buffers)`. **Decides the shape of the Phase 6
  migration.**

- **`iterative_scan` mode.** PITFALLS recommends `relaxed_order`; STACK recommends `strict_order` because
  RRF consumes rank positions and approximate ranks corrupt the reciprocal curve where it is steepest.

- **pgvector version** — STACK read 0.8.2 from the build manifest; confirm with
  `select extversion from pg_extension where extname='vector';`. `iterative_scan` needs ≥ 0.8.0.

### Three corrections ARCHITECTURE.md made to the sibling research, by reading the code

1. **The `match_chunks` single-call-site boundary test does NOT exist.** `tests/llm-boundary.test.mjs`
   covers only generation- and embedding-SDK imports. PITFALLS said to "extend" it — it is a **create**
   task.

2. **`scripts/retrieval-verify.mjs` assertion 1 already does the `pg_proc` check** PITFALLS asked for, and
   more — including a 4-fragment body-drift check whose fragment list contains
   `order by c.embedding <=> p_query_embedding`. **Fusion deletes that line, so the script will fail**, and
   the reflex to weaken it is exactly what its own docblock warns against.

3. **The "required `tenantId` argument" pattern described in PROJECT.md is not what the code does** —
   `lib/rag/store/chunks.ts` resolves tenancy via `getTenantId()` and takes no tenant argument. So
   `clientScope` introduces a genuinely NEW parameter-passing pattern, which is more Phase 6 work than
   the milestone definition assumed.

### The two risks to plan against

- **The gate can be passed dishonestly.** Adding lexical matching to a system where lexical overlap
  already predicts retrieval success will raise the fixture score *by construction* — the fixtures were
  authored by paraphrasing, which is the very signal a lexical arm recovers. A falsification strategy has
  to be in the plan, not added afterwards.

- **A threshold over an RRF fused score may be meaningless.** `fused = Σ 1/(k+rank)` depends on rank only,
  so a chunk topping both arms scores `2/61 = 0.0328` whether or not the question is answerable.
  ARCHITECTURE.md § 1.5 gives six options and NO recommendation, and names "close `CHAT-04` as still
  unmet" as a legitimate outcome. Do not let a planner collapse this into a confident pick.

**Remaining steps of the workflow:** SUMMARY.md → scope requirements into REQUIREMENTS.md with REQ-IDs
(wording corrected per finding 1) → spawn the roadmapper for Phases 5 and 6 → commit.

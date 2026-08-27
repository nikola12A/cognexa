# Phase 5: Hybrid Lexical + Vector Retrieval, on a Deterministic Instrument - Context

**Gathered:** 2026-08-27
**Status:** Ready for planning

<domain>
## Phase Boundary

Bulgarian retrieval reaches a sellable hit rate on the frozen 40-question set — via a lexical
arm fused with the existing vector arm using Reciprocal Rank Fusion — and every number that
says so is reproducible, comparable and reported in full. Refusal stops depending solely on
the model's own abstention marker.

The phase has a **hard internal sequence** (ROADMAP.md § Hard internal sequence). It is a
dependency chain, not a preference: (1) deterministic harness → (2) baseline re-confirmed on
the new instrument, which blocks every retrieval change → (3) lexical arm measured alone and
past its positive control → (4) RRF fusion in SQL + refusal-signal measurement → (5)
implementation freeze, then held-out authoring, then the statistical-honesty gate.

Out of this phase: per-client scoping (Phase 6), auth/RLS, OCR, background workers, any
user-facing retrieval toggle.

</domain>

<decisions>
## Implementation Decisions

### Corpus and freezing (HARN-03, EVAL-07)

- **D-01:** The frozen corpus is **rebuilt from files committed in git**, not fingerprinted
  from whatever currently sits in the hosted database. A script deletes and re-runs exactly N
  named documents through the real pipeline. Rationale: the hosted database was found
  completely empty once during Phase 3; a corpus that exists only as the residue of manual
  uploads is a baseline that can evaporate. With this decision the baseline is restorable with
  one command.
- **D-02:** The gate is measured **with `document_title` scoping**, exactly as the v1.0
  baseline was. Only then are 0.750 and 0.600 / 0.550 the same measurement, and only then does
  McNemar compare the same task before and after. Measuring unscoped would silently fold
  corpus growth into the retrieval number — Phase 4 already observed unscoped EN→BG collapse
  from 0.600 to 0.300 purely from corpus growth.
- **D-03:** The evaluation runs against its **own `tenant_id`**, separate from the tenant the
  UI writes to. Consequence: the user can keep uploading demo documents for sales
  conversations without breaking the corpus fingerprint and stalling the phase. The schema is
  already multi-tenant, so this costs a seed row, not a migration.
  - **Architectural consequence the planner must not miss:** `getTenantId()` resolves tenancy
    from the environment, and **no helper under `lib/rag/store/` takes a tenant argument
    today** (`research/ARCHITECTURE.md` § C3). An eval tenant therefore requires a way to pass
    the tenant explicitly down the retrieval path. This is a small but genuinely new
    parameter-passing shape in `lib/rag/`, and it is the same shape Phase 6 will need for
    `clientScope`. Designing it once, here, is deliberate.
- **D-04:** The frozen 40 are exactly the existing **20 `prilojenie-6` questions + 20 НАП
  (`MAP_Guidance_BG.pdf`) questions**, unchanged — the same questions that produced 0.600 and
  0.550. Not one word is edited for the remainder of the milestone.
- **D-05:** Fixtures, committed baseline result files and the frozen query-embedding cache
  move to **`eval/` at the repository root** (`eval/fixtures/`, `eval/baselines/`,
  `eval/cache/`). They are product assets, not phase documentation: Phase 6 re-runs them
  (SCOPE-15), and today they are scattered across two different phase directories.

### The held-out set (EVAL-03 — blocks the gate)

- **D-06:** The 20+ held-out questions are authored against **the same two Bulgarian
  documents** already in the corpus. What is being measured is overfitting to the 40
  questions, not generalisation to a new genre — and this removes the dependency on a
  user-supplied document, which slipped twice (Phase 3 and Phase 4) and cost the project a
  measurement each time.
- **D-07:** Authoring protocol: **Claude drafts 30 candidates, the user selects 20 and
  rewords each one in their own words.** The rewording is a required step, not an option.
  Phase 3's precedent is recorded and is the reason: 20 questions were approved with **zero
  rewrites**, which is materially weaker than a human rephrasing. Paraphrase is also what
  breaks the lexical overlap that would otherwise inflate recall by construction — the central
  honesty risk named in `research/PITFALLS.md`.
- **D-08:** Declared composition: **10 concrete + 10 conceptual**, labelled in the fixture.
  Measured in v1.0: misses cluster on conceptual questions (roles, rights, "do I lose the
  option") and hits cluster on concrete ones (a count, a currency, an email, a named
  exception). Without a declared mix, an accidentally all-concrete held-out set would pass the
  gate while meaning nothing. The labels also make the EVAL-04 subgroup non-regression check
  runnable on the held-out set, not only on the 40.
- **D-09:** Mechanical protection against an accidental early run. The held-out fixture
  carries `approved_by` and `frozen_at_commit` fields; the runner **refuses to score** if
  either is absent, or if the fixture's own commit is not an ancestor of the implementation
  freeze commit. Same mechanism as Phase 3's `--preflight-only` and Phase 4's
  `PREFLIGHT: _blocked`. Discipline alone has failed twice in this project and is recorded as
  having failed.
- **D-10:** If the 40 reach ≥ 0.75 but the held-out set does not, **the phase does not pass**.
  It closes as `gate: fail — accept` with both numbers reported and the divergence named as
  overfitting. There is no second held-out set and no second round of tuning: a second attempt
  costs exactly the property the held-out set exists to provide.

### If the gate falls short (EVAL-02, FUSE-08)

- **D-11:** The declared configuration budget is **m ≤ 5 measurements of recall@5 on the 40**,
  each logged with its configuration and date. Tuning happens against **MRR and recall@10**,
  which move continuously; recall@5 is reserved for gating. `research/PITFALLS.md` computed
  that a system with true recall 0.625 passes a 0.75 gate 76% of the time at m = 20.
- **D-12:** If fusion alone falls short, the **cross-encoder reranker is applied and ships in
  the live product**, not only in the eval harness. A gate number produced by a configuration
  the customer does not receive describes a system that does not exist. Its per-question cost
  and its effect on TTFT are measured on the deployed URL and recorded alongside the gate.
- **D-13:** If fusion **and** the reranker both fall short: **honest `gate: fail — accept`
  with the full numbers, then straight on to Phase 6.** No BulStem port in this phase
  (`LEX-08` stays in Future). Per-client scoping is what unlocks the outreach, and scoping
  itself narrows the search space, so it also plausibly raises precision on its own.

### Refusal (REFUSE-01…04)

- **D-14:** Directional preference for signal selection: **a confident wrong answer is worse
  than an unnecessary refusal.** The buyer acts on the answer and answers to НАП. Where the
  measured distributions leave a choice, the signal is tuned toward refusal coverage.
- **D-15:** Hard ceiling on the trade, and it binds D-14: **the chosen signal must not worsen
  the currently measured false-refusal rate**, which is 0 of 14. A signal that refuses even
  one question whose answer is in the documents is not shipped. This is the concrete form of
  REFUSE-03: the false-refusal arm is measured in the same run, not afterwards.
- **D-16:** If none of the four candidate signals separates the answerable and unanswerable
  populations, **gate 1 stays exactly as it is and `CHAT-04` is recorded as honestly unmet**,
  with the measured distributions committed as evidence. This is REFUSE-04's second passing
  outcome, and it is a passing outcome. Gate 1 is not deleted — losing it would make the model
  the only refusal net by architecture rather than by measurement. `judgeRelevance()` is still
  built as an isolated, pure, unit-testable function, so a future signal is a one-function
  change.
- **D-17:** `MIN_SIMILARITY` stays at **0.16** and is not raised to make gate 1 fire. It was
  deliberately set below the strict Phase 3 value (0.1921) because a correct chunk was
  retrieved at 0.1665. Raising it trades a real miss for a cosmetic gate.
- **D-18:** Candidate signals to measure side by side (the researcher may substitute better
  ones, but must measure four and report all four): top-1 vector similarity (today's signal,
  known dead for Bulgarian — included as the control), top-1 lexical score from the new arm,
  cross-arm agreement (how many of top-k appear in both arms' top-k), and query-term coverage
  (fraction of the query's normalised lexical terms present anywhere in the retrieved set).
  A fused RRF score is **not** a candidate on its own: it is rank-derived and near-constant at
  the top of any ranking.

### Claude's Discretion

- The exact form of the `/search` three-rank drill-down (FUSE-04) — builder-facing page, no
  customer surface.
- The tie-break rule between `tsvector` + `ts_rank_cd` and `pg_trgm` `strict_word_similarity`
  when the measured difference is within noise. Precedent from Phase 3's `-small` / `-large`
  decision applies: when the difference is noise, the cheaper and simpler option wins.
- Whether the Phase 6 `explain (analyze, buffers)` probe (SCOPE-14) is run during this phase's
  step 2. ROADMAP.md recommends it; it stays a recommendation, not a Phase 5 deliverable.
- Truncation-stemming length, chosen by the declared MRR sweep (LEX-06) — never on recall@5.
- Naming of the new SQL function and the migration file.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Phase definition and requirements
- `.planning/ROADMAP.md` § Phase 5 — goal, five success criteria, the **Hard internal
  sequence**, the wording constraint, and the recorded decision not to split the harness into
  its own phase
- `.planning/REQUIREMENTS.md` — all 34 Phase 5 requirements (HARN-01…07, LEX-01…07,
  FUSE-01…09, REFUSE-01…04, EVAL-01…07), the § Wording note, § Out of Scope, and the
  traceability table's **Sequence** column
- `.planning/STATE.md` — current position, the two roadmap decisions recorded rather than
  applied, and the accumulated per-phase decision log

### Research (all four documents disagree with each other in load-bearing places)
- `.planning/research/SUMMARY.md` — the synthesis, § Where the Research Disagrees, § The
  Statistical Floor, § Hard Platform Constraints That Change Requirement Wording
- `.planning/research/STACK.md` § 1.1 — why `pg_search`/ParadeDB is not installable, PGroonga
  availability, `unaccent` inertness on Bulgarian, the `hnsw.iterative_scan` `strict_order`
  argument
- `.planning/research/ARCHITECTURE.md` § 0.3 (corrections C1/C2/C3), § 4 build order, and the
  refusal-signal options section — explicitly presented as options, not a pick
- `.planning/research/PITFALLS.md` § 0 — the Wilson CIs, the McNemar framing, the
  best-of-m selection-bias simulation, and the fixture-inflation-by-construction argument
- `.planning/research/FEATURES.md` — the near-zero user-facing surface of hybrid retrieval

### Measured evidence this phase must reproduce or explain
- `.planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/03-RESULTS.md`
  §3/§5/§7/§8 — the 0.600 baseline, inverted Bulgarian similarity populations, hub chunks,
  and the lexical-overlap-is-the-strongest-predictor finding
- `.planning/phases/04-rag-chat-citations-the-refusal-gate/04-RESULTS.md` — the passing gate,
  TTFT distributions, and gate 1 firing 0/6 on real unanswerable questions in both languages
- `.planning/phases/03-…/03-CONTEXT.md` — D-14/D-15 threshold calibration rules, D-18 the
  user-reviews-questions rule, the `content_hash` fixture key
- `.planning/phases/04-…/04-CONTEXT.md` — the two-gate refusal design and the ban on showing
  any numeric confidence to the user

### Existing code the phase modifies
- `lib/rag/retrieve/index.ts` — the documented single call site for the retrieval RPC
- `supabase/migrations/0001_init.sql` — `match_chunks`, the HNSW index, pinned
  `hnsw.ef_search`
- `scripts/eval-retrieval.mjs` — the current measuring instrument, its fixture schema, and its
  three design rules (`content_hash` key, `minSimilarity: 0`, refuse-a-stale-fixture)
- `scripts/retrieval-verify.mjs` — the `pg_proc` drift assertions that FUSE-06 must **update,
  never weaken**
- `lib/rag/store/chunks.ts` — `listChunkHeadingPaths`, the second read outside the retrieval
  function
- `tests/llm-boundary.test.mjs` — the existing boundary test; note C1: it does **not** enforce
  single-call-site discipline for `match_chunks`, so FUSE-05 creates a new test

### Process
- `.planning/RETROSPECTIVE.md` — carried lessons, including the recurring
  prescribed-prose-defeats-its-own-grep defect (15+ occurrences across v1.0)
- `CLAUDE.md` — locked stack, constraints, the `lib/rag/` modularity rule

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `scripts/eval-retrieval.mjs` (424 lines): already keys fixtures on `content_hash` (survives
  reprocessing and re-embedding), already forces `minSimilarity: 0` so the threshold cannot
  circularly truncate the candidate list, already refuses to score a stale fixture, and
  already supports `--preflight-only`. The determinism work is an **extension** of this file,
  not a rewrite.
- `scripts/retrieval-verify.mjs` (517 lines): already asserts exactly one `match_chunks`,
  `SECURITY INVOKER`, pinned `ef_search`, and a 4-fragment body-drift check. This is the
  strongest existing safety net and the fusion migration **will** break its fragment list.
- `scripts/chat-refusal-verify.mjs` and `scripts/chat-ttft.mjs`: both carry permanent
  `--self-test` paths that drive the real classifier/parser over recorded SSE frames, plus a
  gate-1 control probe that exists precisely because gate 1 fires 0/6 — the non-vacuity
  discipline these establish is the model for the new refusal-signal measurement.
- `lib/rag/text/` (`normalize.ts`, `language.ts`, `tokens.ts`, `dewrap.ts`,
  `sentences.ts`): the Bulgarian text handling already in place, including
  Cyrillic-safe normalisation. `normalizeForLexical()` belongs here.
- Existing eval fixtures in `.planning/phases/03-…/eval/` (7 files) and committed results in
  `.planning/phases/04-…/eval/results/` — the baseline data being re-confirmed.

### Established Patterns
- **Single call site, enforced by docblock only.** `lib/rag/retrieve/index.ts` declares itself
  "THE only file in this repository that names `match_chunks`" — but nothing tests it
  (correction C1). FUSE-05 creates that test.
- **Similarity math lives exclusively in SQL.** No file under `lib/rag/retrieve/` contains
  distance math, so the "higher is better" sign can only be wrong in one line of the
  migration. RRF must follow the same rule: computed in SQL, with a TypeScript reference
  implementation for unit tests only (FUSE-03).
- **Tenancy resolved internally, never passed.** `getTenantId()` reads the environment; no
  store helper takes a tenant argument. D-03 and Phase 6's `clientScope` both need this to
  change.
- **Primitives land in one plan, the requirement closes where it becomes observable.** Nine
  recorded instances across v1.0. Expect the same here: LEX-01/LEX-02 will exist before
  LEX-03 can measure anything.
- **`serialize embeddings as `JSON.stringify` across PostgREST`** — a raw `number[]` will not
  cast to `vector`.
- **Prescribed prose defeating its own grep acceptance criterion** — 15+ occurrences in v1.0,
  named in RETROSPECTIVE.md as a planning-time smell. This phase adds a forbidden word
  ("BM25") that will appear in *reasoning* about the phase, which makes the trap more likely,
  not less.

### Integration Points
- `lib/rag/retrieve/index.ts` → the new fusion RPC replaces the `match_chunks` call; the
  superseded signature is explicitly dropped (FUSE-07) so no unscoped overload survives.
- `lib/rag/retrieve/types.ts` → `RetrievedChunk` gains the per-arm rank/score columns; this
  type is consumed by `/search`, `POST /api/search`, `POST /api/chat` and the citation layer,
  so the shape change ripples.
- `app/(dashboard)/search/` → the three-rank drill-down (FUSE-04).
- `app/api/chat/route.ts` → gate 1 currently thresholds on `similarity`; it becomes a call
  into `judgeRelevance()`.
- `supabase/migrations/` → currently exactly one migration (`0001_init.sql`); this phase adds
  the lexical columns, the GIN index and the fusion function.
- `package.json` scripts → `eval:compare` is new; `eval:retrieval` and `retrieval:verify`
  change.

</code_context>

<specifics>
## Specific Ideas

- On the honesty question, the user chose the strict option at every fork: rebuild the corpus
  rather than fingerprint it, reword every held-out question rather than approve a draft, cap
  the configuration budget at 5, block the phase on a held-out miss, and refuse to raise
  `MIN_SIMILARITY` to make a gate fire. Downstream agents should read a proposal that
  weakens any of these as a deviation requiring explicit approval, not as an optimisation.
- The user's framing on refusal: an accountant acts on the answer and answers to НАП for it.
  That is why a wrong answer outranks a refusal in cost — but it does not license shipping a
  signal that refuses answerable questions (D-15), because UAT 12 already showed what a
  refusal on a valid Bulgarian question looks like in front of a person.
- The business trigger is unchanged and sits behind Phase 6, not this phase: outreach emails
  go out the day per-client scoping is on production and passes measurement.

</specifics>

<deferred>
## Deferred Ideas

- **A new Bulgarian accounting document as the held-out corpus** — considered and rejected for
  this phase (D-06). It would measure genre generalisation and overfitting in one number, and
  it reintroduces the user-supplied-document dependency that stalled Phases 3 and 4. Belongs
  in a later quality round, with its own fixture set.
- **A ported BulStem implementation** (`LEX-08`) — stays in REQUIREMENTS.md § Future. Runs
  only if truncation stemming's positive control passes but recall does not move, and even
  then not in this phase (D-13).
- **Per-scope retrieve-then-fuse** (`FUSE-10`) — Phase 6, and only if SCOPE-15 measures
  shared-document top-k crowding. It is a hypothesis with zero data today.
- **Client-scoped evaluation fixtures** (`EVAL-08`) — Future.
- **A second held-out set as a retry after a failed one** — explicitly rejected (D-10).
- **Raising the 20 MB upload cap** — unrelated to this phase, carried in the project's
  deferred list; needs the background worker (`QUAL-06`) first.

</deferred>

---

*Phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument*
*Context gathered: 2026-08-27*

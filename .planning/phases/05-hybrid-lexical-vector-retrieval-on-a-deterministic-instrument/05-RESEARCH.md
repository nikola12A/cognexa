# Phase 5: Hybrid Lexical + Vector Retrieval, on a Deterministic Instrument — Research

**Researched:** 2026-08-27
**Domain:** Bulgarian lexical retrieval in PostgreSQL on Supabase · Reciprocal Rank Fusion in SQL · deterministic retrieval evaluation · paired statistical inference at n=40 · refusal-signal selection
**Confidence:** HIGH on the codebase inventory, the SQL mechanics, the Postgres/pg_trgm behaviour and the AI SDK surface (all verified by reading source or official docs) · MEDIUM on PGroonga's Cyrillic tokenisation (upgraded from the prior LOW — see § 3.4) · MEDIUM-LOW on truncation-stemming length and on reranker quality for Bulgarian (unmeasurable without running it)

> **WORDING CONSTRAINT — BINDING, AND IT APPLIES TO THIS FILE TOO.**
> The mechanism is **"hybrid lexical + vector, fused with RRF."** The four-character name of the
> term-frequency-saturated ranking algorithm that ParadeDB's `pg_search` provides **does not appear
> anywhere in this document**, deliberately, and must not appear in any plan, task, commit message,
> code comment or outreach copy. That extension is absent from Supabase's build manifest and is not
> installable (`research/STACK.md` § 1.1). It is referenced here only as *the thing that is
> unavailable*.
>
> **This is also a trap warning.** `RETROSPECTIVE.md` records 15+ occurrences of *prescribed prose
> defeating its own grep acceptance criterion*. A phase that adds a forbidden word makes that trap
> more likely, not less: any plan that both (a) prescribes a docblock explaining why the word is
> banned and (b) greps for its absence will fail its own criterion. **Write the rule once, in the
> plan; do not prescribe a code comment that names the banned token.**

---

## Summary

This phase is five dependent steps, and almost all of the risk is in getting the *order* right rather
than the *code* right. The code is small: one migration, one ~40-line TypeScript normaliser, one
~15-line pure RRF function, four or five script extensions. The measurement discipline around it is
the deliverable.

Three findings change the shape of the plan relative to the prior research:

1. **The candidate-depth parameters must be decoupled from `p_match_count`.** Supabase's own hybrid
   recipe sizes each arm as `least(match_count, 30) * 2`. If Phase 5 copies that, `recall@5`,
   `recall@10` and `recall@20` measure **three different retrieval systems**, and HARN-06 becomes
   meaningless. Fix arm depth at a declared constant, independent of `match_count`.
2. **Supabase's recipe computes `row_number()` over the whole matching set, which defeats the HNSW
   index.** A window function over `embedding <=> q` forces a full sort; the ANN index is only used
   when there is an `ORDER BY … LIMIT`. Invisible at 143 chunks, fatal later. The correct shape is
   an inner `ORDER BY … LIMIT depth` subquery with `row_number()` applied **outside** it (§ 4.2).
3. **The deterministic tiebreak should be `(document_id, chunk_index)`, not `c.id`.** Both sibling
   research documents recommend `c.id`. But `replaceChunks` issues fresh uuids on every reprocess,
   so a `c.id` tiebreak reorders ties after any re-seed — and D-01 mandates re-seeding the corpus
   from git. `chunks_doc_index_key unique (document_id, chunk_index)` already exists, so that pair
   is a **total order that survives reprocessing**. One migration line, and it removes a class of
   false "non-determinism" the phase would otherwise chase (§ 2.4).

Beyond those: PGroonga's time-box is now more likely to pay off than the prior research assumed
(Groonga bigram-tokenises **non-ASCII** and word-splits **ASCII**; Cyrillic is non-ASCII), `pg_trgm`
provably works on Cyrillic via a CRC32 hash of multi-byte characters, three existing scripts hard-code
fixture paths that D-05's move to `eval/` will break, and the existing `llm-boundary.test.mjs` would
**not** catch a reranker landing inside `lib/rag/retrieve/`.

**Primary recommendation:** Build the instrument first and prove it identical three times before
touching retrieval; put the lexical arm's normalisation in one TypeScript function that writes a
`content_norm` column and produces the query terms; index that same column two ways so the
`tsvector`-vs-trigram comparison is a one-line index swap rather than two migrations; fuse in one
SQL function that returns both arms' ranks; and treat every number as unreportable until it carries
`N/40`, `b`, `c`, a McNemar p-value and the count of configurations tried.

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Corpus and freezing (HARN-03, EVAL-07)**

- **D-01:** The frozen corpus is **rebuilt from files committed in git**, not fingerprinted from
  whatever currently sits in the hosted database. A script deletes and re-runs exactly N named
  documents through the real pipeline. Rationale: the hosted database was found completely empty once
  during Phase 3; a corpus that exists only as the residue of manual uploads is a baseline that can
  evaporate. With this decision the baseline is restorable with one command.
- **D-02:** The gate is measured **with `document_title` scoping**, exactly as the v1.0 baseline was.
  Only then are 0.750 and 0.600 / 0.550 the same measurement, and only then does McNemar compare the
  same task before and after. Measuring unscoped would silently fold corpus growth into the retrieval
  number — Phase 4 already observed unscoped EN→BG collapse from 0.600 to 0.300 purely from corpus
  growth.
- **D-03:** The evaluation runs against its **own `tenant_id`**, separate from the tenant the UI
  writes to. Consequence: the user can keep uploading demo documents for sales conversations without
  breaking the corpus fingerprint and stalling the phase. The schema is already multi-tenant, so this
  costs a seed row, not a migration.
  - **Architectural consequence the planner must not miss:** `getTenantId()` resolves tenancy from the
    environment, and **no helper under `lib/rag/store/` takes a tenant argument today**
    (`research/ARCHITECTURE.md` § C3). An eval tenant therefore requires a way to pass the tenant
    explicitly down the retrieval path. This is a small but genuinely new parameter-passing shape in
    `lib/rag/`, and it is the same shape Phase 6 will need for `clientScope`. Designing it once, here,
    is deliberate.
- **D-04:** The frozen 40 are exactly the existing **20 `prilojenie-6` questions + 20 НАП
  (`MAP_Guidance_BG.pdf`) questions**, unchanged — the same questions that produced 0.600 and 0.550.
  Not one word is edited for the remainder of the milestone.
- **D-05:** Fixtures, committed baseline result files and the frozen query-embedding cache move to
  **`eval/` at the repository root** (`eval/fixtures/`, `eval/baselines/`, `eval/cache/`). They are
  product assets, not phase documentation: Phase 6 re-runs them (SCOPE-15), and today they are
  scattered across two different phase directories.

**The held-out set (EVAL-03 — blocks the gate)**

- **D-06:** The 20+ held-out questions are authored against **the same two Bulgarian documents**
  already in the corpus. What is being measured is overfitting to the 40 questions, not generalisation
  to a new genre — and this removes the dependency on a user-supplied document, which slipped twice
  (Phase 3 and Phase 4) and cost the project a measurement each time.
- **D-07:** Authoring protocol: **Claude drafts 30 candidates, the user selects 20 and rewords each
  one in their own words.** The rewording is a required step, not an option. Phase 3's precedent is
  recorded and is the reason: 20 questions were approved with **zero rewrites**, which is materially
  weaker than a human rephrasing. Paraphrase is also what breaks the lexical overlap that would
  otherwise inflate recall by construction — the central honesty risk named in `research/PITFALLS.md`.
- **D-08:** Declared composition: **10 concrete + 10 conceptual**, labelled in the fixture. Measured in
  v1.0: misses cluster on conceptual questions (roles, rights, "do I lose the option") and hits cluster
  on concrete ones (a count, a currency, an email, a named exception). Without a declared mix, an
  accidentally all-concrete held-out set would pass the gate while meaning nothing. The labels also
  make the EVAL-04 subgroup non-regression check runnable on the held-out set, not only on the 40.
- **D-09:** Mechanical protection against an accidental early run. The held-out fixture carries
  `approved_by` and `frozen_at_commit` fields; the runner **refuses to score** if either is absent, or
  if the fixture's own commit is not an ancestor of the implementation freeze commit. Same mechanism as
  Phase 3's `--preflight-only` and Phase 4's `PREFLIGHT: _blocked`. Discipline alone has failed twice
  in this project and is recorded as having failed.
- **D-10:** If the 40 reach ≥ 0.75 but the held-out set does not, **the phase does not pass**. It
  closes as `gate: fail — accept` with both numbers reported and the divergence named as overfitting.
  There is no second held-out set and no second round of tuning: a second attempt costs exactly the
  property the held-out set exists to provide.

**If the gate falls short (EVAL-02, FUSE-08)**

- **D-11:** The declared configuration budget is **m ≤ 5 measurements of recall@5 on the 40**, each
  logged with its configuration and date. Tuning happens against **MRR and recall@10**, which move
  continuously; recall@5 is reserved for gating. `research/PITFALLS.md` computed that a system with
  true recall 0.625 passes a 0.75 gate 76% of the time at m = 20.
- **D-12:** If fusion alone falls short, the **cross-encoder reranker is applied and ships in the live
  product**, not only in the eval harness. A gate number produced by a configuration the customer does
  not receive describes a system that does not exist. Its per-question cost and its effect on TTFT are
  measured on the deployed URL and recorded alongside the gate.
- **D-13:** If fusion **and** the reranker both fall short: **honest `gate: fail — accept` with the
  full numbers, then straight on to Phase 6.** No BulStem port in this phase (`LEX-08` stays in
  Future). Per-client scoping is what unlocks the outreach, and scoping itself narrows the search
  space, so it also plausibly raises precision on its own.

**Refusal (REFUSE-01…04)**

- **D-14:** Directional preference for signal selection: **a confident wrong answer is worse than an
  unnecessary refusal.** The buyer acts on the answer and answers to НАП. Where the measured
  distributions leave a choice, the signal is tuned toward refusal coverage.
- **D-15:** Hard ceiling on the trade, and it binds D-14: **the chosen signal must not worsen the
  currently measured false-refusal rate**, which is 0 of 14. A signal that refuses even one question
  whose answer is in the documents is not shipped. This is the concrete form of REFUSE-03: the
  false-refusal arm is measured in the same run, not afterwards.
- **D-16:** If none of the four candidate signals separates the answerable and unanswerable
  populations, **gate 1 stays exactly as it is and `CHAT-04` is recorded as honestly unmet**, with the
  measured distributions committed as evidence. This is REFUSE-04's second passing outcome, and it is a
  passing outcome. Gate 1 is not deleted — losing it would make the model the only refusal net by
  architecture rather than by measurement. `judgeRelevance()` is still built as an isolated, pure,
  unit-testable function, so a future signal is a one-function change.
- **D-17:** `MIN_SIMILARITY` stays at **0.16** and is not raised to make gate 1 fire. It was
  deliberately set below the strict Phase 3 value (0.1921) because a correct chunk was retrieved at
  0.1665. Raising it trades a real miss for a cosmetic gate.
- **D-18:** Candidate signals to measure side by side (the researcher may substitute better ones, but
  must measure four and report all four): top-1 vector similarity (today's signal, known dead for
  Bulgarian — included as the control), top-1 lexical score from the new arm, cross-arm agreement (how
  many of top-k appear in both arms' top-k), and query-term coverage (fraction of the query's
  normalised lexical terms present anywhere in the retrieved set). A fused RRF score is **not** a
  candidate on its own: it is rank-derived and near-constant at the top of any ranking.

### Claude's Discretion

- The exact form of the `/search` three-rank drill-down (FUSE-04) — builder-facing page, no customer
  surface.
- The tie-break rule between `tsvector` + `ts_rank_cd` and `pg_trgm` `strict_word_similarity` when the
  measured difference is within noise. Precedent from Phase 3's `-small` / `-large` decision applies:
  when the difference is noise, the cheaper and simpler option wins.
- Whether the Phase 6 `explain (analyze, buffers)` probe (SCOPE-14) is run during this phase's step 2.
  ROADMAP.md recommends it; it stays a recommendation, not a Phase 5 deliverable.
- Truncation-stemming length, chosen by the declared MRR sweep (LEX-06) — never on recall@5.
- Naming of the new SQL function and the migration file.

### Deferred Ideas (OUT OF SCOPE)

- **A new Bulgarian accounting document as the held-out corpus** — considered and rejected for this
  phase (D-06). It would measure genre generalisation and overfitting in one number, and it
  reintroduces the user-supplied-document dependency that stalled Phases 3 and 4. Belongs in a later
  quality round, with its own fixture set.
- **A ported BulStem implementation** (`LEX-08`) — stays in REQUIREMENTS.md § Future. Runs only if
  truncation stemming's positive control passes but recall does not move, and even then not in this
  phase (D-13).
- **Per-scope retrieve-then-fuse** (`FUSE-10`) — Phase 6, and only if SCOPE-15 measures shared-document
  top-k crowding. It is a hypothesis with zero data today.
- **Client-scoped evaluation fixtures** (`EVAL-08`) — Future.
- **A second held-out set as a retry after a failed one** — explicitly rejected (D-10).
- **Raising the 20 MB upload cap** — unrelated to this phase, carried in the project's deferred list;
  needs the background worker (`QUAL-06`) first.

</user_constraints>

---

<phase_requirements>
## Phase Requirements

Grouped by the **hard internal sequence** (ROADMAP.md), because that order is a dependency chain.

### Step 1 — Deterministic harness

| ID | Description | Research support |
|----|-------------|------------------|
| HARN-01 | Repeated eval run on unchanged corpus + code is bit-identical, compared on ranks and `content_hash` | § 2.5 (comparison key), § 2.1 (cause list), § 2.4 (tiebreak) |
| HARN-02 | Query embeddings frozen in a committed cache | § 2.2 — cache key, file shape, wiring via `SearchOptions.queryVector`, honest correction on `encoding_format` |
| HARN-03 | Corpus fingerprint asserted before scoring; refuse on drift | § 2.3 — the exact SQL, and the corpus-vs-config split that stops the harness halting on intended changes |
| HARN-04 | Deterministic secondary sort key threaded through fusion | § 2.4 — use `(document_id, chunk_index)`, in **three** places, not `c.id` |
| HARN-05 | `eval:compare` reports a named A/B between two committed baseline files | § 6.2, § 6.3 — output contract, McNemar, named improved/regressed lists |
| HARN-06 | recall@10 and @20 reported alongside @5 | § 2.6 — compute all three from **one** top-20 retrieval; fix arm depth independent of `match_count` or the three numbers describe three systems |
| EVAL-01 | `N/40` with `b`/`c` and McNemar p — never a bare `0.750` | § 6.1 — exact two-sided McNemar, JS implementation, Wilson CI |
| EVAL-05 | Hub-chunk histogram reported | § 6.4 |
| EVAL-07 | 40-question fixture set declared frozen | D-04, D-05; § 1.3 file move and the three scripts it breaks |

### Step 2 — Baseline re-confirmation (blocks every retrieval change)

| ID | Description | Research support |
|----|-------------|------------------|
| HARN-07 | 0.600 / 0.550 re-confirmed on the new instrument, **same questions failing** | § 2.7 — the divergence ladder, and what "explained in writing" must contain |
| EVAL-02 | Configuration search space declared in writing, dated, before the first gate run | § 6.5 — the enumerated space, m-count arithmetic, and what counts as a configuration |

Also at step 2 (cheap, and named in the roadmap): the platform probes in § 3.1 and § 3.4, the
lexical-overlap audit in § 6.6, and optionally SCOPE-14's `explain` probe.

### Step 3 — Lexical arm alone

| ID | Description | Research support |
|----|-------------|------------------|
| LEX-01 | One normalisation function produces indexed lexemes **and** query terms | § 3.2, § 3.3 — `normalizeForLexical`, the four asymmetry failure modes, the inflection unit test |
| LEX-02 | `content_norm` + `content_tsv` + GIN, backfilled for every chunk | § 3.3 (column shape), § 3.7 (backfill script, not a migration UPDATE) |
| LEX-03 | Lexical arm measured **alone**, before fusion | § 3.8 — standalone measurement mode and the complementarity ceiling |
| LEX-04 | Positive control: verbatim chunk copy retrieves that chunk at rank 1 | § 3.8 — exact control design, and why it must run before fusion exists |
| LEX-05 | Mechanism chosen by measurement: `ts_rank_cd` vs `pg_trgm`, PGroonga time-boxed | § 3.3, § 3.5, § 3.4 |
| LEX-06 | Truncation length swept on MRR, never on recall@5 | § 3.2, § 6.5 |
| LEX-07 | Bulgarian stop-word list vendored as data, merged with a corpus-derived list | § 3.6 — and why it is load-bearing rather than decoration under an OR-joined query |
| FUSE-05 | Committed boundary test: exactly one call site for the retrieval RPC and for direct `chunks` reads | § 5.3 — the existing test's shape, its exact gap, and the reranker hole |

### Step 4 — Fusion and refusal-signal measurement

| ID | Description | Research support |
|----|-------------|------------------|
| FUSE-01 | RRF inside a single SQL function | § 4.1, § 4.2 — full skeleton |
| FUSE-02 | Both arms' ranks and scores returned as columns | § 4.2 return shape, § 6.4 arm attribution |
| FUSE-03 | TypeScript reference implementation with unit tests | § 4.3 |
| FUSE-04 | `/search` shows lexical / vector / fused rank per result | § 5.4 |
| FUSE-06 | Schema-drift assertions **updated, never weakened** | § 5.2 — the exact lines that break and a stronger replacement |
| FUSE-07 | Superseded signature explicitly dropped | § 5.1 — `drop function`, the overload trap, `gen-types.mjs` line 82 |
| REFUSE-01 | Four candidate signals measured side by side | § 7.1, § 7.2 |
| REFUSE-02 | Decision in an isolated, pure, unit-testable function | § 7.4 |
| REFUSE-03 | False-refusal arm measured in the same run | § 7.3 — and the contaminated-population warning |

### Step 5 — Freeze, held-out, gate

| ID | Description | Research support |
|----|-------------|------------------|
| FUSE-08 | Cross-encoder reranker over top-20, if needed | § 8 |
| FUSE-09 | recall@5 ≥ 0.75 on the committed 40 | § 6 |
| REFUSE-04 | Gate 1 fires without the model **or** honestly unmet with distributions | § 7.3, § 7.5 |
| EVAL-03 | Held-out ≥ 20 BG questions, authored after freeze, run once, blocks the gate | § 9 — the mechanical freeze proof and the run-once receipt |
| EVAL-04 | Subgroup non-regression | § 6.4 |
| EVAL-06 | Every hit attributed to lexical / vector / fusion-only | § 6.4 — computable from the returned rank columns, no second query |

</phase_requirements>

---

## Project Constraints (from CLAUDE.md)

Directives extracted verbatim in substance; the planner must verify every task against these.

| Constraint | Consequence for this phase |
|---|---|
| **Next.js 16 App Router on Vercel, TypeScript, Tailwind — locked** | No framework change. `/search` edits are App Router server + client components. |
| **Supabase (Postgres + pgvector + Storage) — locked** | The lexical arm must be something Supabase can run. `pg_search`/ParadeDB is not installable (§ 3.1). |
| **OpenAI `gpt-5.4-mini` with `reasoningEffort: 'none'` via `openai.chat()` — locked** | Do **not** introduce an LLM into the retrieval path (§ 8.3). |
| **OpenAI `text-embedding-3-small`, 1536 dims — locked** | The vector arm is unchanged. No model swap is in scope; `-large` was executed and reverted in v1.0. |
| **Every table holding customer data has `tenant_id uuid not null`** | New columns land on `chunks`, which already has it. The eval tenant (D-03) is a seed row, not a schema change. |
| **All RAG logic under `lib/rag/`; `lib/ai/` reserved and empty** | `normalizeForLexical` → `lib/rag/text/`; `fuseRrf` → `lib/rag/retrieve/`; `judgeRelevance` → `lib/rag/retrieve/`. Nothing goes in `lib/ai/`. |
| **Each phase independently testable before the next starts** | The hard internal sequence is the in-phase form of this. |
| **Vercel 4.5 MB request body cap; 300 s duration with explicit `maxDuration`** | Not binding on this phase. `/api/chat` already sets `maxDuration = 60`; adding a reranker keeps it inside that. |
| **Migrations via Supabase CLI, committed to git, never authored in the dashboard** | `supabase/migrations/0002_*.sql`. Pushed with `supabase db push --db-url` — the CLI holds no access token (recorded Phase 1 decision). |
| **`import 'server-only'` at the top of anything touching the service-role key** | New store/retrieve modules follow the existing pattern. `lib/rag/text/` files must stay import-free of server-only so client components can use them (precedent: `language.ts` is imported by `AnswerBody`). |
| **Serialise embeddings as `JSON.stringify` across PostgREST** | Unchanged for the new RPC's `p_query_embedding`. |
| **`export const runtime = 'nodejs'` on RAG routes** | Unchanged. |
| **GSD workflow enforcement — no direct edits outside a GSD command** | Applies to execution, not to this document. |
| **Read `node_modules/next/dist/docs/` before writing Next.js code** | Applies to the `/search` FUSE-04 work. |

---

## Existing Codebase Inventory

Every path below was read, not inferred. Line numbers are from the files as they stand on `master`
at `a5b7094`.

### The retrieval path

| File | Shape today | What Phase 5 does to it |
|---|---|---|
| `supabase/migrations/0001_init.sql` | The **only** migration. `chunks` (L58-84) with `tenant_id` denormalised and a comment saying why; `chunks_embedding_hnsw_idx` (L92-95) `hnsw (embedding vector_cosine_ops) m=16 ef_construction=64`; `match_chunks` (L115-157) `security invoker`, `set search_path = public, extensions`, `set hnsw.ef_search = 100`, five stacked WHERE predicates, `order by c.embedding <=> p_query_embedding limit p_match_count` — **no tiebreak**; `revoke`/`grant` naming the full arg list (L159-161) | `0002_*.sql` adds `content_norm`, `content_tsv`, GIN index, the fusion function, and **drops** `match_chunks` by full signature |
| `lib/rag/retrieve/index.ts` (75 lines) | `searchChunks(opts)`. Docblock declares itself "THE only file in this repository that names 'match_chunks'" — **enforced by prose only**. Calls `getTenantId()` (L24), `embedQuery(opts.query)` (L27) **fresh on every call**, `.rpc('match_chunks', …)` (L35-46) with `JSON.stringify(vector)`, then a second read `listChunkHeadingPaths` (L58) | New RPC name; accept an optional frozen `queryVector`; accept an explicit tenant (D-03); map four new columns |
| `lib/rag/retrieve/types.ts` (34 lines) | `RetrievedChunk` with a single `similarity: number`; `SearchOptions { query, topK?, minSimilarity?, documentIds? }`; `SearchResult { results, tookMs }`. **No `server-only`**, deliberately — client components import the type | +4 fields; `similarity: number \| null`; `queryVector?`; tenant |
| `lib/rag/store/chunks.ts` (379 lines) | Every read/write of `chunks`. `replaceChunks` (L58) builds row objects at L76-91 — the natural place for `content_norm`. `listChunksNeedingEmbedding` (L201) is the **three-arm predicate** whose "a column default can lie" lesson the lexical backfill must copy. `findExistingContentHashes` (L332) is the eval's staleness check. `listChunkHeadingPaths` (L360) is the second, non-retrieval read. **No function takes a tenant argument** — all call `getTenantId()` | Add `content_norm` write; add a `listChunksNeedingLexical` predicate; thread an explicit tenant |
| `lib/rag/tenant.ts` (17 lines) | `getTenantId()` reads `DEFAULT_TENANT_ID`. Declares itself "the ONLY file allowed to read DEFAULT_TENANT_ID"; already `async` for the Milestone-2 auth seam | D-03's eval tenant enters here or via an explicit argument — see § 1.2 |
| `lib/rag/config.ts` (229 lines) | Every tunable. `MIN_SIMILARITY = 0.16` (L154) with a long measured justification; `SEARCH_DEFAULT_TOP_K = 8`; `EVAL_TOP_K = 5`; `EVAL_RECALL_AT_5_GATE = 0.8` | Add `RRF_K`, arm depths, `TS_RANK_NORMALIZATION`, truncation `N`, the stop-word list, `LEXICAL_NORMALIZER_VERSION`. **`EVAL_RECALL_AT_5_GATE` is 0.8 and the phase gate is 0.75** — see the trap in § 1.4 |
| `lib/database.types.ts` | `match_chunks` Args/Returns generated at L178-196 | Regenerate. `scripts/gen-types.mjs` L82 **hard-codes the string `'match_chunks'`** in its sanity gate — a rename breaks `npm run db:types` with a misleading error |

### The measuring instruments

| File | Shape today | What Phase 5 does to it |
|---|---|---|
| `scripts/eval-retrieval.mjs` (424 lines) | Three design rules in the docblock (L14-27): `content_hash` key, `minSimilarity: 0` always, refuse a stale fixture. Fixture schema documented at L29-55. `--preflight-only` (L120). `_blocked` refusal (L214-222). `document_title` → `documentId` scoping (L227-241). Stale-fixture refusal (L243-265). Sequential loop (L279-322) calling the real `searchChunks`. Summary object stamps `model`/`dims` only (L358-371). `StopRun` never calls `process.exit()` — a measured Windows/Node fix (L125-148). Ends by comparing against `EVAL_RECALL_AT_5_GATE` and printing a **D-21 model-swap instruction that is now obsolete** (L404-409) | **Extend, do not rewrite.** Add: fingerprint assertion, frozen-vector path, `--repeat N --assert-identical`, @5/@10/@20 from one retrieval, arm-rank records, subgroup labels, config stamp. Delete the obsolete D-21 message |
| `scripts/retrieval-verify.mjs` (517 lines) | 4 assertions. **A1** (L229-296): exactly one `public.match_chunks`, `proconfig` contains `hnsw.ef_search=100`, `search_path` includes `extensions`, `prosecdef === false`, and a **4-fragment body-drift list at L278-283** — one of which is `order by c.embedding <=> p_query_embedding`, which fusion deletes. **A2** (L298-394): sets `enable_seqscan=off`, `enable_sort=off` on a `max: 1` pool, EXPLAINs a **hand-written copy of the body** (`bodyFor(op)`, L344-353), asserts the plan names the HNSW index, with a **negative control** through `<->` and `<#>`. **A3** (L396-471): foreign-tenant chunk with an identical vector, plus a self-hit control. **A4** (L473-492): calling `match_chunks` without a tenant raises SQLSTATE 42883 | FUSE-06: update A1's fragment list and A2's body to the new function; add "zero `match_chunks`" (FUSE-07 mechanised). **The assertion count must go up, 4 → ≥ 6, not down** |
| `scripts/eval-corpus-dump.mjs` | `npm run eval:dump`; prints every chunk with the exact `content_hash`, computed with the same formula as the chunker and the eval | Reuse its read path for the corpus fingerprint |
| `scripts/chat-refusal-verify.mjs`, `chat-ttft.mjs`, `chat-probe.mjs` | Permanent `--self-test` paths over recorded SSE frames; `chat:refusal` carries a **gate-1 control probe** that exists precisely because gate 1 fires 0/6 | `chat:refusal` gains the answerable arm (REFUSE-03). **All three hard-code a fixture path under `.planning/phases/04-…/eval/` — see § 1.3** |
| `tests/llm-boundary.test.mjs` (169 lines) | Walks `lib/`, `app/`, `components/` for `.ts`/`.tsx`. `GENERATION_PATTERN = /@ai-sdk\/\|\bgpt-5\|openai\.chat\(/`, `EMBEDDING_PATTERN = /from ['"]openai['"]/`. Allow-list prefixes + **anti-vacuity assertions** (the walk finds > 50 files; `app/api/chat/route.ts` IS in the generation set; `lib/rag/embed/client.ts` IS in the embedding set) + a crossing assertion. Scope note: `tests/` is not walked, so the file cannot match itself | **Copy this structure verbatim** for the new `tests/rag-boundary.test.mjs` (FUSE-05). See the reranker gap in § 5.3 |

### The consumers of `RetrievedChunk`

`app/api/search/route.ts` (pass-through, returns `results` as-is) → `app/(dashboard)/search/page.tsx`
→ `components/search/SearchPanel.tsx`; and `app/api/chat/route.ts` (gate 1 at L142 is
`if (results.length === 0)`, sitting **above** the model call site and above the API-key pre-flight,
both deliberately) → `lib/rag/prompt/*` → `lib/rag/citations.ts` (which **must not** gain any score
field — the type forbids it and a test asserts `'similarity' in c === false`).

### The fixtures

| Path | Contents |
|---|---|
| `.planning/phases/03-…/eval/` | `eval-bg-prilojenie6.json` (20 pairs, scoped, `_anti_leakage_rule` documented), `eval-bg-niche.json` (20 pairs, НАП, scoped, with a long `_what_it_is_not` honesty note), `eval-unanswerable-bg.json` (15), `eval-unanswerable-en.json` (15), `eval-en-english-doc.json` (**4 pairs**), two cross-lingual fixtures (4 and 10 pairs) |
| `.planning/phases/03-…/eval/results/`, `.planning/phases/04-…/eval/results/` | Committed `--json` outputs — the baseline data being re-confirmed |
| `.planning/phases/04-…/eval/` | `chat-unanswerable.json`, `chat-language-pairs.json` — read by the three chat scripts |

**The frozen 40 (D-04) = `eval-bg-prilojenie6.json` + `eval-bg-niche.json`, both already scoped by
`document_title` (D-02), both already user-reviewed.**

---

## Standard Stack

**Zero new npm dependencies are required.** Verified in this repo's `node_modules` on 2026-08-27.

### Core (all already installed or built in)

| Technology | Version | Purpose | Why standard here |
|---|---|---|---|
| PostgreSQL FTS, `simple` config | built-in | Lexical tokenisation + `@@` matching | The only text-search machinery Supabase can run for Bulgarian. It does **no** morphology; the application supplies it. |
| `ts_rank_cd` with an explicit normalisation bitmask | built-in | Lexical relevance score | Cover-density ranking rewards query terms appearing close together. **Never the default bitmask `0`** — verified: `0` means "ignore document length", which mechanically rewards longer chunks and feeds the measured hub-chunk problem. |
| `pg_trgm` | contrib, any Supabase PG | The measured alternative lexical arm | Morphology-agnostic. **Only via `strict_word_similarity` / `<<%`** (§ 3.5). |
| `pgvector` | 0.8.2 on Supabase (assert at runtime) | Vector arm | Unchanged. `hnsw.iterative_scan` needs ≥ 0.8.0 and is **not needed in Phase 5** (§ 4.4). |
| `ai` | **7.0.73**, installed | `rerank()` for FUSE-08 | Verified locally: `typeof require('ai').rerank === 'function'`. `@ai-sdk/gateway@4.0.59` already deduped in the tree. |
| `node:crypto`, `node:test` | built-in | hashing, unit tests | The project already drives real `.ts` from `node --test` via `tests/ts-resolve.mjs`. |

### Supporting

| Item | Version | Purpose | When |
|---|---|---|---|
| `pgroonga` | 3.2.5 in Supabase's manifest | Language-agnostic n-gram FTS | **Time-boxed third arm only** (§ 3.4). Gate on the positive control; drop inside one session if it fails. |
| `stopwords-bg` | 0.3.0, MIT, 6.9 KB | Bulgarian stop-word list | **Vendor the data into `lib/rag/text/stopwords-bg.ts` with attribution. Do not add the dependency** (LEX-07 says so explicitly). |
| `cohere/rerank-v3.5` (model string) | — | Cross-encoder reranker | Only under FUSE-08/D-12. Reached through Vercel AI Gateway — no Cohere account, no new package. |

### Alternatives Considered

| Instead of | Could use | Tradeoff |
|---|---|---|
| Hand-rolled RRF in SQL | `fusion-rank`, `pg-hybrid-rrf`, `hybrid-search-pgvector` | 12–148 downloads/month, all single-maintainer, all under six months old, and they would own the exact logic the phase's gate measures. Same judgement that rejected LangChain for a text splitter. |
| Truncation stemming | A hand-ported BulStem | Better linguistics, ~200 suffix rules with two-character left context — a whole new bug class inside a phase with a fragile gate. **Explicitly deferred by D-13.** |
| `ts_rank_cd` | `pg_trgm` `strict_word_similarity` | LEX-05 says decide by measurement. Both index the *same* `content_norm` column, so it is a one-line index swap. |
| Hosted cross-encoder | LLM-as-reranker via `gpt-5.4-mini` | **Rejected** — § 8.3. Reimports generation non-determinism into a retrieval number, and breaks the retrieval/generation boundary test. |
| `hnsw.iterative_scan = strict_order` (STACK) or `relaxed_order` (PITFALLS) | Neither, in Phase 5 | There is no selective predicate in this phase. Setting either adds a `proconfig` entry and a free variable for zero benefit. Let Phase 6's `explain` probe settle it. |

**Installation:**

```bash
# npm: NOTHING.
#   - RRF is SQL.
#   - normalizeForLexical is ~40 lines of TypeScript.
#   - rerank() is already exported by the installed ai@7.0.73.
#   - the stop-word list is vendored as a .ts data file, not installed.
```

```sql
-- Migration, ONLY for the arm(s) that actually ship:
create extension if not exists pg_trgm with schema extensions;   -- trigram arm, if chosen
-- create extension if not exists pgroonga with schema extensions;  -- time-boxed probe only
```

**Version verification:** no package version is being added or changed, so there is nothing to
re-verify against the registry. The three pins that matter are already asserted by the repo's own
history and were re-confirmed here by reading `node_modules`: `ai@7.0.73`, `@ai-sdk/openai@4.0.45`,
`openai@7.4.0`.

---

## 1. Cross-cutting decisions the planner needs before writing any step

### 1.1 The four numbers that must not be confused

| Number | Value | Where it lives |
|---|---|---|
| v1.0 measured baseline, `prilojenie-6` | **0.600 (12/20)** | `03-RESULTS.md`, re-confirmed by the D-26 re-run |
| v1.0 measured baseline, НАП | **0.550 (11/20)** | `04-…/eval/results/eval-bg-niche.json` |
| Combined baseline on the frozen 40 | **23/40 = 0.575** | `PITFALLS.md` § 0 computes every table from this |
| The Phase 5 gate | **≥ 0.75 = 30/40** | ROADMAP SC-4, FUSE-09 |

### 1.2 The eval tenant is a new parameter-passing shape (D-03)

`getTenantId()` reads the environment and **no store helper takes a tenant argument**. The eval must
run as a different tenant than the UI writes to. Three options:

| Option | Verdict |
|---|---|
| Set `DEFAULT_TENANT_ID` to the eval tenant in the eval script's process env before `lib/rag` imports resolve | ❌ Works (the scripts already do exactly this dance with `loadEnvLocal()`), but it makes the tenant an **invisible ambient**, which is the thing D-03 exists to make explicit. It also silently changes what a stray `smoke:process` in the same shell writes. |
| Add `tenantId` as a **required** argument to the retrieval path and the store helpers it touches | ⚠️ Correct but wide: `chunks.ts` has nine functions. |
| Add `tenantId?: string` to `SearchOptions` and to the specific store helpers the eval path uses (`listDocuments`, `findExistingContentHashes`, `listChunkHeadingPaths`), defaulting to `getTenantId()` | ✅ **Recommended.** Narrow, explicit, and it is the same shape Phase 6 needs for `clientScope` — except Phase 6's must be **required**, not optional (SCOPE-05). Write that difference down now so Phase 6 does not inherit an optional field it then has to make required. |

**Whichever is chosen, the resolved tenant id must be printed in the eval's header and stamped into
the results JSON.** The 260822-rk7 lesson, verbatim from STATE.md: *"a probe that hides which request
it actually sent produces numbers describing a configuration nobody chose."*

### 1.3 The D-05 file move breaks three scripts — verified

`scripts/chat-refusal-verify.mjs:102`, `scripts/chat-ttft.mjs:83` and `scripts/chat-probe.mjs:79` each
hard-code a path under `.planning/phases/04-rag-chat-citations-the-refusal-gate/eval/`. `eval:retrieval`
and `eval:dump` take the fixture as an argument and are unaffected; `package.json` hard-codes no
fixture path.

Recommended move (use `git mv` so history survives):

```
eval/fixtures/     ← the 7 files from .planning/phases/03-…/eval/
                     + chat-unanswerable.json, chat-language-pairs.json from .planning/phases/04-…/eval/
eval/baselines/    ← the committed --json results being re-confirmed
eval/cache/        ← the frozen query-embedding cache (HARN-02)
eval/receipts/     ← the held-out run-once receipts (§ 9.3)
```

The three script constants must change in the **same commit** as the move, or `npm run chat:refusal`
fails with "could not read fixture" and reads like a regression.

### 1.4 `EVAL_RECALL_AT_5_GATE = 0.8` is stale and will make the runner exit 1 at 0.75

`lib/rag/config.ts:163` still holds Phase 3's gate. `eval-retrieval.mjs:404` compares against it and
calls `stop('gate not met')`, and its failure message (L406) still instructs a **D-21 embedding-model
swap that this milestone has explicitly ruled out**. A Phase 5 run at 30/40 = 0.750 would exit 1 and
print advice contradicting the milestone.

**Do not silently lower the constant.** Two honest options: rename it to `EVAL_RECALL_AT_5_GATE_V1_0`
and add `EVAL_RECALL_AT_5_GATE_V1_1 = 0.75` with both documented, or move the gate out of the runner
entirely and into the gate plan's reporting (the runner reports; the plan judges). The second is
cleaner: a measuring instrument that also renders a verdict conflates two jobs, and EVAL-01 says the
verdict is `N/40 + b + c + p + m`, which a single constant cannot express. **Delete the obsolete D-21
message either way.**

---

## 2. Step 1 — The deterministic harness

### 2.1 What actually makes a run non-reproducible here

Ordered by likelihood, all verified against this codebase.

| # | Cause | Present? | Fix | Confidence |
|---|---|---|---|---|
| 1 | **Query embeddings are computed fresh on every run.** `retrieve/index.ts:27` calls `embedQuery(opts.query)` unconditionally. OpenAI embeddings are not bit-deterministic for identical input | ✅ every question, every run | **Frozen cache** (§ 2.2). The single highest-value item | HIGH (mechanism) / MEDIUM (magnitude — no local measurement exists) |
| 2 | **No deterministic tiebreak.** `0001_init.sql:155` ends `order by c.embedding <=> p_query_embedding` and nothing else | ✅ latent | `(document_id, chunk_index)` in three places (§ 2.4) | HIGH |
| 3 | **HNSW is approximate.** `ef_search = 100` is pinned, so it is stable *for a fixed graph* — but any `REINDEX`, restore or re-seed rebuilds it | ⚠️ latent; at 143 chunks the planner prefers a seq scan anyway (documented in `retrieval-verify.mjs` L7-17) | Report the exact-scan number as a **diagnostic beside** the production number, never as the gate number | HIGH |
| 4 | **Corpus drift.** `d.status = 'ready'` is in the WHERE clause; `replaceChunks` deletes and re-inserts with fresh uuids and is **not transactional**; the hosted DB was found empty once | ✅ and it has happened | Fingerprint assertion (§ 2.3) + D-01's rebuild script | HIGH |
| 5 | **Environment drift** — `MIN_SIMILARITY` read from `config.ts` at import time; local vs deployed | ✅ | Config stamp in every results file (§ 2.3) | HIGH |
| 6 | **Generation sampling** | ✅ but irrelevant | Keep every gate number in this milestone a **retrieval** number. It already is | HIGH |

**Honest correction to `PITFALLS.md` § Pitfall 3.** It recommends setting `encoding_format: 'float'`
to "remove the base64-decode component of the variance." Verified by reading
`node_modules/openai/resources/embeddings.js:25-47`: the SDK defaults to `base64` "for performance
reasons" and decodes it itself. Base64 is a **lossless** encoding of the float32 values the API
returns; the `float` JSON path carries the same float32 values as decimal text. **There is no
lossy-decode component to remove, so switching `encoding_format` is not a determinism fix.** It is
also not free: it changes the exact bytes you would cache. **Recommendation: do not touch
`encoding_format`. Freeze the vectors instead; the frozen cache makes the question moot.** Confidence:
HIGH on the SDK behaviour (source read); MEDIUM on the claim that no variance component is attributable
to it (I did not measure repeated calls).

### 2.2 HARN-02 — the frozen query-embedding cache

**The key must hash the *normalised* text, not the raw question.** `embedQuery` (`lib/rag/embed/query.ts`)
runs `normalizeExtractedText(query)` before embedding. Keying on the raw question would produce a cache
that silently misses whenever a fixture question contains a curly quote or a soft hyphen — which is
exactly the class of character `normalizeExtractedText` exists to fold.

```
key = sha256( normalizeExtractedText(question) ) + '|' + EMBEDDING_MODEL + '|' + EMBEDDING_DIMS
```

**File shape** (`eval/cache/query-embeddings.json`):

```json
{
  "version": 1,
  "model": "text-embedding-3-small",
  "dims": 1536,
  "note": "Written once by `npm run eval:freeze`. Never hand-edited. A missing key is a hard failure, never a silent live embed.",
  "entries": {
    "<sha256>|text-embedding-3-small|1536": { "question": "…", "vector": [0.0123, …] }
  }
}
```

- **Do not round or truncate the floats.** Rounding changes the vector and therefore the ranking.
- Serialise each `vector` array on **one line** (not pretty-printed per element) so the committed file
  is ~40 readable lines rather than 61 000. At 40 × 1536 float64 the file is ~1.2 MB — acceptable for a
  file written once.
- **A cache miss must be a hard failure, not a fallback to a live embed.** A silent fallback is exactly
  the 260822-rk7 defect: a probe that quietly retried with different parameters and logged nothing.
  Print, per run, `frozen: 40/40` or fail.

**Wiring — the architectural tension, stated because it must be written down.** `searchChunks` owns
embedding today, which is what makes the eval measure the production path. A bypass means the eval
measures *slightly* less than production.

```ts
// lib/rag/retrieve/types.ts
export type SearchOptions = {
  query: string;                 // still required — the lexical arm needs the text
  queryVector?: number[];        // eval-only bypass. Production never sets it.
  …
};
```

```ts
// lib/rag/retrieve/index.ts
const vector = opts.queryVector ?? (await embedQuery(opts.query));
// and log which branch ran — see the 260822-rk7 lesson
```

`query` stays required because the **lexical arm needs the raw text** to produce its terms; only the
vector is frozen. That is a happy accident of the hybrid design: the lexical arm is deterministic by
construction (it is pure string processing plus SQL), so freezing the vector freezes the whole thing.

### 2.3 HARN-03 — the corpus fingerprint, and the split that stops it halting on intended changes

**Two separate stamps. Only one of them halts a run.**

| Stamp | Contents | Behaviour on mismatch |
|---|---|---|
| **Corpus fingerprint** (data) | sha256 over a canonical string of: sorted `documents.id‖content_hash‖status‖title` for the eval tenant; `count(chunks)`; `count(chunks where embedding is not null)`; distinct `embedding_model`; distinct `embedding_dims`; sha256 of sorted `chunks.content_hash`; sha256 of sorted `chunks.content_norm is not null` counts | **HALT.** The data moved; every number is unreadable |
| **Config stamp** (code) | `EMBEDDING_MODEL`, `EMBEDDING_DIMS`, `RRF_K`, lexical arm depth, semantic arm depth, `TS_RANK_NORMALIZATION`, truncation `N`, `LEXICAL_NORMALIZER_VERSION`, sha256 of the stop-word list, `hnsw.ef_search` read from `pg_proc.proconfig`, the ts config name, `topK`, `minSimilarity`, the resolved tenant id, the retrieval function name | **RECORD, do not halt.** A config change is the *point* of the phase; it forces a **new baseline file**, not a refusal |

Conflating them is the single most likely way the harness becomes something people work around: a
fingerprint that halts on `RRF_K = 60 → 50` makes the tuning loop unusable and someone will disable it.

The corpus read:

```sql
-- run as the eval tenant; the eval-corpus-dump read path already exists
select
  (select string_agg(d.id::text || '|' || coalesce(d.content_hash,'') || '|' ||
                     d.status::text || '|' || d.title, E'\n' order by d.id)
     from public.documents d where d.tenant_id = $1)                             as docs,
  (select count(*) from public.chunks where tenant_id = $1)                      as n_chunks,
  (select count(*) from public.chunks where tenant_id = $1 and embedding is not null) as n_embedded,
  (select count(*) from public.chunks where tenant_id = $1 and content_norm is not null) as n_normed,
  (select string_agg(distinct embedding_model, ',' order by embedding_model)
     from public.chunks where tenant_id = $1)                                    as models,
  (select string_agg(distinct embedding_dims::text, ',' order by embedding_dims::text)
     from public.chunks where tenant_id = $1)                                    as dims,
  (select md5(string_agg(content_hash, E'\n' order by content_hash))
     from public.chunks where tenant_id = $1)                                    as chunk_hashes;
```

Hash those fields into one hex string in JS with `node:crypto` (the project already has one hashing
convention: `createHash('sha256').update(x)`, utf8 by Node default — which is what makes Cyrillic
reproduce, per `eval-corpus-dump.mjs`'s docblock). Commit the expected value **in the fixture**, next
to the pairs, so a fixture and the corpus it was written against travel together.

**Honest limit, and it must be written into the plan:** D-01's rebuild produces **new chunk uuids**,
and re-embedding produces **new vectors**. A rebuild is therefore a *re-baseline event*, not a
restoration to bit-identity. The fingerprint will catch it — that is the point — but the plan must
say what happens next: re-run the baseline, commit a new baseline file, and record the divergence.

### 2.4 HARN-04 — the deterministic secondary sort key

**Recommendation: `(c.document_id, c.chunk_index)`, not `c.id`.** This deviates from both
`ARCHITECTURE.md` § 2.2 and `PITFALLS.md` § Pitfall 3, and the reason is specific to D-01:

- `chunks_doc_index_key unique (document_id, chunk_index)` already exists (`0001_init.sql:83`), so the
  pair is a **total order** — it can break any tie.
- `replaceChunks` re-inserts with **fresh uuids** on every reprocess, and D-01 mandates rebuilding the
  corpus from git. A `c.id` tiebreak reorders ties on every rebuild; `(document_id, chunk_index)` does
  not. `document_id` also changes on a rebuild — but it changes *per document*, so within a document
  the relative order is stable, and across documents the order is at least deterministic within a
  fingerprint generation.
- If a fully rebuild-stable key is wanted, `c.content_hash` is stable across reprocessing but is
  **nullable** in the schema (`0001_init.sql:75`) and is not unique by constraint. Use it only as a
  first tiebreak with `(document_id, chunk_index)` behind it.

**It must appear in three places, and missing any one of them leaves the run non-deterministic:**

1. Inside each arm's inner `ORDER BY … LIMIT depth` (which candidate rows enter the arm at all).
2. Inside each arm's `row_number() OVER (ORDER BY …)` (which rank each candidate gets).
3. In the final `ORDER BY fused_score DESC, …` (which rows survive `p_match_count`).

`ARCHITECTURE.md` § 2.2 is right that this matters far more with RRF than it does today: exact cosine
ties are rare, but `Σ 1/(k+rank)` produces genuine exact ties constantly — ranks 3 and 7 sum to the
same value as ranks 4 and 6 in some arrangements, and ties at the top-k boundary are near-certain.

### 2.5 HARN-01 — the repeat-run identity assertion

```
npm run eval:retrieval -- eval/fixtures/eval-bg-prilojenie6.json \
  --repeat 3 --assert-identical --json eval/baselines/base-p6.json
```

**The comparison key, per question:**

```
`${pair.id}|${rank ?? '-'}|${orderedTopKContentHashes.join(',')}`
```

Nothing else. **Not** aggregates (three runs giving 23/40 by three different routes is a failure an
aggregate check passes), and **not** floats (harmless last-bit drift would fail a float comparison and
train everyone to ignore the assertion). `eval-retrieval.mjs` already emits exactly these fields in its
`records[].results[].contentSha256` array (L306-314) — the comparison needs no new measurement code.

**Diagnosis ladder when three runs are not identical, cheapest cause first:**

1. Does the **corpus fingerprint** differ between runs? → cause #4. Stop; nothing else is diagnosable.
2. Are the **query vectors frozen**? If not, freeze and re-run. Divergence disappears → cause #1, closed.
3. Do the differing positions carry **equal or near-equal** scores? → cause #2. Verify the tiebreak is
   in all three places, **including through the fusion**.
4. Does forcing an exact scan (`set enable_indexscan = off` / raising `ef_search`) make it identical
   while the indexed path does not? → cause #3. Record the ANN recall gap. That is a **finding**, not a
   harness bug.
5. Otherwise → environment (#5). Diff the stamped config blocks.

### 2.6 HARN-06 — recall@10 and @20 without measuring three different systems

**Do one retrieval at `topK = 20` and compute @5, @10 and @20 by slicing the same result list.**

Two reasons, and the second is the load-bearing one:

1. Slicing guarantees the metrics are **nested** (@5 ⊆ @10 ⊆ @20). Three separate searches under an
   approximate index need not be.
2. **If arm depth is derived from `match_count`, three separate searches are three different retrieval
   systems.** Supabase's reference recipe sizes each arm `least(match_count, 30) * 2` — so
   `match_count = 5` gives each arm 10 candidates and `match_count = 20` gives each arm 40. The fused
   ranking at position 3 is then **not the same ranking** in the two runs, and "recall@5 = X,
   recall@20 = Y" describes two systems. **Fix arm depth at a declared constant** (`LEXICAL_ARM_DEPTH`,
   `SEMANTIC_ARM_DEPTH`, both ≥ 30, recommended 60) that does not read `p_match_count`. This is a
   deliberate departure from Supabase's recipe and must be written into the plan as such.

HARN-06's stated purpose is to establish "whether a top-20 reranker fallback could ever recover the
misses." The number that answers that is `recall@20 − recall@5` — the reranker's **ceiling**. If it is
0, FUSE-08 cannot help and D-13 applies immediately. Report it as its own named figure.

### 2.7 HARN-07 — what "explained in writing" has to contain

The criterion is not "0.600 again". It is **the same individual questions failing**. Concretely, the
step-2 deliverable is a committed baseline file plus a short written note answering:

| Question | Why it matters |
|---|---|
| Which pair ids missed in v1.0, and which miss now? | A different miss-set with the same aggregate means the harness differs from production and every later number is unreadable |
| Is the corpus fingerprint of the rebuilt corpus recorded, and does the rebuild change chunk uuids? | It will. Say so, and say the baseline is a re-baseline |
| Does the frozen-vector path change any rank versus a live-embed run of the same fixture? | Run it **both ways once**, and record the diff. If the frozen path changes ranks, that is the measurement of cause #1 the project has never had |
| Is `minSimilarity: 0` still in force, and the tenant the eval tenant? | Both must be stamped |

Note the honest caveat about v1.0's numbers: `04-RESULTS.md` records the D-26 re-run as
**bit-identical on a 2.4× larger corpus** for the *scoped* fixtures. Scoping (D-02) is what makes the
re-confirmation plausible at all.

---

## 3. Step 3 — The Bulgarian lexical arm

### 3.1 What Supabase can actually run — and the probes that close each branch

| Branch | Status | Probe (10 minutes total, step 2) |
|---|---|---|
| A `bulgarian` text-search configuration | **Does not exist and never will.** Snowball has no Bulgarian algorithm | `select cfgname from pg_ts_config;` → expect no `bulgarian` row |
| A Bulgarian dictionary loaded as data (`ispell`/hunspell, `synonym`, `thesaurus`, or a `simple` stop-word file) | **Closed.** All data-driven templates read from `$SHAREDIR/tsearch_data` on the DB server filesystem, which managed Postgres does not expose | `create text search dictionary bg_ispell (template = ispell, dictfile = bg_bg, afffile = bg_bg);` → expect `ERROR: could not open dictionary file` |
| ParadeDB's `pg_search` | **Absent from Supabase's build manifest. Not installable** | `select name, default_version, installed_version from pg_available_extensions where name in ('pg_search','pgroonga','pg_trgm','unaccent','vector');` → `pg_search` returns **no row** |
| `unaccent` | **Verifiably inert on Bulgarian.** The shipped rules file contains exactly two Cyrillic rules, `Ё→Е` and `ё→е`, and `ё` is not a Bulgarian letter | Covered by the same `pg_available_extensions` query. **Do not install it** |
| `pgvector` version | Assert, do not assume | `select extversion from pg_extension where extname = 'vector';` → expect `0.8.x` |

**Run all five as one SQL block, capture the output verbatim into the step-2 artefact, and never
re-litigate them.** Confidence: HIGH on A–C mechanisms (PostgreSQL docs + Supabase's manifest);
MEDIUM that "therefore Supabase forbids it" — no Supabase page states it explicitly, which is exactly
why the probe exists.

### 3.2 `to_tsvector('simple', …)` on Cyrillic — what it does and does not do

| Behaviour | Verdict on Bulgarian | Confidence |
|---|---|---|
| Lowercases | ✅ Works on Cyrillic (`Д` → `д`) | HIGH |
| Token classification | ✅ Cyrillic runs classify as `word` (not `asciiword`) and tokenise correctly | HIGH |
| Stop words | ⚠️ **`simple` has none configured, and one cannot be installed.** `и`, `на`, `в`, `за`, `от`, `с`, `да`, `се`, `че` become lexemes that match nearly every chunk | HIGH |
| Stemming | ❌ **Zero morphology.** `договор` / `договора` / `договорът` / `договори` / `договорите` are five unrelated lexemes | HIGH |

**Therefore morphology and stop-word removal both happen in TypeScript, symmetrically.**

```
normalizeForLexical(s: string): string[]
  NFC  →  lowercase  →  strip punctuation  →  split on non-letter/non-digit
  →  drop stop words (the vendored + corpus-derived union, LEX-07)
  →  drop tokens shorter than 3 characters
  →  token.slice(0, N)                    // N declared up front; start at 5
```

`N = 5` is the Slavic-IR convention (4 for the most heavily inflected, 6 for the least); Bulgarian is
heavily *suffixal* in definiteness and number, which argues for the short end. `N ∈ {4, 5, 6}` is a
**three-configuration declared sweep scored on MRR** (LEX-06), never on recall@5. Confidence on the
mechanism: HIGH. On the specific value: **LOW-MEDIUM — this is exactly what "chosen by measurement"
means.**

**The min-length-3 rule is load-bearing for more than noise reduction** — see § 3.3's query construction.

### 3.3 The column shape, the query construction, and the four asymmetry failure modes

**Columns** (`ARCHITECTURE.md` § 1.1, endorsed):

```sql
alter table public.chunks
  add column content_norm text,                       -- app-written: space-joined normalised tokens
  add column content_tsv  tsvector
    generated always as (to_tsvector('simple', coalesce(content_norm, ''))) stored;

create index chunks_content_tsv_idx  on public.chunks using gin (content_tsv);
-- the trigram candidate indexes the SAME column, so the comparison is a one-line swap:
-- create index chunks_content_norm_trgm_idx
--   on public.chunks using gin (content_norm extensions.gin_trgm_ops);
```

A `GENERATED ALWAYS AS` column over **raw `content`** is banned (REQUIREMENTS § Out of Scope) because
it cannot call the TypeScript normaliser. A generated column over **`content_norm`** is fine and is the
recommended shape: the asymmetry lives in `content_norm`, which the app owns; the tsvector derivation
is immutable SQL that maintains itself.

**Query construction — the part most likely to be got wrong.**

`websearch_to_tsquery` and `plainto_tsquery` apply the *dictionary*, not your normaliser, and
**verified from the PostgreSQL docs: neither recognises prefix-match labels** ("the
`websearch_to_tsquery` function will not recognize `tsquery` operators, weight labels, or prefix-match
labels in its input"). Copying Supabase's English-shaped recipe verbatim is the trap.

But note: **because the terms are already truncated by the same normaliser that produced the index,
prefix matching is unnecessary.** Symmetry is achieved in TypeScript, not by `:*`. That removes the
whole hand-built-`to_tsquery`-escaping problem the prior research worried about.

Two safe constructions, both taking `p_terms text[]` (produced by `normalizeForLexical`):

```sql
-- (A) RECOMMENDED. websearch_to_tsquery never raises a syntax error and ignores punctuation,
--     so there is no injection surface at all. "or" becomes the | operator.
--     SAFE BY CONSTRUCTION: normalizeForLexical drops tokens shorter than 3 characters,
--     so no term can ever be the two-letter English word that acts as the operator.
--     That guard must be unit-tested, because it is what makes this line safe.
websearch_to_tsquery('simple', array_to_string(p_terms, ' or '))

-- (B) Fallback if (A) proves surprising. Whitelist, then build explicitly.
to_tsquery('simple',
  (select string_agg(t, ' | ')
     from unnest(p_terms) t
    where t ~ '^[[:alnum:]]+$'))
```

**OR, not AND — and this is a design decision, not a detail.** `plainto_tsquery` and unquoted
`websearch_to_tsquery` join terms with `&`. Under AND, a paraphrased question whose one distinctive
term is absent from every chunk matches **nothing**, and the lexical arm contributes zero rows for
exactly the population it was added to help. OR + `ts_rank_cd` + a capped candidate depth is the right
shape: the `@@` predicate is permissive and the ranking does the discrimination. **The consequence is
that the stop-word list stops being a nicety and becomes load-bearing** — under OR, one un-stripped `на`
matches every chunk in the corpus.

**Ranking:** `ts_rank_cd(c.content_tsv, q, <bitmask>)`. Verified from the PostgreSQL docs:

| Bitmask | Meaning |
|---|---|
| `0` (**the default — never use it**) | Ignores document length. Longer chunk → more matching lexemes → higher rank, mechanically. This directly feeds the measured hub chunk |
| `1` | Divide by `1 + log(document length)` |
| `2` | Divide by document length |
| `4` | Divide by mean harmonic distance between extents (`ts_rank_cd` only) |
| `32` | Divide by itself + 1 — scales the result into `(0, 1)` |

**Recommend `1\|32` first, compared against `2\|32`.** That is **2 configurations** toward `m` — declare
them (§ 6.5). Also verified: **`ts_rank_cd` requires positional information and returns zero for
stripped tsvectors.** Never call `strip()`. Assert `ts_rank_cd > 0` for a known match in a unit test —
a silent zero would rank everything equally and be indistinguishable from "hybrid did not help".

**The four asymmetry failure modes, stated because this is the single most likely way the whole arm
silently does nothing:**

| Case | Symptom |
|---|---|
| Index stemmed, query not | `@@` is **false for every row**. Lexical recall 0. The fused ranking is byte-identical to pure vector search — a "hybrid" that is not hybrid, scoring exactly the baseline |
| Query stemmed, index not | Also false for every row |
| Both stemmed, **different `N`** | Matches only where the shorter prefix happens to equal the longer. Sporadic and partial. **The worst case, because it is not zero: it looks like it works** |
| One drops stop words, the other does not | Under OR, the extra function-word lexemes broaden the match to nearly every chunk |

**Structural enforcement, not a comment:**

1. `normalizeForLexical` in `lib/rag/text/lexical.ts` is the **only** producer of both streams.
2. `content_tsv` derives from `content_norm`, never from `content`.
3. A committed unit test over an inflection table — `договор/договорът/договора/договори/договорите`,
   `данък/данъка/данъци/данъците`, `фактура/фактурата/фактури`, `плащане/плащания/плащанията` —
   asserting every form maps to the same token. Pure, offline, fast, no database.
4. `LEXICAL_NORMALIZER_VERSION`, `N` and the stop-list hash go in the **config stamp** (§ 2.3), so
   changing `N` without re-running the backfill produces a visibly different stamp.

**`lib/rag/text/lexical.ts` must import nothing server-only.** `lib/rag/text/language.ts` is already
imported directly by a client component (`AnswerBody`), and the same property is worth preserving here
so the normaliser is trivially unit-testable and reusable.

### 3.4 PGroonga — the time-boxed third arm, with its unknown partly resolved

`pgroonga@3.2.5` **is** in Supabase's build manifest and has an official Supabase docs page
(`create extension pgroonga with schema extensions;`). The prior research rated its Cyrillic behaviour
**LOW confidence — verify in Phase 5**. That has moved:

> **Groonga's own documentation, on `TokenBigram`:** *"TokenBigram uses white-space-separate like
> tokenize method for ASCII characters"* and *"TokenBigram uses bigram tokenize method for **non-ASCII**
> characters."*

Cyrillic is non-ASCII. So the default tokeniser is **expected to bigram-split Bulgarian**, which is the
good outcome — it would delete the stemming problem entirely (no `N`, no BulStem, no symmetry risk).
**Confidence: MEDIUM.** Groonga's page gives Japanese as its only worked example and never names
Cyrillic; "non-ASCII" is a stated rule, not a demonstrated result for this script.

**The exact probe, and it is cheap:**

```sql
create extension if not exists pgroonga with schema extensions;

-- 1. Does it bigram-split Cyrillic? Read the tokens with your own eyes.
select jsonb_pretty(token::jsonb)
  from (select unnest(pgroonga_tokenize('договорът за възлагане на обществена поръчка',
                                        'tokenizer', 'TokenBigram')) as token) t;
-- Expect overlapping 2-character Cyrillic tokens (до, ог, го, ов, во, во…).
-- If instead you get whole words, retry with 'TokenBigramSplitSymbolAlphaDigit'.
-- If THAT still returns whole words, the branch is dead — drop it and move on.

-- 2. Only if (1) looks right: index the corpus and run the LEX-04 positive control.
```

**The time-box rule, restated so it is not softened:** run the positive control **first**. If it does
not come back near 1.0 within one session, drop PGroonga and do not look back. It counts as **one
configuration toward `m`** whether it wins or loses.

**Two gotchas if it does survive:**

- `pgroonga_score(tableoid, ctid)` requires the row to have come from a PGroonga index scan **in the
  same query**. Inside a CTE that is fine, but a plan that falls back to a seq scan silently returns 0
  for every row — the same silent-zero shape as a stripped tsvector. Assert non-zero on a known match.
- PGroonga's scoring is TF-based, not the saturated algorithm this platform cannot provide. It is a
  different arm, not a better one, and it must be measured against the others rather than assumed
  superior.

### 3.5 `pg_trgm` on Cyrillic — it works, and here is exactly how

**The multi-byte question, answered from the PostgreSQL source rather than the docs (which do not
address it).** `contrib/pg_trgm/trgm_op.c`:

> *"Reduce a trigram (three possibly multi-byte characters) to a trgm, which is always exactly three
> bytes. If we have three single-byte characters, we just use them as-is; otherwise we form a hash
> value."*
>
> ```c
> if (bytelen == 3) { CPTRGM(tptr, str); }
> else { pg_crc32 crc; INIT_LEGACY_CRC32(crc); COMP_LEGACY_CRC32(crc, str, bytelen);
>        FIN_LEGACY_CRC32(crc); CPTRGM(tptr, &crc); }
> ```
>
> *"use only 3 upper bytes from crc, hope, it's good enough hashing"*

**Consequences, stated precisely:**

- Cyrillic trigrams **work**. Each three-character Cyrillic sequence is hashed to the top three bytes
  of a legacy CRC32. Equality of hash means equality of trigram, modulo hash collision.
- Collisions are possible in principle (3 bytes = 2²⁴ buckets). At a few thousand chunks the expected
  number of *consequential* collisions is negligible, and a collision inflates similarity slightly
  rather than destroying it. **Not a reason to avoid `pg_trgm`; a reason not to be surprised by an
  odd match.** Confidence: HIGH on the mechanism (source read), MEDIUM on "negligible in practice"
  (extrapolated, not measured).
- `pg_trgm` "ignores non-word characters (non-alphanumerics)" and its comparisons "are
  case-insensitive in a default build" — both verified from the docs, and both correct for Cyrillic.

**Operator choice — verified thresholds and semantics:**

| Operator | Function | Default threshold | Verdict for a 10-word query vs a ~1100-char chunk |
|---|---|---|---|
| `%` | `similarity` — symmetric, denominator is the **union** | 0.3 | ❌ **Matches nothing, ever.** The chunk's trigram set dwarfs the query's; similarity ≈ 0.02–0.05 for every chunk. The failure looks like "trigrams don't work in Bulgarian" |
| `<%` | `word_similarity` — best extent of the right operand | 0.6 | ✅ Viable |
| `<<%` | `strict_word_similarity` — extents aligned to word boundaries | 0.5 | ✅ **Use this one** |

**Two gotchas that will silently break the arm:**

1. **Operand order.** `a <<% b` asks whether `a`'s trigrams have a strict-word-similar extent **in
   `b`**. The **query goes on the left, the chunk on the right**: `p_query_norm <<% c.content_norm`.
   Reversed, the semantics invert and the results are garbage that still looks plausible. Write a unit
   test that fails if the operands are swapped.
2. **The threshold is a session GUC, and it must be pinned on the function** exactly as
   `hnsw.ef_search` already is:
   ```sql
   set pg_trgm.strict_word_similarity_threshold = 0.5
   ```
   Unpinned, the arm's behaviour depends on session defaults, and `retrieval-verify.mjs`'s
   `proconfig` assertion is the natural place to prove it (it already reads `proconfig` as an array
   and checks membership).

**Index:** `gin (content_norm gin_trgm_ops)`. Verified from the docs: `gin_trgm_ops` supports `%`,
`<%`, `%>`, `<<%`, `%>>`; **GiST additionally supports the distance operators** (`<->`, `<<->`,
`<<<->`) and is preferable only when you need index-ordered k-NN by distance. We do not: the shape is
`WHERE query <<% content_norm` (index-supported) `ORDER BY strict_word_similarity(query, content_norm)
DESC LIMIT depth` (re-scored on the surviving candidates). **GIN is correct here.**

Indexing `content_norm` rather than raw `content` is a real win: the normalised, stop-word-stripped,
truncated token stream generates far fewer distinct trigrams than raw text, which shrinks both the
index and the re-scoring cost.

### 3.6 LEX-07 — the stop-word list

Vendor `stopwords-bg@0.3.0` (MIT, 6.9 KB, ~200 strings) as a plain `.ts` array in
`lib/rag/text/stopwords-bg.ts` with attribution. **Do not take a runtime dependency on a package
dormant since 2022 for 200 strings.** Merge it with a corpus-derived list: the top-150 tokens by
**document frequency** over the eval corpus, computed once by a script and committed as data.

`sha256` of the committed union goes in the config stamp. Under an OR-joined tsquery this list is the
difference between a working arm and one that matches every chunk.

### 3.7 LEX-02 — the backfill

**A script, `npm run lexical:backfill`, modelled on `scripts/embed-backfill.mjs` — not a migration-time
`UPDATE`.** The normaliser is TypeScript; reimplementing it in PL/pgSQL creates a second implementation
of the one function that must be symmetric. And the strategy **will** change at least once (the `N`
sweep), which a migration-time UPDATE cannot re-run.

Copy `listChunksNeedingEmbedding`'s three-arm predicate shape (`store/chunks.ts` L201-225) **and its
recorded lesson: a column default can lie.** Leave `content_norm` NULL as the "never normalised"
signal — the column is new, so NULL is unambiguous — or write `lexical_version` explicitly and only
from code that actually ran. Never from a default.

On the live path, compute `content_norm` in the pass that already walks the chunk text
(`lib/rag/chunk/`) and add it to the row objects `replaceChunks` already builds (L76-91). No second
full pass.

### 3.8 LEX-03 / LEX-04 — measuring the arm alone, and proving it matches at all

**LEX-04, the positive control, runs first and gates everything after it.** Take the verbatim first
~40 words of a known chunk, hand it to the lexical arm as a query, and assert that chunk comes back at
**rank 1**. It costs one script invocation and it is the only thing standing between the phase and a
lexical index that silently matches nothing.

- Run it for **each** candidate mechanism (`ts_rank_cd`, `strict_word_similarity`, PGroonga if it
  survives § 3.4's probe).
- Run it for **each** truncation `N` in the sweep — an `N` that is symmetric but pathological (say,
  everything collapsing to two characters) still passes `@@` and would pass a sloppier control.
- Assert the *score* is non-zero as well as the rank, to catch the stripped-tsvector and
  `pgroonga_score`-returns-0 failure modes.

**LEX-03, the standalone measurement.** The runner needs an arm-isolation mode. The cheapest
implementation, given FUSE-02's return shape, is to have the SQL function accept
`p_arms text default 'both'` (`'lexical' | 'semantic' | 'both'`) and skip the other CTE — but that adds
a branch to the hot path. **Preferred: measure it from the fused run's own columns.** Because the RPC
returns `lexical_rank` and `semantic_rank`, the eval can compute, with no second query:

| Metric | Computation |
|---|---|
| Lexical-arm recall@5 | fraction of pairs whose gold `content_hash` has `lexical_rank ≤ 5` |
| Vector-arm recall@5 | same on `semantic_rank ≤ 5` |
| **Complementarity ceiling** | fraction whose gold is in `lexical_rank ≤ 5` **∪** `semantic_rank ≤ 5` |
| Fused recall@5 | the fused ranking, as measured |

**The ceiling is the most decision-relevant single number in step 3, and it is nearly free.** No
fusion can exceed it. If the ceiling is below 0.75, no amount of `rrf_k` tuning reaches the gate and
D-12/D-13 apply immediately — which saves the entire step-4 tuning loop. Report it in the same table
as the arm recalls.

**Caveat to state honestly:** measuring the lexical arm from the fused run measures it *within the
declared arm depth*. If `LEXICAL_ARM_DEPTH = 60`, a gold chunk at lexical rank 61 reads as "absent from
the lexical arm". That is the right definition for this purpose (it is what fusion sees), but the plan
should say so rather than let it be read as "the lexical arm cannot find it at all".

---

## 4. Step 4 — RRF fusion in SQL

### 4.1 The formula and the constant

```
RRFscore(d) = Σ over rankings r of  1 / (k + rank_r(d))
```

`rank_r(d)` is **1-based**; a document **absent** from a ranking contributes **0**, not NULL and not a
penalty. `k = 60` is the value the original SIGIR '09 paper used **without training it**; Elasticsearch,
OpenSearch, Azure AI Search and LlamaIndex all default to 60, and Supabase's own recipe uses 50.

**Fix `k = 60`, write down that you fixed it, and do not sweep it.** The optimum is flat across
`k ∈ [20, 100]`, so sweeping buys nothing measurable at n=40 and costs real selection-bias inflation.
One free parameter removed from `m`. Expose it as a **parameter with `default 60`** so the eval *could*
vary it without a migration, while the gate run declares it fixed.

What `k` does, in one line: at `k = 60`, rank 1 scores `1/61 = 0.0164` and rank 10 scores
`1/70 = 0.0143` — a 13% spread, so behaviour is close to "whoever appears in **both** arms wins". At
`k = 1` the spread is 82% and behaviour is "whoever won **either** arm wins".

### 4.2 The SQL skeleton — corrected for the HNSW pushdown problem

**Supabase's published recipe has a defect that matters at scale.** It computes
`row_number() over (order by embedding <#> query_embedding)` across the whole matching set and then
`order by rank_ix limit N`. A window function over the full set forces a **full sort**; the ANN index
is only usable when there is an `ORDER BY … LIMIT`. At 143 chunks nobody notices — the planner picks a
seq scan anyway, as `retrieval-verify.mjs`'s docblock documents. At 50 000 chunks it is a full scan on
every chat request.

**The corrected shape: inner `ORDER BY … LIMIT depth`, `row_number()` applied outside it.**

```sql
-- supabase/migrations/0002_<name>.sql
-- Naming is Claude's discretion (CONTEXT.md). `search_chunks_hybrid` is used below.
--
-- The old signature is DROPPED, not replaced: `create or replace function` cannot change the
-- return type, and adding a parameter creates an OVERLOAD rather than superseding anything.
drop function if exists public.match_chunks(
  uuid, extensions.vector, integer, double precision, uuid[]);

create or replace function public.search_chunks_hybrid (
  p_tenant_id       uuid,                                   -- FIRST, no default, by design
  p_query_embedding extensions.vector(1536),
  p_query_terms     text[],                                 -- from normalizeForLexical, index-symmetric
  p_match_count     integer          default 8,
  p_document_ids    uuid[]           default null,
  p_rrf_k           integer          default 60,            -- declared fixed at 60 for the gate
  p_lex_depth       integer          default 60,            -- INDEPENDENT of p_match_count (§ 2.6)
  p_vec_depth       integer          default 60
)
returns table (
  chunk_id       uuid,
  document_id    uuid,
  document_title text,
  chunk_index    integer,
  content        text,
  page_from      integer,
  page_to        integer,
  similarity      double precision,   -- KEPT, now NULLABLE: null when the row is lexical-only
  lexical_rank    integer,            -- null when the lexical arm did not return it
  lexical_score   double precision,
  semantic_rank   integer,            -- null when the vector arm did not return it
  fused_score     double precision    -- NEVER shown to an end user
)
language sql
stable
security invoker
set search_path = public, extensions
set hnsw.ef_search = 100
-- set pg_trgm.strict_word_similarity_threshold = 0.5   -- ONLY if the trigram arm ships
as $$
  with q as (
    -- One place builds the tsquery. websearch_to_tsquery never raises a syntax error and
    -- ignores punctuation, so there is no injection surface. ' or ' is safe because
    -- normalizeForLexical drops tokens shorter than three characters.
    select websearch_to_tsquery('simple', array_to_string(p_query_terms, ' or ')) as tsq
  ),
  vec_raw as (
    -- ORDER BY ... LIMIT is what lets the planner use the HNSW index. No window here.
    -- p_min_similarity is DELIBERATELY ABSENT: truncating the candidate list before
    -- fusion is the one place it must not happen.
    select c.id,
           1 - (c.embedding <=> p_query_embedding) as similarity,
           c.document_id, c.chunk_index
      from public.chunks c
      join public.documents d on d.id = c.document_id
     where c.tenant_id = p_tenant_id
       and d.tenant_id = p_tenant_id
       and d.status = 'ready'
       and c.embedding is not null
       and (p_document_ids is null or c.document_id = any (p_document_ids))
     order by c.embedding <=> p_query_embedding, c.document_id, c.chunk_index
     limit p_vec_depth
  ),
  vec as (
    select id, similarity,
           row_number() over (order by similarity desc, document_id, chunk_index) as rank_ix
      from vec_raw
  ),
  lex_raw as (
    select c.id,
           ts_rank_cd(c.content_tsv, (select tsq from q), 1|32) as score,
           c.document_id, c.chunk_index
      from public.chunks c
      join public.documents d on d.id = c.document_id
     where c.tenant_id = p_tenant_id
       and d.tenant_id = p_tenant_id
       and d.status = 'ready'
       and c.content_tsv @@ (select tsq from q)
       and (p_document_ids is null or c.document_id = any (p_document_ids))
     order by ts_rank_cd(c.content_tsv, (select tsq from q), 1|32) desc,
              c.document_id, c.chunk_index
     limit p_lex_depth
  ),
  lex as (
    select id, score,
           row_number() over (order by score desc, document_id, chunk_index) as rank_ix
      from lex_raw
  ),
  fused as (
    -- FULL OUTER JOIN, never inner: an inner join can only reorder the intersection,
    -- which is the opposite of the point. coalesce on BOTH arms, because
    -- NULL + 0.0164 is NULL and every single-arm row would sort to an end.
    select coalesce(lex.id, vec.id)                              as id,
           lex.rank_ix                                           as lexical_rank,
           lex.score                                             as lexical_score,
           vec.rank_ix                                           as semantic_rank,
           vec.similarity                                        as similarity,
           coalesce(1.0 / (p_rrf_k + lex.rank_ix), 0.0)
         + coalesce(1.0 / (p_rrf_k + vec.rank_ix), 0.0)          as fused_score
      from lex
      full outer join vec on lex.id = vec.id
  )
  select c.id, c.document_id, d.title, c.chunk_index, c.content,
         c.page_from, c.page_to,
         f.similarity, f.lexical_rank, f.lexical_score, f.semantic_rank, f.fused_score
    from fused f
    join public.chunks    c on c.id = f.id
    join public.documents d on d.id = c.document_id
   order by f.fused_score desc, c.document_id, c.chunk_index   -- the third tiebreak site
   limit p_match_count;
$$;

revoke all on function public.search_chunks_hybrid(
  uuid, extensions.vector, text[], integer, uuid[], integer, integer, integer) from public;
grant execute on function public.search_chunks_hybrid(
  uuid, extensions.vector, text[], integer, uuid[], integer, integer, integer)
  to anon, authenticated, service_role;
```

**Pitfalls this skeleton encodes, each one worth a verification step:**

| Pitfall | Why it bites |
|---|---|
| `full outer join`, never `inner join` | Inner join reduces fusion to reordering the intersection |
| `coalesce(…, 0.0)` on **both** arms | `NULL + 0.0164 = NULL`; single-arm rows sort to an end |
| `row_number()` **outside** the depth-limited subquery | A window over the full set defeats the ANN index |
| Arm depths independent of `p_match_count` | Otherwise @5/@10/@20 measure three systems (§ 2.6) |
| `p_min_similarity` **not** in the vector CTE | Truncating before fusion is the one place it must not happen. pgvector's own docs give the same advice for a different reason (distance filters belong outside a materialised CTE). If it is kept at all, it belongs on the fused output |
| `similarity` returned but **nullable** | Three consumers read it: the eval's top-1 distribution, the `/search` sliders, and gate 1's English-only threshold work. Dropping it to save a column breaks all three |
| The tiebreak appears **three** times | Inner order, window order, final order |
| `(select tsq from q)` rather than recomputing | Postgres will evaluate the scalar subquery once; recomputing `websearch_to_tsquery` per row is both slower and a place the two arms could drift |
| No `strip()` on the tsvector | `ts_rank_cd` returns zero on stripped vectors |

**Sanity check to run once, by hand, before trusting any number:** call the function with a query whose
terms match nothing (`p_query_terms := array['zzzqqq']`). The lexical CTE must be empty, every
`lexical_rank` must be NULL, and the fused ranking must be **byte-identical to the pure vector
ordering**. That single check proves the `coalesce` is right and the join is not silently dropping
rows.

### 4.3 FUSE-03 — the TypeScript reference implementation

```ts
// lib/rag/retrieve/rrf.ts — pure, no imports, used in tests and (optionally) by /search
export type ArmRank = { id: string; rank: number };   // rank is 1-based

export function fuseRrf(
  lexical: readonly ArmRank[],
  semantic: readonly ArmRank[],
  k: number,
): Array<{ id: string; lexicalRank: number | null; semanticRank: number | null; fused: number }> {
  const lex = new Map(lexical.map((r) => [r.id, r.rank]));
  const vec = new Map(semantic.map((r) => [r.id, r.rank]));
  const ids = new Set([...lex.keys(), ...vec.keys()]);        // union == FULL OUTER JOIN
  return [...ids]
    .map((id) => {
      const lr = lex.get(id) ?? null;
      const sr = vec.get(id) ?? null;
      return {
        id, lexicalRank: lr, semanticRank: sr,
        fused: (lr === null ? 0 : 1 / (k + lr)) + (sr === null ? 0 : 1 / (k + sr)),
      };
    })
    .sort((a, b) => b.fused - a.fused || a.id.localeCompare(b.id));
}
```

**The unit tests that matter** (all offline, no database):

1. Both arms rank 1 → `2/61 = 0.032786885…`.
2. **One-arm-only rows are present, not dropped** — the case that catches a mistaken inner join.
3. A missing rank contributes exactly `0`, not `NaN` and not a penalty.
4. `k` monotonicity: raising `k` compresses the spread between rank 1 and rank 10.
5. **The SQL/TS agreement test:** take a real fused RPC result, feed its returned `lexical_rank` /
   `semantic_rank` columns into `fuseRrf`, and assert the recomputed `fused` equals the SQL's
   `fused_score` to within float tolerance **and that the resulting order is identical**. This is the
   regression test for the migration, and FUSE-02's return columns are what make it possible with no
   second query.

### 4.4 `hnsw.iterative_scan` — do not set it in Phase 5

`STACK.md` recommends `strict_order`; `PITFALLS.md` recommends `relaxed_order`. **Phase 5 has no
selective predicate**: `tenant_id` and `status = 'ready'` match ~100% of rows, and `document_ids`
scoping (D-02) selects one of a handful of documents. Iterative scan exists to fix *under-return under
post-filtering*, which is a Phase 6 problem introduced by `client_id`.

**Recommendation: leave it at its default (`off`) in Phase 5.** Setting either value now adds a
`proconfig` entry, a stamped config field and a free variable for zero measurable benefit, and it
pre-empts a decision ROADMAP.md deliberately left to Phase 6's `explain (analyze, buffers)` probe.
Record the disagreement in the phase's notes; do not resolve it here.

If step 2 opts to run SCOPE-14's probe early (Claude's discretion per CONTEXT.md), the thing to look
for is whether the `client_id` predicate appears **inside** the Index Scan node or at a **higher join
node** — that is the whole question, and it decides Phase 6's migration shape.

---

## 5. Step 3/4 — Boundary, drop, drift and `/search`

### 5.1 FUSE-07 — dropping the superseded signature safely

**Facts that make this non-optional:**

- `create or replace function` **cannot change the return type**. The new `returns table (…)` has four
  extra columns, so a replace is impossible: Postgres raises
  `ERROR: cannot change return type of existing function`.
- **Adding a parameter creates an OVERLOAD, it does not supersede.** `match_chunks(uuid, vector, int,
  float8, uuid[])` and a new `match_chunks(uuid, vector, text[], int, uuid[], …)` would both exist and
  both be callable — a stale bundle, a copied snippet or a hand-written SQL Editor query would reach
  the **unscoped** old one. That is precisely the hole FUSE-07 exists to close, and it is the same hole
  Phase 6's client filter would leak through.
- `drop function` must name the **full argument type list** as `pg_proc` sees it. The existing migration
  already writes that list twice, at `0001_init.sql:159-161` — **copy it verbatim** rather than
  retyping it:
  ```sql
  drop function if exists public.match_chunks(
    uuid, extensions.vector, integer, double precision, uuid[]);
  ```
- **Never `cascade`.** Nothing depends on this function, and `cascade` would silently drop whatever did.

**Rename rather than reuse the name.** With a rename plus the drop, the `pg_proc` assertion becomes
*"exactly one `search_chunks_hybrid` **and zero** `match_chunks`"* — strictly stronger than "exactly
one `match_chunks`", because a re-added overload restores the old *name* and the weaker assertion would
still pass. A rename also makes every stale caller fail loudly.

**Four things a rename breaks, all compile-time or script-time — i.e. exactly the tripwires this
project already uses:**

| Breakage | Location |
|---|---|
| `db:types` sanity gate | `scripts/gen-types.mjs` **line 82** hard-codes `'match_chunks'` in its expected-strings loop. A rename fails `npm run db:types` with "generated output is missing match_chunks — has the migration been pushed?", which is a **misleading** error. Update it in the same commit |
| `pg_proc` assertion | `scripts/retrieval-verify.mjs` A1's `proname = 'match_chunks'` and A4's direct call |
| Generated types | `lib/database.types.ts` `Functions.match_chunks` → regenerate |
| Docblocks | `lib/rag/retrieve/index.ts` L12 and `lib/rag/store/chunks.ts` L354 both name the old function in prose |

**Post-migration proof, one line, worth committing as an assertion:**

```sql
select proname, pg_get_function_identity_arguments(oid)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and proname in ('match_chunks','search_chunks_hybrid');
-- expect exactly one row, and it is search_chunks_hybrid
```

### 5.2 FUSE-06 — updating the drift assertions without weakening them

`scripts/retrieval-verify.mjs` is the strongest existing safety net and the fusion migration **will**
break it. Its own docblock warns against the reflex to weaken it, and `ARCHITECTURE.md` § AP-8 names
that reflex as an anti-pattern.

**What breaks, exactly:**

| Line | What | Why it breaks |
|---|---|---|
| L278-283 | `REQUIRED_FRAGMENTS` — four normalised body fragments | `'order by c.embedding <=> p_query_embedding'` no longer exists in the fused body (the inner CTE orders by that expression **plus** the tiebreak, so the fragment as written no longer matches after whitespace normalisation) |
| L232 / L236-242 | `proname = 'match_chunks'`, `fns.length !== 1` | Function renamed |
| L344-353 | `bodyFor(op)` — a hand-written copy of the body EXPLAINed in A2 | The body changed |
| L473-492 | A4 calls `match_chunks(vector, 8)` expecting SQLSTATE 42883 | Function renamed |

**The replacement, and the rule for judging it: the assertion count must go UP, 4 → ≥ 6.** A plan that
lands at 4 or fewer has weakened the net regardless of how the fragments read.

New `REQUIRED_FRAGMENTS` (at least as many, each naming a *new* invariant that would be a real defect
if absent):

```
'full outer join'
'coalesce(1.0 / (p_rrf_k + lex.rank_ix), 0.0)'
'coalesce(1.0 / (p_rrf_k + vec.rank_ix), 0.0)'
'c.content_tsv @@'
"d.status = 'ready'"
'c.tenant_id = p_tenant_id'
'order by f.fused_score desc, c.document_id, c.chunk_index'
```

New assertions to add:

- **A5 — zero `match_chunks`.** `select count(*) … where proname = 'match_chunks'` must be `0`. This is
  FUSE-07 mechanised, and it is the assertion a future overload would trip.
- **A6 — the lexical index is usable.** Same falsifiable structure A2 uses for HNSW: `set
  enable_seqscan = off`, EXPLAIN the lexical CTE, assert the plan names `chunks_content_tsv_idx`, and
  add a **negative control** — a predicate the GIN index cannot serve must NOT name it. Without the
  negative control the assertion matches noise, which A2's docblock already explains at length.
- **A2 stays**, with `bodyFor(op)` updated to the new vector CTE. **Keep the `<->` / `<#>` negative
  control** — it is what makes A2 non-vacuous.
- **A1 gains** the `pg_trgm` threshold `proconfig` entry, if the trigram arm ships.

### 5.3 FUSE-05 — the new boundary test, and the hole nobody has noticed

`tests/llm-boundary.test.mjs` covers **only** the generation and embedding SDK surfaces. It does
**not** enforce single-call-site discipline for the retrieval RPC or for direct `chunks` reads. FUSE-05
is a **create** task, not an extend task (`ARCHITECTURE.md` correction C1).

**Copy `llm-boundary.test.mjs`'s structure verbatim** — the walk over `lib/`/`app/`/`components/`, the
prefix allow-list (which stays true as new files land inside those directories, so nobody ever has to
weaken it), and above all the **anti-vacuity assertions**. Its three anti-vacuity tests are the reason
that file has teeth:

```
tests/rag-boundary.test.mjs
  RPC_PATTERN         = /search_chunks_hybrid/          // the new RPC name, by name
  CHUNKS_READ_PATTERN = /\.from\(\s*['"]chunks['"]\s*\)/
  ALLOWED_RPC_PREFIXES    = ['lib/rag/retrieve/']
  ALLOWED_CHUNKS_PREFIXES = ['lib/rag/store/']

  ✔ the walk reads a real codebase (> 50 files)
  ✔ every file naming the RPC is under lib/rag/retrieve/
  ✔ lib/rag/retrieve/index.ts IS in the RPC matching set          ← anti-vacuity
  ✔ every file reading .from('chunks') is under lib/rag/store/
  ✔ lib/rag/store/chunks.ts IS in the chunks matching set          ← anti-vacuity
  ✔ 'match_chunks' appears in ZERO files under lib/, app/, components/   ← FUSE-07, in TS
```

**The hole, found by reading the existing patterns.** `GENERATION_PATTERN = /@ai-sdk\/|\bgpt-5|openai\.chat\(/`.
A cross-encoder reranker is reached as `import { rerank } from 'ai'` with a plain model string
`'cohere/rerank-v3.5'` — **none of those three sub-patterns matches**. So if FUSE-08 lands a reranker
inside `lib/rag/retrieve/`, `llm-boundary.test.mjs`'s "the retrieval pipeline stays free of the
generation dependency" assertion would **pass silently**, and it is not obvious whether that is correct
(a reranker is not a generation model) or a hole (it is a hosted inference vendor inside the boundary
that exists to keep retrieval diagnosable without inference).

**The plan must decide this explicitly rather than let it drift.** Recommended: put the reranker in its
own directory `lib/rag/rerank/`, add it to the boundary test as a **third tracked surface** with its
own allow-list and its own anti-vacuity assertion, and state in the test's docblock that reranking is
inference-but-not-generation and why that distinction is being drawn. **Note the recurring trap:** do
not prescribe both that docblock and a grep forbidding the vendor string in the same task.

### 5.4 FUSE-04 — the `/search` drill-down

Builder-facing, behind the shared password gate, and CONTEXT.md leaves its exact form to discretion.
Three constraints that are **not** discretionary:

1. **The fused score must never reach a customer surface.** REQUIREMENTS § Out of Scope bans showing it,
   and `lib/rag/citations.ts` already enforces the wider ban structurally — the `Citation` type carries
   no score field and a test asserts `'similarity' in c === false` rather than `=== undefined`, because
   a `{ ...chunk }` spread would pass the weaker check. **Verify the fused score does not leak into
   `envelope.citations`** and keep that test's strong form.
2. `RetrievedChunk` gains four fields and `similarity` becomes nullable, so `/search`, `POST
   /api/search`, `POST /api/chat` and the citation layer all see the shape change. `similarity` being
   nullable is the one that will surface as a TypeScript error — good.
3. The page has **never been opened by a human in a browser** (recorded in STATE.md). Its client
   interactivity is inferred, not observed. The FUSE-04 work is the first realistic opportunity to fix
   that, and doing it under gate pressure at step 5 is the failure mode to avoid.

A minimal form that satisfies the criterion: three numeric columns per result (`lex` / `vec` / `fused`),
an em-dash where an arm did not return the row, and a one-word arm attribution badge
(`лексикален` / `векторен` / `и двата` / `само сливане`) computed with the same rule the eval uses
(§ 6.4) so the page and the number agree.

---

## 6. Steps 2 and 5 — Statistical honesty

### 6.1 EVAL-01 — McNemar, computed correctly

The data is **paired**: the same 40 questions before and after. That makes this a McNemar problem, not
a two-proportion problem, and McNemar is dramatically more powerful. Only the discordant pairs matter:
`b` = miss→hit, `c` = hit→miss.

**Which variant.** With `n = b + c` typically well under 25 here, the chi-square approximation is not
appropriate. The literature's current recommendation is nuanced and worth stating honestly: the
**exact conditional** (binomial) test and the **chi-square with continuity correction** are both
*conservative*, and simulation studies recommend the **mid-p** variant as better calibrated at these
sizes.

**Recommendation, and the reason is procedural rather than statistical:** report the **exact two-sided
binomial McNemar** as the primary p-value, because that is what `PITFALLS.md` § 0.4 used to compute the
committed "minimum `b` required" table the phase is planning against. Switching to mid-p *after seeing
the data* moves the goalposts. **If mid-p is wanted, declare it at step 2 alongside EVAL-02 and report
both from the start.** Confidence: HIGH on the arithmetic; MEDIUM on the "mid-p is better" literature
claim (simulation studies, not a settled consensus).

```js
// scripts/lib/mcnemar.mjs — pure, no dependencies. n = b + c is at most 40 here,
// so C(n,i) * 0.5^n is exactly representable in double precision.
export function mcnemarExact(b, c) {
  const n = b + c;
  if (n === 0) return { b, c, n, p: 1, pMid: 1 };
  const x = Math.min(b, c);
  let pmf = Math.pow(0.5, n);          // P(X = 0)
  let cdf = pmf;                       // P(X <= 0)
  let pmfAtX = x === 0 ? pmf : 0;
  for (let i = 1; i <= x; i++) {
    pmf = (pmf * (n - i + 1)) / i;     // C(n,i) 0.5^n from C(n,i-1) 0.5^n
    cdf += pmf;
    if (i === x) pmfAtX = pmf;
  }
  return {
    b, c, n,
    p:    Math.min(1, 2 * cdf),                    // exact two-sided
    pMid: Math.min(1, 2 * (cdf - 0.5 * pmfAtX)),   // mid-p, reported only if pre-declared
  };
}
```

**The operative fact from `PITFALLS.md` § 0.4, worth repeating in the plan:** reaching the gate needs a
net of **+7** (23 → 30). At net +7 the result is statistically real **only if at most one question
regresses**. `b = 9, c = 2` gives the same headline `30/40` and the same "gate: pass" — and `p = 0.065`,
i.e. not distinguishable from noise. **This is why EVAL-01 forbids a bare `0.750`.**

**Also report the Wilson 95% interval** for the point estimate, because the reader will otherwise assume
the number is precise:

```js
export function wilson(hits, n, z = 1.959964) {
  const p = hits / n, d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}
// 23/40 → [0.422, 0.715];  30/40 → [0.598, 0.858].  They overlap on [0.598, 0.715].
```

**Also required by EVAL-01:** the per-question before/after hit/miss table. It is one extra column in
the results JSON and it is the only thing that makes `b` and `c` auditable.

### 6.2 HARN-05 — `eval:compare`

A **pure function of two committed `--json` files**. It needs no new measurement code: the runner
already emits per-question `rank` and the ordered top-k `contentSha256` list.

```
npm run eval:compare -- eval/baselines/base-40.json eval/baselines/hybrid-40.json
```

Output contract:

| Block | Contents |
|---|---|
| Header | Both files' corpus fingerprints and config stamps, side by side, with **differing fields highlighted**. If the corpus fingerprints differ, refuse — the comparison is meaningless |
| Aggregate | `recall@5`, `@10`, `@20`, `recall@1`, MRR — before, after, delta |
| Discordant | `b` (named ids), `c` (named ids), unchanged count |
| Inference | exact McNemar `p`, Wilson CIs on both point estimates |
| Subgroup | the same table broken out by `question_type` (concrete/conceptual) and by document |
| Attribution | arm-attribution counts for the "after" file (§ 6.4) |
| Hub | the hub-chunk histogram diff |

**Named lists, not just counts.** "These 9 questions flipped to hits: p6-03, n07, …" is what makes
Pitfall 1 checkable by a human — you can read the nine questions and see whether they are the
conceptual ones the product actually needs or the concrete ones it already won.

### 6.3 EVAL-06 — arm attribution, computable with no second query

Because FUSE-02 returns both ranks, every hit classifies from the returned columns alone:

| Class | Rule (with `K = 5`) |
|---|---|
| `vector-only` | `semantic_rank ≤ K` and (`lexical_rank` is null or `> K`) |
| `lexical-only` | `lexical_rank ≤ K` and (`semantic_rank` is null or `> K`) |
| `both` | both ranks `≤ K` |
| `fusion-only` | the row is in the **fused** top-K but **neither** arm's own rank is `≤ K` |

`fusion-only` is the count that answers "did fusion do anything, or is this the vector arm with extra
steps?" A `fusion-only` count of 0 with recall unchanged is the exact signature of the failure mode
Success Criterion 2 was written to prevent: *a lexical index that silently matches nothing coalesces to
zero for every row and produces a fused ranking byte-identical to pure vector search.*

### 6.4 EVAL-04 and EVAL-05 — subgroups and hub chunks

**Subgroup labelling is a one-time pass over 40 rows** and it must happen in step 1, not step 5, because
the *baseline* has to carry the labels too. Add to each fixture pair:

```json
"question_type": "concrete" | "conceptual",
```

Measured in v1.0: misses cluster on conceptual (roles, rights, "do I lose the option"); hits cluster on
concrete (a count, a currency, an email, a named exception). D-08 mandates the same 10/10 split for the
held-out set.

**The non-regression clause, stated as a number so it can block:** no subgroup of ≥ 10 questions may
lose more than one question. At n=20 per subgroup one question is 5 points and two is 10; a 10-point
subgroup drop is a real signal even here. Report `b`/`c` **per subgroup**, not only overall, and watch
the per-document split too — a change that helps parliamentary legalese and hurts tax prose is a change
that hurts the target customer.

**Hub-chunk histogram (EVAL-05):** count, over the 40 questions, how many times each `content_hash`
appears in the top-5; report the top 5 with their counts. The v1.0 measurement to beat: chunk 37 of
`prilojenie-6` took rank 1 for **11 of 68** questions and a top-5 slot for **20 of 68**; only 34 of 60
chunks ever reached rank 1. Adding a lexical arm with **no IDF at all** (`ts_rank_cd` has none; `pg_trgm`
has none) can make this worse, and the stop-word list plus the `ts_rank_cd` length-normalisation bitmask
are the two levers against it. **Report the histogram before and after** — it is how you find out which
of the two did the work.

### 6.5 EVAL-02 — the declared configuration search space

Written **at step 2, dated, before any retrieval code exists**, so it cannot be retrofitted. D-11 caps
gate measurements at **m ≤ 5 on recall@5**; everything else is tuned on **MRR and recall@10**.

Here is the honest enumeration of what is *available* to vary, so the plan can declare which subset is
in the space and which values are **fixed by decision**:

| Knob | Values | Status |
|---|---|---|
| Lexical mechanism | `ts_rank_cd` · `pg_trgm strict_word_similarity` · PGroonga | **In the space** (LEX-05). PGroonga time-boxed and dropped on control failure |
| Truncation `N` | 4, 5, 6 | **In the space**, swept on **MRR** (LEX-06). 3 configurations |
| `ts_rank_cd` bitmask | `1\|32` vs `2\|32` | **In the space**, judged on the hub histogram, not on recall. 2 configurations |
| `rrf_k` | 60 | **FIXED. Not swept.** The optimum is flat across [20,100] |
| Arm weights | 1:1 | **FIXED.** Weighting is the single fastest way to inflate `m` |
| Arm depths | 60 / 60 | **FIXED**, and deliberately independent of `match_count` (§ 2.6) |
| `hnsw.ef_search` | 100 | **FIXED** (already pinned and asserted) |
| `hnsw.iterative_scan` | unset | **FIXED** — Phase 6's decision (§ 4.4) |
| Chunk size | 500 tokens | **FIXED** — a Phase 2 change, out of scope |
| Embedding model | `-small` @ 1536 | **FIXED** — executed and reverted in v1.0 |
| Reranker | off, or `cohere/rerank-v3.5` over top-20 (or top-10 if TTFT fails) | **In the space, and only under D-12** |

Note the arithmetic that makes the cap real: `3 mechanisms × 3 N × 2 bitmasks = 18` combinations are
*reachable*, but only **≤ 5** may be scored on recall@5. The other 13 are scored on MRR and recall@10.
**Every gate run is logged with its configuration and date. A gate run that is not logged did not
happen.** Recommended artefact: `eval/baselines/gate-runs.md`, append-only, one row per run.

### 6.6 The lexical-overlap audit (step 2) — the falsification test

`PITFALLS.md` § Pitfall 1 identifies a real risk of passing dishonestly: **lexical overlap is already
the strongest measured predictor of retrieval success in this project**, and the fixtures were authored
by paraphrasing — which is the very signal a lexical arm recovers. Adding lexical matching will raise
the fixture score *partly by construction*.

Worse, the project record contains **two incompatible predictions** and nobody has reconciled them:

| Source | Claim |
|---|---|
| `MILESTONES.md` § Known Gaps, `EMB-07` | "the misses are overwhelmingly cases lexical matching would catch" |
| `PROJECT.md` + the v1.0 error analysis | **misses cluster on conceptual questions**; hits cluster on concrete ones |

These cannot both be true, and the entire justification for this phase's chosen lever rests on the
first, which was written as an assertion rather than a measurement.

**The audit, run at step 2 before any retrieval code exists, and it is cheap:** for each of the 40
questions, compute the **normalised-token overlap** between the question and its gold chunk, using
`normalizeForLexical` itself (which must therefore exist by step 2 — a small ordering consequence the
planner should note). Then cross-tabulate:

| | High overlap | Low overlap |
|---|---|---|
| v1.0 **hit** | | |
| v1.0 **miss** | | |

- If the **misses** are concentrated in the low-overlap cell, the lexical arm has little to offer them
  and the milestone's premise is wrong. Say so at step 2, when it is cheap, rather than at step 5.
- If a large gain later lands on questions that were already hits **and** already high-overlap, that is
  Pitfall 1 firing, and the `b`/`c` named lists (§ 6.2) will show it.

**Confidence: HIGH that this is the right check. It has never been run, so its outcome is unknown, and
the plan must not assume either answer.**

---

## 7. REFUSE-01…04 — measuring four refusal signals honestly

### 7.1 The four signals

D-18 names four and permits substitution provided four are measured and all four reported.

| # | Signal | Where it comes from | Scale / direction | Prior evidence |
|---|---|---|---|---|
| **S1** | top-1 vector similarity | `similarity` column, already there | Real scale — but **measured inverted** in Bulgarian (unanswerable median 0.3887 vs answerable 0.3845) | The **control**. Known dead. Include precisely so the others have a floor to beat |
| **S2** | top-1 lexical score | `lexical_score` column, free from FUSE-02 | Real scale, real direction: an unanswerable question genuinely shares fewer rare terms with the corpus | **Unmeasured.** Weakness: it is exactly the signal that fails on paraphrased/conceptual questions — the population that must not be over-refused (D-15) |
| **S3** | cross-arm agreement | `count(rows where lexical_rank ≤ K and semantic_rank ≤ K)`, free from FUSE-02 | Scale-free consensus, needs no calibration; read as a small integer, not squeezed into a score. **Exactly what RRF's design rewards** | **Unmeasured.** Strongest structural fit |
| **S4** | query-term coverage | Computed in TypeScript from the returned `content` + `normalizeForLexical` — **zero extra queries** | Real scale, real direction, and it is the only candidate that is **independent of the ranking** | **Unmeasured.** Recommended refinement: weight each term by IDF (`log(N_chunks / df(term))`), computable with one cheap cacheable query over `chunks`. A rare term appearing is much stronger evidence than a common one |

**A fused RRF score is not a candidate, and the reason is arithmetic, not preference.**
`fused = Σ 1/(k + rank)` depends on **rank only**. A chunk topping both arms scores `2/61 = 0.0328`
whether the question is answerable or not. The top fused score is very nearly constant across queries;
thresholding it is thresholding a constant. Any plan that says "rebuild gate 1 on the hybrid score"
without naming *which number* is asserting something the mathematics does not support.

### 7.2 The measurement design

**One run, one JSON file, one row per question, six columns plus four signal columns.**

```json
{
  "question_id": "p6-03", "population": "answerable", "language": "bg",
  "question_type": "concrete", "document": "prilojenie-6.pdf",
  "s1_top1_similarity": 0.4103,
  "s2_top1_lexical":    0.0871,
  "s3_arm_agreement":   3,
  "s4_term_coverage":   0.62,
  "s4_term_coverage_idf": 0.41
}
```

**The populations, with their real sizes — state them, because two of them are small and one is
contaminated:**

| Population | Fixture | n | Note |
|---|---|---|---|
| BG answerable | the frozen 40 | 40 | The gate set. Also the false-refusal arm (D-15) |
| BG unanswerable | `eval-unanswerable-bg.json` | 15 | |
| EN answerable | `eval-en-english-doc.json` | **4** | Thin. Any English claim must be reported with `n = 4` attached |
| EN unanswerable | `eval-unanswerable-en.json` | 15 | **⚠️ CONTAMINATED — see below** |

> **⚠️ THE CONTAMINATION, RECORDED IN STATE.md AND EASY TO MISS.** Phase 4 measured that the negative
> population is contaminated **by the project's own committed fixture**: `injection-bg-en.md` states a
> ten-year retention period, which makes `un-bg-08` and `un-en-07` **answerable**. `max(EN unanswerable)`
> moved 0.2714 → 0.5214, above the highest EN answerable top-1, and `MIN_SIMILARITY`'s English
> calibration was declared **void**.
>
> **D-01's rebuild script must decide, in writing, whether `injection-bg-en.md` is in the frozen
> corpus** — because that single decision determines whether 2 of the 30 unanswerable pairs are valid
> data or noise. Either exclude the document (and say so) or exclude the two pairs (and say so). Doing
> neither silently reintroduces the defect that voided the last calibration.

### 7.3 Picking a threshold honestly (REFUSE-03 + D-14 + D-15)

**Not by eyeballing medians.** For each signal, sweep every candidate threshold and report the full
operating curve:

| Threshold | Unanswerable refused (coverage) | **Answerable refused (false refusals)** |
|---|---|---|

Then apply the decision rule, which is fully determined by the locked decisions and should be
implemented as code rather than judgement:

```
best(signal) = the threshold maximising unanswerable coverage
               SUBJECT TO false-refusal count == 0        // D-15, a hard ceiling
if best(signal) yields coverage == 0 for all four signals:
   → REFUSE-04 closes as HONESTLY UNMET (D-16). Gate 1 unchanged. Distributions committed.
```

D-14 (a wrong answer costs more than a refusal) is what breaks ties **within** the feasible region;
D-15 defines the region and **binds** D-14. Report, per signal:

- The two distributions (answerable / unanswerable), with `n` for each.
- **AUC / probability of superiority** — a single number for "how separated are these?", which is
  robust to the shape of the distributions and directly comparable across the four signals. An AUC of
  0.5 means no separation; the v1.0 finding predicts S1's AUC will be **below** 0.5 for Bulgarian
  (inverted).
- The chosen threshold and its (coverage, false-refusals) pair.
- **Explicitly: the sample sizes.** At 40 vs 15 the AUC's confidence interval is wide. A bootstrap CI
  costs ten lines and stops a 0.68 AUC being read as a finding.

**The false-refusal arm is built in the same plan as the threshold, never after.** `chat:refusal`
today measures only refusals on questions that *should* be refused — a threshold that refuses
everything scores 6/6 on it. Extend it with an answerable arm asserting **zero** refusals, and keep the
existing gate-1 control probe (which exists precisely because gate 1 fires 0/6 and without it the
script would report a clean sheet while the mechanism carrying the criterion was dead).

### 7.4 REFUSE-02 — where the decision lives

```ts
// lib/rag/retrieve/relevance.ts — pure, no server-only, no imports beyond types
export type RelevanceVerdict =
  | { answerable: true }
  | { answerable: false;
      reason: 'no-rows' | 'no-consensus' | 'weak-lexical' | 'weak-coverage' | 'empty-scope' };

export function judgeRelevance(
  results: readonly RetrievedChunk[],
  queryTerms: readonly string[],
): RelevanceVerdict;
```

`app/api/chat/route.ts` becomes two lines:

```ts
const verdict = judgeRelevance(results, queryTerms);
if (!verdict.answerable) { /* the existing gate-1 branch, with verdict.reason as the log field
                              and as the data-refusal payload RefusalCard already renders */ }
```

**This preserves the structural property the current code exists to guarantee.** Gate 1 returns
**above** the model call site *and above the API-key pre-flight* — both deliberate, both recorded, and
both proven live with no key in the environment (200 + `x-cognexa-generation: skipped`). Keep that
ordering exactly.

It also makes the judgement unit-testable offline against recorded fixtures, and makes swapping
S2 → S3 → S4 a one-file change with no route edit. **Build this function even under D-16** — if no
signal separates, `judgeRelevance` returns `{answerable: results.length > 0}` and the future signal is
a one-function change instead of a route change.

**Two consequences the planner must not miss:**

- `components/chat/RefusalCard.tsx` explains gate 1 as "the SQL floor returned zero rows". That copy
  becomes wrong the moment gate 1 is a relevance judgement, and the copy is Bulgarian customer-facing
  text, so it needs the same care as the rest of the UI contract.
- Gate 2 (the abstention marker) **stays**. It is measured 6/6 in both languages on the real corpus and
  it is the only working net. Gate 1 is a cheap short-circuit for obvious cases, never a replacement.

### 7.5 The honest-unmet path is a *passing* outcome

D-16 and REQUIREMENTS' own note make this explicit, and it needs to be written into the phase's
acceptance criteria rather than left as an escape hatch nobody wants to take. Over-refusal is
**invisible to every instrument this project owns** and is strictly worse for the business than a wrong
answer: a wrong answer produces a complaint; a false refusal produces a silent lost customer. UAT
scenario 12 already showed what a refusal on a valid Bulgarian question looks like in front of a person.

---

## 8. FUSE-08 — the cross-encoder reranker

### 8.1 What is actually available and callable

**Verified in this repo's `node_modules` on 2026-08-27:**

- `typeof require('ai').rerank === 'function'`, `ai@7.0.73`.
- `type RerankingModel = string | RerankingModelV4 | RerankingModelV3` — **a plain model string is
  accepted**, so `'cohere/rerank-v3.5'` resolves through the AI Gateway provider with no import.
- The result shape, read from the installed `.d.ts`:
  ```ts
  interface RerankResult<VALUE> {
    readonly originalDocuments: Array<VALUE>;
    readonly rerankedDocuments: Array<VALUE>;              // sorted by score desc, ≤ topN
    readonly ranking: Array<{ originalIndex: number; score: number; document: VALUE }>;
    readonly providerMetadata?: ProviderMetadata;
  }
  ```
- Call signature: `rerank({ model, documents, query, topN?, maxRetries?, abortSignal?, headers?,
  providerOptions? })`.

```ts
import { rerank } from 'ai';

const { ranking } = await rerank({
  model: 'cohere/rerank-v3.5',
  query: question,
  documents: candidates.map((c) => c.content),
  topN: 5,
});
// ranking[i].originalIndex maps back to candidates[i] — map by originalIndex, NEVER by position.
// This is the same lesson embedTexts already encodes (map by item.index, never by array position).
```

**Auth:** `VERCEL_OIDC_TOKEN` is injected automatically on Vercel deployments — and, notably, it is
**already present in this machine's `.env.local`**, so a local probe may work without creating anything.
OIDC tokens are short-lived and refreshed by `vercel env pull` / `vercel dev`; if the probe 401s, create
one budget-capped `AI_GATEWAY_API_KEY` in the Vercel dashboard.

**Vendor:** `cohere/rerank-v3.5` is the recommendation for one traceable reason — Cohere's Rerank docs
say v3.5 "supports the same languages as `embed-multilingual-v3.0`", and **that model's published
language table lists Bulgarian by name, ISO code `bg`**. Every other vendor says "multilingual" and
leaves Bulgarian to inference. This project has already been burned once by assuming multilingual
coverage transfers (`text-embedding-3-large` scored *worse* on Bulgarian at 6.5× the cost).
`cohere/rerank-v4-fast` is a one-string A/B if v3.5 disappoints — but its Bulgarian support is asserted,
not documented.

**Cost:** $2.00 per 1 000 searches list. Phase 5's whole evaluation is 40 questions × ≤ 5 configurations
= **200 searches ≈ $0.40**. Deployed usage of ~500 questions/month ≈ **$1.00/month**. The financial
commitment is not the issue; the *architectural* one is a second inference vendor in the hot path, and
AI Gateway absorbs most of that (no signup, no second credential in production, prepaid budget cap).

### 8.2 Latency — the real risk, and it lands entirely on TTFT

| Source | Figure | Confidence |
|---|---|---|
| Vendor-adjacent benchmarking | ~80–150 ms p50 for chunks under 2k tokens; 200 ms+ p99 past 3k | MEDIUM |
| Independent third-party benchmark | p50 373 ms, mean 570 ms, p90 617 ms (different conditions) | LOW-MEDIUM |
| **Honest working range for this shape** | **150–400 ms added at p50** | MEDIUM |

No published figure exists for Bulgarian input specifically.

**Why it is a gate risk.** Reranking happens *before* the first generated token — the current design
streams citations before tokens, and the reranker decides which citations exist, so it must complete
first. **You cannot hide it behind the stream.** The shipped baseline is a **deployed median TTFT of
1228 ms against a < 2000 ms criterion**, with a documented tail where **5 of 27 runs exceeded 2 s and
all five were Bulgarian**. Adding 150–400 ms leaves 370–620 ms of headroom and makes the existing
Bulgarian tail materially worse. Fusion's own added SQL cost lands on top.

**Therefore, if the reranker is pulled in (D-12 says it ships in the live product, not just the eval):**

- `npm run chat:ttft -- --base <deployed-url>` runs **in the same plan**, and the < 2000 ms median
  criterion is **re-asserted, not inherited**.
- `npm run chat:refusal` re-runs too — hybrid plus reranking changes what reaches the model on
  unanswerable questions, and the 6/6 result is not inherited either.
- **Mitigation if TTFT fails: rerank the top 10, not the top 20.** Halving the payload roughly halves
  the compute, and HARN-06's `recall@10` number tells you in advance whether that costs anything.
- HARN-06 is what decides whether this lever can work at all: if `recall@20 − recall@5 ≈ 0`, the
  reranker has nothing to recover and D-13 applies without spending the session.

### 8.3 LLM-as-reranker — evaluated and rejected

The pragmatic-sounding alternative is to have `gpt-5.4-mini` score the top-20. **Do not.** Three
independent reasons, any one of which is sufficient:

1. **It reimports the non-determinism this milestone exists to eliminate.** REQUIREMENTS § Out of Scope
   bans "LLM-as-judge answer metrics" for exactly this reason; LLM-as-reranker is the same class, and it
   would sit *inside the number the gate is measured on*. A retrieval gate whose ranking is
   non-deterministic cannot satisfy HARN-01.
2. **It breaks the retrieval/generation boundary.** `tests/llm-boundary.test.mjs`'s
   `RETRIEVAL_PIPELINE_PREFIXES` assertion forbids the generation dependency in `lib/rag/retrieve/`, and
   `openai.chat(` is one of the three patterns it matches. The assertion's docblock says why: retrieval
   must stay runnable and diagnosable with no generation in the loop — *that is what makes a bad answer
   attributable*. This is the property Phase 3's retired premise cost the project once already.
3. **Cost and latency are worse, not better.** 20 chunks × ~500 tokens = ~10 000 input tokens per
   question at generation prices, against $0.002 per search for a purpose-built cross-encoder, with a
   full generation round trip on TTFT instead of a single scoring call.

---

## 9. EVAL-03 — the held-out set

### 9.1 Composition and authoring (D-06 … D-08)

- ≥ 20 new Bulgarian questions against **the same two documents already in the corpus**.
- Claude drafts **30 candidates**; the user selects 20 and **rewords each one in their own words**. The
  rewording is required. Phase 3's precedent — 20 questions approved with **zero rewrites** — is the
  recorded reason.
- Declared composition **10 concrete + 10 conceptual**, labelled in the fixture, so EVAL-04's subgroup
  check runs on the held-out set too.
- The same `_anti_leakage_rule` the existing fixtures carry, and the same `content_hash` keying.

### 9.2 D-09 — proving "authored after freeze", mechanically

The fixture carries `approved_by` and `frozen_at_commit`. The runner must refuse to score if either is
absent. The stronger check, and the one that actually proves the property:

```bash
# 1. The freeze commit must be an ancestor of HEAD — i.e. the implementation really is frozen.
git merge-base --is-ancestor "$FROZEN_AT_COMMIT" HEAD || refuse

# 2. THE REAL TEST: the held-out fixture must NOT have existed at the freeze commit.
#    `git cat-file -e` must FAIL. If it succeeds, the fixture predates the freeze and is not held out.
if git cat-file -e "$FROZEN_AT_COMMIT:eval/fixtures/heldout-bg.json" 2>/dev/null; then
  refuse "the held-out fixture already existed at the freeze commit — it is not held out"
fi

# 3. No retrieval source file may have changed since the freeze.
git diff --quiet "$FROZEN_AT_COMMIT" HEAD -- lib/rag/ supabase/migrations/ || refuse
```

Check (2) is the one worth building carefully — it is the only one that is falsifiable by the thing
D-09 is actually worried about. Note the fragility to rebasing and amending: record the freeze SHA in
the plan document as well as in the fixture, and do not rewrite history after the freeze.

### 9.3 D-10 — run exactly once, mechanically

After a scored run, write a receipt to `eval/receipts/heldout-<fingerprint>.json` containing the
fixture's sha256, the corpus fingerprint, the config stamp, the timestamp and the result. **Refuse to
score again if a receipt already exists for the same triple.** The override is deleting a committed
file — which shows up in `git status` and in review, which is exactly the property "discipline alone"
has failed to provide twice in this project.

**D-10 is absolute:** if the 40 reach ≥ 0.75 and the held-out set does not, the phase closes
`gate: fail — accept` with both numbers reported and the divergence named as overfitting. There is no
second held-out set and no second round of tuning.

---

## Don't Hand-Roll

| Problem | Don't build | Use instead | Why |
|---|---|---|---|
| Reciprocal Rank Fusion as a package | — | **Do hand-roll it.** Four lines of SQL + a 15-line reference function | `fusion-rank` (23 downloads/month), `pg-hybrid-rrf` (148, `0.1.0`, one month old), `hybrid-search-pgvector` (12), `@lathrys-at/ruffle` — all single-maintainer, all under six months old, and each would put a third party between you and the exact logic the gate measures. Same judgement that rejected LangChain for a text splitter |
| Bulgarian stemming | A Postgres dictionary; a hunspell load; `unaccent` | `normalizeForLexical` in TypeScript | Every data-driven dictionary template needs files under `$SHAREDIR/tsearch_data`; `unaccent` is verifiably inert on Bulgarian; **no maintained Bulgarian stemmer exists on npm** (`bulstem`, `bulgarian-stemmer`, `node-bulstem`, `nlp-bg` all 404; Snowball has no Bulgarian algorithm) |
| A Bulgarian stop-word list | A runtime dependency | Vendored `.ts` data file, merged with a corpus-derived list | 200 static strings in a package dormant since 2022. LEX-07 says data, not dependency |
| A cross-encoder | A local ONNX / `@xenova/transformers` reranker | `rerank()` from the installed `ai@7.0.73` via AI Gateway | Native binaries, a model download at cold start, and the 250 MB Vercel bundle cap. Categorically excluded by the deployment target |
| Similarity arithmetic in TypeScript | A cosine helper | The `<=>` operator in SQL | Already the project's rule: no file under `lib/rag/retrieve/` contains distance math, so the "higher is better" sign can only be wrong in one line of the migration. **RRF must follow the same rule** |
| McNemar / Wilson | A stats package | ~25 lines of pure JS (§ 6.1) | `n ≤ 40` means exact binomial arithmetic is trivially representable in double precision. A dependency here would be a dependency in the one place the number must be auditable |
| A migration-time lexical backfill | `UPDATE chunks SET content_norm = <SQL expression>` | `npm run lexical:backfill`, modelled on `embed-backfill.mjs` | A PL/pgSQL reimplementation is a **second implementation of the one function that must be symmetric**, and the strategy will change at least once (the `N` sweep), which a migration UPDATE cannot re-run |
| A second Supabase query path for the lexical arm | Two RPCs fused in TypeScript | One RPC | The service role bypasses everything and there is no RLS backstop. A second path is a second place Phase 6's `client_id` filter can be forgotten — and the lexical one is the one added under schedule pressure |

**Key insight:** everything this phase needs already exists in the repository or in Postgres. The
temptation is not to add a library — it is to add a *second code path*. Every second path (a second RPC,
a second normaliser, a second `chunks` read) is a place the two halves can silently drift, and this
phase's characteristic failure is silence, not error.

---

## Common Pitfalls

### P1 — The lexical arm matches nothing and it looks like "hybrid didn't help"
**What goes wrong:** the index and the query are normalised differently. `@@` is false for every row,
the lexical CTE is empty, every `lexical_rank` coalesces to 0, and the fused ranking is **byte-identical
to pure vector search** — scoring exactly the baseline.
**Why:** four distinct asymmetry modes (§ 3.3), one of which ("both stemmed, different `N`") is the
worst because it is not zero and therefore looks like it works.
**Avoid:** one function producing both streams; `content_tsv` generated from `content_norm`; the
inflection unit test; `N` and the stop-list hash in the config stamp; **LEX-04's positive control run
before fusion exists**.
**Warning signs:** fused recall exactly equals baseline recall; `fusion-only` attribution count is 0;
`ts_rank_cd` returns 0 for a known match.

### P2 — Hybrid re-wins questions the vector arm already won
**What goes wrong:** recall goes up, the gate passes, and every gain is on questions that were already
hits plus a few coin flips.
**Why:** hits cluster on **concrete** questions carrying un-paraphrasable literal tokens (`ДДС`,
`чл. 15`, `НАП`, a date, an `@` address) — exactly where lexical matching fires hardest. Misses cluster
on **conceptual** questions, expressed in different words from the question, where lexical matching has
least to offer.
**Avoid:** the step-2 overlap audit (§ 6.6); named `b`/`c` lists rather than counts; per-subgroup
non-regression; the held-out set.
**Warning signs:** `b` is large and every id in it is `question_type: concrete`; `recall@1` falls while
`recall@5` rises.

### P3 — Recall@5 improves and the product does not
**What goes wrong:** the gold chunk now sits at rank 4 behind three plausible wrong ones and the model
still writes from the wrong document; or hybrid + reranking adds 400 ms to a TTFT that is already
1228 ms with a Bulgarian tail.
**Avoid:** report `recall@1` and MRR beside `recall@5` **always** — if @5 rises while @1 falls, the gold
chunk moved *into* the window but *down* it, which is a common RRF outcome and makes the model's job
harder. Re-run `chat:ttft` on the **deployed** URL. Re-run `chat:refusal`. **Read the answers to the
questions that flipped miss→hit** — v1.0's record contains a five-citation answer built entirely from
the wrong document, and no retrieval metric would have caught it.
**Warning signs:** `searchChunks` `tookMs` more than doubles; the Bulgarian TTFT tail worsens.

### P4 — Thresholding the fused score
**What goes wrong:** gate 1 becomes `if (fused[0] < T) refuse`, `T` is tuned on the 15 known-unanswerable
questions, it passes, ships, and over-refuses valid questions in front of a customer — which has
**already happened once** on the old threshold (UAT scenario 12).
**Why:** `Σ 1/(k+rank)` is a function of rank only; the top fused score is near-constant across queries.
**Avoid:** § 7. Do not threshold the fused score. Build the false-positive arm **first**.

### P5 — Weakening the drift assertions to make them pass
**What goes wrong:** the fusion migration breaks `retrieval-verify.mjs`, someone deletes the offending
fragment, and the strongest safety net in the repo quietly loses its teeth.
**Avoid:** § 5.2. The count of assertions must go **up**, 4 → ≥ 6. Keep A2's `<->`/`<#>` negative
control; add the same falsifiable structure for the lexical index.

### P6 — Prescribed prose defeating its own grep
**What goes wrong:** a plan mandates a docblock explaining a rule **and** a grep enforcing that rule,
and the docblock breaks the grep. **15+ recorded occurrences across v1.0**, named in `RETROSPECTIVE.md`
as a planning-time smell.
**Why this phase is worse:** it adds a forbidden token that will legitimately appear in *reasoning* about
the phase.
**Avoid:** when a task prescribes both a comment and a grep, write the explanation in the **plan**, not
in the code. If a code comment genuinely must exist, hand-check it against the grep at authoring time.

### P7 — The primitives-then-observability precedent
**What goes wrong:** a plan lists requirement IDs in its frontmatter that its own work cannot possibly
close, and the requirement is marked complete or left Pending in confusion. **Nine recorded instances
across v1.0.**
**Expect it here:** LEX-01 and LEX-02 will exist before LEX-03 can measure anything; FUSE-01/02/03 will
exist before FUSE-09 can be scored; REFUSE-02 will exist before REFUSE-04 can close. **Write the
expected Pending states into the plans rather than discovering them at each summary.**

### P8 — A configuration change silently halting the harness
**What goes wrong:** the fingerprint includes `RRF_K`, someone changes it, the harness refuses to run,
and the tuning loop becomes unusable — so someone disables the check.
**Avoid:** § 2.3's split. Corpus drift halts. Config change forces a new baseline file and is recorded,
not refused.

---

## Runtime State Inventory

This phase renames a database function, adds columns, rebuilds a corpus and relocates fixtures. A grep
audit finds the files; it does not find these.

| Category | Items found | Action required |
|---|---|---|
| **Stored data** | (a) **Every existing chunk has `content_norm = NULL`** — the lexical arm matches nothing until the backfill runs. (b) `chunks.id` values are **regenerated by D-01's corpus rebuild**, invalidating any uuid-keyed artefact (the fixtures are `content_hash`-keyed, so they survive; **verify no committed result file is uuid-keyed**). (c) The **eval tenant row (D-03) does not exist** and must be seeded. (d) The eval tenant's `documents` and `chunks` do not exist and are created by the rebuild script. (e) `documents_tenant_hash_idx` is `unique (tenant_id, content_hash)` — re-uploading the same file **into the same tenant** will conflict; the rebuild must delete first, as D-01 says | **Data migration** (backfill script + rebuild script) **and** a **code edit** (`replaceChunks` writes `content_norm` for new chunks). These are two separate tasks and both must appear in the plan |
| **Live service config** | Supabase hosted Postgres is the only live service. The migration must be pushed with `supabase db push --db-url` — the CLI holds **no access token** on this machine (recorded Phase 1 decision), so `link`/`--linked` will not work. **Vercel:** no new environment variable is required for Phase 5 unless the reranker ships; the eval tenant id is **local-only and must not be set in Vercel** | Manual `db push`; a one-line note that `EVAL_TENANT_ID` never reaches Vercel |
| **OS-registered state** | **None — verified.** No scheduled tasks, no pm2, no systemd, no launchd. The project's only automation is npm scripts and Vercel's git integration | None |
| **Secrets / env vars** | `.env.local` currently holds `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DEFAULT_TENANT_ID`, `APP_PASSWORD`, `SUPABASE_DB_URL`, `VERCEL_OIDC_TOKEN`, `OPENAI_API_KEY`, `VERCEL_AUTOMATION_BYPASS_SECRET`. **New:** `EVAL_TENANT_ID` (local only). **Conditional:** `AI_GATEWAY_API_KEY` only if `VERCEL_OIDC_TOKEN` proves stale for the reranker probe. **No existing key is renamed.** `tenant.ts` declares itself the only reader of `DEFAULT_TENANT_ID` — adding a second tenant source must not violate that or must amend it deliberately | Add one local variable; update `.env.example` |
| **Build artifacts / generated files** | (a) **`lib/database.types.ts` is stale the moment the migration lands** — `searchChunks` will not compile against the new RPC until `npm run db:types` regenerates it, and `gen-types.mjs` **line 82** hard-codes `'match_chunks'` and will fail with a misleading error first. (b) `tsconfig.tsbuildinfo` is a stale incremental cache — harmless, but a confusing typecheck result should prompt deleting it. (c) `node_modules` unchanged (zero new dependencies) | Regenerate types; update `gen-types.mjs` in the same commit as the rename |
| **Committed artefacts that move (D-05)** | The 7 fixtures under `.planning/phases/03-…/eval/`, the 2 under `.planning/phases/04-…/eval/`, and both `results/` directories. **Three scripts hard-code the 04 path**: `chat-refusal-verify.mjs:102`, `chat-ttft.mjs:83`, `chat-probe.mjs:79`. `.planning` documents reference the old paths in prose | `git mv` + update the three constants **in the same commit**. Prose references in closed phase documents are history and should not be rewritten |

**The canonical question, answered:** after every file in the repo is updated, the hosted Supabase
database still holds 143+ chunks with `content_norm = NULL`, a `match_chunks` function that must be
explicitly dropped, no eval tenant, and a generated types file that no longer matches the schema. None
of those is fixed by editing source.

---

## Environment Availability

Probed on this machine, 2026-08-27.

| Dependency | Required by | Available | Version | Fallback |
|---|---|---|---|---|
| Node.js | everything | ✓ | **v24.14.0** (`package.json` engines says `22.x`) | — |
| npm | everything | ✓ | 11.12.0 | — |
| git | D-09's freeze proof, `git mv` | ✓ | 2.53.0.windows.1 | — |
| **Docker** | `supabase db reset`, `npm run db:verify` (local replay) | **✗ MISSING** | — | **`npm run db:verify:remote` + `supabase db push --db-url`.** This is the established path and is already recorded as a project constraint |
| **psql** | direct SQL | **✗ MISSING** | — | `@supabase/postgres-meta` (a devDependency) via `SUPABASE_DB_URL`, exactly as `retrieval-verify.mjs` and `db-verify.mjs` already do |
| `SUPABASE_DB_URL` | `retrieval:verify`, `db:verify:remote`, all schema probes | ✓ in `.env.local` | session-mode pooler, port 5432 | — |
| `OPENAI_API_KEY` | embedding the corpus + freezing the query cache | ✓ | — | — |
| `VERCEL_OIDC_TOKEN` | AI Gateway auth for `rerank()` | ✓ present, **freshness unverified** | short-lived | `AI_GATEWAY_API_KEY` from the Vercel dashboard (budget-capped) |
| `AI_GATEWAY_API_KEY` | reranker, if OIDC is stale | ✗ | — | Create one, or use a free Cohere trial key (1 000 calls/month, **evaluation only, never the deployed app**) |
| `EVAL_TENANT_ID` | D-03 | ✗ — new | — | None; must be created |
| `ai@7.0.73` `rerank` | FUSE-08 | ✓ verified by execution | 7.0.73 | — |

**Missing dependencies with no fallback:** none.

**Missing dependencies with fallback:**

- **Docker** — the binding one. Consequences the plan must accept: `0001_init.sql` **has never been
  replayed from zero**, so the new `0002_*.sql` will likewise only ever be proven against the hosted
  project. `supabase db diff` (dashboard-drift detection) stays unavailable. The migration must be
  written to be replay-safe (`if exists` / `if not exists` throughout) even though nobody can prove it.
- **psql** — fully covered by the existing `postgres-meta` path. Note `retrieval-verify.mjs`'s
  `max: 1` pool comment: it is **load-bearing**, because assertion 2 sets session GUCs in one query and
  reads a plan in the next. Any new script that sets session GUCs must copy that.
- **Node 24 vs engines 22.x** — already bitten this project once: `process.exit()` while a Supabase
  keep-alive socket is mid-close aborts libuv on Windows and the shell sees **127**, not the requested
  code. `eval-retrieval.mjs` documents the fix (throw a `StopRun`, set `process.exitCode`, let the loop
  drain). **Every new script must follow the same pattern**, and any gate step that reads an exit code
  must treat 127 as "the script crashed", never as a recall failure.

---

## Validation Architecture

`.planning/config.json` sets `workflow.nyquist_validation: false`, so this section is advisory rather
than a required deliverable. It is included because the parent request asked for it and because this
phase's whole point is measurement.

### Test framework

| Property | Value |
|---|---|
| Framework | `node:test` (built in), driven through `tests/ts-resolve.mjs` so real `.ts` source is imported |
| Config file | none — `package.json` `"test"` script |
| Quick run | `node --import ./tests/ts-resolve.mjs --experimental-strip-types --test tests/<file>.test.mjs` |
| Full suite | `npm test` (= `tsc --noEmit` **then** all of `tests/*.test.mjs`) |

### Phase requirements → test map

| Req | Behaviour | Type | Command | Exists? |
|---|---|---|---|---|
| LEX-01 | Inflection table maps every form to one token | unit | `--test tests/lexical.test.mjs` | ❌ new |
| LEX-01 | Terms shorter than 3 chars are dropped (this is what makes the `' or '` join safe) | unit | same file | ❌ new |
| LEX-04 | Verbatim chunk copy → rank 1, non-zero score | integration, live DB | `npm run eval:lexical -- --positive-control` | ❌ new |
| FUSE-03 | `fuseRrf` matches the SQL, including one-arm-only rows | unit | `--test tests/rrf.test.mjs` | ❌ new |
| FUSE-03 | Recomputing `fused_score` from returned ranks reproduces SQL's ordering | integration | same, fed a recorded RPC result | ❌ new |
| FUSE-05 | One call site for the RPC; one for `.from('chunks')`; zero `match_chunks` | unit (static walk) | `--test tests/rag-boundary.test.mjs` | ❌ new |
| FUSE-06 | Function pinned, not drifted; lexical index usable; zero old function | integration | `npm run retrieval:verify` | ✅ extend 4 → ≥ 6 |
| FUSE-07 | Old signature is gone | integration | same (assertion A5) | ❌ new assertion |
| HARN-01 | Three runs bit-identical on rank + hash vectors | integration | `npm run eval:retrieval -- … --repeat 3 --assert-identical` | ❌ new flag |
| HARN-03 | A drifted corpus refuses to produce a number | integration + a negative control | same, with a deliberately mutated expected fingerprint | ❌ new |
| REFUSE-02 | `judgeRelevance` is pure and correct over recorded fixtures | unit | `--test tests/relevance.test.mjs` | ❌ new |
| REFUSE-03 | Zero refusals on the answerable arm | integration, live | `npm run chat:refusal` (extended) | ✅ extend |
| EVAL-01 | McNemar and Wilson arithmetic | unit | `--test tests/stats.test.mjs` — check `b=6,c=0 → p≈0.031` and `b=8,c=1 → p≈0.039` against `PITFALLS.md` § 0.4's committed table | ❌ new |

### Sampling rate

- **Per task commit:** `npm test` (typecheck + all unit tests, offline, no key, seconds).
- **Per wave merge:** `npm test` + `npm run retrieval:verify` (hosted DB).
- **Phase gate:** the above, plus the eval suite, plus `chat:refusal` and `chat:ttft` **against the
  deployed URL** — the v1.0 rule that only the deployed URL counts still stands.

### Gaps to close first

- [ ] `tests/lexical.test.mjs` — LEX-01
- [ ] `tests/rrf.test.mjs` — FUSE-03
- [ ] `tests/rag-boundary.test.mjs` — FUSE-05 (**create**, per correction C1)
- [ ] `tests/stats.test.mjs` — EVAL-01
- [ ] `tests/relevance.test.mjs` — REFUSE-02
- [ ] No framework install needed.

**A note that matters more than the list.** The 260822-rk7 defect is the governing precedent here: a
route shipped a parameter the model rejects with a 400 on **every** call, and `npm run typecheck`, 171
passing tests, `npm run build`, both acceptance greps and both offline self-tests all stayed green,
**because not one of them makes a network call.** Every offline test above is necessary and none is
sufficient. **The SQL function, the lexical index and the reranker each need at least one live call
before anything is claimed about them.**

---

## Open Questions

1. **Does the lexical arm help the questions that actually miss?**
   *Known:* misses cluster on conceptual questions; lexical overlap is the strongest measured predictor
   of success. *Unclear:* whether those two facts make the phase's chosen lever the wrong one.
   *Recommendation:* the step-2 overlap audit (§ 6.6) answers it before a line of retrieval code is
   written. **Do not let a plan assume either answer.**

2. **What is the complementarity ceiling?**
   *Known:* it bounds anything fusion can achieve and is nearly free to compute (§ 3.8). *Unclear:* its
   value. *Recommendation:* measure it at step 3 and report it beside the arm recalls. If it is below
   0.75, step 4's tuning loop is unnecessary and D-12/D-13 apply immediately.

3. **Does any of the four refusal signals separate the populations?**
   *Known:* S1 is measured inverted for Bulgarian; S2/S3/S4 are unmeasured. *Unclear:* everything else.
   *Recommendation:* § 7's decision procedure, and **D-16's honest-unmet outcome must be written into
   the acceptance criteria as a pass**, not left as an escape hatch.

4. **Does Groonga bigram-split Cyrillic?**
   *Known:* Groonga's docs state ASCII → whitespace-split, non-ASCII → bigram, and Cyrillic is
   non-ASCII (MEDIUM). *Unclear:* no source demonstrates it for Cyrillic. *Recommendation:* the
   `pgroonga_tokenize` probe in § 3.4, then the positive control, then drop or keep. One session.

5. **How much run-to-run variance do live query embeddings actually cause on these 40 questions?**
   *Known:* the mechanism is real; the magnitude is quoted from community reports, never measured here.
   *Recommendation:* HARN-07 gets this for free — run the baseline once frozen and once live and diff
   the rank vectors. It is the first real measurement this project would have of a cause it has been
   reasoning about since Phase 4.

6. **Is `injection-bg-en.md` in the frozen corpus?**
   *Known:* it contaminates 2 of the 30 unanswerable pairs and voided the last English calibration.
   *Unclear:* whether D-01's rebuild includes it. *Recommendation:* **decide in writing at step 2.**
   Either answer is defensible; silence is not.

7. **Does `cohere/rerank-v3.5` actually help on Bulgarian?**
   *Known:* Cohere is the only vendor naming Bulgarian in its own documentation. *Unclear:* quality on
   this corpus; no Bulgarian reranking benchmark exists. *Recommendation:* only under D-12, and measure
   it on the 40 before shipping it — and re-measure deployed TTFT in the same plan.

8. **Is the AI Gateway free tier real for a per-search-priced model?**
   *Known:* `cohere/rerank-*` carries the free-tier flag; the catalogue shows `$0.00/1M` in a
   token-denominated column, which may be a display artefact. *Recommendation:* one call, then read the
   usage dashboard. This affects only the budget narrative, and the worst realistic case is $1/month.

---

## Sources

### Primary — verified against this repository or by reading source (HIGH, reproducible)

- `supabase/migrations/0001_init.sql`, `lib/rag/retrieve/index.ts`, `lib/rag/retrieve/types.ts`,
  `lib/rag/store/chunks.ts`, `lib/rag/config.ts`, `lib/rag/tenant.ts`, `lib/rag/embed/{index,query,client}.ts`,
  `lib/rag/text/{normalize,tokens}.ts`, `app/api/{search,chat}/route.ts`,
  `app/(dashboard)/search/page.tsx`, `lib/database.types.ts` — read in full or in the ranges cited.
- `scripts/{eval-retrieval,retrieval-verify,eval-corpus-dump,gen-types}.mjs`,
  `scripts/{chat-refusal-verify,chat-ttft,chat-probe}.mjs`, `tests/llm-boundary.test.mjs`, `package.json`.
- `node -e "typeof require('ai').rerank"` → `function`; `ai@7.0.73`.
- `node_modules/ai/dist/index.d.ts` — `declare function rerank(...)` signature,
  `type RerankingModel = string | RerankingModelV4 | RerankingModelV3`, `interface RerankResult`.
- `node_modules/openai/resources/embeddings.js` L25-47 — the SDK defaults `encoding_format` to
  `'base64'` "for performance reasons" and decodes it itself.
- Environment probes: `docker --version` → **missing**; `psql --version` → **missing**;
  `node --version` → v24.14.0; `.env.local` key names.
- [`postgres/postgres` → `contrib/pg_trgm/trgm_op.c`](https://raw.githubusercontent.com/postgres/postgres/master/contrib/pg_trgm/trgm_op.c)
  — multi-byte trigrams reduced to the **upper 3 bytes of a legacy CRC32**, with the source comment
  *"use only 3 upper bytes from crc, hope, it's good enough hashing"*.

### Primary — official documentation (HIGH)

- [PostgreSQL — Controlling Text Search](https://www.postgresql.org/docs/current/textsearch-controls.html)
  — `ts_rank` / `ts_rank_cd` signatures; the normalisation bitmask (0/1/2/4/8/16/32) with `0` = "ignores
  document length"; `ts_rank_cd` returns zero for stripped tsvectors; **`websearch_to_tsquery` "will not
  recognize tsquery operators, weight labels, or prefix-match labels in its input"**; `plainto_` vs
  `phraseto_` vs `to_tsquery`.
- [PostgreSQL — pg_trgm](https://www.postgresql.org/docs/current/pgtrgm.html) — `similarity` / `%` (0.3),
  `word_similarity` / `<%` (0.6), `strict_word_similarity` / `<<%` (0.5); `gin_trgm_ops` supports
  `%`, `<%`, `%>`, `<<%`, `%>>` while GiST additionally supports the distance operators; non-word
  characters ignored; comparisons case-insensitive in a default build.
- [PostgreSQL — Dictionaries](https://www.postgresql.org/docs/current/textsearch-dictionaries.html) —
  `ispell`/`synonym`/`thesaurus` and `simple`'s stop-word file all resolve under `$SHAREDIR/tsearch_data`.
- [Supabase Docs — Hybrid search](https://supabase.com/docs/guides/ai/hybrid-search) — the reference
  `hybrid_search` function, verbatim: `full outer join`, `coalesce(1.0/(rrf_k + rank_ix), 0.0)`,
  `least(match_count, 30) * 2` per arm, `rrf_k` default 50, and the note that "`ts_rank_cd` is not
  indexable but will only rank matches of the where clause".
- [Groonga — TokenBigram](https://groonga.org/docs/reference/tokenizers/token_bigram.html) — *"TokenBigram
  uses white-space-separate like tokenize method for ASCII characters"* / *"TokenBigram uses bigram
  tokenize method for non-ASCII characters"*. Cyrillic is non-ASCII; Cyrillic is **not** named explicitly.
- [PGroonga — `pgroonga_tokenize`](https://pgroonga.github.io/reference/functions/pgroonga-tokenize.html)
  — signature and the `'tokenizer', 'ModuleName(...)'` option form.
- [Cormack, Clarke & Buettcher, SIGIR '09](https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf) —
  the RRF formula; `k = 60` used **without training**.
- [Elasticsearch — Reciprocal Rank Fusion](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/reciprocal-rank-fusion)
  — the formula restated, rank constant default 60, semantics of `k`.
- [AI SDK Core — `rerank`](https://ai-sdk.dev/docs/reference/ai-sdk-core/rerank) and
  [Vercel — AI Gateway Reranking](https://vercel.com/docs/ai-gateway/modalities/reranking) —
  `rerank({ model: 'cohere/rerank-v3.5', … })` with a plain string; OIDC on Vercel, `AI_GATEWAY_API_KEY`
  locally.
- [Cohere Docs — Rerank](https://docs.cohere.com/docs/rerank) and
  [Cohere Docs — Embed](https://docs.cohere.com/docs/cohere-embed) — v3.5 "supports the same languages as
  `embed-multilingual-v3.0`", whose table **lists Bulgarian by name, `bg`**.
- [pgvector README](https://github.com/pgvector/pgvector) — post-filtering after the index scan;
  `hnsw.iterative_scan` requires ≥ 0.8.0; distance filters belong outside a materialised CTE.

### Project-internal evidence (HIGH — measured by this project)

- `.planning/research/{STACK,PITFALLS,ARCHITECTURE,SUMMARY}.md` — the v1.1 research, all four read.
- `.planning/STATE.md` — the accumulated decision log, the Blockers/Concerns section (the contaminated
  negative population, the Bulgarian latency tail, the scoped-vs-unscoped corpus-growth finding, the
  260822-rk7 gap closure), and the recorded Node-24/Windows exit-code fix.
- `.planning/REQUIREMENTS.md`, `.planning/ROADMAP.md`, `05-CONTEXT.md` — requirements, the hard internal
  sequence, and the locked decisions.
- `03-RESULTS.md` / `04-RESULTS.md` (via STATE.md and CONTEXT.md) — 0.600 / 0.550, inverted Bulgarian
  similarity populations, the hub chunk (rank 1 for 11 of 68), gate 1 firing 0/6, deployed median TTFT
  1228 ms with 5 of 27 runs over 2 s all Bulgarian.

### Secondary (MEDIUM)

- McNemar variant selection at small `b + c`: exact binomial recommended over chi-square below ~25
  discordant pairs; simulation studies report both the exact conditional test and the continuity-corrected
  chi-square as **conservative** and recommend the **mid-p** variant.
  [Wikipedia — McNemar's test](https://en.wikipedia.org/wiki/McNemar's_test) ·
  [Fagerland, Lydersen & Laake, *The McNemar test for binary matched-pairs data: mid-p and asymptotic are better than exact conditional*](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC3716987/) ·
  [Fay — Exact McNemar's Test and Matching Confidence Intervals](https://cran.r-project.org/web/packages/exact2x2/vignettes/exactMcNemar.pdf)
- Cohere Rerank 3.5 latency: ~80–150 ms p50 under 2k tokens vs an independent benchmark reporting p50
  373 ms — different conditions, no Bulgarian-specific figure exists anywhere. **LOW-MEDIUM.**
- pg_trgm multi-byte CRC32 behaviour discussed on pgsql-hackers
  ([thread](https://www.postgresql.org/message-id/CAD21AoDBK+LKUKm9atWWYHpoP7SAJOLA+FEKBpbGaSKH_kNiXA@mail.gmail.com))
  — corroborates the source read above.

---

## Metadata

**Confidence breakdown:**

| Area | Level | Reason |
|---|---|---|
| Codebase inventory (file paths, line numbers, current shapes) | **HIGH** | Every file cited was read; no path is inferred |
| SQL fusion mechanics, `drop function`, drift assertions | **HIGH** | PostgreSQL docs + the repo's own migration and verification script |
| `ts_rank_cd` bitmask, `websearch_to_tsquery` limits, `pg_trgm` operators and thresholds | **HIGH** | Fetched from current PostgreSQL documentation and quoted |
| `pg_trgm` on Cyrillic (CRC32 hashing) | **HIGH** on mechanism, **MEDIUM** on "collisions negligible" | Source read; the practical claim is extrapolated, not measured |
| Determinism causes and fixes | **HIGH** on the list, **MEDIUM** on relative magnitudes | Mechanisms verified in code; magnitudes never measured on this corpus |
| `encoding_format` correction to PITFALLS | **HIGH** on the SDK behaviour, **MEDIUM** on the conclusion | Source read; I did not measure repeated embedding calls |
| PGroonga Cyrillic tokenisation | **MEDIUM** (upgraded from LOW) | Groonga states the ASCII/non-ASCII rule; Cyrillic is never named |
| Truncation length `N` | **LOW-MEDIUM** | Convention from Slavic IR literature; must be measured, not asserted |
| Reranker quality on Bulgarian | **MEDIUM-LOW** | Cohere names the language; no benchmark exists |
| Reranker latency figures | **LOW-MEDIUM** | Two sources disagree by 2.5×; neither is Bulgarian |
| Statistical machinery (McNemar, Wilson) | **HIGH** on arithmetic, **MEDIUM** on the mid-p recommendation | Arithmetic is checkable against PITFALLS' committed table; the mid-p literature is simulation-based, not consensus |
| Environment availability | **HIGH** | Probed on this machine on 2026-08-27 |

**Research date:** 2026-08-27
**Valid until:** ~2026-09-26 for the platform and library facts (Supabase's extension manifest and the
AI SDK's rerank surface move); the PostgreSQL semantics and the RRF/statistics content do not expire.
The project-internal evidence is a permanent record and expires only when re-measured — which is what
HARN-07 is for.

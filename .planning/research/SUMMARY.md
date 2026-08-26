# Project Research Summary

**Project:** Cognexa — Bulgarian/English RAG document-QA for accounting firms
**Milestone:** v1.1 "Retrieval Quality & Client Scoping" (Phase 5: hybrid retrieval + RRF; Phase 6: per-client scoping)
**Domain:** Adding lexical retrieval + rank fusion + multi-tenant document scoping to a live Next.js/Supabase/pgvector RAG system
**Researched:** 2026-08-26
**Confidence:** MEDIUM-HIGH (platform mechanics verified against primary sources; Bulgarian-specific retrieval quality is inherently unverifiable without running the eval)

## Executive Summary

This milestone adds two things to a working RAG pipeline: a lexical retrieval arm fused with the existing vector arm via Reciprocal Rank Fusion (RRF), and per-client document scoping so a question about Client A cannot surface Client B's chunks. Both are well-trodden patterns in general, but this specific platform (Supabase-managed Postgres, Bulgarian text, a 40-question eval fixture) closes off several of the "obvious" implementations, and the four research documents catch each other's mistakes in the process — the disagreements between them are the single most valuable output of this research round, more valuable than any individual recommendation.

The load-bearing platform fact is this: **true BM25 is not available on Supabase** (`pg_search`/ParadeDB is not in Supabase's extension build manifest and cannot be installed), and **no Bulgarian stemmer — neither a Postgres dictionary nor an npm package — exists or can be installed**. This forces two decisions that are fine once named rather than assumed: the lexical arm must be phrased as "hybrid lexical + vector" (never "BM25") in requirements and outreach copy, and stemming must happen in the application layer (TypeScript, symmetric at index and query time), starting with cheap prefix truncation rather than a hand-ported stemmer. RRF itself is uncontroversial and should be hand-rolled in SQL (not a library, not TypeScript) inside one RPC that also returns both arms' input ranks — that single design choice pays for the hardest evaluation controls almost for free.

The primary risk is not technical feasibility but measurement honesty: PITFALLS.md argues, and this document does not dismiss the argument, that adding a lexical arm to fixtures written by paraphrasing the source documents will raise the recall@5 score *by construction*, regardless of whether real user questions get better answers — because paraphrase-based fixtures retain disproportionate lexical overlap with the correct chunk. The roadmap must budget an explicit falsification step, not just chase the 0.75 gate number. A second, structurally different risk is that the refusal gate (`CHAT-04`), currently keyed on a single retrieval score, has no obvious replacement once that score becomes an RRF fused rank score, which is nearly constant at the top of the ranking regardless of whether the question is answerable — this is an open design problem with six candidate fixes and no winner picked in the research.

## Key Findings

### Recommended Stack

Everything locked in v1.0 (Next.js, Supabase, pgvector, `text-embedding-3-small`, `gpt-5.4-mini`, `ai@7.0.73`, `js-tiktoken`) stays locked. v1.1 requires **zero new npm dependencies** for its core mechanics — RRF is ~4 lines of hand-written SQL, and the reranker fallback (`rerank()`) is already exported by the installed `ai@7.0.73` via the already-deduped `@ai-sdk/gateway@4.0.59`. The only new thing worth vendoring (not installing as a dependency) is the `stopwords-bg` MIT stop-word list, merged with a corpus-derived list, committed as a plain `.ts` array.

**Core additions:**
- **PostgreSQL FTS on `simple` config** (built-in) — the only text-search machinery Supabase can run for Bulgarian; it does zero morphology, which the application layer must supply.
- **`ts_rank_cd` with an explicit normalisation bitmask** (never the default `0`) — cover-density ranking, a partial mitigation for the hub-chunk problem. This is NOT BM25 and lacks BM25's `k1`/`b` protections.
- **`pg_trgm`, used only via `strict_word_similarity()`/`<<%`** — never the symmetric `similarity()`/`%` operator, which returns the empty set against ~1100-char chunks at any sane threshold.
- **Hand-rolled RRF in one new `hybrid_search` SQL RPC** replacing `match_chunks`, returning `lexical_rank`, `semantic_rank`, `lexical_score`, `semantic_score`, `rrf_score` as columns — not fused in TypeScript, and not via any of the four candidate npm RRF packages (12–148 downloads/month, all disqualified by lack of adoption and by handing the exact gated logic to a third party).
- **`cohere/rerank-v3.5` via Vercel AI Gateway** as the documented escalation lever if lexical+RRF underperforms — zero new vendor account, zero new npm dependency. Cohere is the only reranker vendor whose own documentation names Bulgarian by ISO code (`bg`); Voyage and Jina only claim generic "multilingual" coverage.
- **PGroonga** (`pgroonga@3.2.5`, confirmed in Supabase's build manifest) as a time-boxed third lexical arm — language-agnostic n-gram search that could eliminate the stemming problem entirely, but its Cyrillic tokenizer behavior is unverified and must be probed before it's trusted (gate on a lexical-copy positive control first).

**What NOT to use:** `pg_search`/ParadeDB (not installable on Supabase), any Postgres dictionary approach for Bulgarian (`ispell`, `synonym`, `thesaurus` — all require server filesystem access Supabase doesn't grant), `unaccent` (verifiably a no-op on Bulgarian — the actual rules file has only 2 Cyrillic rules and neither is a Bulgarian letter), any npm Bulgarian stemmer (none exist — `bulstem`, `bulgarian-stemmer`, etc. are all 404), `natural` (13.8MB bundle for zero Bulgarian coverage), `websearch_to_tsquery`/`plainto_tsquery` on raw user text (can't emit prefix-match labels, applies the wrong dictionary — an injection surface if hand-patched), a `GENERATED ALWAYS AS` tsvector column (can't call the TypeScript normalizer, silently reintroduces index/query asymmetry), any of the four candidate RRF npm packages, `@supabase/ssr` (still not needed until auth arrives), and a second Supabase query path for the lexical arm (defeats the single-call-site tenancy discipline the project already relies on).

## (draft continues — Features/Architecture/Pitfalls sections and Implications for Roadmap being appended next)

### Expected Features

Hybrid retrieval has essentially no user-facing surface -- no comparable product exposes lexical-vs-vector ranks to end users, only to developers (Weaviate explainScore, Azure debug info). Its entire feature surface is the measuring instrument (harness improvements) plus a /search three-rank drill-down for the builder. The one genuinely user-visible consequence of Phase 5 is that refusal behavior changes.

For scoping, the category (Harvey, Onyx, NotebookLM, Elastic AI Assistant, accounting practice-management tools) consistently uses a two-tier model: a named second-level scope (client/matter/notebook) plus a named, always-included firm-wide/shared tier -- never an unlabeled absence. FEATURES.md's strongest correction to the milestone's own design: keep client_id IS NULL as storage, but present the shared tier everywhere as a named pseudo-client ("Obshti dokumenti na kantorata"), including as its own row in the picker -- never as an empty field.

**Must have (table stakes):**
- Phase 5: frozen-corpus fingerprint + repeat-run identity assertion, query-embedding cache, deterministic secondary sort key threaded through fusion, baseline re-confirmation on the new instrument BEFORE any retrieval change, eval:compare A/B tool with committed baseline JSONs, recall@10/@20 reported (establishes whether the reranker fallback can possibly work), hybrid lexical+vector fused with RRF, /search three-rank drill-down, refusal gate 1 rebuilt on some retrieval signal (CHAT-04).
- Phase 6: clients table (create/rename), documents.client_id assigned at upload and reassignable, filter enforced INSIDE the retrieval function (not at a call site), shared tier presented as a named scope, persistent chat client picker visible every turn, documents list filterable by client with a visible shared/unassigned bucket, archive (not hard-delete) a client with documents, refusal copy naming the searched scope, client name on the citation chip.

**Should have (differentiators):**
- Scope chip on the answer turn -- FEATURES.md recommends promoting this to table stakes despite the milestone deferring it, because it is the demo artifact the outreach campaign depends on and the cheapest way to make a leak visible instantly instead of six weeks later.
- Per-retriever attribution (did a hit come from lexical, vector, or fusion-only) -- settles the tsvector-vs-pg_trgm choice with data.
- Miss anatomy (actual rank of missed chunks) -- distinguishes a k-problem from an embedding problem.
- Client-scoped eval fixtures, EIK/BULSTAT field on clients, bulk-assign documents.

**Explicit anti-features (do NOT build):** a user-facing hybrid/semantic toggle; showing the raw RRF/fused score to the user (it is a rank artifact with no calibrated meaning -- never let it leak into citations); LLM-as-judge answer metrics this milestone (reimports the non-determinism the milestone exists to eliminate); auto-generated synthetic eval questions (actively dangerous -- inflates recall by reusing chunk vocabulary, the same mechanism suspected of producing the lexical-vs-paraphrase gap already measured); expanding/changing the 40-question fixture set mid-milestone (destroys the only valid before/after); eval in CI on every PR; a live quality dashboard; a "search all clients" escape hatch anywhere in the UI (even for operator convenience -- it will get clicked by accident); auto-assigning a client by parsing document contents (a wrong auto-assignment IS the leak); client hierarchy/sub-entities/engagements (one flat level only); cascading delete of a client's documents (wrong given statutory retention); per-client retrieval settings/tuning knobs; anything requiring auth (per-user permissions, ethical walls, audit logs, client portal -- all explicitly out of scope).

**Important scoping nuance (couples Phase 5 and Phase 6):** shared documents compete for the same top-k slots as a client's own documents. A large shared tax-law document can crowd out a client's own contract, especially on the lexical arm. This is an unmeasured hypothesis, not yet a finding, but it means Phase 6 can silently move the Phase 5 gate number. FEATURES.md and ARCHITECTURE.md agree on the mitigation: retrieve per-scope then fuse (client top-k + shared top-k, merged) rather than one query over the union -- a small change that composes cleanly with the RRF machinery already built in Phase 5.

### Architecture Approach

The existing retrieval path is: route handler (zod validation) -> lib/rag/retrieve/index.ts searchChunks (the documented single call site for the retrieval RPC) -> match_chunks SQL function (SECURITY INVOKER, tenant-filtered, HNSW-backed). ARCHITECTURE.md verified this by reading the actual code, and found three places where the milestone brief framing does not match what is actually in the repo -- load-bearing for how Phase 5/6 must be scoped.

**Major components (additions):**
1. lib/rag/text/lexical.ts -- normalizeForLexical() -- the single producer of both indexed lexemes and query terms; symmetry here is the highest-risk correctness property in Phase 5.
2. A new SQL RPC (fusion in SQL, not TypeScript) -- one new function, two CTEs (lexical + vector), full outer join, coalesce, RRF computed in SQL, returning both arms ranks/scores as columns. Replaces match_chunks (recommended: rename it, and explicitly drop the old signature).
3. lib/rag/retrieve/relevance.ts -- judgeRelevance() -- an isolated, pure, unit-testable function holding the refusal-gate-1 decision, decoupled from whatever signal ultimately wins.
4. clients table + documents.client_id (Phase 6) -- join-based filtering (not denormalized onto chunks), enforced inside the retrieval SQL function, using a required discriminated union in TypeScript rather than an optional field -- the optional form is named explicitly as the leak vector.
5. A new boundary test (tests/rag-boundary.test.mjs) enforcing "one call site" for the retrieval RPC and for .from('chunks') -- this does NOT currently exist and must be created, not extended, starting in Phase 5 because the lexical arm is itself a second path to chunk data.

**Three corrections ARCHITECTURE.md makes to sibling research and the milestone brief (its own section 0.3):**
- C1 -- No committed "one call site" boundary test exists today. The milestone/PITFALLS assume tests/llm-boundary.test.mjs already enforces single-call-site discipline for match_chunks; verified it only covers LLM/embedding SDK import boundaries. The rule currently lives only in a docblock. This is a "create" task in Phase 5, not an "extend" task.
- C2 -- The pg_proc-count safety net already exists and is stronger than credited. scripts/retrieval-verify.mjs already asserts exactly one match_chunks, SECURITY INVOKER, pinned ef_search, and a 4-fragment body-drift check. But the fusion migration WILL break this fragment list -- updating it is mandatory, and the natural failure mode is silently weakening the assertion instead (named as Anti-Pattern AP-8).
- C3 -- The "pass tenantId as a required argument" pattern the milestone brief describes does not exist in the code. Every lib/rag/store/ helper resolves tenancy internally via getTenantId() from the environment; none takes a tenant argument. clientScope cannot work this way because it varies per-request, not per-deployment -- so Phase 6 introduces a genuinely NEW parameter-passing pattern into lib/rag/, not an extension of an existing one.

### Critical Pitfalls

1. **Fixture-inflation-by-construction (the honesty risk).** PITFALLS.md argues, and ARCHITECTURE/FEATURES do not dismiss it, that the 40 eval fixtures were written by paraphrasing source documents, and lexical overlap is already the strongest measured predictor of retrieval success. Adding a lexical retrieval arm will very likely raise recall@5 by construction -- because the fixtures reward lexical overlap -- regardless of whether real accountant questions get better answers. Falsification strategy: run a lexical-overlap audit BEFORE writing any SQL, build a "C5 lexical-copy positive control," measure per-retriever attribution, and check the McNemar b/c breakdown rather than treating a raw recall@5 pass as sufficient.
2. **The BM25/stemmer platform trap.** True BM25 (pg_search/ParadeDB) is not installable on Supabase. No Bulgarian stemmer exists as a Postgres dictionary or as an npm package. Avoid: writing "BM25" anywhere in requirements/plans/outreach copy; unaccent (verifiably inert on Bulgarian); a GENERATED ALWAYS AS tsvector column (cannot call the TypeScript normalizer, silently reintroduces index/query asymmetry -- the single most likely way the whole lexical arm ends up matching nothing).
3. **The refusal-threshold problem has no known-good answer.** Rebuilding gate 1 (CHAT-04) "on the hybrid score" is not well-defined: an RRF fused score is purely rank-derived and is nearly CONSTANT at the top of the ranking regardless of whether the question is answerable. ARCHITECTURE.md presents six options with an explicit recommendation to MEASURE four candidate signal distributions side by side before picking, build the false-refusal arm first, and be willing to close CHAT-04 as still-unmet if nothing separates the populations.
4. **Silent leak vectors in scoping, beyond the obvious retrieval filter.** The optional clientId field pattern is a named anti-pattern because a call site that omits it produces no error, just a leak. listChunkHeadingPaths (a SECOND, currently unscoped-by-client read that renders document titles and quoted passages) is called out as "the most easily missed hole in the phase, because it is not in the retrieval function at all." client_id semantics must be "null means shared only," never "null means search everything."
5. **Non-determinism sources that will make Phase 5 before/after numbers meaningless if not fixed first.** Fresh embedding-API calls per eval run, missing tiebreakers (RRF sums collide at rank boundaries far more than raw cosine), corpus drift (the hosted DB has been found empty once), and LLM sampling (unfixable via a hosted API -- batch-invariance, not temperature). The mitigation is architectural: every gate number in this milestone must be a retrieval number, and any generation-side number must be reported as a rate over n repeats, never a point observation.

## Where the Research Disagrees -- Carried Forward Explicitly

### STACK.md vs PITFALLS.md (from STACK.md own disagreement table)

| Topic | PITFALLS.md said | STACK.md says instead | Why / how to settle |
|---|---|---|---|
| hnsw.iterative_scan value | relaxed_order | strict_order, escalating to relaxed_order only inside a MATERIALIZED CTE with an outer re-sort | RRF consumes rank positions; relaxed_order returns results slightly out of distance order, corrupting the fusion exactly where the reciprocal curve is steepest. PITFALLS itself flagged this as a caveat; STACK promotes it to the default. |
| Where client_id lives | Implicitly on documents | Denormalize onto chunks too, mirroring tenant_id | A join predicate cannot be pushed into the HNSW index scan, so iterative_scan cannot compensate for a filter that lives only on documents. Settled by an explain probe -- see below. NOTE: ARCHITECTURE.md independently reaches the OPPOSITE conclusion (join, not denormalize) -- this is a live three-way disagreement, not resolved by this research round. |
| Bulgarian lexical options | tsvector + pg_trgm only | Adds PGroonga as a third documented, available option | PITFALLS did not survey Supabase extension manifest; PGroonga is confirmed present and could eliminate the stemming problem entirely, pending a Cyrillic-tokenizer probe. |
| unaccent on Cyrillic | Not covered | Verifiably inert (rules file read directly: only 2 Cyrillic rules, neither Bulgarian) | Settled -- HIGH confidence, primary source read. |
| Reranker Bulgarian coverage | Open question, belongs in STACK research | Answered: Cohere is the only vendor naming Bulgarian by ISO code; costs zero new dependencies via AI Gateway | Settled. |

### STACK.md vs ARCHITECTURE.md -- an UNRESOLVED three-way disagreement on client_id schema

This is the single most important unresolved conflict in the research set, and it is NOT flagged as resolved by either document:
- STACK.md recommends denormalizing client_id onto chunks (mirroring how tenant_id is already denormalized), reasoning that a join predicate defeats hnsw.iterative_scan.
- ARCHITECTURE.md recommends the JOIN approach instead, reasoning that (a) the join to documents already exists in the current query for other columns, so it is not an added cost, (b) tenant_id denormalization was justified by RLS-policy evaluation cost, which does not apply this milestone, and (c) denormalization reassignment failure mode (a half-failed multi-row rewrite leaving chunks pointing at the wrong client) IS the leak the phase exists to prevent -- and replaceChunks is already documented as non-transactional, i.e. partial writes are a demonstrated failure mode in this codebase.
- Both agree the deciding probe is the same: explain (analyze, buffers) on a scoped query against a seeded N-client fixture, to see whether the client_id filter lands inside the Index Scan node or a higher join node.
- Roadmap implication: Phase 6 first plan must run this probe before committing to a migration shape, and the roadmapper/planner should be aware this is a live disagreement between two research documents, not a settled recommendation with one dissenting footnote.

### ARCHITECTURE.md own explicit disagreement with the milestone brief

- Sentinel vs NULL for the shared tier -- the milestone brief stated design is client_id IS NULL = shared. ARCHITECTURE.md recommends a sentinel client row instead (a seeded, fixed-UUID "Obshti dokumenti" client), citing: NULL-based OR predicates commonly defeat plain btree indexes and compound with post-filtered HNSW; three-valued-logic bugs from NULL comparisons are silent and there is no RLS backstop this milestone; FEATURES.md independently concluded the shared tier must be presented as a named first-class UI object regardless, so the sentinel makes storage match presentation instead of translating at every read. This is flagged explicitly as "a deliberate deviation from the milestone text," not a rubber-stamp.
- Rename vs keep match_chunks name when its signature changes -- recommends renaming and explicitly dropping the old signature, because a same-name signature change creates a dangerous surviving overload (Postgres does not replace a signature in place, it creates a new overload, and the OLD unscoped overload stays GRANTed and reachable over PostgREST via a stale bundle or copy-pasted snippet, with no error).

## The Statistical Floor (PITFALLS.md section 0 -- load-bearing for the whole milestone)

PITFALLS.md computes, rather than asserts, why the recall@5 >= 0.75 gate on 40 questions is a genuinely fragile instrument, and calls this its single most important section. Carried forward in full because it changes how the roadmap should treat "the gate passed":

- **One question is worth 2.5 points.** 29/40 = 0.725 fails; 30/40 = 0.750 passes. The gate turns on one question.
- **The confidence interval is enormous.** Baseline 23/40 = 0.575 (Wilson 95% CI [0.422, 0.715]) and the 30/40 gate (CI [0.598, 0.858]) overlap substantially. Read as independent samples, 0.575 and 0.750 are statistically indistinguishable.
- **But the data is PAIRED (same 40 questions, before/after), which makes this a McNemar problem, not a two-proportion problem.** What matters is the discordant pairs: b = miss-to-hit, c = hit-to-miss. Hitting the gate requires a net of +7 (23 to 30), and at net +7 the result is only statistically real if at most one question regresses. The same headline 30/40 with 9 gains and 2 losses is NOT distinguishable from noise (p=0.065).
- **Therefore the gate must be reported as "30/40, b=N, c=M, McNemar p=X," never as a bare 0.750.** This costs one extra column in the eval harness and should be a hard requirement in the Phase 5 exit criteria, not an optional nicety.
- **The overfitting risk is large and precisely quantified.** A system whose TRUE recall is 0.625 (a real but modest improvement) passes the 0.75 gate 76% of the time if 20 configurations are tried on the same 40 questions -- and 20 configurations is not a pessimistic estimate (rrf_k x weight ratios x per-retriever top-k alone is already 36 combinations before touching ts_rank normalization flags, chunk size, or ef_search).
- **The one defense that actually works at this sample size: a genuinely held-out set of at least 20 new Bulgarian questions, authored AFTER the implementation is frozen, run exactly once.** PITFALLS.md is explicit that this should BLOCK the milestone gate, not be treated as a nice-to-have follow-up.
- **Procedural defenses that must be written into the phase plan, not left implicit:** declare the configuration search space in writing before the first run and count it as "m"; budget and log every gate re-run with its configuration, dated; tune against a development signal that is NOT the gate metric (MRR and recall@10 move continuously and are far less prone to the one-question-flips-the-result cliff) and reserve recall@5 purely for gating.

This section is why the roadmap's Phase 5 exit gate (see Implications for Roadmap, above) must include the held-out set, the b/c/McNemar reporting, and the declared-m discipline as literal deliverables, not as background statistical color.

## Hard Platform Constraints That Change Requirement Wording

- **"BM25" must not appear in PROJECT.md, MILESTONES.md, phase plans, or outreach copy.** pg_search/ParadeDB (the extension that provides real BM25) is confirmed absent from Supabase's extension build manifest and is not installable -- verified against the actual nix/ext/ listing, not inferred. The correct phrase is "hybrid lexical + vector, fused with RRF." This is not pedantry: BM25's term-frequency saturation (k1) and length normalization (b) are precisely the properties that would blunt the measured "hub chunk" problem, and ts_rank_cd has neither by default.
- **No Bulgarian dictionary can be installed into Postgres on Supabase, at all** -- every data-driven dictionary template (ispell/hunspell, synonym, thesaurus, even a custom stop-word file for simple) requires files under $SHAREDIR/tsearch_data on the server filesystem, which Supabase does not expose. This branch is closed, not merely deprioritized -- though a 10-minute in-Phase-5 probe should still run once to confirm it for this specific instance.
- **Stemming must happen in the application layer (TypeScript), symmetrically, at both index time and query time**, because no Postgres mechanism and no npm package can do it. Start with cheap prefix truncation (N=5, tunable via a declared 3-way sweep on MRR, never on the recall@5 gate), not a hand-ported BulStem algorithm -- the latter is the documented escalation only if truncation's positive control passes but real recall does not move.
- **The RRF fusion RPC's return shape must carry both arms' input ranks/scores as columns**, not just the fused score -- this single design choice is what makes the hardest evaluation controls (arm isolation, complementarity ceiling) nearly free instead of requiring a second query path (which would also double the client-scoping leak surface).

## Implications for Roadmap

Both research documents that address ordering (STACK.md's "Open questions for Phase 5/6" and ARCHITECTURE.md's section 4 "Build order") converge tightly. The roadmap should treat Phase 5 as internally sequenced (not a single monolithic plan) because several steps are hard dependencies, not preferences.

### Phase 5a: Deterministic measurement harness (must precede everything)
**Rationale:** every subsequent number in the milestone is unreadable without it -- freezing query embeddings, adding a corpus fingerprint, and threading a deterministic tiebreaker are the cheapest and most load-bearing items in the whole milestone.
**Delivers:** corpus fingerprint assertion, frozen query-embedding cache, repeat-run identity assertion (comparing ranks + content hashes, never floats or aggregates), an eval:compare A/B tool with committed baselines, recall@10/@20 reporting, deterministic secondary sort key.
**Avoids:** shipping a "hybrid worked" or "hybrid didn't work" conclusion that is actually just harness noise.

### Phase 5b: Baseline re-confirmation + lexical-overlap audit + platform probes
**Rationale:** re-confirm 0.600/0.550 on the NEW instrument with the SAME questions failing, before touching retrieval. The lexical-overlap audit (one afternoon) can determine on day 1 whether hybrid alone can plausibly reach 0.75, which is the single biggest schedule lever in the phase.
**Delivers:** re-confirmed baseline; overlap audit results; three cheap platform probes resolved (Postgres dictionary refusal, pgvector extversion / iterative-scan availability, PGroonga Cyrillic tokenizer behavior via a C5 positive control).
**Research flag:** this is where the STACK/ARCHITECTURE client_id-schema disagreement's deciding explain probe could also be run early, since it is cheap and de-risks the later migration choice.

### Phase 5c: Lexical arm alone, measured before fusion
**Rationale:** a silently non-matching Bulgarian lexical index is otherwise indistinguishable from "hybrid didn't help" -- a lexical arm matching nothing coalesces to 0 for every row and produces a fused ranking byte-identical to pure vector search.
**Delivers:** normalizeForLexical(), content_norm/content_tsv columns + GIN index, backfill script, the tsvector-vs-pg_trgm (vs optionally PGroonga) measured comparison, AND the new call-site boundary test (created here, not in Phase 6, because the lexical arm is itself a second path to chunk data).

### Phase 5d: RRF fusion + refusal-gate instrumentation
**Rationale:** fusion in SQL (one RPC, both arms' ranks returned as columns) rather than TypeScript, to keep the client-scoping enforcement surface to one predicate location once Phase 6 lands. Refusal-signal candidates must be measured (four distributions side by side) rather than assumed.
**Delivers:** the new hybrid RPC (renamed, old signature dropped), an rrf.ts reference implementation + unit tests, updated retrieval-verify.mjs fragments, a /search three-rank drill-down, judgeRelevance() with a chosen (or honestly-unmet) refusal signal, a false-refusal regression arm.
**Research flag:** the refusal-gate decision is the least-settled item in the entire research set -- plan explicit measurement time for it, do not assume a quick pick.

### Phase 5-exit: statistical honesty gate
**Delivers:** 30/40 reported with b, c, McNemar p, and m (configs tried); subgroup non-regression check; hub-chunk histogram; a held-out set authored after freeze, run exactly once; chat:ttft and chat:refusal re-run on the deployed URL.

### Phase 6a: Schema + migration safety
**Rationale:** schema must land before scope threads through the stack, and a bit-identical eval re-run immediately after migration (before any behavior change) is what separates "the migration broke something" from "scoping changed the number."
**Delivers:** clients table, documents.client_id, explicit (not default-driven) backfill of existing documents, old retrieval-function signature dropped explicitly, resolved client_id-schema question (join vs denormalize -- run the explain probe here if not already run), sentinel-vs-NULL decision for the shared tier.

### Phase 6b: Scope enforcement + isolation testing
**Rationale:** the enforcement point is the SQL predicate; a required discriminated union in TypeScript prevents the optional-clientId leak class; a second currently-unscoped read (listChunkHeadingPaths) must be fixed or it is a silent hole outside the retrieval function entirely.
**Delivers:** a clientScope union threaded through searchChunks, an 8-assertion cross-client isolation test (modeled on the existing tenant-isolation test) run against the DEPLOYED url, the iterative_scan decision applied.

### Phase 6c: UI + write path + re-measurement
**Rationale:** must not lag the filter (a window where documents can upload without a client while retrieval is already scoped makes documents invisible; the reverse is worse -- universally visible). Phase 6 can move the Phase 5 gate number via shared-document top-k crowding, so the Phase 5 fixtures should be re-run after this phase closes to check.
**Delivers:** client CRUD, upload-time assignment, reassignment, documents list by client, a persistent chat picker, a scope chip on answers (promoted from "differentiator" to effectively table-stakes per FEATURES.md), client name on citation chips, refusal copy naming the searched scope.

### Research Flags

- **Needs deeper research/measurement during planning, not just implementation:** the refusal-gate-1 signal choice (Phase 5d) -- presented by ARCHITECTURE.md as "genuinely open... presented as options, not as a pick"; the client_id schema fork (join vs denormalize) between Phase 5b/6a -- an unresolved disagreement between STACK.md and ARCHITECTURE.md; whether shared-document top-k crowding is real (Phase 6c) -- currently a hypothesis with zero data.
- **Standard/well-documented patterns (safe to plan directly, skip additional research-phase):** the RRF formula and SQL shape (canonical, well-sourced); the deterministic-harness fixes (frozen embeddings, tiebreakers, corpus fingerprint -- all mechanical); client CRUD and the chat-picker plumbing (an almost-identical documentIds precedent already exists in the codebase).

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH on platform availability (verified against Supabase's own build manifest and source files read directly, e.g. unaccent.rules); MEDIUM on Bulgarian-specific retrieval quality (no published Bulgarian IR benchmark exists); MEDIUM-LOW on reranker Bulgarian quality (inferred from vendor documentation, not measured) |
| Features | MEDIUM-HIGH; HIGH on the evaluation/determinism half (primary sources plus this repo's own eval script read directly), MEDIUM on the scoping half (vendor marketing/help-center pages, several behind auth walls; no Bulgarian-market comparable product was found) |
| Architecture | HIGH on integration points (every file and function cited was read in this repo at this commit) and Postgres/pgvector mechanics; explicitly LOW-MEDIUM on the refusal-threshold recommendation, which is presented as options rather than a pick |
| Pitfalls | HIGH on the statistics (computed, not cited) and Postgres/pgvector mechanics; MEDIUM on Bulgarian-lexical recommendations (same evidence vacuum that made the embedding-model swap necessary); MEDIUM on Supabase-platform claims flagged inline |

**Overall confidence:** MEDIUM-HIGH on mechanics and platform constraints, MEDIUM-LOW on whether the specific numeric gate (recall@5 >= 0.75) will be met honestly rather than by fixture-inflation artifact -- this is the central open risk of the milestone and should be treated as such in phase planning, not smoothed over.

### Gaps to Address

- **The client_id schema fork (join vs denormalize) is unresolved between two research documents.** Run the explain (analyze, buffers) probe early (it is cheap) and let the roadmapper/planner pick based on actual output, not on which document sounds more confident.
- **The refusal-gate-1 replacement signal is undetermined.** Budget explicit measurement time (one run producing four side-by-side distributions) rather than assuming any single candidate signal is obviously correct. Be willing to close CHAT-04 as honestly unmet.
- **Whether hybrid retrieval can reach recall@5 >= 0.75 at all, non-fraudulently, is unknown until the lexical-overlap audit runs.** This should happen before any SQL is written, per both STACK.md and ARCHITECTURE.md.
- **Whether shared documents crowd a client's own top-k results is an unmeasured hypothesis**, not a finding -- treat "per-scope retrieve-then-fuse" as a candidate P1 item that graduates from P2 only if measurement confirms crowding.
- **The exact minor version of pgvector Supabase ships (0.8.x) carries only MEDIUM confidence** in STACK.md; this gates whether hnsw.iterative_scan is available at all for Phase 6, and must be checked with a one-line query before the Phase 6 migration is designed.
- **No Bulgarian-market comparable product was found for the scoping UX** -- all comparables (Harvey, Onyx, NotebookLM, Elastic, TaxDome/Karbon/Canopy) are US/UK products; terminology and UX recommendations rest on general accounting-practice-management convention, not on observed Bulgarian software.

## Sources

Aggregated from all four v1.1 research documents; see each document's own Sources section for full citations. Highlights:

### Primary (HIGH confidence)
- Supabase's own extension build manifest (supabase/postgres -> nix/ext/, queried via GitHub API 2026-08-26) -- definitive absence of pg_search/pg_bm25, presence of pgroonga/pgvector 0.8.2.
- postgres/postgres -> contrib/unaccent/unaccent.rules, read in full -- the Cyrillic-rule inertness finding.
- This repository's own source, read directly at the 2026-08-26 commit: supabase/migrations/0001_init.sql, lib/rag/retrieve/index.ts, lib/rag/store/chunks.ts, lib/rag/config.ts, app/api/chat/route.ts, scripts/eval-retrieval.mjs, scripts/retrieval-verify.mjs, scripts/gen-types.mjs, tests/llm-boundary.test.mjs.
- Cormack, Clarke and Buettcher, SIGIR '09 -- the original RRF paper (k=60, untrained constant).
- pgvector GitHub README and PostgreSQL official text-search documentation.
- Cohere's own Rerank and Embed documentation (Bulgarian named by ISO code bg).
- Locally computed statistics (Wilson CIs, exact McNemar p-values, best-of-m selection-bias simulation) against this project's own 23/40 baseline and 30/40 gate.

### Secondary (MEDIUM confidence)
- Vendor/community reporting on Supabase/RDS/Neon not shipping pg_search; Supabase discussion #18061 on ParadeDB partnership scope.
- Harvey, Onyx, Elastic AI Assistant, NotebookLM, Materia/Thomson Reuters product documentation and blog posts (several behind auth walls, content from search snippets or public marketing pages).
- Non-determinism/batch-invariance literature and the RAG reproducibility arXiv paper (PDF extraction partial).
- OpenAI embedding non-determinism community reports (~10 unique vectors per 100 identical calls).

### Tertiary (LOW confidence, flagged for validation)
- PGroonga's Cyrillic tokenizer behavior (availability confirmed HIGH; linguistic behavior LOW, needs an in-phase probe).
- Reranker vendor Bulgarian coverage for anyone other than Cohere (Voyage, Jina -- "multilingual" claimed, not itemized).
- Shared-document top-k crowding (mechanistically plausible, zero measurement).
- Statutory Bulgarian document-retention periods (referenced as a reason for soft-delete, not independently verified -- do not quote specific periods in copy without checking).

---
*Research completed: 2026-08-26*
*Ready for roadmap: yes*

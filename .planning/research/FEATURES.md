# Feature Research

**Domain:** Multi-client document-QA for professional-services firms (Bulgarian accounting practices) — v1.1 additions only: hybrid retrieval quality + per-client document scoping
**Researched:** 2026-08-25
**Confidence:** MEDIUM-HIGH overall — HIGH on the evaluation/determinism half (primary sources: pgvector docs, IR practice, Elastic/Weaviate docs, a reproducibility paper, and this repo's own `scripts/eval-retrieval.mjs`), MEDIUM on the scoping half (vendor help-centre and marketing pages, several behind auth walls; no Bulgarian-market product was found to compare against)

> **Scope discipline.** Everything already shipped in v1.0 — upload, extraction, chunking, embedding, citations, refusal, `/search` sliders, `npm run eval:retrieval` — is treated as *existing* and named as a dependency, never re-proposed.

---

## Part 0 — The two headline verdicts

**A. Hybrid retrieval has essentially no user-facing surface. Its entire feature surface is the measuring instrument.** No product in the category exposes lexical-vs-vector ranks to an end user; the ones that expose anything (Weaviate `explainScore`, Azure AI Search debug info) expose it to *developers*. So "hybrid search features" means: metrics, determinism, and a `/search` page that shows three ranks. That is a builder tool, and it is nonetheless the highest-value work in Phase 5, because the phase closes on a number.

**B. The decided shared-document behaviour is correct and matches the category — but its *presentation* as "no client selected" is wrong.** Every comparable product names the firm-wide tier as a first-class object (Harvey "Knowledge Base", Elastic "global / Required knowledge", Materia "firm's own guidance and policies"). None of them expresses it as an absence. Keep `documents.client_id IS NULL` as the storage, present it everywhere as **"Общи документи на кантората"** with its own row in the client picker. Details and the one genuine risk (top-k crowding) in § B4.

---

## Part A — Hybrid retrieval quality

### A1. What a retrieval evaluation harness normally provides

Measured against what `scripts/eval-retrieval.mjs` already does, so the gap is explicit.

| Capability | Category norm | Already in v1.0 | Gap |
|---|---|---|---|
| Binary rank metrics | recall@k, recall@1, MRR, hit rate | ✅ all three | — |
| Graded/position metrics | nDCG@10 is "the headline metric in most RAG eval sets that go beyond binary relevance" | ✗ | See § A2 — **low value here, and I recommend against it** |
| Per-query drill-down | "Aggregate metrics tell you how much; failure cases tell you why" | ✅ per-query table + full top-k dumped to `--json` | — (this is genuinely ahead of norm) |
| A/B of two configurations on one fixed set | PyTerrier `Experiment([sysA, sysB], …, baseline=0)`; Braintrust experiment diff — "see the specific queries that changed behavior before deciding to ship" | ✗ one config, one fixture, one run | **The biggest gap.** § A3 |
| Committed baseline + regression gate | "run eval on PR; fail if recall@5 drops >2% vs baseline" | Partial — a hard-coded `EVAL_RECALL_AT_5_GATE` constant, no stored baseline to diff against | § A3 |
| Multi-fixture aggregate | Report per-category and overall | ✗ one fixture per invocation | LOW-value; the two genres are deliberately reported separately |
| Provenance stamping | model/version/config on every number | ✅ model + dims + k printed and written | Extend with corpus fingerprint + retrieval config |
| Fixture-integrity refusal | rare in tooling; usually an afterthought | ✅ stale-fixture refusal keyed on `content_hash` | — (ahead of norm) |
| Determinism guarantees | rare; the article literature calls this out as *the* under-served area | ✗ | § A4 — the whole milestone rests on it |

### A2. On nDCG specifically — an honest negative

nDCG is the metric the literature names, and it would be the obvious thing to add. **It buys this project almost nothing as the fixtures are currently written**, and I would rather say so than pad the list.

With exactly one relevant chunk per question and binary relevance, `nDCG@k = 1 / log₂(rank + 1)`. That is a strictly monotone function of the rank the harness already prints, and it ranks candidate configurations identically to MRR in almost every case. Adding it produces a fourth number that moves whenever MRR moves.

nDCG becomes worth having only if the fixture schema changes to allow **several acceptable chunks per question, optionally graded** (`expected: [{hash, grade: 2}, {hash, grade: 1}]`). That is defensible — a ~500-token chunk boundary is arbitrary, and the answering sentence frequently straddles two chunks, which means the current fixtures probably *understate* recall by scoring an adjacent-chunk hit as a miss. If that schema change is made, add nDCG. If not, skip it.

**What to add instead, in priority order:**

1. **recall@20 (and recall@10).** PROJECT.md names a cross-encoder reranker over the top-20 as the in-phase fallback lever if hybrid lands below 0.75. recall@20 *is that lever's ceiling*: a reranker cannot promote a chunk that retrieval never returned. Knowing recall@20 before building the reranker tells you whether the reranker can possibly work. Complexity: LOW (`--k 20`, already supported; just report the nested @1/@5/@10/@20 series from one run).
2. **Miss anatomy.** For every miss, where was the expected chunk actually ranked (or "beyond 50")? A corpus of misses at rank 6-8 is a k/reranker problem; misses at rank 200 are an embedding/lexical problem. Different fixes. Complexity: LOW.
3. **Per-retriever attribution once hybrid exists.** For each hit: did the lexical arm find it, the vector arm, or only the fusion? This is the single most decision-relevant output of Phase 5, because it answers "did BM25 earn its place" directly, and it settles the `tsvector`-vs-`pg_trgm` question with data instead of argument. Complexity: MEDIUM.

### A3. The A/B comparison surface — the actual missing feature

The category pattern is: **hold the test set fixed, change exactly one component, compare both the aggregate movement and the individual cases that changed.**

Concretely, for this repo:

- `npm run eval:retrieval -- fixture.json --json out/hybrid.json` already produces a complete machine-readable record per query (id, rank, top1, hitSim, hit, and the full top-k with content hashes). **The A/B tool is therefore a pure function of two existing JSON files and needs no new measurement code.**
- `npm run eval:compare -- baseline.json candidate.json` should print: aggregate deltas (recall@5, recall@1, MRR), a **regressed** list (hit → miss, and rank worsened), an **improved** list, and unchanged. Naming the newly-broken queries matters more than the aggregate: a config that goes 0.600 → 0.750 while breaking three previously-working questions is a different decision than one that breaks none.
- **Both configurations must be measured against the same frozen corpus and, ideally, the same cached query embeddings** (§ A4), or the comparison measures the environment rather than the change.

**Regression gate:** commit the baseline JSON to git (`tests/eval/baselines/`). The gate becomes "candidate ≥ baseline", not a constant in `lib/rag/config.ts`. The existing hard-coded `EVAL_RECALL_AT_5_GATE` should stay as the *milestone* gate; the baseline diff is the *change-level* gate. Both, not either.

**Do not put this in CI.** See anti-features — it costs OpenAI calls, needs the hosted corpus, and will flake for reasons unrelated to the change.

### A4. Determinism — sources, and which are eliminable

This is the milestone's load-bearing question, because PROJECT.md records an unexplained live case: the same question produced a fluent five-citation answer from the **wrong document** once, and a **refusal** minutes later on the same deployment. Below, every source of non-determinism in a *pgvector + embedding-API + LLM* pipeline, ranked by how much of the observed case it plausibly explains.

| # | Source | Eliminable? | Fix | Explains the observed case? |
|---|---|---|---|---|
| 1 | **Corpus mutation** — documents added/reprocessed between runs; `replaceChunks` deletes and re-inserts | **Fully** | Freeze the corpus. Compute a **corpus fingerprint** = sha256 of all `content_hash` values sorted, store it in the fixture, assert at run start (extend the existing stale-fixture refusal). `scripts/eval-corpus-dump.mjs` already has the read path. | **Very likely, in part.** Phase 4 measured this directly: at 2.4× corpus the *scoped* fixture was bit-identical while every unscoped fixture fell. Also "the hosted database was found completely empty once." |
| 2 | **LLM generation** — `temperature: 0` / `reasoningEffort: 'none'` does **not** give determinism. The cause is batch-invariance: a prompt dispatched under a different dynamic batch size takes a different reduction-tree path through the kernels. Individual requests are non-deterministic even when the batch is run-to-run deterministic. | **No** — not through a hosted API. Batch-invariant kernels exist (Thinking Machines / SGLang) at 34-61% throughput cost, and are not available to an OpenAI API caller. | Architectural, not deterministic: (a) move refusal onto the **retrieval-side** score so the deterministic half decides (this is exactly `CHAT-04` / gate 1); (b) measure refusal as a **rate over n repeats**, never a single observation. | **Very likely, and this is the half that cannot be fixed by a harness.** A borderline case sits near the abstention-marker decision boundary and flips. |
| 3 | **ANN index approximation (HNSW)** — "pgvector on a full scan is deterministic, but switch to HNSW and the candidate set becomes approximate, so your Top-K membership can drift run to run even with a perfect tiebreaker, because the recall set changed." Graph build order and entry-point selection vary. | **Fully, for eval** | Force **exact search** in the eval path (disable the index scan for the session, or expose a `--exact` mode on `match_chunks`). Bonus: exact-vs-approximate on the same fixture gives you the **ANN recall gap** as a number. | **Unlikely at today's scale.** At 143 chunks Postgres almost certainly seq-scans anyway. This is a *future* landmine, not the current one — but it becomes real at a few thousand chunks, i.e. at 20 clients. |
| 4 | **Tie-breaking in `ORDER BY`** — "SQL only guarantees the ordering you explicitly request." | **Fully** | `ORDER BY score DESC, chunk_id` — a deterministic secondary key, carried through **every** stage including the fusion. | Not today. **But this becomes critical the moment hybrid lands.** Cosine ties are rare; `ts_rank` ties are common, and RRF ties at the top-k boundary are near-certain because RRF sums small reciprocals that collide. Instrument it: count how many top-k boundaries were decided by tie-break, and flag runs where that number climbs. |
| 5 | **Embedding API drift** — the same text can return a slightly different float32 vector (batch-dependent kernels). Usually tiny cosine deltas; community reports include occasional large ones. | **Effectively** | Cache query embeddings on disk keyed by `sha256(query + model + dims)` and reuse them across the A/B runs. This makes the retrieval half bit-reproducible *and* makes the A/B strictly about the retrieval function. | Marginal alone; can flip a near-tie. Cheap to remove, so remove it. |
| 6 | **Chunk order inside the prompt** | **Fully** (falls out of #4) | Deterministic ordering upstream. | Contributory — same chunks in a different order is a different prompt. |
| 7 | **Environment drift** — local vs deployed, Node version, `.env` differences | **Partly** | Stamp environment + retrieval config into the run record next to the existing model/dims stamp. | Possible: the observed pair was one gate run and one browser session — plausibly two different code paths or deploys. |

**The conclusion the roadmap should carry:** retrieval can be made *bit-deterministic*; generation cannot. Therefore **every before/after number in this milestone must be a retrieval number**, which is what the recall@5 ≥ 0.75 gate already is. Any generation-side metric must be reported as a rate over repeats with an n, or it is an anecdote.

### A5. Is there a user-facing surface for hybrid search?

**No, and adding one would be a mistake.** Evidence:

- Weaviate exposes `explainScore`, a per-object debug string showing the `(bm25)` and `(hybrid)` contributions — a developer field, not a UI.
- Azure AI Search returns an RRF-derived `@search.score` plus optional debug info — again for developers.
- Consumer/professional products expose *at most* a keyword/semantic toggle. PROJECT.md already excludes user-facing tuning knobs as an anti-feature, and that judgement holds.

So the surface is the existing **`/search` debug page**, which becomes a *builder* table-stakes item:

| `/search` addition | Why it is a necessity, not a nicety | Complexity |
|---|---|---|
| Three rank columns: lexical rank, vector rank, fused rank | Without them, a hybrid regression is uninvestigable — you cannot tell whether BM25 dropped the chunk or the fusion buried it | LOW |
| Which arm contributed each result (vector-only / lexical-only / both) | This is the `tsvector`-vs-`pg_trgm` decision, made visible | LOW |
| The raw lexical score alongside the fused score | `ts_rank` values are tiny and cluster; seeing them is how you notice the tie problem from § A4 #4 | LOW |
| A tie-break indicator on rows whose position was decided by the secondary key | Turns a silent non-determinism into a visible one | LOW |

The one genuinely **user-visible** consequence of hybrid: the refusal. Rebuilding gate 1 on the hybrid score (closing `CHAT-04`) changes when the product says "не мога да отговоря" — and that *is* product behaviour.

### A6. Area A — categorised

#### Table stakes (builder-facing; the milestone cannot be measured without them)

| Feature | Why expected | Complexity | v1.0 dependency |
|---|---|---|---|
| Frozen-corpus assertion (corpus fingerprint in the fixture, refused if changed) | The existing stale-fixture refusal already establishes the principle; this extends it from "my chunks exist" to "nothing else moved either" | LOW | `scripts/eval-retrieval.mjs` preflight, `scripts/eval-corpus-dump.mjs`, `chunks.content_hash` |
| Repeat-run identity assertion (`--repeat 3 --assert-identical`) | The stated Phase 5 requirement. Compare **ranks + content hashes**, *not* float similarities — comparing floats makes it fail on harmless embedding drift | LOW | the `--json` record shape already emitted |
| Baseline re-confirmation on the new instrument before any retrieval change | PROJECT.md requires it explicitly; also the only way to know the harness itself did not move the number | LOW | the committed 0.600 / 0.550 fixtures |
| `eval:compare` — per-query A/B of two `--json` outputs, naming regressed queries | Category norm; the only way to distinguish "improved" from "traded three wins for four" | LOW-MEDIUM | `--json` output of `eval:retrieval` |
| Committed baseline JSONs in git | The gate becomes "≥ baseline", diffable in review | LOW | — |
| Query-embedding cache keyed on `sha256(query+model+dims)` | Removes source #5 and makes the A/B strictly about the retrieval function | LOW | `lib/rag/embed/` |
| Exact-search mode for eval (`--exact`) | Removes source #3 and yields the ANN recall gap for free | MEDIUM (touches `match_chunks`) | `match_chunks` RPC, `lib/rag/retrieve/index.ts` |
| Deterministic secondary sort key through **every** ranking stage | Becomes critical the moment RRF exists | LOW | `match_chunks` |
| recall@10 / recall@20 reported alongside @1/@5 | Establishes whether the reranker fallback lever can possibly work | LOW | `--k` already exists |
| Three-rank drill-down on `/search` | Hybrid is uninvestigable without it | LOW | `/search` page, `app/api/search/route.ts` |
| Retrieval config stamped into every run record | A number without its configuration is unattributable six weeks later — the file's own docblock already argues this for the model | LOW | existing model/dims stamp |

#### Differentiators

| Feature | Value proposition | Complexity | Notes |
|---|---|---|---|
| Per-retriever attribution per hit (vector / lexical / fusion-only) | Settles `tsvector` vs `pg_trgm` and "did BM25 earn its place" with data | MEDIUM | Requires the hybrid arms to return separately before fusion |
| Miss anatomy (actual rank of every missed chunk) | Distinguishes a k-problem from an embedding-problem — different fixes | LOW | Needs a wider `--k` sweep than the scored k |
| Graded / multi-hash relevance in the fixture schema, then nDCG | Fixes the probable *understatement* of recall from chunk-boundary straddling; unlocks nDCG meaningfully | MEDIUM | Changes the instrument — do it before the baseline re-confirmation or not at all this milestone |
| Tie-break counter | Early warning for RRF-boundary non-determinism | LOW | — |
| Fixture-level scope field (`client`) once Phase 6 lands | Lets the harness measure the scoped-vs-unscoped effect Phase 4 discovered, on purpose instead of by accident | LOW | The fixture already supports `document_title` scoping |

#### Anti-features

| Feature | Why requested | Why problematic | Alternative |
|---|---|---|---|
| User-facing hybrid/semantic toggle | "Let the user choose" | Exposes implementation; the right answer is always "both"; already excluded by PROJECT.md's no-knobs rule | Fixed, opinionated config in `lib/rag/config.ts` |
| Showing the fused/RRF score to the user | Feels like transparency | **RRF discards the original scores entirely** — the output is a rank artefact with no calibrated meaning. Compounds the already-recorded finding that Bulgarian answerable/unanswerable similarity populations are *inverted* | Show the quoted passage (already shipped, already the thing the human trusted at UAT) |
| LLM-as-judge answer metrics (faithfulness, answer relevancy) this milestone | Every eval vendor sells them | Re-imports the exact non-determinism the milestone exists to eliminate (§ A4 #2), and the gate is a retrieval number | Defer past v1.1; if needed, report as a rate over n repeats |
| Auto-generated synthetic eval questions (Ragas/ARES style) | Cheap volume — 40 → 400 questions | **Actively dangerous here.** v1.0 measured that lexical overlap is the strongest predictor of retrieval success; an LLM writing a question *from* a chunk reuses that chunk's vocabulary and inflates recall toward the 0.6341 lexical figure rather than the 0.34 paraphrase figure. You would ship a number describing the generator, not the accountant | Keep human-authored paraphrases. If volume is needed, generate then have the human rewrite each one |
| Expanding the fixture set mid-milestone | "40 questions is a small n" (true) | Changes the instrument, making 0.600 / 0.550 incomparable, which destroys the only before/after this milestone has | Freeze the 40. Add new sets as **separately reported** fixtures with their own baselines |
| Eval in CI on every PR | Standard advice ("fail if recall@5 drops >2%") | Costs OpenAI calls, needs the hosted corpus (which has been empty once), and flakes for reasons unrelated to the diff | Manual `npm run eval:*` + committed baselines + `eval:compare` in the phase gate |
| A live "retrieval quality" dashboard | Looks professional | Nothing to observe — there is one operator and no traffic | The committed JSON baselines are the dashboard |

---

## Part B — Per-client document scoping

### B1. How the category models "my firm has many client companies"

| Product / category | Level 1 | Level 2 (the "client") | Level 3 | Shared/firm-wide tier |
|---|---|---|---|---|
| iManage / NetDocuments (legal DMS) | firm | **client → matter** | workspace / folder / cabinet | Knowledge-management repositories, separately secured |
| Harvey (legal AI) | workspace | **Vault project** (a matter, diligence set, or collection of related files) | — | **Vault Knowledge Bases** — published workspace-wide so every professional has access |
| Materia / Thomson Reuters (accounting AI) | firm | **client + engagement** | engagement files | **Firm's own guidance and policies** + a dedicated authoritative-source library (SEC / IRS / FASB) |
| TaxDome / Karbon / Canopy (accounting practice mgmt) | firm | **client** (the organising record for everything) | jobs / engagements / folders | firm templates |
| Onyx (open-source RAG) | instance | **Document Set** — "group logically connected documents into a single bundle… used as a filter… to control the scope of information Onyx searches over" | connector | none distinguished |
| NotebookLM | account | **notebook** — hard isolation, no cross-notebook query, no global search | — | **none — and users complain about it loudly** |
| Elastic AI Assistant | space | knowledge-base entry, `Sharing: private` | — | `Sharing: global` + a **`Required knowledge`** flag = "included as context for every message sent to AI Assistant" |

**Recommendation: call it a client (клиент), and build exactly two levels.**

- It is the buyer's own word. A счетоводна кантора has клиенти, not matters. "Matter" is a legal-industry import; "engagement" is an audit-industry import and implies a third level (one client, many engagements per year).
- Every accounting practice-management product organises on the **client record**. Aligning vocabulary with the software the accountant already uses is free familiarity.
- The natural future third level is engagement/period ("2025 годишно приключване"). Do not build it. Leave `documents.client_id` as the only new foreign key so adding `engagement_id` later is additive.

### B2. Table stakes — the minimum that makes scoping real

| Feature | Why expected | Complexity | v1.0 dependency |
|---|---|---|---|
| Create a client with a name | Nothing else is possible without it | LOW | `tenants` table pattern; `tenant_id` from `DEFAULT_TENANT_ID` |
| Rename a client | Kantoras get company names wrong on first entry constantly | LOW | above |
| Attach a document to a client **at upload** | Every product in the table binds the document to the second level at ingest, not after | MEDIUM | `app/api/documents/upload-url`, `lib/rag/store/documents.ts`, the browser-direct signed-URL flow. **Note: the selector must be resolved before the file is sent**, because extraction and embedding are inline |
| Reassign a document to a different client afterwards | Misfiling is the single most common user error in every DMS | LOW **if** the filter reads `documents.client_id`; **HIGH** if `client_id` is denormalised onto `chunks` (reassignment becomes a rewrite of every chunk row) | `documents` table, `match_chunks`. **See § B6 for the schema tradeoff — this is a real fork** |
| Documents list filtered/grouped by client | It is the primary navigation once there are 20 clients × several documents | LOW | the existing documents list with live processing status |
| A visible "unassigned / shared" bucket in that list | In this product an unassigned document is *searched for every client* — it must never be discoverable only by scrolling | LOW | above |
| An explicit "which client am I asking about" control in chat, visible on every turn | Harvey's stated principle: "every agent, every document, every conversation… must be scoped to a specific matter" | MEDIUM | the `/chat` page; `app/api/chat/route.ts` already accepts an optional `documentIds` filter and passes it to `searchChunks` — `clientId` follows the identical path |
| Scope persists across turns within a session and is displayed persistently | See anti-features — a resetting selector is worse than no selector | LOW | in-session conversation state (already shipped; a pronoun resolved across turns) |
| The client filter enforced **inside `match_chunks`**, not at a call site | This is the stated requirement, and it mirrors how `tenant_id` is already enforced | MEDIUM | `match_chunks` RPC (`SECURITY INVOKER`), `lib/rag/retrieve/index.ts` |
| Archive a client (soft), and refuse to hard-delete a client that still holds documents | Legal DMS practice is that matters are **closed**, not deleted; disposition is governed by a retention schedule. Bulgarian счетоводни документи carry statutory retention periods, so a "delete client → delete documents" cascade is *actively wrong for the buyer* | MEDIUM | `documents` delete path |
| Refusal copy that names the scope it searched | With the decided default, a user who forgot to pick a client gets "не намирам" and no idea why. This converts a divergent default (§ B4) from a trap into a teaching moment | LOW | the shipped refusal path in `app/api/chat/route.ts` |
| Client name on the citation chip | If cross-client leakage ever happens, this is what makes it *visible* rather than silently fluent — which is precisely the failure mode PROJECT.md records | LOW | `lib/rag/citations.ts`, the shipped chip with document + page + quoted passage |

### B3. Differentiators

| Feature | Value proposition | Complexity | Notes |
|---|---|---|---|
| **Scope shown on the answer** ("Търсено в: Клиент Х + Общи документи") | The entire selling proposition of Phase 6 is "your clients cannot leak." A claim the product makes invisibly is a claim the buyer cannot verify in a demo. Harvey's answer to the same problem is audit logging of every document an agent accesses; the one-operator version is a chip | LOW | Renders off state already in the request. **PROJECT.md defers "which documents an answer was allowed to search" — I recommend splitting that: the *client-level* chip is table stakes for this milestone at near-zero cost; the *document-level* list stays deferred** |
| Optional ЕИК / БУЛСТАТ field on the client | How a Bulgarian accountant actually disambiguates two similarly-named ООДs. Also reads as domain fluency in a sales meeting | LOW | MEDIUM confidence — inferred from the domain, not from a compared product |
| Per-answer scope receipt ("5 passages read, all from Клиент Х") | A demo artefact you can point at when the prospect asks "how do I know it didn't read my other client's file" | MEDIUM | Depends on the scope chip above |
| Client-scoped eval fixtures | Phase 4 discovered the scoped fixture was immune to corpus growth while every unscoped one fell. Turning that into a measured, repeatable comparison makes "scoping is a quality lever, not only a safety one" a defensible sales claim | LOW | `scripts/eval-retrieval.mjs` fixture schema (already supports `document_title` scoping) |
| Bulk-assign several unassigned documents to a client | The realistic onboarding motion is "upload 30 files, then file them" | LOW | documents list |
| A per-client document count in the picker | Prevents asking a client with zero documents and getting an unexplained refusal | LOW | documents list query |

### B4. The shared-document pattern — evaluating the already-made decision

**The decision under review:** `client_id IS NULL` = shared; shared is always searched alongside the selected client; no selection retrieves shared documents only.

**Verdict: the *behaviour* matches the category. The *representation* does not, and the *retrieval budget* is an unexamined risk.**

**Where it matches — strong evidence:**

- **Elastic AI Assistant** is a direct precedent for both halves: entries carry `Sharing: private | global`, and a separate **`Required knowledge`** flag meaning the entry "will be included as context for every message sent to AI Assistant." A firm-wide tier that is *auto-included rather than manually selected* is a named, shipped pattern.
- **Harvey Vault Knowledge Bases** are published workspace-wide "ensuring every professional has access," and are queryable through Assistant alongside matter-scoped Vault projects.
- **Materia** loads the firm's own guidance and policies *and* an authoritative-source library (SEC/IRS/FASB) alongside client documents and engagement files — the same two-tier shape, in the same industry as this buyer.
- **The domain demands it.** The product's central question type is "може ли да признаем този разход за клиент Х?", which is answered by client X's contract **and** the ЗКПО / НАП guidance simultaneously. A design that could not combine them would be unable to answer its own core query.
- **NotebookLM is the counter-example that proves the point.** It enforces hard per-notebook isolation with no shared tier, and the recurring user complaint is precisely that: "notebooks can't talk to each other," no cross-notebook query, no global search. Users work around it by manually duplicating summaries into a master notebook.

**Where it diverges — and what to do about it:**

1. **NULL is a storage detail, not a UI concept. Every comparable product gives the shared tier a name and an identity.** A document showing an empty client column reads as *"not filed yet."* A document showing **"Общи документи на кантората"** reads as *a decision that was made*. Same row, opposite user model. **Recommendation:** keep the nullable column; render it everywhere as a named pseudo-client, including as an entry in the client picker, and make "Общи" an explicit choice at upload rather than the result of skipping the field. LOW complexity, and it removes the entire class of "I forgot to file it and now it's visible to every client" confusion.
2. **"No selection = shared only" is *not* the category default — and it is right anyway.** Onyx, Glean and most enterprise search default to everything the user can access; NotebookLM forces a selection. Nobody defaults to "the shared subset." But the category default is wrong for this buyer, because "everything" means client A's tax position surfacing in an answer about client B. The divergence is deliberate and correct. Its only cost is a confusing empty result, which the scope-naming refusal copy in § B2 handles.
3. **The unexamined risk: shared documents compete for the same top-k slots.** With `k = 5` and a large ЗКПО or НАП document in the shared set, firm-wide chunks can crowd out the client's own contract — for lexical reasons especially, since a tax law repeats the vocabulary of any tax question. **This means Phase 6 can move the Phase 5 number**, and the roadmap must know that.
   **Recommendation:** retrieve per-scope and fuse (top-k from the client's documents + top-k from the shared set, then merge) rather than issuing one query over the union. It is a small change to `match_chunks`, it guarantees the client's own documents are always represented, and it composes cleanly with RRF, which is already being built in Phase 5. Complexity: MEDIUM. **Flag for the roadmapper: this makes Phase 5 and Phase 6 coupled, and argues for re-running the Phase 5 fixtures after Phase 6 lands.**

### B5. What makes scoping feel *trustworthy* rather than merely present

The question "how does a user confirm an answer only looked at the right client's documents?" has one honest answer in the category and one dishonest one.

- **Dishonest:** a settings page that says scoping is enabled. The buyer cannot verify it, and the product's own recorded failure mode is a *fluent, well-cited, confidently wrong* answer — indistinguishable from a correct one without evidence on the turn itself.
- **Honest, and what the category actually does:** evidence attached to the output. Harvey's answer to ethical walls at agent scale is auditing "every document an agent accesses, every context window it builds," precisely because "if an agent accesses a document behind an ethical wall, the breach has already occurred — even if the lawyer never sees the result." iManage displays visual cues on need-to-know matters so a user can drill in and see who does and does not have access.

Translated to a one-operator product with no auth: **show the scope on the answer turn, and put the client name on the citation chip.** Both are cheap, both read off state the request already carries, and together they make a leak *visible* the instant it happens instead of six weeks later. I would move the scope chip from "differentiator" toward table stakes on the strength of the sales argument alone — the outreach emails go out the day Phase 6 passes, and the demo needs something to point at.

### B6. The one schema fork the roadmapper must decide

`match_chunks` must filter by client. Two ways:

| Option | Reassignment cost | Query shape | Risk |
|---|---|---|---|
| **A. Join** — `chunks → documents.client_id` | One-row `UPDATE` | HNSW scan + join + filter | pgvector post-filtering can return **fewer than `limit` rows** when a filter is applied after an approximate scan. pgvector ≥ 0.8 iterative scans (`hnsw.iterative_scan = 'relaxed_order'`) are the documented remedy — already noted in this project's stack research for the multi-tenant case, and per-client scoping is exactly when it starts to bite |
| **B. Denormalise** — copy `client_id` onto `chunks` | Rewrite every chunk row for that document | Single-table predicate; simpler plan | Two sources of truth; a reassignment that half-fails leaves chunks pointing at the old client — which is the leak |

**Recommendation: A (join), with the pgvector version verified first** (`select extversion from pg_extension where extname = 'vector'`). Correctness of reassignment beats query simplicity, and per-scope retrieval (§ B4.3) sidesteps the under-return problem anyway by issuing bounded queries per scope rather than one filtered query over the union.

### B7. Anti-features

| Feature | Why requested | Why problematic | Alternative |
|---|---|---|---|
| **Silent default that searches every client** | It is the category default (Onyx, Glean, enterprise search) and it "just works" | In this domain it *is* the leak. The whole milestone exists to close it | The decided shared-only default + an explicit, always-visible picker |
| **A scope selector that resets between questions** | Falls out naturally of putting the picker in the composer | The user's third question silently changes scope and they never notice. This is worse than no selector, because it manufactures false confidence | Scope is conversation state, rendered persistently; changing it is an explicit act, ideally announced in-thread or starting a new thread |
| **Multi-select clients ("сравни клиент А и клиент Б")** | Genuinely useful for a kantora comparing contract terms | Re-opens the exact leak the milestone exists to close, and doubles the top-k budget problem from § B4.3 | Defer entirely. Revisit only after a paying customer asks |
| **Per-document or per-user permissions, roles, ethical walls** | It is what iManage Security Policy Manager sells, and it sounds enterprise | 🔒 **REQUIRES AUTH — out of reach this milestone.** Also: a 20-client kantora with three staff has no need-to-know problem. This is AmLaw-200 machinery | Client scoping as a *retrieval* constraint. Revisit after auth, if a customer with staff asks |
| **Treating scoping as security in the marketing copy** | It is the natural sentence to write in the outreach email | 🔒 With one shared password and `tenant_id` from an env var, anyone with the password can select any client. Scoping prevents **accidental** cross-client answers, not deliberate access. A security-literate buyer will catch an over-claim in the first call | Word it precisely: "въпрос за един клиент не може да достигне документите на друг" — an answer-integrity claim, which is true and is the one that matters for tax advice. The access-control claim waits for auth + RLS |
| **Auto-assigning a client by parsing the document (guessing from an ЕИК in the PDF)** | Obvious automation win; the ЕИК is right there in the header | A wrong auto-assignment **is** the leak, and it arrives silently. The extraction pipeline already has known failure modes (mojibake gate, no-text gate) | Manual selection at upload, required. Later: auto-**suggest** as a pre-filled default the human confirms |
| **Client hierarchy — sub-entities, groups, engagements, periods, tags** | Real firms do have holding structures | Multiplies the scope-resolution rules before one flat level has been proven with a customer | One flat `clients` table, `documents.client_id`, nothing else |
| **Deleting a client cascades to its documents** | Feels like tidy data hygiene | Statutory retention makes this wrong for the buyer, and it is unrecoverable | Archive (`archived_at`); refuse hard delete while documents remain |
| **A "search all clients" escape hatch in the UI** | The operator will want it during a demo | One click from the failure the milestone exists to prevent, and it will eventually be clicked by accident | Keep it API-only / env-gated, or omit entirely |
| **Per-client retrieval settings (own threshold, own top-k)** | "This client's documents are different" | Already excluded by PROJECT.md's no-knobs rule; also multiplies the eval surface by the number of clients | One opinionated config |
| **A client-facing portal (the accountant's client logs in to ask about their own documents)** | The obvious upsell | 🔒 **REQUIRES AUTH** — and RLS, and a completely different threat model | Milestone 3+ |
| **Per-client audit log of who asked what** | Sounds compliant | 🔒 Meaningless without identity — every row would read "the shared password." A tenant-level query log is possible but has no reader | After auth |

---

## Feature Dependencies

```
── Part A (Phase 5) ──────────────────────────────────────────────

[Frozen corpus fingerprint]
    └──requires──> [chunks.content_hash]                      (v1.0, shipped)
    └──requires──> [eval-corpus-dump.mjs read path]           (v1.0, shipped)

[Repeat-run identity assertion]
    └──requires──> [Frozen corpus fingerprint]
    └──requires──> [Query-embedding cache]
    └──requires──> [Deterministic secondary sort key]

[Baseline re-confirmation @ 0.600 / 0.550]
    └──requires──> [Repeat-run identity assertion]
    └──MUST PRECEDE──> [Hybrid BM25 + vector + RRF]

[Hybrid BM25 + vector + RRF]
    └──requires──> [Deterministic secondary sort key]   *** carried THROUGH the fusion ***
    └──requires──> [Bulgarian lexical index: tsvector vs pg_trgm, chosen by measurement]
    └──enables──>  [Per-retriever attribution]
    └──enables──>  [/search three-rank drill-down]
    └──enables──>  [Refusal gate 1 on hybrid score  =  CHAT-04]

[eval:compare]
    └──requires──> [--json output]                            (v1.0, shipped)
    └──requires──> [Committed baseline JSONs]

[Cross-encoder reranker]  (fallback lever, only if hybrid < 0.75)
    └──requires──> [recall@20]      *** it is the ceiling; measure BEFORE building ***

── Part B (Phase 6) ──────────────────────────────────────────────

[clients table]
    └──requires──> [tenant_id / DEFAULT_TENANT_ID pattern]    (v1.0, shipped)

[documents.client_id]
    └──requires──> [clients table]
    └──requires──> [documents table + upload flow]            (v1.0, shipped)

[client_id filter inside match_chunks]
    └──requires──> [documents.client_id]
    └──requires──> [match_chunks RPC + searchChunks]          (v1.0, shipped)
    └──DECIDE────> [join vs denormalise — § B6]

[Chat client picker]
    └──requires──> [client_id filter inside match_chunks]
    └──reuses────> [documentIds plumbing in /api/chat]        (v1.0, shipped — identical path)
    └──requires──> [in-session conversation state]            (v1.0, shipped)

[Shared tier = "Общи документи на кантората"]
    └──requires──> [documents.client_id nullable]
    └──AFFECTS───> [top-k budget]  *** couples Phase 6 back into Phase 5 ***

[Per-scope retrieve-then-fuse]
    └──requires──> [RRF from Phase 5]                    *** Phase 5 must land first ***
    └──solves────> [top-k crowding by shared documents]

[Scope chip on the answer]
    └──requires──> [Chat client picker]
    └──reuses────> [citation chips: document + page + quoted passage]  (v1.0, shipped)

[Client-scoped eval fixtures]
    └──requires──> [client_id filter inside match_chunks]
    └──requires──> [fixture scoping field]                    (v1.0 has document_title)

[Per-document permissions / ethical walls / audit / client portal]
    └──requires──> [AUTH]  🔒 NOT IN THIS MILESTONE
```

### Dependency notes

- **Baseline re-confirmation must precede hybrid.** Not a preference — if the instrument changes and the retrieval changes in the same step, neither number means anything. PROJECT.md already states this; the dependency graph makes it a hard ordering constraint on the roadmap.
- **recall@20 must precede the reranker decision.** If recall@20 is 0.70, a perfect reranker cannot reach the 0.75 gate, and the fallback lever is known-dead before a day is spent on it. This is the cheapest de-risking available in Phase 5.
- **The deterministic sort key must be threaded through the fusion, not just the leaf retrievers.** RRF sums small reciprocals that collide at the top-k boundary; fixing ties in the vector arm and the lexical arm but not in the fusion leaves the non-determinism exactly where it hurts.
- **Phase 6 can move the Phase 5 number** via the shared-document top-k budget (§ B4.3). Either accept per-scope retrieval as part of Phase 6's design, or plan a Phase 5 fixture re-run after Phase 6 closes. Silently doing neither is how the 0.75 gate gets claimed and then quietly stops holding.
- **The chat client picker is cheaper than it looks** because `app/api/chat/route.ts` already validates and forwards an optional `documentIds` array into `searchChunks`. `clientId` follows the identical path: zod field → route → `searchChunks` → RPC param.
- **Reassignment cost is decided by the schema fork (§ B6), not by the UI.** Pick the schema first.

---

## MVP Definition

### Launch with — Phase 5 (retrieval quality)

- [ ] Frozen-corpus fingerprint + repeat-run identity assertion — without it no before/after in this milestone is readable
- [ ] Query-embedding cache + deterministic secondary sort key through every stage — the two cheapest eliminable non-determinism sources
- [ ] Baseline re-confirmed at 0.600 / 0.550 **on the new instrument, before any retrieval change**
- [ ] `eval:compare` + committed baseline JSONs — the A/B surface the harness currently lacks
- [ ] recall@10 / recall@20 reported — establishes whether the reranker fallback can work
- [ ] Hybrid BM25 + vector fused with RRF; Bulgarian lexical index chosen by measurement
- [ ] `/search` three-rank drill-down — hybrid is uninvestigable without it
- [ ] Refusal gate 1 rebuilt on the hybrid score (`CHAT-04`)

### Launch with — Phase 6 (client scoping)

- [ ] `clients` table; create + rename
- [ ] `documents.client_id`, chosen at upload, reassignable afterwards
- [ ] `client_id` filter enforced **inside `match_chunks`**
- [ ] Shared tier presented as a named scope ("Общи документи на кантората"), not as an empty field
- [ ] Chat client picker, persistent across turns, visible on every turn
- [ ] Documents list filterable by client, with a visible shared/unassigned bucket
- [ ] Archive a client; refuse hard delete while documents remain
- [ ] Refusal copy naming the scope that was searched
- [ ] Client name on the citation chip
- [ ] Scope chip on the answer turn — *recommend promoting from the deferred list; it is the demo artefact the outreach depends on*

### Add after validation (post-v1.1, once an accountant has used it)

- [ ] Per-scope retrieve-then-fuse, if the shared tier is measured to crowd the client's own documents
- [ ] Document-level "what was searched" list (PROJECT.md's deferred item, in full)
- [ ] Per-retriever attribution and miss anatomy in the harness
- [ ] Graded/multi-hash fixtures, then nDCG
- [ ] ЕИК/БУЛСТАТ on the client record
- [ ] Bulk-assign unassigned documents
- [ ] Client-scoped eval fixtures as a standing measurement

### Future consideration (v2+ / requires auth)

- [ ] 🔒 Per-user and per-document permissions, ethical walls, need-to-know
- [ ] 🔒 Audit log of who asked what about which client
- [ ] 🔒 Client-facing portal
- [ ] 🔒 RLS enforcement of `client_id` from a session claim
- [ ] Engagement / period as a third level
- [ ] Multi-client comparison queries
- [ ] LLM-as-judge answer-quality metrics

---

## Feature Prioritization Matrix

| Feature | User value | Impl. cost | Priority |
|---|---|---|---|
| Frozen corpus + repeat-run identity | LOW (builder) — but gates everything | LOW | **P1** |
| Deterministic sort key through fusion | LOW (builder) | LOW | **P1** |
| Baseline re-confirmation before any change | LOW (builder) | LOW | **P1** |
| `eval:compare` + committed baselines | LOW (builder) | LOW-MEDIUM | **P1** |
| recall@10 / recall@20 | LOW (builder) | LOW | **P1** |
| Hybrid BM25 + vector + RRF | HIGH | HIGH | **P1** |
| `/search` three-rank drill-down | LOW (builder) | LOW | **P1** |
| Refusal gate 1 on hybrid score (`CHAT-04`) | HIGH | MEDIUM | **P1** |
| `clients` table + create/rename | HIGH | LOW | **P1** |
| `documents.client_id` at upload + reassign | HIGH | MEDIUM | **P1** |
| `client_id` filter inside `match_chunks` | HIGH | MEDIUM | **P1** |
| Shared tier as a *named* scope | HIGH | LOW | **P1** |
| Chat client picker, persistent | HIGH | MEDIUM | **P1** |
| Documents list by client + shared bucket | HIGH | LOW | **P1** |
| Scope chip on the answer | HIGH | LOW | **P1** *(recommend promoting from deferred)* |
| Client name on the citation chip | MEDIUM | LOW | **P1** |
| Refusal copy naming the searched scope | MEDIUM | LOW | **P1** |
| Archive client; refuse destructive delete | MEDIUM | MEDIUM | **P2** |
| Query-embedding cache | LOW (builder) | LOW | **P2** |
| Exact-search eval mode | LOW today, HIGH at scale | MEDIUM | **P2** |
| Per-scope retrieve-then-fuse | MEDIUM (quality) | MEDIUM | **P2** — P1 if measurement shows crowding |
| Per-retriever attribution | LOW (builder) | MEDIUM | **P2** |
| Miss anatomy | LOW (builder) | LOW | **P2** |
| Client-scoped eval fixtures | MEDIUM | LOW | **P2** |
| Bulk-assign documents | MEDIUM | LOW | **P3** |
| ЕИК on the client | MEDIUM | LOW | **P3** |
| Graded fixtures + nDCG | LOW | MEDIUM | **P3** |
| Cross-encoder reranker | HIGH *if* hybrid < 0.75 | HIGH | **P3 → P1 conditionally** (PROJECT.md pulls it into the same phase) |
| Anything requiring auth | — | — | **out of milestone** |

---

## Competitor Feature Analysis

| Feature | Harvey (legal) | Onyx (OSS RAG) | NotebookLM | Elastic AI Assistant | **Our approach** |
|---|---|---|---|---|---|
| Second-level scope name | Vault project (≈ matter) | Document Set | Notebook | KB entry | **Client (клиент)** — the buyer's own word |
| Scope chosen at query time | Yes, per project/matter | Yes, as a search filter | Implicit — you are inside a notebook | Automatic | **Explicit picker, persistent per session** |
| Default when nothing selected | matter-scoped by design | searches everything indexed | must be in a notebook | global entries auto-included | **Shared documents only** — deliberately divergent, correct for this domain |
| Firm-wide shared tier | **Vault Knowledge Bases**, published workspace-wide | none distinguished | **none — users complain** | `Sharing: global` + **`Required knowledge`** = in every message | **Named shared scope, always searched alongside the selected client** |
| Cross-scope query | scoped by design | possible | impossible | n/a | **Impossible — by design, in `match_chunks`** |
| Enforcement point | inherits the DMS/ethical-wall config; "fail closed" when uncertain | user groups on document sets | notebook boundary | space + sharing | **SQL predicate in `match_chunks`, mirroring `tenant_id`** |
| Trust evidence | audit log of every document an agent accesses | source list on the answer | source citations | citations | **Scope chip on the answer + client name on the citation chip** |
| Access control | ethical walls, need-to-know (Security Policy Manager class) | user groups | account | Kibana space | 🔒 **None — shared password. Scoping is answer-integrity, not access control** |

---

## Confidence and gaps

| Claim | Confidence | Basis |
|---|---|---|
| Sources of non-determinism and their fixes (§ A4) | **HIGH** | pgvector docs + multiple independent write-ups agreeing on ANN approximation, ORDER BY ties, RRF boundary ties; batch-invariance literature on LLM non-determinism; community + arXiv on embedding float drift |
| Hybrid search has no user-facing surface | **HIGH** | Weaviate `explainScore` and Azure debug info are both developer surfaces; no consumer product found exposing per-retriever ranks |
| nDCG adds little to single-relevant binary fixtures | **HIGH** | Mathematical, not empirical |
| Synthetic eval questions would inflate recall here | **MEDIUM-HIGH** | The mechanism is sound and this project's own lexical-overlap measurement (0.6341 lexical vs 0.34 median paraphrase) makes it concrete — but nobody has measured it on these fixtures |
| "Client" is the right term for a Bulgarian kantora | **MEDIUM-HIGH** | Accounting practice-management software universally organises on the client record; "matter"/"engagement" are legal/audit imports. No Bulgarian-market product was found to compare against |
| Firm-wide-tier-always-included is a recognised pattern | **HIGH** | Elastic `Required knowledge` is a literal implementation; Harvey KBs and Materia's firm-guidance library corroborate |
| "No selection = shared only" diverges from the category default | **MEDIUM** | Onyx/Glean/enterprise-search defaults are documented; the divergence judgement is mine |
| Shared documents crowd the top-k | **LOW-MEDIUM — unmeasured, flagged for Phase 6** | Mechanistically obvious with `k=5` and a large tax-law document, especially on the lexical arm, but no measurement exists. Treat as a hypothesis to test, not a finding |
| Statutory retention makes cascade-delete wrong for the buyer | **MEDIUM** | Consistent with DMS practice (matters are closed, not deleted) and with the general shape of accounting-records retention law. **The specific Bulgarian retention periods were not verified and should not be quoted in copy without checking** |
| Harvey/iManage internal behaviours | **MEDIUM** | Several help-centre pages are behind an auth wall; findings come from public blog/marketing pages and search snippets rather than product documentation |

**Gaps the roadmapper should know about:**

- No Bulgarian or EU-market comparable was found. Every product surveyed is US/UK. Terminology recommendations rest on the accounting-practice-management convention, not on observed Bulgarian software.
- No source was found describing how any product presents *scope on the answer* to an end user. The recommendation in § B5 is reasoned from Harvey's audit-logging rationale and from this project's own recorded wrong-document failure — it is a judgement, not a copied pattern.
- The top-k crowding interaction between the shared tier and the client tier is the single most decision-relevant unmeasured thing in Part B. It should be measured on the frozen harness the moment `client_id` filtering exists.

## Sources

**Evaluation and determinism**
- [Your RAG Eval Isn't Flaky. Your Retrieval Is Non-Deterministic. — dev.to](https://dev.to/mrviduus/your-rag-eval-isnt-flaky-your-retrieval-is-non-deterministic-42ab) — ORDER BY tie-breaking, ANN candidate drift, RRF boundary ties, exact-search-for-eval, tie-break counting. **HIGH** (mechanisms independently corroborated by pgvector docs)
- [pgvector — GitHub](https://github.com/pgvector/pgvector) — HNSW approximation, `hnsw.ef_search`, iterative scans. **HIGH**
- [On The Reproducibility Limitations of RAG Systems — arXiv 2509.18869](https://arxiv.org/pdf/2509.18869) — ANN, embedding-version and preprocessing sources of irreproducibility. **MEDIUM** (PDF extraction was partial)
- [Why LLMs Are Not Deterministic Even at Temperature 0 — QAnswer](https://www.qanswer.ai/blog/llm-non-determinism-temperature-zero) and [The Temperature=0 Myth — Bartosz Mikulski](https://mikulskibartosz.name/why-temperature-0-isnt-deterministic) — batch-invariance as the real cause; batch-invariant kernels and their throughput cost. **HIGH** (two independent sources agreeing)
- [Non-deterministic embedding models? — OpenAI Developer Community](https://community.openai.com/t/non-deterministic-embedding-models/634880) — same-input embedding drift. **MEDIUM** (community reports)
- [MRR vs MAP vs NDCG — futureagi](https://futureagi.com/blog/what-is-mrr-map-ndcg-2026/) and [RAG Evaluation 2026 — Label Your Data](https://labelyourdata.com/articles/llm-fine-tuning/rag-evaluation) — metric set, nDCG@10 as the headline beyond binary relevance. **MEDIUM**
- [RAG evaluation metrics — Braintrust](https://www.braintrust.dev/articles/rag-evaluation-metrics) and [Best RAG Evaluation Tools — Braintrust](https://www.braintrust.dev/articles/best-rag-evaluation-tools) — experiment comparison, per-query change inspection, CI regression gates. **MEDIUM** (vendor content, corroborated by PyTerrier's `baseline=` pattern)
- [Running Experiments — PyTerrier](https://pyterrier.readthedocs.io/en/latest/experiments.html) — the canonical IR A/B: multiple systems, one topic/qrel set, baseline deltas. **HIGH**
- [Hybrid search — Weaviate Documentation](https://docs.weaviate.io/weaviate/concepts/search/hybrid-search) and [Hybrid Search Fusion Algorithms — Weaviate](https://weaviate.io/blog/hybrid-search-fusion-algorithms) — RRF vs relative-score fusion; `explainScore` as a developer debug field. **HIGH**

**Scoping**
- [Vault Knowledge Bases — Harvey Help](https://help.harvey.ai/articles/vault-knowledge-bases) — workspace-wide knowledge bases vs project/matter vaults. **MEDIUM** (help centre is auth-walled; content from search snippets)
- [Agents and Ethical Walls — Harvey](https://www.harvey.ai/blog/agents-and-ethical-walls) — matter-centric product isolation, fail-closed retrieval, audit logging as the trust surface. **HIGH** (fetched in full)
- [Harvey's iManage Integration — Harvey](https://www.harvey.ai/blog/harveys-imanage-integration) — client/matter/folder/cabinet filtering, permission inheritance. **MEDIUM**
- [Document Sets — Onyx Documentation](https://docs.onyx.app/admins/managing_features/document_sets) — grouping documents as a search-scope filter; user-group permissions. **HIGH** (fetched)
- [AI Assistant Knowledge Base — Elastic Docs](https://www.elastic.co/docs/solutions/security/ai/ai-assistant-knowledge-base) — `Sharing: private | global` and the `Required knowledge` always-include flag. **HIGH** (fetched; exact option names verified)
- [Thomson Reuters acquires Materia — Accounting Today](https://www.accountingtoday.com/news/thomson-reuters-acquires-ai-specialist-for-tax-and-accounting-materia) — firm guidance/policies + client documents + engagement files + authoritative-source library. **MEDIUM**
- [iManage Security Policy Manager — iManage Docs](https://docs.imanage.com/cloud/spm-admin-help/en-US/Introduction_to_iManage_Security_Policy_Manager.html) and [Need-to-Know Security at Scale (PDF)](https://www.irisecm.com/wp-content/uploads/2019/12/iManage-Security-Policy-Manager-Solving-the-Challenge-of-need-to-know-security.pdf) — matter-centric workspaces, permission inheritance from the matter record, ethical walls, visual need-to-know cues. **MEDIUM-HIGH**
- [NotebookLM Limitations 2026 — Atlas Workspace](https://www.atlasworkspace.ai/blog/notebooklm-limitations) and [NotebookLM feels powerful until… — XDA](https://www.xda-developers.com/notebooklm-limitations/) — hard notebook isolation, no cross-notebook query, the resulting user complaints. **MEDIUM** (two independent sources agreeing)
- [Canopy vs TaxDome vs Karbon 2026 — Practiq](https://practiq.dev/blog/canopy-taxdome-karbon-practiq-comparison-2026) — accounting practice-management platforms organise on the client record; all three have assistive AI, none agentic. **LOW-MEDIUM** (comparison marketing)

**Internal (this repository — HIGH, directly inspected 2026-08-25)**
- `.planning/PROJECT.md`, `.planning/MILESTONES.md` — v1.0 measurements, known gaps, deferred items
- `scripts/eval-retrieval.mjs` — the existing metric set, per-query table, `--json` record shape, `content_hash` keying, stale-fixture refusal, `document_title` scoping
- `app/api/chat/route.ts`, `app/api/search/route.ts`, `lib/rag/retrieve/index.ts`, `lib/rag/retrieve/types.ts` — the existing optional `documentIds` filter path from zod → route → `searchChunks` → `match_chunks`

---
*Feature research for: multi-client document-QA for Bulgarian accounting firms — v1.1 hybrid retrieval + per-client scoping*
*Researched: 2026-08-25*

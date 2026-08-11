# Phase 3: Embeddings, Vector Storage & the Bulgarian Retrieval Gate - Research

**Researched:** 2026-08-11
**Domain:** OpenAI embeddings API · pgvector/HNSW retrieval on Supabase · retrieval evaluation methodology
**Confidence:** HIGH on the mechanics (API limits, PostgREST/pgvector wiring, EXPLAIN methodology), LOW on Bulgarian retrieval quality — which is precisely why this phase is a measurement, not an implementation.

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Embedding placement and lifecycle**

- **D-01:** Embedding runs **inline inside `POST /api/documents/{id}/process`**. `processDocument` gains one step after `replaceChunks` and before `markReady`: embed every chunk, write the vectors, then mark ready. There is no second endpoint and no second fire-and-forget call from the browser. `maxDuration = 300` already covers it — a 30-page document is a handful of batched HTTP calls.
- **D-02:** A **separate backfill script** (`npm run embed:backfill`) exists alongside it. Its query predicate is `embedding is null OR embedding_model <> EMBEDDING_MODEL OR embedding_dims <> EMBEDDING_DIMS`, scoped to the tenant. It serves three jobs at once: filling the chunks Phase 2 already wrote, resuming after an interrupted run, and — critically — **it is the pre-built escape hatch for the exit gate.** If recall@5 falls short, swapping `EMBEDDING_MODEL` in `config.ts` and re-running this script is the entire migration path.
- **D-03:** **A partial embedding failure fails the whole document.** Any throw during embedding propagates to the existing `catch` in `process.ts`: `markFailed` with a Bulgarian message, red pill, „Опитай пак" button. This preserves one simple invariant — **`status = 'ready'` means every chunk of that document carries a current-model vector.** The rejected alternative (`ready` with some `NULL` vectors) is silent by construction, because `match_chunks` already filters `c.embedding is not null` and would simply skip the missing content with no signal anywhere.
- **D-04:** **The inline path always recomputes every vector.** No per-chunk embedding cache lives in `/process` — `replaceChunks` deletes and re-inserts, so a cache would have to survive an id change, and a mis-keyed cache pairs a foreign vector with correct text, which reads exactly like a bad embedding model during the gate. The economics do not justify the risk: 55 chunks ≈ 25k tokens ≈ $0.0005 per full re-embed. **Skip logic exists only in the backfill script (D-02), where it is the query predicate rather than a cache.**

**What gets embedded**

- **D-05:** The embedded text is **`heading_path` + blank line + `content`**, not `content` alone. Research calls prepending the heading "the single cheapest retrieval-quality win in the whole pipeline", and it fixes the concrete failure where a chunk mid-section reads „срокът е 14 дни" without the word „връщане" appearing anywhere in it. When `heading_path` is null (TXT/MD and headingless stretches) the bare content is sent.
- **D-06:** **`chunks.content` is never modified.** Only the string handed to OpenAI differs. Phase 4 quotes `content` verbatim in citations, so the user never sees a synthetic heading prefix in a quoted snippet.
- **D-07:** **The query is embedded without any heading** and must pass through the *same* `normalizeExtractedText` the corpus went through (already exported from the `lib/rag` barrel for exactly this reason). Corpus and query must live in one representation or a curly quote or a soft hyphen silently moves them apart.
- **D-08:** **Assert the per-input token budget before sending.** `text-embedding-3-small` hard-caps at 8192 tokens per input; the assertion fires at a named constant below that and fails loudly rather than letting the API truncate silently. `CHUNK_MAX_TOKENS` is 800, so this can only trip if chunking regresses — which is precisely what makes it worth asserting.

**Retrieval surface**

- **D-09:** The retrieval debug page is a **standalone `/search`**, behind the existing password gate, with **live controls**: a query box, a top-k slider, a minimum-similarity slider, and a document filter. It is not an extension of `/documents/[id]`, because the cross-lingual criterion requires searching the whole corpus (a Bulgarian question against an *English* document), which a single-document view cannot express.
- **D-10:** Each result shows **similarity score, document title, page range, `heading_path`, and the chunk text.** The score is what turns "Bulgarian feels worse" into "Bulgarian tops out at 0.42 where English hits 0.71", which is the entire point of the phase.
- **D-11:** Adjustable knobs on this page do **not** violate the project's "no user-facing tuning knobs" boundary — that rule governs the customer-facing product. `/search` is an operator tool behind the shared password and is what the threshold calibration is performed with.
- **D-12:** Retrieval goes through `lib/rag/retrieve/`, calling `supabaseAdmin.rpc('match_chunks')`. Distance is never computed in TypeScript — the RPC already returns `1 - (embedding <=> q) as similarity`, so "higher is better" is decided in exactly one line of SQL. **Serialize the query vector as `JSON.stringify(embedding)` when crossing PostgREST**, for both inserts and the RPC parameter; a raw JS `number[]` arrives as a JSON array that Postgres will not implicitly cast to `vector`.
- **D-13:** Embedding status is surfaced **only on `/documents/[id]`**, as a line in the existing summary header: embedded count / total, `embedding_model`, `embedding_dims`. The document list and its `StatusPill` are untouched — D-03 makes "ready but unembedded" impossible for anything processed from now on, so a permanent UI state for a transient condition is not earned. This is exactly the extension Phase 2's D-23 reserved this page for.

**Relevance threshold**

- **D-14:** **One threshold constant**, `MIN_SIMILARITY` in `lib/rag/config.ts`, set to the **lower** of the measured values. Per-language thresholds were considered and rejected: the correct floor depends on the *pair* (question language × document language), not on the question's language, and the cross-lingual pairs score lowest of all — so a per-question-language threshold would cut off the correct answer in precisely the case the phase exists to measure. Erring low means a weak chunk reaches Phase 4, where the prompt-level abstention instruction is the second net; erring high means an unearned refusal with no net at all.
- **D-15:** Calibration method: ~15 known-answerable and ~15 known-unanswerable questions, record top-1 similarity for each, pick the value that separates the two populations. Expect roughly 0.25–0.40 and expect Bulgarian and English to differ. **All four language pairs (BG→BG, EN→EN, BG→EN, EN→BG) are measured and all four numbers are written down** — that recording is what closes Success Criterion 3 and LANG-03.
- **D-16:** **Phase 3 measures and locks the constant. Phase 4 builds the refusal gate.** The phase boundary exists so that calibration is never happening at the same time as the behaviour that consumes it.

**The evaluation gate**

- **D-17:** The eval set is a **committed fixture** of ~20 `{question_bg, expected_chunk}` pairs plus a runner that reports **recall@5**. It is data in the repo, not a one-off session.
- **D-18:** **Authorship is a hybrid, with a hard anti-leakage rule.** The implementation reads the corpus, picks ~20 well-spread chunks and drafts a question for each — **forbidden from reusing the chunk's distinctive keywords**, and phrased the way a real client would ask ("ако клиент върне фактура, до кога?" rather than "какъв е срокът за връщане на стоки?"). The user then reviews and rewrites every question before a gate run counts. A question written from the chunk's own vocabulary measures string matching, produces recall ≈ 1.0, and makes the gate ceremonial.
- **D-19:** **Two measurement runs, not one.** (a) `prilojenie-6` — the already-processed 15-page Bulgarian contract, 55 chunks, human-verified Cyrillic — for the fast feedback loop while the code is being written. (b) A **real document from the target niche** that the user supplies, run before the phase closes. Two sets of ~20 questions. Whether the number holds across genres is itself evidence.
- **D-20:** **An English document of real size must enter the corpus.** `sample-en.md` yields exactly one chunk, and with one chunk the correct answer is always rank 1 — cross-lingual measurement against it would be meaningless. This is a prerequisite for Success Criterion 3, not an extra.
- **D-21:** **The gate is recall@5 ≥ 0.8.** Below it the phase does not close: `EMBEDDING_MODEL` becomes `text-embedding-3-large` requested at `dimensions: 1536`, the backfill script re-embeds the corpus, and the eval is re-run. **No schema change is involved** — same `vector(1536)` column, same HNSW index, same operator class. That is why the escape hatch is cheap.
- **D-22:** Results are written to a **committed markdown file in the phase directory**: recall@5 per run, the similarity distributions behind the threshold, and the four cross-lingual numbers. STATE.md records this as the project's central unknown; the answer must survive the session it was found in.

**Verification of the criteria that cannot be seen**

- **D-23:** A **committed script** (`npm run retrieval:verify`, following the `scripts/db-verify.mjs --remote` pattern, no Docker required) proves the two invisible criteria: it runs `EXPLAIN ANALYZE` on the search with a real vector and **fails if the plan contains `Seq Scan`** rather than an HNSW index scan; it inserts a second tenant with a chunk, searches as tenant A, asserts the foreign chunk is absent, and cleans up after itself; and it calls the RPC without `p_tenant_id` and asserts it raises. This stays as the regression test for Milestone 2, when RLS arrives.
- **D-24:** **One human check at the end of the phase**: the user opens the Supabase SQL Editor and reads the `EXPLAIN ANALYZE` plan themselves, to confirm the script is asserting something real. Script is the truth; the human is the audit.
- **D-25:** The isolation test writes a second tenant and a foreign chunk into the **hosted** database (Docker is still unavailable, so there is no local Postgres). It must use a fixed, obviously-test tenant uuid and delete everything it created, including on failure.

**Prerequisite**

- **D-26:** `OPENAI_API_KEY` must be added to `.env.example`, to the local `.env.local`, and to the Vercel project environment. It is server-only and must never appear under a `NEXT_PUBLIC_` name. This is the first phase in the project that spends money on an external API; the key is a hard blocker for every plan in it. The `openai` SDK declares `node >=22` — the repo's `engines` pin is already 22.x.

### Claude's Discretion

- Batch size per embedding request, and the retry/backoff policy on 429 and 5xx. (Batch: OpenAI accepts up to 2048 inputs and 300k tokens per request; the practical figure is far lower.)
- Whether to use the `openai` SDK or a plain `fetch` against the embeddings endpoint.
- Module layout under `lib/rag/embed/` and `lib/rag/retrieve/`, and what is re-exported through the `lib/rag` barrel.
- The exact Bulgarian wording of any new failure copy (following the D-17/D-18 shape from Phase 2).
- The eval runner's CLI shape and output format, and the exact anti-leakage instruction used to draft the questions.
- Slider ranges and defaults on `/search`.
- Whether embedding runs as one pass over all chunks or interleaves with the chunk insert.

### Deferred Ideas (OUT OF SCOPE)

- **Per-language relevance thresholds** — considered and rejected in D-14. Revisit only if the four recorded language-pair numbers turn out to be so far apart that one floor cannot serve them.
- **An embedding indicator in the document list** — considered and rejected in D-13, because D-03 makes the condition it would display impossible.
- **A per-chunk embedding cache on the inline path** — considered and rejected in D-04 on risk-versus-value grounds; the skip logic lives in the backfill script instead.
- **Hybrid search (vector + full-text)** — QUAL-02, Milestone 2.
- **Multi-turn query rewriting** — QUAL-01, Milestone 2.
- **`hnsw.iterative_scan = 'relaxed_order'` and per-tenant partial indexes** — Milestone 2 concerns. With one tenant, post-filtering cannot starve the result set.
- **`halfvec` / 3072 dimensions** — unnecessary. `text-embedding-3-large` at `dimensions: 1536` is the escape hatch and requires no schema change at all.
- **The refusal behaviour itself** (not calling Claude when nothing passes the floor) — Phase 4, CHAT-04. Phase 3 produces only the number it will use.
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| **EMB-01** | Each chunk is embedded using OpenAI `text-embedding-3-small` at 1536 dimensions | §Standard Stack (`openai@7.4.0`, verified limits), §Code Example 1 (batching), §Pitfall 2 (token budget), §Pitfall 3 (result ordering) |
| **EMB-02** | Embeddings stored in a pgvector column with an HNSW index using cosine distance | Already in `0001_init.sql`. §Pitfall 1 (`JSON.stringify` is **type-enforced** by `lib/database.types.ts`), §Code Example 2 (write path), §Don't Hand-Roll (no bulk upsert) |
| **EMB-03** | Each chunk row records `embedding_model` and `embedding_dims` | Columns exist with defaults. The write must set them **explicitly**, not rely on defaults — §Pitfall 5. Powers D-02's staleness predicate and D-21's swap |
| **EMB-04** | `hnsw.ef_search` pinned explicitly rather than left at default | Already `set hnsw.ef_search = 100` on the function. §Code Example 5 proves it from `pg_proc.proconfig` — machine-verifiable with no EXPLAIN |
| **EMB-05** | Similarity search returns top-k for a `tenant_id`, filtered by a relevance threshold | `match_chunks(p_tenant_id, …, p_min_similarity)` exists. §Architecture Pattern 3 (retrieve module), §Pitfall 6 (post-filter can return < k) |
| **EMB-06** | Retrieval-only debug page shows chunks + similarity scores, no LLM | §Architecture Pattern 4 (`/search` page + `POST /api/search`), middleware already gates it |
| **EMB-07** | Bulgarian eval set of ~20 questions exists and retrieval measurably passes it | §Architecture Pattern 5 (eval harness), §Pitfall 8 (**chunk uuids are not a stable fixture key** — use `content_hash`), §State of the Art (no Bulgarian benchmark exists) |
| **LANG-03** | Cross-lingual retrieval measured in both directions and documented | §Architecture Pattern 5, §Pitfall 9 (a one-chunk English doc makes the measurement meaningless — D-20), §Open Question 1 |
</phase_requirements>

---

## Project Constraints (from CLAUDE.md)

Actionable directives the planner must not contradict:

| Directive | Consequence for Phase 3 |
|-----------|-------------------------|
| OpenAI `text-embedding-3-small`, 1536 dims — LOCKED | `EMBEDDING_MODEL` / `EMBEDDING_DIMS` in `config.ts` are the only place the model name appears |
| `openai@7.4.0`, `engines: node >=22` | Repo `engines` is `22.x`. ✔ compatible. Vercel Node runtime must be 22.x (already the case) |
| **Never compute distance in TypeScript** | `similarity` comes from SQL only. No cosine helper in `lib/rag/` |
| `export const runtime = 'nodejs'` on RAG routes | `POST /api/search` must declare it. Edge is banned |
| All RAG logic under `lib/rag/`; `lib/ai/` stays empty | `lib/rag/embed/`, `lib/rag/retrieve/`. Nothing OpenAI-related outside `lib/rag/embed/` |
| `JSON.stringify` for vectors crossing PostgREST | **Now confirmed as a hard TypeScript requirement** — see §Pitfall 1 |
| HNSW: `m=16`, `ef_construction=64`, `hnsw.ef_search=100`, `vector_cosine_ops` | Already in the migration. Do not touch |
| `text-embedding-3-large` can be requested at `dimensions: 1536` | The D-21 escape hatch. Verified: the API-level `dimensions` parameter re-normalizes; manual truncation would not |
| Service-role key never under `NEXT_PUBLIC_`; `import 'server-only'` | `OPENAI_API_KEY` follows the same rule |
| Supabase CLI migrations in git, never dashboard | Phase 3 adds **no** migration (CONTEXT `<domain>`). Verified: every column and the RPC already exist |
| Every tunable number is a named constant in `config.ts` | Batch size, token assertion, `MIN_SIMILARITY`, default top-k, retry counts — all in `config.ts` |
| GSD workflow enforcement | All edits go through `/gsd:execute-phase` |

---

## Summary

**Phase 3 adds no schema.** `0001_init.sql` already ships `chunks.embedding extensions.vector(1536)`, `embedding_model`, `embedding_dims`, `chunks_embedding_hnsw_idx` (HNSW, `vector_cosine_ops`, m=16/ef_construction=64) and `match_chunks` (SECURITY INVOKER, defaultless `p_tenant_id`, `set hnsw.ef_search = 100`, `search_path = public, extensions`). The work is entirely application-side: one OpenAI client, one write path, one read path, one debug page, three scripts (backfill, eval, verify) and a written measurement.

The mechanical parts are well-understood and I verified them against primary sources. `text-embedding-3-small` accepts up to **2048 inputs, 8192 tokens per input, and 300,000 tokens summed across the request** — which means the *token* cap, not the input cap, is the binding one for this corpus (96 chunks × 800 tokens = 76,800 tokens is a comfortable batch; 2048 × 800 would be 1.6M and would 400). The `openai` Node SDK already retries 408/409/429/5xx and connection errors with exponential backoff honouring `Retry-After`, default `maxRetries: 2`, default timeout 10 minutes — so a hand-rolled backoff loop is redundant and would be worse.

Two findings materially change how the invisible success criteria (4 and 5) can honestly be proven. **First: at 55 rows the Postgres planner will choose a `Seq Scan` over the HNSW index, and that is correct behaviour**, not a defect — pgvector's cost model deliberately prefers a sequential scan on tiny tables. A verification script that "fails if the plan contains `Seq Scan`" will therefore fail against a perfectly healthy schema. The honest assertion is `set local enable_seqscan = off` and then require `chunks_embedding_hnsw_idx` to *appear* in the plan (which is what actually proves the operator/opclass match of Pitfall 6a), plus a direct `pg_proc.proconfig` assertion for `hnsw.ef_search` (EMB-04) that needs no plan at all. **Second: `match_chunks` carries `SET` clauses, so PostgreSQL cannot inline it** — `EXPLAIN ANALYZE SELECT * FROM match_chunks(...)` returns a bare `Function Scan` with no inner plan. The script must EXPLAIN the function *body* query with the same session settings; the human audit (D-24) can see the real inner plan via Supabase's documented `auto_explain` + `log_nested_statements` recipe, whose output goes to the Postgres logs and therefore cannot be read by a script.

A third finding closes a trap in the eval fixture: **`chunks.id` is not a stable key.** `replaceChunks` deletes and re-inserts, so every uuid changes on every reprocess — including the reprocess a model swap might trigger. The fixture must key on `chunks.content_hash` (already stored, `sha256(content)`, reproducible in the runner from the `content` that `match_chunks` returns) with a human-readable excerpt alongside it.

On the actual research question — Bulgarian retrieval quality — I found **no published benchmark number**, which confirms rather than resolves the project's central unknown. MIRACL excludes Bulgarian; MMTEB covers 250+ languages and does include Bulgarian tasks, but I could not verify an OpenAI `text-embedding-3-small` score on any Bulgarian retrieval subset from a primary source. The one calibration-relevant fact I *can* state with confidence: the v3 models produce **systematically lower absolute cosine similarities than `ada-002`** (community measurements put the average around 0.43 vs 0.85), so any threshold advice written for `ada-002` (0.7–0.8) is actively harmful here and the D-15 expectation of 0.25–0.40 is the right prior.

**Primary recommendation:** Build `lib/rag/embed/` on the `openai` SDK with a token-budgeted batcher and the SDK's own retry, write vectors via **per-row `UPDATE`** (PostgREST bulk upsert is broken for tables with NOT NULL columns lacking defaults), always set `embedding_model`/`embedding_dims` explicitly, key the eval fixture on `content_hash`, and prove the index with `enable_seqscan = off` + `proconfig` rather than by asserting the absence of `Seq Scan`.

---

## Existing Codebase Inventory

What Phase 3 builds on. Verified by reading the files, 2026-08-11.

### Schema — complete, no migration needed

`supabase/migrations/0001_init.sql`:

| Object | State | Phase 3 use |
|--------|-------|-------------|
| `chunks.embedding` | `extensions.vector(1536)`, **nullable** | First writer is Phase 3 |
| `chunks.embedding_model` | `text not null default 'text-embedding-3-small'` | EMB-03; D-02 staleness predicate |
| `chunks.embedding_dims` | `integer not null default 1536` | EMB-03; D-02 staleness predicate |
| `chunks.content_hash` | `text`, `sha256(content)` hex (`lib/rag/chunk/index.ts:306`) | **The stable eval-fixture key** |
| `chunks.heading_path` | `text`, filled by Phase 2 for PDF/DOCX/MD | D-05 embed-text composition |
| `chunks_embedding_hnsw_idx` | `hnsw (embedding extensions.vector_cosine_ops) with (m=16, ef_construction=64)` | EMB-02 |
| `match_chunks` | `security invoker`, `set search_path = public, extensions`, `set hnsw.ef_search = 100`; params `(p_tenant_id uuid, p_query_embedding vector(1536), p_match_count int default 8, p_min_similarity float8 default 0.0, p_document_ids uuid[] default null)`; already filters `d.status='ready'` and `c.embedding is not null`; returns `1 - (c.embedding <=> q) as similarity` | EMB-04, EMB-05 |
| Seed tenant | `00000000-0000-0000-0000-000000000001` | D-25 needs a *second*, obviously-test uuid |

### Generated types — `lib/database.types.ts`

```ts
chunks.Insert.embedding?: string | null      // NOT number[]
match_chunks.Args.p_query_embedding: string  // NOT number[]
match_chunks.Args.p_tenant_id: string        // required, no `?`
match_chunks.Returns: { chunk_id, document_id, document_title, chunk_index,
                        content, page_from: number, page_to: number, similarity }[]
```

Two consequences the planner must design around:
1. `JSON.stringify(embedding)` is **compulsory**, enforced by `tsc --noEmit` in `npm test`. Passing `number[]` will not compile.
2. `page_from` / `page_to` are typed non-null but the underlying columns are nullable (typegen cannot infer nullability of `RETURNS TABLE` columns) — the retrieve mapper must treat them as `number | null`.
3. The generated `Returns` shape does **not** include `heading_path`, which D-10 requires on `/search`. See §Open Question 2.

### `lib/rag/` modules

| File | Relevant contract |
|------|-------------------|
| `config.ts` | `EMBEDDING_MODEL`, `EMBEDDING_DIMS` already declared and reserved. `CHUNK_MAX_TOKENS = 800`, `TOKENIZER_ENCODING = 'cl100k_base'`, `CHUNK_INSERT_BATCH_SIZE = 200` |
| `index.ts` | The only import surface for routes. Already exports `normalizeExtractedText` with a comment reserving it for the query side (D-07) |
| `process.ts` | Step 8 `replaceChunks` → step 9 `markReady`. D-01's new step goes between them. The `catch` at line 137 already implements D-03 (`RagError` → `markFailed` → rethrow) |
| `store/chunks.ts` | `replaceChunks(documentId, drafts)` returns a count only — **no ids**. `CHUNK_COLUMNS` excludes `embedding` (keep it that way). Batches at `CHUNK_INSERT_BATCH_SIZE`. Reads its count back from the DB |
| `store/documents.ts` | The store pattern: unbroken column-list literals, `getTenantId()` inside each function, `.eq('tenant_id', …)` on every query |
| `store/client.ts` | `ragClient()` — the only Supabase factory; service role; `import 'server-only'` |
| `tenant.ts` | `getTenantId()` — the only reader of `DEFAULT_TENANT_ID` |
| `errors.ts` | `RagErrorCode` union + `toHttpStatus`. No `EMBEDDING` code yet |
| `messages.ts` | Bulgarian user-facing copy, keyed object |
| `text/tokens.ts` | `countTokens` / `encodeTokens` / `decodeTokens`, module-level `cl100k_base` singleton (133 ms construction, paid once) — reuse for D-08 |
| `text/normalize.ts` | `normalizeExtractedText` — D-07 |
| `chunk/index.ts:306` | `contentHash = createHash('sha256').update(content).digest('hex')` — reproducible in the eval runner |

### Routes, pages, components

- `app/api/documents/[id]/process/route.ts` — `runtime='nodejs'`, `maxDuration=300` (literal, deliberately not an imported constant)
- `app/(dashboard)/documents/[id]/page.tsx` — server component; `DocumentSummaryHeader` is the D-13 extension point
- `middleware.ts` — matcher `/((?!_next/static|_next/image|favicon.ico).*)`; `/search` and `/api/search` are **automatically gated**, no change needed
- `components/documents/{ChunkTable,DocumentSummaryHeader}.tsx`, `components/upload/*`

### Scripts and tests

- `scripts/db-verify.mjs --remote` — the D-23 pattern. Reads `SUPABASE_DB_URL` from `.env.local` with a hand-rolled dotenv reader, uses `new PostgresMeta({ connectionString, max: 1 })`, strips `\`-prefixed psql meta-commands, requires a sentinel string in the result
- `scripts/smoke-process.mjs` — the end-to-end script shape: `loadEnvLocal()`, password-gate login, `pass()`/`fail()` counters, `created[]` + `cleanup()` on every exit path. **Copy this cleanup discipline for D-25**
- `tests/ts-resolve.mjs` + `node --test` — lets `.mjs` tests import real `.ts` source
- `npm test` = `tsc --noEmit && node --test tests/*.test.mjs`

### package.json

`engines.node = 22.x`. Dependencies: `@supabase/supabase-js@2.112.2`, `js-tiktoken@1.0.21`, `mammoth`, `next@16.3.0`, `react@19.2.8`, `server-only`, `unpdf@1.8.0`, `zod@4.4.3`. Dev: `@supabase/postgres-meta@0.96.8`, `supabase@2.111.0`, `typescript@7.0.2`.

**Phase 3 adds exactly one runtime dependency: `openai`.**

---

## Standard Stack

### Core

| Library | Version | Purpose | Why standard |
|---------|---------|---------|--------------|
| `openai` | **7.4.0** | Embeddings client | Official SDK; the `latest` dist-tag, published 2026-08-03 (verified via `npm view openai version time.modified`, 2026-08-11). Already the CLAUDE.md choice. Built-in retry/backoff on 408/409/429/5xx, honours `Retry-After`, typed errors (`RateLimitError`, `APIConnectionError`, `BadRequestError`). `engines: node >=22` — repo is `22.x` ✔ |

**Installation:**
```bash
npm install openai@7.4.0
```

### SDK vs plain `fetch` (Claude's discretion — recommendation: **SDK**)

| | `openai` SDK | plain `fetch` |
|---|---|---|
| Retry/backoff | Built in, `Retry-After`-aware, 2 retries by default | Hand-rolled — ~40 lines you must test |
| Timeout | 10 min default, per-request override | `AbortController` by hand |
| Typed errors | `RateLimitError` / `BadRequestError` / `APIConnectionError` | Status-code branching |
| Bundle cost | One dep, tree-shakes to the embeddings resource | Zero |
| Vercel bundle risk | Pure JS, no native deps | — |

The SDK's retry policy is exactly the policy D's discretion item asks for, already correct and already tested. Hand-rolling it is a Don't-Hand-Roll item.

### Supporting — already present, no install

| Library | Use in Phase 3 |
|---------|----------------|
| `js-tiktoken@1.0.21` (`cl100k_base`) | D-08 per-input assertion and token-budgeted batching. **`cl100k_base` is the correct tokenizer for `text-embedding-3-*`** |
| `zod@4.4.3` | `POST /api/search` body validation (query, topK, minSimilarity, documentIds) |
| `@supabase/postgres-meta@0.96.8` (dev) | `retrieval:verify` — reuse the `db-verify.mjs --remote` connection path |

### Alternatives considered

| Instead of | Could use | Tradeoff |
|------------|-----------|----------|
| `openai` SDK | `fetch` + hand-rolled backoff | Saves a dependency, costs correctness. Rejected |
| `openai` SDK | `@ai-sdk/openai` via `ai@7` embeddings (`embedMany`) | The AI SDK arrives in Phase 4 for streaming Claude. Adding it early for embeddings couples the two phases and buys a thin wrapper over the same HTTP call. Defer |
| Per-row `UPDATE` write-back | PostgREST bulk `upsert` | Broken for `chunks`: NOT NULL columns without defaults (`content`, `token_count`) make the INSERT arm of `ON CONFLICT` fail — [PostgREST #4046](https://github.com/PostgREST/postgrest/issues/4046). Rejected |
| Per-row `UPDATE` write-back | A new SQL function taking `(ids[], vectors[])` | Would require a migration. CONTEXT forbids one. Rejected |
| `p-retry` / `p-limit` | SDK retry + a simple sequential loop | The SDK retries; batches are few (55 chunks = 1 batch). Rejected as unnecessary deps |

---

## Runtime State Inventory

This phase is a **data-migration phase** in one specific sense: D-21's model swap rewrites every vector in the database. Inventory of state that a code-only change would leave stale.

| Category | Items found | Action required |
|----------|-------------|-----------------|
| **Stored data** | `public.chunks` rows written by Phase 2 currently carry `embedding = NULL` but `embedding_model = 'text-embedding-3-small'` / `embedding_dims = 1536` **from the column defaults** — i.e. the columns already *claim* a model that never ran. `prilojenie-6` (55 chunks) and any other Phase-2 document are in this state | The D-02 backfill predicate must be `embedding is null OR embedding_model <> $model OR embedding_dims <> $dims` — the `is null` arm is what catches these. **The write path must set `embedding_model`/`embedding_dims` explicitly on every write**, never rely on the default, or a model swap leaves rows that are stale but claim to be current |
| **Live service config** | None — no external service holds Phase-3 state. Supabase Storage objects are unaffected by embedding | None |
| **OS-registered state** | None — verified: no scheduled tasks, no pm2, no systemd in this repo | None |
| **Secrets / env vars** | `OPENAI_API_KEY` — **already present in `.env.local`** (verified by key listing, value not read). **Absent from `.env.example`** (verified: the file lists only `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `DEFAULT_TENANT_ID`, `APP_PASSWORD`). Vercel project env **unverified from here** — must be confirmed by the user | Add to `.env.example`; add to Vercel (Production + Preview). D-26 |
| **Build artifacts** | None — no compiled artifacts embed the model name. `lib/database.types.ts` is generated but Phase 3 adds no migration, so no regeneration is needed | None. If a migration *is* ever added, `npm run db:types` must follow |

**Model-swap checklist (D-21), derived from the above** — the swap is a *code edit plus a data migration*, and both must be in the plan:
1. Code edit: `EMBEDDING_MODEL = 'text-embedding-3-large'` in `config.ts`, and the embed call gains `dimensions: EMBEDDING_DIMS`.
2. Data migration: `npm run embed:backfill` — its predicate catches every row whose `embedding_model` no longer matches.
3. No schema change, no index rebuild, no `db:types` regeneration.
4. The eval runner re-runs and the number in the results file is replaced (not appended to a second file).

---

## Architecture Patterns

### Recommended module layout

```
lib/rag/
├── config.ts                  # + EMBED_* constants, MIN_SIMILARITY, SEARCH_* defaults
├── embed/
│   ├── client.ts              # `import 'server-only'` + the ONE OpenAI client singleton
│   ├── index.ts               # embedTexts(texts) -> number[][]  (batching + assertion)
│   ├── compose.ts             # composeEmbedText(headingPath, content)  (D-05, pure)
│   └── query.ts               # embedQuery(text) -> number[]  (D-07: normalize, no heading)
├── retrieve/
│   ├── index.ts               # searchChunks({query, topK, minSimilarity, documentIds})
│   └── types.ts               # RetrievedChunk
├── store/
│   └── chunks.ts              # + listChunksForEmbedding(), updateChunkEmbeddings(),
│                              #   countEmbeddedChunks()
└── index.ts                   # barrel: + searchChunks, embedQuery?, the new types
```

`lib/rag/embed/compose.ts` and the batching splitter are **pure** — that is what makes them unit-testable under `node --test` + `tests/ts-resolve.mjs` without an API key.

### Pattern 1: One OpenAI client, server-only, module singleton

**What:** A single `openaiClient()` factory in `lib/rag/embed/client.ts`, mirroring `ragClient()` exactly.
**When:** Every OpenAI call in the codebase, forever.

```ts
// lib/rag/embed/client.ts
import 'server-only';
import OpenAI from 'openai';
import { RagError } from '../errors';
import { EMBED_MAX_RETRIES, EMBED_TIMEOUT_MS } from '../config';

let client: OpenAI | null = null;

export function openaiClient(): OpenAI {
  if (client) return client;
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new RagError('CONFIG', 'OPENAI_API_KEY is not set');
  client = new OpenAI({ apiKey, maxRetries: EMBED_MAX_RETRIES, timeout: EMBED_TIMEOUT_MS });
  return client;
}
```

`import 'server-only'` turns an accidental client-component import into a build error — the same guarantee `store/client.ts` gives the service-role key. Do not name it `NEXT_PUBLIC_*`, ever.

Note the singleton is lazy, not module-level-eager: `store/client.ts` constructs per call, but an `OpenAI` instance holds an agent/connection pool and is designed to be reused. Lazy construction keeps the "missing key" failure at call time rather than import time, which matters because `lib/rag/index.ts` is imported by routes that do not embed.

### Pattern 2: Token-budgeted batching, not count-budgeted

**What:** Split the input array by a **token** budget first and an input-count cap second.
**Why:** The 300,000-token per-request cap binds long before the 2048-input cap. 2048 × 800 tokens = 1.6M tokens → HTTP 400. With `CHUNK_MAX_TOKENS = 800`, the theoretical ceiling is 375 inputs; anything near it is fragile.

Recommended constants for `config.ts`:

```ts
// --- Embeddings (Phase 3) ---
export const EMBED_MAX_INPUT_TOKENS = 8000;    // D-08 assertion; API hard cap is 8192
export const EMBED_BATCH_MAX_INPUTS = 96;      // API cap is 2048; 96 keeps payloads ~200 KB
export const EMBED_BATCH_MAX_TOKENS = 100_000; // API cap is 300_000; 3x headroom
export const EMBED_MAX_RETRIES = 4;            // SDK default is 2
export const EMBED_TIMEOUT_MS = 60_000;        // SDK default is 10 min — too slow to fail
export const EMBED_WRITE_CONCURRENCY = 8;      // parallel per-row UPDATEs
```

At these numbers `prilojenie-6` (55 chunks, mean 446 tokens ≈ 24,500 tokens) is **one request**. A 300-page document would be a handful. Well inside `maxDuration = 300`.

### Pattern 3: The retrieve boundary — one call site for `match_chunks`

**What:** `lib/rag/retrieve/index.ts` is the only file in the repo that names `'match_chunks'`.
**Why:** ARCHITECTURE Anti-Pattern 6/7 and the CLAUDE.md ban on TS-side distance. The RPC returns `similarity` (higher is better); nothing downstream ever sees a distance.

The RPC's `p_tenant_id` comes from `getTenantId()` **inside** the function, matching the `store/` convention that no function accepts a tenant argument.

### Pattern 4: `/search` — client page, thin route handler

```
app/(dashboard)/search/page.tsx   # server shell + <SearchPanel /> client component
components/search/SearchPanel.tsx # 'use client': query box, topK slider, minSim slider,
                                  #   document <select>, results list
app/api/search/route.ts           # runtime='nodejs'; zod body; embedQuery + searchChunks
```

- The page is under `app/(dashboard)/` so it inherits the existing layout and the middleware gate (matcher already covers everything).
- `SearchPanel` is a client component and therefore **must not import `@/lib/rag`** — the barrel re-exports `server-only` modules and that is a hard build error (STATE.md, Phase 01). It imports `@/lib/rag/config` directly for slider defaults, exactly as `DocumentList.tsx` does with `DOCUMENTS_POLL_INTERVAL_MS`.
- The document filter needs a document list; fetch it from the existing `GET /api/documents`.
- No `maxDuration` is needed (one embedding call + one RPC ≈ 300 ms), but `export const runtime = 'nodejs'` **is** required (CLAUDE.md).

### Pattern 5: The eval harness — data in the repo, a script that prints a number

```
.planning/phases/03-.../eval/
├── eval-bg-prilojenie6.json      # ~20 pairs, committed, user-reviewed (D-18)
├── eval-bg-niche.json            # the second run (D-19b)
└── eval-crosslingual.json        # BG→EN and EN→BG probes (LANG-03)
scripts/eval-retrieval.mjs        # npm run eval:retrieval -- <fixture.json> [--k 5]
```

**Fixture shape** (the key decision — see Pitfall 8):

```jsonc
{
  "corpus": "prilojenie-6",
  "language": "bg",
  "pairs": [
    {
      "id": "p6-01",
      "question": "ако клиент върне фактура, до кога трябва да я приемем?",
      "expected_content_sha256": "9f2c…",   // == chunks.content_hash, the stable key
      "expected_excerpt": "…срокът е 14 дни…", // human-readable, for review + debugging
      "note": "chunk 23, section 'Рекламации'"
    }
  ]
}
```

The runner calls `POST /api/search` (or `searchChunks` directly under `ts-resolve.mjs`) with `minSimilarity: 0`, `topK: 5`, hashes each returned `content` with `createHash('sha256').update(content).digest('hex')`, and scores a hit if `expected_content_sha256` appears in the top-5 set. Output: recall@5, recall@1, MRR, plus the top-1 similarity for every question (which is the D-15 calibration data, free).

Run it with `minSimilarity: 0` — a threshold in the eval would conflate two measurements. The threshold is calibrated *from* the printed distribution afterwards.

### Anti-patterns to avoid

- **Selecting `embedding` back into the application.** 1536 floats × N rows for zero value. `CHUNK_COLUMNS` correctly excludes it; the new `listChunksForEmbedding` must select only `id, content, heading_path` (+ `token_count` if the assertion uses it).
- **Computing cosine similarity in TypeScript.** Banned by CLAUDE.md. The RPC is the only place a distance exists.
- **Relying on the `embedding_model` / `embedding_dims` column defaults.** They are already wrong-by-default on Phase-2 rows (they claim a model that never ran). Set both explicitly on every write.
- **Embedding the query with a heading prefix.** D-05 applies to the corpus only; D-07 to the query. Different code paths on purpose.
- **A second `OPENAI_API_KEY` read outside `lib/rag/embed/client.ts`.** Same rule as `DEFAULT_TENANT_ID` in `tenant.ts`.
- **Asserting `!plan.includes('Seq Scan')`.** See Pitfall 4 — that assertion fails on a healthy 55-row table.

---

## Don't Hand-Roll

| Problem | Don't build | Use instead | Why |
|---------|-------------|-------------|-----|
| Retry/backoff on 429 and 5xx | A `for` loop with `setTimeout` and jitter | `new OpenAI({ maxRetries: 4 })` | The SDK already retries 408/409/429/≥500 and connection errors with exponential backoff **and honours `Retry-After`**. A hand-rolled loop that ignores `Retry-After` gets rate-limited harder |
| Token counting for the D-08 assertion | A chars/4 heuristic | `countTokens` from `lib/rag/text/tokens.ts` | Bulgarian is ~2.19 chars/token vs English ~5.67 (measured, PROJECT). A character heuristic under-counts Cyrillic by ~2.5× — the exact failure D-08 exists to catch |
| Vector serialization | A manual `'[' + arr.join(',') + ']'` | `JSON.stringify(embedding)` | Identical output, and it is what `pgvector-node`'s `toSql()` does. More importantly it is what the generated TS types demand |
| Bulk vector write-back | A PostgREST `upsert` with a partial payload | N per-row `.update()` calls with bounded concurrency | PostgREST upsert constructs the full INSERT tuple before conflict resolution; NOT NULL columns without defaults (`content`, `token_count`) blow up — [PostgREST #4046](https://github.com/PostgREST/postgrest/issues/4046) |
| Similarity math | `dot(a,b)/(‖a‖‖b‖)` in TS | `1 - (embedding <=> q)` from the RPC | CLAUDE.md ban; also OpenAI vectors are already L2-normalized so the TS version would just be a slower, sign-error-prone duplicate |
| Re-normalizing after dimension reduction | Manual L2 normalize after slicing 3072→1536 | The API `dimensions: 1536` parameter | OpenAI normalizes when you use the parameter. Manual truncation does **not** normalize and silently breaks cosine |
| Reading the plan of a query inside a function | `EXPLAIN ANALYZE select * from match_chunks(...)` | EXPLAIN the body query (script) + `auto_explain` (human) | `match_chunks` has `SET` clauses → `proconfig` is non-null → PostgreSQL cannot inline it → you get a bare `Function Scan` |
| A dotenv dependency for the scripts | `dotenv` | The existing `loadEnvLocal()` / `readEnvVar()` helpers | Already written twice in `scripts/`; copy the pattern |

**Key insight:** every "custom" piece this phase is tempted to write already exists either in the SDK, in the migration, or in `lib/rag/` from Phase 2. The genuinely new code is small: a batcher, a compose function, an update store function, a search page, and three scripts.

---

## Common Pitfalls

### Pitfall 1: The vector-across-PostgREST question — settled, and stricter than CLAUDE.md says

**What goes wrong:** A `number[]` is passed to `.insert({ embedding })` or `.rpc('match_chunks', { p_query_embedding })`.

**The finding:** Supabase's own docs pass raw arrays for both insert and RPC, and at the HTTP level both forms happen to work (PostgREST renders a JSON array's text as `[0.1,0.2,…]`, which is exactly pgvector's input literal). **But this project's generated types make the question moot:** `lib/database.types.ts` declares `chunks.Insert.embedding?: string | null` and `match_chunks.Args.p_query_embedding: string`, because `postgres-meta` maps the unknown `vector` type to `string`. Passing `number[]` is a **compile error** under `npm test`'s `tsc --noEmit`.

**How to avoid:** `JSON.stringify(embedding)` at both sites, always. CLAUDE.md's rule is correct and is now type-enforced rather than merely advisory.

**Warning signs:** `error TS2322: Type 'number[]' is not assignable to type 'string'`. If you see a runtime `invalid input syntax for type vector` instead, something has bypassed the typed client.

**Confidence:** HIGH (read directly from the generated types in this repo).

---

### Pitfall 2: The 300,000-token request cap, not the 2048-input cap

**What goes wrong:** A batcher written to "2048 inputs, the documented maximum" sends 2048 × ~500-token chunks = ~1M tokens and gets HTTP 400.

**Why it happens:** The two limits are documented separately and the input-count one is the memorable number. The verified limits are: **8192 tokens per individual input**, **2048 inputs per request**, **300,000 tokens summed across all inputs in one request**.

**How to avoid:** Budget by tokens (`EMBED_BATCH_MAX_TOKENS = 100_000`) with an input-count cap as a secondary guard (`EMBED_BATCH_MAX_INPUTS = 96`). Reuse `countTokens` — the counts are already computed during chunking, but note the **composed** embed text (`heading_path` + `\n\n` + `content`) is longer than `chunks.token_count`, so recount the composed string rather than summing the stored counts.

**Warning signs:** `BadRequestError` mentioning `max_tokens_per_request` or a 400 on large documents only.

**Confidence:** HIGH ([OpenAI API reference](https://platform.openai.com/docs/api-reference/embeddings/create)).

---

### Pitfall 3: Assuming the response array is in input order

**What goes wrong:** `response.data[i]` is paired with `inputs[i]`, and if the API ever reorders, every chunk gets a foreign vector — which reads exactly like a bad embedding model during the gate (the D-04 nightmare, arriving through a different door).

**How to avoid:** Each element of `response.data` carries an `index` field. Map by it:

```ts
const vectors = new Array<number[]>(batch.length);
for (const item of res.data) vectors[item.index] = item.embedding;
if (vectors.some((v) => v === undefined)) throw new RagError('EMBEDDING', MESSAGES.embeddingFailed);
```

Also assert `res.data.length === batch.length` and `vector.length === EMBEDDING_DIMS`. All three checks are two lines each and they are the only defence against a silently mispaired corpus.

**Warning signs:** recall@5 near zero with no errors anywhere. Similarity scores that look plausible but rank nonsense first.

**Confidence:** HIGH on the `index` field existing; MEDIUM on whether reordering ever happens in practice (it does not, today) — which is exactly why the assertion is cheap insurance rather than a bug fix.

---

### Pitfall 4: `Seq Scan` on a 55-row table is **correct**, and a naive D-23 assertion will fail on a healthy schema

**What goes wrong:** D-23 says the script "fails if the plan contains `Seq Scan`". At 55 chunks, PostgreSQL's planner will choose a sequential scan over the HNSW index — and it is right to. pgvector's maintainer states this explicitly: below a few hundred rows a seq scan is cheaper, and pgvector's improved cost estimation deliberately produces this outcome ([pgvector#727](https://github.com/pgvector/pgvector/issues/727), [#584](https://github.com/pgvector/pgvector/issues/584), [#835](https://github.com/pgvector/pgvector/issues/835)). A script written to the letter of D-23 fails on day one against a perfectly correct schema, and the natural "fix" is to weaken the assertion until it passes — which loses the whole check.

**What the criterion actually needs to prove:** that the index is *usable* by the query's operator, i.e. Pitfall 6a (operator/opclass mismatch → the index is silently dead forever). That is provable at any table size.

**How to avoid — a three-part assertion:**

1. `set local enable_seqscan = off`, then EXPLAIN the body query and require the plan to **contain `chunks_embedding_hnsw_idx`**. Note the assertion is "the index appears", not "Seq Scan is absent": `enable_seqscan = off` is a large cost penalty, not a prohibition, so if the index were unusable Postgres would still emit a Seq Scan — and the assertion would correctly fail.
2. Assert `hnsw.ef_search=100` from `pg_proc.proconfig` (EMB-04) — no plan required, always true, immune to table size.
3. *(Optional, strongest)* Seed ~5,000 synthetic rows under the D-25 test tenant, EXPLAIN **without** `enable_seqscan = off`, require the index, then delete. This proves the planner chooses the index unaided. It fits the D-25 cleanup discipline and turns Success Criterion 4 from "the index could be used" into "the index is used". Recommended if the plan has room; the two-part version above is the honest minimum.

Whatever is chosen, the script's own output must **state which variant it ran**, so the D-24 human audit knows what it is confirming.

**Confidence:** HIGH.

---

### Pitfall 5: `EXPLAIN ANALYZE select * from match_chunks(...)` shows nothing

**What goes wrong:** The obvious verification command returns a single `Function Scan on match_chunks (actual rows=8 …)` node. No index, no seq scan, no information at all — and it is easy to read that as "no Seq Scan, therefore pass".

**Why it happens:** PostgreSQL inlines `language sql` set-returning functions only when several conditions hold, and **a function with `SET` clauses (non-null `pg_proc.proconfig`) is never inlined**. `match_chunks` has two (`search_path` and `hnsw.ef_search`), both load-bearing and both required by PITFALLS §7 and EMB-04. So it can never be inlined, by construction.

**How to avoid:**
- **Script (the truth):** EXPLAIN the function *body* query directly, inside a transaction that applies the same settings (`set local search_path = public, extensions; set local hnsw.ef_search = 100;`). Keep the body SQL in the script next to a comment pointing at `0001_init.sql`, and add a `pg_get_functiondef` drift check so the two cannot silently diverge.
- **Human audit (D-24):** Supabase documents the `auto_explain` recipe for exactly this — `begin; set local auto_explain.log_min_duration='0'; set local auto_explain.log_analyze=true; set local auto_explain.log_nested_statements=true; select * from match_chunks(...); rollback;` then read Dashboard → Logs → Postgres Logs filtered on `duration:`. **The plan lands in the logs, not in the query result**, so a script cannot read it — which is precisely why D-24's split (script asserts, human eyeballs) is the right design.

**Confidence:** HIGH on the inlining rule and on the Supabase recipe (official troubleshooting doc). MEDIUM on whether `auto_explain.log_nested_statements` is settable by the `postgres` role on every Supabase plan — verify in the SQL Editor before the human check is scheduled.

---

### Pitfall 6: `set local` across separate driver calls, and the `max: 1` pool

**What goes wrong:** `retrieval:verify` issues `begin` / `set local …` / `explain …` as separate `pgMeta.query()` calls, the pool hands out a different connection for one of them, and the `set local` silently does not apply — producing a plan measured at `ef_search = 40`.

**How to avoid:** `db-verify.mjs` already constructs `new PostgresMeta({ connectionString, max: 1 })`. **The `max: 1` is load-bearing for Phase 3** and must be preserved with a comment saying why. Alternatively, send one multi-statement string — but `pg` returns an *array* of results for multi-statement simple queries and `postgres-meta` surfaces only one, so separate sequential calls on a single-connection pool is the safer shape. If this proves awkward, adding `pg` as an explicit devDependency and driving a single `Client` is the clean fallback (it is already a transitive dependency of `postgres-meta`, but do not rely on that).

**Also:** get the probe vector into JS first (`select embedding::text from chunks … limit 1` returns the `[0.1,…]` literal, since `pg` has no `vector` type parser) and inline it into the EXPLAIN as `'[…]'::extensions.vector`. A correlated subquery in the `ORDER BY` operand risks the planner treating it differently, and debugging that is not what this script is for.

**Confidence:** MEDIUM — verify empirically on the first run.

---

### Pitfall 7: "The RPC raises without a tenant" fails differently through PostgREST than through SQL

**What goes wrong:** The D-23 assertion is written once and then behaves differently depending on which client runs it, and the plan's acceptance criteria name the wrong error.

**The three layers, all of which are hard failures (Success Criterion 5 holds):**

| Layer | Omitting `p_tenant_id` produces |
|-------|-------------------------------|
| TypeScript | Compile error — `Args.p_tenant_id: string` is required, no `?` |
| PostgREST / `supabase-js` | HTTP 404 with `PGRST202`, "Could not find the function … in the schema cache" — no overload matches |
| Direct SQL (`postgres-meta`) | `ERROR: function match_chunks(…) does not exist` (SQLSTATE 42883) |

**How to avoid:** Assert the layer you are actually testing and say so in the message. The `retrieval:verify` script runs SQL, so it should expect **42883**, not a PostgREST code. If a second assertion through `supabase-js` is wanted, expect `PGRST202`.

**Confidence:** HIGH on TypeScript and SQL; MEDIUM-HIGH on the exact PostgREST code.

---

### Pitfall 8: `chunks.id` is not a stable key for the eval fixture

**What goes wrong:** The fixture stores `expected_chunk_id` (a uuid). Someone reprocesses `prilojenie-6` — or the model swap of D-21 triggers a reprocess — and `replaceChunks` deletes and re-inserts every row with a fresh `gen_random_uuid()`. Every uuid in the fixture is now dangling. recall@5 reads 0.0 and the phase looks catastrophically failed for a reason that has nothing to do with embeddings.

This is a general RAG-eval failure mode: chunk ids are index implementation details, and re-chunking invalidates them even when the source document is unchanged.

**How to avoid:** Key the fixture on **`chunks.content_hash`** — `sha256(content)` hex, already computed at `lib/rag/chunk/index.ts:306` and already stored. It is invariant under re-embedding (which never touches `content`) and under re-processing as long as the chunker config is unchanged. The runner reproduces it from the `content` that `match_chunks` returns, so **no schema change and no extra column in the RPC's return type are needed**. Carry `expected_excerpt` alongside it purely so a human reviewing the fixture (D-18) can see what the question is supposed to hit.

Add a fixture-integrity preflight to the runner: before scoring, look up every `expected_content_sha256` in the database and fail loudly with "fixture is stale — re-derive it" if any is missing. A recall number computed against a stale fixture is worse than no number.

**Confidence:** HIGH.

---

### Pitfall 9: A one-chunk English document makes cross-lingual measurement meaningless

**What goes wrong:** LANG-03 is "measured" against `sample-en.md`, which yields exactly one chunk. With one candidate, the correct answer is rank 1 by definition. recall@5 = 1.0 and the number means nothing.

**How to avoid:** D-20 already mandates a real-size English document. Treat it as a **task with an owner and a deadline inside the phase**, not a note — Success Criterion 3 cannot close without it. Target roughly the same shape as `prilojenie-6`: 10+ pages, 40+ chunks, business/legal prose. Phase 2's deferred items already record that English chunk boundaries have never been eyeballed, so this document does double duty as that evidence.

**Confidence:** HIGH (arithmetic).

---

### Pitfall 10: Threshold advice written for `ada-002` is actively wrong for v3

**What goes wrong:** `MIN_SIMILARITY` is set from a blog post at 0.7–0.8. Every query refuses. Or worse, the number is set at 0.75 during calibration on English and silently amputates Bulgarian.

**Why it happens:** `text-embedding-ada-002` produced cosine similarities clustered around 0.85 and essentially never below 0.5. The v3 models occupy a completely different range — community measurement puts the average pair around **0.43**, and practitioners report ~0.45 as a workable general threshold. Lower scores are *not* worse retrieval; the distribution is simply spread differently.

**How to avoid:** Follow D-15 literally — 15 answerable + 15 unanswerable, record top-1 similarity for each, pick the separator. Do not import a number. Expect 0.25–0.40 (PITFALLS §5 and STATE.md agree). Record all four language-pair distributions, take the **lower** bound (D-14), and write the four numbers down (D-22).

**Warning signs:** A threshold that produces zero results for every Bulgarian question while English works.

**Confidence:** MEDIUM (community measurement, consistent across two independent sources, but not an OpenAI-published figure).

---

### Pitfall 11: The write-back payload is 30 KB per row

**What goes wrong:** The vector write is batched at `CHUNK_INSERT_BATCH_SIZE = 200` "because that's the existing constant", producing a ~6 MB PostgREST request that hits a gateway limit or times out.

**Why it happens:** 1536 float64s serialize to roughly 20 characters each ≈ **30 KB of JSON per row**. The Phase-2 comment on `CHUNK_INSERT_BATCH_SIZE` anticipated this but the constant was never re-tuned, because Phase 2 wrote no vectors.

**How to avoid:** Per-row `UPDATE` (which is required anyway — see Don't Hand-Roll) makes each request ~30 KB. Run them with bounded concurrency (`EMBED_WRITE_CONCURRENCY = 8`); 55 rows completes in well under a second. If a batched form is ever revisited, use a separate `EMBED_WRITE_BATCH_SIZE` constant, not the chunk-insert one.

**Note on the Vercel body cap:** the 4.5 MB limit is on requests *into* Vercel functions. A function calling out to Supabase is not subject to it. The relevant limit is Supabase's API gateway, which I could not pin to a documented number — another reason to keep payloads small rather than find the edge.

**Confidence:** HIGH on the arithmetic; LOW on Supabase's exact inbound body limit (not found in official docs).

---

### Pitfall 12: `embedding_model` / `embedding_dims` defaults lie about Phase-2 rows

**What goes wrong:** The backfill predicate is written as `embedding_model <> $model` alone, and it matches nothing — because the column *default* already says `'text-embedding-3-small'` on rows that were never embedded at all.

**How to avoid:** The predicate needs all three arms, `embedding is null` first: `embedding is null or embedding_model <> $model or embedding_dims <> $dims`. And the write path must set both columns explicitly so the claim is only ever made by code that actually called the API.

**Confidence:** HIGH (read from the migration and from `replaceChunks`, which deliberately omits all three fields so they take defaults).

---

### Pitfall 13: `replaceChunks` returns a count, not ids

**What goes wrong:** D-01's new step needs `(id, content, heading_path)` for every chunk just written, and `replaceChunks` gives back only `number`.

**How to avoid — two options:**

| Option | Shape | Tradeoff |
|--------|-------|----------|
| **A (recommended)** | Add `listChunksForEmbedding(documentId)` to `store/chunks.ts` — one read of `id, content, heading_path` ordered by `chunk_index` — then `updateChunkEmbeddings()` | One extra round trip. **The backfill script needs both functions anyway**, so this is one code path serving both D-01 and D-02. Keeps `replaceChunks` untouched and its Phase-2 tests valid |
| B | Embed before insert and include `embedding` in `replaceChunks`'s payload | Zero extra round trips and atomic per batch, but forks the write path (backfill still needs UPDATE), changes a verified Phase-2 function, and contradicts D-01's stated ordering |

The discretion item "whether embedding runs as one pass or interleaves with the chunk insert" licenses B, but A is the better trade: **the UPDATE path must exist for the backfill regardless, so building the inline path on the same two functions means one thing to test and one thing to get wrong.**

**Confidence:** HIGH.

---

## Code Examples

### 1. Token-budgeted batching + the D-08 assertion

```ts
// lib/rag/embed/index.ts
import 'server-only';
import { EMBEDDING_MODEL, EMBEDDING_DIMS, EMBED_MAX_INPUT_TOKENS,
         EMBED_BATCH_MAX_INPUTS, EMBED_BATCH_MAX_TOKENS } from '../config';
import { countTokens } from '../text/tokens';
import { RagError } from '../errors';
import { MESSAGES } from '../messages';
import { openaiClient } from './client';

/** Pure — unit-testable without an API key. */
export function planBatches(texts: readonly string[]): number[][] {
  const batches: number[][] = [];
  let current: number[] = [];
  let tokens = 0;

  texts.forEach((text, i) => {
    const n = countTokens(text);
    // D-08: fail loudly rather than let the API truncate at 8192.
    if (n > EMBED_MAX_INPUT_TOKENS) {
      throw new RagError('EMBEDDING',
        `chunk ${i} is ${n} tokens, over the ${EMBED_MAX_INPUT_TOKENS} limit`);
    }
    if (current.length > 0 &&
        (current.length >= EMBED_BATCH_MAX_INPUTS || tokens + n > EMBED_BATCH_MAX_TOKENS)) {
      batches.push(current); current = []; tokens = 0;
    }
    current.push(i); tokens += n;
  });

  if (current.length > 0) batches.push(current);
  return batches;
}

export async function embedTexts(texts: readonly string[]): Promise<number[][]> {
  const client = openaiClient();
  const out = new Array<number[]>(texts.length);

  for (const batch of planBatches(texts)) {
    const res = await client.embeddings.create({
      model: EMBEDDING_MODEL,
      input: batch.map((i) => texts[i]),
      // Explicit even for -small's native 1536: the D-21 swap to -large then
      // changes ONE constant instead of adding a parameter under pressure.
      dimensions: EMBEDDING_DIMS,
    });

    if (res.data.length !== batch.length) {
      throw new RagError('EMBEDDING', MESSAGES.embeddingFailed);
    }
    // Map by `index`, never by array position (Pitfall 3).
    for (const item of res.data) {
      if (item.embedding.length !== EMBEDDING_DIMS) {
        throw new RagError('EMBEDDING', MESSAGES.embeddingFailed);
      }
      out[batch[item.index]] = item.embedding;
    }
  }

  if (out.some((v) => v === undefined)) throw new RagError('EMBEDDING', MESSAGES.embeddingFailed);
  return out;
}
```
*Sources: [OpenAI API reference — Create embeddings](https://platform.openai.com/docs/api-reference/embeddings/create), [openai-node README](https://github.com/openai/openai-node).*

### 2. Writing vectors — per-row UPDATE, explicit model columns

```ts
// lib/rag/store/chunks.ts  (additions)

// prettier-ignore — single unbroken literal, as everywhere else in this file.
const CHUNK_EMBED_COLUMNS = 'id, content, heading_path';

export async function listChunksForEmbedding(documentId: string) {
  const tenantId = await getTenantId();
  const { data, error } = await ragClient()
    .from('chunks')
    .select(CHUNK_EMBED_COLUMNS)
    .eq('tenant_id', tenantId)
    .eq('document_id', documentId)
    .order('chunk_index', { ascending: true });
  if (error) throw new RagError('DATABASE', MESSAGES.chunkWriteFailed, error);
  return data ?? [];
}

export async function updateChunkEmbeddings(
  rows: readonly { id: string; embedding: number[] }[],
): Promise<void> {
  const tenantId = await getTenantId();
  const client = ragClient();

  for (let i = 0; i < rows.length; i += EMBED_WRITE_CONCURRENCY) {
    const slice = rows.slice(i, i + EMBED_WRITE_CONCURRENCY);
    const results = await Promise.all(slice.map((r) =>
      client.from('chunks').update({
        // JSON.stringify is REQUIRED: the generated type is `string | null`.
        embedding: JSON.stringify(r.embedding),
        // Explicit, never the column default — Phase-2 rows already carry a
        // default that claims a model which never ran (Pitfall 12).
        embedding_model: EMBEDDING_MODEL,
        embedding_dims: EMBEDDING_DIMS,
      }).eq('tenant_id', tenantId).eq('id', r.id),
    ));
    const failed = results.find((r) => r.error);
    if (failed?.error) throw new RagError('DATABASE', MESSAGES.embeddingFailed, failed.error);
  }
}
```

### 3. Retrieval — the only `match_chunks` call site

```ts
// lib/rag/retrieve/index.ts
import 'server-only';
import { EMBEDDING_DIMS, SEARCH_DEFAULT_TOP_K, MIN_SIMILARITY } from '../config';
import { getTenantId } from '../tenant';
import { ragClient } from '../store/client';
import { embedQuery } from '../embed/query';
import { RagError } from '../errors';

export async function searchChunks(opts: {
  query: string;
  topK?: number;
  minSimilarity?: number;
  documentIds?: string[] | null;
}) {
  const tenantId = await getTenantId();
  const vector = await embedQuery(opts.query);      // normalizes, no heading (D-07)
  if (vector.length !== EMBEDDING_DIMS) throw new RagError('EMBEDDING', '…');

  const { data, error } = await ragClient().rpc('match_chunks', {
    p_tenant_id: tenantId,                           // required; omitting it is a TS error
    p_query_embedding: JSON.stringify(vector),       // `string`, per the generated types
    p_match_count: opts.topK ?? SEARCH_DEFAULT_TOP_K,
    p_min_similarity: opts.minSimilarity ?? MIN_SIMILARITY,
    p_document_ids: opts.documentIds ?? undefined,
  });
  if (error) throw new RagError('DATABASE', '…', error);

  // `similarity` arrives from SQL. Nothing here computes a distance (CLAUDE.md).
  // page_from/page_to are typed non-null by typegen but are nullable columns.
  return (data ?? []).map((r) => ({
    chunkId: r.chunk_id,
    documentId: r.document_id,
    documentTitle: r.document_title,
    chunkIndex: r.chunk_index,
    content: r.content,
    pageFrom: r.page_from as number | null,
    pageTo: r.page_to as number | null,
    similarity: r.similarity,
  }));
}
```

### 4. Proving the HNSW index honestly (`retrieval:verify`)

```sql
-- Run on a single connection (PostgresMeta { max: 1 }), sequential calls.
begin;
set local search_path = public, extensions;
set local hnsw.ef_search = 100;
-- Not a prohibition, a cost penalty: if the opclass did not match the operator,
-- the plan would STILL show Seq Scan and the assertion would correctly fail.
set local enable_seqscan = off;

explain (analyze, format json)
select c.id, 1 - (c.embedding <=> '[…1536 floats…]'::extensions.vector) as similarity
from public.chunks c
join public.documents d on d.id = c.document_id
where c.tenant_id = '00000000-0000-0000-0000-000000000001'
  and d.tenant_id = '00000000-0000-0000-0000-000000000001'
  and d.status = 'ready'
  and c.embedding is not null
order by c.embedding <=> '[…1536 floats…]'::extensions.vector
limit 8;

rollback;
```
Assert: the JSON plan **contains `chunks_embedding_hnsw_idx`**.

### 5. Proving `hnsw.ef_search` is pinned (EMB-04) — no plan needed

```sql
select p.proconfig
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'match_chunks';
-- expect an array containing 'hnsw.ef_search=100' and 'search_path=public, extensions'
```
Assert both entries. This is table-size-independent and is the strongest available evidence for EMB-04. Pair it with a `pg_get_functiondef(p.oid)` snapshot check so the body EXPLAINed in example 4 cannot silently drift from the deployed function.

### 6. Human audit of the real inner plan (D-24)

```sql
begin;
set local auto_explain.log_min_duration = '0';
set local auto_explain.log_analyze = true;
set local auto_explain.log_nested_statements = true;
select * from match_chunks(
  '00000000-0000-0000-0000-000000000001',
  '[…]'::extensions.vector, 8, 0.0, null);
rollback;
```
Then Dashboard → Logs → Postgres Logs, filter on `duration:`. The plan appears in the **logs**, not in the query result — which is why this is the human step and example 4 is the script step.
*Source: [Supabase — Running EXPLAIN ANALYZE on functions](https://supabase.com/docs/guides/troubleshooting/running-explain-analyze-on-functions).*

---

## State of the Art

| Old approach | Current approach | When changed | Impact here |
|--------------|------------------|--------------|-------------|
| `text-embedding-ada-002`, cosine ~0.85 typical, threshold ~0.8 | `text-embedding-3-*`, cosine ~0.43 typical, threshold ~0.45 general / 0.25–0.40 for this corpus | Jan 2024 (v3 launch) | **Any threshold number from before 2024 is wrong by ~2×.** Directly sets the D-15 prior |
| Fixed embedding dimensionality | Matryoshka (`dimensions` API param); `-large` at 1536 outperforms `-small` at 1536 | Jan 2024 | The D-21 escape hatch is a one-constant change with no schema impact |
| "Strip newlines before embedding" (ada-002 folklore) | Unnecessary for v3 | Jan 2024 | Do **not** add newline stripping. It would diverge the corpus from `chunks.content` for no benefit |
| `ivfflat` | `hnsw` | pgvector 0.5.0 | Already correct in the migration |
| Post-filter starvation on filtered HNSW | `hnsw.iterative_scan` | pgvector 0.8.0 | Milestone 2 only (one tenant today). Noted, not enabled |
| MIRACL as *the* multilingual retrieval benchmark (18 languages, no Bulgarian) | MMTEB (500+ tasks, 250+ languages, includes Bulgarian tasks) | Feb 2025 | Reduces but does not close the gap — I found no OpenAI score on a Bulgarian retrieval subset. See Open Question 1 |

**Deprecated / do not use:**
- `text-embedding-ada-002` — superseded; worse multilingual (MIRACL 31.4% vs 44.0% for `-3-small`), same price tier.
- Manual truncation of a 3072-dim vector to 1536 without re-normalizing — use the `dimensions` parameter, which normalizes.
- `@supabase/auth-helpers-nextjs`, `langchain` text splitters, `tiktoken` (WASM) — already banned in CLAUDE.md.

---

## Environment Availability

| Dependency | Required by | Available | Version | Fallback |
|------------|-------------|-----------|---------|----------|
| Node.js | Everything | ✓ | **v24.14.0** locally; `engines` pins `22.x`; Vercel must run 22.x | — |
| npm | Install | ✓ | 11.12.0 | — |
| `OPENAI_API_KEY` (local) | Every plan in the phase | ✓ | present in `.env.local` (key listed; value not read) | **none — hard blocker** |
| `OPENAI_API_KEY` (Vercel) | Preview/production `/process` and `/search` | **unverified** | — | **none — must be added before any deployed test** |
| `OPENAI_API_KEY` in `.env.example` | D-26 / onboarding | ✗ | — | Add the key name (no value) |
| `SUPABASE_DB_URL` | `retrieval:verify` | ✓ | present in `.env.local` | — |
| Docker | `npm run db:verify` (from-zero replay) | ✗ | — | `--remote` mode against the hosted project (established Phase 1 pattern). D-23/D-25 already assume this |
| `psql` | `db-verify.mjs` local mode | ✗ | — | `@supabase/postgres-meta` (already the `--remote` path) |
| A real-size English document | LANG-03 / Success Criterion 3 | ✗ | — | **none — D-20 says this is a prerequisite, not an extra** |
| A niche Bulgarian document | D-19b, second gate run | ✗ | — | **none — user must supply** |

**Missing with no fallback (planner must address explicitly):**
- `OPENAI_API_KEY` on Vercel — confirm before any preview-deployment test.
- The real-size English document (D-20) — Success Criterion 3 cannot close without it.
- The niche Bulgarian document (D-19b) — the second gate run cannot happen without it.

**Missing with fallback:** Docker and `psql` — both already routed around by the `--remote` pattern.

**Note:** local Node is v24 while `engines` says `22.x`. Everything here is version-neutral, but if the eval/verify scripts are ever run under a strict `engines` check they will need `--ignore-engines` or a Node 22 shell. Worth a one-line comment, not a task.

---

## Open Questions

1. **Is there any published evidence for `text-embedding-3-small` on Bulgarian retrieval?**
   - *What we know:* MIRACL (OpenAI's own multilingual retrieval benchmark, on which `-small` scores 44.0% and `-large` 54.9%) covers 18 languages and **excludes Bulgarian**. MMTEB (Feb 2025) covers 250+ languages and does include Bulgarian tasks (e.g. `BelebeleRetrieval`, `WikipediaRetrievalMultilingual` have Bulgarian subsets).
   - *What's unclear:* I could not verify an OpenAI `text-embedding-3-small` score on any Bulgarian retrieval subset from a primary source. Every claim about Bulgarian quality — including the ~11-point `-small`→`-large` multilingual gap — remains an extrapolation.
   - *Recommendation:* **Do not weaken the gate on the strength of any external number.** The phase design is correct precisely because the evidence does not exist. Confidence LOW; the eval set is the evidence. If the phase has slack, checking the public MTEB leaderboard for Bulgarian retrieval subsets is a 15-minute exercise that might sharpen the prior — but it cannot replace the measurement.

2. **`match_chunks` does not return `heading_path`, but D-10 requires it on `/search`.**
   - *What we know:* the RPC's `RETURNS TABLE` is `(chunk_id, document_id, document_title, chunk_index, content, page_from, page_to, similarity)`. Confirmed in `0001_init.sql` and in the generated types.
   - *What's unclear:* how to show `heading_path` without a migration, which CONTEXT forbids.
   - *Recommendation:* a **second, tenant-filtered read** in `lib/rag/retrieve/`: `select id, heading_path from chunks where tenant_id = … and id in (…)`, joined in TypeScript. One extra round trip on an operator-only page, no schema change, no risk to the RPC that Phase 4 depends on. Flag it for the planner as an explicit small task rather than letting it surface as a surprise mid-implementation. (Adding `heading_path` to the RPC would be a migration *and* would change `MatchChunksResult`, which Phase 4 also consumes — a worse trade for a debug page.)

3. **Does `RagErrorCode` need an `EMBEDDING` member?**
   - *What we know:* the existing codes are CONFIG / NOT_FOUND / VALIDATION / DUPLICATE / STORAGE / DATABASE / UNAUTHORIZED / EXTRACTION / CONFLICT. CONTEXT says "add an `EMBEDDING` code if the taxonomy needs it rather than inventing a second error type."
   - *Recommendation:* **Yes, add it, mapped to 502** (like `STORAGE` — a failing upstream dependency, not a bad document and not our fault). Reusing `EXTRACTION` (422) would tell the user their file is unreadable when OpenAI is down, and the retry button's copy would be wrong. Add `MESSAGES.embeddingFailed` in Bulgarian alongside it.

4. **Does `auto_explain.log_nested_statements` actually work for the `postgres` role on this Supabase plan?**
   - *What we know:* Supabase documents the recipe as the supported way to see plans inside functions.
   - *What's unclear:* whether the GUC is settable without a role-level grant on every plan tier.
   - *Recommendation:* have the user try example 6 in the SQL Editor **before** the D-24 human check is scheduled. If it is blocked, the fallback human check is to paste the body query from example 4 into the SQL Editor with `enable_seqscan = off` and read that plan — weaker, but it still audits what the script asserts.

5. **Supabase's inbound API body limit.**
   - *What we know:* nothing authoritative; Supabase does not document a Data API request-body maximum I could find.
   - *Recommendation:* moot if per-row UPDATE is used (Pitfall 11). Do not go looking for the edge.

---

## Sources

### Primary (HIGH confidence)
- **This repository, read directly (2026-08-11):** `supabase/migrations/0001_init.sql`, `lib/database.types.ts`, `lib/rag/{config,index,process,errors,messages,tenant}.ts`, `lib/rag/store/{chunks,documents,client}.ts`, `lib/rag/chunk/{index,types}.ts`, `lib/rag/text/tokens.ts`, `app/api/documents/[id]/process/route.ts`, `app/(dashboard)/documents/[id]/page.tsx`, `middleware.ts`, `scripts/{db-verify,smoke-process}.mjs`, `package.json`, `.env.example`
- [OpenAI API Reference — Create embeddings](https://platform.openai.com/docs/api-reference/embeddings/create) — 8192 tokens/input, 2048 inputs/request, 300,000 tokens/request, `dimensions`, `index` field
- [OpenAI — Vector embeddings guide](https://developers.openai.com/api/docs/guides/embeddings) — L2 normalization, `dimensions` semantics, pricing ($0.02/M small, $0.13/M large)
- [openai-node README](https://github.com/openai/openai-node) — `maxRetries` default 2, retried statuses (408/409/429/≥500 + connection), `Retry-After`, 10-min default timeout, typed errors
- `npm view openai version time.modified` (2026-08-11) — 7.4.0, published 2026-08-03
- [Supabase — Running EXPLAIN ANALYZE on functions](https://supabase.com/docs/guides/troubleshooting/running-explain-analyze-on-functions) — the `auto_explain` + `log_nested_statements` recipe
- [Supabase — Vector columns](https://supabase.com/docs/guides/ai/vector-columns) — PostgREST cannot express pgvector operators; RPC is mandatory
- [pgvector#727](https://github.com/pgvector/pgvector/issues/727), [#584](https://github.com/pgvector/pgvector/issues/584), [#835](https://github.com/pgvector/pgvector/issues/835) — small-table Seq Scan is correct; `enable_seqscan = off` as the diagnostic; ORDER BY + LIMIT requirement
- [PostgREST#4046](https://github.com/PostgREST/postgrest/issues/4046) — bulk upsert fails on NOT NULL columns without defaults
- [pgvector-node](https://github.com/pgvector/pgvector-node) — `toSql()` produces the `'[1,2,3]'` literal, i.e. `JSON.stringify`
- [PostgreSQL hackers — documenting SQL function inlining](https://www.postgresql.org/message-id/258f84d5-57c6-454a-a22b-6242871216ec@illuminatedcomputing.com) — a `SET` clause (`proconfig`) prevents inlining
- [OpenAI — New embedding models and API updates](https://openai.com/index/new-embedding-models-and-api-updates/) — MIRACL 31.4 → 44.0 → 54.9; Matryoshka
- Project research already in the repo: `.planning/research/PITFALLS.md` §§1, 2, 4–7, 14, 15; `.planning/research/ARCHITECTURE.md` §"The similarity-search RPC", Anti-Patterns 6–7

### Secondary (MEDIUM confidence)
- [OpenAI community — Reduced cosine similarity with text-embedding-3-small vs ada-002](https://community.openai.com/t/reduced-cosine-of-similarity-relevance-scores-with-text-embedding-3-small-vs-text-embedding-ada-002/873048) and [Why are similarity scores lower with text-embedding-3-small?](https://community.openai.com/t/why-are-similarity-scores-lower-with-text-embedding-3-small/1377685) — v3 ~0.43 avg vs ada-002 ~0.85; ~0.45 as a general threshold. Two independent sources agreeing; not OpenAI-published
- [S. Anand — Embeddings similarity threshold](https://www.s-anand.net/blog/embeddings-similarity-threshold/) — corroborates the above with published measurements
- [OpenAI community — Rate limits for the v3 embedding models](https://community.openai.com/t/rate-limits-for-new-embedding-v3-models/618110) — Tier 1: 3,000 RPM / 1,000,000 TPM for `text-embedding-3-small`
- [MMTEB (arXiv 2502.13595)](https://arxiv.org/abs/2502.13595) — 500+ tasks, 250+ languages; includes Bulgarian tasks. Did **not** yield an OpenAI Bulgarian retrieval number
- [RAG evaluation metrics guide, 2026](https://slavadubrov.github.io/blog/2026/05/10/rag-evaluation-metrics/) — recall@k definition; **"chunk IDs are index implementation details — re-chunking invalidates them"**, which is Pitfall 8

### Tertiary (LOW confidence — flagged, not relied on)
- General "best embedding model 2026" roundups — used only to confirm that no Bulgarian-specific figure is circulating
- Supabase/Kong request-body-limit discussions — inconclusive; see Open Question 5

---

## Metadata

**Confidence breakdown:**

| Area | Level | Reason |
|------|-------|--------|
| Existing codebase inventory | **HIGH** | Every file read directly in this session |
| OpenAI API limits & SDK behaviour | **HIGH** | Official API reference + SDK README; version confirmed against the npm registry |
| Vector serialization (`JSON.stringify`) | **HIGH** | Settled by the repo's own generated types — it is a compile-time requirement, not a preference |
| EXPLAIN / index-proof methodology | **HIGH** | pgvector maintainer issues + PostgreSQL inlining semantics + Supabase's own troubleshooting doc, three independent sources agreeing |
| Write-path shape (per-row UPDATE) | **HIGH** | PostgREST issue #4046 + the NOT NULL columns in `0001_init.sql` |
| Eval-fixture key (`content_hash`) | **HIGH** | Follows from `replaceChunks`'s delete-and-reinsert, read directly |
| Similarity ranges / threshold prior | **MEDIUM** | Community measurement, two agreeing sources, no OpenAI-published figure |
| `set local` across postgres-meta calls | **MEDIUM** | Reasoned from `max: 1` pooling; verify empirically on first run |
| PostgREST error code for the missing-tenant call | **MEDIUM-HIGH** | `PGRST202` is the documented no-overload code; not tested against this project |
| **Bulgarian retrieval quality** | **LOW — no evidence found** | MIRACL excludes Bulgarian; no OpenAI score on any Bulgarian MMTEB retrieval subset located. **This is the honest answer, and it is why the phase is a measurement** |
| Supabase inbound body limit | **LOW** | Not documented; routed around rather than resolved |

**Research date:** 2026-08-11
**Valid until:** ~2026-09-10 for the API limits and pgvector behaviour (stable). The `openai` version should be re-checked if the phase slips more than a few weeks — the SDK ships frequently.

*Phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate*
</content>
</invoke>

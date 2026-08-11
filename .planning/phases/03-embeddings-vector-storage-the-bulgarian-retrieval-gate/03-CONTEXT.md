# Phase 3: Embeddings, Vector Storage & the Bulgarian Retrieval Gate - Context

**Gathered:** 2026-08-11
**Status:** Ready for planning

<domain>
## Phase Boundary

Chunks written by Phase 2 (currently `embedding = NULL`) become 1536-dimension vectors from OpenAI
`text-embedding-3-small`, are searchable through the existing `match_chunks` RPC, and retrieval
quality — Bulgarian above all — is **measured** against a written evaluation set before the phase
closes. **No LLM anywhere in the loop**: Claude does not enter the product until Phase 4, so a bad
answer in Phase 4 is unambiguously a generation problem and not a retrieval one.

**In scope:** the embedding call and its batching/failure policy, writing vectors inline during
`/process`, a backfill script for chunks that are missing or stale, the `/search` retrieval debug
page, the relevance-threshold calibration, the ~20-question Bulgarian eval set and its runner,
cross-lingual measurement in both directions, and machine-verified proof of the HNSW index scan and
tenant isolation.

**Out of scope (other phases):** chat UI, streaming, prompt assembly, citations, the refusal
behaviour itself (Phase 4); hybrid search, query rewriting, RLS enforcement (Milestone 2).

**Starting state:** the schema is already complete from Phase 1 — `chunks.embedding
extensions.vector(1536)` (nullable), `embedding_model`, `embedding_dims`, the HNSW index with
`vector_cosine_ops`, and `match_chunks` (SECURITY INVOKER, defaultless `p_tenant_id`,
`set hnsw.ef_search = 100`, `search_path = public, extensions`). **Phase 3 is expected to add NO
migration.** If a plan wants one, that is the signal to re-read `supabase/migrations/0001_init.sql`
first. Phase 2 left real chunks in the database with `NULL` embeddings; those are the backfill
script's first job.

</domain>

<decisions>
## Implementation Decisions

### Embedding placement and lifecycle

- **D-01:** Embedding runs **inline inside `POST /api/documents/{id}/process`**. `processDocument`
  gains one step after `replaceChunks` and before `markReady`: embed every chunk, write the vectors,
  then mark ready. There is no second endpoint and no second fire-and-forget call from the browser.
  `maxDuration = 300` already covers it — a 30-page document is a handful of batched HTTP calls.
- **D-02:** A **separate backfill script** (`npm run embed:backfill`) exists alongside it. Its query
  predicate is `embedding is null OR embedding_model <> EMBEDDING_MODEL OR embedding_dims <>
  EMBEDDING_DIMS`, scoped to the tenant. It serves three jobs at once: filling the chunks Phase 2
  already wrote, resuming after an interrupted run, and — critically — **it is the pre-built escape
  hatch for the exit gate.** If recall@5 falls short, swapping `EMBEDDING_MODEL` in `config.ts` and
  re-running this script is the entire migration path.
- **D-03:** **A partial embedding failure fails the whole document.** Any throw during embedding
  propagates to the existing `catch` in `process.ts`: `markFailed` with a Bulgarian message, red
  pill, „Опитай пак" button. This preserves one simple invariant — **`status = 'ready'` means every
  chunk of that document carries a current-model vector.** The rejected alternative (`ready` with
  some `NULL` vectors) is silent by construction, because `match_chunks` already filters
  `c.embedding is not null` and would simply skip the missing content with no signal anywhere.
- **D-04:** **The inline path always recomputes every vector.** No per-chunk embedding cache lives in
  `/process` — `replaceChunks` deletes and re-inserts, so a cache would have to survive an id change,
  and a mis-keyed cache pairs a foreign vector with correct text, which reads exactly like a bad
  embedding model during the gate. The economics do not justify the risk: 55 chunks ≈ 25k tokens ≈
  $0.0005 per full re-embed. **Skip logic exists only in the backfill script (D-02), where it is the
  query predicate rather than a cache.**

### What gets embedded

- **D-05:** The embedded text is **`heading_path` + blank line + `content`**, not `content` alone.
  Research calls prepending the heading "the single cheapest retrieval-quality win in the whole
  pipeline", and it fixes the concrete failure where a chunk mid-section reads „срокът е 14 дни"
  without the word „връщане" appearing anywhere in it. When `heading_path` is null (TXT/MD and
  headingless stretches) the bare content is sent.
- **D-06:** **`chunks.content` is never modified.** Only the string handed to OpenAI differs. Phase 4
  quotes `content` verbatim in citations, so the user never sees a synthetic heading prefix in a
  quoted snippet.
- **D-07:** **The query is embedded without any heading** and must pass through the *same*
  `normalizeExtractedText` the corpus went through (already exported from the `lib/rag` barrel for
  exactly this reason). Corpus and query must live in one representation or a curly quote or a
  soft hyphen silently moves them apart.
- **D-08:** **Assert the per-input token budget before sending.** `text-embedding-3-small` hard-caps
  at 8192 tokens per input; the assertion fires at a named constant below that and fails loudly
  rather than letting the API truncate silently. `CHUNK_MAX_TOKENS` is 800, so this can only trip if
  chunking regresses — which is precisely what makes it worth asserting.

### Retrieval surface

- **D-09:** The retrieval debug page is a **standalone `/search`**, behind the existing password gate,
  with **live controls**: a query box, a top-k slider, a minimum-similarity slider, and a
  document filter. It is not an extension of `/documents/[id]`, because the cross-lingual criterion
  requires searching the whole corpus (a Bulgarian question against an *English* document), which a
  single-document view cannot express.
- **D-10:** Each result shows **similarity score, document title, page range, `heading_path`, and the
  chunk text.** The score is what turns "Bulgarian feels worse" into "Bulgarian tops out at 0.42
  where English hits 0.71", which is the entire point of the phase.
- **D-11:** Adjustable knobs on this page do **not** violate the project's "no user-facing tuning
  knobs" boundary — that rule governs the customer-facing product. `/search` is an operator tool
  behind the shared password and is what the threshold calibration is performed with.
- **D-12:** Retrieval goes through `lib/rag/retrieve/`, calling `supabaseAdmin.rpc('match_chunks')`.
  Distance is never computed in TypeScript — the RPC already returns `1 - (embedding <=> q) as
  similarity`, so "higher is better" is decided in exactly one line of SQL. **Serialize the query
  vector as `JSON.stringify(embedding)` when crossing PostgREST**, for both inserts and the RPC
  parameter; a raw JS `number[]` arrives as a JSON array that Postgres will not implicitly cast to
  `vector`.
- **D-13:** Embedding status is surfaced **only on `/documents/[id]`**, as a line in the existing
  summary header: embedded count / total, `embedding_model`, `embedding_dims`. The document list and
  its `StatusPill` are untouched — D-03 makes "ready but unembedded" impossible for anything
  processed from now on, so a permanent UI state for a transient condition is not earned. This is
  exactly the extension Phase 2's D-23 reserved this page for.

### Relevance threshold

- **D-14:** **One threshold constant**, `MIN_SIMILARITY` in `lib/rag/config.ts`, set to the **lower**
  of the measured values. Per-language thresholds were considered and rejected: the correct floor
  depends on the *pair* (question language × document language), not on the question's language, and
  the cross-lingual pairs score lowest of all — so a per-question-language threshold would cut off
  the correct answer in precisely the case the phase exists to measure. Erring low means a weak
  chunk reaches Phase 4, where the prompt-level abstention instruction is the second net; erring
  high means an unearned refusal with no net at all.
- **D-15:** Calibration method: ~15 known-answerable and ~15 known-unanswerable questions, record
  top-1 similarity for each, pick the value that separates the two populations. Expect roughly
  0.25–0.40 and expect Bulgarian and English to differ. **All four language pairs (BG→BG, EN→EN,
  BG→EN, EN→BG) are measured and all four numbers are written down** — that recording is what closes
  Success Criterion 3 and LANG-03.
- **D-16:** **Phase 3 measures and locks the constant. Phase 4 builds the refusal gate.** The phase
  boundary exists so that calibration is never happening at the same time as the behaviour that
  consumes it.

### The evaluation gate

- **D-17:** The eval set is a **committed fixture** of ~20 `{question_bg, expected_chunk}` pairs plus
  a runner that reports **recall@5**. It is data in the repo, not a one-off session.
- **D-18:** **Authorship is a hybrid, with a hard anti-leakage rule.** The implementation reads the
  corpus, picks ~20 well-spread chunks and drafts a question for each — **forbidden from reusing the
  chunk's distinctive keywords**, and phrased the way a real client would ask ("ако клиент върне
  фактура, до кога?" rather than "какъв е срокът за връщане на стоки?"). The user then reviews and
  rewrites every question before a gate run counts. A question written from the chunk's own
  vocabulary measures string matching, produces recall ≈ 1.0, and makes the gate ceremonial.
- **D-19:** **Two measurement runs, not one.** (a) `prilojenie-6` — the already-processed 15-page
  Bulgarian contract, 55 chunks, human-verified Cyrillic — for the fast feedback loop while the code
  is being written. (b) A **real document from the target niche** that the user supplies, run before
  the phase closes. Two sets of ~20 questions. Whether the number holds across genres is itself
  evidence.
- **D-20:** **An English document of real size must enter the corpus.** `sample-en.md` yields exactly
  one chunk, and with one chunk the correct answer is always rank 1 — cross-lingual measurement
  against it would be meaningless. This is a prerequisite for Success Criterion 3, not an extra.
- **D-21:** **The gate is recall@5 ≥ 0.8.** Below it the phase does not close: `EMBEDDING_MODEL`
  becomes `text-embedding-3-large` requested at `dimensions: 1536`, the backfill script re-embeds the
  corpus, and the eval is re-run. **No schema change is involved** — same `vector(1536)` column, same
  HNSW index, same operator class. That is why the escape hatch is cheap.
- **D-22:** Results are written to a **committed markdown file in the phase directory**: recall@5 per
  run, the similarity distributions behind the threshold, and the four cross-lingual numbers. STATE.md
  records this as the project's central unknown; the answer must survive the session it was found in.

### Verification of the criteria that cannot be seen

- **D-23:** A **committed script** (`npm run retrieval:verify`, following the `scripts/db-verify.mjs
  --remote` pattern, no Docker required) proves the two invisible criteria: it runs `EXPLAIN ANALYZE`
  on the search with a real vector and **fails if the plan contains `Seq Scan`** rather than an HNSW
  index scan; it inserts a second tenant with a chunk, searches as tenant A, asserts the foreign
  chunk is absent, and cleans up after itself; and it calls the RPC without `p_tenant_id` and asserts
  it raises. This stays as the regression test for Milestone 2, when RLS arrives.
- **D-24:** **One human check at the end of the phase**: the user opens the Supabase SQL Editor and
  reads the `EXPLAIN ANALYZE` plan themselves, to confirm the script is asserting something real.
  Script is the truth; the human is the audit.
- **D-25:** The isolation test writes a second tenant and a foreign chunk into the **hosted** database
  (Docker is still unavailable, so there is no local Postgres). It must use a fixed, obviously-test
  tenant uuid and delete everything it created, including on failure.

### Prerequisite

- **D-26:** `OPENAI_API_KEY` must be added to `.env.example`, to the local `.env.local`, and to the
  Vercel project environment. It is server-only and must never appear under a `NEXT_PUBLIC_` name.
  This is the first phase in the project that spends money on an external API; the key is a hard
  blocker for every plan in it. The `openai` SDK declares `node >=22` — the repo's `engines` pin is
  already 22.x.

### Claude's Discretion

- Batch size per embedding request, and the retry/backoff policy on 429 and 5xx. (Batch: OpenAI
  accepts up to 2048 inputs and 300k tokens per request; the practical figure is far lower.)
- Whether to use the `openai` SDK or a plain `fetch` against the embeddings endpoint.
- Module layout under `lib/rag/embed/` and `lib/rag/retrieve/`, and what is re-exported through the
  `lib/rag` barrel.
- The exact Bulgarian wording of any new failure copy (following the D-17/D-18 shape from Phase 2).
- The eval runner's CLI shape and output format, and the exact anti-leakage instruction used to draft
  the questions.
- Slider ranges and defaults on `/search`.
- Whether embedding runs as one pass over all chunks or interleaves with the chunk insert.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Locked stack, platform limits and known-bad choices
- `CLAUDE.md` — locked decisions relevant here: OpenAI `text-embedding-3-small` at 1536 dims,
  `openai@7.4.0` (`node >=22`), the ban on computing distance outside SQL, `export const runtime =
  'nodejs'` on RAG routes, "all RAG logic in `lib/rag/`", `JSON.stringify` for vectors crossing
  PostgREST, HNSW parameters (`m=16`, `ef_construction=64`, `hnsw.ef_search=100`,
  `vector_cosine_ops`), and the explicit note that `text-embedding-3-large` can be requested at
  `dimensions: 1536` — the basis of D-21's escape hatch.

### Phase definition
- `.planning/ROADMAP.md` — Phase 3 section: the goal, the five success criteria, and the two EXIT
  GATES (recall@5 ≥ 0.8 on the Bulgarian eval set; cross-lingual measured in both directions and
  written down).
- `.planning/REQUIREMENTS.md` — EMB-01…EMB-07 and LANG-03, plus the Out of Scope table (note
  especially "user-facing tuning knobs" and "generic-AI fallback").

### Known failure modes — this phase has the highest density in the project
- `.planning/research/PITFALLS.md` §Pitfall 1 — Bulgarian embedding quality is an untested
  hypothesis (MIRACL excludes Bulgarian); the eval set and the `-large @ 1536` escape hatch.
- `.planning/research/PITFALLS.md` §Pitfall 5 — no relevance threshold means confident
  hallucination; the calibration method behind D-15. Gates 2 and 3 belong to Phase 4.
- `.planning/research/PITFALLS.md` §Pitfall 6 — operator/operator-class mismatch causing a silent
  sequential scan, the distance-vs-similarity sign trap, and filtered-HNSW returning fewer rows than
  `LIMIT`. This is what D-23 tests.
- `.planning/research/PITFALLS.md` §Pitfall 7 — `search_path = ''` breaks the `<=>` operator on
  Supabase. Already correct in `0001_init.sql`; do not "fix" the advisor warning.
- `.planning/research/PITFALLS.md` §Pitfall 14 — duplicate chunks poisoning retrieval, chunk
  hashing, batching, and delete-then-insert.
- `.planning/research/ARCHITECTURE.md` §"Ingest (write path)" and §"Query (read path)" — the
  intended stage order and the `retrieve/` boundary.
- `.planning/research/ARCHITECTURE.md` §Anti-Patterns 6 and 7 — embedding the query with different
  parameters than the corpus; selecting `embedding` back into the application.

### Existing code that constrains this phase
- `supabase/migrations/0001_init.sql` — every column and the RPC this phase needs already exist.
  **Read this before proposing any migration.** Note `chunks.embedding_model` /
  `embedding_dims` defaults, the `chunks_embedding_hnsw_idx` operator class, and that
  `match_chunks` already filters `d.status = 'ready'` and `c.embedding is not null`.
- `lib/rag/config.ts` — `EMBEDDING_MODEL` and `EMBEDDING_DIMS` are already declared and reserved for
  this phase. Every new number (batch size, token assertion, `MIN_SIMILARITY`, default top-k) belongs
  here; no call site may inline any of them.
- `lib/rag/process.ts` — the pipeline D-01 extends. Note that the claim sits *outside* the
  try/catch and why, and that the catch is what implements D-03.
- `lib/rag/store/chunks.ts` — `replaceChunks` already batches inserts specifically in anticipation of
  1536 floats per row, and reads its count back from the database rather than trusting the payload.
  `CHUNK_COLUMNS` deliberately excludes `embedding`; keep it that way.
- `lib/rag/store/documents.ts` — the store pattern: explicit column lists, `getTenantId()` resolved
  inside each function, `.eq('tenant_id', …)` on every query as the tenancy boundary.
- `lib/rag/index.ts` — the only import surface for route handlers; `normalizeExtractedText` is
  already exported here with a comment stating the query must use it.
- `lib/rag/text/tokens.ts` — the existing `cl100k_base` counter, for the D-08 assertion.
- `app/(dashboard)/documents/[id]/page.tsx` — the summary header D-13 extends.
- `scripts/db-verify.mjs` — the pattern D-23 follows: SQL assertions against the hosted project with
  no Docker.
- `scripts/smoke-process.mjs` — the end-to-end script shape; the natural place to observe embedding.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `RagError` + `toHttpStatus` — the failure path for D-03 already exists; add an `EMBEDDING` code if
  the taxonomy needs it rather than inventing a second error type.
- `getTenantId()` — every new read/write of `chunks` resolves tenancy the same way; no function in
  `store/` accepts a tenant argument.
- `normalizeExtractedText` — already exported from the barrel precisely so the query side can call it
  (D-07).
- `chunkStats` / the token counter — reused for the D-08 assertion.
- `replaceChunks`'s batching loop and read-back count — the model for writing 1536-float rows safely.
- `tests/ts-resolve.mjs` + `node --test` — lets embedding and retrieval modules be unit-tested against
  real `.ts` source.
- `scripts/db-verify.mjs --remote` — proven path for running SQL against the hosted project without
  Docker; D-23's script is its sibling.
- `/documents/[id]` summary header — built in Phase 2 with this extension explicitly anticipated
  (D-23 of Phase 2).

### Established Patterns
- Route handlers import **only** from the `lib/rag` barrel; client components import
  `@/lib/rag/config` directly and never the barrel (it re-exports `server-only` modules).
- `supabase-js` select column lists must be single unbroken string literals — concatenation collapses
  the row type to `GenericStringError`.
- `embedding` is never selected back into the application.
- All UI copy is Bulgarian.
- Every tunable number is a named constant in `config.ts`.
- Fire-and-forget `/process` from the browser + 2 s polling of `GET /api/documents` while anything is
  `uploaded` or `processing` — D-01 keeps this unchanged, since embedding happens inside the same
  request.

### Integration Points
- `lib/rag/embed/` — new module; the only place that talks to OpenAI.
- `lib/rag/retrieve/` — new module; the only place that calls `match_chunks`.
- `processDocument` — one new step between `replaceChunks` and `markReady`.
- `chunks.embedding` / `embedding_model` / `embedding_dims` — first writer in the project.
- `match_chunks` RPC — first caller in the project.
- `/search` — new page and its route handler.
- `.env.example`, `.env.local`, Vercel env — `OPENAI_API_KEY` (D-26).
- `package.json` — new `openai` dependency, plus `embed:backfill`, `retrieval:verify` and the eval
  runner scripts.

</code_context>

<specifics>
## Specific Ideas

- The exit gate is a **measurement, not a test suite**. Its output is a number written into a
  committed file, and the phase closes on that number, not on green tests.
- The anti-leakage rule (D-18) is the difference between a gate and a ceremony. A question that
  reuses the chunk's vocabulary yields recall ≈ 1.0 and proves only that string matching works. The
  target phrasing is how an accountant would actually ask, in words the document does not use.
- Prefer to discover the *shape* of the answer early: run the fast loop on `prilojenie-6` while the
  code is still being written, so a catastrophic Bulgarian result surfaces on day one rather than at
  the gate.
- `match_chunks` already filters `c.embedding is not null`, which is exactly why a partially embedded
  document is a **silent** failure — the search skips the missing content with no error. D-03 exists
  because of that line.
- With a single tenant and a small corpus, the HNSW index is functionally decorative — a sequential
  scan is exact and fast. That is precisely why D-23's `EXPLAIN ANALYZE` assertion matters now: a
  dead index is invisible at 55 chunks and expensive to discover later.

</specifics>

<deferred>
## Deferred Ideas

- **Per-language relevance thresholds** — considered and rejected in D-14. Revisit only if the four
  recorded language-pair numbers turn out to be so far apart that one floor cannot serve them.
- **An embedding indicator in the document list** — considered and rejected in D-13, because D-03
  makes the condition it would display impossible. Revisit if the "ready but unembedded" state ever
  becomes legitimately reachable.
- **A per-chunk embedding cache on the inline path** — considered and rejected in D-04 on
  risk-versus-value grounds; the skip logic lives in the backfill script instead.
- **Hybrid search (vector + full-text)** — QUAL-02, Milestone 2. A quality upgrade, and one of the
  first things to try if the gate is passed but marginally.
- **Multi-turn query rewriting** — QUAL-01, Milestone 2. Phase 4 passes conversation to generation
  while retrieval keeps using the raw question.
- **`hnsw.iterative_scan = 'relaxed_order'` and per-tenant partial indexes** — Milestone 2 concerns.
  With one tenant, post-filtering cannot starve the result set; note it so the future reader knows it
  was considered.
- **`halfvec` / 3072 dimensions** — unnecessary. `text-embedding-3-large` at `dimensions: 1536` is
  the escape hatch and requires no schema change at all.
- **The refusal behaviour itself** (not calling Claude when nothing passes the floor) — Phase 4,
  CHAT-04. Phase 3 produces only the number it will use.

</deferred>

---

*Phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate*
*Context gathered: 2026-08-11*

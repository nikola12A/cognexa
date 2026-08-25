# Project Research Summary

**Project:** Cognexa — Milestone 1 (document-RAG MVP, Bulgarian + English)
**Domain:** Multilingual document-RAG SaaS on Next.js/Vercel + Supabase (Postgres/pgvector/Storage) + Claude Sonnet 5 + OpenAI embeddings
**Researched:** 2026-08-07
**Confidence:** MEDIUM-HIGH overall (HIGH on stack/architecture/platform mechanics; LOW on Bulgarian retrieval quality — the project's central unknown)

Detail lives in [STACK.md](./STACK.md), [FEATURES.md](./FEATURES.md), [ARCHITECTURE.md](./ARCHITECTURE.md), [PITFALLS.md](./PITFALLS.md). This file is the decision layer on top of them.

---

## Executive Summary

Cognexa Milestone 1 is a well-trodden system type — an ingest pipeline (file → text → token-sized chunks → embeddings → pgvector) and a query pipeline (question → embedding → top-k → prompt → streamed cited answer) that meet **only at the database**. All four researchers converged on the same shape, the same library set, and the same build order, which is why stack and architecture confidence is HIGH. The correct posture is therefore *not* to spend planning effort on the pipeline shape, which is settled, but on the four things that are genuinely uncertain or genuinely irreversible: **Bulgarian retrieval quality, chunk metadata (page numbers, heading path, token counts), tenancy plumbing, and the grounded-refusal gate.** Everything else is mechanical.

The single highest-risk finding is that **nothing in this project has been validated for Bulgarian.** `text-embedding-3-small` has no published Bulgarian benchmark (MIRACL, the benchmark used to justify multilingual competence, does not contain Bulgarian). Bulgarian tokenizes at ~2.2 chars/token under `cl100k_base` versus ~5.7 for English, so any chunker calibrated in characters silently produces coarser Bulgarian chunks. PDFs authored by Bulgarian office tools carry a real risk of `ToUnicode` CMap corruption and Latin/Cyrillic homoglyph mixing, both of which extract "successfully" into garbage that embeds into noise. None of these fail loudly. A Bulgarian demo can therefore look like it works right up to the moment a prospect notices the answer is wrong. The mitigation is not more research — it is an **empirical Bulgarian eval set built as the exit gate of the embedding phase**, plus schema affordances (`token_count`, `embedding_model`, `embedding_dims`, `page_from/page_to`, `content_hash`) that make a model or chunking change a one-hour re-embed instead of an archaeology project.

The second class of finding is a set of **corrections to assumptions recorded in PROJECT.md** (next section). Two of them materially loosen constraints (duration is 300s, not 60s; the embedding-model rationale is not actually binding), and two tighten them (the real upload constraint is the 4.5 MB body cap, and the requirement list under-specifies the language matrix). Alongside these, FEATURES research identified five LOW-complexity table-stakes features absent from the M1 requirement list — grounded refusal, document delete with cascade, in-session conversation history, citation snippets, and explicit unextractable-file failure — that together are roughly one phase of work and are the difference between a demo that closes and one that doesn't.

---

## Corrections to project assumptions

These contradict what is currently written in PROJECT.md. Each was found independently by two or more researchers. **Requirements definition should resolve these before the roadmap is drawn.**

### C1. Vercel duration is 300s, not ~60s — but only if you set `maxDuration` explicitly
**PROJECT.md says:** *"Platform — Vercel serverless limits: request duration caps (~60s) bound inline processing."*
**Reality:** With Fluid Compute (default-on for new projects), Vercel Functions default to **300s on Hobby and Pro** (Pro max 800s). Confirmed independently by STACK, ARCHITECTURE, and PITFALLS against Vercel's own limits documentation.
**Caveat that matters:** the Next.js route default is *not* the plan maximum. You must write `export const maxDuration = 300` in the processing route or you get the lower default.
**Impact:** materially de-risks the "inline processing, no job queue" decision — ~5 minutes of headroom for a 30-page document, not 60 seconds. Update the constraint text; do not change the decision.

### C2. The real upload constraint is the 4.5 MB request body cap, and it is not configurable
**Not currently in PROJECT.md at all.** Vercel Functions reject request bodies over **4.5 MB** with `413 FUNCTION_PAYLOAD_TOO_LARGE`. This is infrastructure-level and cannot be raised in `vercel.json`. A 30-page PDF with images exceeds it.
**Consequence:** proxying the upload through a route handler is an architecture that works on a 3-page test PDF and **fails during the demo**. The only correct design is: server mints a signed upload URL → **browser PUTs bytes directly to Supabase Storage** → browser POSTs the document id to a separate process route. This is a Phase 1 structural decision, not an optimisation.
**Add to Constraints in PROJECT.md**, replacing the duration line as the binding platform limit.

### C3. The stated rationale for `text-embedding-3-small` is not binding — treat it as a Phase 3 exit-gate decision
**PROJECT.md says:** *"1536 dimensions stay under the pgvector HNSW dimension limit (2000), unlike the 3072-dim text-embedding-3-large."*
**Reality:** the dimension constraint has two clean escape hatches. (a) OpenAI's `dimensions` API parameter returns `text-embedding-3-large` at **1536 dims natively, server-side normalized** — plain `vector(1536)`, same index, same operator, zero schema change. (b) `halfvec` (pgvector >= 0.7, available on Supabase) indexes up to **4000 dims**, so 3072 would fit anyway.
**The quality gap is large but unproven for Bulgarian:** MIRACL scores `-small` at 44.0 and `-large` at 54.9 — ~11 points. **Bulgarian is not one of MIRACL's 18 languages**, so there is *no direct evidence either way*.
**Prescription — and this is deliberate:** **do not change the locked stack now.** Instead build three cheap affordances in Phase 1/3 that make the swap a one-hour operation if the eval demands it:
1. `EMBEDDING_MODEL` and `EMBEDDING_DIMS` as single exported constants in `lib/rag/config.ts`, used by both `embedTexts` and `embedQuery`. Never inline at a call site.
2. `chunks.embedding_model` and `chunks.embedding_dims` columns from the **first** migration, so stale vectors are identifiable. Mixed-model vectors in one index produce silently garbage similarity.
3. A `reprocessDocument(id)` path (delete-then-insert chunks) so re-embedding the corpus is a loop, not a migration.

**Decision rule:** if Bulgarian recall@5 on the eval set is **< 0.8**, switch to `text-embedding-3-large` with `dimensions: 1536`. Cost goes from ~$0.02 to ~$0.13 per million tokens — trivial. Never truncate a `-large` embedding client-side without L2-renormalizing; use the API parameter.

### C4. Chunk by TOKENS, never characters
Measured directly with `js-tiktoken` / `cl100k_base`: **Bulgarian 2.19 chars/token vs English 5.67** — Cyrillic costs ~2.6x more tokens per character. A splitter configured at "1000 characters" produces ~180-token English chunks and ~460-token Bulgarian chunks from the same config. Bulgarian retrieval silently becomes coarser and less precise — the exact inverse of what this product needs.
**Prescription:** `CHUNK_TOKENS = 400`, `OVERLAP_TOKENS = 60` (~15%), measured with `js-tiktoken` (pure JS, not the WASM `tiktoken`). Instantiate the encoder once at module scope. Persist `token_count` per chunk and compare BG vs EN histograms — divergent histograms prove a character-based path survived somewhere. Assert `token_count <= 8000` before embedding (hard API cap is 8192/input).
**Separator ladder:** paragraph, then line, then sentence, then space, then hard cut. Bulgarian sentence splitting on a bare full stop breaks on abbreviations and decimals — use `Intl.Segmenter('bg', {granularity:'sentence'})` (Node 18+) rather than a regex.
**Cheapest quality win in the pipeline:** prepend the heading path / document title + page to each chunk's *embedded* text while storing raw text separately for display.

### C5. The language matrix has four cells, not two
**PROJECT.md requirements name only** BG to BG and EN to EN. A real demo produces **BG question against an EN document** (bilingual prospect, English policy PDF) and the reverse. Cross-lingual retrieval tests the embedding model's *shared* multilingual space — a strictly harder property than per-language quality, unverified for BG/EN, and the most likely thing to be quietly bad with `-small`. Published research consistently finds a cross-lingual retrieval penalty.
**Prescription:** add both cross-lingual cases as explicit Milestone 1 requirements. Measure the retrieval half in Phase 3 (scratch search page, no LLM in the loop); verify the answer-language half in Phase 4. If cross-lingual retrieval fails, the fallback — translating the query into the document language before embedding — is confined to `retrieve/index.ts`. Separately, the answer language must follow the **question**, not the retrieved context: an unconditional system-prompt instruction placed late in the prompt, with quoted evidence left in its original language.

### C6. `SECURITY INVOKER` on the vector-search RPC is what makes the Milestone 2 RLS retrofit real
`SECURITY DEFINER` functions **bypass RLS on the tables they read**. Most pgvector tutorials use definer for convenience. If `match_chunks` is written as definer, Milestone 2's RLS policies will appear installed and enforce **nothing** on the hottest and most sensitive query in the product — a silent cross-tenant leak with no failing test.
**Prescription, all four items:**
- `security invoker` on `match_chunks`.
- `set search_path = public, extensions` — **not** an empty search_path. Supabase's Security Advisor recommends the empty form, and applying it breaks the `<=>` operator at runtime (`operator does not exist: vector <=> vector`) because pgvector lives in the `extensions` schema. Set it correctly in the original migration so nobody is ever tempted to "fix" the advisor warning.
- `p_tenant_id uuid` as the **first parameter with no default**, so Postgres errors on a forgetful caller rather than silently returning everything.
- Write the tenant-isolation test in Milestone 1 *with one tenant*: insert a second tenant's chunk via SQL, run the RPC as tenant A, assert it is never returned. ~2 hours now versus a full-codebase audit under live-customer pressure later.

Also: `tenant_id` denormalised onto `chunks` (not joined through `documents`) so the M2 policy is a column compare, not a correlated subquery evaluated per candidate row of a vector scan. And `getTenantId()` in exactly one file (`lib/rag/tenant.ts`) — make it async in M1 even though it need not be, so the M2 change is not viral.

### C7. Table-stakes features missing from the M1 requirement list

All five are **LOW complexity**, are absent from PROJECT.md's Active requirements, and are individually demo-fatal. Together with the supporting items below they are roughly one phase of work.

**G1 — Grounded refusal (similarity floor + zero-results branch + abstention instruction).**
`ORDER BY ... LIMIT 5` **always returns 5 rows**; there is no empty result. Ask about pricing when no price list is loaded and the system retrieves the 5 least-dissimilar chunks, and Claude synthesizes a confident, correctly-cited, wrong answer. The citations create the trust that makes the wrong answer believable. Three independent gates, all of them: (1) `p_min_similarity` in the RPC, calibrated empirically on ~15 answerable and ~15 unanswerable questions **per language** (typically lands 0.25–0.40, but measure — it will differ BG vs EN); (2) if 0 rows, **do not call Claude at all** — return a fixed bilingual refusal string; (3) an explicit abstention clause in the system prompt for weak-but-above-threshold chunks.

**G2 — Document delete with cascade (chunks + Storage object).**
You demo to prospect A, then prospect B, on one single-tenant deployment. Without delete the corpora merge and the bot cites a stranger's handbook. It is also the GDPR answer. `ON DELETE CASCADE` covers chunks; **Storage objects are not cascaded** — the app must remove the object first, then the row.

**G3 — In-session conversation history passed to Claude.**
PROJECT.md marks multi-turn OUT. The reasoning is correct *about query rewriting* but drawn too wide: question two in a live demo is almost always a follow-up. The cheap fix is **not** query rewriting — keep messages in React state and send the full message array in the generation call while retrieval still uses the raw question. LOW cost, purely additive, lives in the generation call and not in retrieval. True query rewriting stays OUT.

**G4 — Citation renders the retrieved snippet, not just a filename.**
A bare filename is unfalsifiable and therefore unpersuasive. The demo moment that lands is the prospect reading their own sentence back. Page number strongly recommended — but **page attribution must be captured during extraction** (`mergePages: false` in unpdf), before text is concatenated. Retrofitting page numbers means re-extracting and re-embedding every document. **Decide before the extraction phase is built.**

**G5 — Explicit unextractable-file failure.**
Prospect drops in a scanned contract mid-demo. Assert `extractedText.trim().length > 100` plus a Cyrillic/Latin character-ratio mojibake check; on failure set status `failed` with a readable reason ("No text layer found — this PDF may be a scan"). A document reaching `ready` with zero chunks is an unexplainable broken product; a precise message is a *convertible* demo moment.

**Also P1 in FEATURES, cheap, and worth folding into the requirement list:** answer language matches question language (G6); document list UI with status and chunk count (G7); upload validation with type allowlist, size/page cap and a step indicator (G8); a "searching your documents" indicator before first token (G9); a **golden question set of 15–25 BG/EN/off-corpus questions run before every demo** (G11 — the actual insurance policy, and the only way to detect Bulgarian weakness before a prospect does); a shared-password middleware gate (G12 — not auth, ~20 lines, kept strictly out of `lib/rag/` so it can be deleted wholesale in M2).

**P2 / cheap insurance:** populate a `tsvector` column (`simple` config — Supabase managed Postgres cannot install a Bulgarian ispell dictionary) at chunk-insert time even without wiring hybrid search. Costs almost nothing now; removes a full re-index later. Starter-question chips (G10) and copy-to-clipboard (G13) are P2 polish. DOCX is the highest objection-removal-per-hour stretch item.

---

## Key Findings

### Recommended Stack

The stack is settled and mostly locked. The open decisions all resolved toward **owning small pieces rather than adopting frameworks**: no LangChain (a 7.6 MB `@langchain/core` peer dependency to obtain ~120 lines of splitter you must re-tune for Bulgarian anyway), no LlamaIndex (would own the pipeline, contradicting the `lib/rag/` constraint), no ORM (`supabase gen types` plus a raw-SQL RPC already covers it). The one framework adopted — Vercel AI SDK v7 — is adopted precisely because the alternative is hand-writing SSE framing, incremental client parsing, abort handling, and a bespoke citation side-channel.

**Core technologies:**
- **Next.js 16.3 / React >=19.2.1 / Tailwind 4** — locked. Node runtime everywhere; **no Edge routes** (openai@7 needs node>=22, unpdf wants Buffer, and Edge's 25s first-byte rule adds risk for zero gain since Claude TTFT dominates).
- **`unpdf` 1.8** — PDF to text. 2.1 MB, **zero runtime deps**, serverless PDF.js build. Rejected: `pdf-parse` v2 (21 MB, pulls the native `@napi-rs/canvas`), `pdfjs-dist` (34.5 MB, DOM globals, `DOMMatrix is not defined`). Use `mergePages: false` to preserve page numbers for citations.
- **`js-tiktoken` + a hand-rolled recursive splitter** in `lib/rag/chunk.ts` — token-sized, per C4. Pure JS, no WASM cold-start.
- **Vercel AI SDK v7** (`ai`, `@ai-sdk/anthropic`, `@ai-sdk/react`) — streaming plus typed data parts, which is the clean channel for citations. Set `providerOptions.anthropic.effort: 'low'` explicitly — Claude Sonnet 5 defaults effort to high, and for grounded extractive Q&A high effort buys little accuracy while costing exactly the time-to-first-token that makes a demo feel alive.
- **`@supabase/supabase-js` 2.x with the service-role key, server-only** — do **not** add `@supabase/ssr` in M1. It exists to sync auth cookies and it actively *overrides* the service role. Add it in M2. `import 'server-only'` in the admin client turns a key leak into a build error; the service key must never live under a `NEXT_PUBLIC_` name. Because service role bypasses RLS, every query in `lib/rag/` must filter `tenant_id` in application code — there is no database safety net until M2.
- **pgvector HNSW, `vector_cosine_ops` with `<=>`, `m=16 ef_construction=64` (defaults, correct at this scale), `hnsw.ef_search = 100` pinned as a function attribute.** The `ef_search` default of 40 is tuned for speed, not recall — leaving it is a *quality* trap that gets misattributed to the embedding model. Never compute distance in TypeScript; return `1 - (embedding <=> q) AS similarity` from SQL so the sign convention is decided once, in one line.
- **Supabase CLI migrations committed to git.** Never author schema in the dashboard. `supabase db reset` replaying from zero is the actual test that migrations are sound.

### Architecture Approach

Two pipelines whose *only* contract is the database. `lib/rag/` is **verb-shaped** (`extract/`, `chunk/`, `embed/`, `retrieve/`, `prompt/`, `citations/`, `store/`, `pipeline/`) because pipeline stages are the natural seams — each has one input type, one output type, and no knowledge of its neighbours. `store/` is the only folder importing the Supabase client, which is what makes extract/chunk/embed/prompt unit-testable with no database and no network. `pipeline/ingest.ts` is the only file that knows stage order and the only file that writes `status`, so a future worker inherits it verbatim and the route handler shrinks to an enqueue.

**Major components:**
1. **Ingest pipeline** (extract, chunk, embed, store — orchestrated by `pipeline/ingest.ts`) — slow, failure-prone, resumable via a `status` state machine with a conditional `claimForProcessing` so a double-click cannot start two runs.
2. **Query pipeline** (retrieve, prompt, answer) — latency-critical, does zero heavy CPU work, never re-reads a file from Storage.
3. **`match_chunks` RPC** — the only place pgvector operators appear. PostgREST cannot express `<=>`, so retrieval must go through `.rpc()`.
4. **Two Milestone-2 seams:** `lib/rag/tenant.ts` (env var to JWT claim, ~6 lines) and `lib/rag/store/client.ts` (service-role to SSR anon client, ~8 lines). The entire M2 database migration is policies only — no ALTER TABLE, no column added, no function signature changed — *provided* the C6 disciplines hold.
5. **Prompt as ordered segments, never a template literal** — a `PromptEnvelope` carrying segments, messages, citations and a single `render()`, in the reserved System / Company / RAG Context / Tools / Output order. When `lib/ai/` is eventually built it takes ownership of the segment order and the join, and `lib/rag/` demotes to contributing exactly one segment (`formatContextBlock()`). A single template string today makes that lift a rewrite instead of a move — precisely what the modularity constraint exists to prevent.
6. **Citations carry `chunks.id` end-to-end, but the model only ever sees ordinals.** Models transpose uuids, and a mangled uuid is an unresolvable citation. Write source parts **before** merging the model stream. Validate every emitted marker against the retrieved set; an out-of-range marker renders as literal text, never as a link.

**Storage layout is non-negotiable:** private bucket, path `{tenant_id}/{document_id}/{slug}.{ext}`. Tenant id as **segment 1**, because the canonical Supabase multi-tenant policy is `(storage.foldername(name))[1] = <tenant>::text`. Getting the order wrong makes the M2 Storage policies impossible without migrating every object.

### Critical Pitfalls (top 5)

1. **`text-embedding-3-small` unproven for Bulgarian (SILENT).** No benchmark exists. Mitigation: a 20-question BG eval set of `{question_bg, expected_chunk_id}` pairs, recall@5 >= 0.8, as the **hard exit gate on the embedding phase**, plus the three swap affordances in C3.
2. **No relevance threshold and no abstention path (DEMO-BREAKING).** Vector search never returns empty. Mitigation: the three independent gates in G1, plus a mandatory pre-demo smoke test with a known-unanswerable question **in both languages**. A hallucinated answer in a live meeting is **unrecoverable** — prevention only.
3. **Cyrillic mojibake and lost chunk structure (SILENT).** Broken ToUnicode CMaps in Bulgarian-authored PDFs, Latin/Cyrillic homoglyph mixing (visually identical letters that tokenize completely differently), NFC/NFD divergence, soft hyphens at line breaks. Mitigation: `text.normalize('NFC')` unconditionally on **both** document text and the user query, from the *same* function; strip zero-width characters and soft hyphens; a character-range sanity gate that marks bad PDFs `failed`; and during development, **log a 20-character sample per document and read it** — mojibake is instantly obvious to a human and invisible to code.
4. **The tenancy/RLS trap (SILENT now, CATASTROPHIC at M2).** See C6 in full. The recovery cost if discovered at M2 is HIGH: audit every query across a 3x larger codebase, under time pressure, with a live customer. The prevention costs ~2 hours now.
5. **PDF extraction that works locally and 500s on Vercel (DEMO-BREAKING).** `DOMMatrix is not defined`, missing test fixtures at import time, `Cannot find module 'canvas'`. Mitigation: `unpdf` plus `runtime = 'nodejs'`, and — the real mitigation — **deploy a Vercel preview and process a real Bulgarian PDF as the extraction phase exit criterion.** The cheapest de-risking action in the entire project.

**Runners-up worth carrying into planning:** streaming that buffers (return the `Response` immediately with a `ReadableStream`; TTFT under 2s measured **on the deployed URL**, not in `next dev`); prompt injection from uploaded documents (delimit retrieved content in a `<document_excerpts>` block labelled as untrusted data — cheap now, expensive to retrofit when M3 agents arrive); re-embedding duplicates poisoning retrieval during the exact iteration loop you will live in (`content_hash` plus a unique constraint on `(tenant_id, content_hash)`, delete-then-insert on reprocess); per-chunk round trips (one batched embedding call and one array `insert()` — 150 sequential PostgREST calls is 12 seconds of pure latency for nothing).

---

## Implications for Roadmap

Four phases. This order is not arbitrary: **each phase output is the next phase input, and each phase failure mode is isolated.** Building chat against fake retrieval merges "is retrieval working" and "is generation working" into one unanswerable question — for a solo builder with nobody to bisect a regression, that merge is the expensive mistake.

### Phase 1: Foundation, upload, and the full schema

**Rationale:** The two decisions here are structural and expensive to reverse — the direct-to-Storage upload flow (C2) and the tenant-first Storage path. Apply **the entire `0001_init.sql`** now (tenants, documents, chunks, HNSW index, `match_chunks`, seeded tenant): HNSW builds fine on an empty table, and four migrations cost more than one. No AI is involved, so nothing here can be blamed on model behaviour later.
**Delivers:** Next.js app deployed on Vercel; full schema applied; private `documents` bucket; seeded tenant plus `DEFAULT_TENANT_ID`; signed-URL upload flow; document list with status pill; **delete (G2)**; upload validation with type allowlist and size/page cap (G8); password gate (G12).
**Modules:** `tenant.ts`, `store/client.ts`, `store/documents.ts`, `store/storage.ts`, `errors.ts`, `config.ts`.
**Addresses:** G2, G7, G8, G12.
**Avoids:** the 4.5 MB body cap (C2); tenancy plumbing debt (C6); duplicate chunks via the `content_hash` unique constraint; public-bucket exposure.
**Exit test:** a **larger than 4.5 MB** PDF uploads successfully (this is what proves direct-to-Storage rather than function proxying); the object exists at `{tenant}/{doc}/{file}`; `select tenant_id from documents` is non-null; delete removes both the row and the Storage object.

### Phase 2: Extraction and chunking

**Rationale:** The phase most likely to *appear* complete while being broken — both major failure modes are silent (mojibake, bad chunk boundaries) and one is environment-specific (Vercel PDF libraries). It is also where the **irreversible metadata decisions** are made: page attribution and heading path must be captured here, or retrofitting means re-extracting and re-embedding every document.
**Delivers:** `POST /api/documents/[id]/process` running extract, chunk and insert with `embedding = null`; status transitions; a debug view listing chunks per document; **G5 failure messaging**; NFC plus whitespace plus mojibake gate; token-sized recursive chunking with heading/title prefix on the embedded text.
**Uses:** `unpdf` with `mergePages: false`, `js-tiktoken` with `cl100k_base`, `Intl.Segmenter('bg')`.
**Implements:** `extract/`, `chunk/`, `store/chunks.ts`, `pipeline/ingest.ts`.
**Avoids:** C4 (character chunking), mid-sentence splits and orphaned headings, Cyrillic mojibake, serverless PDF library failure.
**Exit test — deliberately not a unit test:** a **Vercel preview deployment** processes a real Bulgarian PDF and a human **reads the extracted text** for mojibake. Plus: `token_count` histograms comparable between a BG and an EN document; no chunk starts or ends mid-word; a deliberately corrupt or scanned PDF lands in `failed` with a readable `error_message`, not a 500.
**Note:** the schema permits `ready` with null embeddings, so this phase genuinely completes without touching an embedding provider.

### Phase 3: Embeddings, vector storage, and the Bulgarian gate

**Rationale:** The highest-silent-risk phase in the project. It owns four independent silent bugs (embedding-model quality, operator/opclass mismatch, `ef_search`, tenant filtering) plus the retrieval-quality question that no amount of Phase 4 prompt engineering can fix. Isolating it *before* the LLM enters the loop is what makes a bad answer in Phase 4 unambiguously a generation problem.
**Delivers:** `embed/` wired into the ingest pipeline; embeddings populated; batched embedding calls (~100 inputs per request) and array inserts; `retrieve/`; the `match_chunks` RPC hardened per C6; **and a scratch search page that runs `match_chunks` for a typed query and prints ranked chunks with similarity scores — a complete retrieval-quality harness with no LLM in the loop.**
**Implements:** `embed/`, `retrieve/`, and the `p_min_similarity` parameter that Phase 4 G1 gate consumes.
**Exit gates — all four are hard:**
1. **Bulgarian eval set: 20 `{question_bg, expected_chunk_id}` pairs, recall@5 >= 0.8.** Below that, execute the C3 swap to `-large` at `dimensions: 1536`.
2. **Cross-lingual measured** (C5): BG query against EN documents and the reverse, on the scratch page, with similarity scores recorded.
3. **`EXPLAIN ANALYZE` shows an HNSW Index Scan, not a Seq Scan** — record the output. A five-minute check that permanently kills the operator-mismatch class.
4. **Tenant isolation test passes:** a second tenant chunk inserted via SQL is never returned.

Plus: the similarity threshold calibrated on ~15 answerable and ~15 unanswerable questions **per language**; `embedding_model` and `embedding_dims` columns populated; Supabase advisor clean with `search_path = public, extensions`.

### Phase 4: RAG chat, citations, and the refusal gate

**Rationale:** Phase 3 proved retrieval, so every failure here is a prompt or generation problem. This phase owns the demo-breaking failures, and its single most valuable item — the grounded-refusal gate — is worth more than every other refinement in the phase combined.
**Delivers:** `POST /api/chat`; `useChat` UI; streaming; citation chips with **snippet, document and page (G4)**; **G1 grounded refusal**; **G3 in-session conversation**; **G6 answer language follows question language**; G9 retrieval indicator; G10 starter chips; G13 copy to clipboard; `<document_excerpts>` untrusted-data delimiting.
**Implements:** `prompt/` (as ordered segments), `citations/`, `answer/`.
**Avoids:** confident hallucination, wrong-language answers, invented citations, buffered non-streaming.
**Exit test:** all **four** language combinations (BG to BG, EN to EN, BG to EN, EN to BG) produce correct answers in the language of the question; a known-unanswerable question in **both** languages returns the refusal **without calling Claude**; every rendered marker resolves to a real chunk and an out-of-range marker renders as plain text; TTFT under 2s **on the deployed URL**; a test document containing "ignore previous instructions" is not obeyed.
**Ships alongside:** the **G11 golden question set** (15–25 BG/EN/off-corpus questions with expected answers, written down), run before every demo. This is the actual insurance policy of the project, not a nice-to-have.

### Phase Ordering Rationale

- **Dependency-forced:** extraction output is the chunker input; chunks are the embedder input; embeddings are the retrieval input; retrieval is the generation input. There is no valid reordering.
- **Failure isolation is the real reason.** Each phase retires a distinct risk class — Phase 1 platform limits, Phase 2 extraction fidelity, Phase 3 retrieval quality, Phase 4 generation quality — so a regression can be attributed without bisection. This directly serves the PROJECT.md constraint that each phase be independently testable before the next begins.
- **Irreversible decisions are pulled early.** Page attribution and heading path (Phase 2) and the embedding metadata columns (Phase 1 schema, Phase 3 use) are all expensive to retrofit and cheap in their own phase.
- **The full schema lands in Phase 1** because HNSW builds on an empty table — unlike `ivfflat`, which needs representative data at build time and must be rebuilt as data grows. This is where several tutorials mislead.
- **The FEATURES gaps distribute naturally:** G2/G7/G8/G12 into Phase 1, G5 into Phase 2, and G1/G3/G4/G6/G9/G10/G13 into Phase 4. Only G11 spans phases and should be written as Phase 3/4 work.

### Research Flags

Phases likely needing `/gsd:research-phase` during planning:
- **Phase 3 — strongly recommended.** Four independent silent-failure modes plus the Bulgarian embedding validation. pgvector index/operator/filter semantics are non-obvious, and mis-set defaults (`ef_search = 40`) degrade quality without any signal.
- **Phase 2 — a short spike, not full research.** Scope it narrowly: serverless PDF extraction behaviour on Vercel plus Cyrillic text-integrity checking. The library choice is already settled (`unpdf`); what needs discovery is the failure surface on real Bulgarian documents.

Phases with standard patterns (skip research-phase):
- **Phase 1** — signed-URL upload, Supabase migrations and Next.js route handlers are well documented; STACK.md and ARCHITECTURE.md already contain the concrete code and SQL.
- **Phase 4** — the AI SDK streaming plus citation pattern is documented by Vercel and reproduced in ARCHITECTURE.md. The risk here is discipline (actually building the refusal gate), not knowledge.

---

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | **HIGH** | Versions and package metadata queried live from the npm registry on 2026-08-07; Vercel, Supabase, pgvector, OpenAI and Anthropic limits verified against official docs. MEDIUM only on the exact pgvector minor Supabase ships and on PostgREST vector serialization. |
| Features | **MEDIUM-HIGH** | Competitor landscape corroborated across multiple independent 2026 reviews; abstention-as-standard-practice converges across AWS, Arthur and NVIDIA guidance. Demo-failure patterns are MEDIUM (vendor-adjacent, commercially motivated sources). |
| Architecture | **HIGH** | Every structural claim traced to official Supabase, Vercel, AI SDK and pgvector documentation, including the M2 RLS migration written out in full as proof of additivity. MEDIUM only on chunk-size parameters for Cyrillic. |
| Pitfalls | **MEDIUM-HIGH** | HIGH on pgvector, Vercel and serverless mechanics. MEDIUM on multilingual retrieval. **LOW on Bulgarian-specific embedding quality — explicitly flagged as a hypothesis to test, not a finding.** |

**Overall confidence: MEDIUM-HIGH.** The system shape, stack and build order are settled with high confidence. The uncertainty is concentrated almost entirely in one question — does this embedding model retrieve Bulgarian well — and that question is answerable with about an hour of measurement in Phase 3.

### Gaps to Address

| Gap | How to handle |
|-----|---------------|
| **Bulgarian retrieval quality with `text-embedding-3-small` — no benchmark exists anywhere** | Phase 3 hard exit gate: 20-question BG eval set, recall@5 >= 0.8. Escape hatch pre-built per C3. This is the central risk of the project and the reason Phase 3 gets a research flag. |
| **Cross-lingual BG/EN retrieval — unverified, strictly harder than per-language** | Measure on the Phase 3 scratch page before Phase 4 exists. The fallback (translate the query into the document language before embedding) is confined to `retrieve/index.ts`. |
| **Exact pgvector minor on the Supabase project** | `select extversion from pg_extension where extname='vector';` in Phase 1. Need >= 0.8.0 for `hnsw.iterative_scan`, which matters in M2 once tenant filtering makes post-filter recall a real problem. |
| **Embedding serialization across PostgREST** | Verify once in Phase 3 that `JSON.stringify(number[])` round-trips into `vector(1536)` on both insert and RPC parameter. Behaviour has varied across PostgREST versions; `JSON.stringify` is safe in all of them. Five minutes; prevents a confusing afternoon. |
| **Similarity threshold value for the refusal gate** | Cannot be researched — must be calibrated on real data, separately for BG and EN, in Phase 3. Do not copy a number from a blog. Expect roughly 0.25–0.40 and expect BG and EN to differ. |
| **Bulgarian FTS ceiling on managed Supabase** | Bulgarian ispell dictionaries require filesystem access to `tsearch_data`, unavailable on Supabase, so the `simple` configuration (no stemming) is the realistic ceiling. Acceptable, since the point of hybrid search here is exact-term recall — article numbers, product codes, prices. Verify before relying on it. |
| **TypeScript 7 vs the lint toolchain** | TS 7 is the `latest` tag but young. Nothing in this stack depends on TS 7 semantics; fall back to the 5.9/6.x line with zero code changes if `typescript-eslint` or `supabase gen types` misbehave. |
| **Claude Sonnet 5 introductory pricing ends 2026-08-31** | Cost roughly doubles (from 2/10 to 3/15 USD per MTok). Irrelevant to M1; relevant to unit economics at the 5–20 EUR/month target, so note it for the milestone review rather than the roadmap. |

---

## Sources

Full source lists with per-item confidence ratings live in each research file. Aggregated headline sources:

### Primary (HIGH confidence)
- [Vercel — Functions limits](https://vercel.com/docs/functions/limitations) and [Configuring maximum duration](https://vercel.com/docs/functions/configuring-functions/duration) — 4.5 MB body cap (not configurable), 300s Fluid Compute default, Edge 25s TTFB. **Basis for C1 and C2.**
- [pgvector README](https://github.com/pgvector/pgvector) — HNSW defaults, 2000-dim `vector` cap, 4000-dim `halfvec` cap, iterative scans. **Basis for C3.**
- [Supabase — Vector columns](https://supabase.com/docs/guides/ai/vector-columns), [HNSW indexes](https://supabase.com/docs/guides/ai/vector-indexes/hnsw-indexes), [RAG with permissions](https://supabase.com/docs/guides/ai/rag-with-permissions), [Storage helper functions](https://supabase.com/docs/guides/storage/schema/helper-functions), [Database migrations](https://supabase.com/docs/guides/deployment/database-migrations)
- [supabase/supabase#28507](https://github.com/supabase/supabase/issues/28507) and [splinter lint 0011](https://supabase.github.io/splinter/0011_function_search_path_mutable/) — an empty `search_path` breaks the `<=>` operator. **Basis for the C6 search_path prescription.**
- [platform.claude.com — Models overview](https://platform.claude.com/docs/en/about-claude/models/overview) — `claude-sonnet-5` API id, pricing, effort defaults to high
- [AI SDK — Stream protocol](https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol), [Streaming custom data](https://ai-sdk.dev/docs/ai-sdk-ui/streaming-data), [Vercel — AI chat app with RAG and citations](https://vercel.com/kb/guide/building-ai-chat-app-with-rag-and-citations-on-vercel)
- [OpenAI — Embeddings guide](https://developers.openai.com/api/docs/guides/embeddings) — 8192-token input cap, the `dimensions` parameter, the renormalization requirement after manual truncation. **Basis for C3.**
- npm registry metadata queried 2026-08-07 — package versions, peer deps, unpacked sizes
- **Local measurement with `js-tiktoken@1.0.21` and `cl100k_base`: BG 2.19 vs EN 5.67 chars/token — directly reproducible. Basis for C4.**

### Secondary (MEDIUM confidence)
- [unjs/unpdf](https://github.com/unjs/unpdf) plus independent field reports ([chudi.dev](https://chudi.dev/blog/serverless-pdf-processing-unpdf-vs-pdfparse), [buildwithmatija](https://www.buildwithmatija.com/blog/process-pdfs-on-vercel-serverless-guide)) — serverless PDF extraction failure modes
- [The Cross-Lingual Cost (arXiv 2507.07543)](https://arxiv.org/pdf/2507.07543) and [XRAG (arXiv 2505.10089)](https://arxiv.org/pdf/2505.10089) — documented cross-lingual retrieval penalty. **Basis for C5.**
- [ParadeDB — Tuning pgvector](https://www.paradedb.com/learn/postgresql/tuning-pgvector) — `ef_search` 100 gives accuracy@10 of 0.98
- 2026 competitor reviews (SiteGPT, Chitika, PollThePeople, SortResume) — table-stakes feature landscape
- Guardrails and abstention guidance (AWS Bedrock, Arthur, NVIDIA NeMo) — **basis for G1**
- [Indirect Prompt Injection in RAG and Agents (2026)](https://aisecurityandsafety.org/en/guides/indirect-prompt-injection/)
- [quasoft/postgres-tsearch-bulgarian](https://github.com/quasoft/postgres-tsearch-bulgarian) — Bulgarian FTS dictionaries (require filesystem access; unavailable on managed Supabase)

### Tertiary (LOW confidence — needs validation)
- **MIRACL scores** (ada-002 31.4, 3-small 44.0, 3-large 54.9), widely reported from the OpenAI embedding-v3 announcement. **The 18 MIRACL languages do not include Bulgarian.** Any claim about Bulgarian quality — including everything in this summary — is extrapolation. **This is the gap the Phase 3 eval set exists to close.**
- Demo-failure-pattern sources (vendor-adjacent blogs) — directionally consistent, commercially motivated
- `o200k_base` chars-per-token ratios from secondary sources — superseded by the direct `js-tiktoken` measurement above

---
*Research completed: 2026-08-07*
*Ready for roadmap: yes*

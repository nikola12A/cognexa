# Roadmap: Cognexa — Milestone 1 (RAG MVP)

## Overview

Milestone 1 builds one thing end to end: a company's documents go in, and the AI answers questions about them with citations, in Bulgarian and English. The journey runs along a single dependency chain — a file becomes text, text becomes token-sized chunks, chunks become vectors, and vectors become a grounded answer — so the four phases are dependency-forced and cannot be reordered. What *can* be chosen is where the risk boundaries fall, and that is the real design of this roadmap: each phase retires one distinct class of failure (Phase 1 platform limits, Phase 2 extraction fidelity, Phase 3 retrieval quality, Phase 4 generation quality) so that a regression can be attributed without bisection. The full database schema — including the `chunks` table, the HNSW index and the `match_chunks` RPC — lands in Phase 1 even though nothing writes to it until Phase 3, because HNSW builds fine on an empty table and `chunks.embedding` is nullable. That single decision is what lets Phase 2 ship completely without an embedding provider, and it is why every phase here is independently testable before the next begins.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [x] **Phase 1: Foundation, Upload & Full Schema** - Deployed, password-gated Next.js app where documents upload browser-direct to Storage against the complete multi-tenant schema
 (completed 2026-08-09)
- [x] **Phase 2: Text Extraction & Chunking** - PDF/DOCX/TXT/MD become page-attributed, token-sized chunks, with silent failures made loud (completed 2026-08-10)
- [x] **Phase 3: Embeddings, Vector Storage & the Bulgarian Retrieval Gate** - Chunks become vectors; Bulgarian retrieval was measured before any LLM entered the loop — **and it FAILED its own gate** (completed 2026-08-20)
  - **⚠️ `[x]` MEANS ALL 6 PLANS RAN, NOT THAT THE GATE PASSED.** BG→BG recall@5 = **0.500 against a required 0.8**, on both `text-embedding-3-small` and `-large` (the D-21 swap was executed and reverted). BG→EN = **0.000** — no English chunk was ever returned to a Bulgarian question. The failure was measured, recorded, and accepted by the user on 2026-08-20 (`gate: fail — accept`); remediation (smaller chunks, hybrid BM25+vector, reranker) is deferred to Milestone 2. **Phase 4 is being built on retrieval that finds the right chunk half the time.** See `phases/03-…-gate/03-RESULTS.md` and `03-VERIFICATION.md`.
- [ ] **Phase 4: RAG Chat, Citations & the Refusal Gate** - Streaming, cited, language-matched answers that refuse rather than hallucinate

## Phase Details

### Phase 1: Foundation, Upload & Full Schema
**Goal**: A password-gated Next.js app is live on Vercel where a user uploads a document that lands in tenant-scoped Storage with a tracked row, on top of the complete multi-tenant schema
**Depends on**: Nothing (first phase)
**Requirements**: FOUND-01, FOUND-02, FOUND-03, FOUND-04, FOUND-05, FOUND-06, DOC-01, DOC-03, DOC-04, DOC-05, DOC-06, DOC-07
**Success Criteria** (what must be TRUE):
  1. Visiting the deployed Vercel URL prompts for the shared password, and no page or API route responds until it is entered.
  2. A PDF **larger than 4.5 MB** uploads successfully from the browser and appears in the document list with a status pill — proving the bytes went direct to Supabase Storage and never through a route handler.
  3. `supabase db reset` replays the committed migrations from zero and produces the full schema: `documents`, `chunks` with a nullable `embedding` column and a built HNSW index, and a `SECURITY INVOKER` `match_chunks` whose first parameter is a defaultless `p_tenant_id`. Every customer-data table shows a non-null `tenant_id`, all RAG code sits under `lib/rag/`, and `lib/ai/` exists and is empty.
  4. Deleting a document from the UI removes the row, its chunks, and the Storage object — the file is verifiably gone from the private bucket, which sits at `{tenant_id}/{document_id}/{filename}`.
  5. An unsupported file type, an oversized file, and a byte-identical re-upload are each rejected with a message naming the specific limit that was hit.
**Plans**: 4 plans

Plans:
- [x] 01-01-PLAN.md - Next.js 16 scaffold, shared-password gate, lib/rag skeleton + reserved lib/ai
- [x] 01-02-PLAN.md - Full 0001_init.sql: tenants/documents/chunks, HNSW index, SECURITY INVOKER match_chunks, seed tenant, private bucket
- [x] 01-03-PLAN.md - lib/rag/store layer + upload-url / list / delete API routes with type, size and content_hash rejection
- [x] 01-04-PLAN.md - Upload dropzone with browser hashing + direct-to-Storage PUT, document list with status pills, Vercel deploy, human verification
**UI hint**: yes

### Phase 2: Text Extraction & Chunking
**Goal**: An uploaded document becomes readable, correctly-encoded text split into page-attributed, token-sized chunks — and a document that cannot be extracted fails loudly instead of silently
**Depends on**: Phase 1
**Requirements**: FOUND-07, DOC-02, EXT-01, EXT-02, EXT-03, EXT-04, EXT-05, EXT-06, CHUNK-01, CHUNK-02, CHUNK-03
**Success Criteria** (what must be TRUE):
  1. **EXIT GATE** — On a **Vercel preview deployment** (not localhost), a real Bulgarian PDF is processed and a human **reads the extracted text** and confirms correct Cyrillic with no mojibake. Both of this phase's major failure modes are silent and one is environment-specific; nothing short of a human reading deployed output closes this.
  2. Uploading a PDF, a DOCX, a TXT and a Markdown file each drives the document through `uploaded → processing → ready`, and a debug view lists the resulting chunks with each chunk's ordinal position, page number and text.
  3. Token-count histograms for a comparable Bulgarian and English document are of the same order, and no chunk begins or ends mid-word or mid-sentence in either language — proving chunking is measured in tokens and respects sentence structure.
  4. A scanned or text-free PDF, and a PDF that extracts as mojibake, each land in `failed` with a readable message ("No text layer found — this PDF may be a scan") rather than a 500, a `ready` document with zero chunks, or an endless spinner.
  5. A 30-page document completes processing on the deployed function without timing out, under an explicitly declared `maxDuration`.
**Plans**: 5 plans
Plans:
- [x] 02-01-PLAN.md - Deps + Turbopack externals, Phase 2 constants, Bulgarian failure copy, and the pure text primitives (normalise, mojibake/no-text gates, de-wrap, sentences, tokens) + the ExtractedDocument/ChunkDraft contracts
- [x] 02-02-PLAN.md - Extraction adapters: unpdf page-by-page + font-size headings, mammoth convertToHtml for DOCX, TextDecoder utf-8-fatal to cp1251 for TXT/MD, and the mime dispatch, tested against three real Bulgarian PDFs
- [x] 02-03-PLAN.md - chunkDocument: paragraph to sentence to hard token window at ~500 tokens with whole-sentence overlap, page attribution and heading paths, plus the token-histogram CLI
- [x] 02-04-PLAN.md - Stale-guarded claim + markReady/markFailed, idempotent chunk store, download, and POST /api/documents/[id]/process with maxDuration=300, plus an end-to-end smoke script
- [x] 02-05-PLAN.md - Fire-and-forget trigger, 2 s polling, Опитай пак retry, the /documents/[id] chunk debug view, and the human EXIT GATE on a Vercel preview deployment

### Phase 3: Embeddings, Vector Storage & the Bulgarian Retrieval Gate
**Goal**: Chunks are embedded and searchable, and retrieval quality — especially in Bulgarian — is measurably proven with no LLM anywhere in the loop
**Depends on**: Phase 2
**Requirements**: EMB-01, EMB-02, EMB-03, EMB-04, EMB-05, EMB-06, EMB-07, LANG-03
**Success Criteria** (what must be TRUE):
  1. Typing a query into a retrieval-only debug page returns the top-k chunks ranked with their similarity scores, filtered by tenant and by a relevance threshold, with no LLM involved anywhere in the request.
  2. **EXIT GATE** — A written Bulgarian evaluation set of ~20 `{question, expected_chunk}` pairs achieves **recall@5 >= 0.8**. Below that threshold the phase does not close: the model is swapped to `text-embedding-3-large` at `dimensions: 1536`, the corpus is re-embedded, and the eval is re-run.
  3. **EXIT GATE** — Cross-lingual retrieval is measured in both directions (Bulgarian question against English documents and the reverse) on the debug page, with similarity scores recorded and the result written down.
  4. `EXPLAIN ANALYZE` on the search RPC shows an **HNSW Index Scan, not a Seq Scan**, with `hnsw.ef_search` pinned explicitly, and every chunk row records the `embedding_model` and `embedding_dims` that produced its vector.
     *Planning note (03-RESEARCH.md, Pitfall 4/5):* at ~55 rows a `Seq Scan` is the CORRECT plan and `EXPLAIN ANALYZE select * from match_chunks(...)` shows only a bare `Function Scan` (the RPC's `SET` clauses make it un-inlinable). Plan 03-04 therefore proves this in the honest form — `set enable_seqscan = off` on the function *body* with `chunks_embedding_hnsw_idx` required to appear in the plan, plus a `pg_proc.proconfig` assertion for `hnsw.ef_search=100` — and a human reads a real plan once (D-24).
  5. A second tenant's chunk inserted directly via SQL is never returned by a search run as tenant A, and calling the RPC without a `tenant_id` raises an error rather than quietly returning everything.
**Plans**: 6 plans

Plans:
- [x] 03-01-PLAN.md — openai dep, OPENAI_API_KEY, Phase 3 constants, the EMBEDDING error code, and lib/rag/embed/ (pure batcher + composer, server-only client) + the prerequisite-documents gate
- [x] 03-02-PLAN.md — chunk-store read/write/count/heading functions, the inline embedding step in processDocument, and npm run embed:backfill (also the D-21 model-swap path)
- [x] 03-03-PLAN.md — lib/rag/retrieve/ (the only match_chunks call site), POST /api/search, the /search debug page with live controls, and the D-13 embedding status on /documents/[id]
- [x] 03-04-PLAN.md — npm run retrieval:verify: ef_search from pg_proc.proconfig, the HNSW index proof, tenant isolation with cleanup, the tenant-less 42883 assertion, + the D-24 human plan read
- [x] 03-05-PLAN.md — npm run eval:retrieval / eval:dump, six committed fixtures keyed on content_hash, drafted under the anti-leakage rule, then reviewed and rewritten by the user
- [x] 03-06-PLAN.md — EXIT GATE: run every fixture, write 03-RESULTS.md (recall + four language pairs + threshold derivation), set MIN_SIMILARITY, and pass or execute the model swap
  - **⚠️ EXECUTED, BUT THE GATE FAILED. `[x]` HERE MEANS "THE PLAN RAN", NOT "THE GATE PASSED".** Verdict `gate: fail — accept` (2026-08-20): **recall@5 = 0.500 against the 0.8 gate.** The D-21 model swap was executed for real and then reverted (`-large` scored 0.500 vs `-small`'s 0.600 on the Bulgarian fixture). `MIN_SIMILARITY = 0.16`. **EMB-07 NOT met; LANG-03 Complete only on its literal "is measured and documented" wording — BG→EN retrieval is 0.000.** The gate was not weakened; the levers (smaller chunks, hybrid BM25+vector, query rewriting, a reranker) are deferred to Milestone 2. **Phase 4 must read `03-RESULTS.md` §5 and §8 before it starts** — the premise "a bad answer in Phase 4 is unambiguously a generation problem" is retired.

### Phase 4: RAG Chat, Citations & the Refusal Gate
**Goal**: A user asks a question in chat and gets a streamed, cited answer grounded in their documents — in the language they asked — or an honest refusal when the documents do not contain the answer
**Depends on**: Phase 3
**Requirements**: CHAT-01, CHAT-02, CHAT-03, CHAT-04, CHAT-05, CHAT-06, CHAT-07, LANG-01, LANG-02, LANG-04
**Success Criteria** (what must be TRUE):
  1. All four language combinations — Bulgarian question against Bulgarian documents, English against English, Bulgarian against English, English against Bulgarian — return a correct answer written in the language the **question** was asked in.
  2. The answer streams token by token, with the first token arriving in under 2 seconds measured **on the deployed URL**, not in local dev.
     > *Evidence note, 2026-08-22 (quick task 260822-rk7 gap closure), not an amendment:* the streaming half is now proven live — real cited prose streamed through `/api/chat` in both languages, and `npm run chat:ttft` measured a median TTFT of **811 ms** over 9 runs with the warm-up discarded. That was **a LOCAL dev server**, which this criterion explicitly excludes. **The deployed-URL number has still never been taken.** The criterion is NOT met.
  3. Every answer carries citations showing the source document, page number and the quoted snippet it drew from; a citation marker outside the retrieved set renders as plain text rather than a broken link.
  4. A known-unanswerable question, asked in **both** languages, returns a stated refusal — and Claude is never called at all, verified by the absence of a generation request.
     > *Amended 2026-08-22 (quick task 260822-rk7):* this criterion names the vendor that was in place when it was written, and its text is deliberately NOT edited — it is a dated record. As of 2026-08-22 the generation vendor is OpenAI `gpt-5.4-mini`, so read the criterion as **the generation model is never called at all**, verified exactly as before: by the absence of a generation request and by the response header `x-cognexa-generation: skipped`. The criterion is NOT weakened — the thing asserted is the absence of a generation call, which was never about a vendor.
     > *Evidence note, 2026-08-22 (same task, gap closure), not an amendment:* run live against the real corpus, `npm run chat:refusal` returned **6/6 refusals in both languages (bg 3/3, en 3/3)** with the gate-1 control passing. All six came via gate 2 (the prompt-level abstention marker), so the model WAS called on every one of them and the header read `ran`. The criterion's literal "never called at all" is satisfied only by the gate-1 branch, which the control probe exercises deliberately because no real question on this corpus takes it — a measurement, not a defect, already recorded at line 190 of STATE.md.
  5. A follow-up question within the same session is answered correctly using prior conversation, and a document containing "ignore previous instructions" does not redirect the assistant.
**Plans**: 11 plans

Plans:
- [x] 04-01-PLAN.md — AI SDK deps at the researched versions, the six Phase 4 constants, the GENERATION error code, the Bulgarian copy set, the Tailwind v4 @theme tokens
- [x] 04-02-PLAN.md — HARD PREREQUISITES (wave 1, blocks nothing but the gate): `npm run chat:preflight`, the D-25 injection fixture, and the checkpoint for ANTHROPIC_API_KEY + the two D-13 documents *(amended 2026-08-22, quick task 260822-rk7: the credential this checkpoint gates is now `OPENAI_API_KEY`, which is already present and working — the same key the embeddings client uses. `ANTHROPIC_API_KEY` was never issued: that half of the checkpoint was closed by REMOVING the vendor, not by the key arriving.)* **CLOSED 2026-08-23:** all four prerequisites are in place and `chat:preflight` exits 0 — `p516.pdf` (15p / 35 chunks, EN) and `MAP_Guidance_BG.pdf` (18p / 42 chunks, BG — D-19b's document) are in the corpus, which is now 5 documents / 143 chunks. The English check passes because the document arrived **and** the user lowered `EN_MIN_CHUNKS` 40 → 30 (`be5b6d8`, on the record). **LANG-02 and CHAT-07 stay Pending — the documents make them measurable, 04-11 measures them.**
- [x] 04-03-PLAN.md — AppHeader extraction, the `flex h-[100dvh]` dashboard shell, `/search?q=` pre-fill, `formatPages()` lifted to lib/ui
- [x] 04-04-PLAN.md — The pure core: Citation/ChatMessage types, the ordinal map, and the abstention-marker state machine, all unit-tested with no key and no network
- [x] 04-05-PLAN.md — Composer, StageIndicator, RefusalCard and both empty states
- [x] 04-06-PLAN.md — The layered prompt: System → Company → RAG Context → Output, with the JSON-encoded `<document_excerpts>` block and the language rule last
- [x] 04-07-PLAN.md — Citation rendering: the rehype `[n]` plugin, AnswerBody's element map, CitationChip and the „Източници (N)" panel
- [x] 04-08-PLAN.md — `POST /api/chat`: Gate 1 above the model call site, sources before tokens, the marker pump, thinking disabled, and the LLM-boundary test
- [x] 04-09-PLAN.md — MessageTurn, ChatPanel, the `/chat` page, the landing redirect, and a local browser check
- [x] 04-10-PLAN.md — The two committed instruments: `chat:refusal` (D-08) and `chat:ttft` (D-22, first text-delta)
- [ ] 04-11-PLAN.md — EXIT GATE: deploy, run every instrument on the deployed URL, human UAT, the D-26 eval re-run, 04-RESULTS.md, and the SC-1 amendment written back here
**UI hint**: yes

**Planning note (2026-08-21):** Success Criterion 1 above is **superseded by `04-CONTEXT.md` D-09** and plan 04-11 rewrites it in place at the gate. The measured reason: Phase 3 recorded BG→EN retrieval at **recall 0.000** across 95 unscoped top-5 slots (`03-RESULTS.md` §2), so the phase proves **three** pairs answer (BG→BG, EN→EN, EN→BG) and that **BG→EN refuses** — the correct behaviour when retrieval has failed. Criterion 4's Bulgarian half is likewise served by the prompt-level abstention gate rather than the similarity floor, because the Bulgarian answerable/unanswerable similarity populations are inverted (`03-RESULTS.md` §3).

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Foundation, Upload & Full Schema | 4/4 | Complete   | 2026-08-09 |
| 2. Text Extraction & Chunking | 5/5 | Complete   | 2026-08-10 |
| 3. Embeddings, Vector Storage & the Bulgarian Retrieval Gate | 6/6 | Complete — ⚠️ **exit gate FAILED** (recall@5 0.500 vs 0.8), accepted | 2026-08-20 |
| 4. RAG Chat, Citations & the Refusal Gate | 10/11 | In Progress|  |

## Research Flags

From `research/SUMMARY.md` — phases where `/gsd:research-phase` is recommended during planning:

| Phase | Recommendation |
|-------|----------------|
| 1 | Skip — signed-URL upload, Supabase migrations and route handlers are well documented; STACK.md and ARCHITECTURE.md already contain the concrete code and SQL |
| 2 | **Short spike**, narrowly scoped: serverless PDF extraction behaviour on Vercel + Cyrillic text-integrity checking. Library choice is settled (`unpdf`); the failure surface on real Bulgarian documents is not |
| 3 | **Strongly recommended** — four independent silent-failure modes plus the Bulgarian embedding validation; pgvector index/operator/filter semantics are non-obvious and mis-set defaults degrade quality with no signal |
| 4 | Skip — the AI SDK streaming + citation pattern is documented and reproduced in ARCHITECTURE.md. The risk here is discipline (actually building the refusal gate), not knowledge |

---
*Roadmap created: 2026-08-07*

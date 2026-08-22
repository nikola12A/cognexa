# Cognexa

## What This Is

Cognexa is an AI SaaS platform for small businesses — a digital assistant that automates daily work. The long-term product is a suite of AI agents (chat, email, phone), a per-company RAG knowledge base, process automation, and a modern SaaS dashboard with subscriptions, sold on a 14-day trial then €5–20+/month.

**Milestone 1 is deliberately not that product.** It is the RAG knowledge base alone: a company's documents go in, and the AI answers questions from them with citations. RAG is the core differentiator and the thing that sells the trial, so it gets built first and proven before any platform scaffolding (auth, billing, agents, integrations, voice) is added.

## Core Value

A user uploads their company's documents and gets accurate, cited answers to questions about them — in Bulgarian and in English.

## Requirements

### Validated

<!-- Shipped and confirmed valuable. -->

Validated in Phase 1: Foundation, Upload & Full Schema

- [x] User can upload a PDF, TXT, or Markdown document through the web UI
- [x] Uploaded documents are stored in Supabase Storage with a tracked row in `documents`
- [x] Every customer-data table carries a non-null `tenant_id`
- [x] All RAG logic is contained in `lib/rag/`
- [x] The app is deployed and demo-able on Vercel

Validated in Phase 2: Text Extraction & Chunking

- [x] Document processing state is observable (`uploaded → processing → ready → failed`) — all four states now reachable and rendered live in the document list
- [x] Text is extracted from text-layer PDFs and plain-text files — and from DOCX, which Phase 2 pulled in from Out of Scope
- [x] Extracted text is split into overlapping chunks suitable for retrieval — token-sized (~500) with whole-sentence overlap, carrying page number and heading path
- [x] A file with no extractable text fails visibly with a clear message, not a silent spinner

### Active

<!-- Milestone 1 scope: RAG MVP, single tenant, no auth. -->

- [ ] Chunks are embedded with OpenAI `text-embedding-3-small` (1536 dims)
- [ ] Embeddings are stored in Postgres via pgvector with an HNSW index
- [ ] User can ask a question in a chat UI and get an answer grounded in their documents
- [ ] Answers stream token-by-token
- [ ] Answers cite which document (and chunk) they came from
- [ ] When nothing relevant is retrieved, the AI says so instead of answering from general knowledge
- [ ] Citations show the retrieved snippet, not just the filename
- [ ] User can delete a document, and its chunks are removed with it — row + Storage object deletion shipped and verified in Phase 1; the chunk cascade is declared in `0001_init.sql` but unobservable until Phase 3 writes chunks
- [ ] Follow-up questions work within a session (conversation passed to the generation model; retrieval still uses the raw question)
- [ ] Bulgarian questions against Bulgarian documents return correct answers
- [ ] English questions against English documents return correct answers
- [ ] Cross-lingual retrieval is measured: Bulgarian questions against English documents, and the reverse

### Out of Scope

<!-- Explicit boundaries for Milestone 1. Reasoning included to prevent re-adding. -->

- **Authentication and login** — deferred to Milestone 2, which wraps the working RAG cleanly. Building it now delays the demo that validates the product.
- **Multi-tenant isolation via RLS** — schema is multi-tenant from day 1 (`tenant_id` everywhere), but enforcement waits for auth. Single fixed `DEFAULT_TENANT_ID` from env for now.
- **`lib/ai/` central AI layer** — the layered prompt (System → Company → RAG Context → Tools → Output) is reserved as a directory and honored in shape, but not built as a general abstraction until there is a second consumer.
- **Scanned PDFs / OCR** — significant cost and complexity; demo documents are digital.
- ~~**DOCX and other Office formats**~~ — **pulled into scope and shipped in Phase 2.** `mammoth` added DOCX at negligible cost and it is a format small Bulgarian businesses actually hold. Other Office formats (XLSX, PPTX) remain out of scope.
- **Persisted conversation history** — the demo is single-session and operator-driven; saving threads to Postgres adds schema and UI for no demo value. In-session history (held client-side, passed to the generation model) IS in scope — research flagged that question two in a live demo is almost always a follow-up.
- **Multi-turn query rewriting** — rewriting the follow-up into a standalone retrieval query is a genuine quality upgrade but not a prerequisite; passing conversation to the generation call covers most follow-ups at a fraction of the cost.
- **Background job queue / worker** — demo documents are under 30 pages, so extraction and embedding run inline within the request. The `status` column exists so swapping in a worker later is an implementation change, not a migration.
- **AI chat/email/phone agents** — Milestone 3+.
- **Integrations (Gmail, WhatsApp, etc.)** — Milestone 3+.
- **Workflow automations** — Milestone 3+.
- **Billing / Stripe subscriptions** — Milestone 3+. No revenue mechanics before the product converts a demo.
- **MCP servers** — later milestone.

## Context

**Strategy.** The order of construction is the strategic bet: RAG first, platform second. A working RAG demo is what earns a trial signup, so it is built and proven standalone. Foundation work (auth, billing, agents, integrations, voice) is layered on afterward and is expected to wrap the RAG rather than restructure it.

**Language.** Documents and questions will be in both Bulgarian and English. This drove the embedding choice: `text-embedding-3-small` is multilingual and its 1536 dimensions stay under the pgvector HNSW index dimension limit (2000), unlike the 3072-dim `text-embedding-3-large`.

**Operating model for Milestone 1.** The operator is the builder, demoing live to prospects. Documents are uploaded ahead of the demo. The UI can be minimal and does not need to survive unattended use by a stranger — but it must not crash mid-demo.

**Scale for Milestone 1.** Documents under ~30 pages (policy docs, FAQs, price lists, short manuals). This is what makes inline processing viable and lets the whole pipeline stay in Vercel serverless functions without a queue.

**Team.** Solo builder, working incrementally. Each phase must be independently testable before the next begins — this is a hard requirement on how work is sliced, not a preference.

**Current state (2026-08-10).** Phases 1 and 2 complete and verified. Phase 1 shipped the password-gated Next.js app live on Vercel, browser-direct upload to a private Supabase Storage bucket at `{tenant_id}/{document_id}/{filename}`, and the complete Milestone-1 schema — `tenants`, `documents`, `chunks` with a nullable `embedding`, the HNSW index and the `SECURITY INVOKER` `match_chunks` RPC.

Phase 2 made those documents readable: `POST /api/documents/{id}/process` (`maxDuration = 300`, Node runtime) downloads the object, extracts via `unpdf` / `mammoth` / `TextDecoder`, runs the mojibake and no-text gates, chunks to ~500 tokens with whole-sentence overlap, and writes `chunks` rows carrying page number, heading path and character offsets. `chunks.embedding` is still null — nothing embeds until Phase 3. The EXIT GATE was closed by a human reading correct Bulgarian Cyrillic on a Vercel **preview** deployment: the 15-page National Assembly contract yielded 15 pages / 43,444 chars / 55 chunks / language `bg` / zero replacement characters, identical to the local smoke run, which is what rules out the environment-specific failure mode.

Open items: four human-UAT items from Phase 1 (`01-HUMAN-UAT.md`) — the one that matters is a from-zero migration replay, still blocked on Docker Desktop not being installed. Three Phase 2 evidence gaps are recorded in `02-text-extraction-chunking/deferred-items.md`, plus the verifier's note that Success Criterion 5 was exercised on a 15-page document rather than a 30-page one. Phase 3 (embeddings, vector storage and the Bulgarian retrieval gate) is next and unplanned.

## Constraints

- **Tech stack — Frontend + API**: Next.js (App Router, TypeScript, Tailwind) on Vercel — locked. Single deployment target, API routes co-located with UI.
- **Tech stack — Data**: Supabase (Postgres + pgvector + Storage, and Auth later) — locked. One provider covers database, vector search, file storage, and future auth.
- **Tech stack — LLM**: OpenAI `gpt-5.4-mini` via `@ai-sdk/openai`, called with `reasoningEffort: 'none'` — locked 2026-08-22, replacing the vendor chosen on 2026-08-07. Answer generation quality is the product; the replacement was chosen on measurement (see `04-RESEARCH.md` § Amendment A-02), not preference. The effort value was corrected the same day (§ A-03): this model returns a 400 for `'minimal'`, and the supported set is `'none'`, `'low'`, `'medium'`, `'high'`, `'xhigh'`.
- **Tech stack — Embeddings**: OpenAI `text-embedding-3-small`, 1536 dims — locked. Multilingual (BG + EN) and under the pgvector HNSW dimension limit.
- **Architecture — Multi-tenancy**: every table holding customer data has `tenant_id uuid not null`, populated from `DEFAULT_TENANT_ID` until auth exists — Why: retrofitting tenancy into a live schema is the single most expensive refactor this project could face.
- **Architecture — Modularity**: all RAG logic lives under `lib/rag/`; `lib/ai/` is reserved and left empty — Why: keeps the future central AI layer a clean addition rather than an extraction.
- **Process — Incremental**: each phase independently testable before the next starts — Why: solo builder with no safety net from a team; broken intermediate states are unrecoverable time sinks.
- **Platform — Vercel request body cap**: 4.5 MB per request, infrastructure-level and **not configurable** — Why: this is the binding upload constraint, not duration. Files must go browser-direct to Supabase Storage via a signed upload URL; proxying bytes through a route handler works on a 3-page test PDF and fails mid-demo on a real one.
- **Platform — Vercel function duration**: 300s default on Hobby with Fluid Compute (not the ~60s originally assumed), but `maxDuration` must be set explicitly — Why: inline extraction + embedding of a 30-page document is comfortable, not marginal. This materially de-risks the no-job-queue decision.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Build RAG before platform foundation | RAG is the differentiator and the demo that sells the trial; auth/billing generate no evidence the product works | — Pending |
| `tenant_id` on every customer table from day 1, no auth | Multi-tenancy is cheap to add now and brutally expensive to retrofit; auth is orthogonal and can wrap later | — Pending |
| OpenAI `text-embedding-3-small` at 1536 dims | Locked for Milestone 1. **Note:** the original rationale (that `-large` exceeds the pgvector HNSW 2000-dim limit) does not actually bind — `-large` can be requested at 1536 dims via the `dimensions` parameter, and `halfvec` indexes to 4000. The real question is Bulgarian retrieval quality, on which no published evidence exists (Bulgarian is absent from MIRACL). Treated as a Phase 3 exit gate with `embedding_model`/`embedding_dims` columns so a swap is a one-hour operation. | ⚠️ Revisit at Phase 3 gate |
| Chunk by tokens, not characters | Bulgarian tokenizes at ~2.19 chars/token vs English ~5.67 under `cl100k_base`. A character-sized splitter silently yields ~2.5x coarser Bulgarian chunks — degrading exactly the language the product must serve. | — Pending |
| `SECURITY INVOKER` on the vector-search RPC | `SECURITY DEFINER` (what most pgvector tutorials use) bypasses RLS on the tables it reads. Milestone 2's policies would install cleanly and enforce nothing on the hottest query in the product. | — Pending |
| Browser-direct signed-URL upload to Supabase Storage | Vercel's 4.5 MB request body cap cannot be raised; proxying uploads through a route handler is a demo-time failure waiting to happen | — Pending |
| Reserve `lib/ai/` but do not build it | A central AI abstraction with one consumer is speculative; reserving the path keeps the option without the cost | — Pending |
| Inline extraction + embedding, no job queue | Demo documents are <30 pages, well inside Vercel's request budget; a `status` column preserves the upgrade path | — Pending |
| Citations and streaming in scope; persisted chat and multi-turn rewriting out | Citations create trust in a sales demo and streaming makes it feel alive; history and follow-ups add scope without changing whether the demo lands | — Pending |
| PDF + TXT/MD only; no OCR, no DOCX | Covers realistic demo documents; OCR is a cost and complexity cliff, DOCX is mechanical and deferrable | — Pending |
| Replace the generation vendor with OpenAI `gpt-5.4-mini` (2026-08-22) | Complete removal, not a switch or a flag — user decision after being shown the risks. Chosen on a measured probe over three candidates: 18/18 abstention markers at position 0, 0/14 false refusals, 688 ms median TTFT locally — measured with `reasoningEffort` OMITTED, see the row below. One vendor now serves embeddings and generation on one credential. | ✅ Shipped |
| Call the model with `reasoningEffort: 'none'` (2026-08-22) | Corrected the same day it shipped. The route first sent `'minimal'`, which `gpt-5.4-mini` rejects with a 400 on every call — so the product could not answer any question, while typecheck, 171 tests, the build and both offline self-tests all stayed green, none of them making a network call. `'none'` is the documented no-reasoning value and probed clean. The probe behind the row above silently retried with the parameter omitted, so its numbers describe omitted, not `'minimal'`; omitted and `'none'` both yield zero reasoning tokens. Proven live through the route: 6/6 refusals via gate 2, 9/9 answerable controls answered, median TTFT 811 ms locally. See `04-RESEARCH.md` § A-03. | ✅ Shipped |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd:transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd:complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-08-22 after the generation vendor swap (quick task 260822-rk7)*

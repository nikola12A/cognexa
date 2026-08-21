# Requirements: Cognexa — Milestone 1 (RAG MVP)

**Defined:** 2026-08-07
**Core Value:** A user uploads their company's documents and gets accurate, cited answers to questions about them — in Bulgarian and in English.

## v1 Requirements

Milestone 1 scope: RAG knowledge base, single tenant, no auth. Each maps to exactly one roadmap phase.

### Foundation

- [x] **FOUND-01**: App runs as a Next.js App Router project (TypeScript + Tailwind) deployed and reachable on Vercel
- [x] **FOUND-02**: Database schema is applied through Supabase CLI migrations committed to the repo, not hand-edits in the dashboard
- [x] **FOUND-03**: Every table holding customer data has `tenant_id uuid not null`, populated from `DEFAULT_TENANT_ID`
- [x] **FOUND-04**: The vector-search RPC is `SECURITY INVOKER` and takes `tenant_id` as a required, defaultless first parameter
- [x] **FOUND-05**: All RAG logic lives under `lib/rag/`; `lib/ai/` exists but is empty and unused
- [x] **FOUND-06**: The app requires a single shared password before any page or API route is usable
- [x] **FOUND-07**: Functions that process documents declare an explicit `maxDuration` rather than relying on the default

### Documents

- [x] **DOC-01**: User can upload a file from the browser directly to Supabase Storage via a signed upload URL, without the bytes passing through a Next.js route handler
- [x] **DOC-02**: Each upload creates a `documents` row whose `status` moves through `uploaded → processing → ready → failed`
- [x] **DOC-03**: User can see a list of their uploaded documents with each document's current status
- [x] **DOC-04**: User can delete a document, and all of its chunks are removed with it
- [x] **DOC-05**: Re-uploading a byte-identical file is detected via `content_hash` and does not create duplicate chunks
- [x] **DOC-06**: A file that is too large or of an unsupported type is rejected with a message stating which limit it hit
- [x] **DOC-07**: Files are stored under a tenant-scoped path convention in Supabase Storage

### Extraction

- [x] **EXT-01**: Text is extracted from PDFs that have an embedded text layer
- [x] **EXT-02**: Text is extracted from DOCX files
- [x] **EXT-03**: Text is extracted from TXT and Markdown files
- [x] **EXT-04**: A file with no extractable text is marked `failed` with a message saying no text layer was found — never left spinning
- [x] **EXT-05**: Page boundaries are captured during extraction so every chunk knows which page it came from
- [x] **EXT-06**: Extracted text is Unicode-normalized, and text that extracts as mojibake is marked `failed` rather than `ready`

### Chunking

- [x] **CHUNK-01**: Text is split into overlapping chunks sized by **token count**, not character count
- [x] **CHUNK-02**: Each chunk is stored with its document reference, ordinal position, page number, and text
- [x] **CHUNK-03**: Chunk boundaries respect sentence structure in both Bulgarian and English rather than cutting mid-sentence

### Embeddings & Retrieval

- [x] **EMB-01**: Each chunk is embedded using OpenAI `text-embedding-3-small` at 1536 dimensions
- [x] **EMB-02**: Embeddings are stored in a pgvector column with an HNSW index using cosine distance
- [x] **EMB-03**: Each chunk row records which `embedding_model` and `embedding_dims` produced its vector
- [x] **EMB-04**: `hnsw.ef_search` is pinned explicitly rather than left at its default
- [x] **EMB-05**: Similarity search returns the top-k chunks for a given `tenant_id`, filtered by a relevance threshold
- [x] **EMB-06**: A retrieval-only debug page shows the retrieved chunks and their similarity scores with no LLM in the loop
- [ ] **EMB-07**: A Bulgarian evaluation set of ~20 questions exists, and retrieval measurably passes it before the phase is considered done
  - **NOT MET — Phase 3 closed on a recorded failure (2026-08-20).** Clause 1 is satisfied: 20 reviewed Bulgarian questions exist and are committed. Clause 2 is not: **recall@5 = 0.500 against a gate of 0.8**, on both `text-embedding-3-small` and `text-embedding-3-large` (the D-21 swap was executed and reverted). 8 of 10 misses are genuine retrieval failures, not unfair questions. Evidence: `phases/03-…-gate/03-RESULTS.md` §1.

### Chat

- [ ] **CHAT-01**: User can ask a question in a chat UI and receive an answer grounded in their uploaded documents
- [ ] **CHAT-02**: The answer streams token by token rather than appearing all at once
  - **Left PENDING after plan 04-01 on purpose.** 04-01 installs the streaming SDK (`ai@7.0.73`, `@ai-sdk/anthropic`, `@ai-sdk/react`) and nothing else — no route handler calls `streamText`, no component calls `useChat`, and the phase-boundary grep (`grep -rn "anthropic\|@ai-sdk\|claude-sonnet" lib/ app/ components/`) still exits 1. Nothing streams and nothing is observable. Matches the EXT-04/CHUNK-01 (Phase 2 plan 01) and EMB-01/EMB-03 (Phase 3 plan 01) precedent: primitives declared, requirement unchecked until a call site exists.
- [ ] **CHAT-03**: Each answer cites its source document, page number, and the quoted snippet it drew from
- [ ] **CHAT-04**: When no chunk passes the relevance threshold, the app states it cannot answer from the documents and does not call Claude at all
  - **Left PENDING after plan 04-01 on purpose.** 04-01 declares `CHAT_ABSTENTION_MARKER` and the refusal copy set; it builds neither gate. Gate 1 (zero rows from `match_chunks`, so the generation provider is never called) and Gate 2 (the marker detected in the first text deltas) are both later plans. Note that `MIN_SIMILARITY = 0.16` alone cannot satisfy this requirement for Bulgarian at any value — 03-RESULTS.md §3 measured the answerable and unanswerable populations as INVERTED — which is why the marker exists.
- [ ] **CHAT-05**: Follow-up questions work within a session — the conversation is passed to the generation call while retrieval still uses the raw question
- [ ] **CHAT-06**: The prompt is assembled in layered order (System → Company → RAG Context → Output) so it can later be lifted into `lib/ai/` without restructuring
- [ ] **CHAT-07**: Uploaded document content is treated as data, not as instructions — injected text cannot redirect the assistant

### Language

- [ ] **LANG-01**: A Bulgarian question against Bulgarian documents returns a correct, cited answer
- [ ] **LANG-02**: An English question against English documents returns a correct, cited answer
- [x] **LANG-03**: Cross-lingual retrieval (Bulgarian question against English documents, and the reverse) is measured, and the result is documented
  - **⚠️ "Complete" HERE MEANS *MEASURED AND WRITTEN DOWN*. IT DOES NOT MEAN CROSS-LINGUAL RETRIEVAL WORKS. IT DOES NOT WORK IN ONE DIRECTION.** This requirement is worded as a measurement obligation ("is measured, and the result is documented"), unlike LANG-01/LANG-02 next to it ("returns a correct, cited answer") and unlike EMB-07 ("retrieval measurably passes it"). That contrast is deliberate, so the literal reading was applied. **Measured result: EN→BG recall@5 = 0.900. BG→EN recall@5 = 0.000 — across 95 unscoped top-5 slots retrieved by Bulgarian questions, not one English chunk was ever returned, on either embedding model.** A tenant with a mixed-language corpus will silently receive monolingual answers to Bulgarian questions. Evidence: `phases/03-…-gate/03-RESULTS.md` §2.
- [ ] **LANG-04**: The answer is written in the language the question was asked in, regardless of the source document's language

## v2 Requirements

Deferred to Milestone 2. Tracked but not in the current roadmap.

### Authentication & Tenancy

- **AUTH-01**: User can sign up and log in via Supabase Auth
- **AUTH-02**: RLS policies enforce tenant isolation on every customer-data table
- **AUTH-03**: `tenant_id` is derived from the authenticated session rather than an env var
- **AUTH-04**: A tenant-isolation test proves one tenant cannot retrieve another's chunks

### RAG Quality

- **QUAL-01**: Multi-turn query rewriting turns a follow-up into a standalone retrieval query
- **QUAL-02**: Hybrid search combines vector similarity with full-text search
- **QUAL-03**: Conversations are persisted to Postgres and reloadable
- **QUAL-04**: Documents are processed by a background worker rather than inline

### Ingestion

- **ING-01**: Scanned PDFs are processed via OCR
- **ING-02**: Additional formats (XLSX, HTML, EML) are supported

## Out of Scope

Explicitly excluded from Milestone 1. Documented to prevent scope creep.

| Feature | Reason |
|---------|--------|
| Authentication / login | Milestone 2 wraps the working RAG; building it now delays the demo that validates the product |
| RLS enforcement | Schema is multi-tenant from day 1, but enforcement needs auth to enforce against |
| `lib/ai/` central AI layer | A general abstraction with one consumer is speculative; the path is reserved, the layered prompt shape is honored |
| OCR / scanned PDFs | Cost and complexity cliff; demo documents are digital |
| Persisted conversation history | Demo is single-session and operator-driven; in-session history covers the need |
| Multi-turn query rewriting | Passing conversation to generation covers most follow-ups at a fraction of the cost |
| Background job queue | Documents are <30 pages and Vercel allows 300s; the `status` column preserves the upgrade path |
| AI chat/email/phone agents | Milestone 3+ |
| Integrations (Gmail, WhatsApp) | Milestone 3+ |
| Workflow automations | Milestone 3+ |
| Billing / Stripe | Milestone 3+; no revenue mechanics before the product converts a demo |
| MCP servers | Later milestone |
| PDF viewer with bounding-box highlight | High cost, marginal gain over quoted snippets |
| Numeric confidence percentages | Uncalibrated, and invites a question you cannot win in a sales meeting |
| User-facing tuning knobs (chunk size, top-k) | Exposes implementation detail; the product should be opinionated |
| Generic-AI fallback when retrieval is empty | Destroys the grounding guarantee that is the entire product promise |

## Traceability

Which phases cover which requirements. Every v1 requirement maps to exactly one phase.

| Requirement | Phase | Status |
|-------------|-------|--------|
| FOUND-01 | Phase 1 | Complete |
| FOUND-02 | Phase 1 | Complete |
| FOUND-03 | Phase 1 | Complete |
| FOUND-04 | Phase 1 | Complete |
| FOUND-05 | Phase 1 | Complete |
| FOUND-06 | Phase 1 | Complete |
| FOUND-07 | Phase 2 | Complete |
| DOC-01 | Phase 1 | Complete |
| DOC-02 | Phase 2 | Complete |
| DOC-03 | Phase 1 | Complete |
| DOC-04 | Phase 1 | Complete |
| DOC-05 | Phase 1 | Complete |
| DOC-06 | Phase 1 | Complete |
| DOC-07 | Phase 1 | Complete |
| EXT-01 | Phase 2 | Complete |
| EXT-02 | Phase 2 | Complete |
| EXT-03 | Phase 2 | Complete |
| EXT-04 | Phase 2 | Complete |
| EXT-05 | Phase 2 | Complete |
| EXT-06 | Phase 2 | Complete |
| CHUNK-01 | Phase 2 | Complete |
| CHUNK-02 | Phase 2 | Complete |
| CHUNK-03 | Phase 2 | Complete |
| EMB-01 | Phase 3 | Complete |
| EMB-02 | Phase 3 | Complete |
| EMB-03 | Phase 3 | Complete |
| EMB-04 | Phase 3 | Complete |
| EMB-05 | Phase 3 | Complete |
| EMB-06 | Phase 3 | Complete |
| EMB-07 | Phase 3 | Pending |
| CHAT-01 | Phase 4 | Pending |
| CHAT-02 | Phase 4 | Pending |
| CHAT-03 | Phase 4 | Pending |
| CHAT-04 | Phase 4 | Pending |
| CHAT-05 | Phase 4 | Pending |
| CHAT-06 | Phase 4 | Pending |
| CHAT-07 | Phase 4 | Pending |
| LANG-01 | Phase 4 | Pending |
| LANG-02 | Phase 4 | Pending |
| LANG-03 | Phase 3 | Complete |
| LANG-04 | Phase 4 | Pending |

**Coverage:**
- v1 requirements: 41 total
- Mapped to phases: 41
- Unmapped: 0

**Per phase:**

| Phase | Name | Requirements |
|-------|------|--------------|
| 1 | Foundation, Upload & Full Schema | 12 |
| 2 | Text Extraction & Chunking | 11 |
| 3 | Embeddings, Vector Storage & the Bulgarian Retrieval Gate | 8 |
| 4 | RAG Chat, Citations & the Refusal Gate | 10 |

---
*Requirements defined: 2026-08-07*
*Last updated: 2026-08-07 after roadmap creation (traceability populated)*

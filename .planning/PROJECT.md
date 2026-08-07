# Cognexa

## What This Is

Cognexa is an AI SaaS platform for small businesses — a digital assistant that automates daily work. The long-term product is a suite of AI agents (chat, email, phone), a per-company RAG knowledge base, process automation, and a modern SaaS dashboard with subscriptions, sold on a 14-day trial then €5–20+/month.

**Milestone 1 is deliberately not that product.** It is the RAG knowledge base alone: a company's documents go in, and the AI answers questions from them with citations. RAG is the core differentiator and the thing that sells the trial, so it gets built first and proven before any platform scaffolding (auth, billing, agents, integrations, voice) is added.

## Core Value

A user uploads their company's documents and gets accurate, cited answers to questions about them — in Bulgarian and in English.

## Requirements

### Validated

<!-- Shipped and confirmed valuable. -->

(None yet — ship to validate)

### Active

<!-- Milestone 1 scope: RAG MVP, single tenant, no auth. -->

- [ ] User can upload a PDF, TXT, or Markdown document through the web UI
- [ ] Uploaded documents are stored in Supabase Storage with a tracked row in `documents`
- [ ] Document processing state is observable (`uploaded → processing → ready → failed`)
- [ ] Text is extracted from text-layer PDFs and plain-text files
- [ ] Extracted text is split into overlapping chunks suitable for retrieval
- [ ] Chunks are embedded with OpenAI `text-embedding-3-small` (1536 dims)
- [ ] Embeddings are stored in Postgres via pgvector with an HNSW index
- [ ] User can ask a question in a chat UI and get an answer grounded in their documents
- [ ] Answers stream token-by-token
- [ ] Answers cite which document (and chunk) they came from
- [ ] Bulgarian questions against Bulgarian documents return correct answers
- [ ] English questions against English documents return correct answers
- [ ] Every customer-data table carries a non-null `tenant_id`
- [ ] All RAG logic is contained in `lib/rag/`
- [ ] The app is deployed and demo-able on Vercel

### Out of Scope

<!-- Explicit boundaries for Milestone 1. Reasoning included to prevent re-adding. -->

- **Authentication and login** — deferred to Milestone 2, which wraps the working RAG cleanly. Building it now delays the demo that validates the product.
- **Multi-tenant isolation via RLS** — schema is multi-tenant from day 1 (`tenant_id` everywhere), but enforcement waits for auth. Single fixed `DEFAULT_TENANT_ID` from env for now.
- **`lib/ai/` central AI layer** — the layered prompt (System → Company → RAG Context → Tools → Output) is reserved as a directory and honored in shape, but not built as a general abstraction until there is a second consumer.
- **Scanned PDFs / OCR** — significant cost and complexity; demo documents are digital.
- **DOCX and other Office formats** — PDF and plain text cover the demo cases; adding parsers is mechanical and can wait.
- **Persisted conversation history** — the demo is single-session and operator-driven; saving threads adds schema and UI for no demo value.
- **Multi-turn follow-up rewriting** — each question stands alone in Milestone 1; conversational query rewriting is a quality upgrade, not a prerequisite.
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

## Constraints

- **Tech stack — Frontend + API**: Next.js (App Router, TypeScript, Tailwind) on Vercel — locked. Single deployment target, API routes co-located with UI.
- **Tech stack — Data**: Supabase (Postgres + pgvector + Storage, and Auth later) — locked. One provider covers database, vector search, file storage, and future auth.
- **Tech stack — LLM**: Claude API, `claude-sonnet-5` — locked. Answer generation quality is the product.
- **Tech stack — Embeddings**: OpenAI `text-embedding-3-small`, 1536 dims — locked. Multilingual (BG + EN) and under the pgvector HNSW dimension limit.
- **Architecture — Multi-tenancy**: every table holding customer data has `tenant_id uuid not null`, populated from `DEFAULT_TENANT_ID` until auth exists — Why: retrofitting tenancy into a live schema is the single most expensive refactor this project could face.
- **Architecture — Modularity**: all RAG logic lives under `lib/rag/`; `lib/ai/` is reserved and left empty — Why: keeps the future central AI layer a clean addition rather than an extraction.
- **Process — Incremental**: each phase independently testable before the next starts — Why: solo builder with no safety net from a team; broken intermediate states are unrecoverable time sinks.
- **Platform — Vercel serverless limits**: request duration caps (~60s) bound inline processing — Why: constrains Milestone 1 to small documents; larger documents force a background worker.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Build RAG before platform foundation | RAG is the differentiator and the demo that sells the trial; auth/billing generate no evidence the product works | — Pending |
| `tenant_id` on every customer table from day 1, no auth | Multi-tenancy is cheap to add now and brutally expensive to retrofit; auth is orthogonal and can wrap later | — Pending |
| OpenAI `text-embedding-3-small` (1536) over `-large` (3072) | Multilingual quality is sufficient for BG + EN, and 1536 stays under the pgvector HNSW 2000-dim index limit | — Pending |
| Reserve `lib/ai/` but do not build it | A central AI abstraction with one consumer is speculative; reserving the path keeps the option without the cost | — Pending |
| Inline extraction + embedding, no job queue | Demo documents are <30 pages, well inside Vercel's request budget; a `status` column preserves the upgrade path | — Pending |
| Citations and streaming in scope; persisted chat and multi-turn rewriting out | Citations create trust in a sales demo and streaming makes it feel alive; history and follow-ups add scope without changing whether the demo lands | — Pending |
| PDF + TXT/MD only; no OCR, no DOCX | Covers realistic demo documents; OCR is a cost and complexity cliff, DOCX is mechanical and deferrable | — Pending |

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
*Last updated: 2026-08-07 after initialization*

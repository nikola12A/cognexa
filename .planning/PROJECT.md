# Cognexa

## What This Is

Cognexa is an AI SaaS platform for small businesses — a digital assistant that automates daily work. The long-term product is a suite of AI agents (chat, email, phone), a per-company RAG knowledge base, process automation, and a modern SaaS dashboard with subscriptions, sold on a 14-day trial then €5–20+/month.

**Milestone 1 was deliberately not that product, and it shipped on 2026-08-24.** It is the RAG knowledge base alone: a company's documents go in, and the AI answers questions from them with citations. RAG is the core differentiator and the thing that sells the trial, so it was built first and proven before any platform scaffolding (auth, billing, agents, integrations, voice) is added.

**What exists today** is a deployed, password-gated app at https://cognexa-blond.vercel.app where a document is uploaded browser-direct to Supabase Storage, extracted (PDF / DOCX / TXT / MD), chunked by token count with page attribution, embedded into pgvector, and questioned in a chat that streams a cited answer in the language the question was asked — or refuses. It is demo-able. It is not yet sellable: there is no auth, no billing, and **retrieval finds the right passage roughly 60% of the time** (§ Current State).

## Core Value

A user uploads their company's documents and gets accurate, cited answers to questions about them — in Bulgarian and in English.

**Still the right core value after shipping v1.0 — and v1.0 is what proved which half of it is hard.** "Cited" is solved: citations resolve to document, page and quoted passage, and a fabricated marker degrades to plain text. "Accurate" is not, and the bottleneck is **retrieval, not generation**. The model writes good Bulgarian and refuses honestly when handed nothing; it will also write a fluent, well-cited, completely wrong answer when handed the wrong chunks — which was observed live. **Milestone 2's quality work is therefore aimed at retrieval, not at prompting or model choice.**

## Current Milestone: v1.1 Retrieval Quality & Client Scoping

**Goal:** Make retrieval find the right passage often enough to sell, and make it structurally unable to reach another client's document — the two conditions the user set before a first paid customer.

**Why these two and nothing else.** v1.0 is live and demo-able. It is deliberately not being sold yet, because the milestone measured two defects that would make the first paying customer a catastrophe: retrieval finds the answering passage ~60% of the time, and a question about client A can retrieve a chunk from client B's document — which for an accounting firm is tax information leaking between clients. Everything that is *platform* rather than *product* — auth, RLS, persisted conversations, a background worker — waits for feedback from a real paying accountant. Building the platform before confirming somebody buys is the exact failure of the user's previous project, and it is being avoided on purpose.

**Target features:**

- **Hybrid search (BM25 + vector, fused with RRF)** — gated at **recall@5 ≥ 0.75** on the same 40 evaluation questions already committed (both documents together), against today's 0.600 / 0.550
- **A deterministic measurement harness, built before anything is changed** — frozen corpus keyed on `content_hash`, repeat runs asserted identical, the 0.600 / 0.550 baseline re-confirmed on the new instrument first
- **Bulgarian lexical search chosen by measurement, not assumption** — Postgres ships no Bulgarian stemmer, so plain `tsvector` full-text and `pg_trgm` trigram search are compared on the real fixtures rather than picked
- **`CHAT-04` closed** — refusal gate 1 rebuilt on the hybrid score, so it is a relevance judgement instead of a "zero rows came back" condition
- **Per-client scoping** — a `clients` table under `tenants`, `documents.client_id` (nullable, populated at upload), a `client_id` filter inside `match_chunks`, and a "Питай за клиент…" selector in chat
- **Default scoping behaviour: selected client + shared documents.** No selection retrieves only documents with no `client_id` (laws, the firm's own rules); a selection retrieves that client plus the shared set. Two clients' documents never meet.

**Key context:**

- **Phase numbering continues from v1.0** — this milestone is Phases 5 and 6.
- **The harness is not optional and not a nicety.** A fluent, five-citation answer from the *wrong document* was observed live, and the same question was refused minutes later on the same deployment. Until that non-determinism is characterised, every before/after retrieval number in this milestone is unreadable.
- **Scoping is a retrieval-quality lever, not only a safety one.** As the corpus grew 2.4× in Phase 4, the document-*scoped* fixture stayed bit-identical while every unscoped fixture fell.
- **If hybrid lands below 0.75, a cross-encoder reranker over the top-20 is pulled into the same phase** rather than the gate being recorded as failed. The threshold does not move.
- **The business trigger is explicit:** the day Phase 6 is on production and passes measurement, the outreach emails to accounting firms go out. The prospect list is already built. Demo video and email copy proceed in parallel with the build.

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

Validated in Phase 3: Embeddings, Vector Storage & the Bulgarian Retrieval Gate — v1.0

- ✓ Chunks are embedded with OpenAI `text-embedding-3-small` (1536 dims) — `status = 'ready'` now *means* every chunk carries a current-model vector
- ✓ Embeddings are stored in Postgres via pgvector with an HNSW index — `hnsw.ef_search` pinned on the RPC, index usability proven against the `<=>` operator
- ✓ Retrieval is measurable and measured — `npm run eval:retrieval` reports recall@5 / recall@1 / MRR against fixtures keyed on `content_hash`
- ✓ Cross-lingual retrieval is measured in both directions — EN→BG 0.900, BG→EN unreliable (see § Current State)
- ✓ Tenant isolation holds against a foreign chunk carrying a byte-identical vector
- ✗ **Retrieval measurably *passes* a Bulgarian eval set** — **NOT validated.** recall@5 = 0.600 / 0.550 against a gate of 0.8. Recorded failure, accepted at milestone close. Carried into Milestone 2.

Validated in Phase 4: RAG Chat, Citations & the Refusal Gate — v1.0

- ✓ User can ask a question in a chat UI and get an answer grounded in their documents
- ✓ Answers stream token-by-token — median TTFT 1228 ms on the **deployed** URL
- ✓ Answers cite which document and page they came from, and citations show the retrieved snippet, not just the filename
- ✓ Bulgarian questions against Bulgarian documents return correct, cited answers — human-confirmed by a native speaker
- ✓ English questions against English documents return correct, cited answers — human-confirmed
- ✓ The answer is written in the question's language regardless of the source document's language — verified on 3 of 4 language pairs, including the hard case (English prose over a Bulgarian source, quoted evidence left untranslated)
- ✓ Follow-up questions work within a session — a pronoun reference resolved across turns, which is the specific thing a stateless implementation would fail
- ✓ Uploaded document content is treated as data, not instructions — 0 occurrences of all four injection failure modes across seven hijack attempts
- ✓ When nothing relevant is retrieved, the AI says so instead of answering from general knowledge — 6/6 refusals on the deployed URL, both languages
- ✗ **…and does so without calling the generation model at all** — **NOT validated.** All six refusals ran through the model's own abstention marker; the never-call branch fires 0/6 on real questions. Carried into Milestone 2.

### Active

<!-- Scoped into v1.1 on 2026-08-25. REQUIREMENTS.md carries the REQ-IDs. -->

**In v1.1 — Phase 5, retrieval quality:**

- [ ] Bulgarian retrieval recall@5 reaches **≥ 0.75** on the committed 40-question evaluation set — via hybrid BM25 + vector fused with RRF, with a cross-encoder reranker as the in-phase fallback lever
- [ ] Retrieval measurement is deterministic — a frozen corpus and repeat-run identity assertion, standing up the baseline *before* any retrieval change
- [ ] The Bulgarian lexical index is chosen by measurement — plain `tsvector` versus `pg_trgm`, compared on the real fixtures
- [ ] Refusal rests on a real relevance judgement, not solely on the model's own abstention marker (closes `CHAT-04`)

**In v1.1 — Phase 6, client scoping:**

- [ ] An accounting firm can register its clients and attach each uploaded document to one of them
- [ ] Retrieval cannot reach a document belonging to a different client — enforced inside `match_chunks`, not at a call site
- [ ] The user picks which client a question is about, and a question with no client selected reaches only the firm's shared documents

**Deferred until a real paying accountant has used it — deliberately, not by oversight:**

- [ ] The user can see *which* documents an answer was allowed to search, so a silently-monolingual or wrong-document answer is visible rather than indistinguishable from a correct one
- [ ] Sign-up and log-in via Supabase Auth
- [ ] RLS policies enforcing tenant isolation on every customer-data table
- [ ] `tenant_id` derived from the authenticated session rather than an env var
- [ ] Persisted, reloadable conversations
- [ ] Background processing worker rather than inline (also unblocks raising the 20 MB upload cap)

### Out of Scope

<!-- Audited at v1.0 close, 2026-08-24. Reasoning included to prevent re-adding. -->

**Still out of scope — reasoning re-checked and still valid:**

- **`lib/ai/` central AI layer** — the layered prompt (System → Company → RAG Context → Output) is reserved as a directory and honored in shape, and Phase 4 built and unit-tested it that way. Still only one consumer, so still not extracted. **The lift is now a mechanical move rather than a redesign** — do it when the second consumer (an email or phone agent) actually exists.
- **Scanned PDFs / OCR** — significant cost and complexity; demo documents are digital. Unchanged.
- **Other Office formats (XLSX, PPTX)** — mechanical and deferrable. *(DOCX was pulled into scope and shipped in Phase 2 — `mammoth` added it at negligible cost and small Bulgarian businesses actually hold it.)*
- **PDF viewer with bounding-box highlight** — high cost, marginal gain over quoted snippets. **Reinforced by v1.0:** the quoted-passage chip was the thing a human clicked and trusted at UAT.
- **Numeric confidence percentages** — uncalibrated, and invites a question you cannot win in a sales meeting. **Strongly reinforced by v1.0:** Bulgarian's answerable and unanswerable similarity populations are *inverted*, so any number shown to a user would be actively misleading, not merely imprecise.
- **User-facing tuning knobs (chunk size, top-k)** — exposes implementation detail; the product should be opinionated.
- **Generic-AI fallback when retrieval is empty** — destroys the grounding guarantee that is the entire product promise. **Reinforced:** at 0.600 recall the fallback would fire often and would be indistinguishable from a real answer.
- **AI chat/email/phone agents** — Milestone 3+.
- **Integrations (Gmail, WhatsApp, etc.)** — Milestone 3+.
- **Workflow automations** — Milestone 3+.
- **Billing / Stripe subscriptions** — Milestone 3+. No revenue mechanics before the product converts a demo.
- **MCP servers** — later milestone.

**Moved OUT of scope-exclusion at v1.0 close — these are now Active for Milestone 2:**

- ~~**Authentication and login**~~ — the reason ("delays the demo that validates the product") expired the moment the demo shipped. Now Active.
- ~~**Multi-tenant isolation via RLS**~~ — waited for auth to enforce against; auth is now Active, so this follows it. The schema has carried `tenant_id` since day 1 specifically so this is a policy addition, not a migration.
- ~~**Persisted conversation history**~~ — was justified by "the demo is single-session and operator-driven". Once real users log in, that stops being true. Now Active.
- ~~**Background job queue / worker**~~ — the `status` column was built to preserve this upgrade path. Now Active, and it is also the prerequisite for raising the 20 MB upload cap.
- ~~**Multi-turn query rewriting**~~ — was correctly deferred (passing conversation to generation did cover follow-ups). It returns not as a follow-up fix but as a **retrieval-quality lever**, which is a different justification: v1.0 measured that lexical overlap predicts retrieval success better than the embedding model does.

## Context

**Strategy.** The order of construction is the strategic bet: RAG first, platform second. A working RAG demo is what earns a trial signup, so it is built and proven standalone. Foundation work (auth, billing, agents, integrations, voice) is layered on afterward and is expected to wrap the RAG rather than restructure it.

**Language.** Documents and questions will be in both Bulgarian and English. This drove the embedding choice: `text-embedding-3-small` is multilingual and its 1536 dimensions stay under the pgvector HNSW index dimension limit (2000), unlike the 3072-dim `text-embedding-3-large`.

**Operating model for Milestone 1.** The operator is the builder, demoing live to prospects. Documents are uploaded ahead of the demo. The UI can be minimal and does not need to survive unattended use by a stranger — but it must not crash mid-demo.

**Scale for Milestone 1.** Documents under ~30 pages (policy docs, FAQs, price lists, short manuals). This is what makes inline processing viable and lets the whole pipeline stay in Vercel serverless functions without a queue.

**Team.** Solo builder, working incrementally. Each phase must be independently testable before the next begins — this is a hard requirement on how work is sliced, not a preference.

## Current State — v1.0 RAG MVP shipped 2026-08-24

**Codebase.** 129 files, ~14 650 LOC TypeScript / TSX / SQL, 21 committed test and fixture files, 173 commits over 17 days. Next.js 16.3.0 / React 19.2.8 / Tailwind 4.3.3 on Vercel; Supabase Postgres + pgvector + Storage; OpenAI `text-embedding-3-small` (1536) for embeddings and `gpt-5.4-mini` for generation, on one credential. Live at https://cognexa-blond.vercel.app behind a shared password. Corpus: 5 documents / 143 embedded chunks.

**The pipeline works end to end.** Upload goes browser-direct to Storage (signed URL, never through a route handler — Vercel's 4.5 MB body cap is not configurable). `POST /api/documents/{id}/process` (`maxDuration = 300`) extracts via `unpdf` / `mammoth` / `TextDecoder`, runs the mojibake and no-text gates, chunks to ~500 tokens with whole-sentence overlap and page attribution, and embeds inline. `POST /api/chat` is the only generation call site: it retrieves on the raw latest question, refuses above the model call site when nothing clears the floor, streams citations before tokens, and pumps the abstention marker out of the stream.

**What v1.0 measured, and it is the most important thing in this document: retrieval is the bottleneck, and it is a ~0.6 product.**

- **Bulgarian recall@5 = 0.600** on a parliamentary contract and **0.550** on a niche НАП accounting document, against a gate of 0.8. Two genres, so this is a fact about Bulgarian retrieval at this chunk size — not about one unlucky document. The `text-embedding-3-large` swap was executed for real and reverted: it scored *worse* on the primary language at 6.5× the cost.
- **Lexical overlap — not the embedding model — is the strongest predictor of retrieval success found anywhere in the milestone.** A question reusing the document's own words hit rank 1 at 0.6341; the 20 *paraphrased* fixture questions max out at 0.4758, median 0.3413. **Whether real accountants phrase questions lexically or semantically is unmeasured, and it decides which number describes production.**
- **Scoping beats scale.** As the corpus grew 2.4×, the document-*scoped* fixture stayed bit-identical while **every unscoped fixture fell** (EN→BG 0.600 → 0.300, EN→EN 0.750 → 0.500). This is direct measured evidence for per-client document scoping.
- **Similarity scores carry no usable signal in Bulgarian.** The unanswerable questions have a *higher* median top-1 than the answerable ones — the populations are inverted. No threshold separates them at any value, which is why refusal rests on a prompt-level abstention marker instead. As of the Phase 4 gate, the English separation is gone too.
- **BG→EN cross-lingual retrieval is unreliable, not absent.** Phase 3 recorded it as an absolute zero; Phase 4 disproved that on a larger corpus (a Bulgarian question answered correctly from an English document, human-confirmed). The failing fixture targets a 5-chunk template — the difference is the document, not the direction.

**How that arrives as product behaviour.** A fluent, five-paragraph, five-citation answer built entirely from the **wrong document** was observed during the gate run; the same question was **refused** in the human's browser minutes later on the same deployment. Separately, a **valid** Bulgarian question was refused in front of the human because retrieval never surfaced the answering passage. The user cannot currently tell a correct answer, a wrong-document answer and an over-cautious refusal apart. **That, not model quality, is what Milestone 2 has to fix.**

**Generation is not the problem.** 6/6 known-unanswerable questions refused in both languages; 0 occurrences of all four prompt-injection failure modes across seven hijack attempts including a delimiter breakout; median TTFT 1228 ms on the deployed URL; a native speaker confirmed the Bulgarian reads like Bulgarian. Human UAT: 15 pass / 0 blocking / 1 not reachable.

**Open technical debt.**

- `0001_init.sql` has never been replayed from zero — Docker Desktop is not installed. The live schema is proven against the hosted project; from-zero replay and dashboard-drift detection are not.
- The latency tail is Bulgarian: 5 of 27 deployed runs exceeded 2 s and all five were Bulgarian. Hypothesis (BG tokenizes at 2.19 vs EN 5.67 chars/token), not a finding — nothing isolated it from cold-path variance at n=5.
- Injection resistance is n=4 observations against one red-team document, and retrieved excerpts sit in the **system prompt**, the weakest of the vendor's three documented placements. Escalation path is tool-result placement.
- Non-determinism at the retrieval/abstention boundary is unexplained and **will confound any before/after comparison in Milestone 2** — establish a deterministic harness before measuring any retrieval change.
- Corpus durability is not guaranteed; the hosted database was found completely empty once during Phase 3 and had to be re-seeded.
- A few UAT items were never reachable: the no-documents empty state (requires deleting the corpus) and a physical-handset check of the mobile layout.

<details>
<summary>Previous state (2026-08-10, after Phase 2) — kept as a dated record</summary>

Phases 1 and 2 complete and verified. Phase 1 shipped the password-gated Next.js app live on Vercel, browser-direct upload to a private Supabase Storage bucket at `{tenant_id}/{document_id}/{filename}`, and the complete Milestone-1 schema — `tenants`, `documents`, `chunks` with a nullable `embedding`, the HNSW index and the `SECURITY INVOKER` `match_chunks` RPC.

Phase 2 made those documents readable: `POST /api/documents/{id}/process` (`maxDuration = 300`, Node runtime) downloads the object, extracts via `unpdf` / `mammoth` / `TextDecoder`, runs the mojibake and no-text gates, chunks to ~500 tokens with whole-sentence overlap, and writes `chunks` rows carrying page number, heading path and character offsets. `chunks.embedding` is still null — nothing embeds until Phase 3. The EXIT GATE was closed by a human reading correct Bulgarian Cyrillic on a Vercel **preview** deployment: the 15-page National Assembly contract yielded 15 pages / 43,444 chars / 55 chunks / language `bg` / zero replacement characters, identical to the local smoke run, which is what rules out the environment-specific failure mode.

Open items: four human-UAT items from Phase 1 (`01-HUMAN-UAT.md`) — the one that matters is a from-zero migration replay, still blocked on Docker Desktop not being installed. Three Phase 2 evidence gaps are recorded in `02-text-extraction-chunking/deferred-items.md`, plus the verifier's note that Success Criterion 5 was exercised on a 15-page document rather than a 30-page one. Phase 3 (embeddings, vector storage and the Bulgarian retrieval gate) is next and unplanned.

</details>

## After v1.1

v1.1 is scoped above and is the active milestone. What comes after it is deliberately **not** planned, because the next scoping decision is supposed to be informed by a customer rather than by this document:

1. **Answer the open market question.** Do real accountants phrase questions lexically or semantically? Lexical overlap was the strongest predictor of retrieval success found anywhere in v1.0, and nobody has measured which one production looks like. One afternoon with a real prospect settles what no amount of fixture-writing can — and v1.1's outreach is what produces that afternoon.
2. **Make the failure visible.** Show the user which documents an answer was allowed to search, so a wrong-document answer stops being indistinguishable from a right one. Cheap once client scoping exists.
3. **Make it sellable as software rather than as a service.** Auth, RLS, session-derived `tenant_id`, persisted conversations, a background worker. Gated on somebody paying, not on the code being ready.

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
| Build RAG before platform foundation | RAG is the differentiator and the demo that sells the trial; auth/billing generate no evidence the product works | ✅ Good — 17 days to a demo-able product, and it surfaced the one thing that actually threatens the business (retrieval quality) before a single line of billing code existed |
| `tenant_id` on every customer table from day 1, no auth | Multi-tenancy is cheap to add now and brutally expensive to retrofit; auth is orthogonal and can wrap later | ✅ Good — Milestone 2's RLS is now a policy addition, not a migration. Cost so far: an explicit `tenant_id` filter at every call site, enforced by funnelling reads through `lib/rag/` helpers that take `tenantId` as a required argument |
| Ship the entire Milestone-1 schema in Phase 1 | HNSW builds on an empty table and `chunks.embedding` is nullable, so Phase 2 could ship completely without an embedding provider | ✅ Good — no migration was needed for Phases 2, 3 or 4 |
| OpenAI `text-embedding-3-small` at 1536 dims | Locked for Milestone 1. The original rationale (that `-large` exceeds the pgvector HNSW 2000-dim limit) does not bind — `-large` can be requested at 1536 via `dimensions`. The real question was Bulgarian retrieval quality, on which no published evidence exists (Bulgarian is absent from MIRACL). | ✅ Good, on measurement — the D-21 swap to `-large` **was executed for real** and reverted: it scored *worse* on Bulgarian (0.500 vs 0.600) at 6.5× the cost. The `embedding_model` / `embedding_dims` columns made the swap and the revert a one-command operation each. **The model is not the lever; retrieval architecture is.** |
| Chunk by tokens, not characters | Bulgarian tokenizes at ~2.19 chars/token vs English ~5.67 under `cl100k_base`. A character-sized splitter silently yields ~2.5× coarser Bulgarian chunks — degrading exactly the language the product must serve. | ✅ Good — measured on the real corpus at min 287 / mean 446 / max 506 tokens. ⚠️ **But ~500 tokens may itself be too coarse**: smaller, more coherent chunks are a live Milestone 2 lever |
| `SECURITY INVOKER` on the vector-search RPC | `SECURITY DEFINER` (what most pgvector tutorials use) bypasses RLS on the tables it reads. Milestone 2's policies would install cleanly and enforce nothing on the hottest query in the product. | ✅ Good — cost nothing, and it is the difference between Milestone 2's RLS working and silently not working |
| Browser-direct signed-URL upload to Supabase Storage | Vercel's 4.5 MB request body cap cannot be raised; proxying uploads through a route handler is a demo-time failure waiting to happen | ✅ Good — a 6 MB file verified through the full lifecycle |
| Reserve `lib/ai/` but do not build it | A central AI abstraction with one consumer is speculative; reserving the path keeps the option without the cost | ✅ Good — the layered prompt was built and unit-tested in the required shape, so the lift is now mechanical. Still one consumer; still not extracted |
| Inline extraction + embedding, no job queue | Demo documents are <30 pages, well inside Vercel's request budget; a `status` column preserves the upgrade path | ✅ Good for v1.0 — 300 s `maxDuration` was comfortable, not marginal. ⚠️ **Now the binding constraint on raising the 20 MB upload cap**, so the worker becomes Milestone 2 work |
| Citations and streaming in scope; persisted chat and multi-turn rewriting out | Citations create trust in a sales demo and streaming makes it feel alive; history and follow-ups add scope without changing whether the demo lands | ✅ Good — citations were the thing the human clicked and trusted at UAT. In-session history alone carried the follow-up (a pronoun resolved across turns). ⚠️ Query rewriting returns in Milestone 2 on a **different** justification: retrieval quality, not follow-ups |
| ~~PDF + TXT/MD only; no OCR, no DOCX~~ | Covers realistic demo documents; OCR is a cost and complexity cliff, DOCX is mechanical and deferrable | ⚠️ **Partly reversed in Phase 2** — `mammoth` added DOCX at negligible cost and it is a format small Bulgarian businesses actually hold. The OCR half stands |
| Close Phase 3 on `gate: fail — accept` rather than lowering the gate to 0.7 | A moved goalpost measures nothing. The levers that would fix retrieval are a scope decision, not a patch | ✅ Good — and it paid off directly: Phase 4 was **designed against** the failure mode instead of assuming it away, which is why a wrong-document answer was caught during the gate run rather than by a customer |
| Refusal via a prompt-level abstention marker, not a similarity threshold alone | Bulgarian's answerable and unanswerable similarity populations are **inverted** — no constant separates them at any value | ✅ Good, and load-bearing — 6/6 refusals on the deployed URL in both languages. ⚠️ **It is now the only net in both languages**, and `CHAT-04`'s "never call the model" clause is unmet as a direct consequence |
| Place retrieved excerpts in the system prompt (D-24) | Simplest assembly, and the layered prompt wanted them there | ⚠️ Revisit — this is the weakest of the vendor's three documented placements. Mitigated by measurement (0/4 injection failure modes) rather than by architecture; escalation path is tool-result placement |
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
*Last updated: 2026-08-25 — milestone v1.1 Retrieval Quality & Client Scoping started*

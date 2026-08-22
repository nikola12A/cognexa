<!-- GSD:project-start source:PROJECT.md -->
## Project

**Cognexa**

Cognexa is an AI SaaS platform for small businesses — a digital assistant that automates daily work. The long-term product is a suite of AI agents (chat, email, phone), a per-company RAG knowledge base, process automation, and a modern SaaS dashboard with subscriptions, sold on a 14-day trial then €5–20+/month.

**Milestone 1 is deliberately not that product.** It is the RAG knowledge base alone: a company's documents go in, and the AI answers questions from them with citations. RAG is the core differentiator and the thing that sells the trial, so it gets built first and proven before any platform scaffolding (auth, billing, agents, integrations, voice) is added.

**Core Value:** A user uploads their company's documents and gets accurate, cited answers to questions about them — in Bulgarian and in English.

### Constraints

- **Tech stack — Frontend + API**: Next.js (App Router, TypeScript, Tailwind) on Vercel — locked. Single deployment target, API routes co-located with UI.
- **Tech stack — Data**: Supabase (Postgres + pgvector + Storage, and Auth later) — locked. One provider covers database, vector search, file storage, and future auth.
- **Tech stack — LLM**: OpenAI `gpt-5.4-mini` via `@ai-sdk/openai`, called with `reasoningEffort: 'none'` — locked 2026-08-22, replacing the vendor chosen on 2026-08-07. Answer generation quality is the product; the replacement was chosen on measurement (see `04-RESEARCH.md` § Amendment A-02), not preference. The effort value was corrected the same day (§ A-03): this model returns a 400 for `'minimal'`, and the supported set is `'none'`, `'low'`, `'medium'`, `'high'`, `'xhigh'`.
- **Tech stack — Embeddings**: OpenAI `text-embedding-3-small`, 1536 dims — locked. Multilingual (BG + EN) and under the pgvector HNSW dimension limit.
- **Architecture — Multi-tenancy**: every table holding customer data has `tenant_id uuid not null`, populated from `DEFAULT_TENANT_ID` until auth exists — Why: retrofitting tenancy into a live schema is the single most expensive refactor this project could face.
- **Architecture — Modularity**: all RAG logic lives under `lib/rag/`; `lib/ai/` is reserved and left empty — Why: keeps the future central AI layer a clean addition rather than an extraction.
- **Process — Incremental**: each phase independently testable before the next starts — Why: solo builder with no safety net from a team; broken intermediate states are unrecoverable time sinks.
- **Platform — Vercel request body cap**: 4.5 MB per request, infrastructure-level and **not configurable** — Why: this is the binding upload constraint, not duration. Files must go browser-direct to Supabase Storage via a signed upload URL; proxying bytes through a route handler works on a 3-page test PDF and fails mid-demo on a real one.
- **Platform — Vercel function duration**: 300s default on Hobby with Fluid Compute (not the ~60s originally assumed), but `maxDuration` must be set explicitly — Why: inline extraction + embedding of a 30-page document is comfortable, not marginal. This materially de-risks the no-job-queue decision.
<!-- GSD:project-end -->

<!-- GSD:stack-start source:research/STACK.md -->
## Technology Stack

## Executive Summary (the prescriptive answers)
| Open question | Answer | Confidence |
|---|---|---|
| PDF extraction | **`unpdf`** — zero native deps, 2.1 MB unpacked, serverless-first build of PDF.js | HIGH |
| Chunking | **Hand-rolled recursive splitter in `lib/rag/chunk.ts`, sized in *tokens* via `js-tiktoken`** — no LangChain | HIGH |
| Streaming | **Vercel AI SDK v7** (`ai` + `@ai-sdk/openai` + `@ai-sdk/react`) over a provider's own SDK | HIGH |
| Supabase client | **Plain `@supabase/supabase-js` with service-role key in route handlers. Do NOT add `@supabase/ssr` in Milestone 1** — add it in Milestone 2 with auth | HIGH |
| File upload | **Signed upload URL, browser → Supabase Storage directly.** Never proxy the file through a Next.js route handler | HIGH |
| HNSW params | `m = 16, ef_construction = 64` (defaults), `hnsw.ef_search = 100` pinned on the search function, `vector_cosine_ops` | HIGH |
| Migrations | **Supabase CLI migrations, committed to git.** Never author schema in the dashboard | HIGH |
## Recommended Stack
### Core Technologies
| Technology | Version | Status | Purpose | Why |
|---|---|---|---|---|
| **Next.js** | `16.3.0` | 🔒 LOCKED | App Router UI + route handlers | Locked. `latest` dist-tag is 16.3.0 and stable; engines `node >=20.9.0`. |
| **React** | `19.2.8` | ✅ CHOSEN | UI runtime | Required floor: `@ai-sdk/react@4` peer-requires `^19.2.1`. Do not pin below 19.2.1. |
| **TypeScript** | `7.0.2` | ✅ CHOSEN | Types | TS 7 (native/Go compiler) is now the `latest` tag. Big DX win on typecheck speed. **Risk: MEDIUM** — if any lint/codegen plugin misbehaves, fall back to the `6.x`/`5.9` line; nothing in this stack depends on TS7 semantics. |
| **Tailwind CSS** | `4.3.3` | 🔒 LOCKED | Styling | Locked. v4 uses the CSS-first `@import "tailwindcss"` config — no `tailwind.config.js` needed. |
| **Supabase (Postgres + pgvector + Storage)** | Platform | 🔒 LOCKED | DB, vector search, blobs | Locked. |
| **`@supabase/supabase-js`** | `2.112.2` | ✅ CHOSEN | DB + Storage client | Stay on the `2.x` `latest` tag. **Do not use `3.0.0-next.x`** — it is a `next` prerelease, not GA. |
| **pgvector** | `0.8.x` on Supabase (upstream latest `0.8.6`) | 🔒 LOCKED (ext) | Vector type + HNSW | Verify on your project: `select extversion from pg_extension where extname = 'vector';`. Need ≥ 0.7.0 for HNSW+`halfvec`; 0.8.0 adds iterative index scans (matters once you filter by `tenant_id`). **Confidence MEDIUM on the exact minor Supabase ships.** |
| **OpenAI `gpt-5.4-mini`** | API ID `gpt-5.4-mini` | 🔒 LOCKED (2026-08-22) | Answer generation | Reasoning model; it reasons by default, so the route pins `reasoningEffort: 'none'`. **CORRECTED 2026-08-22 after a live probe:** this model rejects `'minimal'` with a 400 on every call; the supported values are `'none'`, `'low'`, `'medium'`, `'high'`, `'xhigh'`. Reached through `openai.chat()`, NOT the bare callable — the callable is the Responses API and types `reasoningEffort` as a loose string. |
| **OpenAI `text-embedding-3-small`** | 1536 dims | 🔒 LOCKED | Embeddings | Locked. Verified limits: **8192 input tokens per item, up to 2048 items per request, 300,000 tokens total per request.** |
| **`openai`** | `7.4.0` | ✅ CHOSEN | Embeddings client | Official SDK. `engines: node >=22` — set Vercel Node runtime to 22.x. Only used for `embeddings.create`. |
### Supporting Libraries
| Library | Version | Status | Purpose | Notes |
|---|---|---|---|---|
| **`unpdf`** | `1.8.0` | ✅ CHOSEN | PDF → text | 2.1 MB unpacked, **zero runtime dependencies**. Bundles a Rolldown-built serverless PDF.js (v5.6.205) with `Promise.withResolvers`/`FinalizationRegistry` polyfills. Works on Node, Vercel Functions, Cloudflare Workers. |
| **`ai`** | `7.0.73` | ✅ CHOSEN | Streaming orchestration | `streamText`, `createUIMessageStream`, `createUIMessageStreamResponse`. |
| **`@ai-sdk/openai`** | `4.0.45` | ✅ CHOSEN | Generation provider for AI SDK | **Pin 4.0.45, not the `latest` 4.0.46.** 4.0.46 pins `@ai-sdk/provider-utils@5.0.29` while `ai@7.0.73` pins `5.0.28` — both EXACT, so 4.0.46 forces a second nested copy. 4.0.45 dedupes. Same trap 04-01 hit with `@ai-sdk/react`. |
| **`@ai-sdk/react`** | `4.0.76` | ✅ CHOSEN | `useChat` hook | Peer: react `^19.2.1`. Depends on ai@7.0.73 EXACTLY — do not pin ai lower or the tree duplicates it. |
| **`js-tiktoken`** | `1.0.21` | ✅ CHOSEN | Token counting for chunking | Pure JS (no WASM/native) → safe in serverless. `cl100k_base` is the tokenizer for `text-embedding-3-*`. **This is the single most important non-obvious dependency for a Bulgarian corpus** — see "Bulgarian tokenization" below. |
| **`zod`** | `4.4.3` | ✅ CHOSEN | Input validation on route handlers | AI SDK v7 peer-accepts `^3.25.76 \|\| ^4.1.8`. Use v4. |
| **`react-markdown`** | `10.1.0` | ✅ CHOSEN | Render the model's markdown answer | Peer: react `>=18`. Only needed for the chat bubble. |
| **remark-gfm** | 4.0.1 | ✅ CHOSEN | Markdown tables in the streamed answer | Without it a model-emitted table renders as literal pipe lines. Verified with react-markdown@10. |
| **unist-util-visit** | 5.1.0 | ✅ CHOSEN | The [n] citation-marker rehype plugin | Splits text nodes after parsing; a raw-string regex corrupts code fences. |
### Development Tools
| Tool | Version | Purpose | Notes |
|---|---|---|---|
| **Supabase CLI** (`supabase` npm) | `2.111.0` | Migrations, local Postgres, typegen | Install as a devDependency so the version is pinned per-project, not global. |
| `supabase gen types typescript` | (CLI subcommand) | Generate `Database` types | Regenerate after every migration; feeds `createClient<Database>()`. |
| Vercel CLI | latest | `vercel env pull` for local `.env.local` | Keeps secrets out of git. |
## Installation
# Framework (locked)
# Data + AI
# RAG pipeline
# UI
# Dev
## Decision Detail — the OPEN items
### 1. PDF extraction → `unpdf` (HIGH confidence)
| Package | Version | Unpacked size | Runtime deps | Verdict |
|---|---|---|---|---|
| **`unpdf`** | 1.8.0 | **2.1 MB** | **none** | ✅ **Use this** |
| `pdf-parse` | 2.4.5 | **21.3 MB** | `pdfjs-dist@5.4.296`, **`@napi-rs/canvas@0.1.80`** | ❌ Avoid |
| `pdfjs-dist` | 6.2.108 | **34.5 MB** | — | ❌ Avoid directly |
| `pdf2json` | 4.0.3 | — | — | ❌ Avoid |
- `pdf-parse` v2 is a *different maintainer's* republish of the abandoned original (`mehmet-kozan/pdf-parse`). It pulls in **`@napi-rs/canvas`, a prebuilt native binary**. Native `.node` binaries are the classic cause of silent Vercel build/runtime failures and they inflate the function bundle toward the 250 MB cap for zero benefit — you need text, not rasterization.
- `pdfjs-dist` v6 requires `node >=22.13.0` and its default build assumes DOM/canvas globals; the legacy build throws "this module requires Node.js APIs" in edge-ish runtimes.
- `unpdf` is maintained by UnJS and explicitly positions itself as the successor to `pdf-parse`, shipping a serverless-optimized PDF.js build.
### 2. Chunking → hand-rolled, token-sized. No framework. (HIGH confidence)
| Language | Characters | Tokens | chars/token |
|---|---|---|---|
| English | 153 | 27 | **5.67** |
| Bulgarian | 136 | 62 | **2.19** |
### 3. Streaming → Vercel AI SDK v7 over a provider's own SDK (HIGH confidence)
### 4. Supabase clients → plain `supabase-js`, service role, server-only (HIGH confidence)
- Install `server-only` (`npm i server-only`) and import it at the top of `admin.ts`. This turns a catastrophic key leak into a build error.
- The service-role key **must not** live under a `NEXT_PUBLIC_` name. Ever.
- Because service role bypasses RLS, **every query in `lib/rag/` must filter `tenant_id` explicitly in application code.** There is no database safety net until Milestone 2. Funnel all reads/writes through `lib/rag/` helpers that take `tenantId` as a required argument, so the filter cannot be forgotten at a call site.
### 5. File upload → signed upload URL, browser-direct (HIGH confidence)
### 6. pgvector / HNSW parameters (HIGH confidence on parameters)
- **You must query via `.rpc()`.** `supabase-js` has no query-builder syntax for `<=>`. Retrieval lives in `lib/rag/retrieve.ts` calling `supabaseAdmin.rpc('match_chunks', {...})`.
- **Serialize embeddings as a string when crossing PostgREST.** A JS `number[]` arrives as a JSON array, which Postgres will not implicitly cast to `vector`. Send `JSON.stringify(embedding)` for both inserts and the RPC parameter. *(MEDIUM confidence — behavior has varied across PostgREST versions; verify once in Phase 2 and then never think about it again. `JSON.stringify` is the safe form in every version.)*
- Because you filter by `tenant_id` **and** use an HNSW index, pgvector ≥ 0.8's **iterative scans** matter as soon as there are multiple tenants: without them, post-filtering can return fewer than `limit` rows. Not an issue at one tenant, but note it for Milestone 2: `set hnsw.iterative_scan = 'relaxed_order'`.
### 7. Migrations → Supabase CLI, in git (HIGH confidence)
# ...author SQL by hand...
## Alternatives Considered
| Recommended | Alternative | When the alternative wins |
|---|---|---|
| `unpdf` | `pdfjs-dist` directly | You need page rendering to images (OCR fallback, thumbnails). Out of scope per PROJECT.md. |
| `unpdf` | `pdf-parse@2` | Never for this project. Only if you need its table-extraction features and are on a long-running server, not serverless. |
| Hand-rolled splitter | `@langchain/textsplitters` | You adopt LangChain wholesale for agents/retrievers later. Even then, port the splitter — it's the cheapest piece to own. |
| Hand-rolled splitter | Semantic / late chunking | Corpus grows past ~50 documents and retrieval quality plateaus. A Milestone-3 quality upgrade, not an MVP concern. |
| Vercel AI SDK | The `openai` package's own streaming client | You need a provider feature the AI SDK has not surfaced yet (rare), or you are deliberately minimizing dependencies on a non-streaming endpoint. The package is already installed for embeddings, so this is a genuine option — but `tests/llm-boundary.test.mjs` forbids it outside `lib/rag/embed/`, deliberately. |
| `supabase-js` + service role | `@supabase/ssr` | Milestone 2, the moment auth exists. Then both coexist. |
| Signed upload URL | Route-handler proxy | Only if you must inspect/transform bytes before they land — and even then, do it in the processing step after upload. |
| HNSW | IVFFlat | Never here. IVFFlat needs data present at build time and degrades as rows are added — wrong for a corpus that grows one upload at a time. |
| Supabase CLI migrations | Drizzle Kit / Prisma Migrate | You adopt that ORM for the whole app. Mixing migration tools with Supabase is a known source of drift. |
## What NOT to Use
| Avoid | Why | Use instead |
|---|---|---|
| `pdf-parse` (either lineage) | v1 is abandoned with a well-known test-file-read bug at import; v2 pulls the native `@napi-rs/canvas` binary and 21 MB into your Lambda bundle | `unpdf` |
| `pdfjs-dist` as a direct dep | 34.5 MB, `node >=22.13`, DOM/canvas assumptions, worker configuration pain in bundlers | `unpdf` (which vendors a serverless PDF.js build) |
| `langchain` / `@langchain/core` | 7.6 MB peer dependency and a framework upgrade treadmill to obtain a recursive text splitter you can write in ~120 lines | `lib/rag/chunk.ts` + `js-tiktoken` |
| `llamaindex` | Full framework; would own your pipeline, contradicting the "all RAG logic in `lib/rag/`" constraint | Same |
| `@supabase/auth-helpers-nextjs@0.15.0` | Superseded; `@supabase/ssr` is the supported path | `@supabase/ssr` — and only in Milestone 2 |
| `@supabase/supabase-js@3.0.0-next.x` | Prerelease on the `next` tag, not GA | `2.112.2` |
| `tiktoken` (WASM build) | WASM init adds cold-start cost and bundler friction on Vercel | `js-tiktoken` (pure JS) |
| Edge runtime for the RAG routes | `openai@7` declares `node >=22`; the service-role Postgres path and unpdf are happier on Node; edge caps streaming at 300 s with a 25 s first-byte rule | `export const runtime = 'nodejs'` |
| `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY` | Total data compromise | `SUPABASE_SERVICE_ROLE_KEY` + `import 'server-only'` |
| `text-embedding-3-large` | 3072 dims exceeds pgvector's 2000-dim HNSW cap for `vector` | Locked choice `-3-small` is correct (would need `halfvec`, 4000-dim cap, to use large) |
| An ORM (Prisma/Drizzle) | Duplicates `supabase gen types`, adds a second migration authority, no help with `<=>` | Generated types + RPC |
## Stack Patterns by Variant
- Move step 3 (process) behind a queue. The `status` column already exists, so this is a handler swap, not a migration.
- Candidates: Vercel Workflows (no duration limit, same platform), or Supabase Edge Functions triggered by a Storage webhook. Prefer Workflows — one less runtime.
- The HNSW index is functionally decorative; a sequential scan is exact and fast. Create it anyway (it's a stated requirement and costs nothing), but do not spend time tuning it.
- Bump `maxDuration` past 300 s only if you actually observe timeouts. Active-CPU billing means waiting on OpenAI I/O is nearly free; a generous ceiling is cheap insurance.
## Version Compatibility
| Package | Compatible with | Notes |
|---|---|---|
| `next@16.3.0` | `react@^19.0.0`, `node >=20.9.0` | Use **Node 22.x** on Vercel — `openai@7` requires `>=22`. |
| `@ai-sdk/react@4.0.76` | `react ^18 \|\| ~19.0.1 \|\| ~19.1.2 \|\| ^19.2.1` | **React must be ≥ 19.2.1.** `19.2.8` satisfies. |
| `ai@7.0.73` / `@ai-sdk/openai@4.0.45` | `zod ^3.25.76 \|\| ^4.1.8` | Both resolve `@ai-sdk/provider@4.0.7` / `provider-utils@5.0.28` — verify with `npm ls @ai-sdk/provider-utils`, which must show ONE version and `deduped` everywhere. |
| `openai@7.4.0` | `node >=22.0.0` | Set the Vercel Node.js version explicitly. |
| `pdfjs-dist@6` | `node >=22.13` | Irrelevant if you use `unpdf` — noted so nobody adds it "just to be safe." |
| `pgvector 0.7+` | `vector` ≤ 2000 dims for HNSW | 1536 fits with margin. |
| `@langchain/textsplitters@1.0.1` | peer `@langchain/core@^1.0.0` (7.6 MB) | The reason it's rejected. |
## Open Questions / Verify in Phase 1
## Sources
- [ai-sdk.dev — OpenAI provider](https://ai-sdk.dev/providers/ai-sdk-providers/openai) — `gpt-5.4-mini` on both the chat and responses surfaces; `providerOptions.openai.reasoningEffort`. **HIGH**
- Local measurement 2026-08-22 (quick task 260822-rk7, Gate 0) — three candidate models over the real prompt and real retrieved chunks: marker at position 0, false-refusal rate, TTFT distribution. **HIGH** (directly reproducible; local machine, NOT the deployed URL).
- [ai-sdk.dev — Next.js App Router getting started](https://ai-sdk.dev/docs/getting-started/nextjs-app-router) — route handler + `useChat` pattern. **HIGH**
- [Vercel — Functions Limits](https://vercel.com/docs/functions/limitations) (last updated 2026-07-01) — 300 s default duration under Fluid Compute, 2 GB Hobby memory, **4.5 MB body cap**, 250 MB bundle cap. **HIGH**
- [pgvector GitHub](https://github.com/pgvector/pgvector) — v0.8.6; `m`=16 / `ef_construction`=64 defaults, `hnsw.ef_search`, 2000-dim index cap, iterative scans. **HIGH**
- [Supabase Docs — HNSW indexes](https://supabase.com/docs/guides/ai/vector-indexes/hnsw-indexes) — dimension limits, pgvector ≥ 0.7.0. **HIGH**
- [Supabase Docs — pgvector extension](https://supabase.com/docs/guides/database/extensions/pgvector) — `create extension vector with schema extensions`, `extensions.vector(n)` type qualification. **HIGH**
- [Supabase Docs — Database migrations](https://supabase.com/docs/guides/deployment/database-migrations) — CLI command set. **HIGH**
- [Supabase Discussion #30739 — Service role in Next.js backend](https://github.com/orgs/supabase/discussions/30739) — SSR client cookies override service role; use plain `createClient`. **MEDIUM** (maintainer/community, consistent with docs)
- [Supabase Blog — Storage v3 resumable uploads](https://supabase.com/blog/storage-v3-resumable-uploads) — presigned upload URL model. **HIGH**
- [unjs/unpdf GitHub](https://github.com/unjs/unpdf) — API, bundled PDF.js 5.6.205 serverless build, runtime support, `mergePages`. **HIGH**
- npm registry metadata (`npm view`, queried 2026-08-07) — all versions, `dist-tags`, `dependencies`, `peerDependencies`, `dist.unpackedSize`. **HIGH**
- Local measurement with `js-tiktoken@1.0.21`, `cl100k_base` — BG 2.19 vs EN 5.67 chars/token. **HIGH** (directly reproducible)
- [OpenAI API Reference — Create embeddings](https://platform.openai.com/docs/api-reference/embeddings/create) — 8192 tokens/input, 2048 inputs/request, 300k tokens/request, `dimensions` param. **HIGH**
- [dev.to — Why unpdf beats pdf-parse on Vercel](https://dev.to/chudi_nnorukam/serverless-pdf-processing-why-unpdf-beats-pdf-parse-2jji) / [buildwithmatija — Process PDFs on Vercel (2026)](https://www.buildwithmatija.com/blog/process-pdfs-on-vercel-serverless-guide) — corroborating field reports. **LOW individually**, but consistent with the package metadata above.
<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->
## Conventions

Conventions not yet established. Will populate as patterns emerge during development.
<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->
## Architecture

Architecture not yet mapped. Follow existing patterns found in the codebase.
<!-- GSD:architecture-end -->

<!-- GSD:workflow-start source:GSD defaults -->
## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd:quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd:debug` for investigation and bug fixing
- `/gsd:execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->



<!-- GSD:profile-start -->
## Developer Profile

> Profile not yet configured. Run `/gsd:profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

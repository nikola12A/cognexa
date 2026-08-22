# Stack Research

**Domain:** Multilingual (BG + EN) document-RAG SaaS on Next.js + Supabase/pgvector + OpenAI
**Researched:** 2026-08-07
**Confidence:** HIGH on locked items and PDF/streaming/upload decisions; MEDIUM on exact Supabase-side pgvector version and PostgREST vector-parameter serialization (flagged inline).

> **Amendment — 2026-08-22 (quick task 260822-rk7).** The generation vendor and model in this
> document were replaced. The affected rows, the install command, § 3 Streaming and two Sources
> bullets were corrected IN PLACE rather than annotated, because this file is the generation
> source for the project instruction file's stack block — the region delimited by the marker
> `<!-- GSD:stack-start source:research/STACK.md -->` — and a stale row here reappears as an
> instruction. The prior text survives verbatim at
> `git show d9ebf89:.planning/research/STACK.md`, and the decision and its evidence are recorded
> in `.planning/phases/04-rag-chat-citations-the-refusal-gate/04-RESEARCH.md` § Amendment A-02,
> which names what was replaced. Everything else in this document — PDF extraction, chunking,
> Supabase, pgvector, embeddings, migrations — is unchanged and still current.

> **Second amendment — same day, 2026-08-22.** The replacement above named the wrong
> `reasoningEffort` value. `'minimal'` is rejected by `gpt-5.4-mini` with a 400 on every call; the
> shipped value is `'none'`, and the supported set is `'none'`, `'low'`, `'medium'`, `'high'`,
> `'xhigh'`. The model row, § 3 Streaming and Open Question 4 are corrected in place. The Gate 0
> numbers quoted in § 3 stand, but their provenance was also stated wrongly: the probe that took
> them requested `'minimal'` and silently retried with the parameter OMITTED, so they were measured
> omitted — behaviourally the same as `'none'` (zero reasoning tokens), not a measurement of
> `'none'`. Full account, including the live re-measurement, in `04-RESEARCH.md` § Amendment A-03.

> **Legend:** 🔒 **LOCKED** = decided by the user, not up for debate, researched only for correct usage. ✅ **CHOSEN** = recommendation made by this research.

---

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

**One correction to `PROJECT.md`:** the constraint "Vercel request duration caps (~60s)" is **stale**. With Fluid Compute (default-on for new projects), Vercel Functions now default to **300 s on Hobby and Pro** (Pro max 800 s). Inline extraction + embedding for a 30-page document has ~5 minutes of headroom, not 60 seconds. This materially de-risks the "no job queue" decision. See [Vercel Functions Limits](https://vercel.com/docs/functions/limitations).

---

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

### Development Tools

| Tool | Version | Purpose | Notes |
|---|---|---|---|
| **Supabase CLI** (`supabase` npm) | `2.111.0` | Migrations, local Postgres, typegen | Install as a devDependency so the version is pinned per-project, not global. |
| `supabase gen types typescript` | (CLI subcommand) | Generate `Database` types | Regenerate after every migration; feeds `createClient<Database>()`. |
| Vercel CLI | latest | `vercel env pull` for local `.env.local` | Keeps secrets out of git. |

---

## Installation

```bash
# Framework (locked)
npx create-next-app@latest cognexa --typescript --tailwind --app --eslint

# Data + AI — the three AI SDK packages are EXACT pins, not ranges. `@ai-sdk/openai@^4.0.45`
# resolves to 4.0.46, which pins @ai-sdk/provider-utils@5.0.29 while ai@7.0.73 pins 5.0.28 —
# both EXACT, so one caret quietly forces a second nested copy into the tree.
npm install @supabase/supabase-js@^2.112.2 \
            openai@^7.4.0 \
            ai@7.0.73 @ai-sdk/openai@4.0.45 @ai-sdk/react@4.0.76

# RAG pipeline
npm install unpdf@^1.8.0 js-tiktoken@^1.0.21 zod@^4.4.3

# UI
npm install react-markdown@^10.1.0

# Dev
npm install -D supabase@^2.111.0 typescript@^7.0.2
```

**Deliberately NOT installed:** `langchain`, `@langchain/core`, `@langchain/textsplitters`, `llamaindex`, `pdf-parse`, `pdfjs-dist`, `@supabase/ssr`, any ORM (Drizzle/Prisma).

**Deliberately NOT USED for generation:** the `openai` package's own streaming client. It IS installed — but only `embeddings.create` is called from it, from `lib/rag/embed/` alone. Generation goes through the AI SDK provider for the reasons in § 3. Since 2026-08-22 one vendor serves both jobs, so this separation is no longer enforced by the billing account and is enforced by `tests/llm-boundary.test.mjs` instead.

---

## Decision Detail — the OPEN items

### 1. PDF extraction → `unpdf` (HIGH confidence)

Hard numbers, from npm registry metadata:

| Package | Version | Unpacked size | Runtime deps | Verdict |
|---|---|---|---|---|
| **`unpdf`** | 1.8.0 | **2.1 MB** | **none** | ✅ **Use this** |
| `pdf-parse` | 2.4.5 | **21.3 MB** | `pdfjs-dist@5.4.296`, **`@napi-rs/canvas@0.1.80`** | ❌ Avoid |
| `pdfjs-dist` | 6.2.108 | **34.5 MB** | — | ❌ Avoid directly |
| `pdf2json` | 4.0.3 | — | — | ❌ Avoid |

- `pdf-parse` v2 is a *different maintainer's* republish of the abandoned original (`mehmet-kozan/pdf-parse`). It pulls in **`@napi-rs/canvas`, a prebuilt native binary**. Native `.node` binaries are the classic cause of silent Vercel build/runtime failures and they inflate the function bundle toward the 250 MB cap for zero benefit — you need text, not rasterization.
- `pdfjs-dist` v6 requires `node >=22.13.0` and its default build assumes DOM/canvas globals; the legacy build throws "this module requires Node.js APIs" in edge-ish runtimes.
- `unpdf` is maintained by UnJS and explicitly positions itself as the successor to `pdf-parse`, shipping a serverless-optimized PDF.js build.

**Prescribed usage** (`lib/rag/extract.ts`):

```ts
import { extractText, getDocumentProxy } from 'unpdf';

export async function extractPdfText(bytes: Uint8Array) {
  const pdf = await getDocumentProxy(bytes);
  // mergePages: false → string[] (one per page). Keep pages separate so a
  // chunk can carry a real page number into the citation.
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  return { totalPages, pages: text as string[] };
}
```

Keeping `mergePages: false` is not incidental — **page numbers are a citation feature**, and you cannot recover them after merging. TXT/MD files skip this path entirely (`new TextDecoder('utf-8').decode(bytes)`).

**Route config required:**

```ts
export const runtime = 'nodejs';   // not 'edge'
export const maxDuration = 300;    // Fluid Compute default; be explicit
```

### 2. Chunking → hand-rolled, token-sized. No framework. (HIGH confidence)

**Do not install LangChain.** `@langchain/textsplitters@1.0.1` is itself only 104 KB, but it **peer-depends on `@langchain/core@^1.0.0`, which is 7.6 MB unpacked** — a ~73x size multiplier on the payload, plus a major-version upgrade treadmill, to obtain roughly 120 lines of "split on `\n\n`, then `\n`, then ` `, then chars, with overlap." `llamaindex@0.12.1` is a far heavier full-framework commitment and is flatly wrong for a 4-phase MVP.

The framework's real value is its *integrations* (loaders, vector stores, retrievers, agents). You are using none of them — you already own the loader (`unpdf`), the vector store (pgvector via RPC), and the generation layer (AI SDK). You would be paying the whole framework's tax for its least valuable component.

**The Bulgarian tokenization finding (this is the important part).**

I measured `cl100k_base` (the tokenizer `text-embedding-3-small` uses) on equivalent BG/EN sentences:

| Language | Characters | Tokens | chars/token |
|---|---|---|---|
| English | 153 | 27 | **5.67** |
| Bulgarian | 136 | 62 | **2.19** |

Bulgarian Cyrillic costs **~2.6x more tokens per character** than English. Consequence: a character-based splitter tuned to "1000 characters" produces ~180-token chunks in English and ~460-token chunks in Bulgarian *from the same config*. That silently makes Bulgarian retrieval coarser and less precise — exactly the failure mode that would make the demo look worse in Bulgarian than in English, which is the opposite of what this product needs.

**Therefore: size chunks in tokens, not characters.**

```ts
// lib/rag/chunk.ts
import { getEncoding } from 'js-tiktoken';
const enc = getEncoding('cl100k_base');

export const CHUNK_TOKENS = 400;   // ~1 short paragraph; comfortably < 8191 cap
export const OVERLAP_TOKENS = 60;  // ~15% — enough to survive a sentence split
```

Recommended separator ladder (recursive, in order): `\n\n` → `\n` → `. ` / `. ` (BG uses the same full stop) → ` ` → hard character cut. Instantiate the encoder **once at module scope** — `getEncoding` is not free and re-creating it per chunk will dominate your CPU time.

**Also embed the parent document title into each chunk's embedded text** (e.g. `"[{filename} · p.{page}]\n{chunkText}"`). With a small corpus this measurably improves cross-lingual retrieval and costs almost nothing.

### 3. Streaming → Vercel AI SDK v7 over a provider's own SDK (HIGH confidence)

A provider's own SDK streams perfectly well — and since 2026-08-22 this project already has one installed for embeddings, so "one fewer dependency" is not even an argument for it any more. Choosing it for generation still means hand-writing: the `ReadableStream` plumbing, SSE framing, the client-side incremental parser, abort/cancel handling, error propagation mid-stream, and a bespoke channel for citation metadata. That is real, fiddly, demo-breaking surface area for a solo builder.

AI SDK v7 gives you `useChat` on the client and `streamText` on the server with all of that solved, and — critically for this project — **typed data parts**, which is the clean way to ship citations alongside the token stream instead of inventing a delimiter hack.

```ts
// app/api/chat/route.ts
import { openai } from '@ai-sdk/openai';
import { streamText, createUIMessageStream, createUIMessageStreamResponse } from 'ai';

export const runtime = 'nodejs';
export const maxDuration = 300;

const stream = createUIMessageStream({
  execute: async ({ writer }) => {
    const sources = await retrieve(question);              // lib/rag/retrieve.ts
    writer.write({ type: 'data-sources', data: sources });  // citations, before tokens
    const result = streamText({
      model: openai.chat('gpt-5.4-mini'),                   // .chat(), NOT the bare callable
      system: buildSystemPrompt(sources),
      messages,
      providerOptions: { openai: { reasoningEffort: 'none' } },  // NOT 'minimal' — 400s here
    });
    writer.merge(result.toUIMessageStream());
  },
});
return createUIMessageStreamResponse({ stream });
```

**Set `reasoningEffort: 'none'` explicitly, and reach the model through `openai.chat()` rather than the bare callable.** This model family reasons by default, and the reasoning is billed and timed AHEAD of the first visible token with its summary omitted — so the latency is invisible in the stream and looks exactly like a network problem. For grounded extractive Q&A over retrieved chunks that reasoning buys little accuracy, and time-to-first-token is precisely what makes a live sales demo feel alive or feel broken.

**`'none'` — and this was got wrong once, at the cost of an entire shipped plan.** `gpt-5.4-mini` rejects `'minimal'` with a 400: *"Unsupported value: 'reasoning_effort' does not support 'minimal' with this model. Supported values are: 'none', 'low', 'medium', 'high', and 'xhigh'."* A route that sends `'minimal'` fails on EVERY question, answerable and unanswerable alike, while typecheck, the whole test suite, the production build and every offline self-test stay green — because none of them makes a network call. The bare callable resolves to the Responses API, whose provider-options schema types `reasoningEffort` as a loose string, so a misspelling there compiles and silently restores the default effort; the chat surface types it as a literal union, making a misspelling a build error. Know exactly what that buys: the union is FAMILY-WIDE, it contains `'minimal'`, and no type in the SDK knows which values a specific model accepts. It catches typos. Only a live call catches unsupported-for-this-model.

Measured 2026-08-22 on the real prompt over real retrieved chunks: median 688 ms to first token, 18/18 abstention markers at position 0, 0/14 false refusals — from a LOCAL machine, not the deployed URL. **Provenance, spelled out because it was misstated once:** that probe requested `'minimal'` and, on error, silently retried the same request with the parameter OMITTED, logging nothing about which path it took — so those numbers were measured with `reasoningEffort` OMITTED, never with `'minimal'`. Omitted and `'none'` both yield zero reasoning tokens, so the behaviour transfers; the table is still not a measurement of `'none'`. `'none'` itself was re-measured live through the route against a local dev server on 2026-08-22: 6/6 known-unanswerable questions refused via gate 2, 9/9 answerable controls answered, median TTFT 811 ms — that figure passes through retrieval and Next.js, so it is not comparable with the 688 ms above. The deployed URL is still unmeasured.

*Lock-in note, stated honestly:* the AI SDK is a Vercel-controlled abstraction that has shipped v5 → v6 → v7 in relatively quick succession. That churn is real. It is still the right call here because the streaming/citation surface you'd otherwise hand-roll is larger than the migration cost, and the provider is swappable behind one line.

*Amended 2026-08-22:* the provider was in fact swapped, so that last clause is now a tested claim rather than a hopeful one — and it held only for the model call itself. The surrounding docblocks, the env-var name, the boundary test and three measuring instruments all carried assumptions about the previous vendor. Budget a day, not a line.

### 4. Supabase clients → plain `supabase-js`, service role, server-only (HIGH confidence)

**Milestone 1 has no auth. `@supabase/ssr` exists to synchronize *auth cookies* between server and client. With no auth, it is pure overhead — and worse, it is actively wrong for your use case:** an SSR client attaches the request's cookie session, which *overrides* the service role. You cannot use `@supabase/ssr` and the service-role key together.

Prescribed three-file layout:

```
lib/supabase/admin.ts    // service role — server-only, used by ALL route handlers
lib/supabase/browser.ts  // anon key — only for uploadToSignedUrl from the client
```

```ts
// lib/supabase/admin.ts
import 'server-only';                       // build-time guard against leaking the key
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/supabase/types';

export const supabaseAdmin = createClient<Database>(
  process.env.SUPABASE_URL!,                // NOT NEXT_PUBLIC_
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
```

- Install `server-only` (`npm i server-only`) and import it at the top of `admin.ts`. This turns a catastrophic key leak into a build error.
- The service-role key **must not** live under a `NEXT_PUBLIC_` name. Ever.
- Because service role bypasses RLS, **every query in `lib/rag/` must filter `tenant_id` explicitly in application code.** There is no database safety net until Milestone 2. Funnel all reads/writes through `lib/rag/` helpers that take `tenantId` as a required argument, so the filter cannot be forgotten at a call site.

**Milestone 2 migration path:** add `@supabase/ssr@0.12.4` for the user-scoped client + middleware, turn on RLS with `tenant_id = auth.jwt()->>'tenant_id'` policies, and demote most route handlers from admin to user-scoped. `admin.ts` survives for genuinely privileged operations. This is additive — nothing written now needs to be unwound.

### 5. File upload → signed upload URL, browser-direct (HIGH confidence)

**Vercel's request body limit is 4.5 MB and it is infrastructure-level — no config bypasses it.** A 30-page PDF with images can exceed that. Proxying uploads through a route handler also burns function memory and duration on pure byte-shuffling.

Prescribed three-step flow:

1. `POST /api/documents` — route handler (service role) inserts the `documents` row (`status: 'uploaded'`, `tenant_id`), then calls `supabaseAdmin.storage.from('documents').createSignedUploadUrl(path)`. Returns `{ documentId, path, token }`.
2. Browser calls `supabaseBrowser.storage.from('documents').uploadToSignedUrl(path, token, file)`. **The bytes never touch Vercel.**
3. Browser calls `POST /api/documents/{id}/process` — downloads from Storage server-side, extracts, chunks, embeds, inserts, flips `status` to `ready` (or `failed`).

Signed upload URLs expire in ~2 hours — irrelevant here, but make step 2 immediate anyway. Set a bucket-level file size limit and MIME allowlist (`application/pdf`, `text/plain`, `text/markdown`) in Supabase; do not rely solely on client-side validation.

This split also gives Phase separability for free: step 3 is the entire "processing" phase and is independently testable by POSTing to it against an already-uploaded file.

### 6. pgvector / HNSW parameters (HIGH confidence on parameters)

Verified against pgvector upstream: `m` default **16**, `ef_construction` default **64** (must be ≥ `2*m`), `hnsw.ef_search` default **40**. Index dimension cap for `vector` is **2000** — 1536 fits, which is exactly why `-3-small` was locked over `-3-large` (3072).

For a Milestone-1 corpus (order 10²–10⁴ chunks), **the defaults are correct and tuning them is premature.** The "production" advice you'll find recommending `m=32, ef_construction=400, ef_search=200` is written for millions of vectors; at your scale it only slows index builds. Raise `ef_search`, not `m`, if recall disappoints — it's a runtime knob requiring no rebuild.

```sql
create extension if not exists vector with schema extensions;

create table chunks (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null,
  document_id  uuid not null references documents(id) on delete cascade,
  chunk_index  int  not null,
  page         int,
  content      text not null,
  token_count  int  not null,
  embedding    extensions.vector(1536) not null,
  created_at   timestamptz not null default now()
);

create index chunks_embedding_hnsw
  on chunks using hnsw (embedding extensions.vector_cosine_ops)
  with (m = 16, ef_construction = 64);

create index chunks_tenant_doc on chunks (tenant_id, document_id);
```

Use **`vector_cosine_ops` / `<=>`**. OpenAI embeddings are L2-normalized so inner product is mathematically equivalent, but cosine keeps `1 - distance` readable as a similarity score you can threshold and display.

**Pin `ef_search` on the function, not per-query.** PostgREST gives you no place to run `SET LOCAL`, so attach it as a function attribute:

```sql
create or replace function match_chunks(
  p_tenant_id  uuid,
  p_embedding  extensions.vector(1536),
  p_match_count int default 8
)
returns table (id uuid, document_id uuid, page int, content text, similarity float)
language sql stable
set hnsw.ef_search = 100          -- <<< the knob, applied to every call
as $$
  select c.id, c.document_id, c.page, c.content,
         1 - (c.embedding <=> p_embedding) as similarity
  from chunks c
  where c.tenant_id = p_tenant_id
  order by c.embedding <=> p_embedding
  limit p_match_count;
$$;
```

Two gotchas worth pre-empting:

- **You must query via `.rpc()`.** `supabase-js` has no query-builder syntax for `<=>`. Retrieval lives in `lib/rag/retrieve.ts` calling `supabaseAdmin.rpc('match_chunks', {...})`.
- **Serialize embeddings as a string when crossing PostgREST.** A JS `number[]` arrives as a JSON array, which Postgres will not implicitly cast to `vector`. Send `JSON.stringify(embedding)` for both inserts and the RPC parameter. *(MEDIUM confidence — behavior has varied across PostgREST versions; verify once in Phase 2 and then never think about it again. `JSON.stringify` is the safe form in every version.)*
- Because you filter by `tenant_id` **and** use an HNSW index, pgvector ≥ 0.8's **iterative scans** matter as soon as there are multiple tenants: without them, post-filtering can return fewer than `limit` rows. Not an issue at one tenant, but note it for Milestone 2: `set hnsw.iterative_scan = 'relaxed_order'`.

### 7. Migrations → Supabase CLI, in git (HIGH confidence)

Dashboard-authored SQL is unreproducible, unreviewable, and invisible to your future self. Use the CLI, commit `supabase/migrations/*.sql`.

```bash
npx supabase init
npx supabase link --project-ref <ref>
npx supabase migration new create_documents_and_chunks
# ...author SQL by hand...
npx supabase db reset          # rebuild local from scratch — verifies migrations replay
npx supabase db push           # apply to the linked remote
npx supabase gen types typescript --linked > lib/supabase/types.ts
```

`db reset` replaying cleanly from zero is the actual test that your migrations are sound; run it before every push. Use `supabase db diff` only to *rescue* changes accidentally made in the dashboard — never as the primary authoring path.

Skip an ORM entirely (Drizzle/Prisma). `supabase gen types` + `createClient<Database>()` already gives end-to-end type safety, and the one query that matters (vector search) is raw SQL in an RPC that no ORM would help with.

---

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

---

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

---

## Stack Patterns by Variant

**If documents grow past ~30 pages or ~100 pages total:**
- Move step 3 (process) behind a queue. The `status` column already exists, so this is a handler swap, not a migration.
- Candidates: Vercel Workflows (no duration limit, same platform), or Supabase Edge Functions triggered by a Storage webhook. Prefer Workflows — one less runtime.

**If retrieval quality disappoints on Bulgarian:**
1. Raise `hnsw.ef_search` 100 → 250 (free, no rebuild).
2. Add a Postgres FTS column and do hybrid search with reciprocal-rank fusion. Note: `to_tsvector('simple', ...)` for Bulgarian — Postgres ships no Bulgarian stemmer, so `'simple'` (no stemming) is the honest configuration.
3. Only then consider re-ranking or a different embedding model.

**If the corpus stays under ~1,000 chunks:**
- The HNSW index is functionally decorative; a sequential scan is exact and fast. Create it anyway (it's a stated requirement and costs nothing), but do not spend time tuning it.

**If you move to Vercel Pro:**
- Bump `maxDuration` past 300 s only if you actually observe timeouts. Active-CPU billing means waiting on OpenAI I/O is nearly free; a generous ceiling is cheap insurance.

---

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

---

## Open Questions / Verify in Phase 1

1. **Exact pgvector minor on your Supabase project** — run `select extversion from pg_extension where extname='vector';`. Need ≥ 0.8.0 to have iterative scans available for Milestone 2's tenant filtering. (MEDIUM)
2. **Embedding serialization across PostgREST** — confirm `JSON.stringify(number[])` round-trips into `vector(1536)` on both insert and RPC parameter. Five-minute check; prevents a confusing Phase 2. (MEDIUM)
3. **TypeScript 7 vs. the lint toolchain** — TS 7 is `latest` but young. If `typescript-eslint` or `supabase gen types` output misbehaves, drop to the 5.9/6.x line with zero code changes. (MEDIUM)
4. **`reasoningEffort` tuning on `gpt-5.4-mini`** — `'none'` is the right default for grounded extraction. The abstention behaviour the refusal gate depends on was measured on 2026-08-22 with the parameter OMITTED (18/18 markers at position 0, 0/14 false refusals), which yields zero reasoning tokens exactly as `'none'` does; `'none'` was then confirmed live through the route (6/6 refusals via gate 2, 9/9 answerable controls answered). If answer quality ever disappoints on real Bulgarian documents the ladder is `'low'`, then `'medium'`, then `'high'`, then `'xhigh'`; `scripts/chat-ttft.mjs` prints it. `'minimal'` is NOT on that ladder — this model returns a 400 for it. Answer quality is the product. (Amended 2026-08-22 twice — first because the original entry asked this about the replaced vendor's equivalent control, then because the replacement value was wrong.)
5. **Per-question generation cost** — measured 2026-08-22 on the real prompt over real retrieved chunks: **$0.0113 per question**. Relevant to unit economics at €5–20/mo pricing, not to Milestone 1. (Amended 2026-08-22 — this entry previously tracked an introductory-pricing expiry belonging to the replaced vendor, which no longer applies to this stack. The cost comparison that settled the model choice is in `04-RESEARCH.md` § Amendment A-02.)

---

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

---
*Stack research for: multilingual document-RAG SaaS (Next.js + Supabase/pgvector + OpenAI)*
*Researched: 2026-08-07 · generation vendor amended 2026-08-22 (quick task 260822-rk7)*

# Architecture Research

**Domain:** Multi-tenant document RAG (retrieval-augmented generation) SaaS — Next.js App Router + Supabase (Postgres/pgvector/Storage) + Claude
**Researched:** 2026-08-07
**Confidence:** HIGH on stack mechanics (Vercel limits, pgvector/HNSW, AI SDK stream parts, Supabase Storage RLS helpers — all verified against official docs). MEDIUM on chunking parameters for Bulgarian (extrapolated from 2026 benchmarks that did not test Cyrillic).

---

## Standard Architecture

### What document-RAG systems actually look like

Every production document-RAG system converges on the same two pipelines, and the single most important structural fact is that **they are separate pipelines that meet only at the database**:

- **Ingest (write path):** file → durable blob → text → chunks → vectors → index. Runs once per document, is slow, is failure-prone, and needs resumability.
- **Query (read path):** question → vector → top-k rows → prompt → streamed answer → citations. Runs constantly, is latency-critical, and must never do heavy CPU work.

Systems that fail do so by coupling these — e.g. extracting text at query time, or embedding synchronously inside the chat handler. The database (chunks table + vector index) is the *only* contract between them. Keep it that way and the ingest side can later become a queue/worker with zero changes to the query side. That is exactly the upgrade path this project has reserved via the `status` column.

### System Overview

```
┌──────────────────────────────────────────────────────────────────────┐
│                      CLIENT (Next.js App Router)                      │
├──────────────────────────────────────────────────────────────────────┤
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────┐                 │
│  │ Upload UI   │  │ Documents    │  │ Chat UI      │                 │
│  │ (dropzone)  │  │ list+status  │  │ (useChat)    │                 │
│  └──────┬──────┘  └──────┬───────┘  └──────┬───────┘                 │
│         │ direct PUT     │ poll            │ SSE                     │
├─────────┼────────────────┼─────────────────┼─────────────────────────┤
│         │        SERVER (Vercel Functions — Node runtime)            │
├─────────┼────────────────┼─────────────────┼─────────────────────────┤
│  ┌──────┴───────┐ ┌──────┴───────┐ ┌───────┴──────┐                  │
│  │/api/documents│ │/api/documents│ │ /api/chat    │                  │
│  │ /upload-url  │ │ /[id]/process│ │              │                  │
│  └──────┬───────┘ └──────┬───────┘ └───────┬──────┘                  │
├─────────┴────────────────┴─────────────────┴─────────────────────────┤
│                            lib/rag/                                   │
│  ┌────────┐ ┌───────┐ ┌───────┐ ┌────────┐ ┌────────┐ ┌───────────┐  │
│  │extract │→│ chunk │→│ embed │ │retrieve│→│ prompt │→│  answer   │  │
│  └────────┘ └───────┘ └───────┘ └────────┘ └────────┘ └───────────┘  │
│  ┌──────────────────────────────┐  ┌─────────────┐  ┌─────────────┐  │
│  │  store/ (documents, chunks,  │  │ citations/  │  │  tenant.ts  │  │
│  │          storage)            │  │             │  │  (the seam) │  │
│  └──────────────────────────────┘  └─────────────┘  └─────────────┘  │
│                                                                       │
│                     lib/ai/  ← RESERVED, EMPTY                        │
├──────────────────────────────────────────────────────────────────────┤
│                          EXTERNAL / DATA                              │
│  ┌────────────┐ ┌────────────┐ ┌────────────┐ ┌──────────────────┐   │
│  │ Supabase   │ │  Postgres  │ │  OpenAI    │ │  Anthropic       │   │
│  │ Storage    │ │ + pgvector │ │ embeddings │ │  claude-sonnet-5 │   │
│  │ (private)  │ │ documents  │ │ 3-small    │ │  (streaming)     │   │
│  │            │ │ chunks+HNSW│ │            │ │                  │   │
│  └────────────┘ └────────────┘ └────────────┘ └──────────────────┘   │
└──────────────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Component | Owns | Does NOT own |
|---|---|---|
| `lib/rag/extract` | bytes → plain text + page boundaries | fetching the file, deciding what to do with text |
| `lib/rag/chunk` | text + page map → ordered chunk records with token counts and page spans | tokenizing for the LLM, embedding |
| `lib/rag/embed` | `string[] → number[][]`; batching, retry, dimension guarantee | persistence, tenancy |
| `lib/rag/store` | all Postgres + Storage I/O; every query carries `tenant_id` | business logic, prompt text |
| `lib/rag/retrieve` | question embedding → ranked `RetrievedChunk[]` via RPC | prompt formatting |
| `lib/rag/prompt` | assembling ordered, labelled prompt **segments** (never one string) | calling the model |
| `lib/rag/answer` | model invocation + UI message stream + source parts | retrieval, SQL |
| `lib/rag/citations` | ordinal ↔ chunk_id mapping in both directions | rendering |
| `lib/rag/tenant.ts` | resolving the current tenant id — **single point of change for Milestone 2** | everything else |
| Route handlers | HTTP shape, runtime declaration, `maxDuration`, error → status code | any RAG logic |

---

## Data Model

Concrete SQL. This is migration `0001_init.sql`.

```sql
-- Supabase installs pgvector into the `extensions` schema.
create extension if not exists vector      with schema extensions;
create extension if not exists pgcrypto    with schema extensions;

-- ---------------------------------------------------------------- tenants
create table public.tenants (
  id          uuid primary key default gen_random_uuid(),
  name        text        not null,
  created_at  timestamptz not null default now()
);

-- Milestone 1 seeds exactly one row; its id becomes DEFAULT_TENANT_ID.
-- Having the table now means `tenant_id` is a real FK, not a loose uuid.

-- -------------------------------------------------------------- documents
create type public.document_status as enum ('uploaded','processing','ready','failed');

create table public.documents (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,

  title          text        not null,               -- display name, editable
  filename       text        not null,               -- original upload name
  mime_type      text        not null,               -- application/pdf | text/plain | text/markdown
  byte_size      bigint      not null,

  storage_bucket text        not null default 'documents',
  storage_path   text        not null,               -- '<tenant_id>/<document_id>/<slug.ext>'

  status         public.document_status not null default 'uploaded',
  error_message  text,                               -- populated only when status='failed'

  page_count     integer,                            -- null for txt/md
  char_count     integer,
  chunk_count    integer     not null default 0,
  language       text,                               -- 'bg' | 'en' | 'mixed' | null (advisory)
  content_hash   text,                               -- sha256 of extracted text; dedupe + reprocess detection

  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  processed_at   timestamptz,

  constraint documents_storage_path_key unique (storage_path),
  constraint documents_failed_has_reason
    check (status <> 'failed' or error_message is not null)
);

create index documents_tenant_created_idx on public.documents (tenant_id, created_at desc);
create index documents_tenant_status_idx  on public.documents (tenant_id, status);
create unique index documents_tenant_hash_idx
  on public.documents (tenant_id, content_hash) where content_hash is not null;

-- ----------------------------------------------------------------- chunks
create table public.chunks (
  id              uuid primary key default gen_random_uuid(),

  -- DENORMALISED ON PURPOSE. See "Pattern 2" below.
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  document_id     uuid not null references public.documents(id) on delete cascade,

  chunk_index     integer not null,                  -- 0-based, ordered within document
  content         text    not null,
  token_count     integer not null,

  page_from       integer,                           -- 1-based; null for txt/md
  page_to         integer,
  char_start      integer,                           -- offset into extracted text
  char_end        integer,

  embedding       extensions.vector(1536),           -- nullable: row exists before embed step
  embedding_model text    not null default 'text-embedding-3-small',

  created_at      timestamptz not null default now(),

  constraint chunks_doc_index_key unique (document_id, chunk_index)
);

create index chunks_tenant_doc_idx on public.chunks (tenant_id, document_id, chunk_index);

-- HNSW: cosine distance, matching how text-embedding-3 vectors are compared.
-- m=16 / ef_construction=64 are pgvector defaults and are correct at this scale.
create index chunks_embedding_hnsw_idx
  on public.chunks
  using hnsw (embedding extensions.vector_cosine_ops)
  with (m = 16, ef_construction = 64);

-- updated_at trigger
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

create trigger documents_touch_updated_at
  before update on public.documents
  for each row execute function public.touch_updated_at();
```

**Notes that matter:**

- `embedding` is **nullable**. Phase 2 inserts chunk rows with `embedding is null`; Phase 3 fills them. This is what makes Phase 2 independently shippable and testable without an embedding provider.
- `vector(1536)` sits comfortably under pgvector's **2,000-dimension ceiling for HNSW on the `vector` type** — verified. `text-embedding-3-large` at 3,072 would have forced `halfvec` and a lossier index; the project already dodged that.
- `on delete cascade` from `documents` → `chunks` means deleting a document is one statement. The Storage object is *not* cascaded — the app must delete it explicitly (see anti-pattern 4).
- `document_status` as a real enum, not text, so an invalid state is a database error rather than a silent typo.

### The similarity-search RPC

PostgREST cannot express pgvector operators, so retrieval must go through a Postgres function called via `supabase.rpc()`. This is verified in Supabase's own vector-columns guide.

```sql
create or replace function public.match_chunks (
  p_tenant_id       uuid,
  p_query_embedding extensions.vector(1536),
  p_match_count     integer   default 8,
  p_min_similarity  double precision default 0.0,
  p_document_ids    uuid[]    default null      -- optional scope-to-documents filter
)
returns table (
  chunk_id       uuid,
  document_id    uuid,
  document_title text,
  chunk_index    integer,
  content        text,
  page_from      integer,
  page_to        integer,
  similarity     double precision
)
language sql
stable
security invoker                          -- CRITICAL: lets RLS apply in Milestone 2
set search_path = public, extensions
set hnsw.ef_search = 100                  -- recall lever; default 40
as $$
  select
    c.id,
    c.document_id,
    d.title,
    c.chunk_index,
    c.content,
    c.page_from,
    c.page_to,
    1 - (c.embedding <=> p_query_embedding) as similarity
  from public.chunks c
  join public.documents d on d.id = c.document_id
  where c.tenant_id = p_tenant_id
    and d.tenant_id = p_tenant_id
    and d.status = 'ready'
    and c.embedding is not null
    and (p_document_ids is null or c.document_id = any (p_document_ids))
    and 1 - (c.embedding <=> p_query_embedding) >= p_min_similarity
  order by c.embedding <=> p_query_embedding
  limit p_match_count;
$$;

revoke all on function public.match_chunks from public;
grant execute on function public.match_chunks to anon, authenticated, service_role;
```

**Design choices in this signature, and why:**

| Choice | Reason |
|---|---|
| `p_tenant_id` is an explicit parameter | Milestone 1 has no JWT to read a tenant from. Keeping it explicit means the function signature does **not** change when RLS lands — RLS becomes a *second*, enforced filter on top of a filter that is already correct. |
| `security invoker` (not `definer`) | A `security definer` function bypasses RLS on the tables it reads. If you write it as `definer` now, Milestone 2's RLS silently does nothing on the hottest query in the system. This one keyword is the difference between "additive" and "security incident". |
| `set search_path` pinned | Required hygiene for any function in an exposed schema; prevents search-path hijacking. |
| Returns `content`, never `embedding` | Returning 1,536 floats per row as JSON is ~25–35 KB of wire per chunk for zero value. |
| Ordering by raw distance `<=>`, filtering by `1 - distance` | The `order by` must use the bare operator expression for the planner to use the HNSW index. Wrapping it in arithmetic defeats the index. |
| `hnsw.ef_search = 100` as a function-level `SET` | Tenant filtering + `status='ready'` is a post-filter against an HNSW graph walk; raising `ef_search` is the cheapest recall insurance. At Milestone-1 row counts the cost is negligible. |

**Scale lever (do not enable yet):** pgvector 0.8+ supports `hnsw.iterative_scan`. When one tenant is a small fraction of total rows, a filtered HNSW query can walk the graph and have every candidate rejected by the `tenant_id` filter, returning fewer rows than requested. `set hnsw.iterative_scan = 'strict_order'` fixes that while preserving exact ordering; `'relaxed_order'` is faster but returns approximately-ordered results, so the application must re-sort. Add this only when a tenant's chunks drop below ~5% of the table.

### Supabase Storage layout

One **private** bucket, `documents`. Path convention — tenant id is **segment 1, non-negotiable**:

```
documents/                       <- bucket (private, no public URLs ever)
└── {tenant_id}/                 <- segment 1: must be the tenant uuid
    └── {document_id}/           <- segment 2: one folder per document row
        └── {slugified-original-name}.{ext}
```

Example: `documents/3f2a.../9c81.../cenoraszpis-2026.pdf`

Segment 1 being the tenant id is not cosmetic. Supabase's `storage.foldername(name)` returns the path segments as an array, and the canonical multi-tenant Storage policy is `(storage.foldername(name))[1] = <tenant>::text` — verified against Supabase's Storage helper-functions docs. Getting this ordering wrong in Milestone 1 makes Milestone 2's Storage policies impossible to write without migrating every object.

`document_id` as segment 2 gives free per-document prefix deletion and guarantees no filename collisions without touching the original name.

---

## Recommended Project Structure

```
app/
├── (dashboard)/
│   ├── documents/page.tsx           # RSC: lists docs via lib/rag/store directly
│   └── chat/page.tsx                # client: useChat
├── api/
│   ├── documents/
│   │   ├── route.ts                 # GET  list (status polling)
│   │   ├── upload-url/route.ts      # POST mint signed upload URL + insert row
│   │   └── [id]/
│   │       ├── route.ts             # DELETE document + storage object
│   │       └── process/route.ts     # POST run ingest pipeline
│   └── chat/route.ts                # POST retrieve + stream answer
├── actions/
│   └── documents.ts                 # server actions: rename, retry-processing
components/
├── upload/                          # dropzone, progress, status pill
└── chat/                            # message list, citation chip, source panel
lib/
├── rag/                             # ALL retrieval-augmented-generation logic
│   ├── index.ts                     # public API: ingestDocument, answerQuestion, listDocuments
│   ├── config.ts                    # every tunable constant, in one place
│   ├── types.ts                     # shared domain types
│   ├── errors.ts                    # RagError taxonomy -> HTTP status mapping
│   ├── tenant.ts                    # ★ getTenantId() — the Milestone 2 seam
│   ├── extract/
│   │   ├── index.ts                 # extractText(bytes, mime) -> ExtractedDocument
│   │   ├── pdf.ts                   # unpdf
│   │   └── text.ts                  # txt / md
│   ├── chunk/
│   │   ├── index.ts                 # chunkDocument(ExtractedDocument) -> DraftChunk[]
│   │   └── tokenizer.ts             # cl100k_base token counting
│   ├── embed/
│   │   ├── index.ts                 # embedTexts / embedQuery
│   │   └── openai.ts                # provider adapter (swappable)
│   ├── store/
│   │   ├── client.ts                # ★ Supabase client factory — the other seam
│   │   ├── documents.ts             # document rows + status transitions
│   │   ├── chunks.ts                # bulk chunk insert / update embeddings
│   │   └── storage.ts               # path building, signed URLs, download, delete
│   ├── retrieve/
│   │   └── index.ts                 # retrieve(question, opts) -> RetrievedChunk[]
│   ├── prompt/
│   │   ├── index.ts                 # buildRagPrompt() -> PromptEnvelope
│   │   ├── segments.ts              # system / company / output segment builders
│   │   └── context.ts               # ★ formatContextBlock() — lifts to lib/ai/ verbatim
│   ├── citations/
│   │   └── index.ts                 # ordinal <-> chunk_id, source parts, marker validation
│   └── pipeline/
│       └── ingest.ts                # orchestrates extract -> chunk -> embed -> store
└── ai/                              # RESERVED. Empty. Contains only a README.md
supabase/
└── migrations/
    ├── 0001_init.sql                # tables, HNSW index, match_chunks, seed tenant
    └── 0002_auth_rls.sql            # Milestone 2 — policies only, no table changes
```

### Structure Rationale

- **`lib/rag/` is verb-shaped, not noun-shaped.** Folders are named after pipeline stages (`extract`, `chunk`, `embed`, `retrieve`) because the stages are the natural seams — each one has a single input type, a single output type, and no knowledge of its neighbours. A noun-shaped layout (`services/`, `utils/`, `models/`) would put extraction and retrieval in the same file within a month.
- **`store/` is the only folder that imports the Supabase client.** Everything else is pure functions over plain data. That is what makes `extract`, `chunk`, `embed`, and `prompt` unit-testable with no database and no network.
- **`pipeline/ingest.ts` is the only place that knows the stage order.** It is also the only place that writes `status`. When a worker replaces inline processing, this one file is what the worker calls — the route handler shrinks to an enqueue.
- **`tenant.ts` and `store/client.ts` are the only two files Milestone 2 rewrites.** Demonstrated below.
- **`lib/ai/` ships with only a `README.md`** stating the reserved segment order. An empty directory does not survive git; a README does, and it documents the intent for the future self who forgot.

---

## Module Boundaries — the interfaces between stages

The interfaces are the architecture. These types are the contract; everything else is implementation.

```ts
// lib/rag/types.ts

export type ExtractedPage = { pageNumber: number; text: string };

export type ExtractedDocument = {
  text: string;              // full concatenated text
  pages: ExtractedPage[];    // [] for txt/md — chunker degrades gracefully
  pageCount: number | null;
  charCount: number;
  contentHash: string;       // sha256(text)
};

export type DraftChunk = {          // produced by chunk/, has no identity yet
  chunkIndex: number;
  content: string;
  tokenCount: number;
  pageFrom: number | null;
  pageTo: number | null;
  charStart: number;
  charEnd: number;
};

export type RetrievedChunk = {      // returned by retrieve/, consumed by prompt/ + citations/
  chunkId: string;                  // chunks.id — THE citation identity
  documentId: string;
  documentTitle: string;
  chunkIndex: number;
  content: string;
  pageFrom: number | null;
  pageTo: number | null;
  similarity: number;
};

export type Citation = {
  ordinal: number;                  // 1..N, what the model writes as [1]
  chunkId: string;
  documentId: string;
  documentTitle: string;
  pageFrom: number | null;
  snippet: string;                  // trimmed for UI hover
};
```

Stage signatures:

```ts
extractText(bytes: Uint8Array, mime: string):        Promise<ExtractedDocument>
chunkDocument(doc: ExtractedDocument):               DraftChunk[]          // pure, sync
embedTexts(texts: string[]):                         Promise<number[][]>
embedQuery(text: string):                            Promise<number[]>
retrieve(question: string, opts?: RetrieveOptions):  Promise<RetrievedChunk[]>
buildRagPrompt(question: string, chunks: RetrievedChunk[]): PromptEnvelope
answerQuestion(question: string):                    Response              // SSE
```

Note that no stage signature mentions `tenant_id`. Tenancy is resolved once, inside `store/`, via `getTenantId()`. Threading `tenantId` through every function signature is the alternative, and it is worse: it is 20 places to forget instead of one place to change.

---

## Architectural Patterns

### Pattern 1: The tenancy seam — one function, one client factory

**What:** Tenant resolution and client construction are isolated to two files. No other file in the codebase reads `DEFAULT_TENANT_ID` or constructs a Supabase client.

**Milestone 1:**

```ts
// lib/rag/tenant.ts
export async function getTenantId(): Promise<string> {
  const id = process.env.DEFAULT_TENANT_ID;
  if (!id) throw new RagError('CONFIG', 'DEFAULT_TENANT_ID is not set');
  return id;
}

// lib/rag/store/client.ts
import { createClient } from '@supabase/supabase-js';
export function ragClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,   // no auth yet -> service role
    { auth: { persistSession: false } },
  );
}
```

**Milestone 2 — the entire application-code diff:**

```ts
// lib/rag/tenant.ts
export async function getTenantId(): Promise<string> {
  const supabase = await ragClient();
  const { data: { user } } = await supabase.auth.getUser();
  const id = user?.app_metadata?.tenant_id;
  if (!id) throw new RagError('UNAUTHORIZED', 'No tenant on session');
  return id;
}

// lib/rag/store/client.ts
import { createServerClient } from '@supabase/ssr';
export async function ragClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,   // RLS now enforces
    { cookies: { /* ... */ } },
  );
}
```

**Trade-off:** `getTenantId()` becoming async in Milestone 1 (when it does not need to be) is a small tax paid up front so the Milestone 2 change is not viral across every call site. Pay it.

### Pattern 2: Denormalised `tenant_id` on `chunks`

**What:** `chunks.tenant_id` duplicates information already derivable via `chunks.document_id → documents.tenant_id`.

**Why it is correct here, not sloppy:**
1. **RLS without joins.** A policy on `chunks` becomes `tenant_id = current_tenant_id()` — a column comparison. The alternative is `exists (select 1 from documents d where d.id = document_id and d.tenant_id = ...)`, a correlated subquery evaluated **per candidate row of a vector scan**. That is the difference between a fast query and a timeout.
2. **Pre-filter for the vector scan.** The planner can restrict on `chunks.tenant_id` before touching `documents`.
3. **Blast-radius containment.** A bug that mis-joins cannot leak another tenant's chunks, because the chunk row itself asserts its owner.

**Trade-off:** the value must be set correctly on insert. Enforce it structurally — `store/chunks.ts` is the only writer, and it derives `tenant_id` from the parent document row it already loaded. Optionally add a trigger asserting `chunks.tenant_id = (select tenant_id from documents where id = new.document_id)`.

### Pattern 3: Prompt as ordered segments, never a concatenated string

**What:** `buildRagPrompt` returns a structured envelope whose segments are already named and ordered per the reserved `lib/ai/` layering — System → Company → RAG Context → Tools → Output.

```ts
// lib/rag/prompt/index.ts
export type PromptSegmentId = 'system' | 'company' | 'rag-context' | 'tools' | 'output';

export type PromptSegment = { id: PromptSegmentId; text: string };

export type PromptEnvelope = {
  segments: PromptSegment[];        // canonical order, guaranteed
  messages: ModelMessage[];         // user turn(s) only
  citations: Citation[];            // parallel to the rag-context segment
  render(): string;                 // joins segments — the ONLY place joining happens
};

const SEGMENT_ORDER: PromptSegmentId[] = ['system','company','rag-context','tools','output'];

export function buildRagPrompt(question: string, chunks: RetrievedChunk[]): PromptEnvelope {
  const { text, citations } = formatContextBlock(chunks);   // from prompt/context.ts

  const segments: PromptSegment[] = [
    { id: 'system',      text: systemSegment() },
    { id: 'company',     text: companySegment() },          // static placeholder in M1
    { id: 'rag-context', text },
    { id: 'output',      text: outputSegment() },
  ].sort((a, b) => SEGMENT_ORDER.indexOf(a.id) - SEGMENT_ORDER.indexOf(b.id));

  return {
    segments,
    messages: [{ role: 'user', content: question }],
    citations,
    render: () => segments.map(s => s.text).join('\n\n'),
  };
}
```

**Why this shape, specifically:** when `lib/ai/` is built, it takes ownership of `SEGMENT_ORDER`, `systemSegment`, `companySegment`, `outputSegment`, and the `render()` join. `lib/rag/` is then demoted to a **contributor of exactly one segment** — it exports `formatContextBlock()` and nothing else prompt-related. `prompt/context.ts` moves to `lib/ai/segments/rag-context.ts` unchanged; `prompt/index.ts` and `prompt/segments.ts` are deleted. No caller of `answerQuestion()` changes.

If instead you build a single template string today, that lift requires unpicking string interpolation across the codebase — the exact restructure the constraint exists to prevent.

**Trade-off:** slightly more ceremony than a template literal for a single consumer. Accepted, deliberately, because the second consumer is already on the roadmap.

### Pattern 4: Status as a state machine owned by one module

**What:** `documents.status` transitions only inside `pipeline/ingest.ts`, and only along legal edges:

```
uploaded ──▶ processing ──▶ ready
                 │
                 └────────▶ failed ──▶ processing   (retry)
```

```ts
// lib/rag/pipeline/ingest.ts
export async function ingestDocument(documentId: string): Promise<void> {
  const doc = await documents.claimForProcessing(documentId);   // uploaded|failed -> processing
  try {
    const bytes     = await storage.download(doc);
    const extracted = await extractText(bytes, doc.mimeType);
    const drafts    = chunkDocument(extracted);

    await chunks.deleteForDocument(doc.id);                     // idempotent retry
    const rows      = await chunks.insertDrafts(doc, drafts);   // embedding = null

    const vectors   = await embedTexts(drafts.map(d => d.content));
    await chunks.attachEmbeddings(rows, vectors);

    await documents.markReady(doc.id, {
      pageCount: extracted.pageCount,
      charCount: extracted.charCount,
      chunkCount: drafts.length,
      contentHash: extracted.contentHash,
    });
  } catch (err) {
    await documents.markFailed(doc.id, toUserMessage(err));
    throw err;
  }
}
```

`claimForProcessing` is a conditional update (`update ... where id = $1 and status in ('uploaded','failed') returning *`) so a double-click cannot start two pipelines. When a worker arrives, this function is the worker's body verbatim, and the route handler becomes a one-line enqueue.

**Trade-off:** delete-then-reinsert chunks on retry throws away work. At <30 pages that costs cents and buys exact idempotency. Do not optimise it.

### Pattern 5: Direct-to-Storage upload, server-mediated authorisation

**What:** The browser uploads the file **directly to Supabase Storage** using a short-lived signed upload URL minted server-side. The file bytes never traverse a Vercel Function.

**Why this is not optional:** Vercel Functions have a hard **4.5 MB request-body limit** (`413 FUNCTION_PAYLOAD_TOO_LARGE`) that is infrastructure-level and cannot be raised by config — verified in Vercel's own limits documentation. A 30-page PDF with images will exceed it. Routing uploads through the function is an architecture that fails on a demo document.

Flow: client asks `POST /api/documents/upload-url` → server inserts the `documents` row (`status='uploaded'`) to obtain the id, builds the tenant-scoped path, calls `storage.createSignedUploadUrl(path)`, returns `{ documentId, path, token }` → client PUTs bytes → client calls `POST /api/documents/{id}/process`.

**Trade-off:** the row exists before the bytes do, so an abandoned upload leaves a stuck `uploaded` row. Accepted — it is visible in the UI and reapable by a later cleanup job. The inverse (bytes with no row) is worse: orphaned storage nobody can find.

---

## Next.js App Router Surface

| Path | Kind | Runtime | `maxDuration` | Responsibility |
|---|---|---|---|---|
| `app/(dashboard)/documents/page.tsx` | RSC | Node | — | Initial document list; calls `store/documents.ts` directly. No API round-trip. |
| `app/api/documents/route.ts` | Route handler `GET` | **nodejs** | default | Status polling while a document processes. |
| `app/api/documents/upload-url/route.ts` | Route handler `POST` | **nodejs** | default | Insert row + mint signed upload URL. Node needed for the service-role client and crypto. |
| `app/api/documents/[id]/process/route.ts` | Route handler `POST` | **nodejs** | `300` | Runs `ingestDocument`. Node is **mandatory** — see below. |
| `app/api/documents/[id]/route.ts` | Route handler `DELETE` | **nodejs** | default | Delete storage object, then row (chunks cascade). |
| `app/actions/documents.ts` | Server Actions | **nodejs** | default | Rename, retry-processing. Form mutations with `revalidatePath`. |
| `app/api/chat/route.ts` | Route handler `POST` | **nodejs** | `60` | Retrieve → prompt → stream. |

**Runtime verdict: Node everywhere. No Edge routes in this system.**

Route handlers default to `nodejs` in Next.js 15/16 (Node is not the default for middleware, and the Next team has floated making it default more broadly in 17). Still, declare it explicitly on every RAG route — `export const runtime = 'nodejs'` — because the failure mode of an accidental Edge deployment is a runtime crash on a Buffer or WASM import, not a build error.

Concrete reasons Edge is wrong here:

1. **Extraction needs Node.** PDF parsing in serverless is a known trap: `pdf-parse` pulls `pdfjs-dist`, which has optional native `canvas` dependencies that Vercel's runtime cannot compile, producing build errors or silent failures. `unpdf` — a zero-native-dependency serverless build of PDF.js — is the 2026 consensus pick and works on Node without a worker/canvas polyfill. Even so, it wants Node's Buffer/stream surface.
2. **Duration.** With Fluid compute (default for new projects), Node functions get **300 s default on Hobby, 800 s max on Pro** — verified against Vercel's limits page. Edge must send its first byte within **25 s** and caps at 300 s. That 300 s Node budget is far more headroom than the ~60 s the project assumed; inline ingest of a 30-page document is comfortable, not marginal.
3. **One runtime, one bundle.** The tokenizer, the Supabase client, and the extractors are all shared by ingest and chat. Splitting runtimes means two sets of import constraints in `lib/rag/` for no measured latency win — Claude's time-to-first-token dominates any Edge cold-start advantage on a streaming chat route.

Set `maxDuration` explicitly on `process` (300) and `chat` (60). Leaving them at default works but is undocumented intent, and the chat route should fail fast rather than hang a demo for five minutes.

---

## Data Flow

### Ingest (write path)

```
[ Browser: user drops file ]
        │
        │ 1. POST /api/documents/upload-url  { filename, mime, size }
        ▼
[ Route handler — Node ]
        │  getTenantId()
        │  store/documents.create() ──▶ documents row (status='uploaded')
        │  path = `${tenantId}/${documentId}/${slug}.${ext}`
        │  storage.createSignedUploadUrl(path)
        │◀─ { documentId, path, token }
        ▼
[ Browser: PUT bytes directly to Supabase Storage ]   ← bypasses Vercel's 4.5 MB limit
        │
        │ 2. POST /api/documents/{id}/process
        ▼
[ Route handler — Node, maxDuration 300 ]
        │
        ▼
  pipeline/ingest.ts
        │
        ├─▶ documents.claimForProcessing()      status: uploaded ──▶ processing
        ├─▶ storage.download()                  Storage ──▶ Uint8Array
        ├─▶ extract/                            bytes ──▶ ExtractedDocument {text, pages[]}
        ├─▶ chunk/                              ──▶ DraftChunk[]  (pure, no I/O)
        ├─▶ chunks.insertDrafts()               ──▶ chunks rows, embedding = NULL
        ├─▶ embed/                              content[] ──▶ number[1536][]  (batched)
        ├─▶ chunks.attachEmbeddings()           ──▶ UPDATE ... SET embedding
        │                                           HNSW index updates automatically
        └─▶ documents.markReady()               status: processing ──▶ ready
                    │
                    └── on any throw ──▶ documents.markFailed(reason)  status ──▶ failed
        │
        ▼
[ Browser polls GET /api/documents until status='ready' ]
```

### Query (read path)

```
[ Browser: useChat submits question (BG or EN) ]
        │  POST /api/chat  { messages }
        ▼
[ Route handler — Node, maxDuration 60 ]
        │
        ├─▶ retrieve/
        │      ├─ embed/embedQuery(question)          ──▶ number[1536]
        │      └─ supabase.rpc('match_chunks', {
        │             p_tenant_id, p_query_embedding,
        │             p_match_count: 8, p_min_similarity: 0.2 })
        │                    │
        │                    ▼  HNSW cosine scan, tenant + status filtered
        │             ──▶ RetrievedChunk[]  (chunkId, documentId, title, page, content, similarity)
        │
        ├─▶ citations/buildCitationMap(chunks)        ──▶ Citation[]  (ordinal 1..N ↔ chunkId)
        │
        ├─▶ prompt/buildRagPrompt(question, chunks)   ──▶ PromptEnvelope
        │      segments: [system][company][rag-context][output]
        │      rag-context renders each chunk as:
        │          [1] (Документ: "Ценоразпис 2026", стр. 3)
        │          <chunk content>
        │
        ├─▶ createUIMessageStream({ execute: ({ writer }) => {
        │        // sources FIRST, before any model token
        │        for (const c of citations) writer.write({
        │          type: 'source-document',
        │          sourceId: c.chunkId,
        │          mediaType: 'text/plain',
        │          title: `${c.documentTitle}${c.pageFrom ? ` — стр. ${c.pageFrom}` : ''}`,
        │        });
        │        writer.write({ type: 'data-citations', data: citations });
        │
        │        const result = streamText({
        │          model: anthropic('claude-sonnet-5'),
        │          system: envelope.render(),
        │          messages: envelope.messages,
        │        });
        │        writer.merge(result.toUIMessageStream());
        │      }})
        │
        ▼
[ SSE ] source-document × N ──▶ data-citations ──▶ text-delta … ──▶ finish
        │
        ▼
[ Browser: renders tokens; post-processes [n] markers into links via data-citations ]
```

---

## Citations End-to-End

The identifier that travels the whole way is **`chunks.id`**. Nothing else is stable enough — document title is editable, chunk index changes on reprocessing, and page numbers are absent for txt/md.

| Stage | Carrier | Value |
|---|---|---|
| Database | `chunks.id` (uuid) | `9c81…` |
| RPC return | `chunk_id` column | `9c81…` |
| `RetrievedChunk` | `.chunkId` | `9c81…` |
| `Citation` | `{ ordinal: 1, chunkId: '9c81…', documentId, documentTitle, pageFrom, snippet }` | ordinal assigned by retrieval rank |
| Prompt context block | `[1] (Документ: "…", стр. 3)` prefix on the chunk text | model only ever sees the **ordinal**, never the uuid |
| Model output | inline markers `[1]`, `[3]` | ordinals |
| Stream — source parts | `{ type:'source-document', sourceId: chunkId, mediaType, title }` | uuid |
| Stream — data part | `{ type:'data-citations', data: Citation[] }` | full ordinal→uuid map + snippets |
| Client | resolves `[n]` → `Citation` → clickable chip → source panel | uuid used to fetch/highlight |

**Three rules that make this work:**

1. **The model never sees uuids.** Ordinals only. Models mangle uuids, and a mangled uuid is an unresolvable citation. An ordinal outside 1..N is trivially detectable.
2. **Sources are written before the model stream is merged.** Verified against Vercel's own RAG-with-citations guidance: sources must arrive before or alongside the text that references them, so the client can link markers the instant they render.
3. **Unmatched markers degrade to plain text.** If the model emits `[9]` and there is no ordinal 9, render the literal characters. This is the hallucination guard — a citation is a link *only* when a matching source part exists. Never fabricate a target.

Why both `source-document` parts **and** a `data-citations` part: the `source-document` part is the AI SDK's typed, first-class source channel (fields verified: `type`, `sourceId`, `mediaType`, `title`) and is what a generic renderer understands, but it has no field for page number, similarity score, or snippet. The `data-*` custom part carries the richer payload the UI needs. Sending both costs one extra SSE frame and keeps the stream conformant.

---

## Milestone 2: How RLS Attaches Without Refactoring

The claim is that adding Supabase Auth + RLS is additive. Here is the proof — the **entire** Milestone 2 database migration:

```sql
-- supabase/migrations/0002_auth_rls.sql
-- No ALTER TABLE. No column added. No function signature changed.

create or replace function public.current_tenant_id()
returns uuid
language sql stable
set search_path = public
as $$
  select nullif(auth.jwt() -> 'app_metadata' ->> 'tenant_id', '')::uuid
$$;

alter table public.tenants  enable row level security;
alter table public.documents enable row level security;
alter table public.chunks    enable row level security;

create policy tenant_isolation on public.documents
  for all to authenticated
  using      (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());

create policy tenant_isolation on public.chunks
  for all to authenticated
  using      (tenant_id = public.current_tenant_id())
  with check (tenant_id = public.current_tenant_id());

create policy own_tenant on public.tenants
  for select to authenticated
  using (id = public.current_tenant_id());

-- Storage: tenant id is already segment 1 of every path.
create policy tenant_objects on storage.objects
  for all to authenticated
  using      (bucket_id = 'documents'
              and (storage.foldername(name))[1] = public.current_tenant_id()::text)
  with check (bucket_id = 'documents'
              and (storage.foldername(name))[1] = public.current_tenant_id()::text);

-- Optional but recommended: make the RPC's tenant param default to the session.
alter function public.match_chunks(uuid, extensions.vector, integer, double precision, uuid[])
  ... -- or simply: callers stop passing p_tenant_id and it defaults to current_tenant_id()
```

**Why each piece requires no rewrite:**

| Milestone 1 decision | What Milestone 2 does | Refactor required |
|---|---|---|
| `tenant_id uuid not null` on every customer table | Policy compares that exact column | None — column already exists and is populated |
| Every `store/` query has `.eq('tenant_id', tenantId)` | RLS adds an independent second filter | None — the app filter stays and is now belt-and-braces |
| `match_chunks` is **`security invoker`** | RLS on `chunks`/`documents` engages inside the function automatically | None. Had it been `security definer`, RLS would silently not apply and the function would need rewriting |
| `match_chunks` takes `p_tenant_id` explicitly | Parameter can default to `current_tenant_id()`; existing callers still valid | None — additive default |
| Storage path `{tenant_id}/{document_id}/…` | `storage.foldername(name)[1]` matches segment 1 | None — no object migration |
| `chunks.tenant_id` denormalised | Policy is a column compare, not a subquery | None — and no per-row join cost |
| Tenant resolved only in `tenant.ts` | Body swaps env var → JWT claim | 1 file, ~6 lines |
| Client built only in `store/client.ts` | Swaps service-role client → SSR anon client | 1 file, ~8 lines |

**Two Milestone-1 disciplines that this depends on. Violate either and the claim breaks:**

1. **`security invoker`, not `security definer`, on `match_chunks`.** Definer bypasses RLS on the tables it reads. Many pgvector tutorials use definer for convenience. Do not.
2. **Never drop the application-level `tenant_id` filter after RLS lands.** RLS is defence in depth, not a replacement. Any code path still holding a service-role key (a future worker, an admin task, a migration script) bypasses RLS entirely — the application filter is what protects those.

The one thing Milestone 2 must *add* rather than swap: a `tenant_id` claim in `app_metadata` on signup, via a database trigger on `auth.users` that creates or attaches a tenant row. That is new code, but it lives in auth, not in `lib/rag/`.

---

## Build Order — mapped to the four phases

Each phase leaves the app deployable and demonstrable. The test listed is what proves the phase is done.

### Phase 1 — Scaffold + upload
**Ships:** Next.js app on Vercel, `0001_init.sql` applied (all tables, HNSW index, `match_chunks` — apply the whole schema now, it costs nothing and avoids four migrations), `documents` bucket, seeded tenant, `DEFAULT_TENANT_ID` env var, upload UI, signed-URL flow, documents list with status pill.
**Modules built:** `tenant.ts`, `store/client.ts`, `store/documents.ts`, `store/storage.ts`, `errors.ts`, `config.ts`.
**Independently testable because:** upload → refresh → row appears with `status='uploaded'`; the object exists in Storage at `{tenant}/{doc}/{file}`; `select tenant_id from documents` is non-null. Delete removes both row and object. No AI involved, so nothing here can be blamed on model behaviour later.
**Risk retired:** the 4.5 MB body limit, path convention, tenancy plumbing.

### Phase 2 — Extraction + chunking
**Ships:** `POST /api/documents/[id]/process` running extract → chunk → insert chunks with `embedding = null`, status transitions to `ready`, a debug view listing chunks for a document.
**Modules built:** `extract/`, `chunk/`, `store/chunks.ts`, `pipeline/ingest.ts`.
**Independently testable because:** `extract` and `chunk` are pure functions over bytes/strings — unit-testable with fixture files, no network, no database. End-to-end: upload a Bulgarian PDF and an English MD, hit process, inspect chunk rows for sane boundaries, correct `chunk_index` ordering, plausible `token_count`, and page attribution. A deliberately corrupt PDF must land in `failed` with a readable `error_message`, not a 500.
**Risk retired:** PDF library choice in serverless (the classic `pdf-parse`/canvas failure), Cyrillic text integrity, chunk sizing.
**Note:** the schema already permits `ready` with null embeddings, so Phase 2 genuinely completes without touching an embedding provider.

### Phase 3 — Embeddings + vector storage
**Ships:** `embed/` wired into `pipeline/ingest.ts`, embeddings populated, HNSW index in use, a scratch "search" page that runs `match_chunks` for a typed query and prints ranked chunks with similarity scores.
**Modules built:** `embed/`, `retrieve/`.
**Independently testable because:** the scratch search page is a complete retrieval-quality harness with **no LLM in the loop**. Ask a Bulgarian question, see whether the right Bulgarian chunk ranks first. Ask in English against a Bulgarian document and observe cross-lingual behaviour. If retrieval is bad here, no prompt engineering in Phase 4 will save it — and this is the phase where you would find out, rather than after conflating it with generation quality.
**Risk retired:** cross-lingual embedding quality (the single biggest unknown in this project), chunk-size calibration, index correctness, tenant filtering under vector search.

### Phase 4 — RAG chat
**Ships:** `POST /api/chat`, chat UI with `useChat`, streaming tokens, citation chips, source panel.
**Modules built:** `prompt/`, `citations/`, `answer/`.
**Independently testable because:** Phase 3 already proved retrieval; a wrong answer here is unambiguously a prompt or generation problem. Tests: BG question on BG doc → correct cited answer; EN on EN → same; a question with no supporting document → explicit refusal, no citations; every rendered `[n]` resolves to a real chunk; a marker outside range renders as plain text.
**Risk retired:** answer grounding, citation fidelity, streaming under Vercel.

**Why this order and not another:** each phase's output is the next phase's input, and each phase's *failure mode is isolated*. Reordering — e.g. building chat against fake retrieval — merges the "is retrieval working" and "is generation working" questions into one unanswerable one. For a solo builder with no team to bisect a regression, that merge is the expensive mistake.

---

## Scaling Considerations

| Scale | Adjustment |
|---|---|
| Milestone 1 (1 tenant, ~50 docs, ~5k chunks) | Exactly as designed. HNSW is overkill at this size but costs nothing and avoids a later migration. |
| ~50 tenants, ~500k chunks | Move ingest to a background worker (Supabase Edge Function, QStash, or Vercel Workflows) — `pipeline/ingest.ts` becomes its body unchanged. Enable `hnsw.iterative_scan = 'strict_order'` once any tenant is <5% of rows. |
| ~1M+ chunks | Add hybrid retrieval: Postgres full-text (`tsvector`, with a Bulgarian config) fused with vector results via reciprocal rank fusion. Pure dense retrieval loses exact-match queries — product codes, article numbers, prices — which is precisely what SMB documents contain. Consider partitioning `chunks` by `tenant_id`. |
| Multi-region | Vercel Functions default to a single region (`iad1`). Pin the function region to the Supabase project's region; a cross-continent DB round trip is the dominant latency, not compute. |

### Scaling Priorities

1. **First bottleneck: inline ingest duration.** A 100-page PDF blows past the request budget. Fix: worker. Already designed for.
2. **Second bottleneck: filtered-HNSW recall.** As tenants multiply, per-tenant selectivity drops and the graph walk returns candidates that all fail the filter. Fix: `hnsw.iterative_scan`, raised `ef_search`. Zero schema change.
3. **Third bottleneck: retrieval quality, not speed.** Dense-only retrieval plateaus. Fix: hybrid search + reranking. Additive columns and a second RPC.

---

## Anti-Patterns

### 1. `security definer` on the vector-search function
**What people do:** copy a tutorial's `security definer` `match_documents`.
**Why it's wrong:** it bypasses RLS on `chunks` and `documents`. Milestone 2's policies would appear to be installed and enforce nothing on the most sensitive query in the product. This is a silent cross-tenant data leak.
**Instead:** `security invoker` with a pinned `search_path`, plus an explicit `tenant_id` filter inside the function body.

### 2. `tenant_id` only on `documents`, joined for chunks
**What people do:** normalise properly.
**Why it's wrong:** every RLS check on `chunks` becomes a correlated subquery evaluated per candidate row of a vector scan, and the vector query cannot pre-filter without a join.
**Instead:** denormalise `tenant_id` onto `chunks`, with a single writer enforcing correctness.

### 3. Uploading files through a Vercel Function
**What people do:** `POST` a `FormData` file to a route handler that forwards it to Storage.
**Why it's wrong:** hard 4.5 MB body cap, unraisable by configuration. It works on a 3-page test PDF and fails during the demo.
**Instead:** signed upload URL, browser uploads directly.

### 4. Deleting the document row and forgetting the Storage object
**What people do:** rely on `on delete cascade`.
**Why it's wrong:** cascade is a Postgres FK feature. Storage objects are unrelated to it. You accumulate unreferenced, unbillable-to-anyone blobs that no query can find.
**Instead:** `store/storage.ts` removes the object first (it is idempotent), then delete the row; chunks cascade.

### 5. Building the prompt as one template literal
**What people do:** `` const system = `You are... ${company} ... Context: ${chunks}` ``
**Why it's wrong:** it makes the `lib/ai/` lift a rewrite instead of a move, which is the exact outcome the modularity constraint exists to prevent.
**Instead:** ordered `PromptSegment[]` with a single `render()`.

### 6. Embedding the query with different parameters than the documents
**What people do:** pass `dimensions: 512` on one side, default 1536 on the other; or switch model mid-project.
**Why it's wrong:** cosine distance between vectors from different models or projections is meaningless. Retrieval degrades to noise with no error message.
**Instead:** one exported constant in `config.ts` used by both `embedTexts` and `embedQuery`; `chunks.embedding_model` records what produced each row so a model change is detectable and backfillable.

### 7. Selecting `embedding` back into the application
**What people do:** `select * from chunks`.
**Why it's wrong:** 1,536 floats serialised as JSON is ~25–35 KB per row. Ten rows is a third of a megabyte of pure waste on the hot path.
**Instead:** never select `embedding` outside the RPC. The RPC's return type deliberately excludes it.

### 8. Feeding the model chunk uuids and asking it to cite them
**What people do:** put `chunk_id` in the context block.
**Why it's wrong:** models transpose and truncate uuids, producing citations that resolve to nothing, and it burns ~15 tokens per chunk.
**Instead:** ordinals in the prompt, uuids in the stream, mapped server-side.

### 9. `ivfflat` instead of `hnsw`
**What people do:** follow an older tutorial.
**Why it's wrong:** `ivfflat` requires representative data to exist *before* index creation and must be rebuilt as data grows. On an empty Phase-1 table it produces a useless index.
**Instead:** `hnsw` — buildable on an empty table, no retraining, better recall/latency. This is why creating the full schema in Phase 1 is safe.

---

## Integration Points

### External Services

| Service | Integration | Gotchas |
|---|---|---|
| Supabase Postgres | `@supabase/supabase-js`, service-role key in M1; `rpc('match_chunks')` for search | pgvector lives in the `extensions` schema — qualify types in SQL. Embeddings sent from JS may need serialising as `'[0.1,0.2,…]'` rather than a raw `number[]` depending on client/PostgREST version — verify empirically on the first insert (MEDIUM confidence). |
| Supabase Storage | Private bucket, `createSignedUploadUrl` (~2 h TTL) for upload, `createSignedUrl` for download | Never make the bucket public. Signed upload URLs are single-use. |
| OpenAI Embeddings | `text-embedding-3-small`, 1536 dims | Max **8,191 tokens** per input — a chunk cap of ~700 tokens is nowhere near it, but validate anyway rather than letting a pathological chunk 400 the whole batch. Batch many texts per request. Encoding is `cl100k_base`. |
| Anthropic | `claude-sonnet-5` via AI SDK `@ai-sdk/anthropic` | Model id verified (released 2026-06-30). Streaming only; set `maxDuration` so a stalled stream fails fast. |
| Vercel | Node runtime, Fluid compute | 4.5 MB body limit; 300 s default duration (Hobby max 300 s, Pro max 800 s); single region by default — colocate with Supabase. |

### Internal Boundaries

| Boundary | Communication | Note |
|---|---|---|
| Route handler ↔ `lib/rag` | Direct import of `lib/rag/index.ts` only | Handlers never import `store/`, `embed/`, etc. directly — keeps the public surface small enough to keep stable. |
| `pipeline/ingest` ↔ stages | Direct calls, plain-data types | Stages never call each other. Order lives in exactly one file, so a worker inherits it. |
| ingest pipeline ↔ query pipeline | **Database only** | Zero shared code beyond `types.ts` and `store/`. This is what lets ingest move off-process without touching chat. |
| `lib/rag/prompt` ↔ future `lib/ai/` | `formatContextBlock()` is the sole survivor | Everything else in `prompt/` is scaffolding designed to be deleted. |
| Server ↔ client (chat) | AI SDK UI message stream (SSE): `source-document` parts + `data-citations` part + text deltas | Sources written before the model stream is merged. |
| Server ↔ client (upload) | Signed URL; bytes never touch the server | |

---

## Sources

- [Supabase — Vector columns (RPC pattern, match function shape)](https://supabase.com/docs/guides/ai/vector-columns) — HIGH
- [Supabase — HNSW indexes](https://supabase.com/docs/guides/ai/vector-indexes/hnsw-indexes) — HIGH
- [Supabase — RAG with permissions (RLS over vector search)](https://supabase.com/docs/guides/ai/rag-with-permissions) — HIGH
- [Supabase — Storage helper functions (`storage.foldername`)](https://supabase.com/docs/guides/storage/schema/helper-functions) — HIGH
- [Supabase — Storage access control](https://supabase.com/docs/guides/storage/security/access-control) — HIGH
- [pgvector — README (HNSW, 2000-dim limit, iterative scans)](https://github.com/pgvector/pgvector) — HIGH
- [ClickHouse — Scaling vector search in Postgres: filtering and recall](https://clickhouse.com/resources/engineering/scale-vector-search-postgres) — MEDIUM
- [Vercel — Functions limits (4.5 MB body, 300 s/800 s duration, Edge 25 s TTFB)](https://vercel.com/docs/functions/limitations) — HIGH
- [Vercel — Bypassing the 4.5 MB body size limit](https://vercel.com/kb/guide/how-to-bypass-vercel-body-size-limit-serverless-functions) — HIGH
- [Vercel — Building an AI chat app with RAG and source citations](https://vercel.com/kb/guide/building-ai-chat-app-with-rag-and-citations-on-vercel) — HIGH
- [AI SDK — Stream protocol (`source-url`, `source-document`, `data-*` shapes)](https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol) — HIGH
- [AI SDK — Streaming custom data / `createUIMessageStream`](https://ai-sdk.dev/docs/ai-sdk-ui/streaming-data) — HIGH
- [Next.js — Route segment config: runtime](https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config/runtime) — HIGH
- [unpdf — serverless PDF.js build](https://unjs.io/packages/unpdf/) — MEDIUM
- [unpdf vs pdf-parse: serverless PDF processing on Vercel](https://chudi.dev/blog/serverless-pdf-processing-unpdf-vs-pdfparse) — MEDIUM
- [Anthropic — Introducing Claude Sonnet 5 (model id, 2026-06-30)](https://www.anthropic.com/news/claude-sonnet-5) — HIGH
- [Best chunking strategies for RAG (2026 benchmarks)](https://www.firecrawl.dev/blog/best-chunking-strategies-rag) — MEDIUM

**Known gaps:**
- No source found benchmarking chunk sizing for Bulgarian/Cyrillic. Cyrillic tokenises far less efficiently than English under `cl100k_base` (roughly 2–3× more tokens per character), so a character-based splitter calibrated on English will produce oversized Bulgarian chunks. Chunk by **tokens**, not characters, and treat the exact size as a Phase-3 empirical question resolved on the scratch search page.
- No source found on cross-lingual retrieval quality of `text-embedding-3-small` for BG↔EN specifically. Whether an English question reliably retrieves Bulgarian chunks is unverified and is the highest-value experiment in Phase 3. If it fails, the fallback is translating the query to the document language before embedding — a change confined to `retrieve/index.ts`.

---
*Architecture research for: multi-tenant document RAG on Next.js + Supabase + Claude*
*Researched: 2026-08-07*

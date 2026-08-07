-- 0001_init.sql — complete Milestone 1 schema.
-- The chunks table, HNSW index and match_chunks RPC land here even though nothing
-- writes to them until Phase 3: HNSW builds fine on an empty table and
-- chunks.embedding is nullable, which is what makes Phase 2 shippable alone.

create extension if not exists vector   with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- tenants
create table public.tenants (
  id          uuid primary key default gen_random_uuid(),
  name        text        not null,
  created_at  timestamptz not null default now()
);

-- -------------------------------------------------------------- documents
create type public.document_status as enum ('uploaded','processing','ready','failed');

create table public.documents (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,

  title          text        not null,
  filename       text        not null,
  mime_type      text        not null,
  byte_size      bigint      not null,

  storage_bucket text        not null default 'documents',
  storage_path   text        not null,   -- '<tenant_id>/<document_id>/<slug.ext>'

  status         public.document_status not null default 'uploaded',
  error_message  text,

  page_count     integer,
  char_count     integer,
  chunk_count    integer     not null default 0,
  language       text,

  -- sha256 of the RAW FILE BYTES, computed in the browser before upload.
  -- DOC-05 says "byte-identical re-upload", so this hashes bytes, NOT extracted text.
  content_hash   text,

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

  -- tenant_id is DENORMALISED on purpose: it makes the Milestone 2 RLS policy a
  -- column compare instead of a correlated subquery per vector-scan candidate row.
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  document_id     uuid not null references public.documents(id) on delete cascade,

  chunk_index     integer not null,
  content         text    not null,
  token_count     integer not null,

  page_from       integer,
  page_to         integer,
  heading_path    text,          -- Phase 2 fills this; retrofitting = re-extract everything
  char_start      integer,
  char_end        integer,
  content_hash    text,          -- sha256 of chunk text; lets Phase 3 skip unchanged chunks

  embedding       extensions.vector(1536),                       -- NULLABLE by design
  embedding_model text not null default 'text-embedding-3-small',
  embedding_dims  integer not null default 1536,

  created_at      timestamptz not null default now(),

  constraint chunks_doc_index_key unique (document_id, chunk_index)
);

create index chunks_tenant_doc_idx on public.chunks (tenant_id, document_id, chunk_index);
create index chunks_tenant_idx     on public.chunks (tenant_id);

-- HNSW with cosine. m/ef_construction are pgvector defaults and correct at this scale.
-- The operator class MUST match the operator used in match_chunks (<=>), or Postgres
-- silently falls back to a sequential scan with no error.
create index chunks_embedding_hnsw_idx
  on public.chunks
  using hnsw (embedding extensions.vector_cosine_ops)
  with (m = 16, ef_construction = 64);

-- updated_at trigger
create or replace function public.touch_updated_at() returns trigger
language plpgsql
set search_path = public
as $$ begin new.updated_at = now(); return new; end $$;

create trigger documents_touch_updated_at
  before update on public.documents
  for each row execute function public.touch_updated_at();

-- ------------------------------------------------------- similarity search
-- SECURITY INVOKER is load-bearing: a SECURITY DEFINER function bypasses RLS on the
-- tables it reads, so Milestone 2's policies would silently enforce nothing on the
-- hottest query in the product.
-- p_tenant_id is the FIRST parameter and has NO DEFAULT: Postgres then errors on a
-- caller that forgets it, converting a silent cross-tenant leak into a hard failure.
-- search_path is `public, extensions` and NEVER '' — pgvector lives in `extensions`
-- and an empty search_path breaks the <=> operator at runtime.
create or replace function public.match_chunks (
  p_tenant_id       uuid,
  p_query_embedding extensions.vector(1536),
  p_match_count     integer          default 8,
  p_min_similarity  double precision default 0.0,
  p_document_ids    uuid[]           default null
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
security invoker
set search_path = public, extensions
set hnsw.ef_search = 100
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

revoke all on function public.match_chunks(uuid, extensions.vector, integer, double precision, uuid[]) from public;
grant execute on function public.match_chunks(uuid, extensions.vector, integer, double precision, uuid[])
  to anon, authenticated, service_role;

-- ------------------------------------------------------------ seed tenant
-- Fixed uuid so DEFAULT_TENANT_ID stays valid across every `supabase db reset`.
insert into public.tenants (id, name)
values ('00000000-0000-0000-0000-000000000001', 'Default Tenant')
on conflict (id) do nothing;

-- ---------------------------------------------------------- storage bucket
-- Private. No public URLs, ever. Kept in the migration so `db reset` reproduces it.
insert into storage.buckets (id, name, public)
values ('documents', 'documents', false)
on conflict (id) do nothing;

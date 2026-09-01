\set ON_ERROR_STOP on

-- FOUND-03: every customer-data table has a NOT NULL tenant_id
do $$
declare missing text;
begin
  select string_agg(t.table_name, ', ') into missing
  from (values ('documents'),('chunks')) as t(table_name)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema='public' and c.table_name=t.table_name
      and c.column_name='tenant_id' and c.is_nullable='NO'
  );
  if missing is not null then
    raise exception 'FOUND-03 violated: tenant_id missing or nullable on %', missing;
  end if;
end $$;

-- chunks.embedding must be NULLABLE
do $$ begin
  if (select is_nullable from information_schema.columns
      where table_schema='public' and table_name='chunks' and column_name='embedding') <> 'YES'
  then raise exception 'chunks.embedding must be nullable'; end if;
end $$;

-- HNSW index built with the cosine operator class
do $$ begin
  if not exists (
    select 1 from pg_indexes
    where schemaname='public' and indexname='chunks_embedding_hnsw_idx'
      and indexdef ilike '%hnsw%' and indexdef ilike '%vector_cosine_ops%')
  then raise exception 'HNSW cosine index chunks_embedding_hnsw_idx not built'; end if;
end $$;

-- FUSE-07: EXACTLY ONE retrieval function exists, and it is the fused one.
--
-- This is strictly stronger than the "exactly one match_chunks" form it replaces.
-- 0003 RENAMED rather than replaced in place, so the assertion can now demand that
-- the superseded name is absent entirely: a re-added overload would restore the old
-- name, and a count taken over that name alone would still pass. Counting BOTH names
-- is what makes the unscoped-overload hole unreachable rather than merely unused.
do $$
declare n_old integer; n_new integer;
begin
  select count(*) into n_old from pg_proc
   where proname='match_chunks' and pronamespace='public'::regnamespace;
  select count(*) into n_new from pg_proc
   where proname='search_chunks_hybrid' and pronamespace='public'::regnamespace;
  if n_old <> 0 then
    raise exception 'FUSE-07 violated: public.match_chunks still exists (% overload(s)). It takes no query terms and applies no fusion, so any caller reaching it silently gets pure vector search — and, from Phase 6, an unscoped one', n_old;
  end if;
  if n_new <> 1 then
    raise exception 'FUSE-07 violated: expected exactly one public.search_chunks_hybrid, found %', n_new;
  end if;
end $$;

-- FOUND-04: the retrieval function is SECURITY INVOKER with a defaultless uuid first parameter
do $$
declare p pg_proc%rowtype;
begin
  select * into p from pg_proc where proname='search_chunks_hybrid'
    and pronamespace='public'::regnamespace;
  if p is null then raise exception 'search_chunks_hybrid does not exist'; end if;
  if p.prosecdef then raise exception 'FOUND-04 violated: search_chunks_hybrid is SECURITY DEFINER'; end if;
  if p.pronargdefaults <> 5 then
    raise exception 'FOUND-04 violated: expected 5 defaulted params (3 required), found % defaults', p.pronargdefaults;
  end if;
  if (select typname from pg_type where oid = p.proargtypes[0]) <> 'uuid' then
    raise exception 'FOUND-04 violated: first parameter of search_chunks_hybrid is not uuid';
  end if;
  if not (p.proconfig::text like '%search_path=public, extensions%') then
    raise exception 'search_chunks_hybrid search_path must be "public, extensions"';
  end if;
  if not (p.proconfig::text like '%hnsw.ef_search=100%') then
    raise exception 'hnsw.ef_search must be pinned to 100 on search_chunks_hybrid';
  end if;
end $$;

-- calling without a tenant id must ERROR, not return everything
do $$ begin
  begin
    perform public.search_chunks_hybrid(
      p_query_embedding := array_fill(0::real, array[1536])::extensions.vector(1536),
      p_query_terms := array[]::text[]);
    raise exception 'search_chunks_hybrid accepted a call with no p_tenant_id';
  exception when undefined_function or invalid_parameter_value then
    null;  -- expected
  end;
end $$;

-- seeded tenant and private bucket
do $$ begin
  if not exists (select 1 from public.tenants where id='00000000-0000-0000-0000-000000000001')
  then raise exception 'seed tenant missing'; end if;
  if not exists (select 1 from storage.buckets where id='documents' and public=false)
  then raise exception 'private documents bucket missing'; end if;
end $$;

-- ==========================================================================
-- 0002_lexical_columns.sql — LEX-02's storage. Four assertions.
-- These run in BOTH modes: `db:verify` replays the migrations into a local
-- database first, `db:verify:remote` runs them against the hosted project.
-- ==========================================================================

-- LEX-02 (1): chunks.content_norm is text and NULLABLE.
-- The nullability is the assertion that matters. NULL is the unambiguous
-- "never normalised" signal, and it is the only thing that keeps a chunk
-- nobody has processed distinguishable from one that legitimately normalised
-- to an empty string. A NOT NULL with a '' default would erase that
-- distinction the same way the embedding_model default erased "no vector yet".
do $$
declare col information_schema.columns%rowtype;
begin
  select * into col from information_schema.columns
   where table_schema='public' and table_name='chunks' and column_name='content_norm';
  if col is null then raise exception 'LEX-02 violated: chunks.content_norm does not exist'; end if;
  if col.data_type <> 'text' then
    raise exception 'LEX-02 violated: chunks.content_norm is % , expected text', col.data_type;
  end if;
  if col.is_nullable <> 'YES' then
    raise exception 'LEX-02 violated: chunks.content_norm must be NULLABLE (NULL is the "never normalised" signal)';
  end if;
  if col.column_default is not null then
    raise exception 'LEX-02 violated: chunks.content_norm must have NO default, found %', col.column_default;
  end if;
end $$;

-- LEX-02 (2): chunks.content_tsv is a GENERATED tsvector whose expression reads
-- content_norm and does NOT read the raw content column.
-- This is the one assertion that protects the phase's central invariant. A
-- tsvector generated from `content` would be built by Postgres' `simple`
-- configuration over unnormalised text while the query side builds its terms in
-- TypeScript — the index/query asymmetry whose symptom is silence, not an error.
-- \m and \M are word boundaries, so `content_norm` does not satisfy \mcontent\M.
do $$
declare col information_schema.columns%rowtype;
begin
  select * into col from information_schema.columns
   where table_schema='public' and table_name='chunks' and column_name='content_tsv';
  if col is null then raise exception 'LEX-02 violated: chunks.content_tsv does not exist'; end if;
  if col.udt_name <> 'tsvector' then
    raise exception 'LEX-02 violated: chunks.content_tsv is % , expected tsvector', col.udt_name;
  end if;
  if col.is_generated <> 'ALWAYS' or col.generation_expression is null then
    raise exception 'LEX-02 violated: chunks.content_tsv is not a generated column (is_generated=%)', col.is_generated;
  end if;
  if col.generation_expression !~ 'content_norm' then
    raise exception 'LEX-02 violated: content_tsv is generated from %, which does not reference content_norm', col.generation_expression;
  end if;
  if col.generation_expression ~ '\mcontent\M' then
    raise exception 'LEX-02 violated: content_tsv reads the RAW content column (%) — index and query would drift', col.generation_expression;
  end if;
end $$;

-- LEX-02 (3): the GIN index over the tsvector exists.
do $$
declare def text;
begin
  select indexdef into def from pg_indexes
   where schemaname='public' and indexname='chunks_content_tsv_idx';
  if def is null then raise exception 'LEX-02 violated: chunks_content_tsv_idx does not exist'; end if;
  if def !~* 'USING gin' then
    raise exception 'LEX-02 violated: chunks_content_tsv_idx is not a GIN index: %', def;
  end if;
end $$;

-- LEX-02 (4): pg_trgm is installed in the `extensions` schema.
-- 05-04's probe run created it on the hosted project with no migration naming
-- it; 0002 adopts it and therefore declares it. This assertion is what turns
-- that reconciliation into a fact rather than an intention.
do $$ begin
  if not exists (
    select 1 from pg_extension e join pg_namespace n on n.oid = e.extnamespace
     where e.extname='pg_trgm' and n.nspname='extensions')
  then raise exception 'LEX-02 violated: pg_trgm is not installed in the extensions schema'; end if;
end $$;

-- The sentinel carries the lexical facts so the RUN's OUTPUT names them, rather
-- than only proving that nothing raised.
select
  'schema assertions passed' as result,
  (select string_agg(column_name, ', ' order by column_name)
     from information_schema.columns
    where table_schema='public' and table_name='chunks'
      and column_name in ('content_norm','content_tsv'))            as lexical_columns,
  (select indexname from pg_indexes
    where schemaname='public' and indexname='chunks_content_tsv_idx') as lexical_index,
  (select indexname from pg_indexes
    where schemaname='public' and indexname='chunks_content_norm_trgm_idx') as trigram_index,
  (select string_agg(proname, ', ' order by proname) from pg_proc
    where pronamespace='public'::regnamespace
      and proname in ('match_chunks','search_chunks_hybrid'))              as retrieval_function;

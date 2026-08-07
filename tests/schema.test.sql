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

-- FOUND-04: match_chunks is SECURITY INVOKER with a defaultless uuid first parameter
do $$
declare p pg_proc%rowtype;
begin
  select * into p from pg_proc where proname='match_chunks'
    and pronamespace='public'::regnamespace;
  if p is null then raise exception 'match_chunks does not exist'; end if;
  if p.prosecdef then raise exception 'FOUND-04 violated: match_chunks is SECURITY DEFINER'; end if;
  if p.pronargdefaults <> 3 then
    raise exception 'FOUND-04 violated: expected 3 defaulted params (2 required), found % defaults', p.pronargdefaults;
  end if;
  if (select typname from pg_type where oid = p.proargtypes[0]) <> 'uuid' then
    raise exception 'FOUND-04 violated: first parameter of match_chunks is not uuid';
  end if;
  if not (p.proconfig::text like '%search_path=public, extensions%') then
    raise exception 'match_chunks search_path must be "public, extensions"';
  end if;
  if not (p.proconfig::text like '%hnsw.ef_search=100%') then
    raise exception 'hnsw.ef_search must be pinned to 100 on match_chunks';
  end if;
end $$;

-- calling without a tenant id must ERROR, not return everything
do $$ begin
  begin
    perform public.match_chunks(p_query_embedding := array_fill(0::real, array[1536])::extensions.vector(1536));
    raise exception 'match_chunks accepted a call with no p_tenant_id';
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

select 'schema assertions passed' as result;

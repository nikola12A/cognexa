-- ===========================================================================
-- 0005_scoped_retrieval.sql — SCOPE-04. The READ side of per-client scoping.
--
-- ONE PREDICATE LOCATION, and this migration is what makes that claim literally
-- true rather than nearly true. The 0003 migration's header promised Phase 6
-- "exactly one predicate location" because the fusion is computed in SQL — but
-- its body has TWO arms, `vec_raw` and `lex_raw`, each carrying its own join to
-- `public.documents` and its own copy of the tenant / status / document-id
-- predicates. A client predicate added to one and forgotten in the other leaks
-- through the lexical arm, and that arm currently ships DISABLED, so the leak
-- would be dormant and invisible until someone flipped a flag. The `allowed_docs`
-- CTE below hoists all four duplicated predicates into one place that both arms
-- consume, and the client predicate is written exactly once.
--
-- RENAMED, NOT OVERLOADED. `create or replace function` cannot change a
-- signature: adding a parameter creates a SECOND function, grants and all, and
-- PostgREST resolves RPC overloads by the JSON keys present in the request body.
-- A stale browser bundle or a copy-pasted snippet would therefore perform an
-- unscoped, cross-client vector search with no error and no log line. Renaming
-- turns that into a hard PGRST202 at run time and a `tsc` error at build time.
-- This repo has executed this exact rename once already (the 0003 migration) and
-- all four proofs are committed; this is the second application of the same rule.
--
-- SHAPE. `06-PROBE.md` measured both candidate shapes with
-- `explain (analyze, buffers)` and its DECISION line reads `shape = join`, which
-- is why the client predicate reads `public.documents.client_id` and nothing was
-- denormalised onto `public.chunks`.
--
-- RETURNS TABLE IS UNCHANGED. No client_id or client_name column is added here.
-- Phase 3's D-10 kept `heading_path` out of the returned shape for the same
-- reason: widening it changes the generated `Returns` type that the retrieval
-- module, `RetrievedChunk`, the citation builder and two components all consume.
-- The client name is resolved in the second, already-scoped read instead.
-- ===========================================================================

-- ---------------------------------------------- load pgvector into this backend
-- MEASURED, NOT DEFENSIVE, and carried over verbatim from the 0003 migration.
-- `hnsw.ef_search` and `hnsw.iterative_scan` are registered by pgvector's shared
-- library, which Postgres loads lazily on first use of a vector VALUE. Until the
-- library is in the backend they are unrecognised PLACEHOLDERS, and Postgres lets
-- only a superuser put a placeholder in a function's SET clause — on Supabase the
-- migration role `postgres` is not one. Without this line the CREATE below fails
-- with `42501 permission denied to set parameter`.
do $$ begin perform '[0]'::extensions.vector; end $$;

-- ------------------------------------------------- the scoped fusion function
-- SECURITY INVOKER is load-bearing and carried over from 0001_init.sql: a
-- SECURITY DEFINER function bypasses RLS on the tables it reads, so Milestone 2's
-- policies would silently enforce nothing on the hottest query in the product.
--
-- p_tenant_id is FIRST and p_client_ids is FOURTH, and NEITHER has a default, so
-- Postgres errors on a caller that forgets either one. Postgres requires
-- defaultless parameters before defaulted ones, which is why the new parameter
-- sits ahead of p_match_count rather than at the end.
--
-- WHY p_client_ids IS NOT `uuid[] default null`. `p_document_ids uuid[] default
-- null` means "null ⇒ search everything" — the right semantics for an optional
-- narrowing filter and exactly the wrong ones for a mandatory scope. Copying that
-- pattern here would install the leak by imitation.
--
-- search_path is `public, extensions` and NEVER '': pgvector lives in
-- `extensions` and an empty search path breaks the <=> operator at run time.
--
-- hnsw.iterative_scan = strict_order is a MEASUREMENT, not a default.
-- `06-PROBE.md` DECISION line reads `iterative_scan = strict_order`: with it
-- unset, the vector arm returned 12 of the 60 rows it asked for at 12% client
-- selectivity — a silent 80% shortfall against the arm's own declared depth,
-- because post-filtering discards HNSW candidates and nothing refills them.
-- Under strict_order both measured shapes returned 60 of 60. relaxed_order was
-- not needed and is therefore not claimed.
create or replace function public.search_chunks_scoped (
  p_tenant_id       uuid,
  p_query_embedding extensions.vector(1536),
  p_query_terms     text[],
  p_client_ids      uuid[],
  p_match_count     integer          default 8,
  p_document_ids    uuid[]           default null,
  p_rrf_k           integer          default 60,
  p_lex_depth       integer          default 60,
  p_vec_depth       integer          default 60
)
returns table (
  chunk_id       uuid,
  document_id    uuid,
  document_title text,
  chunk_index    integer,
  content        text,
  page_from      integer,
  page_to        integer,
  similarity     double precision,
  lexical_rank   integer,
  lexical_score  double precision,
  semantic_rank  integer,
  fused_score    double precision
)
language sql
stable
security invoker
set search_path = public, extensions
set hnsw.ef_search = 100
set hnsw.iterative_scan = 'strict_order'
as $$
  -- SCOPE-04. THE one document-visibility predicate in this function. Every row
  -- either arm can ever see comes from this list, so a filter added here cannot
  -- be forgotten on one arm — which is the property the 0003 header claimed and
  -- this CTE actually delivers.
  --
  -- `d.client_id = any (p_client_ids)` is an `= any` over a NOT NULL column: the
  -- shared tier is its own client ROW (the 0004 migration's sentinel), so there
  -- is no three-valued logic here to get wrong. An empty array returns nothing,
  -- never everything, and an omitted argument is a Postgres error because the
  -- parameter has no default.
  with allowed_docs as (
    select d.id
      from public.documents d
     where d.tenant_id = p_tenant_id
       and d.status    = 'ready'
       and d.client_id = any (p_client_ids)
       and (p_document_ids is null or d.id = any (p_document_ids))
  ),
  -- The query is built ONCE, in a scalar subquery Postgres evaluates once, rather
  -- than recomputed per row. Recomputing is slower and is a place the two arms
  -- could drift apart. p_query_terms comes from normalizeForLexical, the same
  -- function that produced chunks.content_norm, so the two sides are symmetric by
  -- construction. Every emitted term is at least three characters, so no term can
  -- ever BE websearch_to_tsquery's own two-letter `or` operator.
  q as (
    select websearch_to_tsquery('simple', array_to_string(p_query_terms, ' or ')) as tsq
  ),
  -- The vector arm, truncated to its OWN declared depth. The depth is deliberately
  -- independent of p_match_count: an arm sized from the requested row count would
  -- make recall@5 and recall@20 describe two different retrieval systems.
  --
  -- There is NO similarity floor here. Truncating the candidate list before fusion
  -- is the one place a floor must not be applied — a row the vector arm scores
  -- weakly may still be the row the lexical arm ranks first. If a floor is wanted,
  -- it belongs on the fused output, and it is applied there in lib/rag/retrieve.
  vec_raw as (
    select c.id,
           1 - (c.embedding <=> p_query_embedding) as similarity,
           c.document_id,
           c.chunk_index
      from public.chunks c
     where c.tenant_id = p_tenant_id
       and c.embedding is not null
       and c.document_id in (select id from allowed_docs)
     order by c.embedding <=> p_query_embedding, c.document_id, c.chunk_index
     limit p_vec_depth
  ),
  -- row_number() is computed OUTSIDE the depth-limited subquery. A window function
  -- over the whole matching set forces a full sort, and the ANN index is only
  -- usable when there is an ORDER BY ... LIMIT. Invisible at 143 chunks; a full
  -- scan on every chat request at any real corpus size.
  vec as (
    select id,
           similarity,
           row_number() over (order by similarity desc, document_id, chunk_index) as rank_ix
      from vec_raw
  ),
  -- The lexical arm. ts_rank_cd with normalisation bitmask 33 (= 1|32): divide by
  -- 1 + the logarithm of the document length, then scale into (0, 1). Bitmask 0 is
  -- FORBIDDEN by 05-SEARCH-SPACE.md — it applies no length normalisation at all,
  -- so a longer chunk outranks a shorter one mechanically, which feeds the measured
  -- hub-chunk problem this corpus already has.
  --
  -- ts_rank_cd needs POSITIONAL information and returns zero for a stripped
  -- tsvector, so nothing here may ever be wrapped in the position-discarding
  -- tsvector function. A silent zero on every row produces a fused ranking
  -- identical to pure vector search, which reads from the outside as "hybrid did
  -- not help" rather than as a defect.
  --
  -- It reads the SAME allowed_docs list the vector arm does. That is the whole
  -- point of this migration: there is no second copy of the scope to forget.
  lex_raw as (
    select c.id,
           ts_rank_cd(c.content_tsv, (select tsq from q), 33) as score,
           c.document_id,
           c.chunk_index
      from public.chunks c
     where c.tenant_id = p_tenant_id
       and c.content_tsv @@ (select tsq from q)
       and c.document_id in (select id from allowed_docs)
     order by ts_rank_cd(c.content_tsv, (select tsq from q), 33) desc,
              c.document_id, c.chunk_index
     limit p_lex_depth
  ),
  lex as (
    select id,
           score,
           row_number() over (order by score desc, document_id, chunk_index) as rank_ix
      from lex_raw
  ),
  -- FULL OUTER JOIN, never an intersection-only join: a join that keeps only rows
  -- both arms returned can merely reorder the intersection, which is the opposite
  -- of the point of fusion. The lexical arm's whole measured value on this corpus
  -- is two questions it finds that the vector arm does not, and one of them is
  -- retrieved by nothing else in this system at any depth.
  --
  -- coalesce(..., 0.0) on BOTH arms: NULL + 0.0164 is NULL, and every single-arm
  -- row would then sort to one end of the list regardless of its rank.
  fused as (
    select coalesce(lex.id, vec.id)                       as id,
           lex.rank_ix                                    as lexical_rank,
           lex.score                                      as lexical_score,
           vec.rank_ix                                    as semantic_rank,
           vec.similarity                                 as similarity,
           coalesce(1.0 / (p_rrf_k + lex.rank_ix), 0.0)
         + coalesce(1.0 / (p_rrf_k + vec.rank_ix), 0.0)   as fused_score
      from lex
      full outer join vec on lex.id = vec.id
  )
  -- HARN-04, the third and last ordering site. The reciprocal-rank sum produces
  -- GENUINE exact ties constantly and at every position — ranks 3 and 7 sum to
  -- exactly what ranks 4 and 6 do — so without a deterministic secondary sort two
  -- runs of the identical configuration return different lists.
  -- (document_id, chunk_index) and not chunks.id: reprocessing re-inserts with
  -- fresh uuids, so a uuid tiebreak reorders ties on every corpus rebuild.
  --
  -- The join to public.documents here reads the TITLE. It is not a second filter
  -- location: every id in `fused` already came through allowed_docs, and adding a
  -- predicate to this join would be the duplication this migration removed.
  select c.id, c.document_id, d.title, c.chunk_index, c.content,
         c.page_from, c.page_to,
         f.similarity, f.lexical_rank, f.lexical_score, f.semantic_rank, f.fused_score
    from fused f
    join public.chunks    c on c.id = f.id
    join public.documents d on d.id = c.document_id
   order by f.fused_score desc, c.document_id, c.chunk_index
   limit p_match_count;
$$;

-- ------------------------------------------------- the superseded signature
-- DROPPED by its FULL argument list. `drop function if exists <name>` with no
-- argument list is ambiguous the moment an overload exists and errors rather than
-- dropping anything. The list below is copied from the 0003 migration's own
-- revoke/grant lines, which is how `pg_proc` sees it. The drop is deliberately NOT
-- recursive: nothing depends on this function, and a recursive drop would silently
-- remove whatever did.
drop function if exists public.search_chunks_hybrid(
  uuid, extensions.vector, text[], integer, uuid[], integer, integer, integer);

-- The superseded signature's grants neither transfer nor disappear with it, so the
-- new function needs its own pair, naming its own full argument list.
revoke all on function public.search_chunks_scoped(
  uuid, extensions.vector, text[], uuid[], integer, uuid[], integer, integer, integer) from public;
grant execute on function public.search_chunks_scoped(
  uuid, extensions.vector, text[], uuid[], integer, uuid[], integer, integer, integer)
  to anon, authenticated, service_role;

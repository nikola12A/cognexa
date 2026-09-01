-- ===========================================================================
-- 0003_hybrid_search.sql — FUSE-01, FUSE-02, FUSE-07, HARN-04
--
-- Hybrid lexical + vector retrieval, fused with Reciprocal Rank Fusion, in ONE
-- SQL function.
--
-- WHY THE FUSION LIVES IN SQL. Phase 6 must enforce per-client scoping, and a
-- fusion computed in TypeScript would give it two predicate locations to get
-- right instead of one. Every candidate this product ever returns is produced by
-- the single function below, so a filter added here cannot be forgotten on one
-- arm.
--
-- WHY THE ARMS' RANKS COME BACK AS COLUMNS. Arm isolation, complementarity and
-- hit attribution are then computable from a single call. The alternative —
-- querying each arm again to find out where a row came from — measures a second
-- retrieval and reports it as the first.
--
-- THE MECHANISM IS "hybrid lexical + vector, fused with RRF". The extension that
-- would provide true term-frequency-saturated ranking is not installable on this
-- platform, so it is not named here as something this schema delivers.
--
-- The lexical configuration below is not chosen here. It is the outcome of the
-- standalone measurement in 05-LEXICAL-ARM.md: mechanism ts_rank_cd (MRR 0.1495
-- against the trigram arm's 0.0036), truncation N = 6, normalisation bitmask 33.
-- ===========================================================================

-- --------------------------------------------------------------- FUSE-07
-- The superseded signature is DROPPED, not superseded in place.
--
-- `create or replace` cannot change a return type, and adding a parameter creates
-- an OVERLOAD rather than replacing anything — both would stay callable, and the
-- old one takes no query terms and applies no fusion. That is the unscoped
-- overload a stale bundle, a copied snippet or a hand-written SQL Editor query
-- would reach, and it is the same hole Phase 6's client filter would leak
-- through. Dropping it is what closes it.
--
-- The argument type list is copied verbatim from 0001_init.sql's own revoke/grant
-- lines, which is how `pg_proc` sees it. The drop is deliberately NOT recursive:
-- nothing depends on this function today, and a recursive drop would silently
-- remove whatever did.
drop function if exists public.match_chunks(
  uuid, extensions.vector, integer, double precision, uuid[]);

-- ---------------------------------------------- load pgvector into this backend
-- MEASURED, NOT DEFENSIVE. Without this line the CREATE below fails on Supabase
-- with `42501 permission denied to set parameter "hnsw.ef_search"`.
--
-- Why: `hnsw.ef_search` is registered by pgvector's shared library, which Postgres
-- loads lazily on first use of a vector VALUE. Naming `extensions.vector` in a type
-- list — as the drop above does — reads the catalog only and does not load it. Until
-- the library is in the backend the parameter is an unrecognised *placeholder*, and
-- Postgres lets only a superuser put a placeholder in a function's SET clause,
-- because a placeholder may resolve to a SUSET variable later. On Supabase the
-- migration role `postgres` is not a superuser.
--
-- `0001_init.sql` never hit this: it created the extension and built an HNSW index
-- over real vectors in the same session, so the library was already loaded by the
-- time it reached its own SET clause. The dependency was invisible there and is
-- explicit here. Evaluating one vector literal is what makes the parameter known.
do $$ begin perform '[0]'::extensions.vector; end $$;

-- ------------------------------------------------------- the fusion function
-- SECURITY INVOKER is load-bearing and carried over from 0001_init.sql: a
-- SECURITY DEFINER function bypasses RLS on the tables it reads, so Milestone 2's
-- policies would silently enforce nothing on the hottest query in the product.
--
-- p_tenant_id is FIRST and has NO DEFAULT, so Postgres errors on a caller that
-- forgets it — a silent cross-tenant leak becomes a hard failure.
--
-- search_path is `public, extensions` and NEVER '': pgvector lives in
-- `extensions` and an empty search path breaks the <=> operator at run time.
create or replace function public.search_chunks_hybrid (
  p_tenant_id       uuid,
  p_query_embedding extensions.vector(1536),
  p_query_terms     text[],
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
as $$
  -- The query is built ONCE, in a scalar subquery Postgres evaluates once, rather
  -- than recomputed per row. Recomputing is slower and is a place the two arms
  -- could drift apart. p_query_terms comes from normalizeForLexical, the same
  -- function that produced chunks.content_norm, so the two sides are symmetric by
  -- construction. Every emitted term is at least three characters, so no term can
  -- ever BE websearch_to_tsquery's own two-letter `or` operator.
  with q as (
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
      join public.documents d on d.id = c.document_id
     where c.tenant_id = p_tenant_id
       and d.tenant_id = p_tenant_id
       and d.status = 'ready'
       and c.embedding is not null
       and (p_document_ids is null or c.document_id = any (p_document_ids))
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
  lex_raw as (
    select c.id,
           ts_rank_cd(c.content_tsv, (select tsq from q), 33) as score,
           c.document_id,
           c.chunk_index
      from public.chunks c
      join public.documents d on d.id = c.document_id
     where c.tenant_id = p_tenant_id
       and d.tenant_id = p_tenant_id
       and d.status = 'ready'
       and c.content_tsv @@ (select tsq from q)
       and (p_document_ids is null or c.document_id = any (p_document_ids))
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
  select c.id, c.document_id, d.title, c.chunk_index, c.content,
         c.page_from, c.page_to,
         f.similarity, f.lexical_rank, f.lexical_score, f.semantic_rank, f.fused_score
    from fused f
    join public.chunks    c on c.id = f.id
    join public.documents d on d.id = c.document_id
   order by f.fused_score desc, c.document_id, c.chunk_index
   limit p_match_count;
$$;

revoke all on function public.search_chunks_hybrid(
  uuid, extensions.vector, text[], integer, uuid[], integer, integer, integer) from public;
grant execute on function public.search_chunks_hybrid(
  uuid, extensions.vector, text[], integer, uuid[], integer, integer, integer)
  to anon, authenticated, service_role;

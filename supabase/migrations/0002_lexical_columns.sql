-- 0002_lexical_columns.sql — the lexical STORAGE for LEX-02.
--
-- Bulgarian morphology and stop-word removal happen in TypeScript, symmetrically, because
-- no Bulgarian dictionary can be loaded on this platform (probe P2 — the server named the
-- tsearch_data file it failed to open) and the `simple` configuration does no morphology at
-- all (probe P1 — 29 configurations, `russian` and `serbian` among them, no `bulgarian`).
-- content_norm is written by the application through lib/rag/text/lexical.ts; content_tsv
-- derives from content_norm and NEVER from content, so index-time and query-time processing
-- cannot drift apart.
--
-- WHAT THIS MIGRATION DELIBERATELY DOES NOT DO. It leaves the similarity-search function
-- declared in 0001_init.sql byte-identical and adds no retrieval behaviour whatsoever: two
-- columns, two indexes, one extension, all additive. The fusion function is plan 05-10.
-- Adding a column is not the same thing as querying it, and
-- after this migration the correct statement is still "the lexical storage exists" — the arm
-- has never matched a row, and LEX-03/LEX-04 are what will prove it in 05-09.
--
-- Written replay-safe (`if not exists` throughout) even though nobody can prove it here:
-- Docker is absent from this machine, so `supabase db reset` and `supabase db diff` are
-- unavailable and 0001_init.sql has itself never been replayed from zero. `db:verify:remote`
-- asserts the LIVE schema; it does not assert replay.

-- ------------------------------------------------------------------- content_norm
-- NULLABLE ON PURPOSE, AND WITHOUT A DEFAULT. NULL is the unambiguous "never normalised"
-- signal, and a chunk that was never normalised must stay distinguishable from one that
-- normalised to an empty string (a chunk of pure punctuation, or of tokens all shorter than
-- LEXICAL_MIN_TERM_LENGTH, legitimately produces '').
--
-- The recorded lesson this obeys is listChunksNeedingEmbedding's: A COLUMN DEFAULT CAN LIE.
-- chunks.embedding_model defaults to 'text-embedding-3-small' and therefore claimed that
-- model on 55 rows that carried no vector at all, which is why the staleness predicate needs
-- its `embedding is null` arm. A default of '' here would reproduce that failure exactly.
alter table public.chunks
  add column if not exists content_norm text;

-- ------------------------------------------------------------------- content_tsv
-- A `generated always as` column over the RAW `content` column is banned: it cannot call the
-- TypeScript normaliser, so it would index one string while the query side built terms from
-- another — the silent index/query asymmetry lib/rag/text/lexical.ts exists to make
-- unreachable. Over content_norm the same construct is correct AND self-maintaining: nothing
-- can write content_norm without content_tsv following in the same statement.
--
-- coalesce(..., '') is what keeps the column non-null-safe for a never-normalised row; such a
-- row gets an EMPTY tsvector, which matches nothing, which is the honest behaviour.
alter table public.chunks
  add column if not exists content_tsv tsvector
    generated always as (to_tsvector('simple', coalesce(content_norm, ''))) stored;

create index if not exists chunks_content_tsv_idx
  on public.chunks using gin (content_tsv);

-- ----------------------------------------------------------------------- pg_trgm
-- Declared here rather than left as drift. 05-04's probe run created pg_trgm (and pgroonga)
-- on the hosted project with no migration naming either, which a replay from zero would not
-- reproduce. This migration adopts pg_trgm, so this migration declares it.
--
-- pgroonga is NOT declared here, and that is a decision rather than an omission: nothing in
-- this file uses it, and a migration that installs an extension it does not use would make a
-- replayed database carry a dependency it cannot justify. It stays recorded in
-- deferred-items.md for 05-09, the plan that decides whether the PGroonga arm survives its
-- positive control.
create extension if not exists pg_trgm with schema extensions;

-- The trigram candidate indexes the SAME column the tsvector is generated from, so LEX-05's
-- mechanism comparison is a one-line index swap in a query rather than a second migration and
-- a second backfill. Both arms therefore see byte-identical text, which is the only way their
-- comparison measures the MECHANISM rather than two different normalisations of the corpus.
create index if not exists chunks_content_norm_trgm_idx
  on public.chunks using gin (content_norm extensions.gin_trgm_ops);

-- ------------------------------------------------------------- accent folding: none
-- NO accent-folding extension is installed, and that is a measured decision. The one
-- PostgreSQL ships for the purpose IS available on this platform — probe P3 lists it as
-- available and not installed — and its shipped rules file carries exactly two Cyrillic
-- rules, Ё→Е and ё→е, neither of which involves a letter of the Bulgarian alphabet. It is
-- verifiably inert on this corpus, and an inert moving part in the normalisation path is
-- strictly worse than no moving part at all. It is named in full, with the evidence, in
-- .planning/phases/05-…/05-PLATFORM-PROBES.md § P3; it is deliberately not named here,
-- because this plan's own acceptance check requires the string to be absent from this file
-- so that the extension cannot be installed by any route, including a careless copy-paste.

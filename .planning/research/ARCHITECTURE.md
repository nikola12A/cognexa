# Architecture Research

**Domain:** Adding hybrid (lexical + vector) retrieval and per-client sub-tenant scoping to a live, deployed, measured Bulgarian RAG pipeline
**Milestone:** v1.1 — Phase 5 (retrieval quality) and Phase 6 (client scoping)
**Researched:** 2026-08-26
**Confidence:** HIGH on the integration points (every file and function below was read in this repo at this commit); HIGH on the Postgres/pgvector mechanics; **LOW-MEDIUM on the refusal-threshold recommendation — it is genuinely open and is presented as options, not as a pick.**

> **Scope discipline.** Nothing here is greenfield. Every section names what **exists** (file + function, verified by reading), what is **MODIFIED**, and what is **NEW**. The sibling documents `PITFALLS.md` and `FEATURES.md` are treated as decided input; where this document disagrees with one, it says so explicitly — see § 0.3.

---

## 0. The system as it actually is (verified 2026-08-26)

Read, not summarised from the milestone brief.

### 0.1 The retrieval path, end to end

```
                        ┌──────────────────────────────────────────────┐
   BROWSER              │  app/(dashboard)/chat  ·  /search  ·  /documents
                        │  components/chat/*  ·  components/search/*   │
                        └───────────────┬──────────────────────────────┘
                                        │ POST JSON
┌───────────────────────────────────────┴──────────────────────────────┐
│  ROUTE HANDLERS (runtime = 'nodejs', dynamic = 'force-dynamic')      │
│                                                                      │
│  app/api/chat/route.ts          app/api/search/route.ts              │
│   • zod BodySchema               • zod BodySchema                    │
│     { messages, documentIds }      { query, topK, minSimilarity,     │
│   • question = raw latest turn       documentIds }                   │
│   • GATE 1  results.length===0   • returns { results, count, tookMs }│
│     → returns ABOVE the model    • NO generation, ever               │
│   • buildRagPrompt(...)            (tests/llm-boundary.test.mjs)     │
│   • streamText + pumpWithAbstentionGate  ← GATE 2                    │
│   • maxDuration = 60                                                 │
└───────────────────────────────┬──────────────────────────────────────┘
                                │  searchChunks(opts)
┌───────────────────────────────┴──────────────────────────────────────┐
│  lib/rag/retrieve/index.ts — "THE only file that names match_chunks" │
│    1. getTenantId()            (lib/rag/tenant.ts, env-derived)      │
│    2. embedQuery(opts.query)   (lib/rag/embed/query.ts) ← live call  │
│    3. dims assertion vs EMBEDDING_DIMS                               │
│    4. ragClient().rpc('match_chunks', { p_tenant_id,                 │
│         p_query_embedding: JSON.stringify(vector),                   │
│         p_match_count, p_min_similarity, p_document_ids })           │
│       types from lib/rag/store/client.ts: MatchChunksArgs / Result   │
│    5. listChunkHeadingPaths(chunkIds)  ← SECOND read, store/chunks   │
│    6. map rows → RetrievedChunk[]  (+ tookMs)                        │
└───────────────────────────────┬──────────────────────────────────────┘
                                │  PostgREST
┌───────────────────────────────┴──────────────────────────────────────┐
│  public.match_chunks(uuid, vector, int, float8, uuid[])              │
│    language sql · stable · SECURITY INVOKER                          │
│    set search_path = public, extensions                              │
│    set hnsw.ef_search = 100                                          │
│    join chunks c → documents d                                       │
│    WHERE  c.tenant_id = p_tenant_id                                  │
│      AND  d.tenant_id = p_tenant_id                                  │
│      AND  d.status = 'ready'                                         │
│      AND  c.embedding is not null                                    │
│      AND  (p_document_ids is null or c.document_id = any(...))       │
│      AND  1-(c.embedding <=> p_query_embedding) >= p_min_similarity  │
│    ORDER BY c.embedding <=> p_query_embedding      ← NO TIEBREAKER   │
│    LIMIT p_match_count                                               │
└──────────────────────────────────────────────────────────────────────┘
```

### 0.2 Facts that constrain every design below

| Fact | Verified where | Consequence for v1.1 |
|---|---|---|
| `searchChunks` is the **single** call site for `match_chunks` — but this is asserted **in prose only** | `lib/rag/retrieve/index.ts` L11-21 | See § 0.3 correction C1. The lexical arm must not become a second call site, and nothing mechanical currently stops it. |
| The RPC returns exactly 8 columns: `chunk_id, document_id, document_title, chunk_index, content, page_from, page_to, similarity` | `0001_init.sql` L122-131 | Any fusion number requires a `RETURNS TABLE` change = a **signature change** = a new overload unless the old one is dropped. See § 1.4, AP-1. |
| `heading_path` is **not** returned by the RPC; it is fetched by a second query `listChunkHeadingPaths`, filtered on `tenant_id` and `in('id', chunkIds)` only | `retrieve/index.ts` L54-58; `store/chunks.ts` L353-378 | A second, **unscoped-by-client** `chunk_id → text` read exists today. Phase 6's most easily missed hole. |
| `p_document_ids uuid[] default null` already implements an optional scope filter, plumbed zod → route → `searchChunks` → RPC | `chat/route.ts` L94, L128; `search/route.ts` L42, L59; `retrieve/index.ts` L33, L45 | `client_id` has a working precedent for the **plumbing**. It must **not** copy the `null ⇒ unfiltered` **semantics**. See § 3.2. |
| `MIN_SIMILARITY = 0.16` is applied **inside the vector WHERE clause**, before any ranking is exposed | `config.ts` L154; `0001_init.sql` L154 | With fusion this truncates one arm's candidate list before fusion — the wrong place (PITFALLS 11). |
| Gate 1 in chat is literally `if (results.length === 0)` | `chat/route.ts` L142 | Gate 1 is **not a threshold today**. `MIN_SIMILARITY` inside SQL is only what makes an empty list *possible*. |
| The eval runner passes `minSimilarity: 0` **always**, by documented rule | `eval-retrieval.mjs` L281-286 | The eval and production run **different similarity floors** — deliberately. Preserve this through the fusion change. |
| The eval runner calls the real `searchChunks` via `--import ./tests/ts-resolve.mjs` | `eval-retrieval.mjs` L50-56, L91; `package.json` `eval:retrieval` | The harness measures the production path. Hybrid work is automatically measured — provided the fused shape survives the mapping in `retrieve/index.ts`. |
| The eval keys on `content_hash` recomputed from returned `content`, refuses stale fixtures, supports `document_title` scoping, `--preflight-only`, `_blocked` | `eval-retrieval.mjs` L150-155, L214-265, L227-241 | Substantial parts of the "deterministic harness" already exist. § 2.4 lists only what is missing. |
| **`scripts/retrieval-verify.mjs` already asserts `count(pg_proc where proname='match_chunks') = 1`**, plus `prosecdef = false`, `hnsw.ef_search=100` in `proconfig`, `search_path` containing `extensions`, and a **4-fragment body-drift check** | `retrieval-verify.mjs` L229-296 | See § 0.3 correction C2. This is a bigger asset than PITFALLS credits — **and the fragment list breaks the moment fusion rewrites the body.** |
| `retrieval-verify.mjs` assertion 3 is a **tenant-isolation test using a byte-identical foreign vector** | `retrieval-verify.mjs` L396+, constants L62-70 | This is the exact template for the Phase 6 client-isolation test. Do not invent a new shape. § 3.4. |
| `retrieval-verify.mjs` forces the index with `set enable_seqscan = off; set enable_sort = off;` — a measured, documented pattern | `retrieval-verify.mjs` L19-42, L322-340 | The **inverse** knob (forcing an exact scan for eval) is the same kind of tool and has an in-repo precedent. § 2.3. |
| `scripts/gen-types.mjs` L82 hard-codes a sanity gate requiring the literal string `'match_chunks'` in the generated types | `gen-types.mjs` L81-86 | **Renaming the function breaks `npm run db:types`** with a misleading "has the migration been pushed?" error. Must be updated in the same commit. |
| `lib/rag/store/client.ts` exports `MatchChunksArgs` and `MatchChunksResult` derived from `Database['public']['Functions']['match_chunks']` | `store/client.ts` L38-39 | A rename or signature change breaks these two type aliases — a compile-time tripwire, which is good, but it is a call site. |
| Every `lib/rag/store/` helper resolves the tenant **internally** via `getTenantId()`; **none takes a tenant argument** ("No function here accepts a tenant argument") | `store/chunks.ts` L16-27 | ⚠️ Correction C3, § 0.3. `clientScope` **cannot** follow this pattern — it varies per request, not per deployment. |
| `chunks.tenant_id` is denormalised **on purpose**, and the stated reason is RLS-policy cost per vector-scan candidate row | `0001_init.sql` L61-63 | A precedent for denormalising `client_id` — but for a reason that does not exist this milestone. § 3.2 weighs it. |
| `revoke`/`grant` name the **full argument list** | `0001_init.sql` L159-161 | Changing the signature leaves the old overload granted to `anon`. AP-1. |
| `chat/route.ts` sets `maxDuration = 60`; `/api/documents/[id]/process` sets `maxDuration = 300` | `chat/route.ts` L34 | Two CTEs + any reranker must fit inside 60 s on the chat path. |
| `components/chat/RefusalCard.tsx` L24 already distinguishes gate 1 ("the SQL floor returned zero rows") from gate 2 (the model's marker) | `components/chat/RefusalCard.tsx` | The refusal UI already models two gates. Rebuilding gate 1 changes its copy/reason, not its structure. |
| `components/chat/Composer.tsx` L130 and `components/search/SearchPanel.tsx` L169 both encode knowledge of `d.status = 'ready'` filtering | those files | Two UI files reason about the retrieval predicate. A scope change must not leave them stale. |

### 0.3 Three corrections to the sibling research

Stated explicitly rather than silently designed around.

**C1 — There is no committed "one call site" boundary test.** PITFALLS 15.1 says `lib/rag/retrieve/index.ts` is "the only file in this repository that names `match_chunks`, **enforced by a committed boundary test**," and PITFALLS 15's remedy is to "extend the existing boundary test." Verified: `tests/llm-boundary.test.mjs` tests **only** the generation-SDK and embedding-SDK import boundaries — its patterns are `/@ai-sdk\/|\bgpt-5|openai\.chat\(/` and `/from ['"]openai['"]/`, with allow-lists for `app/api/chat/`, `lib/rag/chat/`, `components/chat/` and `lib/rag/embed/`. **No test mentions `match_chunks` or `.from('chunks')`.** The single-call-site rule lives in a docblock. **Consequence: this is not an "extend" task, it is a "create" task, and it must be scoped as such in Phase 5.** The good news is that the file structure makes it easy — the walk, the allow-list mechanism and the anti-vacuity assertions are all reusable verbatim.

**C2 — The `pg_proc` count assertion PITFALLS 14 asks for already exists.** It is in `scripts/retrieval-verify.mjs` (assertion 1, L229-242), not in `db-verify.mjs`, and it does more than count: it also asserts `SECURITY INVOKER`, the pinned `hnsw.ef_search=100`, an `extensions`-containing `search_path`, and that four specific body fragments are still present. **This is a stronger safety net than the research credits — and it is also a tripwire the milestone will trip:** the fragment `order by c.embedding <=> p_query_embedding` will no longer exist once the body is a fused `full outer join`. Updating that fragment list is a required, deliberate act, and it is the right place to add the new invariants (`full outer join`, `coalesce`, `, c.id` tiebreaker, the client predicate).

**C3 — The "required `tenantId` argument" pattern described in the milestone brief is not what the code does.** `lib/rag/store/chunks.ts` states plainly: *"No function here accepts a tenant argument; each resolves it via `getTenantId()`."* The tenancy boundary is `.eq('tenant_id', tenantId)` on every query with the id resolved from the environment. This matters because `clientScope` **cannot** be resolved that way — it is per-request. So Phase 6 introduces a genuinely **new** parameter-passing pattern into `lib/rag/`, rather than extending an existing one, and that is worth planning for rather than discovering. (PITFALLS 15's recommendation of a required discriminated union is still exactly right; it is just new, not an extension.)

---

## 1. Hybrid retrieval — where each piece lives

### 1.1 The lexical index: generated column vs. maintained column vs. separate table

**Recommendation: an application-maintained `content_norm text` column on `chunks`, with `content_tsv` generated *from it*, plus a GIN index.**

| Option | Verdict | Why |
|---|---|---|
| `content_tsv GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED` + GIN | ❌ **Incompatible with app-layer stemming** | A `STORED` generated column may only call `IMMUTABLE` SQL. It cannot invoke `normalizeForLexical()` in TypeScript. Using it forces the index side to be `to_tsvector('simple', content)` while the query side is the TS normaliser — the exact asymmetry PITFALLS 8 names as *the* silent-failure bug. |
| **`content_norm text` written by `lib/rag/store/chunks.ts`, + `content_tsv GENERATED ALWAYS AS (to_tsvector('simple', content_norm)) STORED`, + GIN on `content_tsv`** | ✅ **Recommended** | Resolves the question the brief flags: a generated column **is** possible — one level down. The asymmetry lives in `content_norm`, which the app owns; the tsvector derivation is immutable SQL and maintains itself. Symmetric by construction, testable offline as a pure function. |
| Plain `content_tsv tsvector` written by the app too | ✅ Acceptable | One less bit of SQL magic; one more thing the app can forget to write. Marginally worse. |
| A separate `chunk_lexemes` table | ❌ | Adds a join to the hot path, a second write in the inline processing route, and a second place `tenant_id`/`client_id` must be filtered — a new isolation surface (PITFALLS 15) for no benefit at 143 rows. |
| Expression index `gin(to_tsvector('simple', content))` | ❌ | Same asymmetry as the naive generated column, plus the planner only uses it when the query repeats the expression verbatim. Brittle. |
| `pg_trgm` GIN over raw `content` | ⚠️ **Only as the measured alternative** | The milestone commits to choosing `tsvector` vs `pg_trgm` by measurement. Architecturally they are the **same slot**. |

**Design consequence — build the slot, not the implementation.** Both candidates need (a) a derived normalised text representation, (b) a GIN index over it, (c) a rank expression. Because the *stemmed token stream* is its own `text` column, `tsvector` indexes it via the generated column **and** `pg_trgm` indexes the same column via `gin_trgm_ops` — and the trigram arm then gets far fewer trigrams than raw `content` would produce, which is PITFALLS 12's own recommendation. The two candidates become a one-line index swap, not two migrations.

```sql
alter table public.chunks
  add column content_norm text,                     -- app-written, space-joined stemmed tokens
  add column content_tsv  tsvector
    generated always as (to_tsvector('simple', coalesce(content_norm, ''))) stored;

create index chunks_content_tsv_idx on public.chunks using gin (content_tsv);
-- the pg_trgm candidate indexes the SAME derived column:
-- create index chunks_content_norm_trgm_idx
--   on public.chunks using gin (content_norm extensions.gin_trgm_ops);
```

**Rank expression, decided ahead of time** (PITFALLS 9): `ts_rank_cd` with an **explicit** normalization bitmask (`1|32` or `2|32`), never the default `0` which ignores document length. Never `strip()` the tsvector — `ts_rank_cd` returns zero on stripped vectors.

### 1.2 Backfill of the ~143 existing chunks

**Recommendation: a script, `npm run lexical:backfill`, modelled directly on `scripts/embed-backfill.mjs` — not a migration-time `UPDATE`.**

| Option | Verdict |
|---|---|
| Migration-time `UPDATE chunks SET content_norm = <sql expression>` | ❌ The normaliser is TypeScript. Reimplementing truncation-stemming or BulStem in PL/pgSQL creates a **second implementation of the one function that must be symmetric** — PITFALLS 8's failure mode, promoted into the schema. |
| `STORED` generated column over raw `content` | ❌ Backfills automatically, and that convenience is exactly the trap (§ 1.1). |
| **Script, idempotent, paged** | ✅ Same shape as an already-proven tool (`embed-backfill.mjs`, driven by `listChunksNeedingEmbedding` which loops on page 0 until empty — an interrupted run resumes with no offset arithmetic). Re-runnable, which is the decisive property: **the stemming strategy will change at least once** (truncation length tuning, or truncation → BulStem), and a migration-time UPDATE cannot be re-run when the algorithm changes. Also: the corpus was found empty once. |
| Reprocess every document through `/api/documents/[id]/process` | ❌ Re-extracts, re-chunks, **re-embeds**, issues fresh chunk uuids. Money and time for a derived column. |

**The predicate the backfill needs** mirrors `listChunksNeedingEmbedding`'s three-arm design (`store/chunks.ts` L189-225) and inherits its lesson: **a column default can lie.** If a `lexical_version` column defaults to `1`, rows that were never normalised will claim version 1. Either leave `content_norm` NULL as the "never normalised" signal (clean, since the column is new), or write the version explicitly only from code that actually ran — never from a default.

**Where the write goes on the live path:** `lib/rag/store/chunks.ts` → `replaceChunks`, which already builds the row objects (L76-91). Add `content_norm: d.contentNorm` computed in `lib/rag/chunk/` **in the same pass that already walks the chunk text** (PITFALLS 12: do not add a second full pass). `app/api/documents/[id]/process/route.ts` does not change; the field simply appears on the rows.

**Cost note for the 300 s budget:** the normaliser is O(tokens) pure JS on text already in memory. The real cost is GIN maintenance on a burst insert of ~55 rows through `CHUNK_INSERT_BATCH_SIZE = 200`. Measure with `npm run smoke:process` before and after on the real 15-page Bulgarian contract. At 143 chunks this is noise; recording the per-chunk delta is what gives the deferred queue decision a number.

### 1.3 Where RRF executes: SQL or TypeScript

**Recommendation: fusion in SQL, inside a single new RPC, with both input ranks returned as columns.**

A genuine three-way decision; the brief's criteria do not all point the same way.

| | **A. One SQL fn, two CTEs, `full outer join`, RRF in SQL** | **B. Two RPCs, fusion in TypeScript** | **C. One SQL fn returning both arms unfused; RRF in TypeScript** |
|---|---|---|---|
| Round trips | 1 | 2 | 1 |
| Preserves "one call site names the RPC" | ✅ | ⚠️ two RPC names — doubles the surface C1/PITFALLS 15.1 warn about | ✅ |
| Can log both input rankings | ✅ if `RETURNS TABLE` carries them | ✅ trivially | ✅ trivially |
| Fusion unit-testable without a DB | ❌ (and **no Docker on this machine** — PROJECT.md) | ✅ | ✅ |
| Candidate depth control | ✅ per-CTE `limit` | ✅ | ✅ |
| Tie determinism through fusion | in SQL `order by …, chunk_id` | in the JS comparator | in the JS comparator |
| **Risk of the arms diverging on `tenant_id` / `client_id` / `status='ready'`** | **Low — one WHERE, written once** | **High — two functions to keep in sync. This is the Phase 6 leak vector** | Low |
| Works with `retrieval-verify.mjs`'s existing body-drift assertion | ✅ one `pg_get_functiondef` to check | ❌ two functions, assertion must be duplicated | ✅ |

**Why A wins despite losing on testability.** The decisive criterion is isolation, not convenience. Phase 6 puts a `client_id` predicate on this query with **no RLS backstop**. Option B means writing that predicate correctly in **two** SQL functions; PITFALLS 15.1 names exactly this ("a second, unguarded path to the same data") as the most likely way client scoping leaks. One WHERE clause written once is worth more than an offline-testable fusion function. Secondarily, A is the only option that keeps `retrieval-verify.mjs`'s single-function drift assertion meaningful.

**How to recover the testability A loses:** RRF is ~15 lines of arithmetic. Implement `fuseRrf(lexical, semantic, k)` as a pure function in `lib/rag/retrieve/rrf.ts`, unit-test it against hand-built rank lists — **including the one-arm-only case PITFALLS 11 demands** — and use it as the reference implementation. It costs one small file and buys back the property that mattered.

### 1.4 The return shape, and every call site that must change

Today `RetrievedChunk` carries one number. Fusion produces up to five.

```sql
returns table (
  chunk_id        uuid,
  document_id     uuid,
  document_title  text,
  chunk_index     integer,
  content         text,
  page_from       integer,
  page_to         integer,
  similarity      double precision,   -- KEPT. Cosine; NULL when the row is lexical-only
  lexical_rank    integer,            -- NULL when the lexical arm did not return it
  lexical_score   double precision,   -- ts_rank_cd / word_similarity; NULL if absent
  semantic_rank   integer,            -- NULL when the vector arm did not return it
  fused_score     double precision    -- the RRF sum. NEVER shown to an end user.
)
```

Keeping `similarity` as a **nullable** column is deliberate: the eval's top-1 distribution, the `/search` sliders and all of the English-only threshold work read it. Dropping it would break three consumers to save one column.

**Every call site that must change — named, verified by reading:**

| # | File · symbol | What changes | New / Modified |
|---|---|---|---|
| 1 | `supabase/migrations/0002_*.sql` | New retrieval function: two CTEs, `full outer join`, `coalesce`, RRF, `order by fused_score desc, chunk_id`. Old signature **`drop function`d explicitly** with its full argument list. New `revoke`/`grant` naming the new full argument list | NEW |
| 2 | `lib/rag/retrieve/types.ts` — `RetrievedChunk` | +4 fields; `similarity: number \| null` | MODIFIED |
| 3 | `lib/rag/retrieve/types.ts` — `SearchOptions` | lexical terms / arm depths if exposed; `clientScope` in Phase 6 | MODIFIED |
| 4 | `lib/rag/retrieve/index.ts` — `searchChunks` | New RPC name; pass normalised query terms; map the four new columns | MODIFIED |
| 5 | `lib/rag/store/client.ts` — `MatchChunksArgs` / `MatchChunksResult` | Renamed/retyped from the new `Database['public']['Functions'][…]` entry. **Compile-time tripwire — good** | MODIFIED |
| 6 | **`lib/rag/text/lexical.ts` — `normalizeForLexical()`** | The single producer of both indexed lexemes and query terms (PITFALLS 8). `lib/rag/text/` already exists (`normalize.ts`, `tokens.ts`, `language.ts`, `sentences.ts`) | NEW, in an existing module |
| 7 | `lib/rag/retrieve/rrf.ts` — `fuseRrf()` | Pure reference implementation | NEW |
| 8 | `lib/rag/chunk/` + `lib/rag/store/chunks.ts` (`replaceChunks`) | Compute and write `content_norm` in the existing pass | MODIFIED |
| 9 | `lib/rag/config.ts` | `RRF_K = 60` **fixed, not swept** (PITFALLS 10), `LEXICAL_ARM_DEPTH` / `SEMANTIC_ARM_DEPTH` (≥30), `TS_RANK_NORMALIZATION`, truncation length, the corpus-derived Bulgarian stop-word list | MODIFIED |
| 10 | `app/api/search/route.ts` | Pass-through; response `results` grows fields. No request-schema change needed for hybrid itself | MODIFIED (small) |
| 11 | `app/(dashboard)/search/*` + `components/search/SearchPanel.tsx` | Three rank columns, arm attribution, tie-break indicator. **This is the only surface where the extra numbers may be visible** (FEATURES § A5) | MODIFIED |
| 12 | `app/api/chat/route.ts` | Gate 1 rebuilt via `judgeRelevance` (§ 1.5). Otherwise unchanged | MODIFIED |
| 13 | `components/chat/RefusalCard.tsx` | Its gate-1 explanation text ("the SQL floor returned zero rows") becomes wrong once gate 1 is a relevance judgement | MODIFIED |
| 14 | `lib/rag/prompt/*`, `lib/rag/citations.ts` | **Must NOT change.** Verify no fused score leaks into `envelope.citations` | UNCHANGED (assert) |
| 15 | `scripts/eval-retrieval.mjs` | Add arm ranks to the per-result records so per-retriever attribution is possible. `contentHash(r.content)` keying is unaffected | MODIFIED |
| 16 | **`scripts/retrieval-verify.mjs`** | **`REQUIRED_FRAGMENTS` (L278-283) breaks** — `order by c.embedding <=> p_query_embedding` no longer exists. Replace with the new invariants: `full outer join`, `coalesce`, the tiebreaker, the client predicate. Also update `proname` in assertion 1 and the hand-written body in assertion 2 (`bodyFor(op)`, L344-353) | MODIFIED — **do not skip** |
| 17 | **`scripts/gen-types.mjs` L82** | The sanity gate hard-codes the string `'match_chunks'`. A rename breaks `npm run db:types` with a misleading error | MODIFIED |
| 18 | `scripts/db-verify.mjs` | Add the `extversion` check for pgvector; optionally mirror the `pg_proc` assertion | MODIFIED |
| 19 | **A new boundary test** (`tests/rag-boundary.test.mjs`) | Per C1 this **does not exist** and must be created: no file outside `lib/rag/retrieve/` may name the retrieval RPC; no file outside `lib/rag/store/` may call `.from('chunks')`. Reuse `llm-boundary.test.mjs`'s walk, allow-list and anti-vacuity structure verbatim | NEW |
| 20 | `lib/database.types.ts` | Regenerate — the RPC `Args`/`Returns` types are what make #4 and #5 typecheck | REGENERATE |

**On naming the function.** Two options, interacting with AP-1:

- **Rename** (e.g. `search_chunks_hybrid`) and `drop function public.match_chunks(uuid, extensions.vector, integer, double precision, uuid[])`. The `pg_proc` assertion becomes "exactly one `search_chunks_hybrid` **and zero** `match_chunks`" — strictly stronger than "exactly one `match_chunks`", because a re-added overload restores the old *name*. Costs: `gen-types.mjs` L82, `retrieval-verify.mjs` `proname`, `store/client.ts` type aliases, and several comment references.
- **Keep the name, new signature.** Preserves the docblocks and the existing assertion string, but the assertion is weaker.

**Recommend renaming.** It makes the dangerous state *unnameable*, and forces every stale caller — a cached bundle, a copy-pasted snippet — to fail loudly instead of silently reaching an unfiltered function. The four breakages it causes are all compile-time or script-time, i.e. exactly the kind this project already uses as tripwires.

### 1.5 `MIN_SIMILARITY`, refusal gate 1, and the fused score — the genuinely open question

**State the problem precisely, because it is easy to state it wrongly.**

1. **Gate 1 today is not a threshold.** It is `if (results.length === 0)` (`chat/route.ts` L142), reachable only because `MIN_SIMILARITY = 0.16` sits inside the SQL WHERE clause and can empty the result set. Measured: fires **0/6** on real unanswerable questions in either language (`CHAT-04`).
2. **It fires 0/6 because of a measured property of the data, not a tuning miss.** On Bulgarian the 15 unanswerable questions have a *higher* median top-1 similarity (0.3887) than the 20 answerable ones (0.3845) — the populations are **inverted** (`config.ts` L148-153). No constant separates them at any value. As of the Phase 4 gate the English separation is gone too.
3. **An RRF score is structurally worse than similarity for this job.** `fused = Σ 1/(k + rank_i)` is a function of **rank only**. The top-ranked chunk of a query where nothing is relevant scores identically to the top-ranked chunk of a query with a perfect answer — `2/61 = 0.0328` when a chunk tops both arms, in **both** cases. The top fused score is very nearly constant across queries. **Thresholding it is thresholding a constant.**

So: **fusion does not solve the refusal problem, and it makes the naive version worse.** Any plan saying "rebuild gate 1 on the hybrid score" without saying *which number* is asserting something the mathematics does not support.

**The options, honestly.**

| Option | What it means in practice | Signal quality | Cost | Verdict |
|---|---|---|---|---|
| **O1. Threshold the fused RRF score** | `if (fused[0] < T) refuse` | **None.** Near-constant across queries by construction. Degenerates into "fewer than N rows came back" — today's gate in a new costume | trivial | ❌ **Do not.** The PITFALLS 6 trap |
| **O2. Keep thresholding cosine (`MIN_SIMILARITY`) unchanged** | Status quo | Measured **inverted** in Bulgarian; weak-to-absent in English | zero | ⚠️ Honest fallback. Closes nothing, breaks nothing. The known-working state in PITFALLS' recovery table |
| **O3. Threshold the lexical score** | Best lexical hit's `ts_rank_cd` / `word_similarity`, or "≥1 query term with IDF > X appears in ≥1 retrieved chunk" | **Has a real direction and a real scale**, unlike RRF. An unanswerable question genuinely shares fewer rare terms with the corpus. **But unmeasured on this corpus**, and it is precisely the signal that fails on paraphrased (conceptual) questions — the population that must not be over-refused | LOW — falls out of the lexical arm | ✅ Most promising cheap option. Its distribution comes free from the same run that produces the recall number |
| **O4. Rank agreement between the arms** | Boolean: "did any chunk appear in the top-N of **both** arms?" | Scale-free, needs no calibration, and is exactly what RRF's design rewards — read as a boolean rather than squeezed into a score. Genuine consensus signal | LOW — both ranks are already in the return shape (§ 1.4) | ✅ **Strongest structural fit.** Unmeasured, and cheap to measure |
| **O5. Cross-encoder reranker score** | A multilingual cross-encoder scores (query, chunk) | **The only calibrated query-document relevance number available anywhere in this system** | HIGH — new model dependency, new latency inside a 60 s chat ceiling, **Bulgarian coverage unverified** (PITFALLS § Open questions) | ⚠️ Correct-but-expensive. If the reranker is pulled in as the recall lever anyway, gate 1 should ride on it. Do **not** pull it in *for* the gate |
| **O6. Empty-scope short-circuit** | Before retrieval: if the active scope holds zero `ready` documents, return a distinct empty state, not a refusal | Not a relevance judgement — but removes a real class of false refusal (PITFALLS 17) | LOW | ✅ Build regardless of which of O2-O5 wins. Orthogonal |

**What this document recommends — a decision procedure, not a pick:**

1. **Instrument before deciding.** Produce, from a single run over the existing 20 answerable + 15 unanswerable Bulgarian fixtures, the distributions of **four** candidate signals side by side: top-1 cosine (the known-inverted baseline), top-1 lexical score, the count of top-5 chunks present in both arms, and — if the reranker lands — the top-1 cross-encoder score. **Four columns in one JSON file.** "Which signal separates" is empirical, cheap, and currently unanswered. Deciding it in a plan document would be guessing, and this project's record on guessing about Bulgarian retrieval is poor.
2. **Whatever wins ships with the false-refusal arm, in the same plan.** `scripts/chat-refusal-verify.mjs` (`npm run chat:refusal`) today measures refusals on questions that *should* be refused; a threshold that refuses everything scores 6/6 on it. Extend it to run the ~25 answerable fixtures and assert **zero** refusals. Building it after the threshold is how over-refusal ships.
3. **Gate 2 stays.** Measured 6/6 in both languages; it is the only working net. Gate 1 is a *cheap short-circuit for obvious cases*, never a replacement.
4. **If nothing separates, close `CHAT-04` honestly as still-unmet** — exactly as Phase 3 closed `EMB-07`. That is a legitimate outcome and it is better than shipping an over-refusing product. Over-refusal is invisible to every instrument this project owns and is strictly worse for the business than a wrong answer, because a wrong answer produces a complaint and a false refusal produces a silent lost customer.

**Architectural placement, independent of which signal wins.** The judgement belongs in a pure function, not inline in the route:

```
lib/rag/retrieve/relevance.ts                                    (NEW)
  export type RelevanceVerdict =
    | { answerable: true }
    | { answerable: false; reason: 'no-rows' | 'no-consensus' | 'weak-lexical' | 'low-rerank' | 'empty-scope' };

  export function judgeRelevance(results: RetrievedChunk[]): RelevanceVerdict;
```

`app/api/chat/route.ts` becomes:

```ts
const verdict = judgeRelevance(results);
if (!verdict.answerable) { /* the existing gate-1 branch, with verdict.reason as the log field
                              and as the data-refusal payload RefusalCard already renders */ }
```

This preserves the structural property `chat/route.ts` L131-141 exists to guarantee — **the gate returns above the model call site**, so "the model was never called" stays a fact rather than an assertion. It makes the judgement unit-testable offline against recorded fixtures, and it makes swapping O3 → O4 → O5 a one-file change with no route edit. `reason` also gives `RefusalCard.tsx` something honest to render.

**One sub-question with a clean answer:** `MIN_SIMILARITY` should move **out of the vector CTE's WHERE clause**. Applying it there truncates the vector arm's candidate list *before* fusion (PITFALLS 11) — the one place it definitely must not be. Move it to the final fused output if it is kept at all. `scripts/eval-retrieval.mjs` already passes `minSimilarity: 0`, so the eval is unaffected either way; production is what changes.

---

## 2. The deterministic measurement harness

The **first plan of the phase**, for a dependency reason, not a preference: every subsequent number in the milestone is unreadable without it.

### 2.1 The real sources of non-determinism, in this pipeline, concretely

| # | Source | Present here? | Eliminable? | How |
|---|---|---|---|---|
| 1 | **Embedding API variability for identical input.** `searchChunks` calls `embedQuery(opts.query)` **fresh on every run** (`retrieve/index.ts` L27). OpenAI embeddings are not deterministic; reported ~10 distinct vectors per 100 identical calls, run-to-run cosine as low as 0.968 | ✅ **Yes — on every eval question, every run** | **Fully** | Freeze query embeddings: embed each fixture question **once**, commit the vectors keyed on `sha256(question) + model + dims`, read from that file. Also set `encoding_format: 'float'` in `lib/rag/embed/client.ts` to remove the base64-decode component on the write path. **Highest-value single item in the harness** |
| 2 | **No deterministic tiebreaker.** `order by c.embedding <=> p_query_embedding limit p_match_count` and nothing else (`0001_init.sql` L155) | ✅ Latent | **Fully** | `, c.id`. One token. **And it must be threaded through the fusion**, not just the leaf arms — RRF sums small reciprocals that collide at the top-k boundary far more often than cosine distances do |
| 3 | **HNSW approximate search.** `set hnsw.ef_search = 100` is pinned on the function (and asserted by `retrieval-verify.mjs`), which makes it *stable for a fixed graph* — but any `REINDEX`, restore or re-seed rebuilds the graph and changes the candidate set | ⚠️ Latent. At 143 chunks the planner prefers a seq scan anyway (documented in `retrieval-verify.mjs` L7-17), so this is a **future** landmine | **Fully, for eval** | § 2.3 |
| 4 | **Corpus drift.** `d.status = 'ready'` is in the WHERE clause, so a document mid-reprocess silently vanishes from every result. `replaceChunks` deletes and re-inserts with fresh uuids and is **not transactional** (`store/chunks.ts` L47-57 states this outright). **And the hosted database was found completely empty once** | ✅ **Yes, and it has already happened** | **Fully** | Corpus fingerprint assertion — § 2.4 M1 |
| 5 | **LLM sampling.** `gpt-5.4-mini` at `reasoningEffort: 'none'` is still non-deterministic; the cause is batch-invariance, not temperature, and it is not fixable through a hosted API | ✅ Yes | **No** | Architectural: keep **every gate number in this milestone a retrieval number** (recall@5 already is), and report any generation-side number as a rate over n repeats with the n stated |
| 6 | **Environment drift** — local vs deployed, `.env`, and `MIN_SIMILARITY` read from `config.ts` at import time | ✅ Yes | **Partly** | Stamp environment + full retrieval config into every run record beside the existing model/dims stamp (`eval-retrieval.mjs` L340-345) |

**Which one plausibly explains the observed live incident** (a fluent five-citation wrong-document answer, then a refusal minutes later on the same deployment): **#1 and #5 together**, most likely. #1 reorders a top-5 whose ranks 4-6 are separated by <0.01 similarity; #5 flips a borderline case across the abstention-marker boundary. #4 is the strongest candidate for the *aggregate* drift Phase 4 measured (scoped fixture bit-identical while every unscoped one fell). #3 is unlikely at 143 chunks.

### 2.2 Does a deterministic tiebreaker fix rank instability?

**Partly — and the precision matters.**

- It **does** fix instability from float-equal distances resolving by physical row order, plan shape, or heap order after a re-embed. A real class, and it costs one token.
- It **does not** fix instability from *different distances*, which is what a fresh embedding of the same question produces. If the query vector changes, the distances change, and no tiebreaker helps. **The tiebreaker is necessary and insufficient; the frozen query embedding is what actually closes cause #1.**
- It becomes **far more important with RRF than it is today.** Exact cosine ties are rare. `1/(k+rank)` sums produce genuine exact ties constantly — two chunks at ranks 3 and 7 versus two at ranks 4 and 6 can land on identical sums. Ties at the top-k boundary are near-certain.

### 2.3 `ef_search`, exact scan, and whether bypassing HNSW is legitimate

**Legitimate — but only if reported as a second number, never as *the* number.**

- Forcing an exact scan changes what is measured: from "what the product returns" to "what the product would return with a perfect index." Different systems.
- **At 143 chunks they are almost certainly the same system.** `retrieval-verify.mjs`'s docblock documents this directly: at ~55 rows PostgreSQL correctly prefers a sequential scan, and pgvector's cost model deliberately produces that. So today the production path *is* effectively exact, and running the eval in forced-exact mode is close to free and close to meaningless — which is exactly why it should be built now, while it is cheap.
- **There is an in-repo precedent for the knob.** `retrieval-verify.mjs` already drives the planner with `set enable_seqscan = off; set enable_sort = off;` on a session, having *measured* that the first alone was insufficient (L19-42). The inverse — forcing exact — is the same kind of session-scoped cost knob, and the same caveat applies: session `set`, not `set local`, because `set local` outside an explicit transaction is a no-op.
- **The genuinely valuable framing:** exact-vs-approximate on the same fixture yields the **ANN recall gap** as an explicit number. Today it should be 0.000. The day it is not is the day the index started costing recall — and having the instrument already in place is how that gets *noticed* instead of misattributed to a retrieval change.

**Recommendation:** gate on the production path (index available, `ef_search = 100`). Report the exact-mode number **beside** it as a diagnostic. Do **not** gate on the exact number — gating on a path production does not take is precisely the "measures a different system" error. Raising `ef_search` for eval runs only would be worse than either: neither production nor exact.

### 2.4 Freezing the corpus — what exists vs. what is missing

**What `scripts/eval-retrieval.mjs` already does (do not redesign this):**

- Keys fixtures on `expected_content_sha256` == `chunks.content_hash`, recomputed from the returned `content` with the same formula as `lib/rag/chunk/index.ts` (L150-155). Deliberately *not* row uuids, with the reason written down (`store/chunks.ts` L321-331 repeats it).
- **Refuses to score a stale fixture** — `findExistingContentHashes(expected)`, stops and names the missing ids (L243-265).
- Refuses `_blocked` fixtures without producing a number (L214-222); refuses a fixture with no pairs and no `_blocked` reason.
- `--preflight-only`: validate without spending (L267-270).
- `document_title` scoping resolved to a `documentId` and passed as `documentIds` (L227-241).
- `minSimilarity: 0` always, with the circularity argument written down (L281-286).
- Machine-readable `--json` per query, including the full top-k with `contentSha256` (L295-321, L382-397).
- Stamps `model` and `dims` into the summary; prints them in the header (L202-209, L340-345).
- Never calls `process.exit()` — a measured Windows/Node fix so the shell sees 1 rather than 127 (L125-148).

**What is genuinely missing — five items, all small:**

| # | Missing | Why it matters | Where |
|---|---|---|---|
| **M1** | **Positive corpus fingerprint, not just negative staleness.** The current check proves "my expected chunks still exist." It does **not** prove nothing *else* moved — a new document, a re-embed, or a `status` flip changes what competes for the top-5 without touching any expected hash | Phase 4 measured this exact effect: corpus grew 2.4×, every unscoped fixture fell. Without a fingerprint that is indistinguishable from a retrieval regression | New preflight: `sha256(sorted documents.content_hash)` + `count(chunks)` + `count(chunks where embedding is not null)` + `embedding_model` + `embedding_dims`, asserted against a value committed in the fixture. **Fail loudly, do not warn.** `scripts/eval-corpus-dump.mjs` already has the read path |
| **M2** | **Frozen query embeddings.** `embedQuery` runs live on every question, every run | Removes non-determinism cause #1 entirely, and makes the eval offline and free — which makes re-running after a mistake cost nothing | A committed embedding fixture + a cache read in `lib/rag/embed/query.ts`, or a `SearchOptions.queryVector` bypass. **Note the architectural tension:** `searchChunks` currently owns embedding, which is what makes the eval measure the production path. A bypass means the eval measures *slightly* less than production — the right trade, but write it down |
| **M3** | **Repeat-run identity assertion.** `--repeat 3 --assert-identical`, comparing **per-question rank + ordered content-hash vectors** — not aggregates, not float similarities | Three runs giving 23/40 by three different routes is a failure an aggregate check passes. Comparing floats would fail on harmless drift | `eval-retrieval.mjs`, using the `--json` record shape it already emits |
| **M4** | **`eval:compare`** — a pure function of two `--json` files: aggregate deltas plus the **named** improved / regressed / unchanged lists, and `b`/`c` counts for McNemar | At n=40 the headline number is uninterpretable without `b`/`c` (PITFALLS § 0.4). **Needs no new measurement code** — the JSON already carries everything | NEW `scripts/eval-compare.mjs`; committed baselines in `tests/eval/baselines/` |
| **M5** | **Retrieval-config stamp + arm ranks + subgroup labels.** Today `model` and `dims` are stamped; `topK`, `minSimilarity`, `rrf_k`, arm depths, `ef_search`, `iterative_scan`, the normaliser version and — from Phase 6 — the **client scope** are not. Nor is `question_type` (concrete/conceptual) | Lesson 2 mechanised. The client scope specifically must be printed once Phase 6 lands (PITFALLS 18, 20), and the subgroup breakdown is what stops a pass hiding a conceptual-question regression (PITFALLS 4) | `eval-retrieval.mjs` summary object + fixture schema |

**Re-seed script vs. fixture manifest:** both, and they are different tools. The manifest (M1) is what makes a run *refuse* when the corpus moved. A re-seed path is what makes the corpus *recoverable* — and PITFALLS 18 is right that it should be a committed, idempotent artefact rather than a session, because the database has been found empty once. But note the honest limit: **re-seeding produces new chunk uuids and, if it re-embeds, new vectors — so a re-seed is a re-baseline event, not a restoration to bit-identity.** The fingerprint will catch that, which is the point.

### 2.5 How a run proves it is deterministic

```
npm run eval:retrieval -- fixtures/bg-contract.json --repeat 3 --assert-identical --json out/base.json
```

**The assertion:** for each of the 3 runs, the vector of `(question_id → rank, ordered top-k content hashes)` must be **byte-identical**. Not the aggregate. Not the similarities.

**When they are not identical — a diagnosis ladder, cheapest cause first:**

1. Does the **corpus fingerprint** differ between runs? → cause #4. Stop; the corpus moved mid-run. Nothing else is diagnosable until it is frozen.
2. Are the **query embeddings** frozen? If not, freeze them and re-run. If the divergence disappears → cause #1, closed permanently.
3. Do the differing positions carry **equal or near-equal scores**? → cause #2. Add/verify the tiebreaker, **including through the fusion**.
4. Does forcing an **exact scan** make it identical while the indexed path does not? → cause #3. Record the ANN recall gap; that is a real finding, not a harness bug.
5. Otherwise → environment (#6). Compare the stamped config blocks.

**And the gate on the instrument itself** (PITFALLS 3, endorsed unmodified): re-confirm the 0.600 / 0.550 baseline on the new harness **with the same questions failing**, before any retrieval change. Reproducing the aggregate with a *different* failure set means the harness differs from production, and every number after it is unreadable.

---

## 3. Per-client scoping

### 3.1 Table design

```sql
-- NEW
create table public.clients (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  name        text not null,
  archived_at timestamptz,                       -- soft delete (PITFALLS 19)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint clients_tenant_name_key unique (tenant_id, name)
);
create index clients_tenant_idx on public.clients (tenant_id) where archived_at is null;

create trigger clients_touch_updated_at
  before update on public.clients
  for each row execute function public.touch_updated_at();   -- reuse 0001_init.sql L98-105

-- MODIFIED
alter table public.documents
  add column client_id uuid references public.clients(id) on delete restrict;
--                                                          ^^^^^^^^^^^^^^^^
-- NEVER `on delete set null`: a departed client's documents would silently become
-- firm-wide shared — the worst available outcome.
-- NEVER `on delete cascade`: a client is a LABEL on a document, not its owner.
-- Contrast documents.tenant_id, which IS ownership and correctly cascades.

create index documents_tenant_client_idx on public.documents (tenant_id, client_id);
```

**Column notes:**

- `tenant_id` on `clients` follows the project's absolute rule, and keeps the Milestone-2 RLS policy a column compare.
- `unique (tenant_id, name)` prevents the "two rows both called ЕООД Иванов" confusion that FEATURES flags as the reason ЕИК is wanted. ЕИК itself is a P3 differentiator — leave it out until asked; adding a nullable text column later is free.
- `archived_at` rather than a delete. An accounting firm keeps records for years; archiving sidesteps the whole FK-action minefield for one nullable timestamp.
- Reuse `public.touch_updated_at()` — do not reinvent it.

**The NULL-vs-sentinel decision, which PITFALLS 16 correctly flags as genuinely open.**

| | **NULL = shared** (the milestone's stated design) | **Sentinel "Общи документи" client row** |
|---|---|---|
| Predicate | `d.client_id is null or d.client_id = p_client_id` | `d.client_id = any(p_client_ids)` |
| Three-valued-logic traps | Four, all silent (PITFALLS 16) | None |
| Index friendliness | `OR` over a nullable column commonly defeats a plain btree; compounds with post-filtered HNSW | Plain equality / `= any`; index-friendly |
| Legacy rows | Default to NULL = **shared** — every pre-Phase-6 document becomes visible to every client by schema default (PITFALLS 18) | The backfill is an explicit `UPDATE`, which the migration is forced to state |
| UI | Must render "absence" as a named thing anyway (FEATURES § B4.1) | The named thing already exists as a row |
| Cost | zero | one seed row per tenant; `client_id not null` becomes enforceable |

**Recommendation: the sentinel — stated as a deliberate deviation from the milestone text.** Three-valued-logic bugs are silent, there is no RLS backstop this milestone, and FEATURES independently concluded that the shared tier must be a **named first-class object in the UI regardless** — so the sentinel makes the storage match the presentation instead of translating between them at every read. Seed it with a **fixed uuid**, exactly as `0001_init.sql` L163-167 seeds the default tenant, so `db reset` reproduces it. If the sentinel is rejected, the predicate must be written **once**, commented, and covered by the four-case truth table (§ 3.4).

### 3.2 How the filter reaches the retrieval function: join vs. denormalise

`chunks` has no `client_id`.

| | **A. Join to `documents`** (`d.client_id`) | **B. Denormalise `client_id` onto `chunks`** |
|---|---|---|
| Reassignment cost | One-row `UPDATE documents` | Rewrite every chunk row of that document |
| Reassignment failure mode | Atomic | A half-failed rewrite leaves chunks pointing at the old client — **which is the leak.** And `replaceChunks` already documents that its own multi-step write is *not* transactional, so partial writes are a demonstrated failure mode in this codebase |
| Query shape | **The join already exists** — `join public.documents d on d.id = c.document_id` is in the current function (`0001_init.sql` L148), because `d.title` and `d.status` are already needed | One less predicate table, but the join cannot be removed anyway |
| Precedent | — | `chunks.tenant_id` **is** denormalised — but the stated reason is *RLS policy evaluation cost*, which does not exist this milestone |
| Post-filter under-return | Same either way (the predicate is applied after the HNSW scan regardless of which table it sits on) | Same |

**Recommendation: A (join).** The decisive point is that **the join is not an added cost — it is already in the query.** Option B's only real argument is the `tenant_id` precedent, whose stated justification does not apply yet; meanwhile B's failure mode is precisely the leak this phase exists to prevent, and reassignment is a table-stakes feature (FEATURES § B2). This agrees with FEATURES § B6.

**Should `client_id` follow the `documentIds` mechanism?** Same *plumbing*, emphatically **not** the same *semantics*:

- **Same:** zod field on the route body → typed option in `SearchOptions` → RPC parameter → predicate inside the SQL function. That path is proven end to end (`chat/route.ts` L94/L128 → `retrieve/index.ts` L33/L45 → `0001_init.sql` L153).
- **Different, and load-bearing:** `p_document_ids uuid[] default null` means **"null ⇒ no filter, search everything."** A `p_client_id uuid default null` read the same way means "null ⇒ search every client" — the leak, installed by copying a pattern. The required semantics are **"null ⇒ shared only."** Two protections:
  1. **No `default` on the parameter**, mirroring `p_tenant_id`'s defaultless design, so a caller who omits the key gets a Postgres error rather than a silent unfiltered search. The key must be *present*; its value may express "shared".
  2. **A required discriminated union in TypeScript** (PITFALLS 15): `clientScope: { kind: 'shared' } | { kind: 'client'; clientId: string }`. `clientId?: string` is the bug; a required union is the fix, because "no client selected" becomes a value the compiler forces every call site to construct. **Per correction C3 this is a new pattern in `lib/rag/`, not an extension of one** — `getTenantId()` resolves from the environment and cannot be the model here.

### 3.3 The SQL predicate, and `hnsw.iterative_scan`

**With NULL semantics:**

```sql
and (d.client_id is null or d.client_id = p_client_id)
--   ^ shared, always searched      ^ never true when p_client_id is null → "shared only"
```

One expression implements both decided behaviours. It is correct — and it carries the four traps.

**With the sentinel**, resolve the array in `lib/rag/retrieve/index.ts` from the `clientScope` union and pass `p_client_ids uuid[]`:

```sql
and d.client_id = any (p_client_ids)
```

`{kind:'shared'}` → `[SHARED_CLIENT_ID]`. `{kind:'client', clientId}` → `[clientId, SHARED_CLIENT_ID]`. Plain equality, index-friendly, no three-valued logic anywhere.

*Honest caveat:* this moves one step of scope **resolution** out of SQL, which slightly softens "enforced inside `match_chunks`, not at a call site". The mitigations: the parameter is defaultless and `not null`, so an absent or empty array is an error rather than "everything"; the resolution is a two-line pure function that can be unit-tested; and the *enforcement* — the predicate — is still in SQL. Worth stating in the phase plan so nobody discovers it later and calls it a violation.

**Interaction with `hnsw.iterative_scan` — where the design gets sharp:**

1. pgvector applies filters **after** the index scan. At `ef_search = 100`, a firm with 8 clients whose selected client owns ~12% of chunks leaves ~12 candidates, then the existing four predicates (`d.status`, `c.embedding is not null`, `p_document_ids`, `p_min_similarity`) cut further. **Fewer than `topK` rows come back, silently.** Retrieval quietly degrades for the customers with the most clients — and the Phase 5 number, measured at one client, can never show it.
2. The remedy is `set hnsw.iterative_scan = ...` alongside the existing `set hnsw.ef_search = 100` on the function — which means it lands in `proconfig` and **`retrieval-verify.mjs` assertion 1 should assert it**, exactly as it asserts `ef_search`. **Requires pgvector ≥ 0.8.** PROJECT.md carries only MEDIUM confidence on the minor Supabase ships. `select extversion from pg_extension where extname = 'vector';` is one query and it **blocks the Phase 6 design**; if < 0.8 the fallback is a substantially higher `ef_search` and accepting the latency.
3. **`relaxed_order` is dangerous specifically because of RRF.** It returns results slightly out of distance order. RRF consumes *rank positions* — approximate ordering feeds wrong ranks into `1/(k+rank)` and corrupts the fusion invisibly. Either use `strict_order`, or wrap the vector CTE in `with … as materialized (…)` and re-`order by` in the outer query **before** assigning `row_number()`. Not optional once both features coexist.
4. **Candidate depth interacts too.** PITFALLS 11 (via Supabase's reference implementation) wants ≥30 candidates per arm before fusion. Deeper arms *partially* mask under-return — and relying on that is how the problem goes unnoticed until a customer has 20 clients.

### 3.4 Where isolation is actually enforced, and how to make it testable

There is **no RLS and no auth** this milestone. The guarantee is application code plus a SQL predicate. Say that in the phase docs in those words — the outreach emails go out the day Phase 6 lands, and "client-scoped" must not be sold as access control (PITFALLS § Security Mistakes).

**The enforcement stack, strongest to weakest:**

1. **The predicate inside the retrieval function.** One WHERE clause, one place to get it right, and it is the same function RLS will wrap in Milestone 2. This is *why* fusion belongs in SQL (§ 1.3) — two SQL functions would mean two predicates.
2. **The defaultless RPC parameter.** A caller who omits it gets a Postgres error, exactly as `p_tenant_id` does today.
3. **The required discriminated union** on `SearchOptions` and on every `lib/rag/` helper that turns chunk ids into text. **New pattern (C3), not an extension.**
4. **A boundary test — which must be written, not extended (C1).** Create it in **Phase 5**, at the moment the lexical arm is created, not in Phase 6: the lexical retriever is the second path to chunk data, and if it lands unguarded, Phase 6 inherits a broken guarantee before the client column exists. Reuse `tests/llm-boundary.test.mjs`'s walk / allow-list / anti-vacuity structure verbatim.
5. **The second read.** `listChunkHeadingPaths(chunkIds)` (`store/chunks.ts` L360-378) filters on `tenant_id` and `in('id', chunkIds)` **only**. If it is not client-filtered, a stale or replayed `chunk_id` renders another client's document title and quoted passage into the UI. **The most easily missed hole in the phase, because it is not in the retrieval function at all.** PostgREST can express the filter as an inner-join select (`documents!inner(client_id)`) — or, more in keeping with this file's "name the columns, always" rule, as an explicit id-set intersection resolved in `lib/rag/store/`.
6. **Server-side validation of the submitted `client_id`.** A client-supplied UUID is not a scope. `POST /api/chat` must verify it exists and belongs to the caller's tenant *before* retrieval.

**The test that proves client A's question cannot retrieve client B's chunk.** Model it on `scripts/retrieval-verify.mjs` assertion 3, which already does exactly this for tenants — including the fixed obviously-test id (`00000000-…-0000000000ff`), the `ZZZ TEST` naming convention, and cleanup on every exit path.

```
Setup (idempotent, in the existing ZZZ test tenant):
  client A ── document A ── chunk A  ("срок на договора … 24 месеца")
  client B ── document B ── chunk B  (BYTE-IDENTICAL text ⇒ byte-identical vector)
  shared   ── document S ── chunk S

Assertions:
  1. scope = {kind:'client', clientId:A}
       → chunk A present, chunk S present
       → chunk B appears ZERO times                    ← the isolation assertion
  2. scope = {kind:'shared'}
       → chunk S only; A and B zero times
  3. scope = {kind:'client', clientId:B} → mirror of 1
  4. With NO client filter, chunk B's similarity is >= chunk A's
       → proves the FILTER is doing the work, not the ranking.
         (Directly mirrors assertion 3's existing "identical vector" design: without
          this, the test can pass because ranking happened not to surface B, which is
          not a guarantee at all.)
  5. listChunkHeadingPaths([chunkB.id]) under scope A returns EMPTY
       → the second read is filtered too
  6. The citation envelope from POST /api/chat contains zero references to document B
  7. select count(*) from pg_proc where proname = <retrieval fn> = 1,
     AND count where proname = 'match_chunks' = 0        ← if the function was renamed
  8. The four-case truth table (§ 3.1): (no selection × shared) hit,
     (no selection × client doc) miss, (client A × shared) hit, (client A × client B) miss
```

Run the whole thing against the **deployed** URL, per this project's established rule that localhost does not count.

### 3.5 Migration impact, and what needs reprocessing

**What the migration must do, in order:**

1. `create table public.clients` + indexes + the `touch_updated_at` trigger.
2. Seed the per-tenant sentinel row with a **fixed uuid** (if the sentinel design is chosen).
3. `alter table public.documents add column client_id … on delete restrict` + `documents_tenant_client_idx`.
4. **An explicit, commented backfill of the 5 existing documents.** Not a default. PITFALLS 18: the two defensible answers are "all shared" (honest for 5 demo documents) or "an Unassigned non-shared client" (fails closed for a real tenant). For the current corpus, all-shared is correct **and must be written down as a deliberate one-time decision** — because the eval fixtures must stay reachable at the scope the harness declares.
5. `drop function public.match_chunks(uuid, extensions.vector, integer, double precision, uuid[]);` — the **full argument list**, explicitly. Not `drop function if exists match_chunks` without an argument list, which is ambiguous when overloads exist.
6. `create function` the new scoped retrieval function, with its own `revoke`/`grant` naming its own full argument list.
7. Add `hnsw.iterative_scan` to the function's `SET` clauses (gated on the `extversion` check).

**Does anything already-embedded need reprocessing? No.**

- `client_id` lives on `documents`; no chunk row changes and no vector is touched.
- `content_hash` is unchanged, so **every committed eval fixture survives the migration** — which is exactly what makes PITFALLS 20's bit-identity check possible: run the identical eval immediately after the migration, **before** any behaviour change, and assert bit-identical output. A pure migration-safety check costing one command, and the only way to separate "the migration broke something" from "scoping changed the number."
- The one thing that *does* need a backfill is Phase 5's `content_norm` (§ 1.2) — a derived column, not an embedding.

**Two things that will look like retrieval regressions and are not:**

- If the backfill scopes a fixture document away from the eval's declared scope, recall drops to ~0. **The eval must print its client scope** (M5) so this is diagnosable at a glance.
- Shared documents compete for the same top-k slots as the client's own (FEATURES § B4.3). A large ЗКПО/НАП document in the shared set can crowd out a client contract, **especially on the lexical arm**, because tax law repeats the vocabulary of any tax question. **This means Phase 6 can move the Phase 5 gate number.** The mitigation FEATURES proposes — retrieve per-scope, then fuse — composes cleanly with the RRF machinery Phase 5 already builds and is a small change to the same function. Treat it as measure-then-maybe: crowding is currently a hypothesis with no data.

---

## 4. Build order

### 4.1 The hard dependencies

```
P5-1  Deterministic harness  ──── MUST PRECEDE ────► everything else
        M1 corpus fingerprint            M4 eval:compare + committed baselines
        M2 frozen query embeddings       M5 config stamp + subgroup labels
        M3 repeat-run identity
        + tiebreaker `, c.id`  (one-token migration; ships here)
        + recall@10 / recall@20 reported          [the reranker's ceiling]
              │
              ▼
P5-2  Baseline re-confirmation @ 0.600 / 0.550, SAME questions failing
      + lexical-overlap audit   [PITFALLS 1 — decides if hybrid can reach 0.75 at all]
      + three 10-minute checks: pg_ts_config list · ispell attempt · pgvector extversion
              │
              ▼
P5-3  Lexical arm ALONE      normalizeForLexical + content_norm + content_tsv + GIN + backfill
      + C5 lexical-copy positive control   ← smoke test; without it every later number is void
      + zero-match distribution printed for all 40 questions
      + tsvector vs pg_trgm measured on the SAME slot
      + CREATE the rag boundary test NOW  [correction C1 — it does not exist]
              │
              ▼
P5-4  Fusion    new RPC · full outer join · coalesce · RRF k=60 FIXED · arm depth >= 30
      + rrf.ts pure reference + unit tests (incl. one-arm-only)
      + return-shape change + all 20 call sites (§ 1.4)
      + UPDATE retrieval-verify.mjs REQUIRED_FRAGMENTS + gen-types.mjs sanity gate
      + C1/C2 arm isolation + complementarity ceiling
              │
              ├──────────────────────────────┐
              ▼                              ▼
P5-5  /search three-rank          P5-6  Refusal signal instrumentation
      drill-down (parallel)             (4 candidate distributions, one JSON)
                                        + chat:refusal FALSE-refusal arm
                                              │
                                              ▼
                                      P5-7  Gate 1 rebuilt via judgeRelevance()
                                            — or CHAT-04 closed as unmet, honestly
              │
              ▼
P5-EXIT  30/40 reported as `b`, `c`, McNemar p, and `m` (configs tried);
         subgroup non-regression; hub histogram; held-out set run ONCE;
         deployed chat:ttft + chat:refusal re-run
              │
              ▼
P6-1  Schema   clients + documents.client_id + explicit backfill + drop old fn signature
      + IMMEDIATE bit-identical eval re-run   [PITFALLS 20 — migration safety, not quality]
              │
              ▼
P6-2  Scope through the stack   clientScope union → searchChunks → SQL predicate
      + iterative_scan / strict_order (gated on the extversion answer from P5-2)
      + listChunkHeadingPaths filtered
      + the 8-assertion isolation test, on the DEPLOYED url
              │
              ▼
P6-3  UI + write path   client CRUD · assignment at upload · reassign · list by client
      · chat picker (persistent, bound per-message) · scope chip · client name on citations
              │
              ▼
P6-EXIT  scoped and unscoped reported as TWO numbers; four-case truth table green;
         pg_proc counts green; Storage-object deletion verified
```

### 4.2 Why this order and not another

- **The harness precedes everything** because it is what makes any change measurable, and because every number taken before the determinism proof is void. A dependency, not a preference.
- **The lexical-overlap audit precedes the lexical arm.** It costs an afternoon and can determine that hybrid alone cannot reach 0.75 even with a perfect lexical retriever — in which case the reranker stops being a fallback and becomes a co-requisite. Learning that on day 1 rather than day 9 is the phase's biggest schedule lever.
- **The lexical arm ships and is measured alone, before fusion.** A silently non-matching Bulgarian index (PITFALLS 7 — the most likely failure in the whole phase) is otherwise indistinguishable from "hybrid didn't help": a lexical arm matching nothing produces `coalesce(…, 0.0)` for every row and a fused ranking byte-identical to pure vector search.
- **The boundary test is created in Phase 5, not Phase 6.** Per C1 it does not exist. The lexical retriever is the second path to chunk data; unguarded, Phase 6 inherits a broken guarantee.
- **`retrieval-verify.mjs` is updated in the same plan as the fusion migration.** Its `REQUIRED_FRAGMENTS` list will fail otherwise, and the natural reflex — weakening the assertion to make it pass — is the exact trap its own docblock warns against.
- **Schema before scope-through-the-stack, and both before UI.** PITFALLS 18: a window where documents upload without a client while retrieval is already scoped makes documents invisible; the reverse makes them universally visible. The second is worse, so the assignment path must not lag the filter.
- **Phase 6 opens with a bit-identity check, not a feature.** It separates "the migration broke something" from "scoping changed the number" — the attribution problem PITFALLS 20 predicts.

### 4.3 What can genuinely proceed in parallel

| Genuinely parallel | Why it is safe |
|---|---|
| `/search` three-rank drill-down (P5-5) vs. refusal instrumentation (P5-6) | Both consume the fused return shape; neither writes to the other's surface |
| `rrf.ts` + its unit tests vs. the SQL fusion migration | The TS version is the reference implementation; writing it first *helps* the SQL |
| `eval:compare` (M4) vs. the frozen-embedding cache (M2) | M4 is a pure function of two JSON files that already exist in the current format |
| The Bulgarian normaliser's inflection-pair unit tests vs. everything | A pure function with no database dependency |
| Demo video + outreach email copy vs. the entire build | PROJECT.md already states these run in parallel |
| Client CRUD UI vs. the retrieval predicate (P6-2) | Only after P6-1's schema lands. The table and the list page do not depend on the filter |

| Looks parallel, is not | Why |
|---|---|
| Hybrid work and harness work | The whole point of the ordering. Changing the instrument and the system in one step makes both unreadable |
| The lexical index and the fusion function | Fusion cannot be validated while the lexical arm's match rate is unknown |
| Phase 5 gate and Phase 6 | Phase 6 can move the Phase 5 number through the shared-document top-k budget. Freeze and record Phase 5's number before Phase 6 starts |
| The reranker and the refusal gate | If the reranker lands it is the best refusal signal (O5). Calibrating another signal first and then swapping wastes the work — an argument for deciding the reranker question **early** (via recall@20 and the overlap audit), not for building it early |

---

## 5. New vs. modified — the consolidated inventory

### NEW

| Path | What |
|---|---|
| `lib/rag/text/lexical.ts` | `normalizeForLexical(s): string[]` — the **single** producer of both indexed lexemes and query terms; plus the committed corpus-derived Bulgarian stop-word list |
| `lib/rag/retrieve/rrf.ts` | `fuseRrf()` pure reference implementation |
| `lib/rag/retrieve/relevance.ts` | `judgeRelevance()` — gate 1's decision, isolated and offline-testable |
| `lib/rag/store/clients.ts` | Client CRUD; tenancy resolved via `getTenantId()` like its siblings |
| `supabase/migrations/0002_*.sql` | Lexical columns, GIN index, tiebreaker, hybrid retrieval function, old signature dropped |
| `supabase/migrations/0003_*.sql` | `clients`, `documents.client_id`, explicit backfill, scoped retrieval function, `iterative_scan` |
| `scripts/lexical-backfill.mjs` | Idempotent, paged, modelled on `embed-backfill.mjs` |
| `scripts/eval-compare.mjs` | Pure function of two `--json` files; b/c/McNemar; named regressions |
| `tests/rag-boundary.test.mjs` | **The call-site boundary test that does not currently exist** (C1) |
| `tests/eval/baselines/*.json` | Committed baseline records |
| `tests/eval/query-embeddings.json` | Frozen query vectors keyed on `sha256(q)+model+dims` |
| `tests/lexical-normalize.test.mjs` | Bulgarian inflection-pair symmetry assertions |
| `tests/rrf.test.mjs` | Fusion arithmetic incl. the one-arm-only case |
| `app/api/clients/route.ts` (+ `[id]`) | Client CRUD routes |

### MODIFIED

| Path | What |
|---|---|
| `lib/rag/config.ts` | `RRF_K = 60`, arm depths, `ts_rank` normalization bitmask, truncation length, stop words, `SHARED_CLIENT_ID` |
| `lib/rag/retrieve/types.ts` | `RetrievedChunk` +4 fields, `similarity` nullable; `SearchOptions` + `clientScope` union |
| `lib/rag/retrieve/index.ts` | New RPC name, query-term argument, scope argument, new column mapping, optional `queryVector` bypass for eval |
| `lib/rag/store/client.ts` | `MatchChunksArgs` / `MatchChunksResult` type aliases retargeted |
| `lib/rag/store/chunks.ts` | Write `content_norm` in `replaceChunks`; **client-filter `listChunkHeadingPaths`** |
| `lib/rag/store/documents.ts` | `client_id` on create / list / reassign |
| `lib/rag/chunk/` | Produce `contentNorm` on each `ChunkDraft`, in the existing pass |
| `app/api/chat/route.ts` | `clientId` in `BodySchema` + tenant-ownership validation; gate 1 via `judgeRelevance`; scope bound to the message |
| `app/api/search/route.ts` | `clientId` in `BodySchema`; pass-through |
| `app/api/documents/upload-url/route.ts` | Client assignment at upload — must resolve **before** the file is sent, because processing is inline |
| `app/(dashboard)/search/*`, `app/(dashboard)/chat/*`, `app/(dashboard)/documents/*` | Three-rank drill-down; client picker; scope chip; shared bucket |
| `components/search/SearchPanel.tsx`, `components/chat/Composer.tsx`, `components/chat/RefusalCard.tsx` | New columns; scope control; refusal reason copy |
| `scripts/eval-retrieval.mjs` | Corpus fingerprint, `--repeat/--assert-identical`, frozen embeddings, config+scope stamp, arm ranks, recall@10/@20, subgroup breakdown |
| **`scripts/retrieval-verify.mjs`** | `proname`, `REQUIRED_FRAGMENTS`, the hand-written `bodyFor()` query, `iterative_scan` in `proconfig`, plus the client-isolation assertions |
| `scripts/db-verify.mjs` | pgvector `extversion` check |
| `scripts/chat-refusal-verify.mjs` | **False-refusal arm** over the answerable fixtures |
| **`scripts/gen-types.mjs` L82** | Sanity-gate string list, if the function is renamed |
| `lib/database.types.ts` | Regenerate after each migration |

### EXPLICITLY UNCHANGED (assert, do not touch)

| Path | Why |
|---|---|
| `lib/rag/prompt/*`, `lib/rag/citations.ts` | No fused score may reach the user surface. PROJECT.md bans numeric confidence, and RRF scores are rank artefacts with no calibrated meaning |
| `app/api/documents/[id]/process/route.ts` | `content_norm` appears on the rows `replaceChunks` inserts; the route's logic does not change. Only its **wall time** must be re-measured against the 300 s cap |
| `lib/rag/chunk/` chunk *sizing* | Changing chunk size invalidates every `content_hash` fixture. A **re-baseline**, not a tweak; out of v1.1 scope |
| `app/api/search/route.ts`'s no-generation rule | `tests/llm-boundary.test.mjs` asserts it, and `/search` is the only clean instrument for separating retrieval failure from generation failure |

---

## 6. Anti-patterns specific to this integration

### AP-1: `create or replace function` with an added parameter
**What people do:** add `p_client_id` and call it a replace.
**Why it's wrong:** Postgres cannot change a signature in place — it creates a **new overload**. The old five-parameter function survives, keeps its `grant` to `anon`/`authenticated`/`service_role` (`0001_init.sql` L159-161), and stays callable over PostgREST, which resolves overloads by the JSON keys in the request body. A stale bundle or copy-pasted snippet then performs an **unscoped, cross-client vector search over the public API**, with no error and no log line.
**Do this instead:** `drop function public.match_chunks(uuid, extensions.vector, integer, double precision, uuid[]);` with the full argument list, in the same migration. `retrieval-verify.mjs` assertion 1 already catches the residue — keep it green rather than weakening it. Renaming makes the dangerous state unnameable.

### AP-2: `clientId?: string`
**What people do:** make the new scope optional so existing call sites keep compiling.
**Why it's wrong:** the one call site that omits it is a cross-client leak that produces no error. It is the same shape as `p_document_ids default null`, whose "null ⇒ everything" semantics are correct for document filtering and catastrophic for client scoping.
**Do this instead:** a required discriminated union, so "no client selected" is a value the compiler forces you to construct.

### AP-3: `GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED`
**What people do:** take the automatic backfill.
**Why it's wrong:** it hard-codes the index side to a normalisation the query side cannot reproduce, because the query side runs a TypeScript stemmer. Under `simple`, `договорът`, `договора` and `договори` are three unrelated lexemes; the query's most important content word is the one that fails to match. The result is a hybrid that is silently pure vector search — indistinguishable from "hybrid didn't help."
**Do this instead:** app-written `content_norm`, and a generated `content_tsv` **over `content_norm`**, which is immutable and legal.

### AP-4: `inner join` between the two fusion CTEs
**What people do:** join the arms on `chunk_id`.
**Why it's wrong:** fusion can then only reorder the intersection — the exact opposite of the point of hybrid retrieval. Same class: omitting `coalesce(1.0/(k+rank), 0.0)`, which turns every one-arm-only row into `NULL` and makes the outer join an inner join with extra steps.
**Do this instead:** `full outer join` + `coalesce` on both arms, arm depth ≥30, and a committed test constructing a chunk found by only one arm.

### AP-5: Copying Supabase's `hybrid_search` recipe verbatim
**What people do:** it is the canonical, correct-looking reference.
**Why it's wrong:** it is written for English, where `to_tsvector('english', …)` and `websearch_to_tsquery('english', …)` share a dictionary and symmetry is free. `websearch_to_tsquery` also cannot emit prefix labels and knows nothing about the TS normaliser.
**Do this instead:** take the **CTE / full-outer-join / RRF skeleton** and nothing else. Build the tsquery from an already-normalised, already-escaped term array — never interpolate user text.

### AP-6: Thresholding the fused score to close `CHAT-04`
**What people do:** `if (fused[0] < T) refuse`, tuned on the 15 unanswerable questions.
**Why it's wrong:** RRF's top score is near-constant across queries because it depends only on rank. The threshold means nothing, and over-refusal is invisible to `chat-refusal-verify.mjs`, which has no false-positive arm — a gate that refuses everything scores 6/6.
**Do this instead:** § 1.5. Measure four candidate signals, build the false-refusal arm first, and be willing to close `CHAT-04` as unmet.

### AP-7: A "search all clients" toggle on `/search`
**What people do:** add it for demo convenience on an operator-only page.
**Why it's wrong:** the one place isolation is bypassable is the one place it will eventually be clicked — and `/search` is used live during calibration.
**Do this instead:** do not build it in v1.1. If an operator escape hatch is genuinely needed, keep it env-gated and out of the UI.

### AP-8: Weakening `retrieval-verify.mjs` to make it pass after the migration
**What people do:** the fragment list fails, so the fragment is deleted.
**Why it's wrong:** the script's own docblock identifies this as the trap it exists to avoid, and it has already been resisted once (the `enable_sort = off` deviation was measured rather than the assertion weakened).
**Do this instead:** replace each fragment with the new invariant it was protecting. `order by c.embedding <=> …` becomes `order by fused_score desc, chunk_id` **plus** `full outer join` **plus** `coalesce` **plus** the client predicate. The assertion should get *stronger* across this milestone, not weaker.

---

## 7. Scaling notes (what breaks, and when)

| Scale | What changes |
|---|---|
| **Today — 1 tenant, 0 clients, 5 documents, 143 chunks** | The planner prefers a seq scan (documented in `retrieval-verify.mjs`); the HNSW index is effectively decorative; post-filter under-return cannot occur; GIN maintenance is invisible. **Everything here is cheap now, which is exactly why the tests should be written now.** |
| **First real firm — ~20 clients, ~200 documents, ~10k chunks** | Post-filtered HNSW under-return becomes real (a client owning 5% of chunks leaves ~5 candidates out of `ef_search = 100`). `iterative_scan` starts mattering. GIN maintenance on burst inserts starts pressing the 300 s inline budget — this is where the deferred queue decision gets forced. |
| **Several firms** | `hnsw.max_scan_tuples` (default 20 000) becomes the knob. RLS + auth turns the `SECURITY INVOKER` choice and the denormalised `chunks.tenant_id` into the payoff they were designed to be. |

**First bottleneck, named:** not latency — **silent under-return under a selective `client_id` filter.** It degrades recall with no error, no log and no code change, and it gets worse for the customers with the most clients. The regression test for it (§ 3.4, plus PITFALLS 13's seeded N-client fixture asserting exactly `topK` rows) costs almost nothing at 143 chunks and is uninventable after the fact.

**Second bottleneck:** the inline processing path. `replaceChunks` is already documented as non-transactional across a delete and N batched inserts; adding GIN maintenance to the same burst is what turns "comfortable, not marginal" into a timeout on a customer's first upload. The response *now* is to record the per-chunk write cost so the queue decision arrives with a number attached — not to build the queue.

---

## 8. Open questions this document cannot close

| Question | Why it matters | How to close it |
|---|---|---|
| **Which signal, if any, separates answerable from unanswerable?** | Decides whether `CHAT-04` can be closed at all. The only measured signal (cosine) is *inverted* in Bulgarian | One run producing four side-by-side distributions over the existing 20 + 15 fixtures. Cheap, and it is the pivot of § 1.5 |
| **Which pgvector minor does Supabase ship?** | `iterative_scan` needs ≥ 0.8, and Phase 6's correctness depends on it | `select extversion from pg_extension where extname = 'vector';` — one query, **blocks the Phase 6 design** |
| **Do custom ispell/hunspell dictionaries work on hosted Supabase?** | If yes, the whole TypeScript-normaliser design and its asymmetry risk become unnecessary | `select cfgname from pg_ts_config;` then attempt `create text search dictionary`. Ten minutes, Phase 5 |
| **What is the lexical-overlap profile of the 40 fixtures?** | Determines whether hybrid can reach 0.75 at all, and whether the reranker is a fallback or a co-requisite | PITFALLS 1's audit. One afternoon, **before any SQL** |
| **Does a multilingual cross-encoder handle Bulgarian?** | It is both the recall fallback lever and the only credible calibrated refusal signal | Belongs in STACK research; answer before Phase 5 plans its fallback |
| **Do shared documents crowd the client's top-k?** | Decides whether per-scope retrieve-then-fuse is P1 or P2, and whether Phase 6 moves the Phase 5 number | Measurable the moment `client_id` filtering exists, on the frozen harness |
| **Sentinel vs. NULL for the shared tier** | Silent three-valued-logic bugs with no RLS backstop, versus one seed row | A Phase 6 plan decision. This document recommends the sentinel and marks it as a deviation from the milestone text |
| **Rename the retrieval function, or keep `match_chunks`?** | Renaming yields a strictly stronger `pg_proc` assertion but breaks four things by design | A Phase 5 plan decision. This document recommends renaming; the four breakages are all compile-time or script-time tripwires |

---

## Sources

**Read directly in this repository, 2026-08-26 (HIGH — the code is the authority):**
- `supabase/migrations/0001_init.sql` — full schema, `match_chunks` body and grants, `chunks.tenant_id` denormalisation rationale, HNSW index, `touch_updated_at`, seed tenant, storage bucket
- `lib/rag/retrieve/index.ts` — the single-call-site docblock, `embedQuery` per call, `JSON.stringify(vector)`, the `listChunkHeadingPaths` second read, the D-10 rationale for not changing `RETURNS TABLE`
- `lib/rag/retrieve/types.ts` — `RetrievedChunk`, `SearchOptions`, `SearchResult`
- `lib/rag/store/chunks.ts` — the "no function accepts a tenant argument" rule, `replaceChunks`'s non-transactional caveat, the three-arm backfill predicate and the column-default-lies lesson, `findExistingContentHashes`, `listChunkHeadingPaths`
- `lib/rag/config.ts` — `MIN_SIMILARITY = 0.16` with its full measurement provenance (inverted BG populations), `SEARCH_*`, `EVAL_*`, `CHAT_ABSTENTION_MARKER`, chunking constants
- `app/api/chat/route.ts` — gate 1 as `results.length === 0` above the model call site, `documentIds` plumbing, `maxDuration = 60`
- `app/api/search/route.ts` — retrieval-only rule, `minSimilarity` pass-through preserving explicit 0
- `scripts/eval-retrieval.mjs` — `content_hash` keying, stale-fixture refusal, `_blocked`, `--preflight-only`, `document_title` scoping, `minSimilarity: 0` rule, `--json` record shape, model/dims stamp, the no-`process.exit()` fix
- `scripts/retrieval-verify.mjs` — the `pg_proc` single-function assertion, `prosecdef`/`proconfig`/`search_path` checks, the 4-fragment body-drift list, the `enable_seqscan`/`enable_sort` measurement, the `<->`/`<#>` negative control, the byte-identical foreign-vector tenant-isolation test
- `scripts/gen-types.mjs` — the `@supabase/postgres-meta` no-Docker path and the L82 sanity gate that hard-codes `'match_chunks'`
- `tests/llm-boundary.test.mjs` — the actual scope of the only boundary test in the repo
- `package.json` scripts; directory inventory of `lib/rag/`, `scripts/`, `app/`, `components/`, `tests/`

**Sibling research, treated as decided input (read in full):**
- `.planning/research/PITFALLS.md` — § 0 statistics, Pitfalls 1-20, the technical-debt / integration / performance / security tables. This document adopts its conclusions on RRF `k=60`, the surviving-overload hazard, three-valued logic and the refusal-threshold analysis; extends the last into an explicit options table; and **corrects two of its claims about existing test coverage** (§ 0.3, C1 and C2)
- `.planning/research/FEATURES.md` — the harness gap analysis (§ A1-A4), the no-user-facing-surface verdict, the join-vs-denormalise fork (§ B6), the shared-tier naming argument (§ B4), the top-k crowding hypothesis

**Project record (HIGH):**
- `.planning/PROJECT.md` — v1.0 measurements, the 0.600 / 0.550 baseline, inverted similarity populations, the corpus-durability incident, the no-numeric-confidence rule, Vercel constraints, no-Docker
- `.planning/MILESTONES.md` — `EMB-07` and `CHAT-04` known gaps with their evidence

**Deliberately not consulted:** `.planning/milestones/v1.0-research/ARCHITECTURE.md`. PROJECT.md records its read-path as stale by Phase 4; every claim it would have supported was verified against current code instead.

---
*Architecture research for: hybrid retrieval + per-client scoping on a live Bulgarian RAG system*
*Researched: 2026-08-26*

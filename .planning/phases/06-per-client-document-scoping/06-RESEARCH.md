# Phase 6: Per-Client Document Scoping — Research

**Researched:** 2026-09-14
**Domain:** pgvector filtered ANN search, Postgres function-signature migration, TypeScript type-level scope enforcement, Next.js App Router CRUD surface
**Confidence:** HIGH on platform mechanics and on this codebase's own facts · MEDIUM on the one thing SCOPE-14 exists to settle (and that is correct — the probe is the decider, not this document)

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**D-01: The client picker REPLACES the existing single-document dropdown in `components/chat/Composer.tsx`, it does not coexist with it.** Picking a client (or leaving "Общи документи на кантората" / no selection) scopes retrieval to that client + shared, full stop. There is no additional per-document narrowing inside a client selection — REQUIREMENTS.md's Out of Scope table explicitly bans "Per-client retrieval tuning knobs," and a document-level dropdown layered under a client selection is exactly that knob. This also matches the real workflow ("ask about this client"), not "ask about this file."
- The `documentIds` plumbing that already exists in `searchChunks` / `/api/chat` / `Composer.tsx` is superseded by a client-scoped equivalent, not extended alongside it.

**D-02: A new, dedicated `/clients` page**, added as a fourth link in `AppHeader.tsx` (alongside Чат / Документи / Търсене). It lists clients with inline rename (same editable-in-place interaction style, no dialog primitive needed) and an archive action per client, plus a row to create a new one.
- Follows the project's existing "no modal/dialog primitive" constraint: archiving uses the same two-step inline confirm pattern `Composer.tsx` already uses for „Нов разговор" (`MESSAGES.chatNewConversationConfirm` / `...Yes` / `...No`) rather than introducing a new confirmation mechanism.

**D-03: A client selector appears in the upload flow before the file is picked** (defaulting to shared / no client), and **every row in the documents list (`components/upload/DocumentList.tsx`) gets its own inline client dropdown** that fires a reassignment update immediately on change. Both reuse the existing `<select>` styling Composer's document filter already established (`rounded-lg border border-neutral-300...`) rather than introducing a new control type.
- No batch-assignment UI. No "upload lands shared by default, assign later only" — the selector is presented at upload time, not deferred.

**D-04: A small neutral badge appears above every assistant turn** (both an answered response and a refusal), naming the scope that was searched — e.g. "🔎 Клиент X + общи" — reusing the project's existing neutral-colour discipline (the accent colour stays reserved for the send control and focus rings; the badge is not accent-coloured).
- **Citation chips get the client name appended**, e.g. `документ.pdf, стр. 3 (Клиент X)`.
- Refusal copy (SCOPE-12) names the scope inside the badge, not by rewriting the refusal sentence itself — the sentence stays as REFUSE-02's isolated, unit-tested function produces it; the badge is the added surface, not a change to that function's output.

> Note: `06-UI-SPEC.md` (approved, commit `54ea820`, amended `0d1f9df`) has since frozen the exact
> copy for all of the above. Where the UI spec and the illustrative examples in CONTEXT.md differ,
> **the UI spec wins** — CONTEXT.md itself marks the wording as "illustrative, not frozen final copy".

### Claude's Discretion

- Exact badge/pill markup, spacing, and Bulgarian wording beyond the pattern shown above. *(Now largely closed by 06-UI-SPEC.md.)*
- Whether `/clients` needs its own loading/empty states beyond what `/documents` already establishes as a pattern.
- The exact reassignment interaction detail (e.g. whether a reassignment shows a toast, matches the existing `router.refresh()` pattern documents.ts pages use, etc.) — implementer discretion within the existing UI conventions already scouted below.

### Deferred Ideas (OUT OF SCOPE)

None raised during this discussion that fall outside the phase — the four areas discussed were all within the SCOPE-01…15 boundary already fixed by REQUIREMENTS.md.

**Reviewed Todos (not folded):** None — `todo match-phase 6` returned zero matches.

### Out of Scope (from REQUIREMENTS.md — hard bans this phase must not violate)

| Banned | Reason |
|---|---|
| A "search all clients" escape hatch **anywhere in the UI** | It will get clicked by accident, and one accident is the leak the phase exists to prevent. (`Всички клиенти` on `/documents` is a **management filter that retrieves nothing** and is explicitly permitted by the UI spec; the chat picker must never have it.) |
| Auto-assigning a client by parsing document contents | A wrong auto-assignment *is* the leak |
| Client hierarchy, sub-entities, engagements | One flat level only |
| Cascading delete of a client's documents | Wrong given statutory retention obligations |
| Per-client retrieval tuning knobs | Multiplies the configuration space the gate is already fragile against |
| Changing the 40-question fixture set | Destroys the only valid before/after instrument |
| The word **"BM25"** in any plan, commit message or copy | `pg_search` / ParadeDB is not installable on Supabase |
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| SCOPE-01 | Create and rename a client | § Standard Stack (zero deps) · § Schema Decision (clients table shape, `unique (tenant_id, name)`) · § Code Examples (store module pattern) |
| SCOPE-02 | Assign at upload, reassign afterwards | § Schema Decision (why `documents.client_id` is the source of truth) · § Pitfall 6 (reassignment atomicity — the single strongest argument against denormalising) |
| SCOPE-03 | Firm-wide documents named everywhere, own picker row | § Sentinel vs NULL (the sentinel makes the named thing exist as a row, so storage matches presentation) · UI-SPEC copy table |
| SCOPE-04 | Filter enforced inside the retrieval SQL function | § The Retrieval Function Migration — **note the function has TWO arms and therefore two `where` clauses; the "one predicate location" claim is only true if the arms share one `allowed_docs` CTE** |
| SCOPE-05 | Required argument in TypeScript, omitting = compile error | § Encoding a Required Scope — verified mechanism: defaultless SQL param → typegen emits no `?` → TS error. **Plus a runtime throw, because the 3 `.mjs` call sites are never typechecked** |
| SCOPE-06 | The second, unscoped read is scoped too | § Code Examples — `listChunkHeadingPaths` in `lib/rag/store/chunks.ts` L487-507, proven by Phase 5's boundary test to be the ONLY other `chunks` read |
| SCOPE-07 | Cross-client isolation test against the deployed URL, proving the filter not the ranking | § The Isolation Test — the byte-identical-text/byte-identical-vector design, modelled on `retrieval-verify.mjs` assertion 3 |
| SCOPE-08 | Persistent chat picker, never resets | § Pitfall 7 (scope bound to the turn, not to the page) · UI-SPEC Interaction Contract |
| SCOPE-09 | Documents list filterable by client, visible shared bucket | § Schema Decision (`documents_tenant_client_idx`) · UI-SPEC |
| SCOPE-10 | Archive, never hard-delete; no cascade | § Schema Decision — `on delete restrict`, NEVER `set null`, NEVER `cascade`; `clients.archived_at` |
| SCOPE-11 | Visible scope label on every answer | § Pitfall 7 · UI-SPEC `ScopeBadge.tsx` |
| SCOPE-12 | Refusal copy names the scope | § Pitfall 7 — satisfied by the badge above `RefusalCard`, which stays byte-identical |
| SCOPE-13 | Citation chips carry the client name | § The Second Read — the client name must travel with the retrieved row, which decides whether the retrieval function's `RETURNS TABLE` grows a column |
| SCOPE-14 | `explain (analyze, buffers)` probe decides join vs denormalise | § **The SCOPE-14 Probe** — full probe design, including the two traps that would make the probe answer the wrong question |
| SCOPE-15 | Re-run frozen 40 **and** held-out 20 after scoping ships | § The Measurement Sequence — the three-step order that keeps the fingerprint gate usable |
</phase_requirements>

---

## Summary

This phase adds **zero npm dependencies**. Everything it needs is Postgres, the migration tooling, and
patterns this repository has already executed twice. The risk is not in choosing technology; it is
concentrated in four places, and three of them are already written down somewhere in the repo.

**First, the two research documents genuinely disagree, and neither is wrong on its own terms.**
`research/STACK.md` § 4.1 says *denormalise `client_id` onto `chunks`*, because a predicate on a joined
table cannot be pushed into the HNSW index scan and therefore `hnsw.iterative_scan` cannot compensate
for it. `research/ARCHITECTURE.md` § 3.2 says *filter by join*, because the join to `documents` is
already in the query and because rewriting every chunk row on reassignment has a non-atomic failure mode
— and that failure mode is precisely the leak this phase exists to prevent. Both name the same
`explain (analyze, buffers)` probe as the decider. **I did not find any pgvector document that states
the join case either way**, and I found a plausible counter-mechanism to STACK's argument (below), so
the probe is not ceremony: it is the only evidence that exists. The probe design in this document is
written to produce a *decision*, not a plan dump, and it names the two ways the probe can silently
answer the wrong question.

**Second, this codebase's retrieval function has two arms, not one.** `0003_hybrid_search.sql`'s own
header comment says fusion lives in SQL "so Phase 6 has exactly one predicate location". That is
half-true as written: `vec_raw` and `lex_raw` are two independent `where` clauses over
`chunks join documents`, and a client predicate added to one and forgotten in the other leaks through
the lexical arm. The fix is cheap and makes SCOPE-04's claim literally true: hoist the allowed-document
set into a single `allowed_docs` CTE that both arms consume. Do this regardless of how SCOPE-14 goes.

**Third, SCOPE-05's "fails to compile" is achievable mechanically and already proven here — for
TypeScript call sites only.** A defaultless SQL parameter causes `scripts/gen-types.mjs` to emit the
RPC arg without a `?` (verified: `p_tenant_id: string` vs `p_document_ids?: string[]` in
`lib/database.types.ts` L184-194), so omitting it is a hard `tsc` error. But **three of the six
`searchChunks` call sites are `.mjs` evaluation scripts**, and `tsconfig.json`'s `include` is
`**/*.ts` / `**/*.tsx` only — those files are never typechecked and `--experimental-strip-types` erases
the types at import. A runtime throw in `searchChunks` is not belt-and-braces; it is the only thing
covering half the call sites.

**Fourth, the measurement sequence is load-bearing and easy to get backwards.** `corpusFingerprint`
(`scripts/lib/fingerprint.mjs` L150-191) does **not** read `client_id`, so the migration and backfill
leave every frozen fixture's `expected_corpus_fingerprint` intact — which is exactly what makes
PITFALLS § 20's bit-identity check possible at zero cost, and also exactly why a backfill that scopes
a fixture document out of range would be **invisible to the gate**. Run the identity check *before*
teaching the fingerprint about clients, then re-baseline deliberately.

**Primary recommendation:** Run the SCOPE-14 probe first, on a seeded multi-client fixture large enough
that the planner picks HNSW without being forced; adopt the **sentinel shared-client row** (both
research documents independently reach it, from different arguments); rename the retrieval function
rather than overloading it; hoist the predicate into one `allowed_docs` CTE; and order the eval work
as identity-check → scoping-delta → SCOPE-15 re-run, never as one number.

---

## Project Constraints (from CLAUDE.md)

These are directives, not preferences. A plan that contradicts one is wrong even if it works.

| Directive | Effect on this phase |
|---|---|
| **Every table holding customer data has `tenant_id uuid not null`** | `clients.tenant_id` is mandatory. `unique (tenant_id, name)`, not `unique (name)`. Every `lib/rag/store/clients.ts` helper filters `tenant_id` explicitly. |
| **All RAG logic under `lib/rag/`; `lib/ai/` stays empty** | Client CRUD is data, not RAG — but the *scope type* and the *scope resolution* belong in `lib/rag/retrieve/`. A `lib/rag/store/clients.ts` matching the `documents.ts` shape is the right home for CRUD. |
| **Service role bypasses RLS ⇒ every query in `lib/rag/` filters `tenant_id` in application code** | There is no database safety net. Same rule now applies to `client_id`. |
| **`select('*')` banned; explicit column lists as single unbroken string literals** | `CLIENT_COLUMNS` follows `DOCUMENT_COLUMNS`' exact form (`lib/rag/store/documents.ts` L30). Concatenation widens the literal to `string` and collapses the row type to `GenericStringError` — a documented Phase 1 scar. |
| **Supabase CLI migrations, committed to git. Never author schema in the dashboard** | `supabase/migrations/0004_*.sql`. Regenerate types with `npm run db:types` after. |
| **`export const runtime = 'nodejs'` on RAG routes; no Edge** | Any new `/api/clients` route handler follows the existing route handlers. |
| **Prefix commands with `rtk`** (global CLAUDE.md) | `rtk git add`, `rtk npm run test`, etc., including inside `&&` chains. |
| **GSD workflow enforcement** | No direct edits outside a GSD command. |
| **Next.js in this repo is NOT the Next.js in training data** | Read `node_modules/next/dist/docs/` before writing any new route handler or page. The `/clients` page and `/api/clients` route are new App Router surfaces — this applies. |

---

## Standard Stack

### Core — nothing is added

| Component | Version | Purpose | Why standard |
|---|---|---|---|
| PostgreSQL | 17.6 (Supabase hosted) | Everything | Measured 05-04, not assumed |
| pgvector | **0.8.2** on the hosted project (upstream latest 0.8.6) | HNSW, `hnsw.iterative_scan` | Read from `pg_extension` in 05-04. ≥ 0.8.0, so iterative scans **exist here**. Re-assert at runtime — the probe should print it. |
| Supabase CLI (`supabase` npm) | `2.111.0` devDependency | `0004_*.sql` migration | Locked by CLAUDE.md |
| `@supabase/postgres-meta` | already installed | The probe's Postgres connection | `scripts/retrieval-verify.mjs` already uses it with `max: 1` — see § Reusable Assets |
| `@supabase/supabase-js` | `2.112.2` | CRUD + RPC | Unchanged |

### New npm dependencies: **zero**

Verified against the phase's actual needs: a `clients` table (Postgres), CRUD route handlers
(Next.js, already present), `<select>` controls (UI-SPEC declares zero registry blocks and zero npm
deps), an `explain` probe (postgres-meta, already installed), and a deployed-URL isolation test
(`chat-refusal-verify.mjs`'s fetch-against-deployed pattern, already present). No dialog primitive —
the two-step inline confirm is the shipped pattern. No toast primitive — UI-SPEC bans adding one.

**Do not run `npm install` in this phase.** If a plan reaches for a package, that is a signal the plan
has drifted out of the UI spec or out of `research/STACK.md` § 5.1's "zero required".

---

## The Schema Decision

### `clients` table — settled, low risk

Both research documents agree and nothing in the code contradicts them.

```sql
create table public.clients (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  name        text not null,
  archived_at timestamptz,                    -- SCOPE-10: soft delete, never a hard one
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint clients_tenant_name_key unique (tenant_id, name)
);
create index clients_tenant_idx on public.clients (tenant_id) where archived_at is null;

create trigger clients_touch_updated_at
  before update on public.clients
  for each row execute function public.touch_updated_at();   -- reuse 0001_init.sql L98-105

alter table public.documents
  add column client_id uuid references public.clients(id) on delete restrict;
create index documents_tenant_client_idx on public.documents (tenant_id, client_id);
```

**The FK action is a correctness decision, not a style choice.**

| Action | Consequence | Verdict |
|---|---|---|
| `on delete cascade` | A departed client's documents and chunks are destroyed; Storage objects leak while still holding tax data | ❌ Banned by REQUIREMENTS Out of Scope |
| `on delete set null` | A departed client's documents become **shared, firm-wide** — the single worst outcome available | ❌ Never. Write a comment in the migration saying why. |
| `on delete restrict` | The delete errors; archiving is the supported path instead | ✅ **Use this** |

`documents.tenant_id` correctly cascades because a tenant *owns* its documents. A client is a **label**
on a document, not its owner. Copying the `tenant_id` FK action here is the obvious move and is wrong.

### Sentinel shared-client row vs `NULL` — recommend the SENTINEL

`research/PITFALLS.md` § 16 reaches this on **correctness** grounds (three-valued logic).
`research/STACK.md` § 4.4 reaches it independently on **index** grounds.
`research/ARCHITECTURE.md` § 3.1 reaches it on a **third** set of grounds (backfill honesty + UI).
`research/FEATURES.md` § B4.1 concluded the shared tier must be a named first-class object in the UI
regardless. Four independent arguments, one conclusion.

| | `NULL` = shared | **Sentinel client row (recommended)** |
|---|---|---|
| Predicate | `d.client_id is null or d.client_id = p_client_id` | `d.client_id = any (p_client_ids)` |
| Three-valued-logic traps | Four, all silent | None |
| Index shape | `OR` over a nullable column — commonly a BitmapOr or a seq scan | Plain `= any` over a `not null` btree column |
| Legacy rows | Default to NULL = **shared**, i.e. every pre-Phase-6 document becomes visible to every client **by schema default** | The backfill is an explicit `UPDATE` the migration is forced to state |
| UI | Must render an absence as a named thing anyway | The named thing already **is** a row |
| Cost | zero | one seed row per tenant |

Seed it with a **fixed uuid**, exactly as `0001_init.sql` L163-167 seeds the default tenant, so
`supabase db reset` reproduces it and `db:verify` can assert it. Once every document is backfilled,
`documents.client_id` can become `not null` — which deletes the whole NULL branch from the codebase
permanently rather than leaving it as a path only legacy rows can reach.

**The one honest cost of the sentinel:** one step of scope *resolution* (`{kind:'shared'}` → `[SHARED_ID]`)
moves from SQL into `lib/rag/retrieve/`. State this in the plan so nobody later calls it a SCOPE-04
violation. The mitigations are real: the RPC parameter is defaultless and the array is `not null`, so an
absent or empty array is a hard error rather than "everything"; the resolver is a two-line pure function
with unit tests; and the **enforcement** — the predicate — is still in SQL.

### Backfill of existing documents — decide in the migration, with a comment

`PITFALLS § 18` gives two defensible answers: (a) everything → the sentinel "shared" client, honest for
the current 6-document demo corpus; (b) a per-tenant "Unassigned" non-shared client, which fails closed
for a real tenant.

**Recommend (a) for both live tenants, written down as a deliberate one-time decision** — because the
eval fixtures must stay reachable at the scope the harness declares, and (b) would make every frozen
fixture question unanswerable under a shared-only scope. Both tenants need it: the **default tenant**
(6 docs / 144 chunks) and the **eval tenant** (4 docs / 138 chunks). `scripts/eval-seed-corpus.mjs`
must create the sentinel and set `client_id` on every seeded document, or the next corpus rebuild
silently reintroduces unscoped rows.

**Order of operations matters and is not reversible.** Ship the `clients` table and upload-time
assignment **before or with** the retrieval filter, never after. A window where documents can be
uploaded without a client while retrieval is already scoped produces invisible documents; the reverse
produces universally visible ones. The second is worse.

---

## The SCOPE-14 Probe

This is the first thing the phase does, and its output is committed **before** the migration shape is
chosen. Everything below exists to stop the probe answering a question nobody asked.

### What the probe must actually decide

1. Does the `client_id` predicate land **inside** the vector `Index Scan` node's own `Filter`, or at a
   **higher** `Nested Loop` / `Hash Join` / `Join Filter` node?
2. With the predicate at real selectivity, does the vector arm return `p_vec_depth` rows, or **fewer**?
3. Does `hnsw.iterative_scan = 'strict_order'` change the answer to (2)?
4. Does the denormalised shape (`chunks.client_id`) change the answer to (1) or (2)?
5. Same four questions for the **lexical** arm's GIN scan — it has the same join and the same
   selectivity problem, and it is the arm nobody is watching because it ships disabled.

### Trap 1 — the function can NEVER be inlined, so you must EXPLAIN a copy of the body

`search_chunks_hybrid` is `language sql` **with `SET` clauses**. PostgreSQL will not inline a SQL
function that carries `SET`, so `explain (analyze) select * from search_chunks_hybrid(...)` shows a bare
`Function Scan` and nothing underneath. `scripts/retrieval-verify.mjs` already solved this — its
assertions 2 and 6 EXPLAIN hand-written copies of the two arm bodies, and it carries a **body-drift
check** against `pg_get_functiondef` (12 fragments) so the copies cannot silently stop describing the
real function. **Extend that machinery; do not build a second one.** A probe that EXPLAINs a copy which
has drifted from the shipped function is worse than no probe.

*(The alternative — `auto_explain` to see the plan from the inside — was noted as untried back in
Phase 3 (D-24) and its output goes to the Postgres log, which is not reachable from this project's
tooling. Do not spend the phase's first plan on it.)*

### Trap 2 — at 143 chunks the planner is right to ignore the index, and the probe measures nothing

A seq scan over 143 rows is exact and fast, and Postgres will choose it. Phase 3 already hit this:
`retrieval:verify` needed **`enable_sort = off` in addition to `enable_seqscan = off`**, because at 55
rows the planner escaped to a Bitmap Index Scan plus a top-N sort and still ignored the vector index.

Two complementary defences, and the probe should do **both**:

- **Seed volume.** ~3,000–5,000 synthetic chunks across ~10 clients in the `ZZZ TEST` tenant, with the
  target client owning ~10–12% of them. That is the selectivity at which pgvector's documented failure
  appears ("If a condition matches 10% of rows, with HNSW and the default `hnsw.ef_search` of 40, only
  4 rows will match on average"). Random 1536-dim vectors are fine — plan shape and row counts are what
  is being measured, not ranking quality. Generate them in SQL, not through the embedding API.
- **Forced plans as a control.** `set enable_seqscan = off; set enable_sort = off;` and re-EXPLAIN, so
  the probe reports both the natural plan and the forced-index plan. If they disagree, say so.

**Connection discipline is load-bearing.** `retrieval-verify.mjs` uses `PostgresMeta({ max: 1 })` with
an explicit comment: session GUCs set in one query and read in the next must land on the same physical
connection, and `SUPABASE_DB_URL` must point at port **5432** (session mode), not 6543. Reuse it.

### Trap 3 — the probe must compare two shapes, so both must exist during the probe

The probe cannot decide join-vs-denormalise by EXPLAINing only the join shape. Build a scratch table in
the ZZZ test tenant — `public.zzz_probe_chunks`, same columns plus `client_id uuid not null`, its own
`hnsw (embedding vector_cosine_ops)` index with `m=16, ef_construction=64` — populate it from the same
seed, and EXPLAIN the same arm body against both. Drop it in the script's `finally`, using the same
cleanup-on-every-exit-path discipline `retrieval-verify.mjs` already enforces (D-25).

### What to commit

`06-PROBE.md`: the seed parameters, `select extversion from pg_extension where extname = 'vector'`, the
raw `explain (analyze, buffers, format json)` output for **six** cases (join × {iterative off,
strict_order} , denormalised × {iterative off, strict_order}, and both for the lexical arm), the
`summarisePlan` crumbs, the returned row counts against `p_vec_depth`, and `Rows Removed by Filter` /
`Rows Removed by Join Filter` per node. Then one sentence naming the decision and the number that drove it.

### My honest prior — and why it does not decide anything

`research/STACK.md` states with MEDIUM-HIGH confidence that a join predicate defeats `iterative_scan`
because the index scan node "happily reports 'I found 100 rows, done'". **I could not verify this for
the join case against any pgvector document** — pgvector's README covers only same-table predicates —
and there is a plausible counter-mechanism specific to this SQL: `limit p_vec_depth` sits **inside**
`vec_raw`, *above* the join, so the executor keeps pulling from the join, which keeps pulling from the
index scan. Iterative scan fires when the index scan exhausts while a consumer still wants rows. That
is exactly the shape here. So STACK's argument may not hold **in this function**, and the reason it
may not hold is a property of this function that neither research document examined.

Which is the whole point: **this is measured, not argued.** Mark this paragraph LOW confidence and let
the probe overwrite it.

### `relaxed_order` vs `strict_order` — a disagreement this codebase's SQL partly dissolves

`STACK.md` § 4.2 says `strict_order` because "RRF consumes rank positions". `PITFALLS.md` § 13 says
`relaxed_order` for recall. **Read the actual SQL before choosing:** `0003_hybrid_search.sql`'s `vec`
CTE assigns ranks with `row_number() over (order by similarity desc, document_id, chunk_index)` —
an **explicit re-sort** over `vec_raw`, not the index's return order. `relaxed_order`'s slight
mis-ordering inside `vec_raw` is therefore corrected before any rank is assigned; what can still differ
is the *set membership* of the top-`p_vec_depth`, which is a recall question, not a fusion-corruption
question. The sort is on `similarity desc` (an expression over the distance), so the PG17+ elision that
pgvector's `order by distance + 0` remedy exists to prevent cannot apply here.

**Recommendation: default to `strict_order` (the cheaper claim to defend), and have the probe report
returned-row-counts under both.** If `strict_order` under-returns and `relaxed_order` does not, the
probe has earned the switch — and the probe should additionally assert that a `Sort` node is present
above `vec_raw` in the plan, which is what makes the switch safe.

### Setting `hnsw.iterative_scan` in the migration — the trap 0003 already documented

`hnsw.*` parameters are **placeholders** until pgvector's shared library is loaded into the backend,
and only a superuser may put a placeholder in a function `SET` clause — Supabase's `postgres` role is
not one. `0003_hybrid_search.sql` solves this with `do $$ begin perform '[0]'::extensions.vector; end $$;`
before the `create function`. The same line is required before adding `set hnsw.iterative_scan`.
Without it the migration fails with `42501 permission denied to set parameter`.

Once set, it lands in `pg_proc.proconfig` — so `retrieval-verify.mjs` assertion 1 should assert it
exactly as it already asserts `hnsw.ef_search = 100`, and `configStamp` should read it the same way
(`hnswEfSearch` is already read from `proconfig` on every eval run, never written as a constant).

---

## The Retrieval Function Migration

### Rename it. Do not overload it.

`create or replace function` **cannot change a signature** — adding a parameter creates a second
overload, which stays granted to `anon`/`authenticated`/`service_role` and stays reachable over
PostgREST (which resolves overloads by the JSON keys present in the body). A stale browser bundle or a
copy-pasted snippet then performs an **unscoped, cross-client vector search** with no error and no log
line. `PITFALLS § 14` calls this the single highest-severity item in Phase 6.

Two ways to close it. **Rename is strictly stronger and costs nothing here:**

| | Keep the name, drop the old signature | **Rename (recommended)** |
|---|---|---|
| Stale caller behaviour | Silently resolves to whichever overload matches — until the drop lands, and forever after if the drop is forgotten | Hard `PGRST202` at runtime, plus a `tsc` error at build time |
| Machinery needed | New | **Already built**: `tests/rag-boundary.test.mjs` SURFACE 2b (`SUPERSEDED_RPC_PATTERN`, zero occurrences under `lib/`/`app/`/`components/`), `retrieval-verify.mjs` assertion 5 (absent from `pg_proc`), `tests/schema.test.sql` (exactly one of the new, zero of the old), `lib/rag/config.ts`'s `RETRIEVAL_FUNCTION` single-string-of-truth |
| Precedent | — | `match_chunks` → `search_chunks_hybrid` in 0003, executed cleanly, with all four proofs already written |

Either way, the drop must name the **full argument list** verbatim
(`drop function if exists public.search_chunks_hybrid(uuid, extensions.vector, text[], integer, uuid[], integer, integer, integer);`)
— `drop function if exists <name>` without an argument list is ambiguous when overloads exist and errors.
And the new signature needs its **own** `revoke`/`grant` naming its own full argument list; the old
one's grants neither transfer nor disappear.

### Parameter placement is constrained by Postgres, not by taste

Postgres requires defaultless parameters before defaulted ones. `p_client_ids uuid[]` must therefore sit
among the first parameters, before `p_match_count`. Being defaultless is the point: a caller that omits
it gets a hard Postgres error, exactly as `p_tenant_id` does today — and typegen turns that into a
`tsc` error (see SCOPE-05 below). **Do not give it a default. Do not make it nullable-meaning-unfiltered.**
`p_document_ids uuid[] default null` means "null ⇒ search everything"; copying that pattern to
`p_client_ids` installs the leak by imitation.

### One predicate location — which requires one change the current SQL does not have

The function's own header claims fusion-in-SQL gives Phase 6 "exactly one predicate location". Read
`0003_hybrid_search.sql`: **`vec_raw` (L~115) and `lex_raw` (L~152) are two separate `where` clauses**,
each with its own `join public.documents d on d.id = c.document_id` and its own copy of
`c.tenant_id = p_tenant_id and d.tenant_id = p_tenant_id and d.status = 'ready' and (p_document_ids is null or ...)`.
A client predicate added to `vec_raw` and forgotten in `lex_raw` leaks through the lexical arm —
and the lexical arm currently **ships disabled** (`LEXICAL_ARM_ENABLED = false`), so the leak would be
dormant and invisible until someone flips a flag.

**Hoist it.** Add one CTE and have both arms consume it:

```sql
with allowed_docs as (
  select d.id
    from public.documents d
   where d.tenant_id = p_tenant_id
     and d.status    = 'ready'
     -- SCOPE-04. The ONE client predicate in this function. `= any` over a NOT NULL
     -- column: the shared tier is a sentinel client row, never NULL, so no three-valued
     -- logic exists here to get wrong. p_client_ids has NO DEFAULT and is NOT NULL —
     -- an omitted key is a Postgres error, and an empty array returns nothing, never
     -- everything.
     and d.client_id = any (p_client_ids)
     and (p_document_ids is null or d.id = any (p_document_ids))
),
q as ( ... )
```

Both `vec_raw` and `lex_raw` then filter `c.document_id in (select id from allowed_docs)` (or join it).
This makes SCOPE-04's claim literally true, removes four duplicated predicates, and gives the SCOPE-14
probe a single node to look for in the plan. **Do this whichever way SCOPE-14 goes** — under the
denormalised shape the arms filter `c.client_id = any (p_client_ids)` directly and `allowed_docs`
shrinks to the status/document-id predicates, but the "one location" property is what you are buying.

The final `select` (`fused f join chunks c join documents d`) does not need the predicate — membership
is already fixed by the CTEs — but it **does** need `d.client_id`/the client name if SCOPE-13's chip
suffix is to come from the same query rather than from a second lookup. See below.

### SCOPE-13 changes the `RETURNS TABLE`, and that has a blast radius

Adding `client_id` + `client_name` to `RETURNS TABLE` changes the generated `Returns` type that
`lib/rag/retrieve/index.ts`, `RetrievedChunk`, `lib/rag/citations.ts`, `SourcesPanel.tsx` and
`CitationChip.tsx` all consume. Phase 3's D-10 deliberately kept `heading_path` **out** of the
`RETURNS TABLE` for exactly this reason, joining it in from a second tenant-filtered read instead.

**Recommendation: follow the D-10 precedent and resolve the client name in the same second read** —
`listChunkHeadingPaths` must be rewritten to be client-scoped anyway (SCOPE-06), so it is already going
to join `documents`. Have it return `{ headingPath, clientId, clientName }` per chunk. One read, one
scoped join, no `RETURNS TABLE` churn, and SCOPE-06 and SCOPE-13 close in the same file.

*(Trade-off stated honestly: this means the client name a chip displays comes from a different query
than the predicate that admitted the chunk. The isolation test's assertion 5 — `listChunkHeadingPaths`
under scope A returns empty for chunk B — is what keeps the two honest.)*

---

## Encoding a Required Scope in TypeScript (SCOPE-05)

### The mechanism, verified against this repo

`scripts/gen-types.mjs` emits RPC args with `?` **iff** the SQL parameter has a default. Verified in
`lib/database.types.ts` L184-194: `p_tenant_id: string` (no default in SQL, no `?`) alongside
`p_document_ids?: string[]` (defaulted). So:

> **A defaultless `p_client_ids uuid[]` parameter ⇒ `p_client_ids: string[]` in the generated
> `Args` type ⇒ omitting it at the `.rpc()` call is a `tsc --noEmit` error.**

This is already how `p_tenant_id` is protected, and `lib/rag/retrieve/index.ts` says so in a comment.
`npm run test` runs `tsc --noEmit` first, so this is enforced by the existing test script.

### The type at the API boundary — a required discriminated union

```ts
/** The retrieval scope. REQUIRED, and a union rather than an optional id, because
 *  "no client selected" must be a value the compiler forces every call site to
 *  construct. `clientId?: string` is the bug; this is the fix. */
export type ClientScope =
  | { kind: 'shared' }
  | { kind: 'client'; clientId: string };

export type SearchOptions = {
  query: string;
  clientScope: ClientScope;   // no `?`, no default anywhere
  // ...
};
```

Why a union and not `clientId: string | null`:
- `null` and "forgot to pass it" are indistinguishable at a `JSON.parse` boundary; `{kind:'shared'}` is not.
- A union forces every `switch`/`if` to handle both arms, and `tsc`'s exhaustiveness checking catches a
  third arm added later.
- It reads correctly at the call site. `{ kind: 'shared' }` is a *choice*; `null` is an *absence*.

`SearchOptions` already anticipates this — `lib/rag/retrieve/types.ts` carries the comment
*"Phase 6's `clientScope` is the same shape and will be REQUIRED (SCOPE-05) — a scope that can be
forgotten is a scope that leaks."* Honour it.

### The gap TypeScript cannot close, and what to do about it

There are **six** `searchChunks` references; five are real callers:

| Call site | Typechecked? |
|---|---|
| `app/api/chat/route.ts` L130 | ✅ |
| `app/api/search/route.ts` L53 | ✅ |
| `scripts/eval-retrieval.mjs` L583 | ❌ |
| `scripts/eval-refusal-signals.mjs` L640 | ❌ |
| `scripts/eval-refusal-signals.mjs` L655 | ❌ |

`tsconfig.json`'s `include` is `["next-env.d.ts", "**/*.ts", "**/*.tsx", ...]` — `.mjs` is absent, and
`tests/ts-resolve.mjs` + `--experimental-strip-types` erase types at import rather than checking them.
**Three of five call sites get zero compile-time protection.**

Required additions, all three:

1. **A runtime guard at the top of `searchChunks`** that throws on a missing or malformed scope. Not a
   default — a throw. `PITFALLS § 15`: *"If `clientScope` is somehow absent at runtime, throw — do not
   default to unfiltered."*
2. **Server-side validation in `POST /api/chat` and `POST /api/search`** that the submitted client id
   **exists and belongs to the caller's tenant**, before retrieval. A client-supplied UUID is not a scope.
3. **A boundary-test surface** in `tests/rag-boundary.test.mjs` asserting no source file under
   `lib/`/`app/`/`components/` contains `clientId?:` or `clientScope?:`. Cheap, mechanical, and it
   catches the exact regression the requirement names.

> ⚠️ **Prescribed-prose-defeats-its-own-grep.** This project has hit that trap **sixteen recorded times**,
> and a plan that prescribes both the docblock above ("`clientId?: string` is the bug") **and** a grep
> forbidding `clientId?:` will hit it a seventeenth. Decide at planning time which wins and word the
> docblock accordingly — e.g. "an optional client-id field is the bug". Do not weaken the grep.

---

## The Isolation Test (SCOPE-07)

The requirement has three clauses and each one rules out an easy shortcut: **cross-client**,
**against the deployed URL**, and **proves the filter excluded it rather than the ranking**.

That third clause is the design. Seed client A and client B with **byte-identical chunk text** so they
produce **byte-identical vectors** — then, unscoped, B's chunk must score at least as well as A's. If
it does and it is still absent under scope A, the filter did the work. Without this control the test
passes whenever the ranking happens not to surface B, which is not a guarantee at all.

`scripts/retrieval-verify.mjs` assertion 3 already does exactly this shape for **tenants** — same fixed
obviously-test id (`00000000-...-0000000000ff`), same `ZZZ TEST` naming, same cleanup on every exit path.
Model on it.

```
Setup (idempotent, inside the existing ZZZ TEST tenant):
  client A ── document A ── chunk A  ("срок на договора … 24 месеца")
  client B ── document B ── chunk B  (BYTE-IDENTICAL text ⇒ byte-identical vector)
  sentinel ── document S ── chunk S

Assertions:
  1. scope {kind:'client', clientId:A}  → A present, S present, B ZERO times   ← isolation
  2. scope {kind:'shared'}              → S only; A and B ZERO times
  3. scope {kind:'client', clientId:B}  → mirror of 1
  4. UNSCOPED probe: sim(chunk B) >= sim(chunk A)                              ← the filter, not the ranking
  5. listChunkHeadingPaths([chunkB.id]) under scope A → EMPTY                  ← SCOPE-06
  6. POST /api/chat citation envelope contains ZERO references to document B
  7. pg_proc: exactly 1 of the new retrieval function, 0 of the superseded one
  8. The four-case truth table: (shared × shared doc) hit · (shared × client doc) miss ·
     (client A × shared doc) hit · (client A × client B doc) miss
  9. Row-count non-vacuity: every scoped call returns > 0 rows, or the isolation
     assertion is passing because nothing was retrieved at all
```

Assertion 9 is not in either research document and matters here: this codebase's similarity floor
(`MIN_SIMILARITY = 0.16`) is applied in TypeScript **after** the SQL, so a scoped query can legitimately
return zero rows. A zero-row result satisfies "B appears zero times" vacuously. The project has a
standing rule about anti-vacuity assertions (`llm-boundary.test.mjs`, `chat:refusal`'s gate-1 control
probe) — apply it.

**Deployed, not localhost.** `scripts/chat-refusal-verify.mjs` and `chat-ttft.mjs` already fetch a
configured base URL rather than a dev server; reuse that plumbing. The project's own record is blunt
about why: Phase 4 discovered a route that was 400ing on **every** call while `typecheck`, 171 tests,
`build`, both acceptance greps and both offline self-tests stayed green, because not one of them makes
a network call.

---

## The Measurement Sequence (SCOPE-15)

Three measurements, in this order, reported as three numbers. Never one.

| Step | What | Why the order is not negotiable |
|---|---|---|
| **1. Migration-safety identity check** | Immediately after the migration + backfill and **before any behaviour change**, re-run the identical eval at the identical scope. Must be **bit-identical**. | `corpusFingerprint` does **not** read `client_id` (verified: `scripts/lib/fingerprint.mjs` L159-172 reads `documents.{id,content_hash,status,title}` and chunk counts/hashes only). So every fixture's `expected_corpus_fingerprint` survives the migration untouched — which makes this check free, and which is the **only** way to separate "the migration broke something" from "scoping changed the number". |
| **2. The scoping delta, measured on purpose** | Same 40 questions, (a) widest available scope vs (b) the correct client selected. | This is the lever's real value, and it is evidence for the sales conversation. Phase 4 already measured that scoped recall was **immune to corpus growth** (bit-identical at 143 chunks) while every unscoped fixture fell — direct prior evidence, but at one client, so it is a prior and not a result. |
| **3. SCOPE-15 proper** | Re-run the **frozen 40 AND the held-out 20** on the scoped instrument. | Shared documents compete for the same top-k slots. The held-out 20 is not optional: Phase 5 closed `gate: fail — accept` precisely because the frozen 40 said 0.800 and the held-out 20 said 0.400, non-overlapping Wilson intervals. **Re-measuring only the 40 here repeats the exact mistake the phase gate caught.** |

### The fingerprint's blind spot, and how to close it without voiding step 1

Because the fingerprint ignores `client_id`, a backfill that scopes a fixture document **out of the
eval's declared scope** drops recall to ~0 and the fingerprint gate says nothing. Two changes, in this
order:

1. Add `clientScope` to the **config stamp** (`configStamp` in `scripts/lib/fingerprint.mjs`) and print
   it in the run header — a scope is a property of the *run*, like `topK` and `rerank`, and
   `eval:compare` already diffs stamp fields by name.
2. **After** step 1's identity check has passed and been recorded, extend the **corpus fingerprint**
   `docs` string with each document's `client_id` — which documents belong to which client genuinely is
   a property of the corpus — and re-baseline deliberately with `--write-fingerprint`, logging it. Do
   this in the other order and the re-baseline destroys the identity check before it can be run.

### The known confounds — name them before the number arrives

- **Shared-document crowding.** A large ЗКПО/НАП document in the shared tier can crowd out a client's
  own contract, *especially* on the lexical arm, because tax law repeats the vocabulary of any tax
  question. This is an **unmeasured hypothesis**, not a finding. If SCOPE-15 measures it, the mitigation
  is per-scope retrieve-then-fuse (client top-k + shared top-k, merged), carried as **FUSE-10 in
  § Future** and deliberately **not** in this milestone.
- **The honest baseline is 0.400, not 0.800.** Phase 5's held-out number is the one to reason from.
  Scoping *might* close the gap; that is a hope, not a finding, and no plan may assume it.
- **The shipped configuration is vector-only.** `LEXICAL_ARM_ENABLED = false` and the reranker is
  disabled (Cohere trial key forbids production use). Any Phase 6 number is taken on pure vector search
  through the fused function with empty `p_query_terms` — 05-10 measured that as byte-identical to pure
  vector search. Say which configuration each number was taken on.
- **EVAL-02 is still live.** `eval/baselines/gate-runs.md` is append-only and the configuration search
  space was declared in writing. A gate run that is not logged did not happen. Phase 6's runs are
  measurements of a *different system*, but the logging discipline carries.

---

## Runtime State Inventory

This phase renames nothing, but it **retrofits a column into a live schema with two populated tenants
and a set of frozen measurement fixtures**, which has the same class of blind spot. After every file in
the repo is updated, what runtime state still carries the pre-scoping world?

| Category | Items found | Action required |
|---|---|---|
| **Stored data** | (a) `documents` rows in the **default tenant** (6 docs / 144 chunks) and the **eval tenant** (4 docs / 138 chunks) — all with no `client_id`. (b) Supabase Storage objects — **unaffected**, `client_id` lives on the row, not the blob. (c) `chunks` rows — unaffected unless SCOPE-14 chooses denormalisation, in which case **all 282 rows across both tenants need a backfill**. | **Data migration** (backfill to the sentinel, in the committed migration, idempotent and re-runnable — the hosted DB was found empty once already) **+ code edit** (`createDocument` must write `client_id` on every new row; the upload route must carry it). These are two different tasks. |
| **Live service config** | `pg_proc.proconfig` on the hosted project holds `hnsw.ef_search=100` and `search_path` for `search_chunks_hybrid` — **database state set by migration 0003, already in git**. No n8n/Datadog/Cloudflare-style out-of-git service config exists in this project. | None beyond the migration. But note: **05-04 installed `pgroonga` 3.2.5 and `pg_trgm` 1.6 on the hosted project outside any migration**, and only `pg_trgm` was later reconciled by 0002. `pgroonga` is **live schema drift with no declaring migration** — recorded in `deferred-items.md`, not this phase's problem, but a `db:verify:remote` run in this phase will see it. |
| **OS-registered state** | None — verified: no Task Scheduler entries, no pm2, no cron. The only scheduled thing is Vercel's own build on push. | None |
| **Secrets / env vars** | `DEFAULT_TENANT_ID`, `EVAL_TENANT_ID`, `SUPABASE_DB_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, `APP_PASSWORD` — **none change**. No `DEFAULT_CLIENT_ID` env var should be introduced: the sentinel is a **fixed uuid seeded by the migration**, which `db reset` reproduces and `db:verify` can assert. An env var would be a second source of truth and would not survive a reset. | **None** — and deliberately so. State this in the plan so nobody adds one. |
| **Build artifacts / generated files** | `lib/database.types.ts` is **generated** and will be stale the moment the migration lands — it holds the RPC `Args` type that SCOPE-05's entire compile-time guarantee rests on. `.next/` build cache. `tsconfig.tsbuildinfo` (incremental). | **`npm run db:types` after the migration, committed.** If this is skipped, `tsc` still passes against the *old* signature and SCOPE-05 is silently unenforced — the requirement would read as met while being unmet. |
| **Committed measurement fixtures** | `eval/fixtures/*.json` carry `expected_corpus_fingerprint`; `eval/baselines/*.json` carry config stamps; `eval/corpus/*.pdf` are the committed source bytes. | **No action in step 1** (fingerprint ignores `client_id` — this is what makes the identity check free). **Deliberate re-baseline in step 3**, logged. See § The Measurement Sequence. |
| **Frozen-implementation guard** | Phase 5 froze `lib/rag/` and `supabase/migrations/` at `afde5112`. That freeze governed Phase 5's gate and is **discharged** — Phase 5 is closed. Phase 6 is free to change both. | None — but say so explicitly in the first plan, because "the freeze forbids `lib/rag/` changing afterwards" appears in a live comment in `lib/rag/retrieve/index.ts`. |

---

## Don't Hand-Roll

| Problem | Don't build | Use instead | Why |
|---|---|---|---|
| `updated_at` maintenance on `clients` | A new trigger function | `public.touch_updated_at()` — `0001_init.sql` L98-105 | Already exists, already tested by `schema.test.sql` |
| An EXPLAIN harness for the SCOPE-14 probe | A new script | Extend `scripts/retrieval-verify.mjs` — it has `summarisePlan()`, `PostgresMeta({max:1})`, the GUC-persistence guard, the body-drift check against `pg_get_functiondef`, and cleanup-on-every-exit | A fresh harness would EXPLAIN a body copy with no drift check, which is the one thing that makes the probe lie |
| A ZZZ test fixture with cleanup | New seeding + teardown | `retrieval-verify.mjs`'s `TEST_TENANT` / `ZZZ TEST` / `cleanup()` in `finally` (D-25) | `documents.tenant_id` and `chunks.tenant_id` cascade, so one delete removes everything |
| A deployed-URL test runner | New fetch plumbing | `scripts/chat-refusal-verify.mjs` / `chat-ttft.mjs` | Already targets the deployed base URL and parses SSE frames |
| A confirmation dialog for archive | A modal/dialog primitive | The two-step inline confirm in `Composer.tsx` („Нов разговор") | Explicitly required by UI-SPEC and CONTEXT D-02; the app has no dialog primitive and this phase adds none |
| A toast for reassignment success | A toast primitive | `router.refresh()`, the shipped `/documents` pattern | UI-SPEC Interaction Contract bans adding one |
| Bulgarian UI strings | Inline JSX strings | `MESSAGES.*` keys in `lib/rag/messages.ts` | Shipped convention; it is why Phase 4's copy is auditable at all. Note `lib/rag/messages.ts` is safe to import from client components (proven Phase 4) |
| Scope resolution logic scattered at call sites | An `if` in each route | One pure `resolveScopeIds(scope): string[]` in `lib/rag/retrieve/`, unit-tested | Two lines, one place, and the only thing standing between the union and the SQL array |
| RRF / fusion changes | Anything | Nothing — do not touch the fusion | `lib/rag/retrieve/rrf.ts` is a test reference, deliberately off the production path. Changing fusion in this phase would confound SCOPE-15 irreparably |

**Key insight:** every piece of machinery this phase needs has already been built and hardened by
Phases 3–5 for the tenant dimension. Phase 6 is the same discipline applied one column later. A plan
that *creates* rather than *extends* is a plan that has not read the repo.

---

## Common Pitfalls

### Pitfall 1: The unscoped overload survives and stays reachable over PostgREST
**What goes wrong:** `create or replace function` with an added parameter creates a second overload, grants and all. PostgREST resolves RPC overloads by the JSON keys in the body, so a stale bundle or a copied snippet performs an unscoped cross-client vector search. No error, no log line.
**Why it happens:** `create or replace` reads like "replace". For a changed signature it means "add".
**How to avoid:** Rename the function (recommended) **and** `drop function` the old one by its full argument list. Assert in three places: `tests/schema.test.sql` (`count(*) where proname = <old>` = 0 **and** `= <new>` = 1), `retrieval-verify.mjs` assertion 5 (absent from `pg_proc`), `tests/rag-boundary.test.mjs` SURFACE 2b (zero source occurrences). All three already exist for the previous rename.
**Warning signs:** `\df` shows two rows. A request body missing `p_client_ids` returns results.

### Pitfall 2: Filtered HNSW under-returns — silently
**What goes wrong:** At real selectivity the index scan yields ~`ef_search × selectivity` candidates before the other four predicates take their cut; fewer than `p_match_count` rows come back, and they are worse ones. Retrieval degrades for exactly the customers with the most clients.
**Why it happens:** pgvector applies filters *after* the index scan (documented, HIGH confidence). `tenant_id` and `status` get away with it because they match ~100% of rows. `client_id` is the first predicate with real selectivity.
**How to avoid:** The SCOPE-14 probe measures it. Then: `hnsw.iterative_scan` in the function's `SET` clause (pgvector 0.8.2 is confirmed present) or a substantially raised `ef_search`. **And make the eval harness assert `rows.length === topK`** on every question and fail loudly — under-return should be an error, not a shrug.
**Warning signs:** `searchChunks` returns 3 rows for `topK = 5` on a corpus that obviously has more matches. Recall falls as client count grows with no code change.

### Pitfall 3: The predicate lands on one arm and not the other
**What goes wrong:** `vec_raw` gets the client filter; `lex_raw` does not. The lexical arm leaks — and since it ships **disabled**, the leak is dormant and invisible until a flag flips.
**How to avoid:** The `allowed_docs` CTE above. Then a test that runs the isolation assertions with `lexical: true` explicitly, not just at the shipped default.
**Warning signs:** Two `where` clauses in the function mentioning `client`. A test suite that never sets `lexical: true`.

### Pitfall 4: `listChunkHeadingPaths` stays tenant-only
**What goes wrong:** A stale or replayed `chunk_id` resolves and renders **another client's document title and quoted passage** into the UI — outside the retrieval function entirely, which is why it is the most easily missed hole in the phase.
**Why it happens:** `lib/rag/store/chunks.ts` L495-499 filters `.eq('tenant_id', …).in('id', chunkIds)` only. It is not retrieval, so it does not feel like a scope surface.
**How to avoid:** Make `clientScope` a required parameter of `listChunkHeadingPaths` with the same union type, and scope the read — either `documents!inner(client_id)` in PostgREST, or an explicit id-set intersection in `lib/rag/store/` (more in keeping with the project's name-the-columns-always rule). Assertion 5 of the isolation test proves it.
**Good news:** Phase 5's boundary test **proved** this is the only other `chunks` read site. SCOPE-06 is a one-file change, not an audit.

### Pitfall 5: Three-valued logic (only if `NULL`-means-shared is chosen)
**What goes wrong:** `client_id = $1` never matches NULL → zero rows for every question, product looks broken. `client_id != $1` silently excludes shared. `NOT IN (subquery)` returns zero rows if the subquery contains one NULL.
**How to avoid:** Choose the sentinel and this pitfall does not exist. If NULL is chosen anyway: write `d.client_id is null or d.client_id = p_client_id` **once**, comment it, and test the four-case truth table. Never `NOT IN` on a nullable column — always `NOT EXISTS`.

### Pitfall 6: Reassignment leaves half the chunks pointing at the old client
**What goes wrong:** Under the denormalised shape, reassigning a document must rewrite every chunk row. `replaceChunks` **already documents in this codebase** that its multi-step write is not transactional — partial writes are a demonstrated failure mode here, not a hypothetical. A half-failed reassignment is the leak.
**How to avoid:** If SCOPE-14 chooses denormalisation, the reassignment must be a single `update chunks set client_id = … where tenant_id = … and document_id = …` statement (atomic on its own) executed **after** the `documents` update, with a `db-verify` agreement assertion (`count(*) from chunks c join documents d on d.id = c.document_id where c.client_id is distinct from d.client_id` = 0) and a repair path. Under the join shape this pitfall does not exist — reassignment is a one-row update.

### Pitfall 7: The scope selector resets, defaults wide, or lies
**What goes wrong:** Four distinct failures, all data-leak failures wearing UI clothes: (a) a default of "everything"; (b) React state resetting on reload or stream error so the *next* question runs at a scope the visible dropdown does not show; (c) no server-side validation that the submitted client id belongs to the tenant; (d) the badge rendering current picker state rather than the scope the turn was actually sent with, so it retro-lies after the user switches clients.
**How to avoid:** No "Всички клиенти" in the chat picker, ever (it is permitted on `/documents`, which retrieves nothing). Bind the scope to the **turn**, not the page — UI-SPEC's Interaction Contract already says the badge reports the scope the request was *sent* with. Validate the client id server-side before retrieval. Persist the selection across reload and re-validate it server-side.
**Also:** a client with no documents and no shared documents must produce a clear "this client has no documents yet" state, **not a refusal** — a refusal here reads as "the AI is broken".

### Pitfall 8: The backfill scopes a fixture document out of the eval's range
**What goes wrong:** Recall drops to ~0 and it looks like a retrieval regression. The corpus fingerprint does not read `client_id`, so the gate says nothing.
**How to avoid:** Backfill **both** tenants. Print the client scope in the eval run header. Add `clientScope` to the config stamp. Run the identity check first.
**Warning signs:** Recall at ~0 immediately after the migration. That is a scope bug, not a retrieval bug.

### Pitfall 9: The generated types are not regenerated, so SCOPE-05 is unenforced
**What goes wrong:** `lib/database.types.ts` still describes the old signature; `tsc` passes; the required-argument guarantee that SCOPE-05 is entirely built on does not exist. The requirement reads as met.
**How to avoid:** `npm run db:types` immediately after `npm run db:push`, committed in the same plan. A verification step that greps the generated file for `p_client_ids: string[]` (no `?`) is the cheapest possible proof.

### Pitfall 10: A migration that pins an `hnsw.*` GUC fails with `42501`
**What goes wrong:** `set hnsw.iterative_scan = …` in a function's `SET` clause is a *placeholder* until pgvector's library is loaded, and only a superuser may put a placeholder there. Supabase's `postgres` role is not one.
**How to avoid:** `do $$ begin perform '[0]'::extensions.vector; end $$;` before the `create function` — the exact line and the exact reasoning are already in `0003_hybrid_search.sql`.

### Pitfall 11: Prescribed prose defeats the plan's own grep — sixteen recorded occurrences
**What goes wrong:** A plan mandates a docblock AND a grep forbidding a word that docblock contains. It has happened sixteen times in this project and is described in STATE.md as "the single most reliable defect in this project's plans". This phase is high-risk for it: the natural docblocks say `clientId?: string`, `match_chunks`, `Всички клиенти`, `search all clients` — all of which are also the natural grep targets.
**How to avoid:** At **planning** time, for every task that prescribes both a comment and a grep, check the comment against the grep. Reword the comment, never the grep.

### Pitfall 12: "Client-scoped" is sold as access control
**What goes wrong:** There is no RLS and no auth this milestone. The guarantee is application code plus a SQL predicate, enforced by convention and tests. Outreach emails go out the day Phase 6 lands.
**How to avoid:** Say it in the phase docs, in those words. It is a **correctness** guarantee, not a security one. RLS is the guarantee and it arrives with auth (AUTH-06, Future). Do not let the marketing line outrun the implementation — the project has already committed to avoiding exactly that failure.

---

## Code Examples

### The second read, scoped (SCOPE-06 + SCOPE-13 in one file)

Current shape — `lib/rag/store/chunks.ts` L487-507, tenant-only:

```ts
const { data, error } = await ragClient()
  .from('chunks')
  .select(CHUNK_HEADING_COLUMNS)
  .eq('tenant_id', tenantId)
  .in('id', [...chunkIds]);
```

The scoped version must (a) take `clientScope` as a **required** parameter, (b) intersect against the
documents the scope admits, and (c) return the client name so the citation chip's suffix comes from the
same scoped read. Two implementations are viable; both are acceptable, and the plan should pick one:

- **Explicit id-set intersection in `lib/rag/store/`** — resolve allowed document ids first, then
  `.in('document_id', allowedDocIds)`. Most in keeping with the repo's name-the-columns-always rule and
  its `select('*')` ban. Costs one extra round trip.
- **PostgREST inner-join select** — `documents!inner(client_id, clients!inner(name))` with `.in(...)` on
  the embedded column. One round trip, but the generated row type nests and the single-unbroken-string
  literal rule for the column list becomes harder to honour.

Either way the `CHUNK_HEADING_COLUMNS` literal must stay a **single unbroken string literal** —
concatenation widens it to `string` and the row type collapses to `GenericStringError` (a documented
Phase 1 scar).

### The store module shape for clients

Copy `lib/rag/store/documents.ts` exactly: `import 'server-only'`, a `CLIENT_COLUMNS` single-literal
constant, `resolveTenantId(explicitTenantId)` on every helper, explicit `.eq('tenant_id', tenantId)`,
`UNIQUE_VIOLATION = '23505'` mapped to the UI-SPEC's `Вече има клиент с това име. Изберете друго.`
copy, and `RagError` with an existing code for failures. Archive is
`.update({ archived_at: new Date().toISOString() })`, never `.delete()`.

### The probe's plan-shape question, made concrete

```sql
-- Run against a hand-written copy of the vector arm's body, with the drift check.
-- What you are reading out of the JSON:
--   1. Which node carries the client predicate:
--        node['Node Type'] === 'Index Scan' && node['Filter'] mentions client_id   → PUSHED (good)
--        node['Node Type'] === 'Nested Loop' && node['Join Filter'] mentions ...   → HIGHER (the STACK.md concern)
--   2. node['Rows Removed by Filter'] / node['Rows Removed by Join Filter']
--   3. The row count the arm actually returned vs p_vec_depth
--   4. Whether a Sort node exists above vec_raw (it must, for relaxed_order to be safe here)
explain (analyze, buffers, format json) <arm body copy>;
```

---

## State of the Art

| Old approach | Current approach | When changed | Impact here |
|---|---|---|---|
| Raise `ef_search` and hope | `hnsw.iterative_scan` (`strict_order` / `relaxed_order`), `max_scan_tuples`, `scan_mem_multiplier` | pgvector **0.8.0** | Available on this project (0.8.2, measured). Turns Pitfall 2 from "accept it" into "measure it, then set a GUC". |
| `relaxed_order` is unusable with ranked fusion | Only true if ranks come from the index's return order. **In this codebase they do not** — `row_number()` re-sorts explicitly | This document, reading the shipped SQL | Dissolves most of the STACK/PITFALLS disagreement. Still confirm the `Sort` node exists in the plan. |
| `order by distance` after a relaxed scan | `order by distance + 0` — the `+ 0` is required on Postgres 17+ | pgvector docs | Applies only if a raw-distance outer sort is introduced. This function sorts on `similarity desc`, an expression, so the elision it guards against cannot occur. |
| Partial indexes per filter value | Only for **few, fixed, known** distinct values (`category_id = 123`) | pgvector docs, unchanged | ❌ Rules out a partial HNSW per client — client ids are unbounded and created at runtime. |
| Shared approximate index across tenants | pgvector recommends **list partitioning or separate tables** for multitenancy | pgvector docs | Architecturally correct, explicitly **out of scope for v1.1**. Note it for the milestone where a real customer's corpus grows. |

**Deprecated / ruled out for this phase:** multicolumn HNSW (does not exist — HNSW is single-column over
the vector); a partial HNSW index per client (unmanageable); `@supabase/ssr` (Milestone 2, with auth);
RLS policies (AUTH-06, Future).

---

## Open Questions

1. **Does a join predicate actually defeat `hnsw.iterative_scan` in *this* function?**
   - *What we know:* pgvector applies filters after the index scan (documented, HIGH). Iterative scan resumes the search when the index scan exhausts while a consumer still wants rows.
   - *What's unclear:* Whether the executor's demand propagates through the `vec_raw` join to the index scan. `limit p_vec_depth` sits above the join, which is the shape where it plausibly does — contradicting `research/STACK.md`'s MEDIUM-HIGH claim. No pgvector document addresses the join case.
   - *Recommendation:* This is SCOPE-14. Measure it. Do not let this document's reasoning, or STACK.md's, substitute for the probe output.

2. **`strict_order` or `relaxed_order`?**
   - *What we know:* The RRF-corruption argument against `relaxed_order` is much weaker here than STACK.md assumed, because ranks come from an explicit `row_number()` sort.
   - *What's unclear:* Whether `strict_order` under-returns at real selectivity on this corpus.
   - *Recommendation:* Default `strict_order`; have the probe report returned-row counts under both and switch only on evidence. Whichever is chosen, pin it in the function's `SET` clause, assert it from `pg_proc.proconfig` in `retrieval-verify.mjs`, and record it in the config stamp.

3. **Does shared-document crowding move the recall number?**
   - *What we know:* Nothing. It is a hypothesis with zero data. Phase 4's one relevant measurement points the *other* way (scoping helped).
   - *Recommendation:* SCOPE-15 measures it. FUSE-10 (per-scope retrieve-then-fuse) is the named mitigation and is explicitly **not** in this milestone.

4. **Should `documents.client_id` become `not null` in the same migration?**
   - *What we know:* Once the sentinel exists and both tenants are backfilled, it can be. Doing so deletes the entire NULL branch from the codebase permanently.
   - *What's unclear:* Whether a `not null` constraint in the same migration risks failing on a row created between the backfill and the constraint (single-user, low traffic — low risk).
   - *Recommendation:* Same migration, after the backfill, in a single transaction. If that proves awkward, a `0005` follow-up is acceptable — but do not leave it indefinitely, because a nullable column that "should never be null" is a branch nobody tests.

5. **The 2-hour-old schema drift: `pgroonga` is installed on the hosted project with no declaring migration.**
   - *What we know:* Installed by the 05-04 probe run (3.2.5), recorded in `deferred-items.md`, never reconciled (unlike `pg_trgm`, which 0002 declares).
   - *Recommendation:* Not this phase's problem, but `db:verify:remote` will see it. Do not "fix" it by dropping the extension — just do not let it be mistaken for something Phase 6 introduced.

---

## Environment Availability

| Dependency | Required by | Available | Version | Fallback |
|---|---|---|---|---|
| PostgreSQL (Supabase hosted) | Everything | ✓ | 17.6 | — |
| pgvector | HNSW, `iterative_scan` | ✓ | **0.8.2** (measured 05-04) | ≥ 0.8.0 required for iterative scans — satisfied. Re-assert in the probe. |
| `SUPABASE_DB_URL` (session mode, port 5432) | The SCOPE-14 probe's GUC persistence | ✓ | — | Port 6543 (transaction mode) would silently break the probe — the `max: 1` + settings-stuck guard in `retrieval-verify.mjs` detects it |
| `@supabase/postgres-meta` | The probe's connection | ✓ | installed | — |
| Supabase CLI (`npx supabase`) | `db push`, `db diff` | ✓ | 2.111.0 devDep | `db:push` with `--db-url` is the proven path (the CLI holds no access token) |
| Docker | `supabase db reset` / local typegen | ✗ (historically unavailable on this machine) | — | **Already solved**: `npm run db:types` calls `@supabase/postgres-meta` directly, and `db:verify --remote` runs the schema assertions without Docker. Do **not** plan a `supabase db reset`-dependent step. |
| Deployed Vercel preview URL | SCOPE-07's "against the deployed URL" | ✓ | — | None — the requirement names it, and the project's rule is that localhost does not count |
| `OPENAI_API_KEY` | Embedding the isolation test's query; SCOPE-15 runs use the **frozen** cache | ✓ | — | `--frozen eval/cache/query-embeddings.json` for eval runs (HARN-02) |
| Cohere production key (reranker) | Nothing in this phase | ✗ | — | `isRerankEnabled()` is false everywhere. D-12's shipping half is owed and unmet, and is **not** this phase's problem. Any Phase 6 number is taken un-reranked. |
| npm packages | — | n/a | — | **Zero new dependencies.** A plan that installs one has drifted. |

**Missing with no fallback:** none.
**Missing with fallback:** Docker (already worked around, permanently, by two committed scripts); the Cohere production key (out of scope).

---

## Sources

### Primary (HIGH confidence)
- **This repository**, read directly 2026-09-14: `supabase/migrations/0003_hybrid_search.sql` (the two-arm structure, the `SET`-clause/placeholder trap, the FUSE-07 drop precedent, the explicit `revoke`/`grant`), `supabase/migrations/0001_init.sql` (referenced via 0003's drop list and the `touch_updated_at` trigger), `lib/rag/retrieve/index.ts` (the single RPC call site, the `JSON.stringify` vector requirement, the floor moved out of SQL), `lib/rag/retrieve/types.ts` (`SearchOptions`, and its own comment anticipating `clientScope`), `lib/rag/store/chunks.ts` L487-507 (`listChunkHeadingPaths`), `lib/rag/store/documents.ts` (the store-module pattern, `DOCUMENT_COLUMNS`), `lib/rag/tenant.ts`, `lib/database.types.ts` L184-209 (**the `?`-iff-defaulted typegen behaviour SCOPE-05 rests on**), `tsconfig.json` (`.mjs` not in `include`), `tests/rag-boundary.test.mjs` (five tracked surfaces), `scripts/retrieval-verify.mjs` (EXPLAIN machinery, `max: 1`, body-drift check, ZZZ fixture + cleanup), `scripts/lib/fingerprint.mjs` L150-191 (**`corpusFingerprint` does not read `client_id`**), `app/api/chat/route.ts` (`BodySchema`), `package.json` (script inventory).
- [pgvector README / GitHub](https://github.com/pgvector/pgvector) — post-filtering ("filtering is applied *after* the index is scanned"), the 10%/ef_search=40/4-rows example, `hnsw.iterative_scan` `strict_order`/`relaxed_order`, `hnsw.max_scan_tuples` (20 000 default), `hnsw.scan_mem_multiplier` (1 default), the materialized-CTE + `order by distance + 0` remedy with the "`+ 0` is needed for Postgres 17+" note, partial-index guidance ("few distinct values"), multitenancy guidance (list partitioning or separate tables), upstream version 0.8.6.
- `.planning/REQUIREMENTS.md` (SCOPE-01…15 verbatim, the Out of Scope bans), `.planning/phases/06-*/06-CONTEXT.md` (D-01…D-04), `.planning/phases/06-*/06-UI-SPEC.md` (frozen copy, component inventory, zero-dependency declaration), `.planning/STATE.md` (pgvector 0.8.2, Phase 5 close, the sixteen prose-vs-grep occurrences, the Phase 4 scoped-recall-immune-to-corpus-growth measurement), `.planning/phases/05-*/05-RESULTS.md` §9 (the four carried-forward items).

### Secondary (MEDIUM confidence)
- `.planning/research/STACK.md` § 4.1–4.4 — the denormalise recommendation and the sentinel-on-index-grounds argument. **Self-declared MEDIUM-HIGH on the join/iterative-scan claim**, and it names the probe as the verifier.
- `.planning/research/ARCHITECTURE.md` § 3.1–3.5 — the join recommendation, the `clients` table shape, the FK-action reasoning, the isolation-test sketch, the migration order.
- `.planning/research/PITFALLS.md` § 13–20 — the multi-client pitfall set, including the highest-severity overload item.
- `.planning/research/FEATURES.md` § B — the named-shared-tier and reassignment-is-table-stakes conclusions.
- [Crunchy Data — Hybrid Search Patterns with Postgres and pgvector](https://www.crunchydata.com/blog/hybrid-vector-search) · [dbi-services — pgvector for DBA, Part 2: Indexes (March 2026)](https://www.dbi-services.com/blog/pgvector-a-guide-for-dba-part-2-indexes-update-march-2026/) — corroborate that 0.8.0's iterative scans exist to fix under-return, and that ad-hoc/high-cardinality filters are where iterative scans hit their ceiling.

### Tertiary (LOW confidence — flagged, not relied on)
- [arXiv 2603.23710 — Filter-Agnostic Vector Search on PostgreSQL](https://arxiv.org/pdf/2603.23710) · [arXiv 2602.11443 — Filtered ANN Search in Vector Databases](https://arxiv.org/pdf/2602.11443) — general statements that post-filtering degrades effective recall within the `ef_search` budget for low-selectivity queries. Directionally consistent; neither addresses the join case.
- **No source found** stating whether iterative scan compensates for a predicate evaluated at a higher join node. That gap is the reason SCOPE-14 exists and is not closable by research.

---

## Metadata

**Confidence breakdown:**

| Area | Level | Reason |
|---|---|---|
| Standard stack (zero new deps) | **HIGH** | Derived from the phase's actual needs and the approved UI spec's explicit zero-dependency declaration; every tool named is already installed |
| `clients` table shape + FK actions | **HIGH** | Three research documents agree; nothing in the code contradicts; the reasoning is mechanical (a client is a label, not an owner) |
| Sentinel vs NULL | **HIGH** | Four independent arguments (correctness, index shape, backfill honesty, UI) converge from different starting points |
| Rename-don't-overload | **HIGH** | Postgres/PostgREST semantics are unambiguous, and the repo has executed this exact rename once with all four proofs already committed |
| SCOPE-05 compile-time enforcement | **HIGH** | Verified directly against `lib/database.types.ts` and `tsconfig.json` — including the `.mjs` gap, which is a repo fact, not an inference |
| The `allowed_docs` hoist (two arms, not one) | **HIGH** | Read straight out of `0003_hybrid_search.sql` |
| The measurement sequence | **HIGH** | Rests on `corpusFingerprint`'s actual column list, read directly |
| SCOPE-14 probe **design** | **HIGH** | Every trap named is a documented scar in this repo (SET-clause non-inlining, `enable_sort` at small N, GUC connection pinning, body drift) |
| SCOPE-14 **outcome** | **LOW — and deliberately so** | No source addresses the join case; this document's own counter-argument to STACK.md is reasoning, not evidence. The probe decides. |
| `strict_order` vs `relaxed_order` | **MEDIUM-HIGH** | The rank-re-sort observation is a direct read of the SQL; whether `strict_order` under-returns is unmeasured |
| Shared-document crowding | **LOW** | Explicitly a hypothesis with no data, per the roadmap's own words |

**Research date:** 2026-09-14
**Valid until:** ~2026-10-14 for the pgvector/Postgres facts (stable). The repo-derived facts are valid
until the first Phase 6 commit changes them — re-read `0003_hybrid_search.sql` and
`lib/database.types.ts` rather than trusting this document after the migration lands.

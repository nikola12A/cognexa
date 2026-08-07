---
phase: 01-foundation-upload-full-schema
plan: 02
subsystem: data
tags: [supabase, postgres, pgvector, hnsw, migrations, typegen, multi-tenancy, rls-prep]

# Dependency graph
requires:
  - "01-01: lib/rag/store/client.ts (the ragClient() seam the Database generic is added to)"
  - "01-01: supabase@2.111.0 devDependency and the db:reset / db:types npm scripts"
  - "01-01: .env.example declaring DEFAULT_TENANT_ID=00000000-0000-0000-0000-000000000001"
provides:
  - "supabase/migrations/0001_init.sql — the complete Milestone-1 schema in one committed migration"
  - "tenants / documents / chunks tables, all customer tables carrying tenant_id uuid not null"
  - "chunks.embedding as a NULLABLE extensions.vector(1536) with an HNSW vector_cosine_ops index"
  - "public.match_chunks — SECURITY INVOKER, defaultless p_tenant_id first param, hnsw.ef_search=100"
  - "Seeded tenant 00000000-0000-0000-0000-000000000001 and a PRIVATE 'documents' Storage bucket"
  - "lib/database.types.ts — generated Database types from the live hosted schema"
  - "ragClient() typed as createClient<Database>, plus DocumentRow/DocumentInsert/ChunkRow/MatchChunksResult aliases"
  - "scripts/gen-types.mjs — Docker-free typegen (npm run db:types)"
  - "npm run db:verify:remote — schema assertions against the hosted project, no Docker"
  - "The hosted Supabase project (ref yttujpeftwtxfhlifxly) carrying the identical migration"
affects: [01-03 upload API, 01-04 documents UI, phase-02 extraction, phase-03 embeddings, phase-04 chat, milestone-2 RLS]

# Tech tracking
tech-stack:
  added:
    - "@supabase/postgres-meta@0.96.8 (devDependency — Docker-free typegen only, never bundled)"
  patterns:
    - "Schema authority is supabase/migrations/*.sql in git; nothing is ever authored in the dashboard"
    - "tenant_id is denormalised onto chunks so the Milestone-2 RLS policy is a column compare, not a correlated subquery"
    - "match_chunks is SECURITY INVOKER with a defaultless first parameter, so a forgotten tenant id is a hard error rather than a silent cross-tenant leak"
    - "ORDER BY uses the bare <=> distance, never the 1-(...) similarity expression, or the HNSW index is bypassed"
    - "search_path on pgvector-touching functions is 'public, extensions', never ''"
    - "Every DB credential is read at run time from the gitignored .env.local and redacted from all tooling output"

key-files:
  created:
    - "supabase/config.toml"
    - "supabase/.gitignore"
    - "supabase/migrations/0001_init.sql"
    - "tests/schema.test.sql"
    - "scripts/db-verify.mjs"
    - "scripts/gen-types.mjs"
    - "lib/database.types.ts"
  modified:
    - "lib/rag/store/client.ts"
    - "lib/rag/index.ts"
    - "package.json"
    - ".env.example"

key-decisions:
  - "Pushed to the hosted project with `db push --db-url` instead of `link` + `--linked`, because the CLI holds no access token and `--db-url` needs no auth"
  - "Replaced the CLI's typegen with scripts/gen-types.mjs calling @supabase/postgres-meta directly, because `supabase gen types` runs the generator in a Docker container even for a remote database"
  - "Added a `--remote` mode to db:verify so the assertion suite could run at all without Docker — it proves the live schema, explicitly NOT replay-from-zero"
  - "Substituted `db push --dry-run` for the unavailable `db diff --linked` drift check, and recorded the weaker guarantee rather than claiming the check passed"

patterns-established:
  - "Credential handling: tooling scripts parse .env.local themselves and redact the connection string and password from every child-process stream"
  - "Generated-artifact gate: gen-types.mjs refuses to write lib/database.types.ts unless the output contains tenants, documents, chunks and match_chunks"
  - "Assertion scripts return a sentinel row so 'no error raised' cannot be mistaken for 'the script ran'"

requirements-completed: [FOUND-02, FOUND-03, FOUND-04]

# Metrics
duration: ~35min (across an interrupting checkpoint)
completed: 2026-08-07
---

# Phase 01 Plan 02: Full Schema, Migrations and Generated Types Summary

**The entire Milestone-1 Postgres schema — `tenants`/`documents`/`chunks`, a nullable `vector(1536)` with an HNSW cosine index, and a `SECURITY INVOKER` `match_chunks` that cannot be called without a tenant id — lives in one committed migration, is applied to the hosted project, and now types every Supabase query in the codebase.**

## Performance

- **Duration:** ~35 min wall clock, spanning one human-action checkpoint
- **Tasks:** 3
- **Commits:** 3 task commits + 1 docs commit

## Accomplishments

- **FOUND-02** — the complete schema is a single 173-line migration in git. Nothing was authored in the Supabase dashboard. It is applied to the hosted project `yttujpeftwtxfhlifxly`, and `supabase db push --dry-run` now reports `Remote database is up to date`.
- **FOUND-03** — `documents` and `chunks` both carry `tenant_id uuid not null` with `on delete cascade` to `tenants`. `tenant_id` is denormalised onto `chunks` deliberately: it turns the Milestone-2 RLS policy into a column compare evaluated per vector-scan candidate row instead of a correlated subquery.
- **FOUND-04** — `match_chunks` is `SECURITY INVOKER` (a `SECURITY DEFINER` function would bypass the RLS policies Milestone 2 adds, on the hottest query in the product), takes `p_tenant_id uuid` as a **defaultless first parameter** (so a caller who forgets it gets a Postgres error, not a cross-tenant leak), pins `hnsw.ef_search = 100`, and sets `search_path = public, extensions`.
- `chunks.embedding` is nullable and `chunks_embedding_hnsw_idx` is built with `vector_cosine_ops` — this is precisely what makes Phase 2 shippable with no embedding provider wired up.
- `lib/database.types.ts` is generated **from the live hosted database**, which is itself the proof the push landed: the file contains `tenants`, `documents`, `chunks`, the `document_status` enum, and `match_chunks` under `public.Functions`.
- `ragClient()` is now `createClient<Database>`, so every query written in plans 01-03 and 01-04 is checked against the real schema at compile time.
- The assertion suite passes against the hosted project via the new `npm run db:verify:remote`.

## Task Commits

1. **Task 1: `supabase init` + the tables/indexes half of `0001_init.sql`** — `aaa00dd` (feat)
2. **Task 2: `match_chunks` RPC, seed tenant, private bucket, schema assertions** — `ea7ee77` (feat)
3. **Task 3: generate `Database` types, wire `ragClient<Database>`, push the migration** — `b596bd3` (feat)

## ⚠️ Unverified: the migration has never been replayed from zero

**This is the one thing in this plan that is NOT proven, and it is stated plainly rather than buried.**

The plan's primary verification was `npx supabase db reset` — replay every committed migration into an empty local Postgres, then run `tests/schema.test.sql` against the result. **That was never executed.** Docker Desktop is not installed on the development machine and the user explicitly declined to install it for this plan, so `supabase db reset`, `supabase start`, `npm run db:verify`, and `gen types --local` were all skipped permanently.

What this means concretely:

| Claim | Status |
|---|---|
| `0001_init.sql` is syntactically valid and applies successfully | ✅ **Proven** — it applied to the hosted project |
| The live hosted schema satisfies FOUND-03 and FOUND-04 | ✅ **Proven** — `npm run db:verify:remote` runs all six assertion blocks against it and returns the `schema assertions passed` sentinel |
| `tests/schema.test.sql` is a working, failure-detecting script | ✅ **Proven** — it passes on the real schema, and a negative control (`raise exception`) confirmed the harness propagates failures rather than swallowing them |
| **`0001_init.sql` replays cleanly into an *empty* database** | ❌ **NOT PROVEN** |
| `supabase db reset` exits 0 | ❌ **NOT RUN** |

The distinction matters. The migration was applied *once, in order, to one specific database*. That does not establish it is idempotent from zero, that extension creation ordering is correct in a fresh database, or that a new developer or CI environment can bootstrap from it. Applying to the hosted project is a weaker signal than a from-zero replay, not an equivalent one.

**Resolution:** run `npm run db:verify` the first time Docker Desktop is available. This is logged in `deferred-items.md` as the highest-value outstanding check in Phase 1.

## Deviations from Plan

### 1. [Rule 3 - Blocking] `supabase link` / `--linked` unavailable — used `--db-url` throughout

- **Found during:** Task 3
- **Issue:** The plan instructed `npx supabase link --project-ref <ref>` then `npx supabase db push`. The CLI holds no access token on this machine and the user has no `SUPABASE_ACCESS_TOKEN`, so `link`, `login`, and every `--linked` flag are unusable.
- **Fix:** Used the `--db-url` form, which authenticates with the Postgres connection string alone. `SUPABASE_DB_URL` is read at run time from the gitignored `.env.local` by a wrapper that redacts the URL and password from every child-process stream. The plan's own instruction — "surface an authentication checkpoint rather than guessing, do not create the schema by hand in the dashboard (FOUND-02)" — was honoured: the previous executor stopped, the user supplied the credential, and FOUND-02 was never compromised.
- **Verification:** `db push --dry-run` reported the pending migration, the real push applied it, and a second dry-run reported `Remote database is up to date`.
- **Commit:** `b596bd3`

### 2. [Rule 3 - Blocking] `supabase gen types` requires Docker even for a remote database

- **Found during:** Task 3
- **Issue:** `supabase gen types typescript --db-url ...` fails with `LegacyContainerRuntimeNotFoundError` — the CLI implements typegen by running the `supabase/postgres-meta` **container**, so Docker is required even when the target is a remote hosted project. Reproduced on CLI `2.111.0`, `2.112.0` (latest), and `2.34.3`; also with `--experimental`. This is packaging, not logic: the generator itself is plain TypeScript.
- **Fix:** Added `scripts/gen-types.mjs`, which imports the *exact same* library the container runs (`@supabase/postgres-meta`) and calls `getGeneratorMetadata` + the TypeScript template over a normal Postgres connection. `npm run db:types` now points at it; the old CLI form is retained as `db:types:local`. The script refuses to write the file unless the output contains `tenants`, `documents`, `chunks` and `match_chunks`, so a bad connection cannot silently produce an empty schema.
- **Cost:** `@supabase/postgres-meta@0.96.8` as a **devDependency** (172 packages). It is never imported by application code and never enters the Next.js bundle — `npm run build` output is unchanged.
- **Files modified:** `scripts/gen-types.mjs` (new), `package.json`
- **Commit:** `b596bd3`

### 3. [Rule 2 - Missing Critical] The assertion suite had no way to run at all — added `db:verify --remote`

- **Found during:** Task 3
- **Issue:** `tests/schema.test.sql` was written in Task 2 but, with Docker skipped, had literally never been executed. An assertion script that has never run is indistinguishable from one that is broken — it could contain a typo, reference a wrong column, or pass vacuously.
- **Fix:** Added a `--remote` mode to `scripts/db-verify.mjs` that strips psql meta-commands (`\set`) and runs the file against `SUPABASE_DB_URL`. It requires the final `schema assertions passed` sentinel row in the result, so "nothing raised" cannot be mistaken for "the script ran". A negative control (`do $$ begin raise exception 'INTENTIONAL'; end $$;`) confirmed failures propagate.
- **Result:** all six assertion blocks pass against the hosted schema. The suite is now known-good — which is exactly what makes the outstanding from-zero replay a narrow, well-defined gap rather than an open question.
- **Files modified:** `scripts/db-verify.mjs`, `package.json`
- **Commit:** `b596bd3`

### 4. [Deviation - Verification downgraded] `supabase db diff --linked` could not be run

- **Found during:** Task 3 final verification
- **Issue:** The plan's acceptance criterion "`npx supabase db diff --linked` reports no differences" is unsatisfiable here on two counts: `--linked` needs auth, and `db diff` provisions a **shadow database in a container** to compute the delta, so it fails with `LegacyDeclarativeShadowDbError` even with `--db-url`.
- **Substitute used:** `supabase db push --dry-run --db-url ...`, which reports `Remote database is up to date` by reading the remote `supabase_migrations.schema_migrations` history table.
- **Honest limitation:** this detects *migrations missing from the remote*. It does **not** detect *hand-edits made in the dashboard*, which is the drift `db diff` actually exists to catch. **The drift check did not pass — it was not performed.** Logged in `deferred-items.md`.

### 5. [Rule 2 - Missing Critical] Row-type aliases exported through the public surface

- **Found during:** Task 3
- **Issue:** The plan asked for `DocumentRow` / `DocumentInsert` on `lib/rag/store/client.ts`, but 01-01 established that route handlers import from `lib/rag/index.ts` **only**, never from `lib/rag/store/*`. As specified, plans 01-03/01-04 would have had to violate that rule to reach the types.
- **Fix:** Also exported `DocumentUpdate`, `ChunkRow`, `ChunkInsert`, `MatchChunksArgs`, `MatchChunksResult` and `RagClient`, and re-exported them from `lib/rag/index.ts` as `export type` — fully erased at compile time, so the `server-only` guarded module is not pulled into any client bundle.
- **Files modified:** `lib/rag/store/client.ts`, `lib/rag/index.ts`
- **Commit:** `b596bd3`

### 6. [Rule 2 - Missing Critical] `SUPABASE_DB_URL` documented in `.env.example`

- **Found during:** Task 3
- **Issue:** A new required variable existed only in the gitignored `.env.local`; a fresh clone would have no idea `db:push` and `db:types` need it.
- **Fix:** Added to `.env.example` with a **placeholder shape only** — no real host, no password — plus a note that it is tooling-only and never read by the app.
- **Commit:** `b596bd3`

---

**Total deviations:** 6 (2 blocking, 3 missing-critical, 1 verification downgrade)
**Impact:** All six stem from one root cause — no Docker and no CLI auth. None changed the schema. The migration is byte-for-byte what the plan specified; what changed is the *tooling path* used to apply it and the *strength of the verification* achieved.

## Credential Handling

The connection string is a live production credential and was treated as one:

- Read from the gitignored `.env.local` at run time; never passed on a visible command line in transcript output.
- Every tooling wrapper redacts the full URL **and** the decoded password from child-process stdout and stderr.
- `.env.example` received a placeholder shape only.
- **Verified:** a scan of every tracked file plus both new files for the URL and both encoded/decoded password forms returned zero hits. `git check-ignore` confirms `.env.local` is ignored by `.gitignore:5`.

## Known Stubs

None. Every object this plan declares exists in the database and is exercised by the assertion suite.

Carried forward from 01-01 and still open (both resolved by 01-04 / 01-03, as planned):
- `app/page.tsx` redirects to `/documents`, which does not exist until 01-04.
- `.env.local`'s `NEXT_PUBLIC_SUPABASE_URL` / anon / service-role values must be filled before any code actually calls `ragClient()`. Nothing in 01-02 calls it, so nothing fails yet — but **01-03 will**, and `db:push`/`db:types` use `SUPABASE_DB_URL`, which is a *different* credential from the three API keys.

## Issues Encountered

- **Three separate Docker walls.** `db reset`, `gen types`, and `db diff` each require a container for a different reason (local stack, postgres-meta generator, shadow database). Only the middle one had a viable library-level bypass. Four CLI versions were tried before concluding the requirement is structural.
- **The old CLI could not even parse the current `config.toml`** (`'auth' has invalid keys: oauth_server`), so downgrading was not a route around the Docker requirement.
- **`db push` prompted interactively** despite the plan's non-interactive intent; `--yes` resolved it.
- **The catalog-cache warning on push is benign.** `Warning: failed to cache migrations catalog: ... Docker Desktop is a prerequisite` appeared *after* `Applying migration 0001_init.sql...` succeeded. It concerns an optional local cache, not the migration. The follow-up dry-run reporting `up to date` confirms the migration is recorded in the remote history table.

## Verification Performed

| Check | Command | Result |
|---|---|---|
| Migration applies to hosted project | `supabase db push --db-url` | ✅ exit 0, `0001_init.sql` applied |
| Remote migration history current | `supabase db push --dry-run --db-url` | ✅ `Remote database is up to date` |
| Types reflect the real live schema | `npm run db:types` | ✅ 10,055 chars; `tenants`/`documents`/`chunks`/`match_chunks`/`document_status` all present |
| Schema assertions (FOUND-03/04) | `npm run db:verify:remote` | ✅ `schema assertions passed` |
| Assertion harness detects failure | negative control `raise exception` | ✅ error propagated |
| Typecheck | `npx tsc --noEmit` | ✅ exit 0 |
| Production build | `npm run build` | ✅ exit 0, 4 routes + `ƒ Proxy (Middleware)` |
| No credential in repo | full scan of tracked + new files | ✅ zero hits |
| **From-zero replay** | `supabase db reset` | ❌ **NOT RUN — no Docker** |
| **Dashboard drift** | `supabase db diff` | ❌ **NOT RUN — no Docker** |

## Next Phase Readiness

**Ready for 01-03 (upload API):**
- `documents` accepts inserts with `tenant_id`, `storage_path` (unique), and `status` defaulting to `'uploaded'`.
- `documents_tenant_hash_idx` is a **partial** unique index on `(tenant_id, content_hash) where content_hash is not null`, which is what makes DOC-05 byte-identical re-upload detection a single conflict rather than an application-level query.
- `DocumentInsert` is importable from `lib/rag` and typed against the live schema, so a missing `tenant_id` is a compile error.
- The private `documents` bucket exists, created by the migration.

**Ready for 01-04 (documents UI):** `DocumentRow` and the `document_status` union `"uploaded" | "processing" | "ready" | "failed"` are both generated and importable.

**Ready for Phases 2–4 with zero further migrations:** `chunks` with page/heading/char-offset metadata, `content_hash`, `embedding_model`/`embedding_dims` (the `-large @ dimensions:1536` escape hatch STATE.md relies on), the HNSW index, and `match_chunks` all exist now.

**Blockers:**
- None for 01-03's code path.
- One outstanding **verification** gap, not a functional one: `npm run db:verify` (from-zero replay) awaits Docker.
- 01-03 needs the three Supabase API keys in `.env.local`, which are still placeholders.

## Self-Check: PASSED

All 7 files verified present on disk (`supabase/config.toml`, `supabase/migrations/0001_init.sql` at 173 lines, `tests/schema.test.sql`, `scripts/db-verify.mjs`, `scripts/gen-types.mjs`, `lib/database.types.ts`, plus the modified `lib/rag/store/client.ts`). All 3 task commits verified in `git log`: `aaa00dd`, `ea7ee77`, `b596bd3`. `npx tsc --noEmit` exit 0, `npm run build` exit 0, `npm run db:verify:remote` exit 0.

The `supabase db reset` / `supabase db diff` gaps documented above are **not** self-check failures — they are accurately reported as not-run rather than claimed as passed.

---
*Phase: 01-foundation-upload-full-schema*
*Completed: 2026-08-07*

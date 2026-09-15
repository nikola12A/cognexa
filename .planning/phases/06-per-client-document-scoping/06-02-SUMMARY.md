---
phase: 06-per-client-document-scoping
plan: 02
subsystem: database
tags: [postgres, supabase, migrations, pgvector, multi-tenancy, scoping, eval-harness]

requires:
  - phase: 06-per-client-document-scoping
    provides: "06-01's SCOPE-14 probe — the three DECISION lines (shape = join, iterative_scan = strict_order, shared_tier = sentinel) this migration branches on"
  - phase: 05-hybrid-retrieval
    provides: "the frozen 40 fixtures, eval:retrieval / eval:compare, corpusFingerprint and the gate-runs logging discipline"
provides:
  - "public.clients — tenant-scoped, unique (tenant_id, name), archivable via archived_at"
  - "public.shared_client_id(uuid) — the derived, configuration-free sentinel id"
  - "documents.client_id, NOT NULL on every row in both populated tenants, with a RESTRICT foreign key"
  - "Seven schema assertions covering the new table, column, FK action and backfill"
  - "lib/rag/store/clients.ts — sharedClientId(), the first read of public.clients"
  - "Proof that 0004 moved no retrieval result (SCOPE-15 step 1)"
affects: [06-03 scoped retrieval, 06-05 client CRUD and the write path, 06-11 fingerprint extension]

tech-stack:
  added: []
  patterns:
    - "The shared tier is a real client ROW, not a null — the column stays NOT NULL and the predicate stays free of three-valued logic"
    - "The sentinel id is a pure function of the tenant id, so it survives a reseed, a restore and a fresh environment with no configuration"
    - "A referential action is asserted as pg_constraint.confdeltype, never as a word found in the migration text"
    - "The sentinel row of tests/schema.test.sql carries named facts, and db-verify.mjs REQUIRES those keys — so a stale assertion file cannot pass by raising nothing"

key-files:
  created:
    - lib/rag/store/clients.ts
    - .planning/phases/06-per-client-document-scoping/06-MEASUREMENT.md
    - eval/baselines/post-0004-p6.json
    - eval/baselines/post-0004-nap.json
  modified:
    - lib/database.types.ts
    - tests/schema.test.sql
    - scripts/db-verify.mjs
    - scripts/eval-seed-corpus.mjs
    - lib/rag/store/documents.ts
    - lib/rag/index.ts
    - app/api/documents/upload-url/route.ts
    - eval/baselines/gate-runs.md

key-decisions:
  - "createDocument now REQUIRES clientId as a plain parameter, with no fallback inside the store — a default would silently file a client's document under the firm-wide shared tier, which is the leak this phase exists to prevent"
  - "The documents.client_id FK delete action is asserted as confdeltype = 'r', not as prose — a comment can claim any of the three actions; only the code says which one the database will do"
  - "db-verify.mjs now requires named sentinel keys, because the sentinel STRING alone passes for a checkout predating 0004: the assertions it lacks are exactly the ones that would have failed"
  - "The SCOPE-15 step-1 identity check is logged in gate-runs.md as explicitly NOT a gate run and does NOT count against the m <= 5 budget — it re-scores an already-scored configuration on the same questions"
  - "The first non-identical re-run was recorded rather than hidden: it was a missing --no-lexical flag, and it is the proof the comparison can fail"
  - "No requirement was marked complete — SCOPE-01/03/10 need operations and UI that do not exist yet, and SCOPE-15 has three steps of which this is one"

patterns-established:
  - "Negative controls on schema assertions: each mechanical assertion was re-run inverted against the live database and observed to fire"
  - "Identity is claimed on a structural field-by-field diff of the result files, not only on the harness's b/c counts"

requirements-completed: []

duration: 95min
completed: 2026-09-15
---

# Phase 6 Plan 02: Clients Table and documents.client_id Summary

**The write side of per-client scoping is live and provably inert: `public.clients` with a derived shared-client sentinel per tenant, `documents.client_id` NOT NULL on all 10 documents across both tenants behind a RESTRICT foreign key, and a frozen-40 re-run that is byte-identical to the pre-migration baseline on every rank, score and content hash.**

## Performance

- **Duration:** ~95 min (including a stale-worktree recovery and one diagnosed false alarm)
- **Tasks:** 3 of 3 (Task 1 inherited and verified, Tasks 2-3 executed)
- **Files modified:** 12 (4 created, 8 modified)

## Accomplishments

### Task 1 — migration 0004 (inherited, verified, not re-done)

A prior session wrote `supabase/migrations/0004_clients.sql` and the orchestrator pushed it live before this run started. Per instruction it was **not** rewritten or re-pushed. It was re-verified against the hosted database instead, and every claim holds:

| Fact | Live value |
|---|---|
| Migrations applied | `0001`, `0002`, `0003`, **`0004`** |
| `public.clients` rows | 2 — one per tenant, both named `Общи документи на кантората`, `archived_at` null |
| Sentinel derivation | 0 tenants lack a client at `public.shared_client_id(tenant_id)` |
| `documents.client_id` | `uuid`, `is_nullable = NO` |
| Documents carrying a client | 6/6 (default tenant) and 4/4 (eval tenant) |
| `documents_client_id_fkey` | `confdeltype = 'r'` (restrict) |
| `public.chunks.client_id` | absent — correct under the probe's `shape = join` |
| Trigger / unique constraint | `clients_touch_updated_at`, `clients_tenant_name_key` |

The migration's central behavioural claim was then proven live rather than read off the DDL. Deleting the shared client of the default tenant — which owns 6 documents — was attempted inside an aborting block:

> `PROOF PASSED: restrict refused the delete of a client owning 6 document(s)`

Afterwards: 2 clients and 10 documents still present. Nothing was cascaded, nothing was orphaned.

### Task 2 — types, assertions, seeder

- **`lib/database.types.ts` regenerated.** It now carries `clients`, `documents.client_id` (**required** in `Insert`), the `documents → clients` relationship and `shared_client_id`. This was not housekeeping: the regenerated `Insert` type immediately turned four call sites into compile errors, which is Pitfall 9's compile-time guarantee working rather than failing.
- **Seven assertions added to `tests/schema.test.sql`** — the table's columns and types, the unique constraint's column list *in order*, the trigger, the derived sentinel per tenant, `client_id` NOT NULL, the FK delete action as `confdeltype`, and zero documents with a null client.
- **The sentinel row now reports the scoping facts** (`clients_rows 2`, `documents_scoped 10`, `client_fk_delete_action r`) and **`scripts/db-verify.mjs` now requires those keys to be present and non-null.** Previously `db:verify:remote` accepted any output containing `schema assertions passed` — and an assertion file predating 0004 raises nothing either, precisely because the assertions it is missing are the ones that would have failed.
- **`scripts/eval-seed-corpus.mjs`** resolves the shared client through `public.shared_client_id()` at runtime and files every seeded document under it. It also asserts the client **row** exists: the function is pure and reads nothing, so it answers happily for a tenant with no shared client, and the failure would otherwise surface four documents later as a foreign-key message rather than a missing-migration one.

### Task 3 — SCOPE-15 step 1, the migration-safety identity check

Both halves of the frozen 40 re-run on the shipped path (vector-only, un-reranked) and compared against the pre-migration baselines:

- `corpus fingerprint: identical (4cc812b164cc9054…)` on both halves, `parts` object equal field by field
- `config stamp: identical in every field`
- **b = 0, c = 0, 0 differing questions out of 40.** recall@5 23/40 = 0.575 before and after; every subgroup flat; every hub-chunk count unchanged
- **Stronger than b/c:** a structural diff shows the 40 records **byte-identical excluding `tookMs`** (wall-clock latency). Every `rank`, `similarity`, `fusedScore`, `contentSha256` and `excerpt` matches; the `summary` objects are byte-identical

Full record in `06-MEASUREMENT.md` § Step 1; the run is appended to `eval/baselines/gate-runs.md`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 — Blocking] The worktree was 40 commits behind master**

- **Found during:** startup — every file in `<files_to_read>` except `STATE.md` was missing
- **Issue:** the worktree branch was created from `2342f55` (the v1.0 archive commit); phase 05, phase 06 and migrations 0002-0004 did not exist in it
- **Fix:** `git merge --ff-only master` — the branch was a strict ancestor with a clean tree, so this was a fast-forward with no merge and no conflict
- **Commit:** n/a (fast-forward)

**2. [Rule 3 — Blocking] `createDocument` could not satisfy the NOT NULL column**

- **Found during:** Task 2, immediately after `npm run db:types`
- **Issue:** `documents.client_id` is NOT NULL with no default, so the regenerated `Insert` type requires it. `createDocument` omitted it, and `npm run typecheck` — which is Task 2's own `<verify>` — failed with four errors. The plan's Task 2 requires the seeder to set a client, and the seeder reaches the database only through `createDocument`.
- **Fix:** `clientId` added as a **required** field on `createDocument`'s input and written on the insert; `client_id` added to `DOCUMENT_COLUMNS`, whose docblock already claims to list every column in schema order; `lib/rag/store/clients.ts` created with `sharedClientId()`, resolved by calling the SQL function rather than re-deriving the digest in TypeScript; `app/api/documents/upload-url/route.ts` passes the shared client so the product's upload path keeps working. **No fallback was put inside the store** — the caller names the client, so the choice is visible at the call site instead of silently filing a client's document under the firm-wide shared tier.
- **Boundary respected:** plan 06-05 owns making the API *require* a `clientId` from the request body and adding the full client CRUD. Nothing here pre-empts that — `grep -rnE "clientId\?:" app/`, 06-05's own criterion, returns nothing, and `clients.ts` holds exactly one function for 06-05 to extend.
- **Files modified:** `lib/rag/store/documents.ts`, `lib/rag/store/clients.ts`, `lib/rag/index.ts`, `app/api/documents/upload-url/route.ts`
- **Commit:** `ad2d426`

**3. [Rule 1 — Bug] Prescribed prose defeated the plan's own grep, again**

- **Found during:** Task 2, checking acceptance criteria
- **Issue:** the docblock written for `sharedClientId()` explained why the id is not configured through an environment variable — and in doing so wrote out the exact variable name that Task 1's criterion `grep -rn "DEFAULT_CLIENT_ID" .` requires to appear nowhere. This is the project's single most reliable defect, now well past its fifteenth occurrence; the migration itself had already avoided it by paraphrasing.
- **Fix:** reworded to "refusing to configure this id through the environment". Meaning preserved, grep never weakened; `git grep` now returns nothing across `lib app scripts tests supabase package.json`.
- **Commit:** `ad2d426`

### Diagnosed, not a deviation

**The first post-migration eval run was NOT identical** — recall@5 0.350 (7/20) against a baseline of 0.600. The plan's STOP rule was honoured: no baseline was re-cut and no difference was absorbed. The cause was diagnosed to **the command, not the migration** — `scripts/eval-retrieval.mjs` L421 resolves `lexical: FORCE_LEXICAL ? true : !NO_LEXICAL`, so the lexical arm runs unless `--no-lexical` is passed, regardless of `LEXICAL_ARM_ENABLED = false` being the shipped default. The baseline had been taken with the flag. The run was repeated with it and came back identical.

It is written into `06-MEASUREMENT.md` in full for two reasons: it is the proof that this comparison **can** fail, and the trap is still live for every later Phase 6 run.

## Requirements

**None marked complete** — SCOPE-01, SCOPE-03, SCOPE-10 and SCOPE-15 all stay Pending, the tenth instance of this project's primitives-then-observability precedent:

- **SCOPE-01** asks that a user can *create and rename* a client. The table exists; no create or rename operation does (06-05).
- **SCOPE-03** asks that the shared tier is presented *in the picker*. The name is stored as row data exactly so the picker reads it from the database — but there is no picker (wave 6).
- **SCOPE-10** asks that a client is *archived* rather than hard-deleted. `archived_at`, its partial index and the RESTRICT refusal are all live and proven; no archive operation exists (06-05).
- **SCOPE-15** asks for the frozen 40 **and the held-out 20** re-run *after scoping ships*. This is step 1 of that requirement, taken before scoping ships and on the frozen 40 only, deliberately.

## Verification

| Check | Result |
|---|---|
| `npm run db:verify:remote` | ✅ passes, sentinel reports `clients_rows 2`, `documents_scoped 10`, `client_fk_delete_action r` |
| Negative controls on the new assertions | ✅ both fired (`confdeltype=r is not c`; constraint column order `tenant_id,name`) |
| RESTRICT refuses a delete | ✅ proven live against a client owning 6 documents |
| `npm run typecheck` | ✅ clean |
| `npm run test` | ✅ 255 pass, 0 fail, 5 skipped (260 total) |
| `npm run build` | ✅ clean production build, 14 routes |
| `git diff --stat package-lock.json` | ✅ empty — zero new dependencies |
| `scripts/lib/fingerprint.mjs` unchanged | ✅ absent from `git diff --stat 54fb616` |
| `grep -rn "DEFAULT_CLIENT_ID"` | ✅ returns nothing |
| SCOPE-15 step 1 bit-identical | ✅ b = 0, c = 0, records byte-identical excluding `tookMs` |

## Notes for Later Plans

1. **`--no-lexical` is mandatory on every Phase 6 eval command.** Omitting it silently measures the hybrid instead of the shipped product. The config stamp catches it afterwards; the flag is what prevents it.
2. **06-05 should tighten, not rebuild.** `createDocument` already takes a required `clientId`; what is missing is the API requiring it from the body and `lib/rag/store/clients.ts` gaining `listClients` / `createClient` / `archiveClient` / `restoreClient` / `assertClientInTenant`.
3. **`app/api/documents/upload-url/route.ts` files uploads under the shared client** until the picker exists. That is where 0004's backfill already put every pre-existing document, so it changes nothing observable — but it is a temporary call-site decision with a comment saying so, not the real choice.
4. **The identity check cannot be repeated.** 06-11 extends `corpusFingerprint` to read `client_id` and re-baselines; from that point the pre-0004 baselines are no longer comparable. This measurement is the only separation between "the migration broke something" and any later scoping-driven movement.
5. **Every document currently sits on the shared client**, so the `client_id` column is uniform. 06-03's retrieval filter cannot be meaningfully measured until documents are distributed across more than one client.

## Self-Check: PASSED

Files verified present:
- `supabase/migrations/0004_clients.sql` — FOUND
- `lib/rag/store/clients.ts` — FOUND
- `.planning/phases/06-per-client-document-scoping/06-MEASUREMENT.md` — FOUND
- `eval/baselines/post-0004-p6.json` — FOUND
- `eval/baselines/post-0004-nap.json` — FOUND

Commits verified in `git log`:
- `54fb616` — Task 1, migration 0004 (inherited from master)
- `ad2d426` — Task 2, types / assertions / seeder
- `ae330b6` — Task 3, SCOPE-15 step 1

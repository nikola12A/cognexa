---
phase: 06-per-client-document-scoping
plan: 05
subsystem: api
tags: [typescript, nextjs, zod, supabase, scoping, multi-tenancy, i18n]

requires:
  - phase: 06-per-client-document-scoping
    provides: "06-02's clients table + documents.client_id NOT NULL + shared_client_id(); 06-04's ClientScope union, resolveScopeIds and deriveSharedClientId"
provides:
  - "lib/rag/store/clients.ts — tenant-filtered client CRUD: listClients, createClient, renameClient, archiveClient, restoreClient, assertClientInTenant"
  - "assignDocumentClient + countDocumentsByClient in lib/rag/store/documents.ts"
  - "GET/POST /api/clients and PATCH /api/clients/{id} — with no DELETE handler anywhere, by design"
  - "PATCH /api/documents/{id} — reassignment with a required clientId"
  - "clientScope REQUIRED on the wire in /api/chat and /api/search, with a per-tenant ownership check before any retrieval"
  - "ClientScopeSchema — one zod object both routes parse, so they cannot disagree about a missing field"
  - "ClientSummary.isShared — the firm-wide tier identified by derivation, never by its display name"
  - "37 Bulgarian MESSAGES keys covering the whole Phase 6 UI spec"
affects: [06-06, 06-07, 06-08, 06-09, 06-11]

tech-stack:
  added: []
  patterns:
    - "A required field on the wire is a discriminated union parsed from one shared schema object, not a nullable id re-declared per route"
    - "z.guid() for any id this system DERIVES; z.uuid() only for ids crypto.randomUUID() produced — the RFC version/variant bits are a real filter and a digest does not satisfy them"
    - "A security boundary is recognised by a derived flag (isShared), never by matching a display string, however frozen that string is"
    - "A requirement of the form 'X is never deleted' is implemented as the absence of any code that deletes X, and asserted by reading the file"

key-files:
  created:
    - app/api/clients/route.ts
    - app/api/clients/[id]/route.ts
    - tests/clients.test.mjs
  modified:
    - lib/rag/store/clients.ts
    - lib/rag/store/documents.ts
    - lib/rag/retrieve/scope.ts
    - lib/rag/types.ts
    - lib/rag/messages.ts
    - lib/rag/index.ts
    - app/api/chat/route.ts
    - app/api/search/route.ts
    - app/api/documents/[id]/route.ts
    - app/api/documents/upload-url/route.ts
    - components/chat/ChatPanel.tsx
    - components/search/SearchPanel.tsx
    - components/upload/UploadDropzone.tsx
    - scripts/chat-probe.mjs
    - scripts/chat-refusal-verify.mjs
    - scripts/chat-ttft.mjs
    - scripts/smoke-upload.mjs
    - scripts/smoke-process.mjs
    - tests/scope.test.mjs

key-decisions:
  - "clientId is validated with z.guid(), never z.uuid() — the derived shared client id is an md5 digest and only ~12% of digests satisfy RFC 9562's version/variant nibbles, so z.uuid() would 400 the one client every tenant is guaranteed to have, for roughly 7 tenants in 8"
  - "ClientScopeSchema moved out of the two route files into lib/rag/retrieve/scope.ts — two hand-maintained copies of a security boundary is how the two routes come to disagree about what a missing field means"
  - "upload-url requires clientId and defaults NOTHING server-side; the three existing callers were updated to name the firm-wide client rather than letting the route pick it"
  - "ClientSummary carries a derived isShared flag so no browser surface identifies the firm-wide tier by its Bulgarian name"
  - "clients.ts and documents.ts form a deliberate import cycle — each cross-table fact is read by the file that owns its table, which is what makes the tenant filter un-forgettable"
  - "SCOPE-01/02/10 left PENDING: the API exists and is enforced, but no user can reach any of it until 06-06/06-07 ship the pages"

requirements-completed: []

duration: ~95min
completed: 2026-09-15
---

# Phase 06 Plan 05: Server-Side Client Management Summary

**The client write path exists end to end and the retrieval scope became mandatory on the wire — `clientScope` is required by zod in both routes, the submitted client id is checked against the caller's tenant before any retrieval runs, 06-04's two `?? { kind: 'shared' }` fallbacks are deleted, and a latent `z.uuid()` bug that would have rejected the firm-wide client for roughly seven tenants in eight was found by a test and fixed.**

## Performance

- **Duration:** ~95 min
- **Tasks:** 3/3
- **Files:** 22 (3 created, 19 modified)
- **Tests:** 271 → 286 (0 fail, 5 skipped)

## Accomplishments

- **A client is now a thing the system can create, rename, archive and restore — and cannot delete.** `lib/rag/store/clients.ts` gained six helpers, every one of them resolving its own tenant and carrying an explicit `.eq('tenant_id', tenantId)`. SCOPE-10 is implemented as an *absence*: there is no deletion call in the store, no `DELETE` handler under `app/api/clients/`, and `tests/clients.test.mjs` asserts both. A guard can be relaxed by someone who does not know why it is there; code that does not exist cannot be.
- **06-04's interim is closed exactly as it promised.** Both `.optional()` declarations and both `clientScope ?? { kind: 'shared' }` call sites are gone. An absent scope is now a 400 from zod rather than a silent firm-wide search, which means "the caller chose the shared tier" and "the caller forgot the field" are finally different events.
- **The ownership check is real and it runs first.** `assertClientInTenant` sits above `searchChunks` in both routes and above `createDocument` in the upload path. A uuid naming another firm's client is a 404 that never reaches a query, never reaches a prompt, and — in the upload case — leaves no row behind, because the check precedes the insert. It answers 404 and never 403: a distinguishable response would be a membership oracle over every firm on the platform.
- **A bug that only the second tenant would ever have hit was found and measured.** `z.uuid()` in Zod 4 enforces RFC 9562's version nibble (1-8) and variant nibble (8/9/a/b). The firm-wide client id is `md5(tenant || ':shared')` laid out 8-4-4-4-12, so those bits are effectively random: **12.1% of derived ids pass, measured over 10,000 samples.** The default tenant's id (`5ff03914-cb3d-6107-a614-112f7247934c`) happens to be in that 12%, which is precisely why nothing caught it — every existing test, the whole of 06-04, and any manual check on the only tenant anyone has ever looked at would all pass. Fixed to `z.guid()` in three schemas and pinned by a regression test that parses the *derived* id rather than a hand-written fixture.
- **The whole Phase 6 copy set landed in one commit.** 37 keys, verbatim from the UI spec's Copywriting Contract, pinned value-by-value by a test. Wave 6's three UI plans can now run in parallel without contending over `lib/rag/messages.ts` — which was the point of putting them here rather than in the plans that use them.
- **Nothing in the product broke.** Making three fields required had five existing callers: the dropzone, the chat panel, the search panel and two smoke scripts. All five were updated in the same commits as the requirement that broke them.

## Task Commits

1. **Task 1: the client store and the Phase 6 copy set** — `c7ebf1d` (test, RED) and `bc550f3` (feat, GREEN)
2. **Task 2: /api/clients, reassignment, required clientId on upload** — `aa73a52` (feat)
3. **Task 3: the scope required on the wire and validated per tenant** — `3c1827f` (test, RED) and `8b5282f` (feat, GREEN)

## Files Created/Modified

- `lib/rag/store/clients.ts` — `listClients` (archived rows included, ordered `archived_at nulls first, name`), `createClient`, `renameClient`, `archiveClient`, `restoreClient`, `assertClientInTenant`. `CLIENT_COLUMNS` is a single unbroken literal.
- `lib/rag/store/documents.ts` — `countDocumentsByClient` and `assignDocumentClient`, the latter calling `assertClientInTenant` before it writes.
- `lib/rag/retrieve/scope.ts` — `ClientScopeSchema`, the one wire schema both routes parse, carrying the `z.guid()` reasoning in full.
- `lib/rag/types.ts` — `ClientSummary`, with the derived `isShared`.
- `lib/rag/messages.ts` — 37 Phase 6 keys.
- `app/api/clients/route.ts` *(new)* — `GET` list, `POST` create (201, 409 on duplicate).
- `app/api/clients/[id]/route.ts` *(new)* — `PATCH` rename / archive / restore. No `DELETE`.
- `app/api/documents/[id]/route.ts` — `PATCH` reassignment beside the existing `DELETE`.
- `app/api/documents/upload-url/route.ts` — `clientId` required; the shared-tier fallback removed.
- `app/api/chat/route.ts` — required scope, ownership check, per-document filter removed (D-01).
- `app/api/search/route.ts` — required scope, ownership check, per-document filter KEPT (operator drill-down).
- `components/upload/UploadDropzone.tsx`, `components/chat/ChatPanel.tsx`, `components/search/SearchPanel.tsx` — each now names a scope or a client, interim until wave 6.
- `scripts/chat-probe.mjs`, `chat-refusal-verify.mjs`, `chat-ttft.mjs`, `smoke-upload.mjs`, `smoke-process.mjs` — all send a scope or a client id.
- `tests/clients.test.mjs` *(new)* — 9 tests. `tests/scope.test.mjs` — 6 added, 15 total.

## Decisions Made

- **`z.guid()`, not `z.uuid()`, for every id this system derives.** Stated as a rule rather than a patch because the same trap is waiting for anything else derived from a digest. The distinction is safe here for a reason worth writing down: the shape check is not what makes the id trustworthy. `assertClientInTenant` is, and it does it by finding the row.
- **The wire schema moved out of the routes.** The plan wrote it inline in both files. Two copies of a security boundary can disagree, and the disagreement they produce — one route silently searching wider than the other — is invisible until it surfaces in an answer. One object, imported twice, and the test now asserts the shipped thing instead of a copy of it.
- **`upload-url` defaults nothing, and the callers were fixed instead.** The tempting alternative was to keep resolving the shared tier server-side "until the selector ships". That default is exactly the failure mode the phase exists to remove: a request that forgot the field files a client's document under the tier every other client's questions can reach, silently, with no symptom until it appears in a stranger's answer. A 400 is loud and recoverable.
- **`isShared` is derived, never matched.** The firm-wide tier's name is frozen by SCOPE-03, but it is still a display string, and three surfaces need to treat that row specially (sort first, default the upload selector, never offer archive). Recognising a security-relevant row by a display string is how a rename becomes an outage.
- **The `clients.ts` ↔ `documents.ts` import cycle is deliberate.** 06-04 established that a cross-table fact is read by the file that owns its table (deviation 4). Two such facts span these tables in opposite directions, so the cycle is what that rule costs. Both sides import hoisted `function` declarations and call them from inside function bodies, so neither module observes the other mid-evaluation; verified by the suite running clean.
- **No requirement was ticked.** See "Requirements" below — the honest reading is that nothing here is reachable by a user yet.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 — Bug] `z.uuid()` rejects the firm-wide client id for ~7 tenants in 8**

- **Found during:** Task 3, first run of the new wire-schema tests
- **Issue:** The plan prescribes `clientId: z.uuid()` in `ClientScopeSchema`, and the same validator was written into the reassignment and upload schemas. Zod 4's `z.uuid()` enforces RFC 9562's version and variant nibbles. `shared_client_id()` is `md5(tenant || ':shared')` laid out 8-4-4-4-12, so those nibbles are effectively random — **12.1% of derived ids validate, measured over 10,000 samples.** The picker can select the shared row *as* a client (`resolveScopeIds` handles that case explicitly), and the upload selector defaults to it, so most tenants would get a 400 on the most common action in the feature. Invisible until now because the default tenant's id falls in the passing 12%.
- **Fix:** `z.guid()` in all three schemas — a shape check, which is all the field needs, since trust comes from `assertClientInTenant` finding the row. The regression test parses `deriveSharedClientId(TENANT)` rather than a hand-written fixture, so it cannot pass by choosing a lucky constant.
- **Files modified:** `lib/rag/retrieve/scope.ts`, `app/api/documents/[id]/route.ts`, `app/api/documents/upload-url/route.ts`, `tests/scope.test.mjs`
- **Committed in:** `8b5282f`

**2. [Rule 3 — Blocking] Requiring three fields broke five existing callers**

- **Found during:** Tasks 2 and 3
- **Issue:** `clientId` on `upload-url` and `clientScope` on both retrieval routes are required as of this plan, and nothing sent either. Left alone, uploads, chat and `/search` would all have 400'd for the rest of the phase. 06-04 faced the mirror image of this and chose the fallback; the plan for 06-05 chose the requirement, so the callers are what had to move.
- **Fix:** `UploadDropzone` resolves the firm-wide client from `GET /api/clients` by `isShared` and sends it; `ChatPanel` and `SearchPanel` send `{ kind: 'shared' }`; `smoke-upload.mjs` and `smoke-process.mjs` resolve the shared client after login. Every one of these is interim and each says so at the call site, naming the plan that replaces it.
- **Files modified:** `components/upload/UploadDropzone.tsx`, `components/chat/ChatPanel.tsx`, `components/search/SearchPanel.tsx`, `scripts/smoke-upload.mjs`, `scripts/smoke-process.mjs`
- **Committed in:** `aa73a52`, `8b5282f`

**3. [Rule 3 — Blocking] The plan's "extend `app/api/documents/route.ts`'s upload/create path" names the wrong file**

- **Found during:** Task 2
- **Issue:** `app/api/documents/route.ts` exports `GET` only. The document row is created in `app/api/documents/upload-url/route.ts`, which is also where the shared-tier fallback the plan wants deleted actually lives.
- **Fix:** Implemented in `upload-url/route.ts`. No acceptance criterion greps `documents/route.ts`, so nothing mechanical was weakened; the file was left untouched.
- **Committed in:** `aa73a52`

**4. [Rule 2 — Missing Critical] `ClientSummary.isShared`, which the plan does not mention**

- **Found during:** Task 1, working out how a browser is supposed to name the firm-wide client
- **Issue:** Three surfaces in wave 6 must treat the shared row specially, and the upload path needed it immediately (deviation 2). Nothing in the API identified it, leaving only "match the Bulgarian name" — a display string standing in for a security-relevant identity.
- **Fix:** `listClients` and `createClient` compare the row id against `deriveSharedClientId(tenantId)`. Costs nothing: 06-04 already made that derivation synchronous and pure.
- **Committed in:** `bc550f3`

**5. [Rule 3 — Blocking] Turbopack cannot build from this worktree without its own `node_modules`**

- **Found during:** Task 2, first `npm run build`
- **Issue:** The worktree had no `node_modules` at all. Node's own resolver walks up and finds the main checkout's, which is why `tsc` and the test suite ran fine — but Turbopack refuses to compile files outside the workspace root and failed with `Could not find the Next.js package`. A junction to the main checkout made it worse: `Symlink [project]/node_modules is invalid, it points out of the filesystem root`.
- **Fix:** `npm ci` in the worktree. `package-lock.json` is unchanged (`git diff --stat` empty), which is the whole reason `ci` was used rather than `install`. **Worth knowing before the next worktree-based execution: a worktree that has to run `next build` needs its own install, and `npm ci` is the form that cannot move the lockfile.**

**6. [Rule 1 — Bug] Prescribed prose defeating its own grep, three more times (occurrences 9, 10 and 11)**

- **Found during:** Tasks 1 and 3
- **Issue:** Three separate docblocks broke checks the same plan prescribed: the star-projection ban in `clients.ts` written in code form matched its own "is banned" grep; `assertClientInTenant`'s docblock named the retrieval function and tripped `rag-boundary` SURFACE 2; and the chat route's D-01 note plus the refusal script's replacement comment both contained the exact strings the plan's criteria required to be absent.
- **Fix:** All three reworded, meaning preserved, no grep weakened and no allow-list widened. Each rewrite says *why* the word is absent, so the next editor does not helpfully restore it. This is now the eleventh instance and it is unambiguously a planning-time smell: **when a plan prescribes both a docblock and a grep forbidding a word, the docblock is what gets it wrong.**
- **Committed in:** `bc550f3`, `8b5282f`

---

**Total deviations:** 6 auto-fixed (3 blocking, 1 missing-critical, 2 bugs). One (the `z.uuid()` fix) is a genuine defect in the plan's prescribed code that would have shipped; the rest are consequences of the plan meeting a file, a convention or a tool that already existed. None expands scope.
**Impact on plan:** Every acceptance criterion in all three tasks is met as written.

## Verification

| Check | Result |
|---|---|
| `npm run test` (tsc --noEmit + 286 tests) | **0 fail**, 281 pass, 5 skipped |
| `npm run build` | **success** — `/api/clients` and `/api/clients/[id]` both registered |
| `grep -rn "export async function DELETE" app/api/clients/` | **nothing** |
| `grep -rnE "clientId\?:" app/` | **nothing** |
| `grep -rn "documentIds" app/api/chat/route.ts` | **nothing** |
| `app/api/search/route.ts` carries both `clientScope` and `documentIds` | yes (5 / 4 occurrences) |
| `assertClientInTenant` in both retrieval routes | yes |
| `grep -rn "documentIds: null on both arms" scripts/` | **nothing** |
| `clientScope` in all three chat scripts | yes |
| `grep -rn "select('\*')" lib/rag/store/clients.ts` | **nothing** |
| `git diff --stat package-lock.json` | **empty** |
| `z.uuid()` acceptance of derived shared client ids | **12.1%** over 10,000 samples — the measurement behind deviation 1 |
| rag-boundary SURFACE 6 (no optional scope declaration) | **zero** matches, no allow-list |

**Not verified here:** nothing was run against the hosted database or the deployed URL. No row was created, archived or reassigned; no request was made to either retrieval route. The offline suite proves the validation, the schema and the structural guarantees; it proves nothing about the round trips. 06-09 owns the deployed proof and the isolation measurement, and 06-10 owns the human pass.

## Requirements

**No requirement was ticked, and that is the honest reading rather than an oversight.** All four in the plan's frontmatter stay Pending, annotated in `REQUIREMENTS.md`:

- **SCOPE-01** ("a *user* can create and rename a client") — the API exists; there is no `/clients` page. **06-06** owns it.
- **SCOPE-02** ("assigned at upload, reassignable afterwards") — both writes exist and are enforced; no UI reaches either, and the dropzone still always sends the firm-wide client. **06-07** owns it.
- **SCOPE-10** (archive, never hard-delete) — guaranteed structurally, in the store and in the absence of a route; no user can archive anything. **06-06** owns it.
- **SCOPE-05** was already Complete from 06-04 and is *strengthened* here: it closed on the TypeScript half, and the wire half — required in zod, no fallback — closes now. Annotated rather than re-ticked.

This is the twelfth instance of the project's primitives-then-observability precedent (EXT-04/CHUNK-01, EMB-01/EMB-03, CHAT-02/CHAT-04, SCOPE-01/03/10/15 after 06-02, SCOPE-13 after 06-04).

## Known Stubs

Three interim constructs, all deliberate, all documented at the call site with the plan that resolves them named:

1. **`components/chat/ChatPanel.tsx` sends a hardcoded `{ kind: 'shared' }`** and no longer sends a document filter. **Consequence, stated plainly: the document `<select>` in `Composer.tsx` now selects nothing.** It is rendered and it is inert for one wave. `Composer.tsx` is **06-08**'s file and 06-08 replaces that control with the client picker; editing its markup here would collide with the plan that owns it. `documentIdRef` in `ChatPanel` is likewise now written and never read — same owner, same wave.
2. **`components/search/SearchPanel.tsx` sends a hardcoded `{ kind: 'shared' }`.** This one is **not** a stub: `/search` is the operator debug page, it deliberately has no client picker, and the firm-wide tier is the scope every milestone-v1.1 measurement was taken at. Listed here only so it is not mistaken for one.
3. **`components/upload/UploadDropzone.tsx` fetches `/api/clients` and uses the `isShared` row.** Interim; **06-07** replaces it with the real selector. What 06-07 must not replace is the requirement on the wire.

No hardcoded empty value, placeholder string or unwired data source was introduced. Every string added is a real UI-spec string; the keys with no call site yet are named as such in `messages.ts`.

## Issues Encountered

- **The worktree branch was 119 commits behind `master`** and contained no Phase 6 at all — the same condition 06-04 reported. It had no unique commits, so it was fast-forwarded before any work began. This is now two plans in a row; the worktree is not being created from the current tip.
- **The worktree had no `node_modules`,** which `tsc` and `node --test` hide by resolving upward into the main checkout and `next build` does not. See deviation 5.
- **`node_modules/next/dist/docs/` does not exist** in this installation, so the plan's instruction to read the bundled route-handler guide could not be followed. The dynamic-segment convention was taken from `app/api/documents/[id]/route.ts` instead — a shipped, working route in this exact Next version — and the build confirms both new route files register correctly.

## What This Plan Did NOT Do

- **No user can reach any of it.** Three routes and six store helpers exist; the only thing in the product that calls them is the dropzone, fetching the client list so it can name the tier it was already using. Wave 6 is what makes this visible.
- **Isolation is still unmeasured.** No tenant has a second client, so "a chunk owned by client B is absent under a scope of client A" remains true by construction and untested by observation — the same gap 06-04 recorded, still owned by **06-09**. This plan added a second layer to the construction (the ownership check) and measured neither.
- **No live round trip.** `listClients`, `archiveClient`, `assignDocumentClient` and `assertClientInTenant` have never been run against Postgres. The PostgREST details most likely to be wrong are `nullsFirst` on the archived ordering and `{ head: true, count: 'exact' }` returning `count` rather than `data` — both would surface on the first request from 06-06's page.
- **No eval was re-run**, and `chat:refusal` / `chat:ttft` / `chat:probe` were edited but not executed. Their next run is the first that will exercise the new required field. **06-11** owns the re-baselining.

## Next Phase Readiness

- **06-06** (`/clients` page) has `GET /api/clients` returning `{ id, name, archivedAt, documentCount, isShared, createdAt, updatedAt }`, `POST`, `PATCH` for all three mutations, and every Bulgarian string it needs already keyed.
- **06-07** (upload selector, reassignment, `/documents` filter) has `PATCH /api/documents/{id}`, a `clientId` already required by `upload-url`, and `UploadDropzone` already fetching the client list — it replaces a `useEffect`, not a protocol.
- **06-08** (chat picker, scope badge, citation client names) has `ClientScope` exported as a type from a module with no server-only import, `ClientScopeSchema` on the wire, and a `ChatPanel` whose transport body is already the one line that needs to change.
- **06-09** (isolation test) can now create its second client over HTTP instead of hand-writing SQL, and has a second assertion available it did not have before: a client id from another tenant must 404 at both routes without retrieving.

## Self-Check: PASSED

All 22 claimed files exist on disk. All five task commits present in `git log` on this
worktree's branch (`c7ebf1d`, `bc550f3`, `aa73a52`, `3c1827f`, `8b5282f`). Working tree
clean at completion; `package-lock.json` unmodified.

---
*Phase: 06-per-client-document-scoping*
*Completed: 2026-09-15*

---
phase: 06-per-client-document-scoping
plan: 04
subsystem: retrieval
tags: [typescript, scoping, boundary-tests, supabase, multi-tenancy]

requires:
  - phase: 06-per-client-document-scoping
    provides: "06-02's clients table, documents.client_id NOT NULL and the shared_client_id() SQL function; 06-03's search_chunks_scoped with a mandatory, defaultless p_client_ids"
provides:
  - "ClientScope — a required union, and resolveScopeIds, the one place it becomes an id array"
  - "deriveSharedClientId — a pure TypeScript mirror of 0004_clients.sql's derivation, proven to agree with the live SQL function"
  - "SearchOptions.clientScope, required in TypeScript and thrown on at run time before any network call"
  - "listChunkHeadingPaths scoped to the same client set, returning headingPath + clientId + clientName"
  - "RetrievedChunk.clientId / RetrievedChunk.clientName, non-optional"
  - "rag-boundary SURFACE 6 — an optional scope declaration is a test failure anywhere under lib/, app/, components/"
affects: [06-05, 06-08, 06-09, 06-11]

tech-stack:
  added: []
  patterns:
    - "A required scope is encoded as a discriminated union, never as an optional id: 'no client selected' must be a value the compiler forces the call site to construct"
    - "Enforcement in three layers — tsc for .ts call sites, a throw for .mjs call sites, a zero-occurrence boundary surface so the first two cannot be disarmed by an optional re-declaration"
    - "A second read that renders customer-visible data is scoped by an explicit id-set intersection composed from the files that own each table, not by a PostgREST embed"

key-files:
  created:
    - lib/rag/retrieve/scope.ts
    - tests/scope.test.mjs
  modified:
    - lib/rag/retrieve/types.ts
    - lib/rag/retrieve/index.ts
    - lib/rag/store/chunks.ts
    - lib/rag/store/clients.ts
    - lib/rag/store/documents.ts
    - lib/rag/index.ts
    - app/api/chat/route.ts
    - app/api/search/route.ts
    - scripts/eval-retrieval.mjs
    - scripts/eval-refusal-signals.mjs
    - tests/rag-boundary.test.mjs

key-decisions:
  - "06-03's provisional all-clients-for-the-tenant lookup is DELETED, not layered on — searches are now genuinely scoped rather than structurally capable of being scoped"
  - "deriveSharedClientId is a synchronous TypeScript mirror of the SQL function rather than a round trip, because the shared id is now needed on the hot path of every search; the drift risk is retired by a unit test derived from first principles AND a live agreement check on the default tenant"
  - "listDocumentIdsForClients and listClientNames live in documents.ts and clients.ts, not inside chunks.ts, honouring this repo's one-file-per-table rule; chunks.ts composes them"
  - "A retrieved row the scoped second read cannot confirm ownership for is DROPPED and logged loudly, not rendered — fail closed in the one phase whose purpose is that no such passage reaches a customer"
  - "clientScope is optional on the WIRE for exactly one plan (06-05 makes it required), because no caller sends it until 06-08 and every document is currently on the shared sentinel, so the interim selects identical rows"

patterns-established:
  - "A zero-occurrence boundary surface with no allow-list needs its anti-vacuity proof built from known-bad AND known-good fixture strings, because there is no file that may legitimately match to point at (the SURFACE 4 model does not transfer)"

requirements-completed: [SCOPE-05, SCOPE-06, SCOPE-13]

duration: ~75min
completed: 2026-09-15
---

# Phase 06 Plan 04: Required Client Scope Summary

**The retrieval scope became a required discriminated union enforced three ways — `tsc` for the two `.ts` call sites, a pre-network throw for the three `.mjs` ones, and a zero-occurrence boundary surface that stops either from being disarmed — and the second, non-retrieval read that renders titles and quoted passages now reads the same client set and carries the owning client's name.**

## Performance

- **Duration:** ~75 min
- **Tasks:** 3/3
- **Files modified:** 13 (2 created, 11 modified)

## Accomplishments

- **06-03's provisional lookup is gone.** `lib/rag/retrieve/index.ts` no longer reads every client id the tenant has; `p_client_ids` now carries the caller's own resolved scope. Until this commit, `search_chunks_scoped` being live meant scoping was *possible*; it is now *enforced*. SCOPE-04's enforcement half and SCOPE-05 both close here.
- **Three-layer enforcement, each layer proven.** Deleting `clientScope` from `app/api/search/route.ts`'s call and running `tsc --noEmit` produces, verbatim:
  `app/api/search/route.ts(70,52): error TS2741: Property 'clientScope' is missing in type '{ query: string; topK: number; minSimilarity: number | undefined; documentIds: string[] | null; }' but required in type 'SearchOptions'.`
  A live call with the key omitted throws `RagError DATABASE` and logs `[SEARCH] no client scope undefined` **before** the tenant is resolved and before `embedQuery`. SURFACE 6 reports zero optional declarations across `lib/`, `app/`, `components/` with no allow-list.
- **SCOPE-06 and SCOPE-13 closed in the same read.** `listChunkHeadingPaths` now intersects its chunk ids with the document ids the scope admits and returns `{ headingPath, clientId, clientName }`. Verified live: three results for a Bulgarian question, each carrying `client=Общи документи на кантората`, top similarity **0.6341** — the same number Phase 3 measured on this lexically-overlapping question, so scoping changed *what may be searched*, not *how well it searches*.
- **The TS/SQL derivation drift risk is retired by measurement, not by argument.** `deriveSharedClientId(DEFAULT_TENANT_ID)` and `select public.shared_client_id(...)` both return `5ff03914-cb3d-6107-a614-112f7247934c` against the hosted project. The unit test derives the expected value from the migration's formula independently and pins `md5('')` so the derivation test cannot be self-referential.
- **`retrieval:verify` 6/6 live** against the hosted project after the change, including the tenant-isolation assertion and both index assertions.

## Task Commits

1. **Task 1: ClientScope and resolveScopeIds** — `735b195` (test, RED) and `f523725` (feat, GREEN)
2. **Task 2: clientScope required on searchChunks; all five call sites rewired** — `a80e463` (feat)
3. **Task 3: scoped second read, client name, boundary surface 6** — `6e9941a` (feat)

## Files Created/Modified

- `lib/rag/retrieve/scope.ts` *(new)* — `ClientScope`, `resolveScopeIds`, `deriveSharedClientId`. No `server-only` import, so a client component can `import type { ClientScope }`.
- `tests/scope.test.mjs` *(new)* — 10 tests; every throwing arm, the dedupe case, the derivation, and an md5 known-answer control.
- `lib/rag/retrieve/types.ts` — `SearchOptions.clientScope` required; `RetrievedChunk` gains non-optional `clientId`/`clientName`; the forward-looking comment on `tenantId` replaced with one stating why that field stays optional and this one cannot.
- `lib/rag/retrieve/index.ts` — the pre-network guard, `[SEARCH] scope`, the Pitfall-2 `under-return` warning, the real `p_client_ids`, the scope forwarded to the second read, and the scope-drift drop.
- `lib/rag/store/chunks.ts` — `ChunkHeadingInfo`; `listChunkHeadingPaths` rewritten with a required scope and an explicit id-set intersection; `CHUNK_HEADING_COLUMNS` gained `document_id` and stays a single unbroken literal.
- `lib/rag/store/documents.ts` — `listDocumentIdsForClients`.
- `lib/rag/store/clients.ts` — `listClientNames`.
- `lib/rag/index.ts` — re-exports for the above.
- `app/api/chat/route.ts`, `app/api/search/route.ts` — a `ClientScopeSchema` discriminated union on the body, passed through to `searchChunks`.
- `scripts/eval-retrieval.mjs` — `--client-scope` (default `shared`), validated, printed.
- `scripts/eval-refusal-signals.mjs` — one `CLIENT_SCOPE` constant feeding both call sites.
- `tests/rag-boundary.test.mjs` — SURFACE 6 and its fixture-based anti-vacuity proof; the header now says six surfaces.

## Decisions Made

- **`resolveScopeIds({ kind: 'client', clientId: X })` returns `[X, sharedId]`, ordered client-first.** SCOPE-03 / ROADMAP SC3: no selection in the product means "this client and nothing else", so a client selection always carries the firm-wide tier. Ordering is part of the contract so `[SEARCH] scope client 2` names what was chosen before what was implied. The degenerate case — the shared row selected *as* a client — dedupes to one id rather than logging a size that overstates the tiers searched.
- **`deriveSharedClientId` is synchronous and mirrors the SQL rather than calling it.** 06-02 deliberately made `lib/rag/store/clients.ts`'s `sharedClientId()` a round trip to avoid two sources of truth. That reasoning holds for a path already talking to the database; it does not survive being put in the latency budget of every single search. Both now exist, with different jobs, and the mirror's correctness is a test rather than a promise. The store's async version is untouched.
- **`documentIds` STAYS on `SearchOptions`, and this is not a missed decision.** D-01 supersedes the document dropdown in the **chat** surface, not the option itself: `scripts/eval-retrieval.mjs` uses `documentIds` for fixture-level scoping and `/search` is an operator-only debug page. What D-01 removes is `documentIds` from `app/api/chat/route.ts`'s `BodySchema` and from `ChatPanel`/`Composer`, in plans 06-05 and 06-08.
- **A retrieved row whose ownership the second read cannot confirm is dropped, not rendered.** Both reads use the same resolved id set in the same request, so this should never fire; it is logged with `console.error` for that reason. The alternative — rendering a passage with an invented or blank client — is the exact failure this phase exists to prevent.
- **Nothing was added to `eval-retrieval.mjs`'s config stamp.** Adding a field would make every committed baseline read as a different configuration. 06-11 is the plan that extends the fingerprint and re-baselines; doing half of that here would strand the identity comparison between two plans. The scope is *printed* instead.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 — Blocking] The plan's `sharedClientId(tenantId)` helper name collides with an existing export**

- **Found during:** Task 1, reading `lib/rag/index.ts` per the task's own `<read_first>`
- **Issue:** The plan says to "add a `sharedClientId(tenantId)` helper in the same file". `lib/rag/store/clients.ts` has exported an async `sharedClientId` since 06-02 and the barrel re-exports it; a second export of that name from `retrieve/scope.ts` through the same barrel is a duplicate-export compile error.
- **Fix:** Named the pure helper `deriveSharedClientId`. The plan's acceptance criteria name only `ClientScope` and `resolveScopeIds`, so nothing mechanical was weakened, and both functions now coexist with the docblock on each naming the other and saying which path it is for.
- **Files modified:** `lib/rag/retrieve/scope.ts`, `lib/rag/index.ts`
- **Committed in:** `f523725`

**2. [Rule 2 — Missing Critical] The plan's "live `select public.shared_client_id(...)` agreement" test cannot live in `npm run test`**

- **Found during:** Task 1, writing `tests/scope.test.mjs`
- **Issue:** `npm run test` runs offline and has no database credentials; a test that opens a Supabase connection would make the suite fail on any machine without `.env.local` and would couple a unit suite to a hosted service.
- **Fix:** Split the obligation in two. The committed unit test derives the expected uuid from the migration's formula independently and pins a published `md5('')` vector so the derivation test is not self-referential. The live agreement was then executed once, out of band, against the hosted project — both sides returned `5ff03914-cb3d-6107-a614-112f7247934c`, recorded above. **What is not covered:** nothing in CI will notice if `0004`'s formula is ever changed by a later migration; that would have to be caught by `tests/schema.test.sql`, and it is not asserted there today. Logged to `deferred-items.md`.
- **Files modified:** `tests/scope.test.mjs`
- **Committed in:** `735b195`

**3. [Rule 2 — Missing Critical] `clientScope` had to be optional on the WIRE for one plan**

- **Found during:** Task 2, rewiring the two route call sites
- **Issue:** The plan says to "pass the parsed value through and let 06-05 tighten it" and forbids hardcoding a scope in a route. But nothing sends the field until 06-08's picker, so making it required in zod would 400 every chat and search request for the rest of the phase — breaking the live product mid-phase.
- **Fix:** A `ClientScopeSchema` discriminated union parsed from the body, `.optional()`, with the call site passing `clientScope ?? { kind: 'shared' }`. The request's own value always wins; the fallback is behaviour-identical today because 06-02 backfilled every document onto the shared sentinel and no tenant has a second client. Both routes carry a docblock naming 06-05 as the plan that deletes the fallback.
- **Files modified:** `app/api/chat/route.ts`, `app/api/search/route.ts`
- **Committed in:** `a80e463`

**4. [Rule 3 — Blocking] The plan's "SCOPE-06 closes in this one file" conflicts with the repo's one-file-per-table rule**

- **Found during:** Task 3, reading `lib/rag/store/documents.ts` per the task's own `<read_first>`
- **Issue:** The explicit id-set intersection the plan mandates needs a read of `documents` (and, for SCOPE-13, of `clients`). `documents.ts`'s first line of docblock is "Every read and write of `documents` lives in this file", and the same rule is stated in `chunks.ts` and `clients.ts`.
- **Fix:** `listDocumentIdsForClients` went into `documents.ts` and `listClientNames` into `clients.ts`; `listChunkHeadingPaths` composes both. Every acceptance criterion naming `chunks.ts` is still met literally. The convention wins because it is what makes the tenant filter un-forgettable, which is the same property this plan is extending to the client filter.
- **Files modified:** `lib/rag/store/documents.ts`, `lib/rag/store/clients.ts`, `lib/rag/store/chunks.ts`
- **Committed in:** `6e9941a`

**5. [Rule 1 — Bug] Thirteenth occurrence of prescribed-prose-defeats-its-own-grep**

- **Found during:** Task 1, first full `npm run test`
- **Issue:** `scope.ts`'s `resolveScopeIds` docblock named the retrieval function literally, which `tests/rag-boundary.test.mjs` SURFACE 2 forbids for any file outside the committed inventory. The boundary test failed naming the new file.
- **Fix:** Reworded to "the retrieval function's `allowed_docs` CTE" and added a sentence saying *why* it is not named. Meaning preserved; the allow-list was NOT widened and the grep was not weakened. This is the same defect 06-03 hit in the same directory.
- **Files modified:** `lib/rag/retrieve/scope.ts`
- **Committed in:** `f523725`

### Self-inflicted and repaired, recorded because it nearly shipped

**`npx prettier --write` with no config reformatted nine files into a style this repo does not use.** The project has no `.prettierrc` and does not list `prettier` as a dependency — its style (single quotes, 100 columns) is hand-maintained, and prettier's defaults are double quotes at 80. The rewrite was caught immediately by `git diff --stat` showing changes in files this plan does not touch. Repaired by re-running with `--single-quote --print-width 100`, which restored `lib/rag/index.ts` and `app/api/search/route.ts` to byte-identical, `git checkout --` on `app/api/chat/route.ts`, and three hand reverts of incidental rewraps in `chunks.ts`, `clients.ts` and `retrieve/index.ts`. Final `git diff --stat` contains only this plan's own changes. **Do not run a formatter over this repository without pinning those two options.**

---

**Total deviations:** 5 auto-fixed (2 blocking, 2 missing-critical, 1 bug). None expands scope; four are consequences of the plan meeting a convention or an export that already existed, and the fifth is this project's most reliable defect recurring.
**Impact on plan:** Every acceptance criterion in all three tasks is met as written.

## Verification

| Check | Result |
|---|---|
| `npm run test` (tsc --noEmit + 271 tests) | **0 fail**, 266 pass, 5 skipped |
| `grep -rnE "clientId\?:\|clientScope\?:" lib/ app/ components/` | **nothing** |
| `npm run retrieval:verify` (hosted project) | **6/6** |
| Omitting `clientScope` in a `.ts` call site | **TS2741**, text quoted above |
| Omitting it at run time | `RagError DATABASE`, thrown before `resolveTenantId` |
| TS vs SQL shared-client derivation, live | **AGREE** — `5ff03914-…934c` |
| Live scoped search, shared scope | 3 results, each `clientName = Общи документи на кантората`, top sim `0.6341` |
| Live search, client scope | `[SEARCH] scope client 2` — the client plus the shared tier |

## Issues Encountered

- **The worktree branch was 119 commits behind `master`** and did not contain Phase 5, Phase 6 or the 06-04 plan itself. It had no unique commits, so it was fast-forwarded to `master` before any work started.
- **The GSD state tooling wrote to the MAIN checkout, not this worktree.** `state advance-plan`, `state update-progress`, `state add-decision`, `requirements mark-complete` and `gsd-tools commit` all resolved the project root to `C:/Users/User/Desktop/Cognexa` rather than the worktree, so their edits — and one commit, **`b65aa0b`** on `master` — landed outside this branch. Symptom that exposed it: `roadmap update-plan-progress 06` kept reporting `summary_count: 3` while four summaries were on disk here, and `git status` showed no change to `.planning/STATE.md`. Repaired by copying the tooling's output into the worktree, hand-fixing the ROADMAP row (which the tool never rewrote at all), committing, then merging `master` and resolving `REQUIREMENTS.md` to this branch's annotated version. **Worth knowing before the next worktree-based execution: these commands are not worktree-aware.**
- **`retrieval:verify` and the live probe needed `.env.local`,** which is git-ignored and exists only in the main checkout. It was copied into the worktree for the duration of the two live runs and **deleted immediately afterwards**; `git status` is clean and no secret entered the index.

## Known Stubs

None. No hardcoded empty value, placeholder string or unwired data source was introduced. The one deliberately-interim construct — `clientScope ?? { kind: 'shared' }` in both routes — is documented at both call sites, named in Deviation 3, behaviour-identical to the state before this plan, and assigned to 06-05.

## What This Plan Did NOT Do

- **The UI sends no scope yet.** 06-08 adds the picker; until then every request takes the shared-tier fallback. Scoping is *enforced* end to end in code, but the product has exactly one selectable tier to enforce it on.
- **No isolation test exists yet.** The claim "a chunk owned by client B is absent under a scope of client A" is true by construction (one SQL predicate, one id-set intersection) and was not *measured* — the live probe could not measure it, because no tenant currently has a second client. **06-09 owns that measurement and it is the evidence this plan's central claim rests on.**
- **No eval was re-run.** `--client-scope` exists and defaults to `shared`; 06-11 owns the scoping-delta measurement and the re-baselining.
- **`tests/schema.test.sql` does not assert `shared_client_id()`'s formula.** See Deviation 2 — the TS mirror is tested, the SQL side is not pinned against change. Logged to `deferred-items.md`.

## Next Phase Readiness

- 06-05 can make `clientScope` required on the wire and add the tenant-ownership check on `clientId`; both routes are shaped for it and both name it in a comment.
- 06-08 can build the picker against a union that already exists and is already re-exported from the barrel for client components.
- 06-09's isolation test has everything it needs: `clientId`/`clientName` on every `RetrievedChunk`, and its assertion 5 (the name a chip shows agrees with the predicate that admitted the chunk) is named in `listChunkHeadingPaths`'s docblock as the thing that keeps the two reads honest.

## Self-Check: PASSED

All 14 claimed files exist on disk. All four task commits present in `git log`
(`735b195`, `f523725`, `a80e463`, `6e9941a`). Working tree clean at completion.

---
*Phase: 06-per-client-document-scoping*
*Completed: 2026-09-15*

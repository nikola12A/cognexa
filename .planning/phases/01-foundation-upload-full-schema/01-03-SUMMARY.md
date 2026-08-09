---
phase: 01-foundation-upload-full-schema
plan: 03
subsystem: api
tags: [upload, supabase-storage, signed-url, multi-tenancy, zod, next-route-handlers, node-test]

# Dependency graph
requires:
  - "01-01: lib/rag/config.ts (STORAGE_BUCKET, MAX_UPLOAD_BYTES, ALLOWED_MIME_TYPES, ALLOWED_TYPE_LABEL)"
  - "01-01: lib/rag/errors.ts (RagError, toHttpStatus) and lib/rag/tenant.ts (getTenantId)"
  - "01-01: the middleware password gate, which covers /api/* with no per-route code"
  - "01-02: documents table, documents_tenant_hash_idx, the private 'documents' bucket"
  - "01-02: ragClient() typed as createClient<Database> and the DocumentRow aliases"
provides:
  - "lib/rag/store/paths.ts — slugifyFilename, buildStoragePath, validateUploadRequest (pure, 10 unit tests)"
  - "lib/rag/store/documents.ts — the only reader/writer of the documents table, every query tenant-filtered"
  - "lib/rag/store/storage.ts — the only caller of supabase.storage in the repository"
  - "POST /api/documents/upload-url — validates, dedupes, inserts the row, mints the signed upload URL"
  - "GET /api/documents — the tenant's DocumentSummary list, newest first, force-dynamic"
  - "DELETE /api/documents/{id} — Storage object first, then the row"
  - "scripts/smoke-upload.mjs (npm run smoke) — 10-check end-to-end proof of the whole server flow"
  - "tests/ts-resolve.mjs — extensionless-.ts resolver that lets node --test import application source"
  - "DocumentSummary type — the contract 01-04's UI renders"
affects: [01-04 documents UI, phase-02 extraction, phase-04 chat citations, milestone-2 storage RLS]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Pure/impure split inside lib/rag/store/: paths.ts has no I/O and no server-only, so it is unit-testable with zero setup; documents.ts and storage.ts start with import 'server-only'"
    - "No function in the store layer accepts a tenant argument — each resolves getTenantId() internally, so a call site cannot pass the wrong tenant or forget it"
    - "select('*') is banned in the store layer; two named column-list constants replace it, and they must stay single string literals or supabase-js loses row-type inference"
    - "Every route handler ends with the same RagError -> toHttpStatus catch; unrecognised errors return a generic 500 and the raw failure stays on the server"
    - "NOT_FOUND is returned identically for an absent row and another tenant's row — a distinguishable 403 would confirm the id exists"
    - "The upload route rolls back its own documents row if signing fails, because the content_hash index would otherwise 409 that same file forever"

key-files:
  created:
    - "lib/rag/store/paths.ts"
    - "lib/rag/store/documents.ts"
    - "lib/rag/store/storage.ts"
    - "app/api/documents/route.ts"
    - "app/api/documents/upload-url/route.ts"
    - "app/api/documents/[id]/route.ts"
    - "scripts/smoke-upload.mjs"
    - "tests/paths.test.mjs"
    - "tests/ts-resolve.mjs"
  modified:
    - "lib/rag/index.ts"
    - "lib/rag/types.ts"
    - "package.json"

key-decisions:
  - "slugifyFilename falls back to the stem 'document' unless the slug retains an ASCII letter — the plan's own worked example ('Ценоразпис 2026.pdf' -> 'document.pdf') is unreachable with a bare emptiness check, which would yield '2026.pdf'"
  - "Added tests/ts-resolve.mjs rather than rewriting application imports: node --experimental-strip-types does no extension guessing, so `import '../config'` inside a .ts file is ERR_MODULE_NOT_FOUND under node --test"
  - "DOCUMENT_COLUMNS must be one unbroken string literal — a `+`-concatenated column list degrades to `string` and supabase-js falls back to GenericStringError instead of the row type"
  - "createSignedUpload does not pass SIGNED_UPLOAD_TTL_SECONDS: Supabase's createSignedUploadUrl has no TTL parameter and fixes the window at two hours"
  - "The raw PUT to the signed URL works — the plan's uploadToSignedUrl fallback was implemented but never taken"

patterns-established:
  - "Storage/DB confinement is a checkable property: `grep -rn '.storage.from(' lib/ app/` matches only lib/rag/store/storage.ts, and `grep -rn formData app/api/documents/` is empty"
  - "The smoke script authenticates through the real password gate and asserts the internal columns (storage_path, tenant_id) are absent from the list payload"
  - "Smoke payloads carry a random tail so re-running the script is not itself a duplicate upload"

requirements-completed: [DOC-01, DOC-04, DOC-05, DOC-06, DOC-07]

# Metrics
duration: ~25min
completed: 2026-08-09
---

# Phase 01 Plan 03: Document Upload API and Store Layer Summary

**A 6 MB file completes the whole upload lifecycle — signed URL, browser-direct PUT, listing, duplicate rejection, delete — without a single byte reaching a Next.js route handler, and every `documents` query carries an explicit `tenant_id` filter.**

## Performance

- **Duration:** ~25 min
- **Tasks:** 3
- **Commits:** 3 task commits + 1 docs commit
- **Files:** 12 (9 created, 3 modified)

## Accomplishments

- **DOC-01 is proven at 6 MB, not asserted.** `npm run smoke` builds a 6 MB buffer — 33% over Vercel's non-configurable 4.5 MB request-body cap — and PUTs it straight to Supabase Storage using the signed URL the route minted. The route handler saw a ~200-byte JSON descriptor. `grep -rn "formData" app/api/documents/` returns nothing, and that grep is the standing structural guard.
- **DOC-07 holds exactly.** The stored path was `00000000-0000-0000-0000-000000000001/590ac15f-…/document.pdf`. Segment 1 is the tenant uuid, which is what makes Milestone 2's `(storage.foldername(name))[1] = <tenant>::text` Storage policy writable without migrating a single object.
- **DOC-06 messages name the limit that was hit**, verbatim from the server: `File is 23.8 MB. The maximum upload size is 20 MB.` and `Files of type "image/png" are not supported. Allowed types: PDF, DOCX, TXT, Markdown.` Neither `20`, `20971520`, nor any mime string is inlined — all come from `lib/rag/config.ts`.
- **DOC-05 works off the partial unique index**, not an application race: `findByContentHash` probes `documents_tenant_hash_idx`, and `createDocument` still maps a `23505` to `RagError('DUPLICATE')` so a concurrent double-submit cannot slip through.
- **DOC-04 order is enforced and verified negatively as well as positively.** The smoke script lists the Storage prefix with the service-role key *before* the delete (proving there was an object to lose), deletes, lists again (gone), confirms the row is gone from `GET /api/documents`, and confirms a re-delete 404s.
- **Tenancy is structural, not conventional.** No function in `lib/rag/store/documents.ts` accepts a tenant argument; each resolves `getTenantId()` itself. There is no RLS until Milestone 2, so this filter is the entire boundary — making it un-forgettable at the call site was the point.
- **`lib/rag/store/paths.ts` is genuinely unit-tested** against the real application source (not a re-declaration, as 01-01's gate tests had to be), via a 30-line resolver hook. `npm test` now runs `tsc --noEmit` plus 17 tests.

## Task Commits

1. **Task 1: Pure path + validation helpers (DOC-06, DOC-07)** — `9d63fa6` (feat)
2. **Task 2: `documents.ts` and `storage.ts` — the only DB and Storage callers** — `6d07519` (feat)
3. **Task 3: The three API routes and an end-to-end smoke script** — `428baa7` (feat)

## Verification Performed

| Check | Command | Result |
|---|---|---|
| Unit tests + typecheck | `npm test` | ✅ 17 pass, 0 fail |
| Typecheck | `npx tsc --noEmit` | ✅ exit 0 |
| Production build | `npm run build` | ✅ exit 0; all three new routes listed as `ƒ` dynamic |
| **End-to-end, live server + hosted Supabase** | `npm run smoke` | ✅ **10/10 checks** |
| No file body in a route handler (DOC-01) | `grep -rn "formData" app/api/documents/` | ✅ 0 matches |
| Storage I/O confined | `grep -rn "\.storage\.from(" lib/ app/` | ✅ only `lib/rag/store/storage.ts` (2 lines) |
| No `select('*')` in the store | `grep -c "select('\*')" lib/rag/store/documents.ts` | ✅ 0 |
| Routes never reach into the store | `grep -rn "from '@/lib/rag/store" app/` | ✅ 0 matches |
| `server-only` on line 1 | `head -1` of documents.ts / storage.ts | ✅ both |
| Delete ordering | `[id]/route.ts` line 22 `removeObject`, line 25 `deleteDocumentRow` | ✅ correct order |

Smoke output, in full:

```
PASS  b) login — cognexa_session captured
PASS  c) build payload — 6.0 MB, sha256 d09f3d04caed…
PASS  d) POST /api/documents/upload-url — 200, documentId 590ac15f-…
PASS  g) DOC-07 storage path shape — 00000000-…-000000000001/590ac15f-…/document.pdf
PASS  e) direct-to-Storage upload — 6.0 MB via raw PUT to signedUrl
PASS  f) GET /api/documents — listed newest-first with status "uploaded"
PASS  h) DOC-05 duplicate — 409 naming content_hash and the existing document
PASS  i) DOC-06 bad type — 400 naming the allowed types
PASS  j) DOC-06 oversized — 400 naming the 20 MB limit
PASS  k) DOC-04 delete — object gone, row gone, re-delete 404s
```

## The one MEDIUM-confidence mechanic, resolved

The plan flagged the direct `PUT` to `signedUrl` as uncertain and required recording which form worked.

**The raw `PUT` works.** `fetch(signedUrl, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: buffer })` returned 2xx on the first attempt against the hosted project with `@supabase/supabase-js@2.112.2`. The `uploadToSignedUrl(path, token, body)` fallback is implemented in the smoke script and reports which path it took, but it was never exercised. **Plan 01-04's browser upload can use a plain `fetch` `PUT`** — no Supabase client needed in the browser.

## Deviations from Plan

### 1. [Rule 1 - Bug] The plan's `slugifyFilename` cannot produce its own worked example

- **Found during:** Task 1
- **Issue:** The plan requires `slugifyFilename('Ценоразпис 2026.pdf')` to return `'document.pdf'`, and the smoke script's DOC-07 regex hard-codes `document\.pdf` for that same filename. But the plan's sketch falls back to `'document'` only when the stem is **empty** — and `'Ценоразпис 2026'` does not strip to empty. The Cyrillic run collapses to `-`, the digits survive, and the result is `2026.pdf`. Two of the plan's own assertions would have failed against its own code.
- **Fix:** The fallback triggers unless the slug retains at least one ASCII letter (`/[a-z]/.test(stem)`). A stem of stray digits or separators carries no human hint, and uniqueness already comes from `{tenant_id}/{document_id}/`, so there is nothing to lose.
- **Files modified:** `lib/rag/store/paths.ts`
- **Verification:** unit test `slugifyFilename: a fully Cyrillic name falls back to the "document" stem`, plus smoke check (g) against the live path.
- **Commit:** `9d63fa6`

### 2. [Rule 3 - Blocking] `node --experimental-strip-types` does no extension guessing

- **Found during:** Task 1
- **Issue:** The plan's test script (`node --experimental-strip-types --test tests/*.test.mjs`) cannot import `lib/rag/store/paths.ts`, because that file imports `'../config'` extensionless and Node's ESM resolver throws `ERR_MODULE_NOT_FOUND`. Reproduced in isolation on Node v24.14.0. The two escapes were both bad: rewrite every application import to carry a `.ts` extension (contorting the source for the test runner, and requiring `allowImportingTsExtensions`), or re-declare the helpers inside the test — which is exactly the compromise 01-01's `gate.test.mjs` had to make and which tests nothing real.
- **Fix:** `tests/ts-resolve.mjs`, 30 lines using `node:module`'s `registerHooks`, retries a failed relative resolution with `.ts` / `.tsx` / `/index.ts`. Loaded with `--import`. The application source stays bundler-idiomatic and the test imports the real module.
- **Cost:** none — no dependency, test-only file, never bundled.
- **Note on the acceptance criterion:** the script still contains the literal `--experimental-strip-types --test tests/*.test.mjs`; `--import ./tests/ts-resolve.mjs` is placed before it.
- **Files modified:** `tests/ts-resolve.mjs` (new), `package.json`
- **Commit:** `9d63fa6`

### 3. [Rule 3 - Blocking] A concatenated column list destroys supabase-js row typing

- **Found during:** Task 2
- **Issue:** `DOCUMENT_COLUMNS` was first written as three `+`-joined string literals for readability. `tsc` then produced `Type 'GenericStringError' is not assignable to …` on both `findByContentHash` and `getDocument`: supabase-js parses the select string **as a literal type** to derive the row shape, and concatenation widens it to `string`, at which point the client's error branch wins the union.
- **Fix:** collapsed to a single literal with a `// prettier-ignore` and a comment explaining why it must never be re-wrapped.
- **Files modified:** `lib/rag/store/documents.ts`
- **Verification:** `npx tsc --noEmit` exit 0.
- **Commit:** `6d07519`

### 4. [Rule 2 - Missing Critical] `DocumentSummary` did not exist

- **Found during:** Task 2
- **Issue:** The plan's `<interfaces>` block names `DocumentSummary` as the `GET /api/documents` contract and as `listDocuments`'s return type, but no such type existed in `lib/rag/types.ts` and the plan did not create one. 01-04's UI is written against it.
- **Fix:** Added `DocumentSummary` to `lib/rag/types.ts` as an explicit camelCase projection — a strict subset that structurally cannot carry `storage_path`, `content_hash` or `tenant_id` to a browser — and exported it from `lib/rag/index.ts`. The smoke script asserts those three keys are absent from the response.
- **Files modified:** `lib/rag/types.ts`, `lib/rag/index.ts`, `lib/rag/store/documents.ts`
- **Commit:** `6d07519`

### 5. [Rule 2 - Missing Critical] `getDocument` must not distinguish "absent" from "another tenant's"

- **Found during:** Task 2
- **Issue:** The plan says `getDocument` throws `NOT_FOUND`. With the service-role key there is no RLS, so the only difference between the two cases is the `tenant_id` filter — and returning a distinguishable status for a cross-tenant id would confirm that id exists.
- **Fix:** Both cases return the identical `RagError('NOT_FOUND', 'Document not found.')`. Commented as deliberate so it is not "helpfully" split later.
- **Commit:** `6d07519`

### 6. [Deviation - Criterion partially satisfied] The `.eq('tenant_id')` count grep

- **Criterion:** "`grep -c \"eq('tenant_id'\"` returns a count equal to the number of `.from('documents')` occurrences."
- **Reality:** the counts are both 5, but not for the intended reason. There are **four** tenant-filtered queries (`findByContentHash`, `listDocuments`, `getDocument`, `deleteDocumentRow`) plus **one** `INSERT`, which cannot chain `.eq` — it *sets* `tenant_id` in its payload instead. The fifth `eq('tenant_id'` match is the module docblock. The criterion is not satisfiable as literally written for any file containing an insert.
- **The underlying property does hold:** every read, update and delete is tenant-filtered, and the single write sets `tenant_id` from `getTenantId()`. Stated here rather than claimed as a clean pass.

### 7. [Note] `SIGNED_UPLOAD_TTL_SECONDS` is documentation, not a parameter

- Supabase's `createSignedUploadUrl(path)` accepts no TTL and fixes the window at two hours. The constant (also two hours) now documents that window for callers rather than configuring it; `storage.ts` says so at the call site. Changing the constant will not change Supabase's behaviour — worth knowing before someone tunes it in Phase 2.

---

**Total deviations:** 5 auto-fixed (2 blocking, 2 missing-critical, 1 bug) + 2 documented notes
**Impact:** Deviation 1 is a real defect in the plan — implemented literally, two of the plan's own acceptance assertions would have failed. Deviations 2 and 3 are toolchain reality. Nothing was descoped; no dependency was added.

## Known Stubs

None in this plan's surface. Every route is wired to real Postgres and real Storage and was exercised end to end against the hosted project.

Carried forward, unchanged and on schedule:
- `app/page.tsx` still redirects to `/documents`, which plan **01-04** creates. `GET /api/documents` now returns real data for that page to render.
- `0001_init.sql` has still never been replayed from zero (no Docker) — see 01-02. Unaffected by this plan; the live schema it targets is the one the smoke test just exercised.

## Issues Encountered

- **Node's type stripping and bundler-style imports are incompatible by default.** Resolved once, centrally, in `tests/ts-resolve.mjs`; every future `lib/` unit test inherits the fix.
- **supabase-js's select-string type inference is brittle to string concatenation.** The failure mode is confusing (`GenericStringError` where a row was expected) rather than "your column list is not a literal", so the constant now carries a warning comment.
- **The dev server had to run for the smoke test.** Started in the background, ran `npm run smoke` twice (once after a comment-only edit to keep the DOC-01 grep clean), then terminated the listener on port 3000 by PID. Port confirmed free afterwards.

## Next Phase Readiness

**Ready for 01-04 (documents UI):**
- The three routes match the plan's `<interfaces>` contract exactly, including the 409 body carrying `documentId`.
- `DocumentSummary` is importable as `import type { DocumentSummary } from '@/lib/rag'` — a type-only import, fully erased, so the `server-only` modules are not pulled into the client bundle.
- The browser must compute `contentHash` as a lowercase-hex sha256 of the **raw file bytes** (`crypto.subtle.digest('SHA-256', arrayBuffer)`); the route rejects anything that is not 64 hex chars.
- **Upload with a plain `fetch` `PUT` to `signedUrl`** with the file's `content-type`. Verified at 6 MB. No Supabase client is needed client-side.
- `GET /api/documents` is `force-dynamic`, so polling for the `uploaded -> processing -> ready` transition will not be served from a cache.

**Ready for Phase 2 (extraction):**
- `getDocument(id)` returns the full row including `storage_bucket` / `storage_path`, which is what the processing route needs to download the object.
- Phase 2 should add its `maxDuration` to the processing route only — the three routes here deliberately have none.
- Any new Storage call belongs in `lib/rag/store/storage.ts`; the confinement grep is part of this plan's verification and should stay green.

**Blockers:** none.

## Self-Check: PASSED

All 9 created files verified present on disk; all 3 modified files verified changed. All 3 task commits verified in `git log`: `9d63fa6`, `6d07519`, `428baa7`. `npx tsc --noEmit` exit 0, `npm run build` exit 0, `npm test` 17/17, `npm run smoke` 10/10 against the live hosted Supabase project.

---
*Phase: 01-foundation-upload-full-schema*
*Completed: 2026-08-09*

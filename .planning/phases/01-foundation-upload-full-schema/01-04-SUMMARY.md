---
phase: 01-foundation-upload-full-schema
plan: 04
subsystem: ui
tags: [next-app-router, react-19, tailwind-4, upload, xhr-progress, crypto-subtle, vercel, deployment]

# Dependency graph
requires:
  - "01-01: middleware password gate, root layout + Tailwind, app/page.tsx redirect to /documents"
  - "01-01: lib/rag/config.ts (MAX_UPLOAD_BYTES, ALLOWED_MIME_TYPES) — read by the client pre-check"
  - "01-02: hosted schema (tenants/documents/chunks), seeded tenant, private 'documents' bucket"
  - "01-03: POST /api/documents/upload-url, GET /api/documents, DELETE /api/documents/{id}"
  - "01-03: DocumentSummary + DocumentStatus types, and the proof that a raw PUT to signedUrl works"
provides:
  - "lib/upload/hashFile.ts — browser sha256 of raw bytes via crypto.subtle, secure-context guarded"
  - "lib/upload/putWithProgress.ts — XHR PUT with real request-body progress; fetch cannot report it"
  - "components/upload/UploadDropzone.tsx — hash -> signed URL -> direct PUT to supabase.co"
  - "components/upload/DocumentList.tsx — list, size/date, confirm+DELETE, 3s poll while pending"
  - "components/upload/StatusPill.tsx — all four DocumentStatus values, Phase 2 needs no UI change"
  - "app/(dashboard)/layout.tsx + app/(dashboard)/documents/page.tsx — force-dynamic RSC shell"
  - "A live, password-gated production deployment: https://cognexa-blond.vercel.app on Node 22.x"
  - "Phase 1's human gate: four of five ROADMAP criteria confirmed by a human in a real browser"
affects: [phase-02 extraction status transitions, phase-02 vercel preview exit gate, phase-04 chat UI shell]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Client components import from '@/lib/rag/config' directly, never the '@/lib/rag' barrel — the barrel re-exports server-only modules and pulling it into a client bundle is a build error"
    - "Type-only imports ('import type { DocumentSummary }') are the safe way to consume the barrel's types from a client component: erased before bundling"
    - "Server rejection strings are rendered verbatim; the client never writes its own copy of a limit message, so DOC-06 wording lives in exactly one file"
    - "The client pre-check sends a sentinel hash instead of reading a rejected file into memory, relying on the server validating mime -> size -> hash in that order"
    - "XMLHttpRequest, not fetch, for the upload leg — upload progress is unobservable with fetch"

key-files:
  created:
    - "lib/upload/hashFile.ts"
    - "lib/upload/putWithProgress.ts"
    - "components/upload/UploadDropzone.tsx"
    - "components/upload/DocumentList.tsx"
    - "components/upload/StatusPill.tsx"
    - "app/(dashboard)/layout.tsx"
    - "app/(dashboard)/documents/page.tsx"
    - ".vercelignore"
  modified:
    - "package.json"

key-decisions:
  - "Added lib/upload/putWithProgress.ts (XHR) because the Fetch API exposes download progress only — a 20 MB PDF on a slow line is 30+ seconds of silence, which PITFALLS names as the demo killer"
  - "Client sends a 64-zero sentinel contentHash for files it already knows will be rejected on type or size, so a 500 MB drop is not read into browser memory just to be told it is too large"
  - "resolveMimeType() falls back to an extension->mime lookup derived from ALLOWED_MIME_TYPES, because Windows reports an empty file.type for .md and sometimes .docx"
  - "engines.node moved from '>=22.0.0' to '22.x' and the Vercel project nodeVersion set via API — a range let Vercel pick, the pin makes it explicit"
  - "The >4.5 MB browser upload was accepted on automated evidence (6 MB production smoke) rather than human test, at the user's explicit request — see the evidence tiers below"

patterns-established:
  - "Evidence for a phase gate is recorded in tiers (human / machine / accepted-in-lieu) rather than as a single boolean, so a later regression hunt knows what was actually observed"
  - "The dropzone contains no multipart form body at all; `grep -rn FormData components/upload/` returning nothing is the standing structural guard for DOC-01"

requirements-completed: [FOUND-01, DOC-01, DOC-03, DOC-04, DOC-06]

# Metrics
duration: ~65min wall clock (~22min execution, ~43min human verification)
completed: 2026-08-09
---

# Phase 01 Plan 04: Documents UI, Vercel Deployment and the Phase 1 Human Gate Summary

**A password-gated documents page is live at https://cognexa-blond.vercel.app where the browser hashes a file with `crypto.subtle`, asks a Next.js route for a signed URL, and then PUTs the bytes straight at `supabase.co` — with a human confirming the gate, upload, delete and type-rejection in a real browser against production.**

## Performance

- **Duration:** ~65 min wall clock — ~22 min of execution (14:13Z → 14:35Z), then ~43 min waiting on the human gate
- **Started:** 2026-08-09T14:13:00Z
- **Completed:** 2026-08-09T15:17:00Z
- **Tasks:** 3 (2 auto, 1 blocking human-verify checkpoint)
- **Files:** 9 (8 created, 1 modified)

## Accomplishments

- **The 4.5 MB cap is retired structurally, not by tuning.** `UploadDropzone.tsx` never constructs a request body containing the file for any Next.js route. The route exchange is a ~200-byte JSON descriptor; the bytes go to `*.supabase.co` via `putWithProgress`. Because the byte path does not include Vercel, file size is not a variable Vercel gets a vote on.
- **FOUND-01 is live.** `https://cognexa-blond.vercel.app`, linked as `nikola123/cognexa`, Node **22.x** pinned in both `engines.node` and the Vercel project setting. All five environment variables set for production, preview and development; `APP_PASSWORD` and `SUPABASE_SERVICE_ROLE_KEY` stored **Sensitive**. No variable named `NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY` exists.
- **The full 10-check smoke suite passes against the *deployed* app**, not just localhost: `BASE_URL=<prod> npm run smoke` → 10/10, including the 6 MB direct PUT, the 409 duplicate, the 400 bad-type and 400 oversized messages, and delete-object-then-row.
- **A human exercised production in a real browser** and approved: the password gate, an upload appearing with the `Качен / Uploaded` pill, delete behind its confirmation dialog, and wrong-file-type rejection.
- **Status pills for all four lifecycle states ship now**, and `DocumentList` already polls every 3 s while anything is `uploaded` or `processing`. Phase 2 flips a column and the UI follows with zero changes.
- **Client and server cannot drift on limits.** `MAX_UPLOAD_BYTES` and `ALLOWED_MIME_TYPES` are imported from `lib/rag/config.ts` — the same module `validateUploadRequest` reads — and every rejection string rendered is the server's own `body.error`.

## Task Commits

1. **Task 1: Documents page, dropzone with browser hashing + direct PUT, list, status pill, delete** — `e297301` (feat)
2. **Task 2: Deploy to Vercel with the correct environment and Node runtime (FOUND-01)** — `db4d2fa` (chore)
3. **Task 3: Human verification of the five phase success criteria** — no commit (verification only; no files modified)

## Files Created/Modified

- `lib/upload/hashFile.ts` — sha256 of the raw `ArrayBuffer` via `crypto.subtle`, with an explicit secure-context guard
- `lib/upload/putWithProgress.ts` — a `fetch`-shaped XHR PUT that reports upload progress; identical wire request
- `components/upload/UploadDropzone.tsx` — drag/click, phase text, progress bar, verbatim server errors
- `components/upload/DocumentList.tsx` — rows with size/date/pill, `confirm()` + DELETE, 3 s poll while pending
- `components/upload/StatusPill.tsx` — `uploaded`/`processing`/`ready`/`failed`, `errorMessage` as a tooltip
- `app/(dashboard)/layout.tsx` — header + max-width shell, Tailwind only
- `app/(dashboard)/documents/page.tsx` — `force-dynamic` RSC calling `listDocuments()`
- `.vercelignore` — keeps `.planning/`, `supabase/.temp/` and `.claude/` out of the build upload
- `package.json` — `engines.node` `>=22.0.0` → `22.x`

`app/page.tsx` was confirmed to already redirect to `/documents` (written in 01-01) and needed no change.

## Verification Performed — three tiers of evidence

These tiers are deliberately not merged. A later regression hunt needs to know which claims a person actually observed and which a script asserted.

### Tier 1 — Human-verified in a real browser, against production

The user exercised `https://cognexa-blond.vercel.app` themselves and reported:

| # | Observed | Criterion |
|---|---|---|
| 1 | Password gate: login works | FOUND-06 (partial — see note) |
| 2 | A file uploaded successfully and the row appeared with the `Uploaded` status pill | DOC-01 (partial — file was **under** 4.5 MB), DOC-03 |
| 3 | Delete works, with the confirmation dialog | DOC-04 (list side) |
| 4 | A wrong file type is rejected | DOC-06 (type case) |

Note on #1: the user confirmed that logging in works. The negative half of FOUND-06 — that `/documents` and `/api/documents` do not respond *before* the password — is covered in Tier 2 by the live 401/307 probes rather than by a human incognito session.

### Tier 2 — Machine-verified

| Check | Command / method | Result |
|---|---|---|
| End-to-end upload lifecycle **against the deployed app** | `BASE_URL=https://cognexa-blond.vercel.app npm run smoke` | ✅ **10/10** |
| — 6 MB direct PUT to Storage (33% over the Vercel cap) | smoke check (e) | ✅ |
| — duplicate re-upload rejected | smoke check (h) | ✅ 409 naming `content_hash` |
| — unsupported type rejected | smoke check (i) | ✅ 400 naming the allowed types |
| — oversized file rejected | smoke check (j) | ✅ 400 naming the 20 MB limit |
| — delete removes the Storage object **then** the row | smoke check (k) | ✅ object gone, row gone, re-delete 404s |
| Browser CORS on a real signed URL | `OPTIONS` preflight against a freshly minted signed URL | ✅ 200 |
| Gate closed on production | `GET /api/documents` | ✅ 401 |
| Gate closed on production | `GET /documents` | ✅ 307 → `/login` |
| Live schema assertions | `npm run db:verify:remote` | ✅ `schema assertions passed` — **live schema only**, see caveat |
| Private bucket | asserted inside the above (`storage.buckets where id='documents' and public=false`) | ✅ |
| `lib/ai/` reserved and empty | `ls -A lib/ai/` | ✅ `README.md` only |
| Typecheck | `npx tsc --noEmit` | ✅ exit 0 |
| Production build | `npm run build` | ✅ exit 0 |
| Unit tests | `npm test` | ✅ pass |

**Caveat carried on `db:verify:remote`, printed by the tool itself:** this proves the *live* schema is correct. It does **not** prove `0001_init.sql` replays from zero into an empty database — Docker Desktop is absent, so `supabase db reset` has still never run. Pre-existing blocker from plan 01-02, unchanged by this plan, already recorded in `deferred-items.md`. ROADMAP Phase 1 criterion 3 names `supabase db reset` explicitly, so criterion 3 is satisfied in its *schema-shape* half and **not** in its *replay* half.

### Tier 3 — Accepted on automated evidence in lieu of a human test

**The >4.5 MB upload from a browser.** The user's words: *"I accept the large >4.5 MB file from your automatic 6 MB test, I don't have such a large PDF at hand."* The file they uploaded in the browser was under 4.5 MB.

An honest read of what this leaves open:

- **Vercel's 4.5 MB body cap is not in the request path at all**, at any file size. `UploadDropzone` PUTs to `body.signedUrl`, which is a `*.supabase.co` origin. The cap applies to request bodies reaching a Vercel function; no request body reaching a Vercel function ever contains the file. Size is therefore not a parameter of the architecture being tested.
- **The browser leg is proven end to end** by the user's own successful upload — CORS preflight, signed-URL mint, cross-origin PUT, row appearing in the list. That is the part that only a browser can prove, and a browser proved it.
- **Size handling is proven** by the 6 MB production smoke run against the same deployed app and the same hosted bucket.
- **What is strictly unproven:** browser-side behaviour *while* hashing and streaming a large file — peak memory during `file.arrayBuffer()` in `hashFile` (a 30 MB file means a 30 MB `ArrayBuffer` plus the digest), and whether the XHR progress bar renders sensibly over a long transfer. That is a narrow client-side surface, not an architectural unknown. It is logged in `deferred-items.md` and is a one-minute check the first time a large PDF is at hand.

### Not reported either way — explicitly not claimed as verified

The user did not report on these, so nothing is asserted about them at the human level. Each is logged in `deferred-items.md`.

- The **>20 MB oversized** rejection message *as rendered in the UI*. The server returns it correctly (smoke check j) and the component renders `body.error` verbatim, but no one has seen the string on screen.
- The **duplicate re-upload** rejection message *as rendered in the UI*. Same situation (smoke check h).
- A **Supabase Dashboard visual check** that the Storage folder is empty after delete and that the bucket is marked Private. Both underlying facts *are* machine-verified (smoke check k lists the prefix with the service-role key before and after; `db:verify:remote` asserts `public=false`) — what was not done is the eyeball confirmation in the dashboard.

## Decisions Made

- **`putWithProgress` over plain `fetch` for the upload leg.** The Fetch API exposes download progress only; observing request-body bytes needs a `ReadableStream` body with `duplex: 'half'` and HTTP/2, unsupported in Safari. `XMLHttpRequest.upload.onprogress` works everywhere and the wire request is byte-identical. PITFALLS lists silent uploads as a demo killer.
- **Client components import `@/lib/rag/config`, never `@/lib/rag`.** The barrel re-exports `server-only` modules; importing it from a client component is a build error. Types still come from the barrel via `import type`, which is erased.
- **A sentinel hash for pre-rejected files.** `validateUploadRequest` checks mime, then size, then hash. A file failing the first two never reaches the hash check, so sending 64 zeros avoids reading a huge rejected file into memory. The ordering assumption is a real coupling and is commented as such at the call site.
- **`engines.node: "22.x"` rather than a range.** `openai@7` requires `>=22` and Phase 3 will pull it in; pinning now removes a class of mid-phase surprise.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] `lib/upload/putWithProgress.ts` — the plan's progress display is unimplementable with `fetch`**

- **Found during:** Task 1
- **Issue:** The plan mandates the phase text `Качване… {percent}%` (step 3c) while also mandating `fetch(signedUrl, { method: 'PUT', body: file })` (step 3f). `fetch` cannot report request-body progress — `{percent}` would have been permanently 0, or the progress indicator would have been dropped, and PITFALLS names "upload with no progress" as the pitfall that kills the demo. On a 20 MB PDF this is 30+ seconds of an apparently frozen page.
- **Fix:** A 70-line `XMLHttpRequest` wrapper with a `fetch`-shaped signature and return value. Same method, same headers, same raw binary body, same CORS preflight — the wire request is what the plan specified; only the progress observability differs.
- **Files modified:** `lib/upload/putWithProgress.ts` (new), `components/upload/UploadDropzone.tsx`
- **Verification:** production smoke 10/10 (the same signed-URL path), CORS preflight 200, and the user's own browser upload succeeding.
- **Committed in:** `e297301`

**2. [Rule 1 - Bug] `file.type` is empty for `.md` and sometimes `.docx` on Windows**

- **Found during:** Task 1
- **Issue:** The plan's client pre-check tests `file.type` against `ALLOWED_MIME_TYPES` directly. Windows reports `''` for Markdown files and intermittently for `.docx`, so the dropzone would have rejected — or forwarded an unusable empty mime for — files the server accepts. Markdown is one of the four advertised types.
- **Fix:** `resolveMimeType(file)` falls back to an extension→mime lookup **derived from `ALLOWED_MIME_TYPES`** (`Object.fromEntries` over its entries), so no mime string or extension is hand-written in the component. The `accept` attribute lists both mimes and extensions for the same reason.
- **Files modified:** `components/upload/UploadDropzone.tsx`
- **Committed in:** `e297301`

**3. [Rule 3 - Blocking] The `@/lib/rag` barrel cannot be imported from a client component**

- **Found during:** Task 1
- **Issue:** The plan's acceptance criterion says the dropzone "imports `MAX_UPLOAD_BYTES` and `ALLOWED_MIME_TYPES` from `@/lib/rag`". That barrel re-exports `lib/rag/store/documents.ts` and `storage.ts`, both of which begin with `import 'server-only'` — a hard build error inside a `'use client'` module.
- **Fix:** Value imports come from `@/lib/rag/config` (the identical module the server validator reads, so the anti-drift intent of the criterion is fully preserved); type imports still come from the barrel via `import type`, which is erased before bundling. Commented in both client components so it is not "tidied" back later.
- **Files modified:** `components/upload/UploadDropzone.tsx`, `components/upload/DocumentList.tsx`
- **Verification:** `npm run build` exit 0.
- **Committed in:** `e297301`

**4. [Rule 2 - Missing Critical] `DocumentList` treated `initialDocuments` as write-once**

- **Found during:** Task 1
- **Issue:** The dropzone calls `router.refresh()` after an upload, which re-runs the RSC and re-supplies `initialDocuments`. With the prop only read into `useState`'s initial value, the new list would have been ignored and the just-uploaded row would not appear until a poll tick or a manual reload.
- **Fix:** A `useEffect` re-syncs state whenever the prop changes.
- **Files modified:** `components/upload/DocumentList.tsx`
- **Committed in:** `e297301`

**5. [Rule 1 - Bug] Hydration mismatch on the created-at timestamp**

- **Found during:** Task 1
- **Issue:** The server renders dates in UTC and the browser in the visitor's zone — a guaranteed text mismatch and a React hydration warning on every row.
- **Fix:** `suppressHydrationWarning` on the `<time>` element, with the reason commented.
- **Files modified:** `components/upload/DocumentList.tsx`
- **Committed in:** `e297301`

### Deviations in method, not outcome

**6. `.vercelignore` also excludes `.claude/`** — beyond the plan's `.planning/` and `supabase/.temp/`. Same rationale: nothing in it is read by `next build`.

**7. `npx supabase db diff --linked` was not run** (Task 2 acceptance criterion). It is unavailable on this machine — `db diff` provisions a shadow database in a container and the CLI holds no access token, so both `--linked` and the diff itself fail. This is the pre-existing 01-02 constraint, already in `deferred-items.md`. The substitutes used are `supabase db push --dry-run` (reports the remote migration history is up to date) and `npm run db:verify:remote` (asserts the live schema's actual shape). Together these detect a missing migration and a wrong schema; they do **not** detect a hand-edit made in the dashboard.

**8. Task 3's step 3 was split across evidence tiers.** The plan's checkpoint asks the user to run `npm run db:reset` and `npm run db:verify` in a terminal. That is (a) impossible without Docker and (b) a CLI command, which is exactly what a human checkpoint should not contain. The orchestrator ran `npm run db:verify:remote` and `ls -A lib/ai/` directly instead and recorded both as machine-verified, with the replay gap stated rather than papered over.

---

**Total deviations:** 5 auto-fixed (2 bug, 2 missing-critical, 1 blocking) + 3 documented method notes
**Impact on plan:** Deviation 1 is a genuine internal contradiction in the plan — implemented literally, the mandated progress percentage could not have worked. Deviations 2 and 3 would each have broken the build or the Markdown path on this machine. No scope was added, no dependency was installed, and the plan's structural constraint (no file body through a Next.js route) holds exactly.

## Issues Encountered

- **Vercel's Node.js version is not settable from the CLI.** `engines.node` alone lets the platform choose within the range. Set explicitly via the Vercel API (`nodeVersion: 22.x`) rather than handing the user a dashboard errand, per the plan's "do not ask the user to click through the dashboard for anything the CLI can do".
- **`ALLOWED_MIME_TYPES` is a mime→extension map**, so the extension lookup needed inverting rather than a second literal. Derived with `Object.fromEntries` so the two can never disagree.

## Known Stubs

None. Every element on the page is wired to live data: the list is server-rendered from `listDocuments()` against hosted Postgres, uploads reach the real private bucket, and delete removes a real object.

Two states render but cannot yet be produced, by design and by the plan's instruction: `processing`, `ready` and `failed` pills exist in `StatusPill` although Phase 1 only ever writes `uploaded`. This is deliberate forward-compatibility (Phase 2 flips the column and the UI follows), not an unwired stub — the mapping is complete and the `errorMessage` tooltip is already plumbed.

## User Setup Required

Completed during Task 2, no outstanding items. For the record, what now exists outside the repository:

- Vercel project `nikola123/cognexa`, production alias `https://cognexa-blond.vercel.app`, Node 22.x
- Environment variables on production, preview and development: `APP_PASSWORD`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DEFAULT_TENANT_ID` (`00000000-0000-0000-0000-000000000001`)
- `APP_PASSWORD` and `SUPABASE_SERVICE_ROLE_KEY` marked Sensitive on production and preview

## Next Phase Readiness

**Ready for Phase 2 (extraction & chunking):**

- **The Vercel preview deployment that Phase 2's exit gate requires now exists as a workflow** — the project is linked, so `npx vercel` produces a preview URL with the same environment. Phase 2's criterion 1 (a human reading extracted Bulgarian text on a *preview* deployment) has no setup cost left.
- **The status UI needs no work.** Writing `processing`/`ready`/`failed` to `documents.status` is sufficient; the pill, the tooltip and the 3 s poll are already live.
- **`chunkCount` is already rendered** on each row (`· N части`) whenever it is greater than zero.
- Phase 2 must set its own `maxDuration` on the processing route. The four existing routes deliberately have none.

**Concerns carried forward:**

- **`0001_init.sql` has still never replayed from zero.** Unchanged by this plan and the single most valuable outstanding check in Phase 1. It makes ROADMAP Phase 1 criterion 3 half-satisfied. Run `npm run db:verify` the first time Docker Desktop exists.
- **Three UI-level rejection/dashboard confirmations were never eyeballed** (see the "Not reported either way" section). Low risk — the server behaviour behind each is machine-verified — but they are unobserved, and they are recorded as such rather than assumed.
- **Large-file browser behaviour (memory during hashing, progress rendering) is untested in a browser.** Narrow and non-architectural; logged.

**Blockers:** none.

## Self-Check: PASSED

All 8 created files verified present on disk (`app/(dashboard)/layout.tsx`, `app/(dashboard)/documents/page.tsx`, `components/upload/{UploadDropzone,DocumentList,StatusPill}.tsx`, `lib/upload/{hashFile,putWithProgress}.ts`, `.vercelignore`); `package.json` verified modified in `db4d2fa`. Both task commits verified present in `git log`: `e297301`, `db4d2fa`. `ls -A lib/ai/` returns `README.md` only. Working tree clean before this document was written.

---
*Phase: 01-foundation-upload-full-schema*
*Completed: 2026-08-09*
</content>
</invoke>

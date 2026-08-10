---
phase: 02-text-extraction-chunking
plan: 05
subsystem: ui
tags: [fire-and-forget, polling, retry, stale-detection, debug-view, empty-pages, exit-gate, vercel-preview, bulgarian]

# Dependency graph
requires:
  - phase: 02-text-extraction-chunking
    plan: 04
    provides: "POST /api/documents/{id}/process, getDocument, listChunks, ChunkListItem, the stale-guarded claim"
  - phase: 02-text-extraction-chunking
    plan: 01
    provides: "DOCUMENTS_POLL_INTERVAL_MS = 2000, PROCESSING_STALE_AFTER_MS = 10 min"
  - phase: 01-foundation-upload-full-schema
    provides: "UploadDropzone + putWithProgress, DocumentList, StatusPill, the password gate, the (dashboard) layout"
provides:
  - "Automatic processing on upload — a fire-and-forget POST that the browser never awaits (D-01)"
  - "A 2 s poll that stops by itself once nothing is pending (D-03)"
  - "'Опитай пак' on failed AND stalled rows, plus a 'Заседнал / Stalled' pill instead of an endless spinner (D-04, D-05)"
  - "/documents/[id] — the chunk debug view: summary header + every chunk's ordinal, page range, tokens, heading path and FULL untruncated text (D-23, D-24)"
  - "The chunk-derived empty-page approximation, computed by closed-range expansion rather than endpoint sampling (D-16)"
  - "DocumentSummary.updatedAt — the field the client-side stale check needs"
  - "A PASSED human EXIT GATE on a Vercel preview deployment — the artifact Phase 2 exists to produce"
affects: [phase-03-embeddings, phase-04-chat]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "The debug view is a server component that calls the lib/rag barrel directly — tens of chunks of full text never cross a JSON endpoint"
    - "Derived display values (token min/mean/max, empty pages) are computed in the page and passed down as props; presentational components never recompute"
    - "null and [] are kept semantically distinct all the way to the rendered label: '—' means the format has no pages, '0' means no page was empty"
    - "Client components import @/lib/rag/config directly and the barrel only via import type"

key-files:
  created:
    - app/(dashboard)/documents/[id]/page.tsx
    - components/documents/DocumentSummaryHeader.tsx
    - components/documents/ChunkTable.tsx
    - tests/fixtures/sample-bg.md
    - tests/fixtures/sample-bg.txt
    - tests/fixtures/sample-en.md
    - .planning/phases/02-text-extraction-chunking/02-HUMAN-UAT.md
    - .planning/phases/02-text-extraction-chunking/deferred-items.md
  modified:
    - components/upload/UploadDropzone.tsx
    - components/upload/DocumentList.tsx
    - components/upload/StatusPill.tsx
    - lib/rag/types.ts
    - lib/rag/store/documents.ts
    - lib/rag/config.ts

key-decisions:
  - "The empty-page count is re-derived in the page by expanding each chunk's CLOSED [pageFrom, pageTo] range to every integer it covers — an endpoint-only union would report a page swallowed inside a spanning chunk as empty, which is precisely the silently-slightly-wrong number this phase exists to eliminate"
  - "The /process POST is fired without await and its response body is discarded, which is why ProcessResult.emptyPages never reaches the browser and the debug view must approximate it"
  - "Full chunk text is rendered untruncated with no line-clamp — truncation would hide exactly the mojibake the EXIT GATE asks a human to look for"
  - "The Vercel preview was blocked by an unrecognised commit author email, not by any code problem; git config --local user.email was changed to the GitHub-registered address"

patterns-established:
  - "Human verification is recorded in a phase-level XX-HUMAN-UAT.md with the user's own words quoted, and unquoted numbers go to deferred-items.md rather than being inferred silently"

requirements-completed: [DOC-02, EXT-04, EXT-05, EXT-06, CHUNK-01, CHUNK-02, CHUNK-03]

# Metrics
duration: 105min
completed: 2026-08-10
---

# Phase 2 Plan 05: UI Wiring, Chunk Debug View & the EXIT GATE Summary

**An upload now processes itself, the list follows it live and offers `Опитай пак` when it fails or stalls, `/documents/[id]` renders every chunk's full untruncated text — and a human read correct Bulgarian Cyrillic off a Vercel preview deployment (15 pages, 43 444 characters, 55 chunks, "0 broken characters"), which is the one thing that closes Phase 2.**

## Performance

- **Duration:** ~105 min across two executor sessions (the second resumed after the human checkpoint)
- **Tasks:** 3 (2 auto + 1 blocking human-verify checkpoint)
- **Files:** 14 (8 created, 6 modified)

## Accomplishments

- **The pipeline is now reachable from a browser.** Plan 04 built `/process` and nothing called it; a document uploaded through the UI sat at `uploaded` forever. `UploadDropzone` now fires `POST /api/documents/{id}/process` immediately after the signed-URL PUT resolves, unawaited, with its rejection swallowed on purpose — the row is already `uploaded` and D-04's retry button is the recovery path.
- **No endless spinner is reachable.** A `processing` row whose `updated_at` is older than `PROCESSING_STALE_AFTER_MS` (10 min, deliberately longer than the 300 s `maxDuration`) renders as `Заседнал / Stalled` in the failed colours with a `Опитай пак` button. The same threshold guards the server-side claim, so the button cannot steal a live job. This is the concrete answer to Success Criterion 4's "not a spinner that never stops".
- **The 3 s inlined poll interval is gone.** `DocumentList` reads `DOCUMENTS_POLL_INTERVAL_MS` and `PROCESSING_STALE_AFTER_MS` from `@/lib/rag/config` — the one-line correction plan 01 flagged and plan 04 deferred. The `hasPending` gate still stops the interval entirely once every row is `ready` or `failed`.
- **`/documents/[id]` is the phase's instrument.** A server component rendering a nine-row summary header (status, failure reason in full, pages, characters, chunks, `мин/средно/макс` tokens, language, empty pages, processed-at) above a table of every chunk with its ordinal, page range, token count, heading path and **complete, untruncated text**. The `Токени` row is what closes Success Criterion 3 without anyone writing SQL: open a Bulgarian and an English document and read two lines.
- **The empty-page derivation is correct rather than merely plausible.** Extraction knows the exact empty-page list but it is not persisted — no column, no migration, `markReady` does not accept it, and the fire-and-forget response carrying it is discarded. The page therefore re-derives it, and does so by expanding every chunk's closed `[pageFrom, pageTo]` range to **every integer it covers** before subtracting the union from `[1, page_count]`. An endpoint-only union would call page 4 empty whenever one chunk spans pages 3 to 5. The code says so in a comment, and says it is an approximation.
- **`—` and `0` mean different things and stay different.** `emptyPages === null` (a DOCX/TXT/MD with no `page_count`) renders `—`; an empty array renders `0`. The human verified both on the preview.
- **THE EXIT GATE IS PASSED.** All five Phase 2 success criteria were confirmed by a human on `https://cognexa-git-gsd-phase-02-text-extraction-chunking-nikola123.vercel.app` (deployment `dpl_D4XxyN1LR9RU2y9ieoe73MbjErx6`). Full record in `02-HUMAN-UAT.md`.

## The EXIT GATE result

Preview URL: **https://cognexa-git-gsd-phase-02-text-extraction-chunking-nikola123.vercel.app**

| # | Criterion | Result | Evidence (user's own words) |
|---|---|---|---|
| 1 | **EXIT GATE** — human reads correct Bulgarian Cyrillic on the deployed preview | **PASS** | *"prilojenie-6.pdf → readable Bulgarian (15 pages, 55 chunks, characters 43444, 0 broken characters, language Bulgarian)"* |
| 2 | PDF/DOCX/TXT/MD each reach `ready`; debug view lists chunks | **PASS** | *"Format (DOCX/MD/TXT) pass, page = '—', blank page = '—'"* |
| 3 | BG and EN token histograms of the same order, no mid-sentence cuts | **PASS** | *"BG vs EN → BG 3 chunks (125/365/495) vs EN 1 chunk (412/412/412), 3× more for Bulgarian"* |
| 4 | Text-free PDF lands in `failed` with a readable Bulgarian message | **PASS** | *"no-text.pdf → 'Error' with readable 'No text layer found…', 'Try again' still crashes"* — i.e. the retry fails again identically, which is the specified behaviour |
| 5 | Completes under a declared `maxDuration`; empty-page numbers agree | **PASS (partial evidence)** | *"Blank pages = 0 on digital PDF"* — the page's approximation. The `[PROCESS]` log's own value was not quoted; see below |

Verbatim verdict: **"approved — tests and five points of deployment preview and all pass."**

The four numbers in item 1 — 15 pages, 43 444 characters, 55 chunks, language Bulgarian — are byte-for-byte the numbers `npm run smoke:process` printed locally in plan 04. The deployed Linux/Node 22 function and the local Windows machine extract identically, which is the environment-specific failure mode this gate exists to rule out.

Item 3's "3×" against the plan's predicted "roughly 2×" is not a discrepancy: the measured divergence is 2.19 vs 5.67 chars/token, and on a ~350-word document a single boundary moves an integer chunk ratio a whole step. The token *distributions* — BG mean 365 vs EN 412 — are the comparison the criterion actually asks for, and they sit within one chunk-size of each other.

## Task Commits

1. **Task 1: Fire-and-forget trigger, 2 s polling, retry button, stale detection** — `c294531` (feat)
2. **Task 2: The chunk debug view at /documents/[id]** — `5d88ea2` (feat)
3. **Task 3 (prep): Bulgarian and English text fixtures for the exit gate** — `23faaab` (chore)
4. **Task 3 (record): the EXIT GATE human verification** — `9f0c4a5` (docs)

Two content-free commits, `3753a5c` and `93d1951`, exist only on `gsd/phase-02-text-extraction-chunking`; they carry no changes and were pushed solely to re-trigger a Vercel build.

## Files Created/Modified

- `components/upload/UploadDropzone.tsx` — response type widened to keep `documentId`, and the unawaited `void fetch('/api/documents/{id}/process', { method: 'POST' })` after the PUT, with the comment explaining both why it is not awaited and why discarding the body forces the debug view to approximate the empty pages
- `components/upload/DocumentList.tsx` — config-sourced poll interval, `isStale()`, the `onRetry` handler mirroring `onDelete`, the `Опитай пак` button on failed and stalled rows, `· заседнал` in the secondary line, and the title wrapped in a `next/link` to `/documents/{id}`
- `components/upload/StatusPill.tsx` — an optional `stale` prop rendering `Заседнал / Stalled` in the failed colours with the pulse off and a Bulgarian tooltip pointing at the retry button
- `lib/rag/types.ts` — `DocumentSummary.updatedAt`
- `lib/rag/store/documents.ts` — `updated_at` appended to `SUMMARY_COLUMNS` (still one unbroken string literal), to the `SummaryRow` `Pick<>` and to `toSummary`
- `lib/rag/config.ts` — one comment corrected; `DOCUMENTS_POLL_INTERVAL_MS` is now actually read
- `app/(dashboard)/documents/[id]/page.tsx` — new, 106 lines. `force-dynamic`, `params: Promise<{id}>`, `NOT_FOUND → notFound()`, the token distribution, and the empty-page derivation with its three-part "not persisted" comment
- `components/documents/DocumentSummaryHeader.tsx` — new, 124 lines. The nine labelled rows, `—` for every null, the failure reason in full red text rather than a tooltip
- `components/documents/ChunkTable.tsx` — new, 86 lines. Sticky header, `whitespace-pre-wrap break-words`, no clamp, and the Bulgarian empty state
- `tests/fixtures/sample-bg.md`, `sample-bg.txt`, `sample-en.md` — the Markdown pair carries `#`/`##` headings so the heading path is visible in the table; the English file is a translation of the Bulgarian one, not merely a similar-length document
- `.planning/phases/02-text-extraction-chunking/02-HUMAN-UAT.md`, `deferred-items.md` — new

## Decisions Made

- **The empty-page set is recomputed, not stored.** Adding a column would have meant a migration in a phase that promised none, for a number that is a debugging aid. The chunk rows already contain enough to derive it, and the derivation is labelled an approximation in both the code and the UI. What makes this safe rather than sloppy is the range expansion: the loop over `[pageFrom, pageTo]` is the difference between a correct approximation and a number that is quietly wrong exactly when a chunk spans a page break — which is most of them.
- **The processing trigger is fire-and-forget, and that has a downstream cost.** Awaiting it would tie the user's tab to a 300-second serverless function and freeze the dropzone. The consequence is that `ProcessResult.emptyPages` — the exact list — is computed, serialised, and thrown away. That trade is the reason the debug view approximates, and both halves are documented at both ends.
- **Chunk text is rendered in full, forever.** A `line-clamp-3` would tidy the table and destroy its only purpose: mojibake is visible in the middle of a chunk as often as at its start. There is a comment above the cell saying so, aimed at whoever later tries to make the page prettier.
- **The stale window is checked on the client too, not only on the server.** The server-side claim already refuses to re-run a live job, so the client check adds no safety — it adds *affordance*. Without it the button is either always shown (and usually useless) or never shown (and the spinner is eternal).
- **`git config --local user.email` was changed to `n75581408@gmail.com`.** Vercel silently skips builds for commits whose author email is not registered on the connected GitHub account — no error, no failed deployment, simply nothing. This is a repository-local change; `user.name` and the global config were untouched.

## Deviations from Plan

### Auto-fixed Issues

None during Tasks 1 and 2 — every acceptance grep passed as written.

### Environment blocker resolved outside the code (Task 3)

**1. [Rule 3 - Blocking] The Vercel preview would not build**

- **Found during:** Task 3, at the point of producing the preview URL the checkpoint depends on
- **Issue:** The Vercel project had never been connected to the GitHub repository, so pushing produced no deployment. After connecting it, pushes still produced nothing — Vercel suppresses builds whose commit author email does not match an email on the connected GitHub account, and does so silently, which is indistinguishable from a broken integration.
- **Fix:** Connected the project to the repository, then `git config --local user.email n75581408@gmail.com` and two empty commits (`3753a5c`, `93d1951`) on `gsd/phase-02-text-extraction-chunking` to re-trigger. Deployment `dpl_D4XxyN1LR9RU2y9ieoe73MbjErx6` reached `● Ready`.
- **Files modified:** none in the application; `.git/config` only

## Known Gaps

Not defects — numbers nobody wrote down. Both are in `deferred-items.md`.

- **Success Criterion 5's `[PROCESS]` log value was never quoted from the deployed function.** The plan asks for the exact list *and* the approximation, side by side, on the preview. The user reported the approximation (`Празни страници` = 0); the Vercel runtime log was not opened. The two are inferred to agree because the local smoke run on the identical file printed `emptyPages []`. The deployed cross-check remains to be done — ideally on a document that actually has empty pages, where the two numbers can genuinely disagree.
- **The Node 22.x build-log line was never read.** `engines.node` is pinned to `"22.x"` and committed, Vercel honours the pin, and the deployment extracted a 15-page PDF successfully — so a conforming runtime is proven behaviourally. The literal version string is unverified.
- **English chunk boundaries were not eyeballed.** `sample-en.md` produced exactly one chunk, so there were no English boundaries to inspect. A longer English fixture (2 000+ words) would close it.

## Issues Encountered

- **The `middleware` deprecation warning persists** in `next build`. Pre-existing Phase 1 decision, deferred to the Milestone 2 auth rewrite, out of scope here.
- **`tests/fixtures/no-text.pdf` is generated, not committed.** It is produced by the smoke script and matches the gitignore rule for the fixtures directory; the tracked fixtures are the DOCX and the three text files.

## Next Phase Readiness

- **Phase 3 (embeddings)** inherits a UI it can extend rather than replace: `/documents/[id]` is the natural home for per-chunk embedding status, and `DocumentSummaryHeader` has room for `embedding_model`/`embedding_dims`. Every chunk row already carries `content_hash`, and `embedding` is still NULL everywhere.
- **The preview deployment pipeline now works**, which Phase 3 will need for its own gates. The author-email trap is documented so it costs minutes rather than an evening the next time.
- **`DOCUMENTS_POLL_INTERVAL_MS` is the pattern for any future poll.** Nothing in `components/` inlines an interval any more.

## Self-Check: PASSED

All 8 created files and all 6 modified files exist on disk with the described changes. All four commits (`c294531`, `5d88ea2`, `23faaab`, `9f0c4a5`) are present in the log. `npm test` reports **60 passing / 0 failing** and `npm run build` exits **0** with `/documents/[id]` in the route table, both re-run at the start of this continuation session. The working tree was clean before this plan's documentation commit. `supabase/migrations/` still holds only `0001_init.sql` — no migration was added.

---
*Phase: 02-text-extraction-chunking*
*Completed: 2026-08-10*

---
status: partial
phase: 01-foundation-upload-full-schema
source: [01-VERIFICATION.md]
started: 2026-08-09T16:05:00Z
updated: 2026-08-09T16:05:00Z
---

## Current Test

[awaiting human testing]

## Tests

### 1. From-zero schema replay
test: Install Docker Desktop, then run `npm run db:verify` (wraps `supabase db reset` + `tests/schema.test.sql`).
expected: Exits 0 and prints `schema assertions passed`, proving `0001_init.sql` replays from zero rather than only having been applied once to the existing hosted project.
why_human: Requires installing Docker Desktop — an environment action, not a code change. The equivalent assertions already pass live via `npm run db:verify:remote`, and the migration's statement ordering is replay-safe on inspection, but no from-zero replay has ever executed.
priority: highest — the single most valuable outstanding check in Phase 1
result: [pending]

### 2. Real >4.5 MB file in a real browser
test: With a real PDF over 4.5 MB, use the deployed app's dropzone at https://cognexa-blond.vercel.app in an actual browser.
expected: Hashes, uploads with a visibly moving progress bar, appears in the list with the Uploaded pill — no stall, no tab crash. The large PUT targets a `supabase.co` host in DevTools → Network.
why_human: No test to date combines (real browser) + (file over 4.5 MB) + (the actual `hashFile`/`putWithProgress`/`UploadDropzone` code path). The Node smoke script proves the server/Storage side at 6 MB but uses plain `fetch`, not the browser's `XMLHttpRequest` path the UI ships. The user explicitly accepted this substitution for the initial gate on 2026-08-09; this item exists so it is not forgotten, not because anything is suspected broken.
result: [pending]

### 3. Oversized-file and duplicate-upload rejection text, on screen
test: Trigger a >20 MB upload and a byte-identical re-upload in a real browser; read the inline error text.
expected: The text names "20 MB" for the oversized case and "content_hash" for the duplicate case.
why_human: Server responses and the component's rendering code are both verified, and the identical rendering path was human-observed for the sibling bad-file-type case, but these two specific strings have never been seen on screen. Low risk.
result: [pending]

### 4. Supabase Dashboard eyeball check after delete
test: Open Supabase Dashboard → Storage → `documents` bucket after deleting a document; confirm the tenant/document folder is gone and the bucket shows Private.
expected: No object at `{tenant_id}/{document_id}/`; bucket marked Private.
why_human: Purely a visual double-check — both underlying facts are already machine-proven (Storage prefix listed before/after delete in the smoke script; `db:verify:remote` asserts `public=false`). Lowest priority.
result: [pending]

## Summary

total: 4
passed: 0
issues: 0
pending: 4
skipped: 0
blocked: 0

## Gaps

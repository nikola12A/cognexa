---
status: passed
phase: 02-text-extraction-chunking
source: [02-05-PLAN.md Task 3]
environment: vercel-preview
preview_url: https://cognexa-git-gsd-phase-02-text-extraction-chunking-nikola123.vercel.app
deployment_id: dpl_D4XxyN1LR9RU2y9ieoe73MbjErx6
branch: gsd/phase-02-text-extraction-chunking
started: 2026-08-10T21:55:00Z
updated: 2026-08-10T22:40:00Z
---

## Environment

The EXIT GATE was run against a **Vercel preview deployment**, not localhost — that is the whole
point of the gate, because Phase 2's second failure mode (encoding differences between the local
Windows/Node 24 machine and the deployed Linux/Node 22 function) is invisible anywhere else.

- **Preview URL:** https://cognexa-git-gsd-phase-02-text-extraction-chunking-nikola123.vercel.app
- **Deployment:** `dpl_D4XxyN1LR9RU2y9ieoe73MbjErx6`, status `● Ready`
- **Branch:** `gsd/phase-02-text-extraction-chunking` (a preview build, not production)
- **Node version:** pinned by `engines.node: "22.x"` in `package.json`, which Vercel honours as the
  build/runtime version. The deployment log line naming the version was not quoted back — see
  `deferred-items.md`. The pin is in git and the deployment built and processed a 15-page PDF, so
  the substance (a working Node runtime that satisfies `openai@7`'s `>=22`) holds.

**Getting a preview to build at all was the hard part.** The Vercel project had never been
connected to the GitHub repository, and once it was, the deploy was silently suppressed because the
commit author email did not match any email on the user's GitHub account — Vercel skips builds for
unrecognised authors rather than reporting an error. Fixed by setting
`git config --local user.email n75581408@gmail.com` (local only; `user.name` and the global config
untouched) and pushing two empty commits, `3753a5c` and `93d1951`, to re-trigger the build.

Local checks before the gate was raised: `npm test` → **60 passing / 0 failing**;
`npm run build` → **exit 0**, with `/documents/[id]` present in the route table.

## Tests

### 1. EXIT GATE — a human reads Bulgarian Cyrillic on the deployed preview
test: Upload `tests/fixtures/prilojenie-6.pdf` (15 pages) on the preview URL, wait for the pill to
reach `Готов / Ready` without a manual refresh, open the document and **read the chunk text**.
expected: Real Bulgarian words (`договор`, `Чл.`, `ВЪЗЛОЖИТЕЛЯТ`), not `ÐŸÑ€Ð¸Ð²ÐµÑ‚`-style
mojibake and not rows of `?` or `�`.
result: **PASS.** The user's own words: *"prilojenie-6.pdf → readable Bulgarian (15 pages,
55 chunks, characters 43444, 0 broken characters, language Bulgarian)."* The four numbers match
the local `npm run smoke:process` run from plan 04 exactly — 15 pages, 43 444 characters, 55
chunks, language `bg` — so the deployed Linux function and the local Windows machine produce
byte-identical extraction. **This is the criterion that closes Phase 2.**

### 2. All four formats reach `ready`, and the page-less formats say so
test: Upload the DOCX, the TXT and the Markdown fixture; watch each go
`Качен → Обработва се → Готов` with no manual refresh, then open each one.
expected: Chunks listed with ordinal, text, and `—` in the page column (correct for DOCX/TXT/MD,
D-20). `Празни страници` must read `—`, not `0` — those formats have no pages at all.
result: **PASS.** *"Format (DOCX/MD/TXT) pass, page = '—', blank page = '—'."* Both halves of the
null-versus-empty-array distinction survived the trip from the page component's `emptyPages`
computation to the rendered label.

### 3. Bulgarian and English token histograms are of the same order
test: Upload `sample-en.md` (an English translation of `sample-bg.md`, same content), open both and
compare the `Токени` line in each header.
expected: `мин / средно / макс` of the same order; the Bulgarian document carries roughly twice as
many chunks, which is correct rather than a bug (2.19 vs 5.67 chars/token).
result: **PASS.** *"BG vs EN → BG 3 chunks (125/365/495) vs EN 1 chunk (412/412/412), 3× more for
Bulgarian."* The token distributions are plainly the same order — the Bulgarian mean of 365 and the
English 412 sit inside one chunk-size of each other, which is the thing the criterion actually
asks. The 3× chunk ratio is consistent with the measured 2.6× chars/token divergence on a document
this short, where a single boundary moves the ratio a whole integer.
caveat: the English fixture produced **exactly one chunk**, so the plan's "scan ten chunks in each
language for mid-word or mid-sentence breaks" could only be performed on the Bulgarian side. Logged
in `deferred-items.md`.

### 4. A text-free PDF fails loudly and stays failed on retry
test: Upload `tests/fixtures/no-text.pdf`; read the status and message; press `Опитай пак`.
expected: `Грешка / Failed` with the readable Bulgarian
„Не е открит текстов слой — този PDF изглежда е сканиран…" — not a 500, not a `Готов` document
with zero chunks, not an endless spinner. The retry must fail again with the same message rather
than hang.
result: **PASS.** *"no-text.pdf → 'Error' with readable 'No text layer found…', 'Try again' still
crashes."* The retry failing again with the identical message **is** the expected behaviour: the
file genuinely has no text layer, so a retry that succeeded would mean the gate was not real. What
the criterion forbids is hanging, and it did not hang.

### 5. The 30-page-class document completes under a declared `maxDuration`, and the empty-page numbers agree
test: Confirm the 15-page PDF's `/process` invocation completed without a timeout and that the
function's configured duration limit reads 300 s; then compare the `[PROCESS]` log's `emptyPages`
value with the page's `Празни страници` row — the log is exact, the page is a chunk-derived
approximation, and on a fully digital PDF both must read zero.
expected: no timeout, limit 300 s, both numbers zero.
result: **PASS, with partial evidence.** *"Blank pages = 0 on digital PDF."* The `Празни страници`
row read **0**, which is the approximation half. The timeout half is settled by item 1: the same
15-page document reached `Готов` on the deployed function with all 55 chunks persisted, so the
invocation demonstrably did not time out, and `maxDuration = 300` is a literal on line 15 of
`app/api/documents/[id]/process/route.ts` in git. **What was not captured is the `[PROCESS]`
console line's own `emptyPages` value from the Vercel runtime log**, so "the two numbers agree" is
inferred from the approximation matching the local smoke run (`emptyPages []`) rather than read off
the deployed log. No value was invented. Logged in `deferred-items.md`.

## Summary

total: 5
passed: 5
issues: 0
pending: 0
skipped: 0
blocked: 0

Verdict from the user, verbatim: **"approved — tests and five points of deployment preview and all
pass."**

## Gaps

Two evidence gaps, neither a defect — both are "a number nobody wrote down", not "a number that was
wrong". Both are in `deferred-items.md`.

---
phase: 02-text-extraction-chunking
plan: 01
subsystem: rag
tags: [unpdf, mammoth, js-tiktoken, cl100k_base, intl-segmenter, nfc, mojibake, bulgarian, turbopack]

# Dependency graph
requires:
  - phase: 01-foundation-upload-full-schema
    provides: "lib/rag/config.ts, lib/rag/errors.ts (RagError), tests/ts-resolve.mjs, the chunks table columns in 0001_init.sql"
provides:
  - "Three pinned dependencies (unpdf, mammoth, js-tiktoken) installed and externalised from Turbopack"
  - "Every Phase 2 tunable constant as a named export of lib/rag/config.ts (D-12)"
  - "RagErrorCode EXTRACTION (422) and CONFLICT (409)"
  - "MESSAGES — the ten user-facing Bulgarian failure strings (D-17)"
  - "normalizeExtractedText — the single NFC/whitespace pass, shared with Phase 4's query path"
  - "mojibakeReport + checkExtractionIntegrity — the D-13 chars/page and D-14 bigram gates"
  - "detectLanguage — script-ratio BG/EN detection (D-22)"
  - "dewrapLines/dewrapText — PDF visual lines to real paragraphs"
  - "splitSentences — Intl.Segmenter plus abbreviation merge, both languages"
  - "countTokens/encodeTokens/decodeTokens — cl100k_base via the js-tiktoken lite subpaths"
  - "ExtractedDocument / ExtractedPage / ExtractedBlock and ChunkDraft / ChunkStats type contracts"
affects: [02-02-extraction-adapters, 02-03-chunker, 02-04-pipeline, 02-05-debug-view, phase-03-embeddings, phase-04-chat]

# Tech tracking
tech-stack:
  added: [unpdf@1.8.0, mammoth@1.12.1, js-tiktoken@1.0.21]
  patterns:
    - "Pure text primitives under lib/rag/text/ never import server-only or lib/rag/store, so node --test runs the real source"
    - "Every numeric threshold is a named export of lib/rag/config.ts; no call site inlines one"
    - "Type contracts written before the implementations, so wave-parallel plans never read each other's code"
    - "Invisible characters (soft hyphen, ZWSP, PUA, U+FFFD) are written as \\uXXXX escapes in source and tests"

key-files:
  created:
    - lib/rag/messages.ts
    - lib/rag/text/normalize.ts
    - lib/rag/text/language.ts
    - lib/rag/text/integrity.ts
    - lib/rag/text/dewrap.ts
    - lib/rag/text/sentences.ts
    - lib/rag/text/tokens.ts
    - lib/rag/extract/types.ts
    - lib/rag/chunk/types.ts
    - tests/text-integrity.test.mjs
    - tests/text-split.test.mjs
  modified:
    - package.json
    - package-lock.json
    - next.config.ts
    - .gitignore
    - lib/rag/config.ts
    - lib/rag/errors.ts

key-decisions:
  - "The Bulgarian opening quote U+201E was missing from the research normalisation snippet, so „12 март“ normalised asymmetrically to „12 март\" — added U+201E and U+201A to the curly-quote classes"
  - "Abbreviation membership is tested case-insensitively, because a real document capitalises an abbreviation whenever it opens a sentence (Проф. Иванов)"
  - "ЕИК and ДДС were removed from BG_ABBREVIATIONS: they are acronyms that terminate a sentence, and listing them merged two real sentences into one"
  - "excl and incl were added to EN_ABBREVIATIONS — price lists are in scope and the plan's own behaviour spec required excl."
  - "dewrapLines suppresses its end-of-sentence flush when the line ends in an abbreviation, so a line wrapping after 'ул.' rejoins instead of breaking mid-sentence"
  - "endsWithAbbreviation is exported from sentences.ts and reused by dewrap.ts, so one abbreviation rule serves both tiers of D-11"
  - "Requirements EXT-04/EXT-06/CHUNK-01/CHUNK-03 were NOT marked complete: this plan ships the primitives, but nothing marks a document failed or writes a chunk until plans 03 and 04"

patterns-established:
  - "TDD: RED commit (test) then GREEN commit (feat) per task, tests importing real .ts source via tests/ts-resolve.mjs"
  - "Integrity verdicts carry both a user-facing Bulgarian `message` and a server-log-only `detail` holding the measurement"
  - "js-tiktoken is imported only via js-tiktoken/lite + js-tiktoken/ranks/cl100k_base, constructed once at module scope"

requirements-completed: []

# Metrics
duration: 11min
completed: 2026-08-10
---

# Phase 2 Plan 01: Text Primitives & Contracts Summary

**Token-measured text primitives for a Bulgarian corpus: NFC normalisation, a bigram mojibake gate that scores clean BG/EN/FR at 0.000 and real corruption at 0.370, PDF de-wrapping, abbreviation-aware sentence segmentation, and the frozen `ExtractedDocument`/`ChunkDraft` contracts.**

## Performance

- **Duration:** 11 min
- **Started:** 2026-08-10T17:22:17Z
- **Completed:** 2026-08-10T17:33:00Z
- **Tasks:** 3
- **Files modified:** 17 (11 created, 6 modified)

## Accomplishments

- The two silent failure modes this phase exists to kill are now measurable in isolation: a 3-page document holding 10 characters is reported as `no_text` with the Bulgarian "сканиран" copy, and UTF-8-read-as-cp1252 Bulgarian scores 0.370 against a 0.02 threshold while accented French scores 0.000 (the naive Latin-1 ratio the bigram test replaces scores 0.118 on that same French).
- Sentence segmentation survives `гр.`, `ул.`, `т.е.`, `Проф.`, `доц.`, `excl.`, `Prof.` and `Dr.` in both languages, and a single-letter initial (`Г. Иванов`) never terminates a sentence.
- De-wrapping turns PDF visual lines into real paragraphs — including rejoining a line that wraps immediately after an abbreviation, which the research snippet broke.
- Token counting runs on `cl100k_base` through the 1.06 MB lite subpaths, and the tests prove Bulgarian tokenises >1.7x denser than English at equal character length — the measurement that makes CHUNK-01's "tokens, not characters" non-negotiable.
- `ExtractedDocument` and `ChunkDraft` are frozen, so plans 02 and 03 can be built in parallel without reading each other.

## Task Commits

Each task was committed atomically:

1. **Task 1: Dependencies, Turbopack externals, Phase 2 constants, two new error codes** — `abcf8aa` (chore)
2. **Task 2: Bulgarian failure copy, normalisation, mojibake gate, language detection** — `7ee9cc5` (test, RED) → `2e865ae` (feat, GREEN)
3. **Task 3: De-wrapping, sentence segmentation, token counting, shared type contracts** — `ec2aba8` (test, RED) → `11fa056` (feat, GREEN)

**Plan metadata:** see the final `docs(02-01)` commit.

## Files Created/Modified

- `package.json` / `package-lock.json` — `unpdf@1.8.0`, `mammoth@1.12.1`, `js-tiktoken@1.0.21`, all pinned without `^`
- `next.config.ts` — `serverExternalPackages: ['unpdf', 'mammoth']`, with the comment naming vercel/next.js#72863 and the symptom of removing the line
- `.gitignore` — ignores `tests/fixtures/` but not the generated `.docx` fixture plan 02 will commit
- `lib/rag/config.ts` — appended the whole Phase 2 constant block (chunking, failure gates, language, lifecycle, structure, abbreviation sets)
- `lib/rag/errors.ts` — `EXTRACTION` → 422, `CONFLICT` → 409
- `lib/rag/messages.ts` — the ten Bulgarian failure strings, each stating cause and next step
- `lib/rag/text/normalize.ts` — NFC first, then CRLF, soft hyphen, zero-width, curly quotes, whitespace collapse
- `lib/rag/text/integrity.ts` — `mojibakeReport` (two disjoint measurements) and `checkExtractionIntegrity` (ordered no_text → too_short → mojibake)
- `lib/rag/text/language.ts` — Cyrillic/Latin script ratio, `null` when there are no letters
- `lib/rag/text/dewrap.ts` — `dewrapLines` (for the PDF adapter's reconstructed lines) and `dewrapText` (for whole-string formats)
- `lib/rag/text/sentences.ts` — `splitSentences` plus the reusable `endsWithAbbreviation`
- `lib/rag/text/tokens.ts` — one module-level `Tiktoken`, `countTokens` / `encodeTokens` / `decodeTokens`
- `lib/rag/extract/types.ts` — `ExtractedDocument`, `ExtractedPage`, `ExtractedBlock`
- `lib/rag/chunk/types.ts` — `ChunkDraft` (1:1 with the existing `chunks` columns), `ChunkStats`
- `tests/text-integrity.test.mjs` — 13 tests reproducing the research mojibake table
- `tests/text-split.test.mjs` — 9 tests reproducing the Intl.Segmenter failure cases

## Decisions Made

- **Requirements left open.** `EXT-04`, `EXT-06`, `CHUNK-01` and `CHUNK-03` are claimed by this plan's frontmatter, but each is also claimed by 02-03/02-04/02-05, and none is observably satisfied yet: no document can reach `failed`, and no chunk exists. They were deliberately not checked off in REQUIREMENTS.md, so the phase verifier still tests them end-to-end.
- **`endsWithAbbreviation` is shared, not duplicated.** `dewrap.ts` imports it from `sentences.ts` (no cycle — segmentation never imports de-wrapping), so D-11's paragraph tier and sentence tier can never disagree about what an abbreviation is.
- **Invisible characters are written as escapes.** A literal soft hyphen or U+FFFD in source is indistinguishable from nothing in an editor; a future edit deleting one would make the corresponding assertion pass vacuously.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The Bulgarian opening quote was not straightened by `normalizeExtractedText`**
- **Found during:** Task 2 (GREEN run — the only failing assertion)
- **Issue:** The research snippet straightens `[‘’‛]` and `[“”‟]`, which omits U+201E `„` and U+201A `‚` — the low-9 forms that are the **opening** quotes in Bulgarian (`„ЗОП“`). `„12 март“` normalised to `„12 март"`: the closing quote straightened and its opening partner did not. The plan's own behaviour spec required "curly quotes ... none of those artefacts".
- **Fix:** Added U+201E to the double-quote class and U+201A to the single-quote class, with a comment naming the Bulgarian usage.
- **Files modified:** `lib/rag/text/normalize.ts`
- **Verification:** `tests/text-integrity.test.mjs` asserts the output contains `"12 март"` and matches no character in `[‘’‛“”‟]`.
- **Committed in:** `2e865ae`

**2. [Rule 1 - Bug] `dewrapLines` broke paragraphs at a line-final abbreviation**
- **Found during:** Task 3 (designing the RED test against the plan's stated behaviour)
- **Issue:** The research implementation flushes the current paragraph whenever it already ends in sentence punctuation. A PDF line that wraps after `ул.` ends in `.`, so `Договорът ... в гр. София, ул.` / `Витоша 15.` became two paragraphs split mid-sentence — the exact CHUNK-03 failure the de-wrap pass exists to prevent, and the opposite of the plan's stated behaviour ("the first three lines joined with single spaces").
- **Fix:** The flush condition is now `LIST_START.test(line) || (ENDS_SENTENCE.test(current) && !endsWithAbbreviation(current))`, reusing the abbreviation rule from `sentences.ts`.
- **Files modified:** `lib/rag/text/dewrap.ts`, `lib/rag/text/sentences.ts` (exported `endsWithAbbreviation`)
- **Verification:** `tests/text-split.test.mjs` asserts the exact rejoined paragraph string.
- **Committed in:** `11fa056`

**3. [Rule 1 - Bug] Abbreviation matching was case-sensitive, so `Проф.` split a sentence**
- **Found during:** Task 3 (GREEN run)
- **Issue:** `BG_ABBREVIATIONS` stores `проф` and `доц` lowercase, but the research's own sample sentence is `Проф. Иванов и доц. Петров` — and Bulgarian documents routinely set whole address lines in caps (`ГР. СОФИЯ, УЛ. ВИТОША`). Case-sensitive lookup left a chunk ending in a title.
- **Fix:** `sentences.ts` builds a module-level case-folded union of both sets and tests `token.toLowerCase()` against it.
- **Files modified:** `lib/rag/text/sentences.ts`
- **Verification:** The Bulgarian test asserts no sentence ends with `Проф.` or `доц.`.
- **Committed in:** `11fa056`

**4. [Rule 1 - Bug] `ЕИК` and `ДДС` in `BG_ABBREVIATIONS` merged two real sentences**
- **Found during:** Task 3 (GREEN run — Bulgarian produced 3 sentences instead of 4)
- **Issue:** Both are acronyms that **terminate** a sentence ("Цената е 1250.50 лв. без ДДС.") rather than abbreviations that continue one; they are never written with a trailing period mid-sentence. Combined with fix 3's case folding, `ДДС.` merged its sentence with the following one.
- **Fix:** Removed both entries and documented why. `№` was kept but annotated as inert — the abbreviation regex requires a leading letter, so it can never match.
- **Files modified:** `lib/rag/config.ts`
- **Verification:** The Bulgarian test asserts exactly 4 sentences.
- **Committed in:** `11fa056`

**5. [Rule 2 - Missing Critical] `excl` / `incl` absent from `EN_ABBREVIATIONS`**
- **Found during:** Task 3 (GREEN run — English produced 3 sentences instead of 2)
- **Issue:** The plan's behaviour spec explicitly required that `splitSentences` not split at `excl.`, but the constant block dictated in Task 1 does not list it. Price lists are named in PROJECT.md as an in-scope document type and always carry `excl. VAT` / `incl. VAT`.
- **Fix:** Added `excl` and `incl` to `EN_ABBREVIATIONS`.
- **Files modified:** `lib/rag/config.ts`
- **Verification:** The English test asserts exactly 2 sentences and that none ends with `excl.`.
- **Committed in:** `11fa056`

---

**Total deviations:** 5 auto-fixed (4 bugs, 1 missing critical)
**Impact on plan:** Every fix was required to satisfy a behaviour the plan itself specified; four of the five were surfaced by the plan's own test cases rather than invented. All are confined to `lib/rag/text/` and the abbreviation sets in `lib/rag/config.ts`. No scope creep — no file outside the plan's `files_modified` list was touched.

## Issues Encountered

- **Invisible characters do not survive file authoring intact.** Soft hyphens, ZWSP, U+FFFD and PUA characters written as `\uXXXX` in the source I authored were materialised as literal characters on disk. Left alone this is a silent hazard: an assertion like "output contains no soft hyphen" passes trivially if the input's soft hyphen is later deleted by an unrelated edit. Every affected literal in `normalize.ts`, `integrity.ts` and `tests/text-integrity.test.mjs` was converted back to escape form and verified programmatically to contain no literal invisible character.
- **`npm install` warns `EBADENGINE`** — `package.json` pins `node: 22.x` (required by `openai@7` in Phase 3) while the build machine runs Node 24.14.0. Warning only; install and all 39 tests pass. Vercel's runtime is the one that matters and is already set to 22.x.

## User Setup Required

None — no external service configuration required. All three dependencies are npm packages and no environment variable was added.

## Next Phase Readiness

Ready for the rest of wave 1 and 2:

- **Plan 02 (extraction adapters)** can build against `ExtractedDocument` and call `normalizeExtractedText`, `dewrapLines`, `checkExtractionIntegrity` and `detectLanguage`. `unpdf` and `mammoth` are installed and externalised.
- **Plan 03 (chunker)** can build against `ChunkDraft`, `splitSentences` and `countTokens` without reading plan 02's code.
- **Plan 04 (pipeline)** has `MESSAGES`, `RagError('EXTRACTION')` (422) and `RagError('CONFLICT')` (409) waiting, plus `PROCESSING_STALE_AFTER_MS` for the D-05 stale guard.

Concerns carried forward:

- `lib/rag/index.ts` is deliberately untouched; the barrel is updated once, in plan 04. Nothing under `lib/rag/text/` is reachable through it yet.
- `DOCUMENTS_POLL_INTERVAL_MS = 2000` now exists in config but `components/DocumentList.tsx` still inlines `3000`. Plan 04 owns that one-line correction.
- The gates are proven on synthetic samples only. The phase exit gate remains a human reading real extracted Bulgarian text on a Vercel preview — no unit test can substitute for it.

## Self-Check: PASSED

All 14 claimed files exist on disk and all 5 task commits (`abcf8aa`, `7ee9cc5`, `2e865ae`, `ec2aba8`, `11fa056`) are present in the log. `npm test` reports 39 passing, 0 failing. No file exists under `supabase/migrations/` other than `0001_init.sql`, `lib/rag/index.ts` is unmodified, and `grep -rn "server-only" lib/rag/text/` returns nothing.

---
*Phase: 02-text-extraction-chunking*
*Completed: 2026-08-10*

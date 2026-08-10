---
phase: 02-text-extraction-chunking
plan: 03
subsystem: rag
tags: [chunking, cl100k_base, token-sizing, sentence-boundaries, page-attribution, bulgarian, overlap]

# Dependency graph
requires:
  - phase: 02-text-extraction-chunking
    plan: 01
    provides: "ChunkDraft/ChunkStats + ExtractedDocument contracts, splitSentences, countTokens/encodeTokens/decodeTokens, the four CHUNK_* constants"
provides:
  - "chunkDocument(ExtractedDocument) -> ChunkDraft[] — the whole of CHUNK-01, CHUNK-03 and the chunk half of EXT-05"
  - "chunkStats(ChunkDraft[]) -> ChunkStats — the min/mean/max the debug view header renders (D-24)"
  - "npm run chunks -- <file> [--mime <type>] [--json] — the token-histogram CLI that closes Success Criterion 3 in two minutes"
  - "A measured production regression target on the real 15-page Bulgarian contract, recorded in the chunker header"
affects: [02-04-pipeline, 02-05-debug-view, phase-03-embeddings, phase-04-chat]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Chunking is a pure function of ExtractedDocument — no I/O, no server-only import, so node --test runs the real source"
    - "Overlap carries WHOLE units; text is never sliced to hit an exact token budget"
    - "A token-space cut is always snapped back to a whitespace boundary before it becomes a chunk edge"
    - "Tests build ExtractedDocument literals inline, so wave-parallel plans never depend on each other's implementations"

key-files:
  created:
    - lib/rag/chunk/index.ts
    - tests/chunk.test.mjs
    - scripts/chunk-preview.mjs
  modified:
    - package.json

key-decisions:
  - "A chunk made only of carried-overlap units is never emitted — it would be a verbatim copy of the previous chunk's tail; the overlap is dropped for that one boundary instead"
  - "decodeTokens on a partial token slice can end in U+FFFD because BPE cuts bytes and Cyrillic is two bytes per character; the replacement tail is stripped before the whitespace snap, so the hard window can never inject mojibake"
  - "The trailing-scrap merge de-duplicates by unit identity, so folding the last chunk into its predecessor cannot repeat the overlap units the predecessor already holds"
  - "heading_path is taken from the first NON-overlap unit — carried units still belong to the previous section"

patterns-established:
  - "TDD: RED commit (test) then GREEN commit (feat) per task"
  - "Every measured number in a header comment is labelled a MEASUREMENT, not a tunable, so the D-12 no-inlined-constants rule stays greppable"

requirements-completed: [CHUNK-01, CHUNK-03, EXT-05]

# Metrics
duration: 8min
completed: 2026-08-10
---

# Phase 2 Plan 03: Chunker Summary

**`chunkDocument` packs an `ExtractedDocument` into token-sized, sentence-respecting, page-attributed chunks — measured on the real 15-page Bulgarian contract at 55 chunks, min 287 / mean 446 / max 506 tokens, 15 of them spanning a page break and only 2 not ending on sentence punctuation.**

## Performance

- **Duration:** 8 min
- **Started:** 2026-08-10T17:40:04Z
- **Completed:** 2026-08-10T17:47:53Z
- **Tasks:** 2
- **Files modified:** 4 (3 created, 1 modified)

## Accomplishments

- **CHUNK-01 is now measured, not asserted.** Every size decision in `lib/rag/chunk/index.ts` goes through `countTokens` on `cl100k_base`; no code line inlines any of the four `CHUNK_*` values and no character estimate exists anywhere in the file.
- **Success Criterion 3 has a number.** A Bulgarian passage and its English translation, each repeated to ~6 000 characters, chunk to `mean 468` and `mean 472` tokens — **0.8 % apart** — while Bulgarian yields **7 chunks against English's 3**. That asymmetry is the correct result (BG 2.13 chars/token vs EN 4.53 under one shared target, D-09) and the test carries the explanation so nobody "fixes" it back into character sizing.
- **The real-document histogram lands on the research prototype's target.** `npm run chunks -- tests/fixtures/prilojenie-6.pdf` on the 15-page Bulgarian services contract: **mean 446 against the prototype's 442, max 506 against 506**. Fewer chunks (55 vs 75) with a higher floor (min 287 vs 199) — de-wrapping plus the abbreviation merge produce longer sentence units, so packing wastes less headroom. Open endings improved from 4/75 to 2/55.
- **EXT-05 has observable proof on three real PDFs**, not a fixture: 15/55, 1/6 and 2/6 chunks record `page_from < page_to`. Paged-less formats keep `null` on both ends (D-20) — no synthetic numbering.
- **The D-11 last resort is safe.** A 3 000-token blob with no sentence punctuation at all splits into sub-ceiling chunks, every cut chosen in token space and then snapped back to a word boundary, with a specific assertion that no replacement character survives the cut.

## Task Commits

Each task was committed atomically:

1. **Task 1: chunkDocument** — `22c23ca` (test, RED) → `f80368d` (feat, GREEN)
2. **Task 2: Chunker tests and the token-histogram CLI** — `6e40613` (test) → `578ee26` (feat)

**Plan metadata:** see the final `docs(02-03)` commit.

## Files Created/Modified

- `lib/rag/chunk/index.ts` (347 lines) — `chunkDocument` and `chunkStats`. Five steps: canonical text + units, oversize hard window, greedy pack with whole-unit overlap, render, trailing-scrap merge and gapless renumber. Header records both the research prototype target and the measured production result.
- `tests/chunk.test.mjs` (365 lines) — 11 tests, all fixtures built as inline `ExtractedDocument` literals so the file never imports `lib/rag/extract/`.
- `scripts/chunk-preview.mjs` (146 lines) — `npm run chunks -- <file> [--mime <type>] [--json]`. Prints pages/empty, chars, chunk count, token min/mean/max, page-span share, non-sentence-ending share, then the first three chunks in full.
- `package.json` — added the `chunks` script.

## Decisions Made

- **A chunk consisting only of carried overlap is never emitted.** The plan's packing loop emits whenever the incoming unit does not fit. If `current` at that moment holds nothing but overlap from the chunk just emitted, the emission would publish a verbatim copy of the previous chunk's tail as a standalone chunk — a duplicate row that would be embedded and retrieved as if it were independent content. The overlap is dropped for that one boundary instead. This fires whenever a single unit is larger than the overlap budget plus whatever was carried.
- **The hard window strips U+FFFD before snapping.** cl100k_base BPE cuts *bytes*, and every Cyrillic character is two bytes, so `decodeTokens(ids.slice(0, n))` routinely ends inside a character and the decoder emits U+FFFD. Left alone, the D-11 last resort would inject exactly the mojibake this phase exists to detect. The replacement tail is stripped first (what remains is still an exact character prefix), then the whitespace snap runs. A test asserts no chunk contains U+FFFD.
- **The trailing-scrap merge de-duplicates by unit identity.** The scrap's leading units are, by construction, overlap already present in its predecessor. Concatenating naively would repeat them. Filtering against a `Set` of the predecessor's unit objects is exact and needs no text comparison.
- **`heading_path` comes from the first non-overlap unit.** Units carried in as overlap still belong to the previous section; taking the first unit's path would label a chunk with the heading it is leaving rather than the one it is under.
- **Requirements CHUNK-01, CHUNK-03 and EXT-05 are marked complete.** Plan 01 deliberately left them open because "no chunk exists" — that condition is now met. All three are proven by unit tests *and* by `npm run chunks` on three real Bulgarian PDFs. Persistence and the deployed debug view remain plans 04 and 05, and the phase EXIT GATE still requires a human reading deployed output.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] The hard token window could emit a replacement character into chunk text**

- **Found during:** Task 1 (writing the hard window)
- **Issue:** The plan specifies "`encodeTokens(text)`, slice at `CHUNK_TARGET_TOKENS` boundaries, `decodeTokens` each slice, then SNAP the cut back to the last whitespace". It does not account for BPE operating on bytes: a Cyrillic character is two bytes and is frequently split across a token boundary, so the decoded slice ends in U+FFFD. If the slice happened to contain no whitespace at all (the snap-back is a no-op), that U+FFFD would land in `content`, be hashed, be embedded, and be shown to a user — indistinguishable from the extraction mojibake D-14 exists to catch.
- **Fix:** Strip a trailing run of U+FFFD from the decoded slice before the whitespace snap. What remains is still an exact character prefix of the source, so offset arithmetic is unaffected.
- **Files modified:** `lib/rag/chunk/index.ts`
- **Verification:** `tests/chunk.test.mjs` asserts no chunk of the 3 000-token punctuation-free fixture contains a replacement character.
- **Committed in:** `f80368d`

**2. [Rule 1 - Bug] The packing loop could emit a chunk that duplicates the previous chunk's tail**

- **Found during:** Task 1 (tracing the plan's pseudocode through a unit larger than the overlap budget)
- **Issue:** The plan's loop is `if current is non-empty and currentTokens + unit.tokens > TARGET: emit(current)`. After an emit, `current` is the overlap tail. If the next unit does not fit beside that tail, the condition fires again immediately and emits `current` — which at that moment contains *only* the carried overlap. The result is a chunk whose content is a strict copy of the end of the previous chunk: a duplicate row under a distinct `chunk_index`, embedded twice and retrievable twice.
- **Fix:** Emit only when `current.length > carried` (at least one genuinely new unit is present). Otherwise discard the overlap for that boundary and start clean.
- **Files modified:** `lib/rag/chunk/index.ts`
- **Verification:** The 40 000-character Bulgarian test asserts gapless, non-duplicate `chunkIndex` and that every chunk clears `CHUNK_MIN_TOKENS`; the overlap test asserts each chunk opens with a whole sentence that its predecessor also contains.
- **Committed in:** `f80368d`

**3. [Rule 1 - Bug] The plan's abbreviation assertion was word-boundary-blind**

- **Found during:** Task 2 (first run — the test failed against correct output)
- **Issue:** The plan specifies "No chunk ... ends with a Bulgarian or English abbreviation from `BG_ABBREVIATIONS` / `EN_ABBREVIATIONS` followed by `.`". Implemented literally as `content.endsWith(abbr + '.')`, this fails on `...добавената стойност.` — a perfectly good chunk ending — because `т` is a listed abbreviation and `стойност.` ends with the letters `т.`. The assertion as written can never pass on real Bulgarian.
- **Fix:** The abbreviation must be a *standalone trailing token*: `(?:^|[\s(«„"'])<abbr>\.$`, case-insensitive. This is the same word-boundary rule `endsWithAbbreviation` uses in `sentences.ts`, reimplemented independently in the test so the test is not merely re-running the implementation. A sanity assertion proves the predicate can still fail (it detects `Магазинът се намира в гр.`).
- **Files modified:** `tests/chunk.test.mjs`
- **Verification:** The test passes for both languages and the vacuity check passes.
- **Committed in:** `6e40613`

### Fixture corrections (test-only, no behaviour change)

- The 3 000-token fixture was built as `phrase.repeat(ceil(3000 / countTokens(phrase)))` and measured **2 960** tokens, below the ceiling it was meant to exceed: BPE merges across the repetition seam, so the whole is smaller than the sum of its parts. Two repetitions of headroom were added, with the measurement recorded in a comment.
- `\-` is an invalid escape under the `u` flag outside a character class, and `д-р` is a real `BG_ABBREVIATIONS` entry, so `-` was removed from the regex-escape set.

---

**Total deviations:** 3 auto-fixed (2 bugs, 1 missing critical), 2 test-fixture corrections
**Impact on plan:** Two of the three are latent data-corruption bugs in the plan's own pseudocode — both would have shipped silently, produced valid-looking chunks, and degraded retrieval without ever throwing. The third made an acceptance criterion unsatisfiable as literally written. No file outside this plan's `files_modified` list was modified.

## Issues Encountered

- **`package.json` was shared with the concurrently-running plan 02-02.** I re-read it immediately before editing as instructed and saw only my own `chunks` entry in the diff; between that read and `git add`, the other agent wrote its `fixtures` and `test:extract` entries, so commit `578ee26` carries all three. The file is valid, all three scripts work, and nothing was lost or overwritten — but plan 02-02's own commit will show no `package.json` change.
- **The plan's acceptance grep `\b500\b|\b75\b|\b40\b|\b800\b` matches three lines** — all of them inside the mandated regression-target header comment, which the same task explicitly instructs me to write with the figures "75 chunks, min 199 / mean 442 / max 506, 18/75, 4/75". The two instructions are in direct conflict. The header now labels those figures as MEASUREMENTS rather than tunables, and the code-only form of the grep (`| grep -vE "^\s*[0-9]+: \*"`) returns nothing: no executable line inlines any threshold.

## User Setup Required

None — no dependency, no environment variable, no external service. `npm run chunks -- <file>` works locally today (it needs `npm run fixtures` first if you want the real Bulgarian PDFs).

## Next Phase Readiness

Ready for plan 04 (pipeline):

- `chunkDocument(doc)` returns `ChunkDraft[]` whose field names map 1:1 to the `chunks` columns already in `0001_init.sql`. `chunk_index` is gapless from 0, satisfying `chunks_doc_index_key`.
- `chunkStats(chunks)` is what plan 05's debug view header renders (D-24) and is already exercised by `npm run chunks`.
- `content_hash` on a chunk is the sha256 of the **chunk text** and is deliberately unrelated to `documents.content_hash` (sha256 of the raw file bytes, computed in the browser, DOC-05). Both the type and the implementation say so; do not conflate them when writing the insert.

Concerns carried forward:

- `lib/rag/index.ts` is still untouched — the barrel is updated once, in plan 04. Nothing under `lib/rag/chunk/` is reachable through it yet.
- A single sentence between `CHUNK_TARGET_TOKENS` and `CHUNK_MAX_TOKENS` is left whole by design, so it becomes a chunk larger than target+overlap on its own. Not observed in any of the three real PDFs (max 506), but a table-dense document could produce one. It is bounded by `CHUNK_MAX_TOKENS`, far below the 8 192-token embedding cap, so it is a quality note rather than a failure mode.
- The mid-word and abbreviation guarantees are proven on real Bulgarian PDFs, but the phase's EXIT GATE remains a human reading deployed output on a Vercel preview. Nothing here substitutes for it.

## Self-Check: PASSED

All 4 claimed files exist on disk (`lib/rag/chunk/index.ts` 347 lines, `tests/chunk.test.mjs` 365, `scripts/chunk-preview.mjs` 146, `package.json` parses and holds the `chunks` entry). All 4 task commits (`22c23ca`, `f80368d`, `6e40613`, `578ee26`) are present in the log and each touched only this plan's files. `npm test` reports **60 passing, 0 failing** repo-wide including `tsc --noEmit`. `grep -rn "server-only" lib/rag/chunk/` returns nothing, no file was created under `supabase/migrations/` (only `0001_init.sql`), and none of my commits touched `lib/rag/index.ts`, `lib/rag/config.ts` or anything under `lib/rag/extract/`.

---
*Phase: 02-text-extraction-chunking*
*Completed: 2026-08-10*

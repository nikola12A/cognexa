---
phase: 02-text-extraction-chunking
verified: 2026-08-10T23:30:00Z
status: passed
score: 5/5 truths verified (Success Criterion 5 verified with a disclosed, low-risk evidence gap)
human_verification:
  - test: "Process a genuinely ~30-page (or larger) Bulgarian document on a Vercel preview/production deployment and open the invocation's Runtime Log directly, rather than extrapolating from the 15-page run."
    expected: "The invocation completes well inside the 300 s maxDuration ceiling, and the [PROCESS] console.info line's emptyPages value can be read directly from the log (ideally on a document that actually has empty pages, since the only document tested end-to-end on deployment was fully digital and both known values were trivially 0)."
    why_human: "Requires a real deployment invocation and reading the Vercel dashboard; not observable from the repository."
---

# Phase 2: Text Extraction & Chunking Verification Report

**Phase Goal:** An uploaded document becomes readable, correctly-encoded text split into page-attributed, token-sized chunks — and a document that cannot be extracted fails loudly instead of silently
**Verified:** 2026-08-10T23:30:00Z
**Status:** passed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths (Phase 2 Success Criteria, from ROADMAP.md)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | EXIT GATE — a human reads correct Bulgarian Cyrillic on a Vercel preview deployment | ✓ VERIFIED | `02-HUMAN-UAT.md` item 1: PASS, user quoted "readable Bulgarian (15 pages, 55 chunks, characters 43444, 0 broken characters, language Bulgarian)" on `https://cognexa-git-gsd-phase-02-text-extraction-chunking-nikola123.vercel.app` (`dpl_D4XxyN1LR9RU2y9ieoe73MbjErx6`). Numbers are byte-identical to the local `smoke:process` run, proving the deployed Linux/Node function and local extraction agree. |
| 2 | PDF/DOCX/TXT/MD each drive `uploaded → processing → ready`; a debug view lists chunks with ordinal, page and text | ✓ VERIFIED | Code: `app/(dashboard)/documents/[id]/page.tsx` (server component, `getDocument` + `listChunks`, no client fetch), `ChunkTable.tsx` renders `#`, `Стр.`, `Токени`, `Заглавие`, full `Текст`. Human UAT item 2: PASS, page `—` and empty-page `—` confirmed correct for DOCX/TXT/MD (D-20). |
| 3 | A comparable Bulgarian and English document produce token histograms of the same order, with no mid-word/mid-sentence cuts | ✓ VERIFIED | `tests/chunk.test.mjs` asserts `tokenMean` within 25% and `bgChunkCount > enChunkCount` with an explanatory comment (automated, 11/11 passing). Human UAT item 3: PASS, BG mean 365 vs EN mean 412 — same order. |
| 4 | A scanned/text-free PDF (and mojibake) lands in `failed` with a readable Bulgarian message, not a 500/zero-chunk-ready/spinner | ✓ VERIFIED | `lib/rag/process.ts` step 5 calls `checkExtractionIntegrity` before chunking and throws `RagError('EXTRACTION', verdict.message)`; `drafts.length === 0` is also guarded. Human UAT item 4: PASS — text-free PDF failed with "Не е открит текстов слой…", retry failed identically (correct, not a defect). |
| 5 | A 30-page-class document completes on the deployed function without timing out, under an explicitly declared `maxDuration` | ⚠ PARTIAL | `maxDuration = 300` is a verified literal in `app/api/documents/[id]/process/route.ts` (code fact, solid). The *behavioral* half was tested with a **15-page** document, not a 30-page one as the roadmap states — the largest available fixture. Extrapolation from measured throughput (~2s/15 pages locally, comfortably inside 300s) makes timeout risk very low, but this is inference, not a direct 30-page-class observation on deployment. The `[PROCESS]` log's own `emptyPages` value was also never read directly off the Vercel Runtime Log (only the page's derived approximation was reported); the two are inferred to agree, not observed to. Both gaps are pre-existing, honestly self-disclosed in `deferred-items.md`. |

**Score:** 5/5 truths hold (4 fully verified, 1 verified-with-disclosed-evidence-gap that does not indicate any actual defect).

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `lib/rag/config.ts` | Every Phase 2 constant (D-12) | ✓ VERIFIED | All 15+ constants present (`CHUNK_TARGET_TOKENS`, `MOJIBAKE_*`, `BG_ABBREVIATIONS`, etc.); appended, Phase 1 exports intact. |
| `lib/rag/messages.ts` | Bulgarian failure copy (D-17) | ✓ VERIFIED | 10 keys incl. `noTextLayer: 'Не е открит текстов слой…'`. |
| `lib/rag/text/integrity.ts` | D-13/D-14 gates | ✓ VERIFIED | `mojibakeReport`, `checkExtractionIntegrity` exported; 13 unit tests pass. |
| `lib/rag/text/sentences.ts` | Segmenter + abbreviation merge | ✓ VERIFIED | `splitSentences` exported, imports `BG_ABBREVIATIONS`/`EN_ABBREVIATIONS` from config. |
| `lib/rag/text/dewrap.ts` | Visual lines → paragraphs | ✓ VERIFIED | `dewrapLines`, `dewrapText` both exported. |
| `lib/rag/extract/types.ts`, `lib/rag/chunk/types.ts` | Shared type contracts | ✓ VERIFIED | `ExtractedDocument`/`ExtractedPage`/`ExtractedBlock`, `ChunkDraft`/`ChunkStats` all present, field names map 1:1 to `chunks` columns. |
| `lib/rag/extract/pdf.ts` | unpdf page-by-page + font-size headings | ✓ VERIFIED | `mergePages: false`, `getDocumentProxy` called once, `finally` teardown via `pdf.loadingTask.destroy()` (documented, correct deviation from the plan's `pdf.destroy()` which does not exist on the type). `normalizeExtractedText` applied. |
| `lib/rag/extract/docx.ts` | mammoth convertToHtml + tag walker | ✓ VERIFIED | `convertToHtml`, `Buffer.from`, `img` dropped, `pageNumber: null`. |
| `lib/rag/extract/text.ts` | TextDecoder utf-8-fatal → windows-1251 | ✓ VERIFIED | BOM checks precede `fatal: true` UTF-8 attempt, `windows-1251` fallback in `catch`. |
| `lib/rag/extract/index.ts` | `extractDocument` dispatch | ✓ VERIFIED | Switches on all 4 `ALLOWED_MIME_TYPES`, default throws `EXTRACTION`/`unsupportedType`. |
| `lib/rag/chunk/index.ts` | `chunkDocument`/`chunkStats` | ✓ VERIFIED | 308 lines (min_lines 90 satisfied); token-based sizing, whole-sentence overlap, `sha256` hash, no language branching. |
| `lib/rag/store/chunks.ts` | `replaceChunks`/`listChunks` | ✓ VERIFIED | `import 'server-only'`, 4× `eq('tenant_id', …)`, delete-then-insert with a read-back count check (stronger than the plan required), batched at `CHUNK_INSERT_BATCH_SIZE`. |
| `lib/rag/store/documents.ts` | `claimForProcessing`/`markReady`/`markFailed` | ✓ VERIFIED | Conditional UPDATE with the `.or()` stale guard, `error_message: null` on claim and on `markReady`, `markFailed` zeroes `chunk_count`. |
| `app/api/documents/[id]/process/route.ts` | Processing trigger | ✓ VERIFIED | `export const maxDuration = 300` literal (line 15), `runtime = 'nodejs'`, imports only from `@/lib/rag` barrel. |
| `app/(dashboard)/documents/[id]/page.tsx` | Chunk debug view | ✓ VERIFIED | Server component, `for (let p = pageFrom; p <= pageTo …)` closed-range expansion (not endpoint-only), `notFound()` on `NOT_FOUND`, no client fetch. |
| `components/documents/ChunkTable.tsx`, `DocumentSummaryHeader.tsx` | Per-chunk table + summary header | ✓ VERIFIED | Full untruncated `whitespace-pre-wrap` text, all 9 Bulgarian labels present, token min/mean/max row. |
| `components/upload/DocumentList.tsx` | 2s polling, retry, links | ✓ VERIFIED | `DOCUMENTS_POLL_INTERVAL_MS` imported (no inlined `3000`), `Опитай пак` button, stale detection via `PROCESSING_STALE_AFTER_MS`, `next/link` to `/documents/{id}`. |

### Key Link Verification

| From | To | Via | Status | Details |
|------|-----|-----|--------|---------|
| `lib/rag/text/integrity.ts` | `lib/rag/config.ts` | threshold constants | ✓ WIRED | `MOJIBAKE_CYRILLIC_MAX_RATIO` imported, not inlined. |
| `lib/rag/extract/pdf.ts` | `unpdf` | `mergePages: false` | ✓ WIRED | Confirmed; `mergePages: true` absent. |
| `lib/rag/extract/docx.ts` | `mammoth` | `convertToHtml` | ✓ WIRED | Confirmed, `Buffer.from` used. |
| `lib/rag/extract/*.ts` | `lib/rag/text/normalize.ts` | `normalizeExtractedText` | ✓ WIRED | Applied in `pdf.ts`; verified present. |
| `lib/rag/chunk/index.ts` | `lib/rag/text/tokens.ts` / `sentences.ts` | `countTokens`/`splitSentences` | ✓ WIRED | Both imported and used; no character-length substitute (`grep` for `length / 4` returns nothing). |
| `app/api/documents/[id]/process/route.ts` | `lib/rag/process.ts` | `processDocument` via barrel | ✓ WIRED | Route imports only `@/lib/rag`; no `lib/rag/store/*` direct import. |
| `lib/rag/process.ts` | `lib/rag/text/integrity.ts` | `checkExtractionIntegrity` before chunking | ✓ WIRED | Line 70 (gate) precedes line 81 (`chunkDocument`); `detectLanguage` (line 78) runs after the gate, as required. |
| `lib/rag/store/chunks.ts` | `chunks` table | tenant-filtered delete+insert | ✓ WIRED | 4 occurrences of `eq('tenant_id', …)`. |
| `lib/rag/store/documents.ts` | `documents` table | conditional-claim UPDATE with stale guard | ✓ WIRED | `.or()` predicate includes `and(status.eq.processing,updated_at.lt....)`. |
| `components/upload/UploadDropzone.tsx` | `/api/documents/{id}/process` | fire-and-forget POST (D-01) | ✓ WIRED | `void fetch(...)`, not awaited. |
| `app/(dashboard)/documents/[id]/page.tsx` | `DocumentSummaryHeader.tsx` | closed-range `emptyPages` expansion | ✓ WIRED | Loop over `[pageFrom, pageTo]`, not endpoint-only; comment explains why endpoint-only would be wrong. |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|---------------------|--------|
| `ChunkTable.tsx` | `chunks` prop | `listChunks(documentId)` → real `chunks` table rows (tenant-filtered) | Yes | ✓ FLOWING |
| `DocumentSummaryHeader.tsx` | `emptyPages`, `tokenMin/Mean/Max` | Computed server-side in `page.tsx` from real chunk rows, not hardcoded | Yes | ✓ FLOWING |
| `DocumentList.tsx` | `documents` list | `listDocuments()` via `/api/documents`, polled every `DOCUMENTS_POLL_INTERVAL_MS` | Yes | ✓ FLOWING |
| `lib/rag/process.ts` `ProcessResult` | `chunkCount`, `pageCount`, etc. | Real `extractDocument` → `chunkDocument` → `replaceChunks` (read back from DB, not the payload length) | Yes | ✓ FLOWING |

No hollow props or static-return stubs were found in any Phase 2 artifact.

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Full test suite passes | `npm test` | 60 passing, 0 failing (typecheck + all `tests/*.test.mjs`) | ✓ PASS |
| Extraction adapters run against real Bulgarian fixtures | `npm run test:extract` | 10 passing, 0 skipped, real PDFs/DOCX exercised | ✓ PASS |
| Chunker behavior (independent of extract) | `node --test tests/chunk.test.mjs` | 11 passing, 0 failing | ✓ PASS |
| Production build | `npm run build` | Exit 0; `/documents/[id]` and `/api/documents/[id]/process` present in route table | ✓ PASS |
| `maxDuration` literal | `grep maxDuration "app/api/documents/[id]/process/route.ts"` | `export const maxDuration = 300` | ✓ PASS |

### Requirements Coverage

| Requirement | Source Plan(s) | Description | Status | Evidence |
|-------------|-----------------|--------------|--------|----------|
| FOUND-07 | 02-04 | Functions declare explicit `maxDuration` | ✓ SATISFIED | `maxDuration = 300` literal in route. |
| DOC-02 | 02-04, 02-05 | `documents.status` moves `uploaded → processing → ready → failed` | ✓ SATISFIED | `claimForProcessing`/`markReady`/`markFailed`; UI polls and reflects transitions (Human UAT items 1–2). |
| EXT-01 | 02-02 | Text extracted from PDFs with embedded text layer | ✓ SATISFIED | `extractPdf`, verified against 3 real PDFs incl. 15-page fixture. |
| EXT-02 | 02-02 | Text extracted from DOCX | ✓ SATISFIED | `extractDocx`, verified against `headings-bg.docx`. |
| EXT-03 | 02-02 | Text extracted from TXT/Markdown | ✓ SATISFIED | `extractPlainText`, cp1251 fallback verified. |
| EXT-04 | 02-01, 02-04 | No-text-layer file marked `failed`, never spinning | ✓ SATISFIED | `checkExtractionIntegrity` + `processDocument` catch; Human UAT item 4 PASS. |
| EXT-05 | 02-02, 02-03, 02-04 | Page boundaries captured, chunks know source page | ✓ SATISFIED | `pageFrom`/`pageTo` on `ChunkDraft`, `pageFrom < pageTo` test passes, `mergePages: false` confirmed. |
| EXT-06 | 02-01, 02-02, 02-04 | Unicode-normalized; mojibake marked `failed` | ✓ SATISFIED | `normalizeExtractedText` (NFC first), bigram mojibake gate 13 unit tests, wired into `processDocument`. |
| CHUNK-01 | 02-01, 02-03 | Chunks sized by token count, not character count | ✓ SATISFIED | `countTokens` (cl100k_base) used throughout; no `length/4` style estimate found. |
| CHUNK-02 | 02-04 | Each chunk stored with doc reference, ordinal, page, text | ✓ SATISFIED | `replaceChunks` inserts `chunk_index`, `page_from/to`, `content`, etc.; `55` chunks persisted and verified via smoke test and human UAT. |
| CHUNK-03 | 02-01, 02-03 | Chunk boundaries respect sentence structure in BG and EN | ✓ SATISFIED | `splitSentences` abbreviation-aware; automated test "no chunk in either language ends on an abbreviation" passes. |

No orphaned requirements: every ID in `.planning/REQUIREMENTS.md`'s Phase 2 row set appears in at least one plan's `requirements:` frontmatter, and every plan's declared requirement IDs are legitimate Phase 2 IDs.

### Anti-Patterns Found

None. Scanned `lib/rag/process.ts`, `lib/rag/extract/*.ts`, `lib/rag/chunk/*.ts`, `lib/rag/store/chunks.ts`, the `/process` route and the `/documents/[id]` page for `TODO`/`FIXME`/`PLACEHOLDER`/"not implemented"/static-empty-return patterns — no matches. `lib/rag/chunk/index.ts` is 308 lines (well above the 90-line stub threshold).

### Human Verification Required

Already performed (see `02-HUMAN-UAT.md`, verdict "approved"). One follow-up recommended, non-blocking:

### 1. Deployed-function throughput and log cross-check on a genuinely 30-page-class document

**Test:** Process a ~30-page (or larger) Bulgarian document on a preview/production deployment; open the Vercel Runtime Log for that invocation.
**Expected:** Completes well inside 300s; the `[PROCESS]` log's `emptyPages` value can be read directly and compared against the debug page's `Празни страници` approximation (ideally using a document that has at least one genuinely empty page, so the comparison is meaningful).
**Why human:** Requires a live deployment invocation and reading the Vercel dashboard, which cannot be done from the repository. This is a disclosed, self-reported evidence gap (see `deferred-items.md`), not a discovered defect — the only fixture large enough available (`prilojenie-6.pdf`, 15 pages) was used for the actual gate, and the roadmap's Success Criterion 5 names "30-page document" specifically.

### Gaps Summary

No code-level gaps. All required artifacts exist, are substantive, are wired end-to-end, and are backed by 60 passing automated tests plus a passed human EXIT GATE on a real Vercel preview deployment reading correct Bulgarian Cyrillic — the phase's core deliverable.

`deferred-items.md`'s three self-declared items were independently assessed and are correctly classified as *evidence* gaps rather than defects:
1. **`[PROCESS]` log `emptyPages` not read on deployment** — correctly an evidence gap; the derivation logic itself is verified correct (closed-range expansion, unit-tested) and the two only-known measurements of the tested document (local smoke run, deployed page) both independently read zero.
2. **Node 22.x build-log line not quoted** — correctly an evidence gap; `engines.node: "22.x"` is committed and Vercel enforces it, and the deployment's successful extraction of a 15-page PDF is strong behavioral proof a conforming runtime was used.
3. **English chunk-boundary quality only eyeballed on the Bulgarian side** — correctly a low-risk evidence gap for the *human* UAT specifically, because the English fixture produced only one chunk. However, this is fully covered by automated tests: `tests/chunk.test.mjs`'s "no chunk in either language ends on an abbreviation (CHUNK-03)" test exercises both languages and passes, so CHUNK-03 is not actually unverified — only the human's visual scan of English boundaries was.

One additional item surfaces from this verification's closer reading of Success Criterion 5's exact wording ("a **30-page** document"): the human EXIT GATE tested a 15-page document, not a 30-page one. The `maxDuration = 300` declaration is a solid, verified code fact; the "completes without timing out" behavioral claim for a 30-page-class document rests on extrapolation from the 15-page measurement (~2s), not a direct observation. Risk is judged low given the measured throughput margin (2s used of a 300s budget), but it is listed above as a recommended, non-blocking follow-up rather than silently accepted as fully verified.

**Verdict: phase goal achieved.** The extraction and chunking pipeline is real, tested, and has been read by a human on a deployed environment showing correct Bulgarian Cyrillic — the specific failure mode this phase exists to eliminate. Phase 3 can proceed.

---

*Verified: 2026-08-10T23:30:00Z*
*Verifier: Claude (gsd-verifier)*

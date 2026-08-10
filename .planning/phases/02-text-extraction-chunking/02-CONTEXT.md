# Phase 2: Text Extraction & Chunking - Context

**Gathered:** 2026-08-10
**Status:** Ready for planning

<domain>
## Phase Boundary

An uploaded file (PDF / DOCX / TXT / MD) becomes extracted, Unicode-normalised text with page boundaries preserved, then is split into token-sized, sentence-respecting chunks written to the existing `chunks` table — and a document that cannot be extracted lands in `failed` with a readable Bulgarian message instead of failing silently.

**In scope:** the `/process` trigger and its lifecycle, extraction per format, mojibake and no-text detection, token-measured chunking, `heading_path` capture, page attribution, the per-document debug view, `documents.language`, explicit `maxDuration`.

**Out of scope (other phases):** embeddings and vector writes (Phase 3), retrieval and chat (Phase 3/4), OCR (Milestone 2), background job queue (Milestone 2).

**Starting state:** upload works end-to-end and the file lands in Supabase Storage, but **nothing triggers extraction** — every document stays at `status = 'uploaded'` forever. The `chunks` table, its indexes and `match_chunks` already exist from `0001_init.sql`; Phase 2 writes rows with `embedding` left NULL.

</domain>

<decisions>
## Implementation Decisions

### Processing trigger and lifecycle

- **D-01:** The browser triggers processing. After the signed-URL PUT to Storage succeeds, `UploadDropzone` calls `POST /api/documents/{id}/process` **fire-and-forget** — it does not await the response or block the UI. The documents list reports progress.
- **D-02:** `/api/documents/[id]/process/route.ts` declares `export const maxDuration = 300` and `export const runtime = 'nodejs'` explicitly (FOUND-07). 300 s is the Hobby + Fluid Compute ceiling and is effectively free — billing is by active CPU, so time spent waiting on I/O costs almost nothing.
- **D-03:** The documents list polls `GET /api/documents` roughly every 2 s **while any document is `uploaded` or `processing`**, and stops polling once every document is `ready` or `failed`. The existing `StatusPill` gains a spinning/active state; no new status column is introduced (no per-stage progress).
- **D-04:** A `failed` row shows a **"Опитай пак"** button that re-calls `POST /api/documents/{id}/process`. The file is already in Storage, so a retry costs nothing — and without it the only escape is delete-and-re-upload, which `content_hash` (DOC-05) makes awkward.
- **D-05:** **Stale guard.** `/process` accepts a document in `processing` only if its `updated_at` is older than `PROCESSING_STALE_AFTER_MS` (10 minutes) — otherwise it refuses with "Документът вече се обработва." 10 min sits clear of the 300 s ceiling, so a genuinely-running job is never stolen. The UI shows "Опитай пак" on a `processing` row that has passed the same threshold. This is what closes the "endless spinner" failure mode in Success Criterion #4.
- **D-06:** Re-processing is **idempotent**: `/process` deletes the document's existing `chunks` rows before writing new ones, and resets `chunk_count`. A retry can never leave a mix of old and new chunks.
- **D-07:** Status transitions are `uploaded → processing → ready` or `uploaded → processing → failed` (DOC-02). `processed_at` is stamped on both terminal states.

### Chunking

- **D-08:** Target **~500 tokens per chunk with 15 % overlap (~75 tokens)**, measured with `js-tiktoken` / `cl100k_base` — the tokenizer that `text-embedding-3-small` actually uses. Sits in the 400–600 band the research recommends for policy documents, price lists and FAQs.
- **D-09:** **The same numbers apply to Bulgarian and English.** One parameter, one behaviour. This is also what makes Success Criterion #3 checkable — it asks that the token histograms of a comparable Bulgarian and English document be of the same order, which two different targets would make untestable by construction.
- **D-10:** **Sentence boundaries:** `Intl.Segmenter(locale, { granularity: 'sentence' })` — built into Node 22, no new dependency, and it handles decimals and abbreviations far better than a regex — **plus a Bulgarian abbreviation guard list as a backstop** (`г.`, `гр.`, `ул.`, `бул.`, `т.е.`, `т.н.`, `лв.`, `др.`, `проф.`, `доц.`, `инж.`, `чл.`, `ал.`, and similar). The guard list catches whatever the platform's ICU build misses, so behaviour does not depend on which ICU version Vercel ships.
- **D-11:** **Split hierarchy:** paragraph (`\n\n`) → sentence → hard token window only as a last resort. No chunk may begin or end mid-word.
- **D-12:** Every number above lives as a named constant in `lib/rag/config.ts`. No call site may inline any of them — the rule already established in Phase 1.

### Failure policy

- **D-13:** **"No text layer"** is decided by a threshold on **average characters per page**: below `MIN_CHARS_PER_PAGE` (~50) the document is `failed`. A strict zero-character test would let a scanned PDF whose only extractable text is page numbers pass through as `ready` with three meaningless chunks.
- **D-14:** **Mojibake** is decided by the **ratio of suspicious characters to total text**: U+FFFD (`�`) *plus* the sequences typical of Cyrillic decoded through the wrong codepage (`Ð`, `Ñ`, `Ã`, `Ò` acting as lead bytes). Over the threshold → `failed`. Counting only U+FFFD would miss the most common failure, where cp1251 read as latin-1 produces `ÐŸÑ€Ð¸Ð²ÐµÑ‚` — every character valid Unicode, none of it Bulgarian.
- **D-15:** Extracted text is **NFC-normalised** before any measurement, chunking or hashing.
- **D-16:** **Partial extraction is `ready`, not `failed`.** If some pages yield no text (scanned annexes inside an otherwise digital PDF), those pages simply produce no chunks. The count and the page numbers of the empty pages are recorded and surfaced in the debug view, so the loss is visible rather than silent.
- **D-17:** **Failure messages state the cause and the next step**, in Bulgarian. E.g. „Не е открит текстов слой — този PDF изглежда е сканиран. Опитайте с файл, в който текстът може да се маркира." They are centralised in `lib/rag/`, not written inline at throw sites.
- **D-18:** Failures travel as `RagError` (the Phase 1 pattern: user-facing `message`, internal detail on `cause`, logged server-side only). The same user-facing text is written to `documents.error_message` — the schema's `documents_failed_has_reason` check constraint already makes a reasonless failure impossible at the database level.

### Structure, pages and language

- **D-19:** **`heading_path` is captured for all three format families.** Markdown from `#` levels, DOCX from its Heading styles, PDF from a heuristic (short line, followed by a blank line, no terminating period). Stored as a readable path, e.g. `Раздел 4 > Връщане на стоки`. The research calls prepending the heading to embedded text "the single cheapest retrieval-quality win in the whole pipeline", and STATE.md records that retrofitting it means re-extracting and re-embedding every document.
- **D-20:** **`page_from` / `page_to` carry real page numbers for PDF and `null` for DOCX, TXT and Markdown.** Those formats have no pages; the columns are already nullable and the UI renders `—`. No synthetic page numbering — a citation reading "стр. 7" that corresponds to nothing the user can find in the file is worse than no number.
- **D-21:** PDF extraction is **page-by-page**, so page attribution is exact rather than reconstructed. A chunk that spans a page break records `page_from` < `page_to`.
- **D-22:** **`documents.language` is populated in this phase** with `'bg'` or `'en'`, by a Cyrillic/Latin character-ratio heuristic — a few lines, no dependency. Phase 3 must calibrate the relevance threshold separately for Bulgarian and English, and without this column it has no way to group documents by language.

### Debug view

- **D-23:** The chunk debug view lives at **`/documents/[id]`** — reached by clicking a document in the existing list, already behind the Phase 1 password gate. Phase 3 can extend the same page with embedding status rather than building a second one.
- **D-24:** It shows a **summary header** (page count, chunk count, character count, token distribution min / mean / max, detected language, empty-page count) **and a table of every chunk**: ordinal position, page, token count, `heading_path`, full text. The token distribution in the header is what closes Success Criterion #3 without a hand-written SQL query, and full chunk text is what makes Cyrillic mojibake visible to a human on the deployed preview — the phase's EXIT GATE.

### DOCX extraction library

- **D-25:** **Deferred to research, with hard criteria.** The chosen library must: pull in **zero native binaries** (the reason `pdf-parse@2` is banned project-wide), keep the function bundle small, run on Vercel Node 22, and **expose Heading styles** — without that last one, `heading_path` for DOCX (D-19) is not implementable. `mammoth` is the obvious candidate but must be justified against alternatives, including reading the DOCX zip/XML directly with no dependency at all.

### Claude's Discretion

- The exact numeric thresholds behind D-13 and D-14 — pick defensible values, write them as named constants in `lib/rag/config.ts`, and state the reasoning in the plan.
- The exact Bulgarian wording of each failure message (following the D-17 shape).
- Module layout under `lib/rag/` (e.g. `extract/` and `chunk/` submodules) and how the public surface is re-exported through `lib/rag/index.ts`.
- Test structure — the Phase 1 harness (`node --test` with `tests/ts-resolve.mjs`) is the pattern to follow.
- Whether extraction and chunking run as one pass or two inside the same request.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Locked stack and platform limits
- `CLAUDE.md` — locked technology decisions: `unpdf` for PDF (and the explicit ban on `pdf-parse` / `pdfjs-dist`), `js-tiktoken` with `cl100k_base` for token counting, `export const runtime = 'nodejs'` mandatory on RAG routes, Vercel's 4.5 MB body cap and 300 s duration ceiling, the "all RAG logic in `lib/rag/`" rule.

### Phase definition
- `.planning/ROADMAP.md` — Phase 2 section: goal, the five success criteria, and the EXIT GATE (a human reading Bulgarian extracted text on a Vercel preview deployment).
- `.planning/REQUIREMENTS.md` — FOUND-07, DOC-02, EXT-01…EXT-06, CHUNK-01…CHUNK-03, plus the Out of Scope table.

### Known failure modes
- `.planning/research/PITFALLS.md` §Pitfall 2 — chunking by character count silently halves effective chunk size for Bulgarian.
- `.planning/research/PITFALLS.md` §Pitfall 3 — splitting mid-sentence and discarding structure; the Bulgarian abbreviation caveat and the heading-prepending win.
- `.planning/research/PITFALLS.md` §Pitfall 8 — PDF libraries that assume a browser or a filesystem and break only on Vercel.
- `.planning/research/PITFALLS.md` §Pitfall 9 — the 4.5 MB body limit and the inline-processing time budget.
- `.planning/research/PITFALLS.md` §Pitfall 15 — Unicode normalisation and Cyrillic mojibake from PDF extraction.

### Existing code that constrains this phase
- `supabase/migrations/0001_init.sql` — the `chunks` table this phase writes to. Every column it must fill already exists (`chunk_index`, `content`, `token_count`, `page_from`, `page_to`, `heading_path`, `char_start`, `char_end`, `content_hash`), `embedding` is nullable by design, and `documents_failed_has_reason` enforces D-18. **No migration should be needed in Phase 2** — if the plan wants one, that is a signal to re-read this file first.
- `lib/rag/config.ts` — where every constant from D-12 belongs.
- `lib/rag/errors.ts` — the `RagError` contract: `message` is user-facing and safe to render, `cause` is server-log-only.
- `lib/rag/store/documents.ts` — the store pattern: explicit column lists (never `select('*')`), `getTenantId()` resolved inside each function so no call site can pass or forget a tenant, `.eq('tenant_id', …)` on every query as the tenancy boundary.
- `lib/rag/index.ts` — the only import surface for route handlers; new extraction/chunking exports go through here.
- `app/api/documents/upload-url/route.ts` — the route-handler shape to mirror (zod validation, `RagError` → HTTP status, no payload echoed back on error).
- `components/upload/UploadDropzone.tsx` and `components/upload/DocumentList.tsx` / `StatusPill.tsx` — where D-01, D-03 and D-04 land in the UI.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `RagError` + `toHttpStatus` — the failure path for D-17/D-18 already exists; Phase 2 adds codes if needed (e.g. `EXTRACTION`), it does not invent a second error type.
- `getTenantId()` (`lib/rag/tenant.ts`) — single source of tenancy; chunk writes must go through the same discipline.
- `StatusPill` — already renders the four statuses; needs an active/spinner treatment for D-03.
- `tests/ts-resolve.mjs` — lets `node --test` import real `.ts` source with extensionless imports, so extraction and chunking can be unit-tested against the actual modules.
- `scripts/db-verify.mjs` — the pattern for asserting schema state without Docker.

### Established Patterns
- Route handlers import **only** from the `lib/rag` barrel, never from `lib/rag/store/*` directly.
- Client components import `@/lib/rag/config` directly and never the barrel — the barrel re-exports `server-only` modules and pulling it into a client bundle is a hard build error. Types still come via `import type`, which is erased.
- `supabase-js` select column lists must be single unbroken string literals; concatenation collapses the inferred row type to `GenericStringError`.
- All UI copy is Bulgarian.

### Integration Points
- `POST /api/documents/{id}/process` — the new route. Does not exist yet; it is the missing link in the whole pipeline.
- `chunks` table — first writer in the project. `embedding` stays NULL until Phase 3.
- `documents` columns first written here: `page_count`, `char_count`, `chunk_count`, `language`, `processed_at`, `error_message`, and the `status` transitions.
- `/documents/[id]` — new page; `app/(dashboard)/documents/page.tsx` is its sibling and its list rows become links.

</code_context>

<specifics>
## Specific Ideas

- The phase's EXIT GATE is explicitly **not** a unit test: a human opens a Vercel **preview deployment**, uploads a real Bulgarian PDF, opens `/documents/[id]` and reads the extracted Cyrillic. Both major failure modes here are silent, and one of them only appears in the deployed environment. Plans must produce something a human can read on a deployed URL, not just green tests.
- Success Criterion #3 needs a **comparable Bulgarian and English document** processed and their token histograms compared. The debug view's summary header (D-24) is what makes that a two-minute check.
- The `documents_failed_has_reason` check constraint means a `failed` write without `error_message` throws at the database. Treat that as a feature — it is the schema enforcing D-18.

</specifics>

<deferred>
## Deferred Ideas

- **OCR for scanned PDFs** — ING-01, Milestone 2. Phase 2's job is only to detect and report the condition (D-13), never to work around it.
- **Background job queue** — QUAL-04, Milestone 2. The `status` column and the `/process` endpoint keep this a handler swap rather than a migration.
- **Per-stage progress reporting** ("Извличане…" → "Нарязване…") — considered and rejected for D-03; it needs an extra column or intermediate writes for a small demo gain.
- **Synthetic page numbers for DOCX/TXT/MD** — considered and rejected in D-20. Revisit only if Phase 4 citations feel weak without a locator.
- **Different chunk targets per language** — considered and rejected in D-09. Revisit only if the Phase 3 Bulgarian retrieval gate (recall@5 ≥ 0.8) fails and chunk size is identified as the cause.
- **Automatic retry on transient failure** — considered and rejected in D-04 in favour of an explicit user-triggered retry.

</deferred>

---

*Phase: 02-text-extraction-chunking*
*Context gathered: 2026-08-10*

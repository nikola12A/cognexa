# Phase 2: Text Extraction & Chunking - Research

**Researched:** 2026-08-10
**Domain:** Serverless multilingual (Bulgarian + English) document text extraction and token-measured chunking on Next.js 16 / Vercel Node 22 / Supabase
**Confidence:** HIGH — the load-bearing findings were measured locally against real Bulgarian PDFs and the actual library versions, not inferred from training data.

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Processing trigger and lifecycle**

- **D-01:** The browser triggers processing. After the signed-URL PUT to Storage succeeds, `UploadDropzone` calls `POST /api/documents/{id}/process` **fire-and-forget** — it does not await the response or block the UI. The documents list reports progress.
- **D-02:** `/api/documents/[id]/process/route.ts` declares `export const maxDuration = 300` and `export const runtime = 'nodejs'` explicitly (FOUND-07). 300 s is the Hobby + Fluid Compute ceiling and is effectively free — billing is by active CPU, so time spent waiting on I/O costs almost nothing.
- **D-03:** The documents list polls `GET /api/documents` roughly every 2 s **while any document is `uploaded` or `processing`**, and stops polling once every document is `ready` or `failed`. The existing `StatusPill` gains a spinning/active state; no new status column is introduced (no per-stage progress).
- **D-04:** A `failed` row shows a **"Опитай пак"** button that re-calls `POST /api/documents/{id}/process`. The file is already in Storage, so a retry costs nothing — and without it the only escape is delete-and-re-upload, which `content_hash` (DOC-05) makes awkward.
- **D-05:** **Stale guard.** `/process` accepts a document in `processing` only if its `updated_at` is older than `PROCESSING_STALE_AFTER_MS` (10 minutes) — otherwise it refuses with "Документът вече се обработва." 10 min sits clear of the 300 s ceiling, so a genuinely-running job is never stolen. The UI shows "Опитай пак" on a `processing` row that has passed the same threshold. This is what closes the "endless spinner" failure mode in Success Criterion #4.
- **D-06:** Re-processing is **idempotent**: `/process` deletes the document's existing `chunks` rows before writing new ones, and resets `chunk_count`. A retry can never leave a mix of old and new chunks.
- **D-07:** Status transitions are `uploaded → processing → ready` or `uploaded → processing → failed` (DOC-02). `processed_at` is stamped on both terminal states.

**Chunking**

- **D-08:** Target **~500 tokens per chunk with 15 % overlap (~75 tokens)**, measured with `js-tiktoken` / `cl100k_base` — the tokenizer that `text-embedding-3-small` actually uses. Sits in the 400–600 band the research recommends for policy documents, price lists and FAQs.
- **D-09:** **The same numbers apply to Bulgarian and English.** One parameter, one behaviour. This is also what makes Success Criterion #3 checkable — it asks that the token histograms of a comparable Bulgarian and English document be of the same order, which two different targets would make untestable by construction.
- **D-10:** **Sentence boundaries:** `Intl.Segmenter(locale, { granularity: 'sentence' })` — built into Node 22, no new dependency, and it handles decimals and abbreviations far better than a regex — **plus a Bulgarian abbreviation guard list as a backstop** (`г.`, `гр.`, `ул.`, `бул.`, `т.е.`, `т.н.`, `лв.`, `др.`, `проф.`, `доц.`, `инж.`, `чл.`, `ал.`, and similar). The guard list catches whatever the platform's ICU build misses, so behaviour does not depend on which ICU version Vercel ships.
- **D-11:** **Split hierarchy:** paragraph (`\n\n`) → sentence → hard token window only as a last resort. No chunk may begin or end mid-word.
- **D-12:** Every number above lives as a named constant in `lib/rag/config.ts`. No call site may inline any of them — the rule already established in Phase 1.

**Failure policy**

- **D-13:** **"No text layer"** is decided by a threshold on **average characters per page**: below `MIN_CHARS_PER_PAGE` (~50) the document is `failed`. A strict zero-character test would let a scanned PDF whose only extractable text is page numbers pass through as `ready` with three meaningless chunks.
- **D-14:** **Mojibake** is decided by the **ratio of suspicious characters to total text**: U+FFFD (`�`) *plus* the sequences typical of Cyrillic decoded through the wrong codepage (`Ð`, `Ñ`, `Ã`, `Ò` acting as lead bytes). Over the threshold → `failed`. Counting only U+FFFD would miss the most common failure, where cp1251 read as latin-1 produces `ÐŸÑ€Ð¸Ð²ÐµÑ‚` — every character valid Unicode, none of it Bulgarian.
- **D-15:** Extracted text is **NFC-normalised** before any measurement, chunking or hashing.
- **D-16:** **Partial extraction is `ready`, not `failed`.** If some pages yield no text (scanned annexes inside an otherwise digital PDF), those pages simply produce no chunks. The count and the page numbers of the empty pages are recorded and surfaced in the debug view, so the loss is visible rather than silent.
- **D-17:** **Failure messages state the cause and the next step**, in Bulgarian. E.g. „Не е открит текстов слой — този PDF изглежда е сканиран. Опитайте с файл, в който текстът може да се маркира." They are centralised in `lib/rag/`, not written inline at throw sites.
- **D-18:** Failures travel as `RagError` (the Phase 1 pattern: user-facing `message`, internal detail on `cause`, logged server-side only). The same user-facing text is written to `documents.error_message` — the schema's `documents_failed_has_reason` check constraint already makes a reasonless failure impossible at the database level.

**Structure, pages and language**

- **D-19:** **`heading_path` is captured for all three format families.** Markdown from `#` levels, DOCX from its Heading styles, PDF from a heuristic (short line, followed by a blank line, no terminating period). Stored as a readable path, e.g. `Раздел 4 > Връщане на стоки`. The research calls prepending the heading to embedded text "the single cheapest retrieval-quality win in the whole pipeline", and STATE.md records that retrofitting it means re-extracting and re-embedding every document.
- **D-20:** **`page_from` / `page_to` carry real page numbers for PDF and `null` for DOCX, TXT and Markdown.** Those formats have no pages; the columns are already nullable and the UI renders `—`. No synthetic page numbering — a citation reading "стр. 7" that corresponds to nothing the user can find in the file is worse than no number.
- **D-21:** PDF extraction is **page-by-page**, so page attribution is exact rather than reconstructed. A chunk that spans a page break records `page_from` < `page_to`.
- **D-22:** **`documents.language` is populated in this phase** with `'bg'` or `'en'`, by a Cyrillic/Latin character-ratio heuristic — a few lines, no dependency. Phase 3 must calibrate the relevance threshold separately for Bulgarian and English, and without this column it has no way to group documents by language.

**Debug view**

- **D-23:** The chunk debug view lives at **`/documents/[id]`** — reached by clicking a document in the existing list, already behind the Phase 1 password gate. Phase 3 can extend the same page with embedding status rather than building a second one.
- **D-24:** It shows a **summary header** (page count, chunk count, character count, token distribution min / mean / max, detected language, empty-page count) **and a table of every chunk**: ordinal position, page, token count, `heading_path`, full text. The token distribution in the header is what closes Success Criterion #3 without a hand-written SQL query, and full chunk text is what makes Cyrillic mojibake visible to a human on the deployed preview — the phase's EXIT GATE.

**DOCX extraction library**

- **D-25:** **Deferred to research, with hard criteria.** The chosen library must: pull in **zero native binaries**, keep the function bundle small, run on Vercel Node 22, and **expose Heading styles** — without that last one, `heading_path` for DOCX (D-19) is not implementable. `mammoth` is the obvious candidate but must be justified against alternatives, including reading the DOCX zip/XML directly with no dependency at all.

### Claude's Discretion

- The exact numeric thresholds behind D-13 and D-14 — pick defensible values, write them as named constants in `lib/rag/config.ts`, and state the reasoning in the plan.
- The exact Bulgarian wording of each failure message (following the D-17 shape).
- Module layout under `lib/rag/` (e.g. `extract/` and `chunk/` submodules) and how the public surface is re-exported through `lib/rag/index.ts`.
- Test structure — the Phase 1 harness (`node --test` with `tests/ts-resolve.mjs`) is the pattern to follow.
- Whether extraction and chunking run as one pass or two inside the same request.

### Deferred Ideas (OUT OF SCOPE)

- **OCR for scanned PDFs** — ING-01, Milestone 2. Phase 2's job is only to detect and report the condition (D-13), never to work around it.
- **Background job queue** — QUAL-04, Milestone 2. The `status` column and the `/process` endpoint keep this a handler swap rather than a migration.
- **Per-stage progress reporting** ("Извличане…" → "Нарязване…") — considered and rejected for D-03.
- **Synthetic page numbers for DOCX/TXT/MD** — considered and rejected in D-20.
- **Different chunk targets per language** — considered and rejected in D-09.
- **Automatic retry on transient failure** — considered and rejected in D-04 in favour of an explicit user-triggered retry.
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| FOUND-07 | Functions that process documents declare an explicit `maxDuration` | § Platform Budget — verified Hobby ceiling is 300 s default **and** maximum with Fluid Compute; `export const maxDuration = 300` is the Next 16 route-segment form |
| DOC-02 | `documents.status` moves `uploaded → processing → ready → failed` | § Lifecycle & Concurrency — conditional-claim UPDATE pattern, stale guard PostgREST `.or()` syntax, `documents_failed_has_reason` interaction |
| EXT-01 | Text extracted from PDFs with a text layer | § PDF Extraction — `unpdf@1.8.0` verified end-to-end against three real Bulgarian PDFs; benign log warnings catalogued |
| EXT-02 | Text extracted from DOCX | § DOCX Extraction — D-25 resolved: `mammoth@1.12.1` `convertToHtml`; `convertToMarkdown` **rejected with evidence** |
| EXT-03 | Text extracted from TXT and Markdown | § Plain-Text Decoding — cp1251 detection via `TextDecoder('utf-8',{fatal:true})`, verified |
| EXT-04 | No-text file → `failed` with a "no text layer" message, never spinning | § Failure Gates — measured chars/page on real docs (625–3 397) validates `MIN_CHARS_PER_PAGE` |
| EXT-05 | Page boundaries captured so every chunk knows its page | § PDF Extraction — `extractText(pdf, { mergePages: false })` returns `string[]`; prototype produced 18/75 chunks spanning a page break |
| EXT-06 | Text NFC-normalised; mojibake → `failed` not `ready` | § Normalisation & Mojibake — bigram detector measured at 0.000 on clean BG/EN/FR vs 0.370 on real mojibake |
| CHUNK-01 | Chunks sized by **token** count, not characters | § Tokenisation — measured BG 2.13 vs EN 4.53 chars/token with `cl100k_base`; `js-tiktoken/lite` + subpath ranks import |
| CHUNK-02 | Chunk stored with document ref, ordinal, page, text | § Writing Chunks — `ChunkInsert` shape from generated types; batch insert; idempotent replace |
| CHUNK-03 | Chunk boundaries respect sentence structure in BG and EN | § Sentence Segmentation — **`Intl.Segmenter` alone fails**; measured evidence, plus the mandatory PDF de-wrap pass |
</phase_requirements>

---

## Summary

Three findings dominate this phase, and all three were measured rather than assumed.

**First — the extraction stack is sound and fast.** `unpdf@1.8.0` was run against three real, publicly published Bulgarian PDFs (a civil contract, an accountancy template and a 15-page National Assembly procurement contract). Cyrillic came out clean in every case: zero U+FFFD, zero soft hyphens, zero ligatures, already NFC-normalised. A 15-page / 43 000-character document parsed and extracted in **194 ms**. The whole Phase 2 pipeline for a 30-page document is a ~2 second job inside a 300 second budget, so `maxDuration` is a correctness declaration (FOUND-07), not a performance necessity. `mammoth@1.12.1` reproduces Word Heading 1/2 as `<h1>/<h2>` with Cyrillic intact and pulls in **zero native binaries** — D-25 resolves to `mammoth` via `convertToHtml`. Its `convertToMarkdown` output must be rejected: it backslash-escapes every period and hyphen (`14\-дневен`, `1250\.50`), which would be embedded and shown to users.

**Second — two of the locked decisions rest on assumptions the measurements contradict, and the plan must adapt.** D-11 assumes PDF text contains `\n\n` paragraph breaks: across all three real PDFs there were **exactly zero**. unpdf emits one `\n` per *visual line* and only applies whitespace/blank-line normalisation when `mergePages: true` — which the page-by-page mode required by D-21 cannot use. D-10 assumes `Intl.Segmenter` "handles abbreviations far better than a regex": it does not handle them **at all**. It split `в гр. София`, `доц. Петров`, `Prof. Ivanov` and `excl. VAT`, and produced byte-identical output for locales `bg`, `en` and `und` — V8 does not wire CLDR sentence-break suppression sets into `Intl.Segmenter`. Feeding raw PDF text straight to the segmenter produced **68 fragments** on a page that actually holds **13 paragraphs**, many of them ending mid-sentence — a direct violation of CHUNK-03 and Success Criterion #3. Both problems are fixed by the same two additions: a **line de-wrapping pass before segmentation** and an **abbreviation-merge pass after it**. With both in place, a prototype over the real 15-page Bulgarian contract produced 75 chunks at min 199 / mean 442 / max 506 tokens, 18 of them correctly spanning a page break, and only 4 not terminating on sentence punctuation (headings).

**Third — the silent-corruption gates are cheap and can be made precise.** The classic Bulgarian mojibake (UTF-8 read as cp1252) yields **zero** U+FFFD characters, confirming D-14's rationale. A naive "suspicious Latin-1 character ratio" scores 0.118 on ordinary accented French/German and 0.519 on real mojibake — workable but sloppy. A **bigram test** — `Ð` or `Ñ` immediately followed by a character in the cp1252 image of bytes 0x80–0xBF — scores **0.000** on clean Bulgarian, English *and* accented French, and **0.370** on real mojibake. That is a clean separation with no false-positive band, and it is four lines of code.

**Primary recommendation:** Build `lib/rag/extract/` around `unpdf` (page array) + `mammoth.convertToHtml` (DOCX) + `TextDecoder` with UTF-8-fatal→cp1251 fallback (TXT/MD), funnel every format into a common `ExtractedDocument { pages: {pageNumber, blocks: {text, headingPath}[]}[] }` shape after a shared normalise-and-de-wrap step, then chunk with `js-tiktoken/lite` + `js-tiktoken/ranks/cl100k_base` over de-wrapped paragraphs → abbreviation-merged sentences → hard token window. Add `serverExternalPackages: ['unpdf', 'mammoth']` to `next.config.ts` before writing any extraction code.

---

## Standard Stack

### Core (new dependencies for this phase)

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `unpdf` | `1.8.0` (published 2026-07-24) | PDF → per-page text and per-item font metrics | Locked in CLAUDE.md. Verified: 2.14 MB unpacked, **zero runtime dependencies**, `@napi-rs/canvas` is an *optional peer* so npm never installs it. `engines: node >=22`. Extracted three real Bulgarian PDFs with zero corruption. |
| `mammoth` | `1.12.1` (published 2026-08-09) | DOCX → HTML with Heading styles preserved | Resolves D-25. Ten transitive deps, **all pure JS, zero native binaries**, ~6.5 MB installed, `npm audit` clean (0 vulnerabilities). Only candidate that satisfies D-19's heading requirement out of the box. |
| `js-tiktoken` | `1.0.21` | Token counting with `cl100k_base` | Locked in CLAUDE.md. Pure JS, no WASM. **Import via subpaths** — see Installation below. |

### Already present (no action)

| Capability | Provided by | Note |
|------------|-------------|------|
| Sentence segmentation | `Intl.Segmenter` (Node built-in) | No dependency. But see the Pitfalls section — it needs a wrapper, not a bare call. |
| Encoding detection/decoding | `TextDecoder` (Node built-in) | `windows-1251`, `utf-16le`, `iso-8859-5`, `koi8-r`, `windows-1252` all verified available on this Node build. |
| Chunk content hashing | `node:crypto` `createHash('sha256')` | Phase 1 hashes file bytes in the browser via Web Crypto; the server side is free to use `node:crypto`. |
| Zip/XML for DOCX | bundled inside `mammoth` (`jszip`, `@xmldom/xmldom`) | No separate install. |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `mammoth` | Hand-rolled unzip + `word/document.xml` parse | Node has no built-in zip reader, so you would write a ZIP central-directory reader on `zlib.inflateRaw` (~80 lines) **plus** an XML walker, then re-implement style-name → heading mapping (Word stores localized style names), numbering, tables, hyperlinks, footnotes and `<w:br>`. Zero dependency saved is not worth 300 lines of format archaeology. Reject. |
| `mammoth.convertToHtml` | `mammoth.convertToMarkdown` | **Measured and rejected.** Output was `Стоката се връща в 14\-дневен срок ... 1250\.50 лв\.` — backslash-escapes every `.` and `-`. Those escapes would be embedded, hashed and rendered to users. |
| `mammoth.convertToHtml` | `mammoth.extractRawText` | Verified: returns plain text with headings indistinguishable from paragraphs. Makes D-19 unimplementable for DOCX. |
| `unpdf` `extractText` | `unpdf` `extractTextItems` | `extractTextItems` returns per-item `fontSize`, `x`, `y`, `hasEOL`. **Use both** — see the PDF heading heuristic below. Pass one `getDocumentProxy` to both so the file is parsed once. |
| `js-tiktoken` main entry | `js-tiktoken/lite` + `js-tiktoken/ranks/cl100k_base` | Main entry `dist/index.js` is **5.4 MB** — it inlines all six rank tables. The subpath import pulls only cl100k (1.06 MB). Use the subpaths. |
| `Intl.Segmenter` | An abbreviation-aware regex splitter | Neither works alone. Use Segmenter **plus** an abbreviation merge — see Pattern 3. |

**Installation:**

```bash
npm install unpdf@1.8.0 mammoth@1.12.1 js-tiktoken@1.0.21
```

No `@types/*` needed — all three ship their own declarations.

**Version verification performed 2026-08-10** via `npm view <pkg> version time.modified dist.unpackedSize dependencies engines`, and by installing all three into a scratch project and executing them.

**Required `next.config.ts` change:**

```ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Next 16 bundles route-handler dependencies with Turbopack by default.
  // Neither package is on Next's built-in auto-externalise list, and mammoth has a
  // documented Turbopack failure ("Bug: uncompressed data size mismatch",
  // vercel/next.js#72863) when its jszip inflate path is bundled.
  serverExternalPackages: ['unpdf', 'mammoth'],
};

export default nextConfig;
```

---

## Architecture Patterns

### Recommended Structure

```
lib/rag/
├── config.ts                  # + every Phase 2 constant (D-12)
├── errors.ts                  # + 'EXTRACTION' RagErrorCode
├── messages.ts                # NEW — Bulgarian failure copy (D-17)
├── text/
│   ├── normalize.ts           # NFC, whitespace, zero-width, soft hyphen, line endings
│   ├── dewrap.ts              # visual lines -> paragraphs (PDF-critical)
│   ├── sentences.ts           # Intl.Segmenter + abbreviation merge (BG + EN)
│   ├── tokens.ts              # memoised Tiktoken singleton
│   ├── language.ts            # D-22 Cyrillic/Latin ratio
│   └── integrity.ts           # D-13 chars/page + D-14 mojibake gates
├── extract/
│   ├── types.ts               # ExtractedDocument / ExtractedPage / Block
│   ├── pdf.ts                 # unpdf
│   ├── docx.ts                # mammoth -> html -> blocks
│   ├── text.ts                # txt + md (decoding + markdown headings)
│   └── index.ts               # extractDocument(bytes, mimeType) dispatch
├── chunk/
│   └── index.ts               # chunkDocument(extracted) -> ChunkDraft[]
└── store/
    ├── documents.ts           # + claimForProcessing / markReady / markFailed
    └── chunks.ts              # NEW — replaceChunks / listChunks
```

`lib/rag/index.ts` re-exports only what the route handlers and the debug page need: `extractDocument`, `chunkDocument`, `claimForProcessing`, `markReady`, `markFailed`, `replaceChunks`, `listChunks`, plus the new types and constants. Everything under `text/` stays internal — except `normalizeExtractedText`, which **Phase 4 must reuse for the user's query** (PITFALLS Pitfall 15: corpus and query must be normalised identically). Export it now with that comment attached.

Files under `text/` must import **nothing** from `store/` and must not import `server-only` — that keeps them unit-testable through `tests/ts-resolve.mjs` exactly like `store/paths.ts`.

---

### Pattern 1: PDF extraction — one parse, two views

```ts
// Source: measured against unpdf@1.8.0 dist/index.mjs and three real Bulgarian PDFs
import { getDocumentProxy, extractText, extractTextItems } from 'unpdf';

const pdf = await getDocumentProxy(new Uint8Array(bytes));
try {
  // Page-by-page (D-21). NOTE: with mergePages:false unpdf does NOT normalise
  // whitespace — that only happens inside normalizeMergedText, which is reached
  // only when mergePages is true. Normalising is our job.
  const { totalPages, text } = await extractText(pdf, { mergePages: false }); // text: string[]
  // Per-item font metrics for the heading heuristic.
  const { items } = await extractTextItems(pdf); // items: StructuredTextItem[][]
  ...
} finally {
  await pdf.destroy();
}
```

`withDocument` inside unpdf destroys only proxies **it** created; a caller-supplied proxy is the caller's responsibility. Passing one proxy to both calls avoids parsing the file twice.

`StructuredTextItem` gives `{ str, x, y, width, height, fontSize, fontFamily, dir, hasEOL }`.

### Pattern 2: The de-wrap pass (mandatory for PDF, harmless elsewhere)

PDF text has one `\n` per *visual line* and no blank lines. Measured on `Приложение №6` p.2: **48 raw lines → 13 real paragraphs**. Without this pass the sentence segmenter produced 68 fragments, most of them ending mid-sentence.

```ts
// Verified on 3 real Bulgarian PDFs
const ENDS_SENTENCE = /[.!?:;»”"']\s*$/u;
const LIST_START = /^\s*(?:[-–—•*]|\(?\d+[.)]|\([a-zа-я0-9]+\)|Чл\.|§|[IVXLC]+\.)\s/u;

export function dewrapLines(pageText: string): string[] {
  const paragraphs: string[] = [];
  let current = '';
  for (const raw of pageText.split('\n')) {
    const line = raw.replace(/[^\S\n]+/g, ' ').trim();
    if (!line) { if (current) { paragraphs.push(current); current = ''; } continue; }
    if (!current) { current = line; continue; }
    if (LIST_START.test(line) || ENDS_SENTENCE.test(current)) {
      paragraphs.push(current);
      current = line;
    } else if (current.endsWith('-')) {
      current = current.slice(0, -1) + line;   // de-hyphenate a wrapped word
    } else {
      current += ' ' + line;
    }
  }
  if (current) paragraphs.push(current);
  return paragraphs;
}
```

This is the concrete implementation of D-11's "paragraph" tier. For DOCX and Markdown the paragraph tier comes from the format itself (`<p>` / `\n\n`), so de-wrapping is a no-op there.

### Pattern 3: Sentence segmentation that actually works in Bulgarian

```ts
// Source: measured. Intl.Segmenter output is IDENTICAL for locales 'bg', 'en' and 'und'
// — V8 does not apply CLDR sentence-break suppression sets. The merge pass IS the
// abbreviation handling, not a backstop.
const SEGMENTER = new Intl.Segmenter('bg', { granularity: 'sentence' });

const BG_ABBR = new Set(['г','гр','с','ул','бул','пл','кв','обл','общ','ж.к','т.е','т.н','т.нар',
  'лв','др','проф','доц','инж','арх','д-р','чл','ал','т','бр','стр','вкл','напр','сл','мин','макс',
  'ср','ок','изд','ред','св','ап','ет','бл','вх','ЕИК','ДДС','№']);
const EN_ABBR = new Set(['Mr','Mrs','Ms','Dr','Prof','Inc','Ltd','Co','vs','etc','e.g','i.e','No',
  'Fig','approx','St','Jr','Sr','Ave','Rd','Sec','Art','p','pp','Vol','Ch']);
const ABBR_TAIL = /(?:^|[\s(«„"'])([\p{L}][\p{L}.\-]{0,6})\.\s*$/u;

export function splitSentences(paragraph: string): string[] {
  const out: string[] = [];
  for (const part of [...SEGMENTER.segment(paragraph)].map((s) => s.segment)) {
    const prev = out.at(-1);
    if (prev !== undefined) {
      const token = prev.match(ABBR_TAIL)?.[1];
      // A single letter is an initial ("Г. Иванов"); the sets cover the rest.
      if (token && (token.length === 1 || BG_ABBR.has(token) || EN_ABBR.has(token))) {
        out[out.length - 1] = prev + part;
        continue;
      }
    }
    out.push(part);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}
```

Both sets belong in `lib/rag/config.ts` per D-12.

### Pattern 4: PDF heading detection by font size, not by blank lines

D-19 specifies "short line, followed by a blank line, no terminating period". **There are no blank lines in unpdf's per-page output** — that half of the heuristic can never fire. Font size is available and clean:

| Real document, page 1 | fontSize → characters at that size |
|---|---|
| `Exported2.pdf` | `9.0 → 1381`, `11.0 → 39`, `13.0 → 18` (the 18 chars are `ГРАЖДАНСКИ ДОГОВОР`) |
| `GD_Izvurshena_rabota.pdf` | `12.0 → 1966`, `8.0 → 74` |
| `Prilojeneie_6_Prevodi.pdf` | `12.0 → 1618`, `14.0 → 77`, `10.0 → 277` |

Recommended rule: compute the **character-weighted modal font size** per document = body size. A line is a heading candidate when its items' font size exceeds body size (or the line is entirely bold/caps), the line is under ~90 characters, and it does not end in `.`. Fall back to "short + all-caps/no terminal period" when a PDF reports a single uniform font size. Cap `heading_path` at two levels (`H1 > H2`) so it stays readable, as D-19's example shows.

Note the observed noise: running headers/footers (`Стр. 2 от 15`, `Приложение №6`) appear on every page and will be absorbed into the first paragraph. Detecting lines that repeat on ≥60 % of pages and dropping them is a cheap optional improvement; it is not required by any Phase 2 requirement, so treat it as discretionary.

### Pattern 5: DOCX → blocks via mammoth HTML

```ts
// Verified: Word "Heading 1"/"Heading 2" -> <h1>/<h2>, Cyrillic intact, messages: []
import mammoth from 'mammoth';

const { value: html, messages } = await mammoth.convertToHtml({ buffer });
// html === '<h1>Раздел 4: Връщане на стоки</h1><p>Стоката се връща...</p><h2>4.1 Условия</h2>...'
```

mammoth's default output vocabulary is small and predictable: `h1`–`h6`, `p`, `ul`/`ol`/`li`, `table`/`tr`/`td`, `strong`, `em`, `a`, `br`, `img`, `sup`/`sub`. A ~40-line tag walker over that set is sufficient — do **not** add an HTML parser dependency. Decode the five XML entities (`&amp; &lt; &gt; &quot; &#39;`) and drop `<img>` (base64 data URIs would otherwise land in chunk text). `messages` is mammoth's warning channel (unrecognised styles) — log it, never fail on it.

`page_from`/`page_to` stay `null` for DOCX (D-20): the `.docx` format has no page concept; pagination is a rendering artefact.

### Pattern 6: TXT / Markdown decoding — cp1251 is a live risk for Bulgarian

```ts
// All decoders verified available on this Node build (full ICU).
export function decodeTextFile(bytes: Uint8Array): string {
  // UTF-16 BOMs first — TextDecoder('utf-8') would mangle them silently.
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    // Strict mode. TextDecoder strips a UTF-8 BOM automatically (verified).
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Real Bulgarian Cyrillic in cp1251 is invalid UTF-8 with overwhelming probability.
    return new TextDecoder('windows-1251').decode(bytes);
  }
}
```

Measured: cp1251 bytes for `Договорът е сключен...` throw under `{fatal:true}`, decode to `"Договорът е сключен..."` under `windows-1251`, and decode to a string of pure `�` under non-fatal UTF-8. Without this fallback, every legacy Windows-Bulgarian `.txt` would hit the mojibake gate and land in `failed` — technically "not silent", but a wrong outcome for a file the product can read perfectly.

Markdown headings are the `#`-level cascade; ATX headings only (`^#{1,6}\s`) is sufficient — Setext (`===`/`---`) is rare and `---` collides with front-matter/thematic breaks.

### Pattern 7: Lifecycle claim and stale guard

```ts
// One conditional UPDATE is the claim. If it matches nothing, someone else owns the doc.
const staleBefore = new Date(Date.now() - PROCESSING_STALE_AFTER_MS).toISOString();

const { data, error } = await ragClient()
  .from('documents')
  .update({ status: 'processing', error_message: null, processed_at: null })
  .eq('tenant_id', tenantId)
  .eq('id', id)
  .or(`status.eq.uploaded,status.eq.ready,status.eq.failed,and(status.eq.processing,updated_at.lt.${staleBefore})`)
  .select('id')
  .maybeSingle();

if (!error && !data) throw new RagError('CONFLICT', MESSAGES.alreadyProcessing);
```

Three things make this correct and are worth stating in the plan:

1. The `documents_touch_updated_at` trigger stamps `updated_at = now()` on **every** update, so the claim itself refreshes the stale clock. Since `PROCESSING_STALE_AFTER_MS` (10 min) exceeds `maxDuration` (300 s), a live job can never be stolen.
2. `error_message: null` must be part of the claim. Otherwise a retry that succeeds leaves the previous Bulgarian failure text on a `ready` row.
3. PostgREST `or` with a nested `and(...)` group is the documented syntax; the timestamp goes in unquoted ISO-8601 form.

`markFailed` must always write `error_message` — `documents_failed_has_reason` turns a forgotten message into a database error rather than a mute red pill.

### Pattern 8: Idempotent chunk replacement (D-06)

```ts
await ragClient().from('chunks').delete().eq('tenant_id', tenantId).eq('document_id', documentId);
await ragClient().from('chunks').insert(rows);   // rows: ChunkInsert[]
```

`ChunkInsert` (from the generated types) requires only `tenant_id`, `document_id`, `chunk_index`, `content`, `token_count`. Leave `embedding` **undefined** — not `null` — so Phase 3 owns it; `embedding_model` and `embedding_dims` have schema defaults.

Payload arithmetic from the prototype: a 15-page Bulgarian PDF produced 75 chunks × ~1 100 characters ≈ 90 KB of JSON. One `insert()` call. A `CHUNK_INSERT_BATCH_SIZE = 200` constant is still worth declaring, because Phase 3 adds 1 536 floats (~20 KB) per row and will need it.

Note honestly: `delete` and `insert` are two PostgREST round trips with no shared transaction. If the insert fails after the delete, the document has zero chunks — which is exactly why the `catch` must set `failed`, and why D-04's retry button exists. Do not paper over this with a migration; CONTEXT.md is explicit that Phase 2 needs none.

### Anti-Patterns to Avoid

- **Passing raw `extractText(..., {mergePages:false})` output to `Intl.Segmenter`.** Produces line fragments, not sentences. Measured: 68 vs 13.
- **Trusting `mergePages: true` because "unpdf normalises it".** It does — and destroys the page boundaries EXT-05 requires.
- **`import { getEncoding } from 'js-tiktoken'`.** Pulls 5.4 MB of rank tables. Use `js-tiktoken/lite` + `js-tiktoken/ranks/cl100k_base`.
- **Constructing `new Tiktoken(ranks)` per request.** Measured 133 ms of setup. Module-level singleton.
- **Treating pdf.js console warnings as failures.** See Pitfall 5.
- **Writing English `RagError` messages for Phase 2.** Phase 1's messages are English but `DocumentList`/`StatusPill` render them verbatim to a Bulgarian user; D-17 requires Bulgarian. Put the new copy in `lib/rag/messages.ts` and note the inconsistency rather than silently widening it.
- **`select('*')` on `chunks` for the debug view.** The Phase 1 store rule; `content` alone can be large, and `embedding` must never travel to the browser.
- **Making `/documents/[id]` a client component that fetches.** It is a server component behind the same password gate; `getDocument` + `listChunks` server-side, exactly like `app/(dashboard)/documents/page.tsx`.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| DOCX unpacking + heading styles | ZIP reader on `zlib.inflateRaw` + XML walker + style-name resolution | `mammoth.convertToHtml` | Word stores *localized* style names and numbering definitions; mammoth already resolves them, handles tables/footnotes/hyperlinks, and adds zero native binaries. |
| PDF text layer | Anything touching `pdfjs-dist` or `canvas` directly | `unpdf` | Banned project-wide (CLAUDE.md). `pdfjs-dist` is 34.5 MB and assumes DOM globals; `pdf-parse@2` drags in `@napi-rs/canvas`. |
| Token counting | chars ÷ 4, or a WASM tokenizer | `js-tiktoken` `cl100k_base` | The estimate is off by **2.1×** between Bulgarian and English (measured). WASM adds cold-start cost on Vercel. |
| Encoding detection | `jschardet` / `chardet` | `TextDecoder('utf-8',{fatal:true})` + cp1251 fallback | For a BG/EN corpus the fatal-UTF-8 probe is deterministic and dependency-free; statistical detectors are probabilistic and larger. |
| Word/sentence boundaries | A `. ` regex | `Intl.Segmenter` + abbreviation merge | The regex breaks on `1250.50`, `т.е.`, `чл. 5`. Segmenter fixes the numeric cases; the merge fixes the abbreviations. Neither alone is enough. |
| Unicode normalisation | Custom character maps | `String.prototype.normalize('NFC')` | One call. Must be the *same* call Phase 4 applies to the query. |

**Key insight:** Every one of these has a silent failure mode. A hand-rolled variant does not throw — it quietly produces slightly-wrong text, which is embedded, retrieved and cited. That is the exact class of bug this phase's human EXIT GATE exists to catch, and the cheapest way to not need the gate is to not write the code.

---

## Measured Evidence

All figures produced 2026-08-10 on the pinned versions, against publicly published Bulgarian documents.

### Tokenisation (`js-tiktoken@1.0.21`, `cl100k_base`)

| Text | Characters | Tokens | chars/token |
|------|-----------:|-------:|------------:|
| Bulgarian contract sentence | 204 | 96 | **2.13** |
| English equivalent | 213 | 47 | **4.53** |

Per-word fragmentation: `Договорът` → 6 tokens (`Д|ог|ов|ор|ъ|т`), `неустойка` → 4, `Здравейте` → 5, versus `contract` → 1, `penalty` → 2.

Throughput: `new Tiktoken(cl100k_base)` init **133 ms** (one-time); encoding 81 600 Bulgarian characters **195 ms**.

**Consequence for Success Criterion #3:** because chunking is token-measured with one target (D-08/D-09), the *token* histograms of a Bulgarian and an English document will be near-identical — that is the proof the criterion asks for. Their *character* counts will differ by ~2.1×, and a Bulgarian translation of an English document will yield roughly **2.1× as many chunks**. The debug view must therefore show a token distribution (D-24 already requires it); showing chunk counts alone would look like a failure when it is the correct behaviour.

### PDF extraction (`unpdf@1.8.0`)

| Document | Pages | Chars | Avg chars/page | Parse+extract | U+FFFD | soft hyphens | zero-width | ligatures | NFC already? |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `Exported2.pdf` (civil contract) | 3 | 4 749 | 1 583 | 95 ms | 0 | 0 | 0 | 0 | yes |
| `GD_Izvurshena_rabota.pdf` | 3 | 5 449 | 1 816 | 41 ms | 0 | 0 | 0 | 0 | yes |
| `Prilojeneie_6_Prevodi.pdf` (National Assembly) | 15 | 43 171 | 2 878 | 194 ms | 0 | 0 | 0 | 0 | yes |

`"\n\n"` occurrences across all three documents: **0**. `"\n"` occurrences: 76, 77, 707 respectively — i.e. one per visual line.

### End-to-end prototype (extract → de-wrap → segment → pack) on the 15-page contract

```
pages=15  chars=43171  sentence units=415  chunks=75
token count: min=199  mean=442  max=506        (target 500, overlap 75)
chunks spanning a page break: 18 / 75
chunks not ending on sentence punctuation: 4 / 75   (all headings)
```

Sample chunk 3, pages 1–2, 490 tokens:
`"на основание чл. 112 и следващите от глава тринадесета, раздел II от Закона за обществените поръчки („ЗОП“) се сключи този договор („Договора/Договорът“) за следното: I. ПРЕДМЕТ НА ДОГОВОРА Чл. 1. (1) ВЪЗЛОЖИТЕЛЯТ възлага, а ИЗПЪЛНИТЕЛЯТ приема да предоставя, ..."`

This is the shape the plan should expect the debug view to show, and it is what a human reads at the EXIT GATE.

### Mojibake detection

| Sample | U+FFFD ratio | Naive Latin-1 ratio | **Bigram ratio** |
|---|---:|---:|---:|
| Clean Bulgarian | 0.000 | 0.000 | **0.000** |
| Clean English | 0.000 | 0.000 | **0.000** |
| Clean accented French/German | 0.000 | **0.118** ← false positive | **0.000** |
| Bulgarian + English technical terms | 0.000 | 0.000 | **0.000** |
| cp1251 read as UTF-8 | **0.632** | 0.000 | 0.000 |
| **UTF-8 read as cp1252 (the classic)** | **0.000** | 0.519 | **0.370** |
| Mostly-English doc with one corrupt phrase | 0.000 | — | **0.065** |

Confirms D-14 exactly: the most common Bulgarian corruption produces **zero** replacement characters. Both gates are required.

### Sentence segmentation (`Intl.Segmenter`)

Input: `"Договорът е сключен на 12 март 2024 г. в гр. София, ул. Витоша 15. Цената е 1250.50 лв. без ДДС. Срокът за връщане е 14 дни, т.е. до 26 март. Проф. Иванов и доц. Петров подписаха документа."`

Bare `Intl.Segmenter('bg')` produced 9 segments including `"в гр. "` | `"София, ул. "` | `"Витоша 15. "` and `"Проф. "` | `"Иванов и доц. "` | `"Петров подписаха документа. "`.

`Intl.Segmenter('en')` failed identically on English: `"excl. "` | `"VAT. "`, `"Prof. "` | `"Ivanov and Dr. "` | `"Petrov signed it."`.

Output for locales `bg`, `en` and `und` was **byte-identical**, and `Intl.Segmenter.supportedLocalesOf(['bg'])` returns `['bg']` — the locale is accepted but changes nothing for sentence granularity.

What Segmenter **does** get right: decimals (`1250.50`), internal-dot abbreviations (`т.е.`), quotes (`„Да."`), and it treats `\n` as a break — useful for headings and list items.

---

## Common Pitfalls

### Pitfall 1: `Intl.Segmenter` does not handle abbreviations — in either language

**What goes wrong:** Chunks end after `в гр.` and the next chunk starts with `София`. CHUNK-03 and Success Criterion #3 fail, and the failure is invisible unless someone reads chunk text.
**Why it happens:** V8 exposes ICU's sentence BreakIterator but not CLDR's per-locale suppression sets, so no abbreviation exception list is applied at any locale.
**How to avoid:** Pattern 3 — post-merge on a BG + EN abbreviation set plus single-letter initials.
**Warning signs:** Chunk count much higher than expected; chunks in the debug view starting with a capitalised proper noun that continues the previous chunk.

### Pitfall 2: PDF text has no paragraph breaks, so D-11's first tier silently never fires

**What goes wrong:** The splitter falls straight through to the sentence tier — but the "sentences" are visual lines, so chunks end mid-sentence at every line wrap.
**Why it happens:** `unpdf`'s whitespace/blank-line normalisation (`normalizeMergedText`) runs **only** under `mergePages: true`. EXT-05/D-21 require `mergePages: false`.
**How to avoid:** Pattern 2 de-wrap before anything else. Verify with the same assertion the prototype used: no chunk may end with a letter unless it is a heading.
**Warning signs:** Sentence-unit count several times the paragraph count; `"\n\n"` count of 0 in extracted PDF text.

### Pitfall 3: Turbopack + mammoth bundling

**What goes wrong:** `Error: Bug: uncompressed data size mismatch` when parsing a `.docx` (vercel/next.js#72863 — reported against Turbopack, works under webpack). Next 16 makes Turbopack the default for both `next dev` and `next build`, so this is the default path.
**How to avoid:** `serverExternalPackages: ['unpdf', 'mammoth']` in `next.config.ts`. Neither package is on Next's built-in auto-externalise list (verified against `server-external-packages.jsonc`). Pass a Node `Buffer` to mammoth, not an `ArrayBuffer`.
**Warning signs:** DOCX works in a unit test under `node --test` and fails only inside the running app.
**Confidence:** MEDIUM — the issue is closed and the reproduction was on Next 15.0.4-canary; the config is cheap insurance either way.

### Pitfall 4: `js-tiktoken` main entry bloats the function bundle

**What goes wrong:** 5.4 MB of rank tables enter the serverless bundle and the Tiktoken table is rebuilt on every request (133 ms).
**How to avoid:** `import { Tiktoken } from 'js-tiktoken/lite'` + `import cl100k from 'js-tiktoken/ranks/cl100k_base'` (1.06 MB), constructed once at module scope.

### Pitfall 5: benign pdf.js warnings look like failures on Vercel

Extracting the real Bulgarian PDFs emitted, repeatedly:

```
Warning: TypeError: Math.sumPrecise is not a function
Warning: Cannot substitute the font because of its name: FILZKV+Arial-BoldMT
Warning: TT: undefined function: 23
```

**All three are non-fatal — text extracted perfectly in every case.**

- `Math.sumPrecise` is a TC39 proposal not present in the Node versions in play; pdf.js catches it internally.
- The font-substitution warning is a real consequence of a real limitation: `unpdf`'s `getDocumentProxy` sets `standardFontDataUrl` and `cMapUrl` from `import.meta.resolve('pdfjs-dist/package.json')` inside a bare `try {} catch {}`. Since `unpdf` has no dependencies, `pdfjs-dist` is absent and those options are **silently omitted**. Bulgarian PDFs embed their own `ToUnicode` maps, so text extraction is unaffected — verified across three documents from three different producers.

**How to avoid:** do not gate `failed` on log output. Gate it on the D-13 and D-14 measurements only. Do **not** install `pdfjs-dist` "to fix the warnings" — it is banned in CLAUDE.md and would add 34.5 MB.
**Residual risk (MEDIUM):** a PDF using predefined CJK CMaps or relying entirely on the standard-14 fonts without `ToUnicode` could extract poorly. Such a document lands in the D-13/D-14 gates as `failed`, which is the correct outcome. If it ever proves to be a real customer problem, the fix is `getDocumentProxy(data, { standardFontDataUrl, cMapUrl })` with assets vendored into the repo — a Milestone 2 concern, not this phase's.

### Pitfall 6: legacy Bulgarian `.txt` files are cp1251

**What goes wrong:** Every character becomes U+FFFD and the document lands in `failed` with "не може да бъде прочетен". Technically loud, factually wrong — the file is perfectly readable.
**How to avoid:** Pattern 6.
**Warning signs:** A `.txt` upload failing the mojibake gate at a replacement ratio near 0.6 (measured: 0.632 for exactly this case).

### Pitfall 7: `error_message` survives a successful retry

**What goes wrong:** A retried document reaches `ready` but `StatusPill`'s tooltip and any future UI still carry the old Bulgarian error text.
**How to avoid:** clear `error_message` in the same UPDATE that claims the document (Pattern 7).

### Pitfall 8: the mojibake gate false-positives on accented Latin

The naive "suspicious Latin-1 ratio" scores 0.118 on ordinary French/German text. If you keep that formulation, `MOJIBAKE_MAX_RATIO` must be ≥ 0.25. Prefer the bigram detector (0.000 vs 0.370) and set the threshold at **0.02**, which catches partial corruption while remaining unreachable by clean text.

---

## Code Examples

### Normalisation (D-15) — shared with Phase 4's query path

```ts
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;   // ZWSP, ZWNJ, ZWJ, word-joiner, BOM
const SOFT_HYPHEN = /\u00AD/g;

/** Applied to extracted document text AND (in Phase 4) to the user's query. */
export function normalizeExtractedText(input: string): string {
  return input
    .normalize('NFC')            // D-15 — before any measuring, chunking or hashing
    .replace(/\r\n?/g, '\n')
    .replace(SOFT_HYPHEN, '')
    .replace(ZERO_WIDTH, '')
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”‟]/g, '"')
    .replace(/[^\S\n]+/g, ' ')   // collapse runs of spaces/tabs, keep newlines
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
}
```

The last three lines mirror `unpdf`'s own `normalizeMergedText`, which is unreachable in `mergePages:false` mode.

### Mojibake gate (D-14)

```ts
// cp1252 image of continuation bytes 0x80–0xBF, computed once.
const CP1252_CONTINUATION = new Set(
  new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 0x40 }, (_, i) => 0x80 + i)),
);

export function mojibakeReport(text: string) {
  const chars = [...text];
  const total = chars.length || 1;
  let replacement = 0;
  let cyrillicMojibake = 0;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (c === '\uFFFD' || (c >= '\uE000' && c <= '\uF8FF')) replacement++; // U+FFFD or PUA
    // UTF-8 Cyrillic is always D0/D1 xx; read as cp1252 that is 'Ð'/'Ñ' + continuation.
    if ((c === 'Ð' || c === 'Ñ') && CP1252_CONTINUATION.has(chars[i + 1] ?? ''))
      cyrillicMojibake++;
  }
  return { replacementRatio: replacement / total, cyrillicMojibakeRatio: cyrillicMojibake / total };
}
```

### Language detection (D-22)

```ts
const CYRILLIC = /\p{Script=Cyrillic}/u;
const LATIN = /\p{Script=Latin}/u;

export function detectLanguage(text: string): 'bg' | 'en' | null {
  let cyrillic = 0;
  let latin = 0;
  for (const ch of text) {
    if (CYRILLIC.test(ch)) cyrillic++;
    else if (LATIN.test(ch)) latin++;
  }
  const letters = cyrillic + latin;
  if (letters === 0) return null;
  return cyrillic / letters >= LANGUAGE_CYRILLIC_RATIO ? 'bg' : 'en';
}
```

Verified: correctly labels clean Bulgarian, clean English, and Bulgarian containing English technical terms (`HNSW`, `text-embedding-3-small`). A threshold of `0.2` is defensible because Bulgarian business documents routinely embed Latin product names, while English documents essentially never contain 20 % Cyrillic. Run detection **after** the mojibake gate — mojibake reads as `'en'` (all Latin), which is another reason the gate must come first.

### Recommended `lib/rag/config.ts` additions (D-12)

```ts
// --- Chunking (D-08, D-09) ---
export const CHUNK_TARGET_TOKENS = 500;
export const CHUNK_OVERLAP_TOKENS = 75;          // 15 %
export const CHUNK_MIN_TOKENS = 40;              // drop trailing scraps
export const CHUNK_MAX_TOKENS = 800;             // hard-window ceiling; << the 8192 embed cap
export const TOKENIZER_ENCODING = 'cl100k_base';

// --- Failure gates (D-13, D-14) ---
export const MIN_CHARS_PER_PAGE = 50;            // real docs measured 625–3 397
export const MIN_DOCUMENT_CHARS = 100;           // PITFALLS Pitfall 8
export const MOJIBAKE_REPLACEMENT_MAX_RATIO = 0.05;
export const MOJIBAKE_CYRILLIC_MAX_RATIO = 0.02; // clean text measures 0.000

// --- Language (D-22) ---
export const LANGUAGE_CYRILLIC_RATIO = 0.2;

// --- Lifecycle (D-05) ---
export const PROCESSING_STALE_AFTER_MS = 10 * 60 * 1000;
export const DOCUMENTS_POLL_INTERVAL_MS = 2000;  // D-03; Phase 1 shipped 3000

// --- Structure ---
export const HEADING_MAX_CHARS = 90;
export const HEADING_PATH_MAX_LEVELS = 2;
export const CHUNK_INSERT_BATCH_SIZE = 200;
```

Threshold reasoning, for the plan to restate: `MIN_CHARS_PER_PAGE = 50` sits an order of magnitude below the lowest real page observed (625 chars on a partial final page) and comfortably above a page whose only text layer is a page number — which is precisely the D-13 case. `MOJIBAKE_CYRILLIC_MAX_RATIO = 0.02` sits between the measured 0.000 for all clean samples and 0.065 for a document with a single corrupt phrase.

`DOCUMENTS_POLL_INTERVAL_MS` note: `DocumentList.tsx` currently inlines `const POLL_INTERVAL_MS = 3000`. D-03 asks for ~2 s and D-12 forbids inlined constants — moving it to config is a one-line correction the plan should include.

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|---|---|---|---|
| `pdf-parse` / `pdfjs-dist` in serverless | `unpdf` (UnJS serverless PDF.js build) | 2024→2026 | Already locked in CLAUDE.md; corroborated by field reports of Vercel crashes from `@napi-rs/canvas`. |
| Webpack as the Next.js bundler | **Turbopack is the default** for `next dev` *and* `next build` | Next 16 | Makes the mammoth/Turbopack report relevant by default; `--webpack` is now the opt-*in*. |
| `serverComponentsExternalPackages` | `serverExternalPackages` | Next 15.0.0 | Use the new name. |
| Hobby functions capped at 60 s | Hobby: **300 s default and maximum** with Fluid Compute | Fluid Compute default-on | `maxDuration = 300` is both the ceiling and the default — declaring it is a documentation/FOUND-07 act, and correctly so. |
| Regex sentence splitting | `Intl.Segmenter` | Node 18+ | Necessary but, as measured, **not sufficient**. |

**Deprecated / avoid:**
- `unpdf`'s `configureUnPDF` — deprecated in favour of `definePDFJSModule`, to be removed in v2. Neither is needed here.
- `mammoth.convertToMarkdown` — present but escapes punctuation; unsuitable.

---

## Runtime State Inventory

Phase 2 is additive (new route, new modules, new page) rather than a rename or migration, so most categories are empty. Recorded explicitly rather than omitted.

| Category | Items Found | Action Required |
|---|---|---|
| Stored data | `documents` rows currently sitting at `status = 'uploaded'` from Phase 1 testing, with their objects already in Storage. `chunks` is empty (no writer exists yet). | None — the new `/process` route claims `uploaded` rows, so existing documents become processable with no data migration. Verify count with `select status, count(*) from documents group by 1`. |
| Live service config | None. Supabase bucket `documents` is created by `0001_init.sql`; no dashboard-only configuration exists. Vercel project settings hold env vars only. | None. |
| OS-registered state | None — no scheduled tasks, no daemons, no pm2. Verified: the repo's only automation is npm scripts. | None. |
| Secrets / env vars | `.env.local` (2 080 bytes, git-ignored) and `.env.example` exist. Phase 2 introduces **no new secret**: extraction is local computation, and Storage reads use the existing `SUPABASE_SERVICE_ROLE_KEY`. | None. |
| Build artifacts | `lib/database.types.ts` is generated. Phase 2 adds **no migration** (CONTEXT.md is explicit), so no regeneration is needed. `.next/` will rebuild. | None — and if a plan proposes `npm run db:types`, that is a signal it has invented a migration. |

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|---|---|---|---|---|
| Node.js | everything | ✓ | **v24.14.0 local** / `engines: 22.x` → Vercel Node 22 | — (see note) |
| npm | installing the three packages | ✓ | 11.12.0 | — |
| git | commits | ✓ | 2.53.0 | — |
| `Intl.Segmenter` + full ICU | D-10 sentence splitting | ✓ | full-icu confirmed on this build | Low risk regardless: `bg` and `und` produce identical output, so a small-icu runtime would behave the same. |
| `TextDecoder('windows-1251')` | Pattern 6 cp1251 fallback | ✓ | verified, alongside `utf-16le`, `iso-8859-5`, `koi8-r`, `windows-1252` | Requires full ICU. If ever absent, decoding falls back to UTF-8 and the file lands in `failed` — loud, not silent. |
| Supabase hosted project | Storage download + `chunks` writes | ✓ | schema verified via `npm run db:verify:remote` | — |
| Docker Desktop | `supabase db reset`, `npm run db:verify` | ✗ | — | Known pre-existing blocker (STATE.md). **Does not block Phase 2** — no migration is required. |
| Vercel CLI | `vercel env pull`, preview deploys | ✗ globally | — | `npx vercel` works; preview deployments also come from a git push, which is the EXIT GATE path. |
| Real Bulgarian test PDF | EXIT GATE | ✓ | three obtained and verified during this research | Reuse them — see below. |

**Missing dependencies with no fallback:** none.

**Notes:**
- **Local Node 24 vs deployed Node 22.** The `engines: { node: "22.x" }` field pins Vercel; local development runs 24. All three libraries declare `>=22`/`>=12`, and nothing measured here depends on a Node-24-only API. Worth one line in the plan: run the EXIT GATE on the preview deployment, not just locally — which is what CONTEXT.md already demands, for a different reason.
- **Test corpus.** The three PDFs used for this research are publicly published Bulgarian documents and make excellent fixtures: `tera-bg.com/files/Exported2.pdf` (3 pages, sparse contract template), `viemaconsult.com/GD_Izvurshena_rabota.pdf` (3 pages, dotted-fill form), `parliament.bg/pub/publicprocurement/20171005031503Prilojeneie_6_Prevodi.pdf` (15 pages, dense legal prose — the closest thing to a realistic customer document). For Success Criterion #3 the plan still needs a **comparable English document**; the cleanest option is an English translation of one Bulgarian source so "comparable" means the same content, not merely similar length.

---

## Open Questions

1. **Should `heading_path` be prepended to the embedded text, or only stored?**
   - What we know: PITFALLS Pitfall 3 calls prepending "the single cheapest retrieval-quality win in the whole pipeline". D-19 requires capturing `heading_path`; it does not say what is embedded.
   - What's unclear: the `chunks` table has one `content` column, not separate `content` / `embedded_text`. Phase 3 owns embedding.
   - Recommendation: Phase 2 stores `heading_path` and `content` separately, exactly as the schema models it, and stores `content` as the raw display text. Phase 3 composes `${heading_path}\n\n${content}` at embed time. No schema change, no re-extraction later. State this handoff explicitly in the plan so Phase 3 does not have to rediscover it.

2. **Running headers and footers pollute the first chunk of every page.**
   - What we know: measured — `Приложение №6 Prilojeneie_6_Prevodi Стр. 2 от 15` became paragraph 0 of page 2.
   - What's unclear: how much this costs retrieval. Probably little at 500-token chunks.
   - Recommendation: out of scope for Phase 2's requirements. If the plan wants it, the cheap rule is "drop lines that appear on ≥60 % of pages"; otherwise note it as a Phase 3 quality lever.

3. **Which locale to pass to `Intl.Segmenter`.**
   - What we know: measured identical output for `bg`, `en`, `und`.
   - Recommendation: pass `'bg'` unconditionally and add a code comment recording the measurement, so nobody later "fixes" it by threading `documents.language` through the chunker.

4. **`documents.language` for a genuinely mixed document.**
   - What we know: the ratio heuristic returns a single label; some real documents are half-and-half (the parliament contract has Latin legal citations throughout).
   - Recommendation: keep the single-label heuristic (D-22 is explicit). Phase 3 uses it to *group* documents for threshold calibration, not to route retrieval, so a coarse label is fine.

5. **English `RagError` messages from Phase 1 vs Bulgarian messages required by D-17.**
   - What we know: `validateUploadRequest` and the store throw English text, and `DocumentList` renders `body.error` verbatim to a Bulgarian user.
   - Recommendation: Phase 2 writes its new copy in Bulgarian in `lib/rag/messages.ts` and does **not** retranslate Phase 1's messages (out of scope, and it would invalidate Phase 1's tests). Flag the inconsistency as a todo rather than silently letting it grow.

---

## Sources

### Primary (HIGH confidence)

- **Direct execution against pinned versions, 2026-08-10** — `unpdf@1.8.0`, `mammoth@1.12.1`, `js-tiktoken@1.0.21` installed in a scratch project and run against three real Bulgarian PDFs and a hand-built DOCX. Every table under "Measured Evidence" is reproducible.
- **`unpdf@1.8.0` source and type declarations** (`dist/index.mjs`, `dist/index.d.mts`) — `getDocumentProxy` font/cMap resolution, `normalizeMergedText` reachable only under `mergePages: true`, `StructuredTextItem` shape, `withDocument` proxy lifecycle.
- **npm registry metadata** (`npm view`, 2026-08-10) — versions, publish dates, `dist.unpackedSize`, dependency trees, `engines`, and `unpdf`'s `peerDependenciesMeta.@napi-rs/canvas.optional = true`.
- **[Vercel — Functions Limits](https://vercel.com/docs/functions/limitations)** (last_updated 2026-07-01) — Hobby 300 s default *and* maximum with Fluid Compute; 4.5 MB request/response body; 250 MB uncompressed bundle; 2 GB Hobby memory; active-CPU billing excludes I/O wait.
- **Next.js 16.3.0 bundled docs** (`node_modules/next/dist/docs/`) — `maxDuration` route-segment config, `serverExternalPackages` (renamed from `serverComponentsExternalPackages` in v15.0.0) and its auto-externalised package list, Turbopack as the default bundler for dev and build.
- **`@supabase/storage-js` type declarations** (installed) — `download()` returns a `BlobDownloadBuilder` awaitable to `{ data: Blob | null, error }`, with `.asStream()` available.
- **Repository source** — `supabase/migrations/0001_init.sql`, `lib/database.types.ts`, `lib/rag/**`, `app/api/documents/**`, `components/upload/**`, `package.json`, `tsconfig.json`, `next.config.ts`, `.planning/research/PITFALLS.md` §§2, 3, 8, 9, 15.

### Secondary (MEDIUM confidence)

- **[vercel/next.js#72863](https://github.com/vercel/next.js/issues/72863)** — mammoth + Turbopack "uncompressed data size mismatch"; closed, reported on 15.0.4-canary. Workaround (`serverExternalPackages`) is consistent with the official bundling docs, hence the MEDIUM rating and the cheap-insurance framing.
- **[Process PDFs on Vercel: Reliable Serverless Guide (2026)](https://www.buildwithmatija.com/blog/process-pdfs-on-vercel-serverless-guide)** and **[unpdf vs pdf-parse](https://chudi.dev/blog/serverless-pdf-processing-unpdf-vs-pdfparse)** — corroborate the `unpdf`-on-Vercel recommendation. Field reports, consistent with the package metadata measured above.

### Test corpus (public documents, used as fixtures)

- [tera-bg.com — Гражданскиdogovor (3 pp.)](https://www.tera-bg.com/files/Exported2.pdf)
- [viemaconsult.com — Граждански договор за извършена работа (3 pp.)](https://www.viemaconsult.com/GD_Izvurshena_rabota.pdf)
- [parliament.bg — Стандартизиран образец на договор (15 pp.)](https://www.parliament.bg/pub/publicprocurement/20171005031503Prilojeneie_6_Prevodi.pdf)

---

## Metadata

**Confidence breakdown:**

| Area | Level | Reason |
|---|---|---|
| Standard stack (unpdf / mammoth / js-tiktoken) | **HIGH** | Versions verified against the registry and all three executed locally on real inputs. |
| DOCX decision (D-25) | **HIGH** | `convertToHtml`, `convertToMarkdown` and `extractRawText` were each run on a Heading-bearing Cyrillic DOCX; the rejection of the markdown path is based on its actual output. |
| PDF extraction quality for Bulgarian | **HIGH** | Three independent real-world documents from three different producers, zero corruption in all. |
| Chunking parameters and behaviour | **HIGH** | Full extract→chunk prototype run end to end; token distribution, page spans and boundary quality all measured. |
| Sentence segmentation finding | **HIGH** | Directly reproducible; identical failure in both languages and across three locales. |
| Mojibake / encoding gates | **HIGH** | Detector validated against six sample classes including a deliberate false-positive probe. |
| Lifecycle / PostgREST claim pattern | **MEDIUM** | The `.or()` + nested `and()` syntax and the `updated_at` trigger interaction are read from the schema and PostgREST semantics, not executed against the live database. First task should assert it. |
| Turbopack bundling risk | **MEDIUM** | Issue is closed and was reported on an older canary; the mitigation is free. |
| pdf.js warning benignity | **MEDIUM-HIGH** | Observed non-fatal on three documents; the missing `standardFontDataUrl` path is a genuine residual risk for unusual PDFs, and it fails into the D-13/D-14 gates rather than silently. |

**Validation Architecture:** omitted — `.planning/config.json` sets `workflow.nyquist_validation: false`.

**Research date:** 2026-08-10
**Valid until:** ~2026-09-10 (30 days). `unpdf` and `mammoth` both published within the last three weeks; re-run `npm view` before pinning if planning slips past September.

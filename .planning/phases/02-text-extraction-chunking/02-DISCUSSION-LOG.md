# Phase 2: Text Extraction & Chunking - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-08-10
**Phase:** 02-text-extraction-chunking
**Areas discussed:** Processing trigger, Chunk sizing, Failure policy, Structure/pages/debug view, DOCX library, Language column

---

## Gray Area Selection

| Option | Description | Selected |
|--------|-------------|----------|
| Как тръгва обработката | Nothing currently triggers extraction; who calls it, what the user sees, retry, stuck `processing` | ✓ |
| Размер на chunk-овете | Tokens per chunk, overlap, BG vs EN, Bulgarian sentence boundaries | ✓ |
| Политика при провал | Scanned PDF, mojibake, too little text, partial extraction, message wording | ✓ |
| Структура, страници и debug изглед | `heading_path`, `page_from`/`page_to` for pageless formats, where the debug view lives | ✓ |

**User's choice:** All four areas.

---

## Processing Trigger

### Q1 — Who triggers processing?

| Option | Description | Selected |
|--------|-------------|----------|
| Браузърът вика /process след PUT | Fire-and-forget call from `UploadDropzone`; list shows progress. Simplest, no new infrastructure. Risk: closing the tab at that moment may skip the call | ✓ |
| Авто-задействане от списъка | `DocumentList` sees an `uploaded` row and calls `/process` itself. More resilient, but needs locking against two open tabs | |
| Ръчен бутон „Обработи" | User decides when. Predictable for testing, but an extra click in the demo | |

**Notes:** The tab-close risk is covered by the stale guard chosen in Q4 plus the retry button in Q3.

### Q2 — What does the user see while processing?

| Option | Description | Selected |
|--------|-------------|----------|
| Polling на списъка + StatusPill | Refresh every ~2 s while anything is `uploaded`/`processing`, stop when all terminal. `StatusPill` already exists | ✓ |
| Polling + етапи на обработката | Adds "Извличане…" → "Нарязване…". Needs an extra column or intermediate writes | |
| Без polling — ръчен refresh | Least code, but the user never learns when it finished | |

### Q3 — What happens to a `failed` document?

| Option | Description | Selected |
|--------|-------------|----------|
| Бутон „Опитай пак" на реда | File is already in Storage, so re-calling `/process` is free. Without it the only escape is delete-and-re-upload, which `content_hash` blocks | ✓ |
| Без retry — изтрий и качи наново | Less code, but a transient failure costs the user the document | |
| Автоматичен retry веднъж + бутон | System retries once. Doubles time-to-`failed` on a permanent error and muddies the message | |

### Q4 — Stuck in `processing` (function died mid-run)?

| Option | Description | Selected |
|--------|-------------|----------|
| Stale guard — след N мин се счита за изоставен | `/process` refuses a `processing` document unless `updated_at` is older than the threshold; UI shows retry past the same threshold. Closes the endless-spinner hole | ✓ |
| Без защита — винаги може повторно | Always restarts and wipes old chunks. Simple, but two parallel calls can race into duplicate chunks | |
| Не ме интересува сега | Leave it. Directly contradicts Success Criterion #4 | |

---

## Chunk Sizing

### Q5 — `maxDuration` and stale threshold values

| Option | Description | Selected |
|--------|-------------|----------|
| maxDuration 300s, stale след 10 мин | 300 s is the Hobby + Fluid Compute ceiling and effectively free (active-CPU billing). 10 min leaves clean margin so a live job is never stolen | ✓ |
| maxDuration 120s, stale след 5 мин | Faster detection of a hang. Risk: a 30-page PDF plus Phase 3's embedding calls could hit the ceiling | |
| Ти решаваш | Claude picks and writes them as constants | |

### Q6 — Chunk size and overlap

| Option | Description | Selected |
|--------|-------------|----------|
| ~500 токена, 15% overlap (~75) | Middle of the research's recommended 400–600 band; large enough to hold a whole rule, small enough to keep retrieval sharp | ✓ |
| ~800 токена, 15% overlap (~120) | More context per chunk. Risk: noisier retrieval and long unreadable citations in Phase 4 | |
| ~300 токена, 15% overlap (~45) | Sharper matches, shorter citations. Risk: 300 Cyrillic tokens is roughly half the text of 300 English tokens — rules would split | |

### Q7 — Same numbers for Bulgarian and English?

| Option | Description | Selected |
|--------|-------------|----------|
| Еднакви числа за двата езика | One parameter, one behaviour. Matches Success Criterion #3, which requires the BG and EN token histograms to be of the same order | ✓ |
| По-голям таргет за български | E.g. 700 BG vs 500 EN to equalise information content. Costs language detection before chunking and two modes to test | |
| Ти решаваш | | |

### Q8 — Bulgarian sentence boundaries

| Option | Description | Selected |
|--------|-------------|----------|
| Intl.Segmenter + списък съкращения като предпазител | Built into Node 22, no dependency, knows decimals and abbreviations; the list catches what the platform's ICU build misses. Same code covers English | ✓ |
| Само Intl.Segmenter | Less code to maintain. Risk: `'bg'` behaviour depends on Vercel's ICU version — hard to guarantee by test | |
| Само regex със списък съкращения | Fully deterministic and testable anywhere. Risk: the list is always incomplete | |

---

## Failure Policy

### Q9 — When is a document "no text layer"?

| Option | Description | Selected |
|--------|-------------|----------|
| Праг върху знаци на страница | Below ~50 chars/page average → `failed`. Catches scanned PDFs that return a few junk characters from page numbering rather than a clean zero | ✓ |
| Само при точно 0 знака | Simplest, no arbitrary threshold. Risk: a scanned PDF with page numbers passes as `ready` with three meaningless chunks | |
| Ти решаваш | | |

### Q10 — Mojibake detection

| Option | Description | Selected |
|--------|-------------|----------|
| Съотношение на подозрителни знаци | Counts U+FFFD plus the `Ð`/`Ñ`/`Ã`/`Ò` lead-byte sequences typical of broken Cyrillic, against total text. Covers both common breakage paths | ✓ |
| Само U+FFFD | Fewest false alarms. Risk: the classic cp1251-as-latin1 read produces `ÐŸÑ€Ð¸Ð²ÐµÑ‚`, not `�` — exactly what would be missed | |
| Без автоматична детекция | Rely on human reading of the debug view. Contradicts EXT-06 | |

### Q11 — Partial extraction (5 of 30 pages empty)

| Option | Description | Selected |
|--------|-------------|----------|
| ready, но записваме кои страници са празни | Document is usable; empty pages simply produce no chunks, and the count is visible in the debug view so the loss is not silent | ✓ |
| failed, ако повече от половината са празни | Stricter: a mostly-scanned document never reaches `ready`. Costs another threshold to calibrate | |
| Ти решаваш | | |

### Q12 — Tone of failure messages

| Option | Description | Selected |
|--------|-------------|----------|
| Причина + какво да направи | E.g. „Не е открит текстов слой — този PDF изглежда е сканиран. Опитайте с файл, в който текстът може да се маркира." | ✓ |
| Само причината, кратко | Cleaner in the list, but leaves the user without a next step | |
| Ти решаваш точните текстове | | |

---

## Structure, Pages and Debug View

### Q13 — How far to go with `heading_path`?

| Option | Description | Selected |
|--------|-------------|----------|
| MD и DOCX да, PDF — псевдо-заглавия | Markdown from `#`, DOCX from Heading styles, PDF from a heuristic. Research calls heading-prepending the cheapest quality win in the pipeline | ✓ |
| Само MD и DOCX; за PDF — null | PDF heuristic is noisy and can attach the wrong heading. More honest, but loses context in the most common format | |
| Отлагаме — колоната остава null | Least work now. Risk: STATE.md records that retrofitting means re-extracting and re-embedding everything | |

### Q14 — `page_from`/`page_to` for pageless formats

| Option | Description | Selected |
|--------|-------------|----------|
| null — UI показва „—" | Honest: no page, no number. Columns are already nullable | ✓ |
| Изкуствени страници на всеки N знака | Uniform citations across formats. Risk: "стр. 7" corresponds to nothing the user can find in the file | |
| Всичко е страница 1 | Fields always populated, no null checks. Risk: wrong information in citations for a long DOCX | |

### Q15 — Where does the debug view live?

| Option | Description | Selected |
|--------|-------------|----------|
| Страница /documents/[id] | Click a document in the list. Natural home, already behind the password gate, and Phase 3 can extend the same page with embedding status | ✓ |
| Отделен /debug/chunks маршрут | Explicitly separate from product UI, easy to remove later. But another route and another navigation | |
| Само API endpoint, без UI | Least work. Risk: the phase EXIT GATE is a human reading Bulgarian text on a deployed preview — raw JSON is a poor place to spot mojibake | |

### Q16 — What does the debug view show per chunk?

| Option | Description | Selected |
|--------|-------------|----------|
| Пълно: №, страница, токени, заглавие, текст | Plus a summary header: page count, chunk count, token distribution min/mean/max. That header closes Success Criterion #3 without hand-written SQL | ✓ |
| Само №, страница и текст | The minimum REQUIREMENTS demands. Token histogram would have to be pulled from Supabase by hand | |
| Ти решаваш | | |

---

## Remaining Items

### Q17 — DOCX extraction library

| Option | Description | Selected |
|--------|-------------|----------|
| Research да реши, с явни критерии | Hard constraints handed to the researcher: zero native binaries, small bundle, Vercel Node 22, must expose Heading styles (otherwise `heading_path` for DOCX is unimplementable) | ✓ |
| mammoth | Most common choice, pure JS, preserves h1/h2 from Heading styles. But chosen without checking alternatives | |
| Без нова зависимост — сами разархивираме | DOCX is a zip of XML. Zero dependencies, full control. Costs noticeably more code and ownership of edge cases | |

### Q18 — Populate `documents.language` in Phase 2?

| Option | Description | Selected |
|--------|-------------|----------|
| Да — проста евристика bg/en | Cyrillic/Latin character ratio, a few lines, no dependency. Phase 3 must calibrate the relevance threshold separately per language and needs this to group documents | ✓ |
| Не — остава null за Фаза 3 | Tighter phase scope. Phase 3 would have to backfill it for already-uploaded documents | |

---

## Claude's Discretion

- Exact numeric thresholds for chars-per-page and the mojibake ratio (to be written as named constants in `lib/rag/config.ts`)
- Exact Bulgarian wording of each failure message
- Module layout under `lib/rag/` and the public re-export surface
- Test structure, following the Phase 1 `node --test` + `tests/ts-resolve.mjs` harness
- Whether extraction and chunking run as one pass or two within the same request

## Deferred Ideas

- OCR for scanned PDFs — ING-01, Milestone 2
- Background job queue — QUAL-04, Milestone 2
- Per-stage progress reporting in the UI
- Synthetic page numbers for DOCX/TXT/MD
- Per-language chunk targets — revisit only if the Phase 3 retrieval gate fails
- Automatic retry on transient failure

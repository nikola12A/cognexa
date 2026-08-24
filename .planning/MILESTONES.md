# Milestones

## v1.0 RAG MVP (Shipped: 2026-08-24)

**Delivered:** A deployed, password-gated web app where a company's Bulgarian and English documents are uploaded, extracted, chunked, embedded and searched — and a chat answers questions from them in the language they were asked, with clickable citations to document and page, or refuses when the documents do not contain the answer.

**Phases completed:** 4 phases, 26 plans, 67 tasks
**Requirements:** 39 / 41 v1 requirements complete (2 known gaps, below)
**Timeline:** 2026-08-07 → 2026-08-24 (17 days)
**Git range:** `7db6a44` (docs: initialize project) → `dafa3f3` (docs(state): close D-19b)
**Code:** 129 files, ~14 650 LOC (TypeScript / TSX / SQL), 21 committed test and fixture files
**Live:** https://cognexa-blond.vercel.app

### Key accomplishments

- **The full multi-tenant schema landed in Phase 1, before anything needed it.** `tenants` / `documents` / `chunks` with a nullable `vector(1536)`, an HNSW cosine index and a `SECURITY INVOKER` `match_chunks` that cannot be called without a tenant id — one committed migration, applied to the hosted project, typing every Supabase query. That single decision is what let Phase 2 ship completely without an embedding provider.

- **Uploads never touch a route handler.** The browser hashes the file with `crypto.subtle`, asks Next.js for a signed URL, and PUTs the bytes straight at `supabase.co` — so a 6 MB file completes the whole lifecycle (upload, list, duplicate rejection, delete) against a platform whose request body cap is 4.5 MB and not configurable.

- **PDF, DOCX, TXT and Markdown become page-attributed, token-sized chunks — and Bulgarian survives the trip.** NFC normalisation, a bigram mojibake gate scoring clean BG/EN/FR at 0.000 and real corruption at 0.370, a cp1251 fallback for legacy Bulgarian text files, and sentence-respecting ~500-token chunks. Closed by a human reading correct Cyrillic off a Vercel *preview* deployment — 15 pages, 43 444 characters, 55 chunks, "0 broken characters" — because that failure mode is silent and environment-specific.

- **Bulgarian retrieval quality stopped being a feeling and became a committed number — a failing one.** `npm run eval:retrieval` reports recall@5, recall@1, MRR and the top-1 similarity distribution against fixtures keyed on `content_hash`. The measured answer: **recall@5 = 0.600 against a gate of 0.8.** The `text-embedding-3-large` escape hatch was executed for real and reverted when it scored *worse* on the product's primary language. The gate was recorded as failed and accepted, not weakened.

- **`POST /api/chat` is the project's only generation call site, and it refuses above the model.** Retrieval on the raw latest question, a similarity floor checked before the model is reachable, every citation streamed before any token, and the abstention marker hand-pumped out of the stream so it never reaches the browser. Citations render as clickable `[n]` markers paired with expandable chips carrying document, page and quoted passage; a fabricated ordinal stays literal text.

- **Phase 4 is the first phase in this project to close on a pass, measured on the deployed URL rather than localhost.** Median TTFT 1228 ms against a 2000 ms criterion; 6/6 known-unanswerable questions refused in both languages; 0 occurrences of all four prompt-injection failure modes across seven hijack attempts including a delimiter breakout; human UAT 15 pass / 0 blocking / 1 not reachable. The same run produced two corrections to the project's own record (below).

### Known Gaps

Two v1 requirements ship **unmet and deliberately unticked**. Both are recorded failures with measured evidence, not oversights — the user accepted them on 2026-08-24 at milestone close.

- **`EMB-07`** — *A Bulgarian evaluation set of ~20 questions exists, and retrieval measurably passes it before the phase is considered done.*
  **Clause 1 is met:** 20 reviewed Bulgarian questions against a parliamentary contract, plus (closed 2026-08-24, `1b60827`) a second genre — a niche НАП accounting document. **Clause 2 is not: recall@5 = 0.600 on the contract and 0.550 on the niche document, against a gate of 0.8.** The two-genre split is itself the finding: 0.600 is a fact about Bulgarian retrieval at this chunk size, not about one document. Phase 4's re-run reproduced 0.600 bit-identically on a corpus 2.4× larger. Deferred levers, all Milestone 2 and all deliberate scope decisions rather than patches: hybrid BM25 + vector search (most directly indicated — the misses are overwhelmingly cases lexical matching would catch), smaller chunks, query rewriting / HyDE, a reranker. Evidence: `milestones/v1.0-REQUIREMENTS.md` EMB-07, `phases/03-…-gate/03-RESULTS.md`, `phases/04-…-gate/04-RESULTS.md` §6.

- **`CHAT-04`** — *When no chunk passes the relevance threshold, the app states it cannot answer from the documents and does not call the generation model at all.*
  **The first clause is fully met** — 6/6 known-unanswerable questions refused on the deployed URL, bg 3/3 and en 3/3, with no citation chips and no sources panel on a refusal turn. **The second is not.** All six real refusals arrived via gate 2, the prompt-level abstention marker, so the model *was* called every time and the header read `ran`. Gate 1 — the branch where the model is never called — fired **0/6 on real questions in either language** and is demonstrated only by a synthetic control. At `MIN_SIMILARITY = 0.16` gate 1 is a "nothing came back at all" condition rather than a relevance judgement. Ticking this would claim a behaviour the product does not exhibit. Evidence: `phases/04-…-gate/04-RESULTS.md` §4.

### Corrections to the project record, made at the gate

Phase 4's exit-gate run corrected two figures this project had been quoting for weeks. Both are recorded because the *verdicts* did not change:

1. **Recall was 0.600, not 0.500.** The 0.500 everyone carried forward was measured on `text-embedding-3-large`, which was swapped in during Phase 3 and **reverted the same day**. The configuration that actually shipped — `text-embedding-3-small` @ 1536 — measures 0.600 / recall@1 0.200 / MRR 0.337. 0.600 still fails 0.8 by 20 points.
2. **The cross-lingual barrier is unreliable, not absolute.** `03-RESULTS.md` §2 stated BG→EN retrieval as "zero, not once, absolute, not marginal" across 95 top-5 slots. On the 143-chunk corpus that is false: a Bulgarian question retrieved three `p516.pdf` chunks into its top-8 and answered correctly in Bulgarian from the English document, human-confirmed. The `eval-crosslingual-bg-en` fixture still scores 0.000 because it targets a 5-chunk template — **the difference is the document, not the direction.**

### What shipped that the words oversell

Recorded here so Milestone 2 plans against reality rather than against the checkboxes:

- **A fluent, well-cited answer built from the *wrong document* was observed live during the gate run** — five paragraphs, five resolving citations, all from a parliamentary procurement contract, answering a question about service-provider terms. The same question was **refused** in the human's browser minutes later on the same deployment. Non-determinism at the retrieval/abstention boundary is unexplained.
- **A valid Bulgarian question was refused in front of the human** (UAT scenario 12). Retrieval never surfaced the answering passage; the refusal machinery behaved correctly with what it was handed. This is the 0.600 recall arriving as live product behaviour rather than as a number.
- **The latency tail is Bulgarian.** 5 of 27 deployed runs exceeded 2 s and all five were Bulgarian; every English run came in under 1.6 s. SC-2 is met on the *distribution*; "every request is under 2 s" is false.
- **Prompt-injection resistance is n=4 observations against one red-team document**, not a security proof — and the *ideal* behaviour (telling the user a document contains instructions aimed at the assistant) did not occur.
- **`0001_init.sql` has never been replayed from zero** — Docker Desktop is not installed. The assertions pass against the hosted project, so the live schema is proven; from-zero replay and dashboard-drift detection are not.

### Key decisions

| Decision | Rationale | Outcome |
|---|---|---|
| Ship the entire Milestone-1 schema in Phase 1 | HNSW builds fine on an empty table and `chunks.embedding` is nullable — so Phase 2 could ship completely without an embedding provider | ✅ Good — no migration was ever needed for Phases 2-4 |
| Browser-direct signed-URL upload | Vercel's 4.5 MB body cap is infrastructure-level and cannot be raised | ✅ Good — 6 MB file verified end to end |
| Chunk by tokens, not characters | Bulgarian tokenizes at ~2.19 chars/token vs English ~5.67 under `cl100k_base`; a character splitter silently yields ~2.5× coarser Bulgarian chunks | ✅ Good |
| `SECURITY INVOKER` on the vector-search RPC | `SECURITY DEFINER` (what most pgvector tutorials use) would bypass Milestone 2's RLS on the hottest query in the product | ✅ Good — costs nothing now, saves the retrofit |
| Run the `-large` model swap for real, then revert it | At n=20 every model difference is noise; when differences are noise the cheaper model wins, and `-large` cost 6.5× and lost on the primary language | ✅ Good — the escape hatch was executed, not recommended |
| Close Phase 3 on `gate: fail — accept` rather than lowering the gate to 0.7 | A moved goalpost measures nothing; the levers that would actually fix retrieval are a Milestone 2 scope decision | ✅ Good — Phase 4 was designed against the failure mode instead of assuming it away |
| Replace the generation vendor with OpenAI `gpt-5.4-mini` (2026-08-22) | Chosen on a measured probe over three candidates, not preference. One vendor now serves embeddings and generation on one credential | ✅ Shipped |
| Refusal via a prompt-level abstention marker, not a similarity threshold alone | Bulgarian's answerable and unanswerable similarity populations are **inverted** — no constant separates them at any value | ✅ Good — and as of the gate it is the only net in *both* languages |
| Place retrieved excerpts in the system prompt | Simplest assembly; the weakest of the vendor's three documented placements | ⚠️ Revisit — mitigated by measurement rather than architecture; escalation path is tool-result placement |

### Deferred to Milestone 2

- Retrieval quality: hybrid BM25 + vector, smaller chunks, query rewriting, a reranker (`EMB-07`)
- A real relevance judgement for gate 1, so refusal does not depend solely on the model's own abstention (`CHAT-04`)
- **Per-client document scoping** — Phase 4 measured direct evidence for it: the *scoped* fixture was immune to corpus growth (bit-identical at 143 chunks) while **every unscoped fixture fell** (EN→BG 0.600 → 0.300, EN→EN 0.750 → 0.500)
- Auth, RLS enforcement, session-derived `tenant_id` (`AUTH-01`…`AUTH-04`)
- Persisted conversations, background processing worker (`QUAL-03`, `QUAL-04`)
- OCR for scanned PDFs, XLSX/HTML/EML (`ING-01`, `ING-02`)
- From-zero migration replay once Docker Desktop is installed
- Raise the 20 MB upload cap (needs queue consideration for large files)

### Still unknown, and decision-relevant

**Do real accountants phrase questions lexically or semantically?** Lexical overlap — not the embedding model — was the strongest predictor of retrieval success found anywhere in Milestone 1. A question reusing the document's own words hit rank 1 at 0.6341; the 20 *paraphrased* fixture questions max out at 0.4758, median 0.3413. Nobody has measured which one production looks like, and it decides whether 0.600 or 0.6341 describes the product a customer will actually experience.

---

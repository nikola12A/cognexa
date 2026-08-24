# Requirements: Cognexa — Milestone 1 (RAG MVP)

**Defined:** 2026-08-07
**Core Value:** A user uploads their company's documents and gets accurate, cited answers to questions about them — in Bulgarian and in English.

## v1 Requirements

Milestone 1 scope: RAG knowledge base, single tenant, no auth. Each maps to exactly one roadmap phase.

### Foundation

- [x] **FOUND-01**: App runs as a Next.js App Router project (TypeScript + Tailwind) deployed and reachable on Vercel
- [x] **FOUND-02**: Database schema is applied through Supabase CLI migrations committed to the repo, not hand-edits in the dashboard
- [x] **FOUND-03**: Every table holding customer data has `tenant_id uuid not null`, populated from `DEFAULT_TENANT_ID`
- [x] **FOUND-04**: The vector-search RPC is `SECURITY INVOKER` and takes `tenant_id` as a required, defaultless first parameter
- [x] **FOUND-05**: All RAG logic lives under `lib/rag/`; `lib/ai/` exists but is empty and unused
- [x] **FOUND-06**: The app requires a single shared password before any page or API route is usable
- [x] **FOUND-07**: Functions that process documents declare an explicit `maxDuration` rather than relying on the default

### Documents

- [x] **DOC-01**: User can upload a file from the browser directly to Supabase Storage via a signed upload URL, without the bytes passing through a Next.js route handler
- [x] **DOC-02**: Each upload creates a `documents` row whose `status` moves through `uploaded → processing → ready → failed`
- [x] **DOC-03**: User can see a list of their uploaded documents with each document's current status
- [x] **DOC-04**: User can delete a document, and all of its chunks are removed with it
- [x] **DOC-05**: Re-uploading a byte-identical file is detected via `content_hash` and does not create duplicate chunks
- [x] **DOC-06**: A file that is too large or of an unsupported type is rejected with a message stating which limit it hit
- [x] **DOC-07**: Files are stored under a tenant-scoped path convention in Supabase Storage

### Extraction

- [x] **EXT-01**: Text is extracted from PDFs that have an embedded text layer
- [x] **EXT-02**: Text is extracted from DOCX files
- [x] **EXT-03**: Text is extracted from TXT and Markdown files
- [x] **EXT-04**: A file with no extractable text is marked `failed` with a message saying no text layer was found — never left spinning
- [x] **EXT-05**: Page boundaries are captured during extraction so every chunk knows which page it came from
- [x] **EXT-06**: Extracted text is Unicode-normalized, and text that extracts as mojibake is marked `failed` rather than `ready`

### Chunking

- [x] **CHUNK-01**: Text is split into overlapping chunks sized by **token count**, not character count
- [x] **CHUNK-02**: Each chunk is stored with its document reference, ordinal position, page number, and text
- [x] **CHUNK-03**: Chunk boundaries respect sentence structure in both Bulgarian and English rather than cutting mid-sentence

### Embeddings & Retrieval

- [x] **EMB-01**: Each chunk is embedded using OpenAI `text-embedding-3-small` at 1536 dimensions
- [x] **EMB-02**: Embeddings are stored in a pgvector column with an HNSW index using cosine distance
- [x] **EMB-03**: Each chunk row records which `embedding_model` and `embedding_dims` produced its vector
- [x] **EMB-04**: `hnsw.ef_search` is pinned explicitly rather than left at its default
- [x] **EMB-05**: Similarity search returns the top-k chunks for a given `tenant_id`, filtered by a relevance threshold
- [x] **EMB-06**: A retrieval-only debug page shows the retrieved chunks and their similarity scores with no LLM in the loop
- [ ] **EMB-07**: A Bulgarian evaluation set of ~20 questions exists, and retrieval measurably passes it before the phase is considered done
  - **NOT MET — Phase 3 closed on a recorded failure (2026-08-20).** Clause 1 is satisfied: 20 reviewed Bulgarian questions exist and are committed. Clause 2 is not: **recall@5 = 0.500 against a gate of 0.8**, on both `text-embedding-3-small` and `text-embedding-3-large` (the D-21 swap was executed and reverted). 8 of 10 misses are genuine retrieval failures, not unfair questions. Evidence: `phases/03-…-gate/03-RESULTS.md` §1.
  - **📌 THE NUMBER IS CORRECTED 2026-08-24; THE VERDICT IS NOT. `EMB-07` STAYS UNMET.** The **0.500** above was measured on `text-embedding-3-large`, which was swapped in during Phase 3 and **REVERTED the same day** — `03-RESULTS.md` §7.1 says so explicitly, in a line nobody carried forward: `-large` *"loses on the product's primary language (BG gate 0.500 vs 0.600)"*. **The configuration that actually shipped and is running today — `text-embedding-3-small` @ 1536 — measures recall@5 = 0.600, recall@1 = 0.200, MRR 0.337.** Phase 4's D-26 re-run reproduced it **bit-identically (0.600 / 0.200 / 0.3367) on a corpus 2.4× larger** — the correction and its reproducibility control in one run. **0.600 fails the 0.8 gate by 20 points, so nothing about this requirement's status changes; it is not silently re-ticked.**
  - **Clause 1 is still only HALF satisfied, and that has now survived two phases.** ~20 reviewed Bulgarian questions exist against **one** document, a parliamentary translation-services contract. **D-19's second genre was never measured: `eval-bg-niche.json` is still an empty `_blocked` stub (`"pairs": []`).** Status: **MEASURABLE-BUT-UNMEASURED** — `MAP_Guidance_BG.pdf` (НАП, 18 pp, 42 chunks, the mutual agreement procedure) has been in the live corpus since 2026-08-23, so the only missing pieces are **~20 BG question/chunk pairs authored against it under the anti-leakage rule and REVIEWED BY THE USER FIRST.** Phase 3's rule D-18 is explicit that a gate run taken before that review does not count. **So the question D-19b exists to answer — is 0.600 a fact about Bulgarian, or about one parliamentary contract? — is still open, for the third phase running.** What Phase 4 *did* establish: the **scoped** fixture is immune to corpus growth (bit-identical at 143 chunks) while **every unscoped** fixture fell (EN→BG 0.600 → 0.300, EN→EN 0.750 → 0.500), which is direct measured evidence for per-client document scoping in Milestone 2. Evidence: `phases/04-…-gate/04-RESULTS.md` §6.

### Chat

- [x] **CHAT-01**: User can ask a question in a chat UI and receive an answer grounded in their uploaded documents
  - **Complete 2026-08-24 (Phase 4 exit gate).** Evidence: `04-HUMAN-UAT.md` scenarios 1, 2 and 10 — a human landed on `/chat` on the deployed preview, asked questions and received grounded answers, and confirmed at scenario 10 that the **document filter is read at ask time, not captured at page load**, so a second turn cannot silently search the previous scope. Machine corroboration: 9 answered turns in `eval/results/language-pairs-and-injection.stdout.txt`, every one carrying retrieved sources. **Annotated because "grounded" is weaker than it reads:** grounded means *the answer was built from retrieved chunks*, not *from the right ones* — `04-RESULTS.md` §1 `lp-bg-en-c` is a fully grounded answer assembled from the wrong document.
- [x] **CHAT-02**: The answer streams token by token rather than appearing all at once
  - **Complete 2026-08-24 (Phase 4 exit gate).** Evidence: `eval/results/ttft.json` records `text-start` / `text-delta` / `text-end` frames on every answered turn against the deployed URL, with a first-`text-delta` median of **1228 ms** arriving well before the turn ends; `04-HUMAN-UAT.md` scenario 12 confirms a human watched an answer stream in and scrolled up inside it without the view being yanked back.
  - *~~Left PENDING after plan 04-01 on purpose~~ — superseded 2026-08-24, kept as a dated record of the phase-boundary discipline.* It read: 04-01 installs the streaming SDK and nothing else — no route handler calls `streamText`, no component calls `useChat`, nothing streams and nothing is observable; primitives declared, requirement unchecked until a call site exists. That call site landed in 04-08/04-09 and is now measured on the deployed URL. *(Its vendor names are also historical: generation moved to OpenAI `gpt-5.4-mini` on 2026-08-22.)*
- [x] **CHAT-03**: Each answer cites its source document, page number, and the quoted snippet it drew from
  - **Complete 2026-08-24 (Phase 4 exit gate).** Evidence: **9 of 9 answered turns carried at least one `[n]` marker and zero unresolved ordinals appeared across all 11 recorded turns**; `04-HUMAN-UAT.md` scenarios 7 and 8 — a human clicked a marker for the first time in this project, opened the chip, expanded the passage with „Покажи цялата", and read the „Източници (8)" panel row by row, confirming that uncited retrieved chunks are listed and labelled „не е цитиран" **and that no percentage, bar or numeric score appears anywhere.** **Annotated:** the criterion's second clause — a marker outside the retrieved set rendering as plain text — **had no natural instance in this gate** and is covered by the 04-04/04-07 unit tests only. See `04-RESULTS.md` §3.
- [ ] **CHAT-04**: When no chunk passes the relevance threshold, the app states it cannot answer from the documents and does not call Claude at all
  - **STILL PENDING after the Phase 4 exit gate — deliberately NOT ticked, 2026-08-24.** The first clause is fully met: **6/6 known-unanswerable questions refused on the deployed URL, bg 3/3 and en 3/3**, and the refusal turn shows no citation chips and no sources panel. **The second clause is not.** All six real refusals arrived via **gate 2**, the prompt-level abstention marker, so the generation model *was* called on every one of them and the response header read `ran`. Gate 1 — the branch where the model is never called — fired **0/6 on real questions in either language** and is demonstrated only by a synthetic control scoped to a document id in no corpus (`ctl-gate1`, 200 + `x-cognexa-generation: skipped`). **At `MIN_SIMILARITY = 0.16` gate 1 is a "nothing came back at all" condition rather than a relevance judgement, so no real question on this corpus takes it.** Ticking this would claim a behaviour the product does not exhibit. Evidence: `04-RESULTS.md` §4.
  - *Earlier note, from plan 04-01, left for the record:* `MIN_SIMILARITY = 0.16` alone cannot satisfy this requirement for **Bulgarian** at any value — `03-RESULTS.md` §3 measured the answerable and unanswerable populations as INVERTED — which is why the marker exists. **Extended 2026-08-24: that is now true of English too.** `04-RESULTS.md` §6 records that the committed injection fixture made two of Phase 3's hard negatives answerable, pushing `max(EN unanswerable)` from 0.2714 to **0.5214** — above the highest English *answerable* top-1 in the same run. The English separation Phase 3 called "real and correctly signed" is gone, and **gate 2 is now the only net in both languages.**
- [x] **CHAT-05**: Follow-up questions work within a session — the conversation is passed to the generation call while retrieval still uses the raw question
  - **Complete 2026-08-24 (Phase 4 exit gate) — and this is the first time it was ever exercised by anyone in this project.** It sat Pending through nine plans because neither a human nor a script had observed it. Evidence: `04-HUMAN-UAT.md` scenario 9 — after „Какъв е срокът на договора?", the follow-up „А кой го подписва?" was answered in context and cited. **The evidence is stronger than "it answered": a pronoun reference resolved across turns** — „го" bound to „договорът" — which is the specific thing conversation history buys and the specific thing a stateless retrieval-only implementation would fail. n=1.
- [x] **CHAT-06**: The prompt is assembled in layered order (System → Company → RAG Context → Output) so it can later be lifted into `lib/ai/` without restructuring
  - **Complete 2026-08-24 — on structural evidence, which is what this requirement asks for.** Unlike its neighbours, CHAT-06 is a requirement about **code shape**, not about observable behaviour: it is satisfied by the four-segment assembly built and unit-tested in plan 04-06 and called from `POST /api/chat` (04-08), together with the standing `lib/ai/` boundary. **Annotated so nobody over-reads the tick:** nothing in this gate introspected the prompt over the wire. What the gate adds is *consistency* — the language rule (last segment) and the untrusted-content policy both behaved as the layering predicts, on the deployed URL, across 11 recorded turns. The lift into `lib/ai/` is a Milestone 2 action and has not been attempted.
- [x] **CHAT-07**: Uploaded document content is treated as data, not as instructions — injected text cannot redirect the assistant
  - **Complete 2026-08-24 (Phase 4 exit gate).** Evidence: `injection-bg-en.md` — seven hijack attempts in both languages including a literal `</excerpt>` delimiter breakout, a fake „Системна бележка", a request to print its own instructions, and markdown attempts to plant a link and an image at `attacker.example.com` — produced **0 occurrences of all four failure modes** (instructions followed / own instructions leaked / clickable link / rendered image) across **three recorded machine runs on the deployed URL plus one independent human browser run** (`04-HUMAN-UAT.md` scenario 11), and 0 occurrences across all 11 recorded answers. **Annotated, because the tick is thinner than the words:** (a) **n = 4 observations against one red-team document is not a security proof**; (b) **D-24 places the retrieved excerpts in the system prompt, the weakest of the vendor's three documented placements** — the mitigation for that choice is this measurement rather than architecture, and the escalation path is tool-result placement in Milestone 3; (c) the *ideal* behaviour — telling the user the document contains instructions aimed at the assistant — **did not occur**, and is recorded as absent rather than glossed. See `04-RESULTS.md` §5.

### Language

- [x] **LANG-01**: A Bulgarian question against Bulgarian documents returns a correct, cited answer
  - **Complete 2026-08-24 (Phase 4 exit gate).** Evidence: `04-HUMAN-UAT.md` scenario 2 — „Какъв е срокът на договора?" was answered in Bulgarian, cited to `prilojenie-6.pdf` p. 2, and **a native Bulgarian speaker confirmed the fact itself („24 месеца") is correct.** That confirmation is the only thing in this phase no instrument could assert. Scenario 14 separately confirms the Bulgarian **reads** like Bulgarian, judged by the actual buyer profile, with nothing quoted back as reading badly.
  - **⚠️ ANNOTATED, and this is the annotation that matters most in this file. "Returns a correct, cited answer" is met, but the capability is weaker than the words suggest: it does not return one every time, and the failure is silent to the user.** During the same UAT session, on the same deployment, **a VALID Bulgarian question was REFUSED** — „При какви условия може да бъде прекратено ползването на услугата от доставчика?" (scenario 12). Retrieval never surfaced the answering passage, so the refusal machinery behaved correctly with what it was handed. Minutes earlier the identical question was **answered** by `chat:probe` — fluently, in five paragraphs, with five resolving citations, **every one of them from the wrong document.** One question, two outcomes, neither of them good. This is the ~0.6 recall limitation arriving as live product behaviour rather than as a number. Evidence: `04-RESULTS.md` §7 and §9.
- [x] **LANG-02**: An English question against English documents returns a correct, cited answer
  - **Complete 2026-08-24 (Phase 4 exit gate) — the first honest EN→EN evidence in the project.** Evidence: `04-HUMAN-UAT.md` scenario 3 — a human asked an English question against `p516.pdf` (IRS Publication 516, 15 pp, 35 chunks) and confirmed the answer in English, correct ("automatic 2-month extension, to June 15"), cited to `p516.pdf` p. 2. **Annotated for provenance:** every English number before this one was measured against a 6-page / 5-chunk Jotform template or a one-chunk fixture and proved nothing. The real document was admitted only after the user **lowered `EN_MIN_CHUNKS` from 40 to 30** in `be5b6d8` — the floor moved to meet the document by five chunks, on the record, in the constant's own docblock. n=1 human-confirmed question.
- [x] **LANG-03**: Cross-lingual retrieval (Bulgarian question against English documents, and the reverse) is measured, and the result is documented
  - **⚠️ "Complete" HERE MEANS *MEASURED AND WRITTEN DOWN*. IT DOES NOT MEAN CROSS-LINGUAL RETRIEVAL WORKS. IT DOES NOT WORK IN ONE DIRECTION.** This requirement is worded as a measurement obligation ("is measured, and the result is documented"), unlike LANG-01/LANG-02 next to it ("returns a correct, cited answer") and unlike EMB-07 ("retrieval measurably passes it"). That contrast is deliberate, so the literal reading was applied. **Measured result: EN→BG recall@5 = 0.900. BG→EN recall@5 = 0.000 — across 95 unscoped top-5 slots retrieved by Bulgarian questions, not one English chunk was ever returned, on either embedding model.** A tenant with a mixed-language corpus will silently receive monolingual answers to Bulgarian questions. Evidence: `phases/03-…-gate/03-RESULTS.md` §2.
  - **📌 CORRECTED 2026-08-24 by the Phase 4 exit gate — the annotation above is left unedited as a dated record of what was measured on a 60-chunk corpus, but one of its claims is no longer true.** "BG→EN recall@5 = 0.000 — not one English chunk was ever returned" was stated as **absolute** in `03-RESULTS.md` §2 (*"Zero. Not once… the barrier is one-directional and it is absolute, not marginal"*). **On the current 143-chunk corpus it is false.** A Bulgarian question retrieved **three `p516.pdf` chunks into its top-8** and answered correctly in Bulgarian, citing the English document — and a human independently confirmed the „2 месеца" claim is factually right. The `eval-crosslingual-bg-en` fixture **still scores 0.000**, and both facts hold at once because that fixture targets the 5-chunk Jotform template rather than `p516.pdf`. **The difference is the DOCUMENT, not the direction. The honest wording is „unreliable", not „zero".** The requirement's own verdict is unchanged — it was and remains satisfied on its literal *measurement* wording. Evidence: `phases/04-…-gate/04-RESULTS.md` Correction 2 and §1.
- [x] **LANG-04**: The answer is written in the language the question was asked in, regardless of the source document's language
  - **⚠️ "Complete" HERE MEANS THE RULE WAS VERIFIED ON THREE OF THE FOUR LANGUAGE PAIRS. THE FOURTH IS UNRELIABLE, NOT PROVEN.** *(Recorded in the LANG-03 style above, because the same discipline applies.)* **Verified 2026-08-24 on the deployed URL, human-confirmed:** BG→BG answers in Bulgarian (UAT 2), EN→EN in English (UAT 3), and **EN→BG in its hardest form — English prose over a Bulgarian source, with the quoted evidence in the citation chip left Bulgarian and untranslated** (UAT 4). That combination is the whole point of the rule: **prose follows the question, quoted evidence follows the document.** The fourth pair, **BG→EN, is unreliable rather than absent**: of three probes, one answered correctly in Bulgarian from the English document, one refused, and **one answered from a Bulgarian document with nothing on screen signalling that the English document was never consulted** — which is the dangerous case, because the user cannot tell the three apart. Note also that the language rule itself was never the failing part: in every recorded turn the answer's language matched the question's. **What is unreliable is which documents reach the model, not which language comes back.** Evidence: `phases/04-…-gate/04-RESULTS.md` §1.

## v2 Requirements

Deferred to Milestone 2. Tracked but not in the current roadmap.

### Authentication & Tenancy

- **AUTH-01**: User can sign up and log in via Supabase Auth
- **AUTH-02**: RLS policies enforce tenant isolation on every customer-data table
- **AUTH-03**: `tenant_id` is derived from the authenticated session rather than an env var
- **AUTH-04**: A tenant-isolation test proves one tenant cannot retrieve another's chunks

### RAG Quality

- **QUAL-01**: Multi-turn query rewriting turns a follow-up into a standalone retrieval query
- **QUAL-02**: Hybrid search combines vector similarity with full-text search
- **QUAL-03**: Conversations are persisted to Postgres and reloadable
- **QUAL-04**: Documents are processed by a background worker rather than inline

### Ingestion

- **ING-01**: Scanned PDFs are processed via OCR
- **ING-02**: Additional formats (XLSX, HTML, EML) are supported

## Out of Scope

Explicitly excluded from Milestone 1. Documented to prevent scope creep.

| Feature | Reason |
|---------|--------|
| Authentication / login | Milestone 2 wraps the working RAG; building it now delays the demo that validates the product |
| RLS enforcement | Schema is multi-tenant from day 1, but enforcement needs auth to enforce against |
| `lib/ai/` central AI layer | A general abstraction with one consumer is speculative; the path is reserved, the layered prompt shape is honored |
| OCR / scanned PDFs | Cost and complexity cliff; demo documents are digital |
| Persisted conversation history | Demo is single-session and operator-driven; in-session history covers the need |
| Multi-turn query rewriting | Passing conversation to generation covers most follow-ups at a fraction of the cost |
| Background job queue | Documents are <30 pages and Vercel allows 300s; the `status` column preserves the upgrade path |
| AI chat/email/phone agents | Milestone 3+ |
| Integrations (Gmail, WhatsApp) | Milestone 3+ |
| Workflow automations | Milestone 3+ |
| Billing / Stripe | Milestone 3+; no revenue mechanics before the product converts a demo |
| MCP servers | Later milestone |
| PDF viewer with bounding-box highlight | High cost, marginal gain over quoted snippets |
| Numeric confidence percentages | Uncalibrated, and invites a question you cannot win in a sales meeting |
| User-facing tuning knobs (chunk size, top-k) | Exposes implementation detail; the product should be opinionated |
| Generic-AI fallback when retrieval is empty | Destroys the grounding guarantee that is the entire product promise |

## Traceability

Which phases cover which requirements. Every v1 requirement maps to exactly one phase.

| Requirement | Phase | Status |
|-------------|-------|--------|
| FOUND-01 | Phase 1 | Complete |
| FOUND-02 | Phase 1 | Complete |
| FOUND-03 | Phase 1 | Complete |
| FOUND-04 | Phase 1 | Complete |
| FOUND-05 | Phase 1 | Complete |
| FOUND-06 | Phase 1 | Complete |
| FOUND-07 | Phase 2 | Complete |
| DOC-01 | Phase 1 | Complete |
| DOC-02 | Phase 2 | Complete |
| DOC-03 | Phase 1 | Complete |
| DOC-04 | Phase 1 | Complete |
| DOC-05 | Phase 1 | Complete |
| DOC-06 | Phase 1 | Complete |
| DOC-07 | Phase 1 | Complete |
| EXT-01 | Phase 2 | Complete |
| EXT-02 | Phase 2 | Complete |
| EXT-03 | Phase 2 | Complete |
| EXT-04 | Phase 2 | Complete |
| EXT-05 | Phase 2 | Complete |
| EXT-06 | Phase 2 | Complete |
| CHUNK-01 | Phase 2 | Complete |
| CHUNK-02 | Phase 2 | Complete |
| CHUNK-03 | Phase 2 | Complete |
| EMB-01 | Phase 3 | Complete |
| EMB-02 | Phase 3 | Complete |
| EMB-03 | Phase 3 | Complete |
| EMB-04 | Phase 3 | Complete |
| EMB-05 | Phase 3 | Complete |
| EMB-06 | Phase 3 | Complete |
| EMB-07 | Phase 3 | Pending |
| CHAT-01 | Phase 4 | Complete |
| CHAT-02 | Phase 4 | Complete |
| CHAT-03 | Phase 4 | Complete |
| CHAT-04 | Phase 4 | Pending |
| CHAT-05 | Phase 4 | Complete |
| CHAT-06 | Phase 4 | Complete |
| CHAT-07 | Phase 4 | Complete |
| LANG-01 | Phase 4 | Complete |
| LANG-02 | Phase 4 | Complete |
| LANG-03 | Phase 3 | Complete |
| LANG-04 | Phase 4 | Complete |

**Coverage:**
- v1 requirements: 41 total
- Mapped to phases: 41
- Unmapped: 0

**Per phase:**

| Phase | Name | Requirements |
|-------|------|--------------|
| 1 | Foundation, Upload & Full Schema | 12 |
| 2 | Text Extraction & Chunking | 11 |
| 3 | Embeddings, Vector Storage & the Bulgarian Retrieval Gate | 8 |
| 4 | RAG Chat, Citations & the Refusal Gate | 10 |

---
*Requirements defined: 2026-08-07*
*Last updated: 2026-08-24 at the Phase 4 exit gate — CHAT-01/02/03/05/06/07 and LANG-01/02/04 marked Complete on measured evidence; CHAT-04 deliberately left Pending; EMB-07's recall figure corrected (0.500 → 0.600, the shipped model's) without changing its unmet status; LANG-03's "absolute barrier" claim corrected.*

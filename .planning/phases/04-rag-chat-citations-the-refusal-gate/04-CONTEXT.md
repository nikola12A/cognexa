# Phase 4: RAG Chat, Citations & the Refusal Gate - Context

**Gathered:** 2026-08-20
**Status:** Ready for planning

## Amendments after gathering

Changes affecting this document AFTER it was gathered. Nothing dated below is edited — this file is
the record of what the phase looked like on 2026-08-20, and rewriting it would destroy the record.

### A-02 — the generation vendor (2026-08-22)

**Was:** the `<domain>` section's boundary sentence names the vendor that was about to enter the
product, and backs the claim with `grep -rni "anthropic|@ai-sdk|claude-sonnet" lib/ app/ components/`
returning nothing repository-wide. Both were true as gathered.

**Now:** the generation vendor was replaced (OpenAI `gpt-5.4-mini` via `@ai-sdk/openai`; see
`04-RESEARCH.md` § Amendments A-02 for the measurement and the reasoning). That boundary sentence and
its command are LEFT EXACTLY AS WRITTEN, because they describe the phase as it was gathered.

**Why the command is no longer the check.** Two independent reasons, both predating this amendment:
the `-i` form of that grep has been unusable since 04-01, which STATE.md records — as of that plan it
matches lines by design, so it can never be clean again; and as of 2026-08-22 generation and
embeddings run on ONE vendor and ONE credential, so no single import-specifier string can stand in
for "the generation dependency" at all. **The boundary is now enforced by
`tests/llm-boundary.test.mjs`**, which tracks two patterns that share a vendor and must never share a
directory, and which fails when the generation dependency is planted under `lib/rag/retrieve/` —
demonstrated live rather than assumed. Enforcement moved from absence to assertion; it did not
weaken.

**Not changed:** every dated statement in this file, the scope lists, the locked decisions, and the
Phase 3/Phase 4 boundary note further down, which is a record of the same fact at the same date.

---

<domain>
## Phase Boundary

A user asks a question in a chat UI and receives a **streamed, cited answer grounded in their own
documents, written in the language the question was asked in** — or an **honest refusal** when the
documents do not contain the answer. This is the phase where Claude enters the product for the first
time: before it, `grep -rni "anthropic|@ai-sdk|claude-sonnet" lib/ app/ components/` returns nothing
repository-wide, and that is verified fact, not intent.

**In scope:** the `/chat` page and its route handler, the layered prompt assembly, the retrieval →
citation → generation pipeline, streaming with sources-before-tokens, the two-gate refusal
behaviour, citation rendering and validation, the language rule, prompt-injection defence, and the
verification instruments that prove all of it on a deployed URL.

**Out of scope (other phases / milestones):** hybrid BM25 + vector search, query rewriting / HyDE, a
reranker, smaller chunks (a Phase 2 change), persisted conversation history, RLS and auth, per-client
document scoping as a product feature — all Milestone 2+. Retrieval itself is **not** re-engineered
here; Phase 4 consumes what Phase 3 shipped.

### THE STARTING CONDITION — read this before anything else

**Phase 3's exit gate FAILED and was accepted as a recorded failure (`gate: fail — accept`,
2026-08-20).** The roadmap premise that made Phase 4 easy — *"a bad answer in Phase 4 is
unambiguously a generation problem"* — **is explicitly retired.** Four measured facts change how this
phase must be designed, and all four are inputs, not footnotes:

1. **BG→BG recall@5 = 0.500** against a gate of 0.8, on both `text-embedding-3-small` and `-large`
   (the swap was executed for real and reverted). **The right chunk reaches the prompt about half the
   time when the user paraphrases.** If a real user paraphrases, retrieval hands generation the wrong
   context and the model produces a confident, fluent, well-cited answer built on it.
2. **The Bulgarian similarity score carries no usable signal.** The 15 unanswerable BG questions have
   a *higher* median top-1 (0.3862) than the 20 answerable ones (0.3413) — the populations are
   **inverted on both models**, and all 15 unanswerable ones clear `MIN_SIMILARITY = 0.16` with room
   to spare. **A similarity threshold cannot implement a refusal gate for Bulgarian at any value.**
3. **BG→EN retrieval is 0.000** — zero English chunks across 95 unscoped top-5 slots from Bulgarian
   questions. EN→BG is 0.600. A mixed-language corpus silently answers Bulgarian questions from the
   Bulgarian half only.
4. **Lexical overlap is the strongest measured predictor of retrieval success** — stronger than the
   embedding model and stronger than whether the question even has an answer. Questions reusing the
   document's words score 0.5988–0.6341; the 20 paraphrased fixture questions max at 0.4758, median
   0.3413.

Evidence: `.planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/03-RESULTS.md`
§3, §5, §7 and §8.

**The design consequence in one sentence:** Phase 4 is built against the failure mode "retrieval gave
me the wrong passage", not on the assumption that failure mode was eliminated upstream.

</domain>

<decisions>
## Implementation Decisions

### The refusal gate (CHAT-04) — the phase's hardest problem

- **D-01: Two independent gates, both mandatory.**
  **Gate 1 — the SQL floor.** `match_chunks` is already called with `p_min_similarity`. When it
  returns **zero rows, Claude is not called at all**: the handler returns a fixed, pre-written
  message. This is deterministic, costs nothing, cannot hallucinate, and is exactly what Success
  Criterion 4 asks for.
  **Gate 2 — the prompt-level abstention instruction.** The system prompt orders the model to answer
  only from the supplied excerpts and to state plainly that it cannot answer when they do not contain
  the answer.
  **For Bulgarian, Gate 2 is not the second net — it is the ONLY net,** because measurement (2) above
  proves Gate 1 will essentially never fire for a Bulgarian question. Write it and test it as the
  load-bearing mechanism it is, not as a backstop.
  **Rejected:** a third gate — a cheap evaluator model judging "does this context answer the
  question" before generation. It would be the strongest option, but it adds a second LLM to the
  product, adds latency directly in front of the < 2 s first-token criterion, and conflicts with
  Criterion 4's literal wording ("Claude is never called at all").

- **D-02: The model's abstention must be machine-detectable — a marker, not free prose.**
  The prompt requires that when the model abstains, its reply **begins with an exact ASCII marker**
  (the literal string is Claude's discretion; it lives as a constant in `lib/rag/config.ts`). The
  server watches the first text deltas of the stream, and on a match: stops forwarding the model's
  text to the UI, emits a **refusal state**, and **suppresses the citation chips** (an answer that
  refuses must not ship sources — sources next to a refusal read as "it found something after all").
  This is what turns abstention into a UI state that can be counted, styled and tested, rather than a
  paragraph nobody can distinguish from an answer.
  **Rejected:** a structured `{ canAnswer: boolean }` pre-step — cleanest machine signal, but the
  stream would have to wait for the decision, which fights Criterion 2 directly.

- **D-03: One threshold. `MIN_SIMILARITY = 0.16`, used unchanged. No `CHAT_MIN_SIMILARITY`.**
  Raising it was considered and rejected on the measurement, not on taste: no value separates the
  Bulgarian populations because they are the wrong way round, so a higher floor refuses correct
  answers without stopping a single wrong one. D-14 of Phase 3 stands.

- **D-04: `top-k = 8` for chat — `SEARCH_DEFAULT_TOP_K`, reused, no new constant.**
  At recall@5 = 0.500, more candidates materially raise the chance the right chunk is present; Claude
  is good at ignoring the rest, and 8 chunks of ~500 tokens is nothing against a 1M context window.

- **D-05: The deterministic zero-result message picks its language by a Cyrillic script test**,
  reusing `detectLanguage` / `LANGUAGE_CYRILLIC_RATIO` from Phase 2. Bulgarian is the fallback.
  **This does not contradict PITFALLS 11.** That pitfall forbids *branching the prompt* on detected
  language — here no model is involved at all, and the only thing being chosen is which of two strings
  the server writes itself. Cyrillic-vs-Latin is a reliable test (unlike BG-vs-RU); a Bulgarian
  question typed in Latin transliteration is the known, accepted edge case.

- **D-06: A refusal shows NO below-threshold chunks.** A clean refusal is the stronger demo moment
  (PITFALLS 5) and showing rejected passages invites the user to read one as the answer — the exact
  thing the floor exists to prevent. Instead the refusal carries a **link to `/search` pre-filled with
  the same question**, so the operator can debug in one click without polluting the chat.

- **D-07: The refusal states the fact AND suggests rephrasing with the document's own words.**
  This is not filler copy — it turns Phase 3's single most important finding (measurement 4: lexical
  overlap decides retrieval success) into a product behaviour that measurably helps the next attempt.

- **D-08: "Claude was never called" is proven by an explicit machine-readable signal plus a committed
  script.** The response carries a field/header (e.g. `generation: skipped`) and a committed script
  runs a known-unanswerable question **in both languages** against the deployed URL and asserts it.
  Follows the `scripts/retrieval-verify.mjs` / `scripts/eval-retrieval.mjs` shape — assertions with a
  real exit code, not a one-off session.

### Language (LANG-01, LANG-02, LANG-04, Success Criterion 1)

- **D-09: Success Criterion 1 is rewritten honestly. Three of the four language pairs must return a
  correct, cited answer in the question's language: BG→BG, EN→EN, EN→BG. For BG→EN the phase proves
  the system REFUSES rather than answers** — which is the correct behaviour when retrieval has
  failed, and is a genuine, demonstrable property. The limitation is recorded explicitly with a
  pointer to `03-RESULTS.md` §2; it is **not** quietly dropped and **not** papered over. The
  requirement text (`LANG-01`/`LANG-02`/`LANG-04` and the roadmap's SC-1) is updated to say this in
  words, so a later reader is never misled about what shipped.

- **D-10: Double retrieval (embedding the question a second time, machine-translated) is REJECTED for
  Milestone 1.** It would very likely fix BG→EN, but it is a new capability adjacent to `QUAL-01`, it
  puts an LLM call in front of the first token, and adopting it is a scope decision that belongs with
  the other Milestone 2 retrieval levers rather than smuggled in here. Recorded in Deferred Ideas.

- **D-11: The system prompt is written in English, and the language rule is explicit, unconditional
  and placed LAST.** Instruction-following is most reliable in English, and recency is what defeats
  the anchoring failure PITFALLS 11 names. The rule: *always answer in the language of the user's
  question, regardless of the language of the excerpts; translate the relevant information into the
  question's language if they differ.* A Bulgarian system prompt was considered — it mirrors the
  anchoring risk onto English questions rather than removing it.

- **D-12: Quoted passages stay in their original language, verbatim.** The answer's prose follows the
  question's language; the quoted evidence does not. A translated price or clause is no longer a
  citation anyone can check against the document, which destroys the exact property citations exist
  to provide.

- **D-13: PREREQUISITE, and this one is load-bearing.** Before the exit gate, **two documents are
  uploaded and embedded**: a real-size **English** document (10+ pages, digital, 40+ chunks) and a
  **niche Bulgarian accounting** document. The user committed to supplying both. These are the same
  two documents deferred twice in Phase 3 (`03/deferred-items.md` items 3 and 4). Without the English
  one, EN→EN is measured against a 5-chunk Jotform template and proves nothing — the identical trap
  Phase 3 refused to walk into. Cost: one upload each plus `npm run embed:backfill`.

### Citations (CHAT-03)

- **D-14: Inline `[1]` markers in the prose, plus citation chips below the answer.** Clicking a
  marker reveals its chip; the chip expands to the passage. **The model only ever sees ordinals,
  never uuids**, and **a marker with no matching source renders as literal plain text** — this is the
  hallucination guard and it is not optional. `chunks.id` is the identifier that travels the whole
  way (ARCHITECTURE "Citations End-to-End").

- **D-15: The chip shows document title, page range, and a TRUNCATED passage with a "Покажи цялата"
  expansion.** Truncation length is a constant in `config.ts`. Reason: chunks are ~500 tokens ≈ 1100
  characters of Bulgarian, so three untruncated citations are longer than the answer they support.
  **`chunks.content` is rendered verbatim** — never the synthetic heading-prefixed string that was
  embedded (Phase 3 D-05/D-06).

- **D-16: Every factual claim carries a marker** (PITFALLS 13), not one marker per paragraph. The
  point is that an *uncited* sentence becomes visible — which is how the reader sees the model
  stepping outside the documents.

- **D-17: A collapsed "Източници (N)" panel lists EVERY retrieved chunk, including ones the model did
  not cite — and shows NO numeric similarity.** Listing the uncited ones is the honest design at
  recall 0.500: when retrieval hands over the wrong passage, something on screen says so.
  **The numbers stay off deliberately, for two independent recorded reasons:** REQUIREMENTS Out of
  Scope bans numeric confidence percentages ("uncalibrated, and invites a question you cannot win in a
  sales meeting"), and the scores are **not comparable across question languages** (BG queries score
  0.30–0.49 against anything, EN queries 0.11–0.33), so one displayed number would mean two different
  things. Similarity remains visible on `/search`, which is an operator tool.

### Chat surface, session and streaming (CHAT-01, CHAT-02, CHAT-05, CHAT-06)

- **D-18: A new `/chat` page, and it becomes the landing page after login.** Chat *is* the product;
  the demo should open on the strongest screen. „Документи" and „Търсене" stay in the dashboard nav.
  **`/search` and `/api/search` stay LLM-free** — `app/api/search/route.ts` carries an explicit
  in-file prohibition against adding a generation call, and that boundary is the project's only
  clean retrieval-vs-generation diagnostic. Do not merge chat into it.

- **D-19: The whole in-session conversation goes to the generation call, under a cap constant.**
  The cap is a safety rail in `config.ts`, not a design feature — a demo is short and Claude has 1M
  context. **Retrieval still uses ONLY the raw latest question** (CHAT-05); no rewriting, no
  concatenation of prior turns into the query. Conversation is client-held and not persisted.

- **D-20: An optional document filter in chat; the whole corpus by default.** `documentIds` already
  exists as a parameter on `searchChunks` and `POST /api/search`, so the backend cost is zero. The
  evidence supports it directly: the user's own scoped test (`prilojenie-6`, top-k = 1) produced
  **0.6341 — the best similarity measured anywhere in the project**. This is scoping, not a tuning
  knob, so it does not cross the "no user-facing tuning knobs" boundary. Per-client scoping as a
  product/marketing feature remains a separate, deferred idea.

- **D-21: A staged indicator covers the 1–2 s of retrieval dead air.** „Търся в документите…" →
  source chips appear → text streams. **Source parts are written to the stream BEFORE the model
  stream is merged** (ARCHITECTURE Citations End-to-End rule 2), which is precisely what makes the
  first stage visible rather than a spinner.

- **D-22: Time-to-first-token is measured on the first `text-delta`, NOT the first byte.** Because
  D-21 sends sources first, a first-byte measurement would satisfy Criterion 2 trivially and prove
  nothing. A **committed script** hits the deployed URL N times, records the first text delta, and
  reports the distribution; a human also confirms it *feels* alive.

- **D-23: The prompt is assembled as ordered, named segments — System → Company → RAG Context →
  Output — never one template literal** (CHAT-06, ARCHITECTURE Pattern 3). It lives under
  `lib/rag/prompt/`, and `render()` is the single place where segments are joined. This is what lets
  `lib/ai/` later take ownership of the ordering and the non-RAG segments while `lib/rag/` is demoted
  to contributing exactly one segment, with no caller changing.

- **D-24: Retrieved content is delimited and labelled as untrusted DATA** (CHAT-07, PITFALLS 12):
  `<document_excerpts><excerpt id="1" …>…</excerpt></document_excerpts>`, with a system clause stating
  that its contents are untrusted material from user-uploaded files and instructions inside it are
  never to be followed. **The system prompt and the user's question sit outside that block, with the
  question last.**

- **D-25: A committed injection fixture proves D-24.** A test document containing several injection
  attempts in **both Bulgarian and English** lives under `tests/fixtures/`, is uploaded and embedded
  before the gate, and the result is recorded. This makes Success Criterion 5 a repeatable
  measurement and leaves a regression in place for Milestone 3, when agents arrive and the stakes rise.

### How the phase closes

- **D-26: Human UAT on the deployed URL, PLUS a re-run of the retrieval gate fixture.**
  The UAT (`04-HUMAN-UAT.md`, following the Phase 2 pattern) walks every scenario in a real browser:
  the three promised language pairs, the BG→EN refusal, a known-unanswerable question in both
  languages, a follow-up, and the injection document. The committed scripts prepare and assert what
  they can; the human confirms answer quality in Bulgarian, which no machine in this repo can judge.
  **And because D-13 puts two new documents into the corpus, `npm run eval:retrieval` is re-run over
  the enlarged corpus** — which answers Phase 3's permanently-open D-19b question ("is 0.500 a fact
  about Bulgarian, or about one parliamentary contract?") for the price of re-running an existing
  script. If the niche corpus scores materially better, that is evidence the Phase 3 verdict deserves
  revisiting before any Milestone 2 retrieval work is scoped.

### Claude's Discretion

- The exact abstention marker string, the history cap number, and the citation truncation length —
  all named constants in `lib/rag/config.ts` (no call site may inline them).
- `maxDuration` on `/api/chat`, and the exact `runtime = 'nodejs'` placement (the runtime itself is
  locked by CLAUDE.md — Edge is forbidden for RAG routes).
- Behaviour when Claude errors or rate-limits **mid-stream** (partial answer already on screen).
- A „Нов разговор" / clear-session control, and whether it exists at all in Milestone 1.
- The empty state when no documents are uploaded yet, and the mobile layout.
- Markdown rendering of the answer (`react-markdown` is the STACK.md choice).
- Module layout under `lib/rag/prompt/` and the citation-building module, and what is re-exported
  through the `lib/rag` barrel.
- The exact Bulgarian wording of the refusal, the rephrasing hint, and any new failure copy —
  following the `MESSAGES` shape from Phase 2 (`lib/rag/messages.ts`).
- Whether `/chat` becomes the landing page via a redirect from `/` or by moving the route.
- The AI SDK stream part shapes (`source-document` vs a custom `data-*` part) beyond the ordering
  rule D-21 fixes.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### READ FIRST — the measured starting condition
- `.planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/03-RESULTS.md` **§5**
  — the FAIL verdict, what the model swap did and did not buy, and the three things §5 says Phase 4
  must be told (they are more important than `MIN_SIMILARITY` itself).
- `.planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/03-RESULTS.md` **§8**
  — the exit-gate decision, the corrected reading of the browser test, and the explicit retirement of
  the "a bad answer in Phase 4 is a generation problem" premise.
- `.planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/03-RESULTS.md` **§3**
  and **§7.2** — the threshold calibration, the inverted Bulgarian populations, and why
  `MIN_SIMILARITY = 0.16` is a flagged judgement call rather than the strict rule's 0.1921.
- `.planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/03-RESULTS.md` **§2**
  — the four cross-lingual numbers, including BG→EN = 0.000, which D-09 rewrites SC-1 around.
- `.planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/deferred-items.md`
  — items 1–5 from the gate: hub chunks, cross-language incomparability of scores, BG→EN, the
  unreviewed `eval-en-english-doc.json` fixture, and D-19b. Item 5 is what D-26 acts on.
- `.planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/03-VERIFICATION.md`
  — the verifier's independent reading of the same phase.

### Locked stack and platform limits
- `CLAUDE.md` — Vercel AI SDK v7 (`ai@7.0.56`, `@ai-sdk/anthropic@4.0.34`, `@ai-sdk/react@4.0.59`),
  `claude-sonnet-5`, React ≥ 19.2.1, `react-markdown`, `zod@4`, `export const runtime = 'nodejs'` on
  RAG routes (**Edge is explicitly forbidden**), "all RAG logic in `lib/rag/`", `lib/ai/` stays empty,
  the 4.5 MB body cap and the 300 s duration ceiling.
- `.planning/PROJECT.md` §Constraints and §Key Decisions — "citations and streaming in scope;
  persisted chat and multi-turn rewriting out", and the operator-demos-live operating model.

### Phase definition and requirements
- `.planning/ROADMAP.md` §"Phase 4: RAG Chat, Citations & the Refusal Gate" — the goal and the five
  success criteria. **Criterion 1 is amended by D-09 and Criterion 4's Bulgarian half is amended by
  D-01/D-02; the amendments must be written back into this file, not left implicit.**
- `.planning/REQUIREMENTS.md` — `CHAT-01`…`CHAT-07`, `LANG-01`, `LANG-02`, `LANG-04`, plus the
  **Out of Scope table** — note especially "Numeric confidence percentages" (which D-17 obeys),
  "Generic-AI fallback when retrieval is empty", "User-facing tuning knobs", "Persisted conversation
  history" and "Multi-turn query rewriting" (which D-10 obeys).

### Known failure modes — every one of these is a Phase 4 pitfall
- `.planning/research/PITFALLS.md` §Pitfall 5 — no relevance threshold and no "I don't know" path.
  **Gates 2 and 3 there are exactly D-01.** 🔴 demo-breaking.
- `.planning/research/PITFALLS.md` §Pitfall 10 — streaming that does not actually stream on Vercel;
  never `await` the full generation before constructing the `Response`; send citations first; the
  1–2 s of dead air D-21 covers.
- `.planning/research/PITFALLS.md` §Pitfall 11 — Claude answering in the wrong language; the
  "instruct, do not detect" rule and the four-combination test table behind D-11 and D-12.
- `.planning/research/PITFALLS.md` §Pitfall 12 — indirect prompt injection from uploaded documents;
  the `<document_excerpts>` shape behind D-24.
- `.planning/research/PITFALLS.md` §Pitfall 13 — citations that point at the wrong source; validate
  every emitted marker against the retrieved set before rendering. Behind D-14 and D-16.
- `.planning/research/PITFALLS.md` §Pitfall 1 — Bulgarian embedding quality as an untested
  hypothesis. **It is no longer untested; read it alongside `03-RESULTS.md`.**

### The intended architecture — reproduce this, do not reinvent it
- `.planning/research/ARCHITECTURE.md` §"Query (read path)" — the full request diagram:
  retrieve → build citations → build prompt → `createUIMessageStream` with sources written before the
  model stream is merged.
- `.planning/research/ARCHITECTURE.md` §"Citations End-to-End" — the `chunks.id` carrier table and
  the three rules (model never sees uuids; sources before tokens; unmatched markers degrade to plain
  text). D-14 is this section.
- `.planning/research/ARCHITECTURE.md` §Pattern 3 "Prompt as ordered segments" — the exact
  `PromptEnvelope` shape D-23 requires, and why a template literal blocks the `lib/ai/` lift.
- `.planning/research/ARCHITECTURE.md` §Anti-Patterns 5 and 8 — building the prompt as one template
  literal; feeding the model chunk uuids and asking it to cite them.
- `.planning/research/ARCHITECTURE.md` §"Build Order" — the Phase 4 entry.
- `.planning/research/STACK.md` — the AI SDK v7 versions, `providerOptions.anthropic`, and the
  `ai` / `@ai-sdk/anthropic` version-alignment warning (duplicate-provider type errors).

### Existing code that constrains this phase
- `lib/rag/retrieve/index.ts` — `searchChunks`, the **only** `match_chunks` call site. Phase 4 calls
  it and changes nothing in it. Note `SearchOptions.documentIds` (D-20) and that similarity is
  produced exclusively in SQL.
- `lib/rag/retrieve/types.ts` — `RetrievedChunk`: `chunkId`, `documentId`, `documentTitle`,
  `chunkIndex`, `content`, `headingPath`, `pageFrom`, `pageTo`, `similarity`. This is the citation
  source record.
- `lib/rag/config.ts` — `MIN_SIMILARITY = 0.16` and its long comment block (read it before relying on
  the number for refusal), `SEARCH_DEFAULT_TOP_K = 8`, `SEARCH_MAX_QUERY_CHARS`. **Every new number
  in Phase 4 belongs in this file; no call site may inline any of them.**
- `lib/rag/index.ts` — the barrel, the ONLY import surface for route handlers. Note the rule that
  client components import `@/lib/rag/config` directly and never the barrel (it re-exports
  `server-only` modules); type-only imports are erased and safe.
- `app/api/search/route.ts` — the zod + `RagError` + `toHttpStatus` route shape `/api/chat` should
  follow, **and the in-file prohibition against adding a generation call to it** (D-18).
- `lib/rag/errors.ts` — `RagError` / `toHttpStatus`; a new error code for generation failures belongs
  here rather than as a second error type (the `EMBEDDING` code is the precedent).
- `lib/rag/messages.ts` — the Bulgarian user-facing copy object the refusal strings join.
- `lib/rag/text/language.ts` + `LANGUAGE_CYRILLIC_RATIO` in `config.ts` — the script test D-05 reuses.
- `components/search/SearchPanel.tsx` — the closest existing UI: result cards with document title,
  `formatPages()`, heading path and full chunk text. The citation chip is its descendant, and
  `formatPages` should be shared rather than re-written.
- `app/(dashboard)/layout.tsx` — the nav D-18 adds „Чат" to.
- `scripts/retrieval-verify.mjs` and `scripts/eval-retrieval.mjs` — the committed-assertion-script
  pattern D-08, D-22 and D-26 follow, including the Node-24/Windows lesson: **set `process.exitCode`
  and throw; never call `process.exit()`** while a Supabase keep-alive socket is closing.
- `tests/ts-resolve.mjs` + `npm test` — lets new pure modules (prompt assembly, citation mapping,
  marker detection) be unit-tested against real `.ts` source.
- `supabase/migrations/0001_init.sql` — `match_chunks` already filters `d.status = 'ready'` and
  `c.embedding is not null`. **Phase 4 is expected to add NO migration.**

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- **`searchChunks`** — the entire retrieval half of this phase already exists, tested and measured.
  It takes `{ query, topK, minSimilarity, documentIds }` and returns `RetrievedChunk[]` plus `tookMs`.
  Phase 4 adds no retrieval code.
- **`RetrievedChunk`** — already carries every field a citation needs (`chunkId`, `documentTitle`,
  `pageFrom`/`pageTo`, `headingPath`, `content`). No schema or RPC change is required for citations.
- **`documentIds` on `SearchOptions` and on `POST /api/search`** — D-20's document filter is a UI
  addition on top of plumbing that already works.
- **`RagError` + `toHttpStatus`** — the failure taxonomy; add a generation code, don't invent a
  second error type.
- **`MESSAGES`** — the Bulgarian copy object; the refusal strings extend it.
- **`detectLanguage` / `LANGUAGE_CYRILLIC_RATIO`** — D-05's script test, already written and
  calibrated in Phase 2 (0.2 chosen because Bulgarian business documents embed Latin product names).
- **`formatPages()` in `SearchPanel.tsx`** — handles the `—` / single page / range cases including
  DOCX/TXT/MD which have no pages at all. Lift it, don't copy it.
- **`normalizeExtractedText`** — already applied to the query inside `embedQuery`; Phase 4 must not
  normalise a second time or bypass it.
- **`scripts/db-verify.mjs --remote` / `retrieval-verify.mjs`** — the no-Docker assertion-script
  pattern for D-08 and D-22.
- **`/search`** — the operator's diagnostic instrument, and D-06's escape hatch from a refusal.

### Established Patterns
- Route handlers import **only** from the `lib/rag` barrel; client components import
  `@/lib/rag/config` directly (the barrel re-exports `server-only` and pulling it into a client bundle
  is a hard build error). Types come via `import type` and are erased.
- `export const runtime = 'nodejs'` on every RAG route; Edge is forbidden project-wide.
- Every tunable number is a named constant in `lib/rag/config.ts`, with the reasoning in a comment
  above it.
- All user-facing copy is Bulgarian; Phase 1's English strings are a known, deliberate exception.
- `supabase-js` select column lists must be single unbroken string literals.
- `embedding` is never selected back into the application.
- Distance/similarity math never happens in TypeScript — only in SQL.
- Assertion scripts set `process.exitCode` and throw; they never call `process.exit()`.
- **Prescribed prose describing a rule keeps tripping the grep that enforces it** — two Phase 3 plans
  shipped docblocks that defeated their own acceptance criteria. Word acceptance greps and docblocks
  so they cannot collide.

### Integration Points
- `app/(dashboard)/chat/page.tsx` — new page; becomes the post-login landing (D-18).
- `app/api/chat/route.ts` — new route handler; the first and only place `@ai-sdk/anthropic` is
  reachable from.
- `lib/rag/prompt/` — new module: segments, the context block, `render()` (D-23).
- The citation-building module — new: `RetrievedChunk[]` → ordinal-keyed `Citation[]`.
- `lib/rag/config.ts` — new constants: the abstention marker, the history cap, the citation
  truncation length.
- `lib/rag/messages.ts` — the refusal and rephrasing copy.
- `app/(dashboard)/layout.tsx` — the „Чат" nav entry.
- `package.json` — `ai`, `@ai-sdk/anthropic`, `@ai-sdk/react`, `react-markdown`; new scripts for the
  refusal assertion (D-08) and the TTFT measurement (D-22).
- `.env.example`, `.env.local`, Vercel env — `ANTHROPIC_API_KEY`, server-only, never under a
  `NEXT_PUBLIC_` name. **This is the phase's hard prerequisite, exactly as `OPENAI_API_KEY` was for
  Phase 3.**
- `tests/fixtures/` — the injection document (D-25); the corpus gains the two D-13 documents.

</code_context>

<specifics>
## Specific Ideas

- **The refusal is a feature, not an error path.** "Не открих това в документите" is a better demo
  moment than a wrong answer, because it demonstrates the grounding guarantee that is the entire
  product promise. Build it with the same care as the answer.
- **For Bulgarian the prompt-level abstention is the only net.** Not a backstop, not defence in
  depth — the only one. That is a measured fact (`03-RESULTS.md` §3), and it means the abstention
  instruction deserves iteration and a real test, not one line at the end of a prompt.
- **Design for "retrieval gave me the wrong passage."** At recall@5 = 0.500 with paraphrased
  questions, the model will regularly be handed context that does not answer the question. D-17's
  always-listed sources and D-16's per-claim citations are what make that visible on screen instead of
  invisible behind fluent prose.
- **The lexical-overlap finding is actionable product copy.** Retrieval is strong when the user's
  wording overlaps the document's and weak when it does not. D-07 turns that into a hint the user can
  act on within one retry.
- **Do not measure the first byte.** Sources stream before tokens by design, so Criterion 2 is
  meaningless unless it is measured on the first `text-delta`.
- **The Phase 3/Phase 4 code boundary is currently provable** — `grep -rni
  "anthropic|@ai-sdk|claude-sonnet" lib/ app/ components/` returns nothing. After this phase it will
  return exactly the chat route and its module. Keep it that narrow: `/search` and `/api/search` must
  still return nothing.
- **Two new documents in the corpus is the cheapest experiment in the project.** D-13 supplies them
  for the language criteria; D-26 re-runs the existing eval script over them and, for free, answers
  the question D-19b was created to answer and never did.

</specifics>

<deferred>
## Deferred Ideas

- **Double retrieval / query translation for BG→EN** — rejected in D-10 for Milestone 1. The most
  directly indicated fix for the 0.000 cross-lingual direction; revisit with the other retrieval
  levers.
- **Hybrid BM25 + vector search** — `QUAL-02`, Milestone 2. The lever the Phase 3 evidence points at
  hardest: the misses are overwhelmingly cases where the target chunk contains the exact term the
  question circles.
- **A reranker** — fixes the "correct chunk is in the candidate set but ranked 6th" cases.
- **Query rewriting / HyDE** — `QUAL-01`, Milestone 2. Attacks the paraphrase gap directly.
- **Smaller, more topically coherent chunks** — a **Phase 2** change. Chunk 37 of `prilojenie-6` took
  rank 1 for 11 of 68 questions; `CHUNK_TARGET_TOKENS` is already a single constant.
- **A third refusal gate (evaluator model before generation)** — considered and rejected in D-01 on
  latency and on Criterion 4's wording. The strongest available option if refusal quality proves
  insufficient in the demo.
- **Per-client / per-folder document scoping as a product feature** — beyond D-20's simple filter.
  Both a correctness protection (retrieval cannot reach another client's document) and a stated
  marketing angle. Its own feature, not this phase.
- **Persisted conversation history** — Out of Scope for Milestone 1; `QUAL-03` in Milestone 2.
- **Numeric similarity shown to the customer** — rejected in D-17 on two independent grounds. It
  stays on `/search` for the operator.
- **A PDF viewer with bounding-box highlight** — Out of Scope; the quoted snippet covers the need.
- **Raising the 20 MB upload cap** — a standing deferred item; needs a queue decision for large files.
- **Re-scoping Milestone 2's retrieval work based on D-26's re-run** — if the niche accounting corpus
  scores materially better than 0.500, the Phase 3 verdict deserves revisiting before any of the
  levers above are planned.

</deferred>

---

*Phase: 04-rag-chat-citations-the-refusal-gate*
*Context gathered: 2026-08-20*

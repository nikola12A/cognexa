# Feature Research

**Domain:** Document-RAG knowledge base ("chat with your company documents") for small businesses
**Researched:** 2026-08-07
**Confidence:** MEDIUM-HIGH (feature landscape verified across multiple 2026 competitor reviews; demo-failure patterns MEDIUM; Bulgarian-specific retrieval quality LOW — flagged)

---

## TL;DR — The Five Findings That Matter

Read this section even if you read nothing else. Ordered by cost of ignoring.

| # | Finding | Status in your M1 | Complexity |
|---|---------|-------------------|------------|
| 1 | **Grounded refusal** — the bot must say "that isn't in your documents" instead of inventing an answer | **MISSING from requirements** | LOW |
| 2 | **Document delete + cascade chunk delete** — you demo to prospect A, then prospect B; without delete their corpora merge and you cite the wrong company's handbook | **MISSING from requirements** | LOW |
| 3 | **Follow-up questions work at all** — prospects ask "а за половин работен ден?" as question two. Marked OUT; you don't need query rewriting, you need conversation in the generation call | **OUT — highest-risk omission** | LOW |
| 4 | **Citation shows the retrieved text, not just a filename** — "Handbook.pdf" proves nothing; the quoted snippet is what converts a skeptic | **AMBIGUOUS in requirements** | LOW |
| 5 | **Failed-extraction messaging** — prospect hands you their scanned PDF mid-demo; silent failure or a 0-chunk "ready" document kills the room | **MISSING from requirements** | LOW |

All five are LOW complexity. Combined they are roughly one phase of work and they are the difference between a demo that closes and a demo that gets a polite "send me some info."

---

## Feature Landscape

### Table Stakes (Users Expect These)

Baseline established by NotebookLM, DocsBot AI, CustomGPT.ai, Chatbase, SiteGPT, MyAskAI — all 2026-current products in this category. A small-business prospect has almost certainly touched ChatGPT file upload or NotebookLM, so their expectations are calibrated to those.

#### Already in your M1 scope (good — these are correctly identified)

| Feature | Why Expected | Complexity | M1? |
|---------|--------------|------------|-----|
| Upload PDF / TXT / MD | Universal entry point in every competitor | MEDIUM | ✅ M1 |
| Text extraction + chunking + embedding | The mechanism; invisible but non-negotiable | MEDIUM | ✅ M1 |
| Chat Q&A grounded in documents | The product | MEDIUM | ✅ M1 |
| Source citations | Every single competitor ships this; it *is* the trust mechanism | MEDIUM | ✅ M1 |
| Streaming responses | Non-streaming reads as "broken/slow" to anyone who has used ChatGPT | LOW | ✅ M1 |
| Bulgarian + English answers | Your market | MEDIUM | ✅ M1 |
| Processing status (`uploaded→processing→ready→failed`) | Users must know when a doc is queryable | LOW | ✅ M1 |

#### Table stakes NOT currently in your M1 scope — the gaps

These are the deliverable of this research. Each is expected by users and each is cheap.

| # | Feature | Why Expected / Demo Consequence | Complexity | Recommend |
|---|---------|--------------------------------|------------|-----------|
| **G1** | **Grounded refusal + off-corpus handling.** Explicit instruction and a retrieval-score floor so that when nothing relevant is retrieved, the answer is "I couldn't find that in your documents" (in the question's language) — not a confident hallucination. | The #1 documented RAG failure mode. Industry guidance is unanimous: *allow abstention* — many hallucinations occur only because the model was never given permission to refuse. In a demo the prospect **will** probe the edges ("do you cover parental leave?" when the doc doesn't). A wrong confident answer ends the sale; a clean refusal *increases* trust. Research on chatbot demos: failing on hard questions destroys trust in the easy answers too. | **LOW** (system prompt + a similarity threshold + a bilingual refusal string) | **ADD to M1 — mandatory** |
| **G2** | **Delete a document (cascading to its chunks) + re-upload/replace.** | Operationally demo-critical for your exact model: you upload prospect A's docs, demo, then upload prospect B's. Without delete, single-tenant M1 means both corpora coexist and the bot cites a stranger's price list to a prospect. Also a basic CRUD expectation — every competitor has it. Also your GDPR answer when a prospect asks "can you remove our files after?" | **LOW** (one delete route + `ON DELETE CASCADE` + storage object removal) | **ADD to M1 — mandatory** |
| **G3** | **In-session conversation with context in the generation call.** Full message array sent to Claude; retrieval still per-question. | See "Risky OUT decisions" below. Question two in a live demo is almost always a follow-up. | **LOW** | **ADD to M1 — mandatory** |
| **G4** | **Citation shows the actual retrieved snippet**, expandable inline, plus document name and (for PDFs) page number. | A citation of `Handbook.pdf` is unfalsifiable and therefore unpersuasive. NotebookLM set the expectation: click the citation, land on the exact passage. The demo moment that lands is the prospect reading their own sentence back and saying "yes, that's right." Snippet text gets you ~80% of that value at ~10% of the cost. | **LOW** for snippet + filename; **MEDIUM** for page number (requires page-aware extraction — capture page index during parsing, before chunking, or it's expensive to retrofit) | **ADD to M1** (snippet + filename mandatory; page number strongly recommended — decide *before* the extraction phase is built) |
| **G5** | **Explicit failure messaging for unextractable files.** Detect near-zero extracted text → mark `failed` with a human-readable reason ("This PDF appears to be a scan — no text layer found"). | Your OCR exclusion is defensible, but only if the failure is *legible*. Prospect drops in their scanned contract; a spinner-to-nothing or a "ready" document with zero chunks looks like a broken product. A precise message looks like a product with a known roadmap — you can even convert it: "OCR is on the roadmap, is that common for you?" | **LOW** | **ADD to M1 — mandatory** |
| **G6** | **Answer language matches the question language**, independent of document language. | Bilingual prospect asks in Bulgarian about an English policy PDF and gets an English answer → looks broken. Prompt-level fix, trivially missed. | **LOW** (explicit prompt instruction) | **ADD to M1** |
| **G7** | **Document list UI with per-document state, size, chunk count.** | "Processing state is observable" is in your requirements but as data, not necessarily as UI. The visible list is the artifact that makes ingestion feel real and lets you say "your 40-page handbook became 312 searchable passages." | **LOW** | **ADD to M1** |
| **G8** | **Upload validation + progress**: file type allowlist, size cap, page cap, visible progress or a determinate multi-step indicator ("Extracting → Chunking → Embedding"). | Vercel's ~60s cap means a too-large file produces a timeout, i.e. a hang, i.e. a dead demo. A pre-flight rejection with a clear message is a bounded failure. The step indicator also *sells the technology* — the prospect sees work happening. | **LOW** | **ADD to M1** |
| **G9** | **Retrieval indicator before the first token** ("Searching your documents…"). | Time-to-first-token includes embed + vector search + Claude latency — realistically 1.5–4s of dead air. Streaming only helps *after* the first token. Dead air at the start of every answer is the single most common "feels slow" complaint. | **LOW** | **ADD to M1** |
| **G10** | **Suggested starter questions** (3–4 chips, static or per-corpus). | Solves the blank-input problem, and in a demo it lets you hand the keyboard to the prospect without them freezing. Standard in NotebookLM/DocsBot/Chatbase. | **LOW** (hardcoded per demo corpus is fine) | **ADD to M1** |
| **G11** | **A golden question set + manual eval pass per demo corpus.** Not user-facing: 15–25 BG/EN questions with expected answers, run before every demo. | This is the actual insurance policy. Demo research is blunt: demos look amazing because reps only ask questions they've pre-tested. You should pre-test *deliberately and in writing*, including off-corpus questions to verify G1 fires. Also the only way to detect Bulgarian retrieval weakness before a prospect does. | **MEDIUM** (effort, not difficulty) | **ADD to M1 — mandatory** |
| **G12** | **Access gate: single shared password via middleware + env var.** | Not auth — deliberately not auth. But a publicly-reachable Vercel URL containing a prospect's confidential handbook is a real exposure and a predictable objection ("wait, is this on the open internet?"). ~20 lines. Keep it strictly separate from `lib/rag/` and from the Milestone 2 auth work so it can be deleted wholesale. | **LOW** | **ADD to M1** |
| **G13** | **Copy answer to clipboard.** | Trivial, and it's the mechanism by which a demo artifact leaves the room with the prospect. | **LOW** | **ADD to M1** |
| **G14** | **Multi-document retrieval in one answer** (retrieve across the whole corpus, cite 2–3 sources). | Expected default; also the moment that beats "just use ChatGPT file upload" — synthesizing the handbook *and* the price list in one answer. Should fall out of your design for free; verify it isn't accidentally scoped to one document. | **LOW** (verify, don't build) | ✅ implied M1 |

---

### Differentiators (Competitive Advantage)

| Feature | Value Proposition | Complexity | Milestone | Fits Cognexa agent/automation vision? |
|---------|-------------------|------------|-----------|----------------------------------------|
| **Genuinely good Bulgarian** | The real moat. NotebookLM/ChatGPT handle Bulgarian passably; none of DocsBot/Chatbase/CustomGPT market Bulgarian support, and no Bulgarian-language competitor sells this to SMBs. A prospect seeing their own Bulgarian policy answered precisely, in Bulgarian, is the whole pitch. | MEDIUM (largely prompt + eval discipline; see PITFALLS re: retrieval) | **M1** | Yes — every later agent inherits it |
| **Bulgarian-aware hybrid retrieval** (vector + `simple`-config Postgres FTS, reciprocal-rank fusion) | Pure vector search on Bulgarian is the weakest link (see below). Hybrid recovers exact-match cases: product codes, article numbers ("чл. 155"), names, prices — exactly what SMB documents are full of. | MEDIUM | **M1 stretch / M1.x** — add the moment eval (G11) shows exact-term misses | Yes |
| **"Answer only from documents" as a marketed guarantee**, with visible refusals | Inverts the standard AI objection. Small businesses fear AI making things up about their policies. Selling the refusal as a feature ("it will never invent a price") is differentiated positioning, not just engineering. | LOW (positioning on top of G1) | **M1** | Yes |
| **Zero-setup ingestion**, ready in seconds | Against enterprise tools that need configuration, "drop 5 files, ask a question, done" is the SMB wedge. Your inline-processing decision already delivers this — make it visible. | LOW | **M1** | — |
| **Per-answer confidence signal** — *qualitative only* | "Answer found in 2 documents" or a subtle "low-confidence" flag. See anti-features for why numeric scores are a trap. | LOW | M1.x | Yes |
| **Suggested follow-up questions** generated after each answer | Extends the demo conversation, showcases corpus depth, keeps the prospect driving. | LOW-MEDIUM | M1.x | Yes |
| **Cross-document synthesis / comparison** ("what differs between the 2025 and 2026 price list?") | Impressive and genuinely hard for naive RAG (needs higher top-k and a synthesis prompt). Strong demo closer if the corpus supports it. | MEDIUM | M1.x | Yes |
| **Answer export / share link** | Turns a demo into a leave-behind artifact. | MEDIUM | M2 | — |
| **Ingest from Google Drive / email / website URL** | The step from "knowledge base" toward "assistant that knows your business" | HIGH | M3 | **Yes — directly on the vision path** |
| **Proactive/agentic use of the KB** (draft the reply, not just answer the question) | The actual Cognexa thesis. RAG becomes a *tool* the agents call. | HIGH | M3+ | **Yes — this is the vision** |
| **Per-tenant analytics: top questions, unanswered questions** | "Your customers asked 40 things your docs don't cover" is a retention feature and an upsell into content work. | MEDIUM | M2/M3 | Yes |

---

### Anti-Features (Commonly Requested, Often Problematic)

| Feature | Surface Appeal | Why Problematic | Do Instead |
|---------|----------------|-----------------|------------|
| **Embedded PDF viewer with bounding-box highlight** | NotebookLM-grade citation UX | HIGH complexity: coordinate extraction, PDF.js embedding, chunk→bbox mapping, breaks on any non-trivial layout. Weeks of work for a marginal gain over a text snippet. | Snippet + page number (G4). Revisit at M2+ only if prospects actually ask. |
| **Numeric confidence percentage ("92% confident")** | Feels rigorous, looks scientific | Cosine similarity is not calibrated probability. It invites the one question you cannot win: "why is this only 92%?" And a wrong answer labelled 92% is worse than a wrong answer unlabelled. | Qualitative signal + the citation itself. Let the source be the confidence. |
| **User-facing tuning knobs** (chunk size, top-k, temperature, model picker) | "Power users want control" | Small businesses have zero mental model for these. Every knob is a way to make your own demo produce a bad answer live. It also reads as an unfinished product. | Pick good defaults, tune server-side via eval (G11). Expose nothing. |
| **Fine-tuning on customer documents** | Sounds more advanced than RAG; prospects sometimes ask for it | Wrong tool: no citations, no instant updates, cost per customer, stale on document change. RAG is correct and you should be able to say why in one sentence. | Keep RAG. Prepare the 20-second explanation for the demo. |
| **Website crawling / "chat with any URL" in M1** | Cheap-looking scope expansion, competitors all have it | Crawling is a rabbit hole (JS rendering, robots, pagination, dedup, refresh scheduling) and dilutes the "your documents" story. Also unbounded ingest volume vs. your no-queue decision. | M2/M3, after documents work. |
| **NotebookLM-style extras** (audio overviews, mind maps, flashcards, quizzes) | Demo razzle-dazzle | You cannot out-feature Google, and these are irrelevant to "how many vacation days do I get?" Building them signals a toy. | Compete on Bulgarian, accuracy, and business fit. |
| **Voice input in M1** | Feels futuristic; on the Cognexa roadmap anyway | Bulgarian STT is its own accuracy problem. A mis-transcription in a live demo produces a nonsense question and a nonsense answer, and the prospect blames the RAG. | M3 with the phone agent, where it's the point. |
| **Generic AI chat fallback when nothing is retrieved** | "At least it answers something" | Directly destroys the grounding guarantee and produces the exact hallucination that loses the deal. This is the anti-feature version of G1. | Refuse cleanly. Offer to add the missing document. |
| **Building `lib/ai/` abstraction now** | Feels architecturally responsible | One consumer, zero evidence about the second consumer's shape. Guaranteed rewrite. Your PROJECT.md already calls this correctly. | Reserve the directory. Extract at consumer #2. |
| **Self-serve signup / onboarding flow in M1** | "It's a SaaS" | M1 is operator-driven live demos. A signup flow is Milestone 2 work performed early, in the dark. | Password gate (G12). |
| **Per-answer analytics dashboard in M1** | Data-driven | Nothing to measure until there are users. | M2+. |
| **Public share links for the demo instance** | Easy follow-up after the meeting | Prospect documents on a public URL. Legal and trust exposure with no auth layer. | Send a PDF/screenshot leave-behind; share links after auth (M2). |
| **Chunk-level source deduplication skipped** ("show all 8 chunks") | More citations = more proof | A wall of 8 near-identical citations reads as noise and hides the good one. | Dedupe to distinct documents, cap at 3, expandable. |

---

## Risky OUT Decisions — Reassessed

Ranked by risk to the Milestone 1 demo.

| OUT decision | Verdict | Reasoning |
|---|---|---|
| **Multi-turn follow-up rewriting** | 🔴 **HIGH RISK — partially reverse** | Your stated rationale (query rewriting is a quality upgrade) is correct *about query rewriting*, but the OUT is drawn too wide. In a live demo, question two is a follow-up ~most of the time — "а за нощния смяна?", "and what about part-time?". If the model has no conversation context at all, it answers a pronoun-only fragment and visibly breaks. **The cheap fix is not query rewriting:** keep messages in React state and send the full message array to Claude in the generation call, while retrieval continues to use the raw question. That handles the large majority of follow-ups because retrieved context from the previous turn is still in the conversation. Cost: ~LOW. Keep true query rewriting (an extra LLM call to condense history into a standalone search query) OUT for M1 — that part of your reasoning holds. |
| **DOCX support** | 🟠 **MEDIUM RISK — consider pulling in** | Small businesses live in Word. There is a high chance a prospect says "our handbook is a .docx, can I send it?" during the demo. Your own note says the parser is mechanical — that's precisely the argument *for* including it: highest objection-removal per hour of work in the entire scope. If M1 stays PDF/TXT/MD, at minimum make the rejection message explicit and forward-looking rather than a generic "unsupported file". |
| **OCR / scanned PDFs** | 🟠 **MEDIUM RISK — keep OUT, but require G5** | Correctly excluded (real cost cliff). The risk isn't the missing capability, it's *silent* failure. With G5 (explicit "no text layer detected" message) this becomes a controlled, even useful, demo moment. Without G5 it's an unexplained hang. |
| **Auth / login** | 🟡 **LOW-MEDIUM — keep OUT, add G12** | Correct for M1 velocity. But "no auth" ≠ "no access control." A shared password gate is 20 lines and removes a predictable trust objection about confidential documents on a public URL. |
| **Persisted conversation history** | 🟢 **LOW RISK — keep OUT** | Correct. Single-session demo needs a visible transcript in component state, not a database table. Verify the transcript persists across the session and doesn't clear on each send. |
| **Background job queue** | 🟢 **LOW RISK — keep OUT, add G8 caps** | Correct given <30-page documents. Enforce the boundary with a hard page/size cap and a pre-flight rejection message, so the limit is a *policy* the user sees rather than a *timeout* they experience. |
| **Billing, agents, integrations, MCP, workflow automation** | 🟢 **LOW RISK — keep OUT** | Unambiguously correct. Zero demo value. |
| **RLS enforcement** | 🟢 **LOW RISK — keep OUT** | Correct — schema is right, enforcement follows auth. Combined with G2 (delete), the cross-prospect contamination risk is handled operationally in M1. |

---

## Feature Dependencies

```
Upload + Storage
    └──requires──> Document row (status)
                       └──requires──> Extraction
                                          ├──requires──> Chunking ──> Embedding ──> pgvector
                                          └──produces──> page index  ──enables──> G4 page-number citations
                                                                                    ^
                                                    MUST be captured HERE ──────────┘
                                                    (retrofitting page numbers after
                                                     chunking is expensive)

Retrieval
    ├──enables──> Chat Q&A ──enables──> Streaming (G9 covers pre-token latency)
    ├──enables──> G4 Citations ──requires──> chunk text retained in DB (not just the vector)
    └──enables──> G1 Grounded refusal ──requires──> retrieval score exposed to the answer layer

G3 In-session conversation ──enhances──> Chat Q&A
    └──is the prerequisite for──> (M1.x) true query rewriting

G2 Delete ──requires──> ON DELETE CASCADE on chunks + storage object removal
    └──is a hard prerequisite for──> demoing to more than one prospect on one deployment

G11 Golden question set ──validates──> G1, G6, Bulgarian retrieval quality
    └──should exist BEFORE the first external demo

Hybrid search (differentiator) ──requires──> tsvector column populated at chunk-insert time
    └──cheap to add during ingestion, expensive to backfill later
```

### Dependency Notes

- **G4 page citations depend on extraction design.** Page numbers must be captured while parsing the PDF, before text is concatenated and chunked. Decide yes/no *before* building the extraction phase; adding it later means re-processing every document.
- **G1 refusal depends on retrieval scores being passed forward.** If the retrieval function returns only chunk text, there is no threshold to apply. Return scores from `lib/rag/` retrieval.
- **Citations depend on storing chunk text**, not just embeddings. Cheap, but a schema decision.
- **Hybrid search depends on a `tsvector` column populated at insert.** Even if you don't ship hybrid in M1, adding the column and populating it with the `simple` configuration during ingestion costs almost nothing and removes a full re-index later. Note: Supabase managed Postgres will not let you install a custom Bulgarian ispell dictionary, so `simple` (no stemming) is the realistic ceiling — acceptable for exact-term recall, which is the point.
- **G3 conflicts with nothing** — it is purely additive because it lives in the generation call, not in retrieval.
- **G12 password gate must not couple to `lib/rag/`** or it becomes debt during the Milestone 2 auth build.

---

## MVP Definition

### Launch With (Milestone 1 — RAG MVP)

Your existing 15 requirements, **plus** these:

- [ ] **G1** Grounded refusal with score threshold, bilingual message — *without it a single probing question ends the demo*
- [ ] **G2** Delete document + cascade chunks + storage object — *without it you cannot demo twice*
- [ ] **G3** In-session conversation passed to generation — *without it question two fails*
- [ ] **G4** Citation renders the retrieved snippet + document name (page number strongly recommended) — *the snippet is the proof*
- [ ] **G5** Explicit failure reason for unextractable files — *turns a hang into a controlled moment*
- [ ] **G6** Answer language follows question language
- [ ] **G7** Document list UI with status and chunk count
- [ ] **G8** Upload validation: type allowlist, size + page cap, step indicator
- [ ] **G9** Retrieval indicator before first token
- [ ] **G10** Suggested starter questions
- [ ] **G11** Golden question set (BG + EN + off-corpus) run before every demo
- [ ] **G12** Shared password gate via middleware
- [ ] **G13** Copy answer to clipboard
- [ ] **G14** Verify multi-document retrieval works across the corpus in one answer

**Stretch, only if the above are done:** DOCX ingestion; `tsvector` column populated during ingestion (even without hybrid search wired up).

### Add After Validation (M1.x)

- [ ] Hybrid retrieval (vector + `simple` FTS, RRF) — *trigger: golden-set eval shows exact-term/code misses in Bulgarian*
- [ ] True multi-turn query rewriting — *trigger: G3 proves insufficient on real follow-up chains*
- [ ] Suggested follow-up questions after each answer — *trigger: demos are converting, polish is the marginal gain*
- [ ] DOCX (if not pulled into M1) — *trigger: second prospect asks*
- [ ] Cross-document comparison prompting — *trigger: prospects arrive with multi-version documents*
- [ ] Qualitative confidence signal — *trigger: any observed wrong-but-confident answer*
- [ ] Reranking pass over top-k — *trigger: relevant chunk is retrieved but ranked below the noise*

### Future Consideration (M2+)

- [ ] Auth, RLS enforcement, real multi-tenancy — *M2, wraps working RAG*
- [ ] Persisted conversation history — *needs auth to be meaningful*
- [ ] OCR — *cost cliff; defer until a paying customer needs it*
- [ ] PDF viewer with highlighted passage — *high cost, marginal gain over snippets*
- [ ] Drive/email/URL ingestion — *M3, the assistant story*
- [ ] Unanswered-question analytics — *needs real usage volume*
- [ ] Agents consuming RAG as a tool — *M3+, the actual vision*

---

## Feature Prioritization Matrix

Gaps only (your existing 15 requirements are all P1 by definition).

| Feature | Demo Value | Cost | Priority |
|---------|-----------|------|----------|
| G1 Grounded refusal | HIGH | LOW | **P1** |
| G2 Delete + cascade | HIGH | LOW | **P1** |
| G3 In-session conversation | HIGH | LOW | **P1** |
| G4 Citation snippet | HIGH | LOW | **P1** |
| G5 Failure messaging | HIGH | LOW | **P1** |
| G11 Golden question set | HIGH | MEDIUM | **P1** |
| G6 Answer language match | MEDIUM | LOW | **P1** |
| G8 Upload validation + caps | MEDIUM | LOW | **P1** |
| G9 Retrieval indicator | MEDIUM | LOW | **P1** |
| G7 Document list UI | MEDIUM | LOW | **P1** |
| G12 Password gate | MEDIUM | LOW | **P1** |
| G10 Starter questions | MEDIUM | LOW | P2 |
| G13 Copy to clipboard | LOW | LOW | P2 |
| DOCX ingestion | MEDIUM | LOW | P2 (M1 stretch) |
| `tsvector` column at ingest | LOW now, HIGH later | LOW | P2 (cheap insurance) |
| Hybrid retrieval | MEDIUM | MEDIUM | P2 (M1.x) |
| Follow-up suggestions | MEDIUM | LOW-MED | P3 |
| Query rewriting | MEDIUM | MEDIUM | P3 |
| Reranking | MEDIUM | MEDIUM | P3 |
| PDF viewer highlight | LOW | HIGH | P3 (anti-feature at this stage) |

---

## Competitor Feature Analysis

| Feature | NotebookLM | DocsBot AI | CustomGPT.ai | Chatbase | **Cognexa M1** |
|---------|-----------|-----------|--------------|----------|----------------|
| Citations | Inline, click-to-passage in source | Cited answers with source links | Visible sources per answer | Source links | **Document + snippet (+page recommended)** |
| Grounded refusal | Strong; refuses off-corpus | Marketed accuracy focus | "Anti-hallucination" is the headline claim | Configurable | **Must add (G1)** |
| Retrieval | Proprietary | Agentic RAG: retrieve → rerank | Enterprise RAG, broad file support | Standard vector | **Vector; hybrid as M1.x** |
| File types | Very broad | Broad + web | Very broad ("100+") | Broad + web | **PDF/TXT/MD (DOCX = stretch)** |
| Bulgarian as a marketed capability | Incidental | No | No | No | **Yes — the differentiator** |
| Multi-turn | Yes | Yes | Yes | Yes | **Minimum viable via G3** |
| Streaming | Yes | Yes | Yes | Yes | ✅ in scope |
| Extras (audio/mind maps/quizzes) | Extensive | No | No | No | **Deliberately none** |
| SMB pricing fit | Free tier | Free tier / low | Enterprise tiers | Low | €5–20/mo target |

**Reading of the table:** you cannot win on file types, extras, or retrieval sophistication in M1 — and you don't need to. You win on Bulgarian, on visible groundedness, and on being a small-business product rather than a developer tool or a Google side project. Every gap feature above serves one of those three.

---

## Confidence Notes

| Claim | Confidence | Basis |
|-------|-----------|-------|
| Citations, streaming, multi-turn, refusal are universal in this category | **HIGH** | Consistent across multiple independent 2026 competitor comparisons (SiteGPT, Chitika, PollThePeople reviews of DocsBot/CustomGPT/Chatbase/SiteGPT/MyAskAI/Guern) |
| Abstention/"allow it to say I don't know" is standard anti-hallucination guidance | **HIGH** | Multiple guardrails sources converge; AWS Bedrock, Arthur, NVIDIA NeMo Guardrails all treat abstention as a first-class control |
| Click-to-source citation is the UX benchmark | **HIGH** | NotebookLM's documented core behavior across several 2026 guides |
| Demos fail because reps only pre-test favorable questions; failure on hard questions destroys trust in easy ones | **MEDIUM** | Vendor-adjacent blog sources (directionally consistent, commercially motivated) |
| Bulgarian retrieval quality with `text-embedding-3-small` | **LOW** | OpenAI text-embedding-3 scores 46.2 on MIRACL vs. Cohere Embed v3's 51.4 — and **Bulgarian is not among MIRACL's 18 languages**, so no direct evidence exists. This is precisely why G11 (golden question set) is P1 rather than nice-to-have. Cross-lingual (EN question → BG document) is weaker still and should be explicitly tested, not assumed. |
| Bulgarian FTS on Supabase is limited to `simple` (no ispell dictionary install) | **MEDIUM** | Bulgarian ispell dictionaries exist (quasoft/postgres-tsearch-bulgarian) but require filesystem access to `tsearch_data`, unavailable on managed Supabase. Verify before relying on it. |

---

## Sources

- SiteGPT — *Best AI Chatbot for Documentation & GitBook (2026)*, *DocsBot AI Review 2026* — https://sitegpt.ai/blog/ai-chatbot-for-documentation , https://sitegpt.ai/blog/docsbot-ai-review
- Chitika — *Best RAG Chatbot Platforms in 2026*, *Best AI Chatbot for Document Search in 2026* — https://www.chitika.com/best-rag-chatbot-platforms-in-2026-enterprise-tools-compared/ , https://www.chitika.com/best-ai-chatbot-for-document-search-in-2026-top-tools-compared/
- SortResume — *Best AI Chatbot with Source Citations: 2026 Comparison* — https://www.sortresume.ai/best-ai-chatbot-with-source-citations/
- PollThePeople — *Best AI Chatbot That Answers from Your Own Data in 2026* — https://pollthepeople.app/best-ai-chatbot-own-data/
- Arthur — *How to Use Guardrails to Reduce AI Hallucinations* — https://www.arthur.ai/column/ai-guardrails-reduce-hallucinations
- AWS — *Guardrails for Amazon Bedrock: hallucination detection* — https://aws.amazon.com/blogs/aws/guardrails-for-amazon-bedrock-can-now-detect-hallucinations-and-safeguard-apps-built-using-custom-or-third-party-fms
- DigitalOcean — *What Is NotebookLM? Features and How to Use It in 2026* — https://www.digitalocean.com/resources/articles/what-is-notebooklm
- Wonderchat — *Why Your CRM Chatbot Demo Looked Amazing But Failed With Real Customers* — https://wonderchat.io/blog/crm-chatbot-demo-failure
- AI Chatbot Insights — *Why Chatbot Demos Mislead Buyers* — https://aichatbotinsights.com/why-chatbot-demos-mislead-buyers-and-what-to-ask-instead/
- Nielsen Norman Group — *Designing Empty States in Complex Applications* — https://www.nngroup.com/articles/empty-state-interface-design/
- PostgreSQL Docs — *Controlling Text Search / Configuration Example* — https://www.postgresql.org/docs/current/textsearch-controls.html
- quasoft/postgres-tsearch-bulgarian — Bulgarian FTS dictionaries — https://github.com/quasoft/postgres-tsearch-bulgarian
- UCStrategies — *Cohere Embed v3 Specs & Benchmarks (2026)* (MIRACL comparison) — https://ucstrategies.com/news/cohere-embed-v3-multilingual-embedding-model-specs-benchmarks-2026/

---
*Feature research for: document-RAG knowledge base for small businesses (Cognexa Milestone 1)*
*Researched: 2026-08-07*

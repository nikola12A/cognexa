---
gsd_state_version: 1.0
milestone: v1.0
milestone_name: milestone
status: Ready to execute
stopped_at: Completed 04-06-PLAN.md
last_updated: "2026-08-21T17:07:29.041Z"
progress:
  total_phases: 4
  completed_phases: 3
  total_plans: 26
  completed_plans: 21
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-08-07)

**Core value:** A user uploads their company's documents and gets accurate, cited answers to questions about them — in Bulgarian and in English.
**Current focus:** Phase 04 — rag-chat-citations-the-refusal-gate

## Current Position

Phase: 04 (rag-chat-citations-the-refusal-gate) — EXECUTING
Plan: 6 of 11

## Performance Metrics

**Velocity:**

- Total plans completed: 0
- Average duration: —
- Total execution time: —

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

**Recent Trend:**

- Last 5 plans: —
- Trend: —

*Updated after each plan completion*
| Phase 01 P01 | 4 | 3 tasks | 22 files |
| Phase 01 P02 | 35min | 3 tasks | 11 files |
| Phase 01 P03 | 25min | 3 tasks | 12 files |
| Phase 01 P04 | 65min | 3 tasks | 9 files |
| Phase 02 P01 | 11min | 3 tasks | 17 files |
| Phase 02 P03 | 8min | 2 tasks | 4 files |
| Phase 02 P02 | 14min | 3 tasks | 10 files |
| Phase 02 P04 | 30min | 3 tasks | 9 files |
| Phase 02 P05 | 105min | 3 tasks | 14 files |
| Phase 03 P01 | 14min | 3 tasks | 13 files |
| Phase 03 P02 | 28min | 3 tasks | 8 files |
| Phase 03 P04 | 41min | 2 tasks | 2 files |
| Phase 03 P05 | 45min | 3 tasks | 12 files |
| Phase 03 P06 | 95min | 2 tasks | 16 files |
| Phase 04 P01 | 5min | 3 tasks | 9 files |
| Phase 04 P03 | 7min | 2 tasks | 7 files |
| Phase 04 P04 | 5min | 2 tasks tasks | 6 files files |
| Phase 04 P05 | 8min | 3 tasks | 4 files |
| Phase 04 P06 | 10min | 3 tasks tasks | 5 files files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- [Roadmap]: The **full** `0001_init.sql` lands in Phase 1 — `documents`, `chunks` (nullable `embedding`), the HNSW index and `match_chunks`. HNSW builds on an empty table (unlike ivfflat), which is precisely what makes Phase 2 shippable with no embedding provider.
- [Roadmap]: Browser-direct signed-URL upload is a Phase 1 *structural* decision, not an optimisation — Vercel's 4.5 MB body cap is not configurable, and proxying works on a test PDF and fails mid-demo.
- [Roadmap]: Phase 3 owns the Bulgarian retrieval question as a hard exit gate (recall@5 >= 0.8) with no LLM in the loop, so a bad answer in Phase 4 is unambiguously a generation problem. — **⚠️ SECOND CLAUSE RETIRED 2026-08-20.** The gate ran and was NOT passed (0.500 vs 0.8), so the diagnostic guarantee never came into force: a wrong answer in Phase 4 may be a retrieval failure wearing a generation failure's clothes. The first clause held — the no-LLM boundary is intact, `grep -rni "anthropic|@ai-sdk|claude-sonnet" lib/ app/ components/` still returns nothing. See Blockers/Concerns and 03-RESULTS.md §8.
- [Roadmap]: Page attribution and heading path are captured in Phase 2 — retrofitting them means re-extracting and re-embedding every document.
- [Phase 01]: Kept the deprecated middleware.ts convention over Next 16's proxy.ts — the gate is verified working and plan acceptance criteria name the file; rename deferred to the Milestone 2 auth rewrite
- [Phase 01]: Password gate uses Web Crypto (crypto.subtle) not node:crypto, so one sessionToken() helper serves both the middleware runtime and the Node route handler
- [Phase 01]: Hardened the plan's login route sketch: an unset APP_PASSWORD now 500s instead of hashing the string 'undefined', and malformed bodies return the generic 401 instead of a zod error echoing input
- [Phase 01]: Pushed the migration with `supabase db push --db-url` instead of `link`/`--linked` — the CLI holds no access token, and --db-url authenticates with the connection string alone
- [Phase 01]: Replaced CLI typegen with scripts/gen-types.mjs calling @supabase/postgres-meta directly, because `supabase gen types` runs the generator in a Docker container even for a remote database
- [Phase 01]: Added db:verify --remote so the schema assertions could run without Docker — proves the live schema, explicitly NOT replay-from-zero
- [Phase 01]: slugifyFilename falls back to the 'document' stem unless the slug retains an ASCII letter — a bare emptiness check turns 'Ценоразпис 2026.pdf' into '2026.pdf', failing the plan's own DOC-07 assertion
- [Phase 01]: Browser uploads use a plain fetch PUT to the signed URL — verified at 6 MB against the hosted project; the uploadToSignedUrl fallback exists in the smoke script but was never taken
- [Phase 01]: tests/ts-resolve.mjs (node:module registerHooks) lets node --test import real .ts application source with extensionless imports, so unit tests no longer re-declare the code they test
- [Phase 01]: supabase-js select column lists must be single unbroken string literals — concatenation widens them to string and the row type collapses to GenericStringError
- [Phase 01]: Added lib/upload/putWithProgress.ts (XHR) because fetch cannot observe request-body progress — the plan mandated a Качване… {percent}% display and a fetch PUT in the same task, which is unimplementable
- [Phase 01]: Client components import @/lib/rag/config directly, never the @/lib/rag barrel — the barrel re-exports server-only modules and pulling it into a client bundle is a hard build error; types still come via import type, which is erased
- [Phase 01]: resolveMimeType falls back to an extension→mime lookup derived from ALLOWED_MIME_TYPES, because Windows reports an empty file.type for .md and sometimes .docx
- [Phase 01]: Phase 1's >4.5 MB browser upload was closed on automated evidence (6 MB production smoke) rather than a human test, at the user's explicit request — the byte path never touches Vercel at any size, so what remains unproven is only client-side memory/progress behaviour at size
- [Phase 02]: normalizeExtractedText also straightens U+201E/U+201A — the low-9 quotes are the OPENING forms in Bulgarian, so the research snippet left „12 март" asymmetric
- [Phase 02]: Abbreviation matching is case-folded and shared: endsWithAbbreviation is exported from sentences.ts and reused by dewrap.ts, so a PDF line wrapping after 'ул.' rejoins instead of splitting mid-sentence
- [Phase 02]: Removed EIK/DDS from BG_ABBREVIATIONS (acronyms that END a sentence, they merged two real ones) and added excl/incl to EN_ABBREVIATIONS
- [Phase 02]: EXT-04/EXT-06/CHUNK-01/CHUNK-03 left unchecked after plan 01 — the primitives exist but no document can reach failed and no chunk is written until plans 03/04
- [Phase 02]: chunkDocument never emits a chunk made only of carried overlap — the plan's packing loop would have published a verbatim copy of the previous chunk's tail as an independent row
- [Phase 02]: The D-11 hard window strips a trailing U+FFFD before snapping to whitespace: BPE cuts bytes and Cyrillic is 2 bytes/char, so a token-space cut would otherwise inject the exact mojibake D-14 exists to detect
- [Phase 02]: CHUNK-01/CHUNK-03/EXT-05 marked complete — measured on three real Bulgarian PDFs (prilojenie-6: 55 chunks, mean 446 tokens, 15 page spans, 2 open endings) against the research target of mean 442 / max 506
- [Phase 02]: extractPdf copies its Uint8Array before parsing — pdf.js transfers/detaches the caller's ArrayBuffer, so a second parse of the same bytes reported a valid PDF as corrupt
- [Phase 02]: PDFDocumentProxy has no destroy(); teardown is pdf.loadingTask.destroy(), matching unpdf's own withDocument
- [Phase 02]: gitignore fixed to tests/fixtures/* — git cannot re-include a file whose parent DIRECTORY is excluded, so the committed DOCX fixture was silently ignored
- [Phase 02]: EXT-01/02/03 marked complete after plan 02; EXT-05/EXT-06 left open until a chunk carries a page number and a document can reach failed (plans 03/04)
- [Phase 02]: replaceChunks reads its count back from the table (head:true count filtered by tenant+document) instead of trusting the payload length — delete and batched inserts share no transaction, so documents.chunk_count must be a database fact
- [Phase 02]: The claim sits OUTSIDE the try/catch that marks failed: a refused 409 must never overwrite the status of a run that is genuinely in flight
- [Phase 02]: Pitfall 7 is proven by processing a document BEFORE its bytes are uploaded — downloadObject fails, the row goes failed with a real message, and the retry after upload ends ready with errorMessage null
- [Phase 02]: FOUND-07/DOC-02/EXT-04/EXT-06/CHUNK-02 marked complete — all observable in npm run smoke:process: 15 pages, 43444 chars, 55 chunks, and a text-free PDF landing in failed with the Bulgarian no-text-layer copy
- [Phase 02]: Phase 2 EXIT GATE PASSED — a human read correct Bulgarian Cyrillic on Vercel preview dpl_D4XxyN1LR9RU2y9ieoe73MbjErx6 (15 pages, 43444 chars, 55 chunks, 0 broken characters), matching the local smoke run exactly
- [Phase 02]: The Vercel project is now connected to the GitHub repo — pushing a branch is what produces a preview deployment; before this, Phase 1's deploy went out by another route
- [Phase 02]: git config --local user.email = n75581408@gmail.com — Vercel SILENTLY skips builds whose commit author email is not on the connected GitHub account (no error, no failed deploy); user.name and the global config are untouched
- [Phase 02]: The empty-page count is re-derived from chunk rows by expanding each CLOSED [pageFrom,pageTo] range to every covered integer — an endpoint-only union reports a page swallowed inside a spanning chunk as empty; the exact list is logged by [PROCESS] and never persisted
- [Phase 03]: The user deferred both Task 3 prerequisite documents (отлагам 3 и 4) — Success Criterion 3 (cross-lingual, LANG-03) and the D-19b second gate run are explicitly OPEN, not met; plan 03-05 is the deadline
- [Phase 03]: EMB-01/EMB-03 left Pending after plan 03-01 — it builds the embedding primitives but writes no vector to any row; nothing is observable until 03-02's write-back, matching the EXT-04/CHUNK-01 precedent from phase 2
- [Phase 03]: embedTexts maps results by the API's own item.index into a pre-sized array, never by array position — a positional pairing hands every chunk a foreign vector silently, which reads exactly like 'the model is bad at Bulgarian' at the exit gate
- [Phase 03]: EMBEDDING is a new error code (502) not a reuse of EXTRACTION (422) — 422 tells the user their file is unreadable when the real fault is that OpenAI is down
- [Phase 03]: MIN_SIMILARITY ships at placeholder 0.0 for plan 03-06 to overwrite — text-embedding-3-* similarities run at roughly HALF of ada-002's, so pre-2024 advice (0.7-0.8) is wrong by 2x and would refuse everything
- [Phase 03]: EMB-01/EMB-02/EMB-03 marked COMPLETE — unlike 03-01 every claim is a Postgres measurement: vector_dims min=max=1536 on 55/55 chunks, column type vector(1536), chunks_embedding_hnsw_idx USING hnsw (embedding vector_cosine_ops) m=16 ef_construction=64
- [Phase 03]: embedding_model/embedding_dims are written EXPLICITLY on every vector write, never defaulted — the schema defaults actively lie, claiming text-embedding-3-small on 55 rows that had no vector, which is why the D-02 staleness predicate needs its embedding-is-null arm
- [Phase 03]: The vector write-back is a per-row UPDATE at concurrency 8, deliberately NOT a bulk insert-on-conflict (reworded from the plan's 'upsert' so the plan's own grep acceptance criterion is mechanically true) — PostgREST builds the full INSERT tuple before conflict resolution and chunks has NOT NULL columns without defaults
- [Phase 03]: The hosted database was found EMPTY (0 documents, 0 chunks, 0 storage objects) — 03-01's claim that prilojenie-6 was 'already in the database' was false, because smoke-process.mjs deletes every document it creates at step 7. Corpus rebuilt through the real pipeline from tests/fixtures/prilojenie-6.pdf; the seeding script was scratchpad-only and not committed
- [Phase 03]: EMB-05/EMB-06 marked COMPLETE — POST /api/search returned 3 ranked Bulgarian results through the real middleware gate, and `grep -rni "anthropic|@ai-sdk|claude-sonnet" lib/ app/ components/` returns nothing repository-wide, so the Phase 3/Phase 4 boundary holds by measurement
- [Phase 03]: First Bulgarian similarity data in the project's history — a monolingual BG question against prilojenie-6 tops out at ~0.60 with a 0.55-0.60 top-5 band. The pre-2024 blog thresholds (0.7-0.8) would refuse EVERY result, confirming config.ts's warning empirically. Not yet evidence about Bulgarian: one document, one genre, one language
- [Phase 03]: The similarity number is produced exclusively in SQL — no file under lib/rag/retrieve/ contains distance math, so the "higher is better" sign can only be inverted in one line of 0001_init.sql
- [Phase 03]: heading_path is joined in TypeScript from a second tenant-filtered read, NOT added to match_chunks' RETURNS TABLE — changing that shape would ripple into MatchChunksResult which Phase 4 consumes, and Phase 3 adds no migration
- [Phase 03]: Cross-lingual retrieval was deliberately NOT attempted in 03-03 — sample-en.md yields exactly one chunk, so any number measured against it is arithmetically guaranteed and would be a misleading data point rather than weak evidence
- [Phase 03]: Two plans in a row shipped docblocks that defeated their own grep acceptance criteria (03-02's "upsert", 03-03's "1 - (" and "(CLAUDE.md)" under grep -i) — prescribed prose describing a rule keeps tripping the grep enforcing it; reworded, meaning preserved
- [Phase 03]: retrieval:verify needed `enable_sort = off` in addition to the plan's `enable_seqscan = off` — at 55 rows the planner escaped to a Bitmap Index Scan on chunks_tenant_idx plus a top-N sort and still ignored the vector index. Not a weakened assertion: a negative control through <-> and <#> confirms a vector_cosine_ops index cannot serve them and does not appear in those plans
- [Phase 03]: D-24 closed by human audit — the user read the query plan in the Supabase SQL Editor and reported `Index Scan using chunks_embedding_hnsw_idx on chunks c`. The auto_explain path (needed to see the plan INSIDE match_chunks, which has SET clauses and can never be inlined) was not reported as tried; whether Phase 4 can profile the RPC from the inside is therefore unknown
- [Phase 03]: Plan 03-03's executor died silently after writing its SUMMARY and before its documentation commit — the orchestrator closed it out via the GSD spot-check fallback (SUMMARY present with Self-Check PASSED, all three task commits in git log)
- [Phase 03]: The backfill was tested by deliberately reconstructing the Phase-2 state (embedding=NULL with model/dims left at their misleading defaults) because Task 2's inline embedding meant a fresh seed already had vectors — and the D-21 model swap was then actually executed, not just documented: 3 rows relabelled to ada-002, predicate found exactly 3, backfill re-embedded and restored the label
- [Phase 03]: EMB-04 marked COMPLETE — hnsw.ef_search=100 is read as an exact entry of pg_proc.proconfig on the live project, which is table-size independent and independent of any query plan, so it cannot be satisfied by accident the way a plan-shaped assertion can. The companion search_path assertion is what keeps it usable: setting search_path='' (the Supabase advisor's suggested fix) would break the <=> operator outright
- [Phase 03]: D-18 gate: the user approved all 20 Bulgarian questions with ZERO rewrites, but gave a specific retrieval-robustness defence of p6-19 (kept colloquial because a client may write ungrammatically). Both facts must travel to 03-06 — zero rewrites is a materially weaker gate than a human rewording drafts, AND a specific technical defence of one question is not what a rubber stamp produces
- [Phase 03]: Only ONE cross-lingual direction was ever blocked, not both as the plan assumed — EN->BG needs an English QUESTION and a Bulgarian DOCUMENT, and the Bulgarian document existed, so those 10 pairs were written before the English document ever arrived. Same reasoning made eval-unanswerable-en.json writable: it asserts nothing is returned, which needs a haystack, not an English corpus to hit
- [Phase 03]: eval-crosslingual-bg-en.json carries 4 pairs, not the plan's 10 — the supplied English document is a 6-page Jotform template yielding 5 chunks, chunk 4 is an advert the user excluded, and the D-09 overlap duplicates each chunk's tail into the next so 'acceptable use', 'fees' and 'termination' each span two chunks and cannot be uniquely targeted. Padding to 5 would have added an ambiguous question, which is noise not a data point
- [Phase 03]: document_title was removed from BOTH cross-lingual fixtures — scoping a cross-lingual fixture to a document pre-answers the question it is asking. Unscoped, a target must outrank all 59 other chunks across both languages, which is what separates this from the rejected sample-en.md case where a single candidate made rank 1 arithmetic. What is weak about BG->EN is the SAMPLE SIZE, not the mechanism
- [Phase 03]: eval-retrieval.mjs refusals throw and set process.exitCode instead of calling process.exit() — on Node 24/Windows, exiting while a Supabase keep-alive socket is mid-close aborts libuv and the shell saw 127, not 1. Plan 03-06 reads that exit code, and an unrecognised 127 could be misread as a recall failure and trigger a needless D-21 model swap. Measured 127 -> 1
- [Phase 03]: Added --preflight-only to eval:retrieval so a fixture can be validated without scoring it — D-18 says a run before the user's review does not count, and the runner had no way to honour that except self-restraint. An eval fixture is keyed on content_hash and never on chunks.id, because replaceChunks re-inserts fresh uuids on every reprocess and the D-21 swap triggers exactly that
- [Phase 03]: D-19b is DEAD for Phase 3 — the niche Bulgarian accounting document was deferred a SECOND time (отлагам засега). Phase 3 will close with its recall number measured on one genre in one language (parliamentary legal prose) plus a 5-chunk English template. Whether the number holds across genres, which is what D-19 existed to learn, stays unknown
- [Phase 03]: A paraphrased BG question scored top-1 similarity 0.2754 in a runner smoke test, against the ~0.60 plan 03-03 measured — but 03-03's question reused срок/плащане/договор verbatim from the corpus and every fixture question deliberately does not. If the anti-leakage rule is what drove 0.60 -> 0.28 the exit gate is far harder than 03-03 implied, and that is the rule working, not a defect. One data point; no fixture was scored
- [Phase 03]: EMB-07 left PENDING on purpose after 03-05 — its first clause (a ~20-question Bulgarian eval set exists) is satisfied and committed, but its second clause (retrieval measurably passes it) is untouched because nothing has been scored. LANG-03 likewise has fixtures in both directions and a verdict in neither. Plan 03-06 owns both
- [Phase 03]: EXIT GATE 03-06: gate: fail — accept. recall@5 = 0.500 vs a gate of 0.8 on 20 reviewed Bulgarian questions. Phase 3 closes on a RECORDED FAILURE; the gate was NOT weakened to 0.7. Levers (smaller chunks, hybrid BM25+vector, query rewriting, reranker) deferred to Milestone 2 as a deliberate scope decision
- [Phase 03]: The D-21 swap was EXECUTED, not recommended, then REVERTED: -large scored 0.500 on the BG gate vs -small's 0.600 while winning EN->BG 0.600->0.900. At n=20/n=10 both differences are noise, and when differences are noise the cheaper model wins (-large costs 6.5x). Round trip -small -> -large -> -small cost ZERO migrations, proving the dimensions:1536 escape hatch in both directions
- [Phase 03]: Bulgarian answerable/unanswerable similarity populations are INVERTED on BOTH models (unanswerable median 0.3862 vs answerable 0.3413 on -small) — CHAT-04's refusal gate cannot be a similarity threshold for Bulgarian at ANY value. Hard input to Phase 4's design
- [Phase 03]: MIN_SIMILARITY = 0.16, recalibrated on -small after the revert. All four separators OVERLAPPED so the D-15 midpoint branch was unreachable; the strict D-14 rule gives 0.1921 but was NOT used because a correct chunk was retrieved at 0.1665 and 0.1921 would refuse it. Flagged as a judgement call, not applied silently
- [Phase 03]: BG->EN retrieval is 0.000 on both models — zero English chunks across 95 unscoped top-5 slots from Bulgarian questions. Not a sample-size artifact. LANG-03 marked Complete on its LITERAL wording ('is measured, and the result is documented'), with an inline REQUIREMENTS.md warning that this does NOT mean cross-lingual retrieval works. EMB-07 left NOT MET
- [Phase 03]: The premise 'a bad answer in Phase 4 is unambiguously a generation problem' is RETIRED — it depended on passing a gate that was not passed. If a real user paraphrases, retrieval hands generation the wrong context and the model answers confidently from it
- [Phase 03]: Lexical overlap is the strongest measured predictor of retrieval success — stronger than the embedding model and stronger than whether the question has an answer. Lexically-overlapping questions score 0.5988/0.6341; the 20 paraphrased fixture questions max at 0.4758, median 0.3413. Whether real accountants phrase lexically or semantically is unmeasured and decides whether 0.500 or 0.6341 describes production
- [Phase 04]: AI SDK pinned at ai@7.0.73 / @ai-sdk/anthropic@4.0.40 / @ai-sdk/react@4.0.76, NOT CLAUDE.md's 7.0.56/4.0.34/4.0.59 — @ai-sdk/react declares ai@7.0.73 as an EXACT dependency, so the lower pin would have put two copies of ai in the tree (the documented cause of duplicate-provider type errors). CLAUDE.md was corrected to match the install, in both its Supporting Libraries and Version Compatibility tables
- [Phase 04]: CHAT_MAX_HISTORY_MESSAGES is a message COUNT (20), deliberately not a token budget — the generation model's tokenizer is not cl100k_base, so a js-tiktoken budget would not be the cap it claims to be. CHAT_MAX_OUTPUT_TOKENS = 2000 exists because the provider otherwise defaults max_tokens to the 128k model ceiling, removing the only hard spend ceiling on the route
- [Phase 04]: D-03 and D-04 held under implementation: MIN_SIMILARITY stays 0.16 with no CHAT_MIN_SIMILARITY, and SEARCH_DEFAULT_TOP_K = 8 is reused with no chat-specific top-k. GENERATION is its own 502, not a reuse of EMBEDDING — reusing it would tell the operator their vectors are broken when the generation provider is down
- [Phase 04]: The Phase 3/4 boundary check MUST now be run case-SENSITIVE (grep -rn), never grep -rni. As of 04-01 the -i form matches three lines by design — two English prose comments and the UI-contract-verbatim Bulgarian string naming ANTHROPIC_API_KEY (mirroring embeddingKeyMissing, which names OPENAI_API_KEY the same way). The -i form can never be clean again; the -rn form still exits 1 and is the one that tests for import specifiers rather than prose
- [Phase 04]: Third occurrence of the project's recurring pattern: prescribed prose defeating the grep enforcing it. Both the plan's globals.css comment (contained the literal next/font) and its config.ts comment (named the model's API id) broke the plan's own acceptance criteria. Both reworded, meaning preserved, greps never weakened
- [Phase 04]: app/globals.css went from one line and zero tokens to a Tailwind v4 @theme block — --color-accent #1d4ed8 and --color-destructive #dc2626 pinned as exact hex rather than reached for as blue-700/red-600, because v4's OKLCH-retuned ramps do not round-trip to the v3 hexes. Verified by a clean production build, which is what proves the block parses
- [Phase 04]: CHAT-02 and CHAT-04 left PENDING after plan 04-01 despite being its frontmatter requirements — 04-01 installs the streaming SDK and declares CHAT_ABSTENTION_MARKER but imports neither and builds neither gate, so nothing streams and nothing refuses. Matches the EXT-04/CHUNK-01 (phase 2 plan 01) and EMB-01/EMB-03 (phase 3 plan 01) precedent: primitives declared, requirement unchecked until a call site exists
- [Phase 04]: The dashboard layout now owns HEIGHT only — h-[100dvh] flex-col with an unpadded, unconstrained main. Width, padding and scrolling moved DOWN into each page (h-full overflow-y-auto + mx-auto max-w-4xl px-6 py-8). Any new (dashboard) page that omits its own wrapper renders full-bleed; /chat omits it deliberately (max-w-3xl per the UI contract)
- [Phase 04]: The header lives in exactly one file, components/shell/AppHeader.tsx (server component) — the UI contract's fallback of a sibling route group with a duplicated header and a magic h-[calc(100dvh-57px)] was NOT taken; grep for 57px returns nothing repository-wide
- [Phase 04]: Plan 04-03 hit the prescribed-docblock-defeats-its-own-grep trap TWICE more (layout.tsx spelling out h-screen/100vh, format-pages.ts spelling out the rag barrel path) — instances three and four in this project. Both reworded, meaning preserved. This is now a planning-time smell, not an execution surprise
- [Phase 04]: CHAT-01 left Pending after 04-03 despite being in the plan's requirements frontmatter — the plan ships no chat UI and /chat returns 404 (observed). Same precedent as EXT-04/CHUNK-01 in phase 2 and EMB-01/EMB-03 in phase 3: primitives land in one plan, the requirement closes where it becomes observable
- [Phase 04]: /search?q= verified END TO END against a running dev server through the real middleware password gate, not inferred from source: q=тест renders тест in the textarea with counter 4 / 1000, and a 1500-char q is clamped to exactly 1000 by the SEARCH_MAX_QUERY_CHARS slice (maxLength does not clamp an initial value)
- [Phase 04]: Citation carries NO retrieval-score field, enforced by the TYPE not by discipline — and the test asserts `'similarity' in c === false` rather than `=== undefined`, because a `{ ...chunk }` spread would pass the weaker check. REQUIREMENTS bans numeric confidence, and the scores are not comparable across question languages (BG 0.30-0.49, EN 0.11-0.33), so one displayed number would mean two things
- [Phase 04]: extractCitedOrdinals deliberately does NOT skip code fences — that is the render-time rehype plugin's job after markdown parsing, and applying it here would mislabel an ordinal that is legitimately cited elsewhere in the same answer as „не е цитиран"
- [Phase 04]: lib/rag/chat/marker.ts imports NOTHING at all — not the streaming SDK, not config. The marker arrives as a parameter, which keeps config.ts its single owner and lets the test drive a short synthetic marker to prove the machine rather than a tuned constant
- [Phase 04]: SIXTH occurrence of the prescribed-docblock-defeats-its-own-grep trap — 04-04's marker.ts docblock carried the word its own `grep -rn "similarity" lib/rag/chat/` verification forbids; types.ts had the same defect and was pre-empted at authoring time. Both reworded to "score populations"/"retrieval-score field", measured numbers and reasoning preserved, greps never weakened. This is now a planning-time smell: when a plan prescribes BOTH a docblock and a grep forbidding a word, the docblock is what gets it wrong
- [Phase 04]: CHAT-03/CHAT-04 left PENDING after 04-04 despite being its frontmatter requirements — the plan builds Gate 2's decision logic and the ordinal map, but no answer exists, nothing renders a citation, and the "does not call Claude at all" clause belongs to Gate 1 in a different plan. Fifth instance of the precedent (EXT-04/CHUNK-01, EMB-01/EMB-03, CHAT-02/CHAT-04 after 04-01, CHAT-01 after 04-03)
- [Phase 04]: Gate 2's MECHANISM is now proven offline (30 assertions, no key, no network) but whether claude-sonnet-5 actually emits the marker when it should is untested and untestable until a plan calls the provider. That measurement is the most important thing left in phase 4: at recall@5 0.500 with inverted BG score populations, a model that answers from the wrong chunk instead of abstaining produces a confident, fluent, well-cited WRONG answer
- [Phase 04]: The four dependency-free chat components ship UNWIRED — /chat still 404s, so CHAT-01 and CHAT-04 stay Pending after 04-05. Fourth instance of the project's primitives-then-observability precedent (EXT-04/CHUNK-01, EMB-01/EMB-03, CHAT-02/CHAT-04 after 04-01)
- [Phase 04]: StageIndicator.tsx contains the string 'accent' ZERO times — it has no interactive element, so no focus ring, and the neutrality rule is enforced by absence rather than by a comment a later edit could ignore. The plan's own prescribed sentence ('never accent and never blue') would have broken the plan's own grep
- [Phase 04]: Sixth occurrence of prescribed-prose-defeats-its-own-grep, and the second where the plan warned in advance: StageIndicator (accent/blue), RefusalCard (destructive/red-/role=alert) and the exact message-key LINE COUNTS in RefusalCard (4) and ChatEmptyState (6) all forced rewording. Meaning preserved, no grep weakened
- [Phase 04]: The composer's text value is LIFTED to ChatPanel, not held locally — @ai-sdk/react@4's useChat has no input/handleInputChange (a removed pre-v5 API) and the ChatEmptyState example chips must be able to fill the box
- [Phase 04]: 'Centred in the transcript area' implemented as the transcript column being mx-auto with the empty-state content left-aligned — the UI contract's own chip container carries no justify-center/items-center, so visual centring was never specified. Flagged as a reversible judgement call
- [Phase 04]: The model is handed ORDINALS ONLY and the test proves it with a uuid-shaped REGEX over render(), not a comparison against the two fixture uuids — chunks.id still travels to the client via Citation.chunkId, it just never enters the prompt
- [Phase 04]: sanitize() strips the two CLOSING tokens and deliberately NOT the opening ones — only a closer can terminate a container, and the plan's suggested 'exactly one <document_excerpts> pair' assertion over-specified the contract its own <behavior> bullet states (exactly one closer). Implementation kept as prescribed; the test asserts the real property plus the structural fact that the opening tag is line 1 and unique
- [Phase 04]: SEVENTH occurrence of prescribed-prose-defeats-its-own-grep: 04-06's rule-3 text ('Every sentence that states a fact...') broke the plan's own lowercase case-sensitive grep. Reworded to 'End every sentence that states a fact...', meaning identical, grep never weakened
- [Phase 04]: CHAT-06/CHAT-07/LANG-01/LANG-04 left PENDING after 04-06 despite being its frontmatter requirements — nothing calls buildRagPrompt(), so no prompt is assembled, no document text reaches a model and no answer is written in any language. Sixth instance of the primitives-then-observability precedent
- [Phase 04]: The deviation from Anthropic's tool-result guidance for untrusted content now lives in lib/rag/prompt/context.ts's docblock with the escalation path named, not only in the plan — so it survives independently of the planning documents

### Pending Todos

[From .planning/todos/pending/ — ideas captured during sessions]

None yet.

### Blockers/Concerns

- **⚠️ MEASURED 2026-08-20 — Bulgarian retrieval quality: the central unknown now has a number, and the number FAILS the gate. Full evidence: `phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/03-RESULTS.md`.**
  **recall@5 = 0.500** on 20 reviewed Bulgarian questions against a Bulgarian document, versus a gate of **0.8**. The D-21 escape hatch was **executed for real** — `EMBEDDING_MODEL` swapped to `text-embedding-3-large` at `dimensions: 1536`, all 60 chunks re-embedded by `npm run embed:backfill` in one pass with no migration — and the gate **still fails**; on this fixture `-large` scored slightly *worse* than `-small` (0.600 → 0.500, a two-question difference on n=20). 8 of the 10 misses are genuine retrieval failures, not unfair questions; fixing both defensible fixture problems would reach at best 0.600.
  **GATE DECIDED 2026-08-20: `gate: fail — accept`.** Phase 3 closes on a recorded failure. The `-large` swap was **REVERTED** — at n=20/n=10 every model difference is noise, and when differences are noise the cheaper model wins (`-large` costs 6.5x and lost on the primary language). **The live model is `text-embedding-3-small` @ 1536, verified in Postgres: 60/60 embedded, dims min=max=1536, one `embedding_model` group, staleness predicate returns 0.** The gate was NOT weakened to 0.7.
  **Four findings matter more than the headline number, and all four are Phase 4's problem:**
  **(a) ⚠️ THE BULGARIAN SIMILARITY SCORE CARRIES NO USABLE SIGNAL — A HARD INPUT TO PHASE 4's DESIGN, NOT A FOOTNOTE.** The 15 unanswerable BG questions have a HIGHER median top-1 than the 20 answerable ones — **0.3862 vs 0.3413 on `-small`, and 0.3887 vs 0.3845 on `-large`. The populations are INVERTED on BOTH models.** Questions about VAT registration and Excel training beat questions the contract actually answers. **`CHAT-04`'s refusal gate CANNOT be built on a similarity threshold for Bulgarian at any value** — no constant separates the populations, because they are the wrong way round. For English the separation is real and correctly signed. `MIN_SIMILARITY = 0.16`: all four measured separators overlapped, so the D-15 midpoint branch was never reachable; the strict D-14 rule gives 0.1921 on `-small` and was NOT used because the lowest similarity at which a *correct* chunk was actually retrieved is 0.1665 and 0.1921 would refuse it (flagged as a judgement call in 03-RESULTS.md §7.2). Similarity is also **not comparable across question languages** — BG queries score 0.30–0.49 against anything, EN queries 0.11–0.33 — so one global constant means two different effective strictnesses.
  **(b) A Bulgarian query never retrieves an English chunk.** Zero English chunks across 95 unscoped top-5 slots from Bulgarian questions, on both models. BG→EN recall 0.000; EN→BG 0.900 (`-large`) / 0.600 (`-small`). Mixed-language tenants get silently monolingual answers to Bulgarian questions. **LANG-03 was marked Complete on its LITERAL wording — "is measured, and the result is documented" — NOT because cross-lingual retrieval works. It does not, in one direction.** See the annotation on the requirement line itself.
  **(c) Hub chunks dominate ranking.** Chunk 37 of `prilojenie-6` (493 tokens of mixed legal boilerplate) took rank 1 for 11 of 68 questions and a top-5 slot for 20 of 68. Only 34 of 60 chunks ever reached rank 1. A chunking/ranking weakness the model swap did not touch.
  **(d) Lexical overlap, not the model, is the strongest predictor of retrieval success.** The user's browser test („какъв е срокът на договора?", document-scoped, top-k=1) hit #1 at **0.6341** — but that question reuses „срок" and „договор" verbatim, the same lexical shape as 03-03's 0.5988. The 20 *paraphrased* fixture questions max out at 0.4758, median 0.3413. **This is the cleanest population separation found anywhere in the phase.** The honest statement is not "0.500 is an artifact of hard questions" — it is **retrieval is strong when the user's wording overlaps the document's wording and weak when it does not.** The fixtures are paraphrased, not artificially hard; the anti-leakage rule exists to stop a fixture measuring string matching.
  **Remaining levers are Milestone 2 and are a deliberate scope decision, not a patch:** smaller/more coherent chunks (a Phase 2 change), hybrid BM25 + vector search (most directly indicated — the misses are overwhelmingly cases where lexical matching would find the term), query rewriting/HyDE, a reranker.
  **Still unknown, and it is now the most decision-relevant open question in the project: do real accountants phrase questions lexically (like the user's test) or semantically (like the fixtures)?** Nobody has measured it, and it decides whether 0.500 or 0.6341 describes production. Related and still unanswered: whether 0.500 is a fact about Bulgarian, about `text-embedding-3-*`, about 500-token chunks, or about this one parliamentary contract — **D-19b was supposed to answer that and never happened.** The niche accounting document was deferred twice and never measured; legal boilerplate is close to a worst case for embedding retrieval, so the target corpus may well score better. One upload plus `npm run embed:backfill` starts answering both.

- **⚠️ RETIRED 2026-08-20 — the premise "a bad answer in Phase 4 is unambiguously a generation problem" NO LONGER HOLDS.** The roadmap decision that Phase 3 owns Bulgarian retrieval as a hard exit gate "so a bad answer in Phase 4 is unambiguously a generation problem" depended on **passing** that gate. It was not passed (recall@5 = 0.500 vs 0.8). Concretely: **if a real user paraphrases, retrieval will hand the generation step the wrong context and the model will produce a confident, fluent, well-cited answer built on it.** A wrong answer in Phase 4 may be a retrieval failure wearing a generation failure's clothes. Phase 4 must be designed against that failure mode rather than on the assumption it was eliminated upstream. The clean Phase 3/Phase 4 *code* boundary still holds — no LLM identifier exists anywhere under `lib/`, `app/` or `components/` — but the diagnostic guarantee it was meant to buy does not.
- ~~**Phase 2's failure modes are silent and one is environment-specific.**~~ **CLOSED 2026-08-10.** The human read correct Bulgarian Cyrillic on preview `dpl_D4XxyN1LR9RU2y9ieoe73MbjErx6` and reported "0 broken characters"; the deployed numbers (15 pages / 43444 chars / 55 chunks / language bg) match the local smoke run exactly. All five Phase 2 success criteria PASS — see phases/02-text-extraction-chunking/02-HUMAN-UAT.md.
- ~~**The similarity threshold for the refusal gate cannot be researched** — it must be calibrated on real data, separately for BG and EN, during Phase 3. Expect ~0.25–0.40 and expect the two languages to differ.~~ **CLOSED 2026-08-20 by measurement, and the prediction was wrong in an instructive way.** `MIN_SIMILARITY = 0.16`, *below* the predicted band. The languages did differ — but not in the way "calibrate separately for BG and EN" anticipated. **D-14 rejects per-language thresholds** because the correct floor depends on the language PAIR, not the question's language, and the cross-lingual pairs score lowest. More importantly, calibrating separately for Bulgarian is not possible at any value: its answerable and unanswerable populations are inverted. See the central-unknown blocker above and 03-RESULTS.md §3.
- 0001_init.sql has never been replayed from zero — Docker Desktop is not installed, so supabase db reset / npm run db:verify never ran. The assertions DO pass against the hosted project (npm run db:verify:remote), so the live schema is proven correct, but from-zero replay and dashboard-drift detection (supabase db diff) remain unverified. Run npm run db:verify the first time Docker is available.
- Phase 1's human gate covered four items in a real browser (login, upload, delete, wrong-type rejection). Four verification gaps remain — all machine-verified server-side but never eyeballed: a >4.5 MB browser upload, the >20 MB and duplicate rejection messages as rendered in the UI, and a Supabase Dashboard look after delete. Logged in phases/01-foundation-upload-full-schema/deferred-items.md.
- Phase 2's gate passed with three *evidence* gaps (no defects): the `[PROCESS]` log's own `emptyPages` value was never quoted off the deployed function so "log and page agree" is inferred rather than observed; the Node 22.x build-log line was never read (the `engines` pin is committed and the deployment worked); and English chunk boundaries were never eyeballed because `sample-en.md` yields exactly one chunk. Logged in phases/02-text-extraction-chunking/deferred-items.md.
- **⚠️ OPEN — Phase 3's two prerequisite documents are DEFERRED by the user (2026-08-19, plan 03-01 Task 3, verbatim: `отлагам 3 и 4`).** Neither has been supplied, and each holds a specific measurement open:
  **(a) A real-size ENGLISH document** (10+ pages, digital, expected 40+ chunks) — without it **Phase 3 Success Criterion 3, cross-lingual retrieval in both directions (`LANG-03`), CANNOT CLOSE.** The only English fixture, `tests/fixtures/sample-en.md`, yields exactly ONE chunk; with a single candidate the correct answer is rank 1 by definition, so any recall/MRR number measured against it is arithmetically guaranteed and proves nothing. (This is the same document that would close phase 2's deferred English-chunk-boundary gap.)
  **(b) A niche Bulgarian (accounting) document** — without it **the D-19b second gate run cannot happen.** D-19 specifies two runs deliberately: `prilojenie-6` for the fast loop and a real niche document before the phase closes, because whether the recall number holds *across genres* is itself the evidence. One run on parliamentary legal prose measures parliamentary legal prose, not the market.
  **Not blocked:** plans 03-02, 03-03 and 03-04 — all run against the already-processed `prilojenie-6.pdf`. **Deadline: plan 03-05**, where the fixtures `eval-crosslingual-bg-en.json`, `eval-crosslingual-en-bg.json` and `eval-bg-niche.json` are authored and both documents become genuinely required; plan 03-06's gate table has a row for each. Supplying either earlier is free — phase 2's pipeline processes an upload to `ready` with `embedding = NULL` and plan 03-02's backfill fills the vectors afterwards. If 03-05 arrives without them, it must write the `"_blocked"` fixture key and say so loudly rather than score four of six and call the gate passed. Full detail in phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/deferred-items.md.

- The `/search` page has never been opened by a human in a browser. Plan 03-03 verified it by fetching served HTML: status codes, the nav link and the full `<dt>/<dd>` row set were read off the response, but the panel's client interactivity (sliders re-rendering their labels, Ctrl+Enter) is unexercised. Low risk — ordinary controlled-input React — but it is inference, not observation. It is also the instrument plan 03-06 calibrates `MIN_SIMILARITY` with, so the first human to use it will be doing so under time pressure at the gate.
- Whether the plan INSIDE `match_chunks` can be profiled is unknown. `match_chunks` carries two `SET` clauses, so `pg_proc.proconfig` is non-null and PostgreSQL can never inline it — `EXPLAIN ANALYZE select * from match_chunks(...)` returns a bare `Function Scan` with no inner plan. The only route in is `auto_explain` writing to the Postgres logs, and the user did not report whether that path worked or was blocked by a missing role-level grant. D-24 was closed on the equivalent inlined query instead (`Index Scan using chunks_embedding_hnsw_idx on chunks c`, read by the user in the SQL Editor), which proves the opclass matches `<=>`. What stays unproven is Phase 4's ability to profile the RPC from the inside when retrieval is slow.
- The Phase 3 corpus is NOT durable — prilojenie-6 (55 chunks, fully embedded) exists only because plan 03-02 rebuilt it after finding the hosted database completely empty (0 documents, 0 chunks, 0 storage objects). Nothing guarantees it survives. If plans 03-03+ find no chunks, re-seed from tests/fixtures/prilojenie-6.pdf through createDocument -> createSignedUpload -> PUT -> processDocument, which now embeds inline.

## Session Continuity

Last session: 2026-08-21T17:07:29.037Z
Stopped at: Completed 04-06-PLAN.md
Resume file: None

Two independent answers are awaited, either can come without the other:

1. Review of the 20 Bulgarian eval questions (and the 10 EN→BG + 2×15 unanswerable) — a gate run before the review does not count.
2. The two deferred documents (real-size English, niche Bulgarian accounting) — their deadline was plan 03-05 and it has now passed. Upload via /documents, then `npm run embed:backfill`.

Next: `/gsd:execute-phase 3`

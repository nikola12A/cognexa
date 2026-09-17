# Requirements: Cognexa — Milestone v1.1 "Retrieval Quality & Client Scoping"

**Defined:** 2026-08-26
**Core Value:** A user uploads their company's documents and gets accurate, cited answers to questions about them — in Bulgarian and in English.

**Milestone goal:** Make retrieval find the right passage often enough to sell, and make it structurally unable to reach another client's document — the two conditions set before a first paid customer.

> **Wording note, load-bearing.** The phrase **"BM25" does not appear in this document and must not appear in any plan, commit message or outreach copy.** `pg_search` / ParadeDB — the extension that provides real BM25 — is confirmed absent from Supabase's extension build manifest and is not installable. The correct phrase is **"hybrid lexical + vector, fused with RRF."** This is not pedantry: BM25's term-frequency saturation (`k1`) and length normalisation (`b`) are exactly the properties that would blunt the measured hub-chunk problem, and `ts_rank_cd` has neither by default. See `research/STACK.md` § 1.1.

---

## v1.1 Requirements

### Deterministic Measurement Harness

The instrument comes before the change. Every number in this milestone is unreadable without it, and v1.0 recorded an unexplained case of the same question producing a fluent wrong-document answer once and a refusal minutes later.

- [x] **HARN-01**: An evaluation run repeated N times on an unchanged corpus and unchanged code produces bit-identical results, compared on ranks and `content_hash` values rather than on floats or aggregates
- [x] **HARN-02**: Query embeddings are frozen in a committed cache, so an eval run does not depend on the embedding API returning identical vectors for identical input
- [x] **HARN-03**: A run asserts a corpus fingerprint before scoring and refuses to produce a number if the corpus has drifted
- [x] **HARN-04**: Retrieval ordering has a deterministic secondary sort key, threaded through fusion, so rank ties cannot reorder between runs
- [x] **HARN-05**: `eval:compare` reports a named A/B comparison between two committed baseline result files
- [x] **HARN-06**: recall@10 and recall@20 are reported alongside recall@5, establishing whether a reranker fallback can possibly work
- [x] **HARN-07**: The 0.600 / 0.550 baseline is re-confirmed on the new instrument, with the same questions failing, before any retrieval code is changed

### Bulgarian Lexical Retrieval Arm

PostgreSQL ships no Bulgarian stemmer, no Bulgarian dictionary can be installed on Supabase, and no maintained Bulgarian stemmer exists on npm. Morphology is therefore supplied by the application.

- [x] **LEX-01**: A single normalisation function produces both the indexed lexemes and the query terms, so index-time and query-time processing cannot drift apart
- [x] **LEX-02**: Chunks carry a stored normalised text column and a `tsvector` column with a GIN index, backfilled for every existing chunk
- [x] **LEX-03**: The lexical arm is measured **alone**, before fusion, so an index that silently matches nothing is not mistaken for "hybrid did not help"
- [x] **LEX-04**: A positive control proves the lexical index matches at all — a query copied verbatim from a chunk retrieves that chunk at rank 1
- [x] **LEX-05**: The lexical mechanism is chosen by measurement between `tsvector` + `ts_rank_cd` and `pg_trgm` via `strict_word_similarity`, with **PGroonga as a third arm, time-boxed to one session and dropped immediately if its Cyrillic tokeniser fails the positive control**
- [x] **LEX-06**: Truncation-stemming length is chosen by a declared sweep scored on MRR, never on the recall@5 gate metric
- [x] **LEX-07**: A Bulgarian stop-word list is vendored into the repository as data, merged with a corpus-derived list, not added as a runtime dependency

### Hybrid Fusion

- [x] **FUSE-01**: Lexical and vector results are fused with Reciprocal Rank Fusion inside a single SQL function, not in TypeScript and not via a third-party package
- [x] **FUSE-02**: The retrieval function returns both arms' input ranks and scores as columns alongside the fused score, so arm isolation and complementarity can be measured without a second query path
- [x] **FUSE-03**: The RRF computation has a reference implementation in TypeScript with unit tests, matching the SQL
- [x] **FUSE-04**: The `/search` debug page shows lexical rank, vector rank and fused rank per result
- [x] **FUSE-05**: A committed boundary test enforces exactly one call site for the retrieval RPC and for direct `chunks` reads — this test does **not** exist today and is created, not extended
- [x] **FUSE-06**: The existing schema-drift assertions are **updated to match the new function body, never weakened to pass**
- [x] **FUSE-07**: The superseded retrieval function signature is explicitly dropped, so no unscoped overload survives and stays reachable
- [x] **FUSE-08**: If fusion alone does not reach the gate, a cross-encoder reranker over the top-20 is applied within the same phase, using the already-installed `rerank()` and requiring no new vendor account
- [ ] **FUSE-09**: Bulgarian retrieval reaches **recall@5 ≥ 0.75** on the committed 40-question evaluation set — **measured 32/40 = 0.800 on the frozen 40 (05-15), but the held-out set required by EVAL-03/Success Criterion 4 scored 8/20 = 0.400, non-overlapping Wilson intervals. Per D-10 this is overfitting, not the gate passing. `gate: fail — accept`, see 05-RESULTS.md §4/§8.**

### Refusal Relevance

Closes `CHAT-04`, carried unmet from v1.0: refusal works 6/6 but every refusal runs through the model, because gate 1 fires 0/6 on real questions.

- [x] **REFUSE-01**: Four candidate refusal signals are measured side by side on answerable and unanswerable question populations before any one is chosen — a fused RRF score is rank-derived and near-constant at the top of the ranking, so it cannot be assumed usable
- [x] **REFUSE-02**: The refusal decision lives in an isolated, pure, unit-testable function, decoupled from whichever signal wins
- [x] **REFUSE-03**: A false-refusal regression arm is measured in the same run as the refusal arm, so over-refusal cannot be traded silently for refusal coverage
- [x] **REFUSE-04**: Gate 1 fires on real unanswerable questions in both languages without calling the generation model — **or the requirement is recorded as honestly unmet with the measured distributions as evidence.** A confident pick that is not supported by separation between the populations is not an acceptable outcome — **closed as honestly unmet (D-16, 05-15): all four candidate signals AUC ≤ 0.50 (below chance for three of four), no usable operating point; `eval/baselines/refusal-signals.json` is the committed evidence. Declared a passing outcome in writing before this was measured.**

### Statistical Honesty of the Gate

`research/PITFALLS.md` computed, rather than asserted, that recall@5 ≥ 0.75 on 40 questions is a fragile instrument: one question is worth 2.5 points, the before/after confidence intervals overlap substantially, and a system whose true recall is 0.625 passes the gate 76% of the time if 20 configurations are tried. These requirements are the defence.

- [x] **EVAL-01**: The gate result is reported as `N/40` with the discordant-pair counts (miss→hit `b`, hit→miss `c`) and the McNemar p-value — never as a bare `0.750` — **05-RESULTS.md §4 reports N/40, named b/c, exact and pMid McNemar p, both Wilson intervals with overlap statements, m, subgroup b/c and the hub histogram, on every gate run in this phase.**
- [x] **EVAL-02**: The configuration search space is declared **in writing before the first gate run**, and every gate re-run is logged with its configuration and date, so the number of configurations tried is a known quantity rather than a forgotten one
- [x] **EVAL-03**: **A held-out set of at least 20 new Bulgarian questions, authored after the implementation is frozen and reviewed by the user, is run exactly once — and it BLOCKS the phase gate.** This is the only defence that works at this sample size — **20 questions (05-14), authored after `afde5112`, user-selected and hand-reworded verbatim, D-09 freeze checks + D-10 run-once receipt enforced in code, scored once (05-15), and its 8/20 result is exactly what blocked the phase from passing despite the frozen 40's 32/40. It did its job.**
- [x] **EVAL-04**: Aggregate improvement is checked against subgroup regression — conceptual questions must not get worse while concrete ones carry the average
- [x] **EVAL-05**: The hub-chunk histogram is reported, so a chunk dominating the ranking for unrelated questions is visible
- [x] **EVAL-06**: Every hit is attributed to the lexical arm, the vector arm or fusion-only, so the mechanism choice rests on data
- [x] **EVAL-07**: The 40-question fixture set is **frozen for the milestone** — not expanded, reworded or replaced mid-flight, because it is the only valid before/after instrument

### Per-Client Document Scoping

The buyer is an accounting firm serving many client companies. A chunk from client B surfacing in an answer about client A is tax information leaking between clients.

- [x] **SCOPE-01**: A user can create and rename a client
  > **Closed by 06-06, the page 06-05 left this waiting for.** `/clients` renders server-side with a create row (`POST /api/clients`) and inline rename on every row (`PATCH /api/clients/{id}`), reachable as the fourth header nav link, with a named empty state for a firm that has none yet. The shared tier is listed but offers neither verb — archiving or renaming it would make every legacy document unreachable, and it is recognised by the derived `isShared` flag rather than by its display name. **Verified by `npm run build` and the full test suite, NOT yet by a human in a browser** — 06-10 is the human verification checkpoint for the whole scoping surface.
- [x] **SCOPE-02**: A document is assigned to a client at upload, and can be reassigned afterwards
  > **Closed by 06-07, which built the users 06-05's write paths did not have.** The assignment half is a `<select>` above the drop target, rendered *before* a file is picked and defaulting to the shared tier by its derived `isShared` flag; when the client list cannot load, the drop target goes dead rather than letting a file into a state the server will reject. The reassignment half is an inline select on every row of `/documents`, firing `PATCH /api/documents/{id}` on `change` — optimistic, no save button, reverting on failure. A row always offers its own client even when that client is archived, so moving a document off an archived client does not first require a data change the user did not ask for.
- [ ] **SCOPE-03**: Firm-wide documents are presented everywhere as a **named** scope ("Общи документи на кантората"), including as its own row in the picker — never as an empty field or an unlabelled absence
  > **Left PENDING even after 06-08, on purpose — every known surface is now covered, but nothing closes this AS a deliverable.** The upload selector, the per-row reassignment select, the `/documents` filter, the `/clients` page and now the chat picker each render the firm-wide tier as its own named row, labelled from its own `name` and never blank — `grep -rn "Общи документи на кантората"` finds it in all five. But "everywhere" is a claim about the whole surface holding together, not about five independent plans each doing their own part correctly, and no plan owns verifying the union. Thirteenth instance of the project's primitives-then-observability precedent. **06-10's human verification checkpoint is where this closes.**
- [x] **SCOPE-04**: The client filter is enforced **inside the retrieval SQL function**, not at a call site
  > **Closed by 06-04, not by 06-03.** 06-03 put the predicate inside `search_chunks_scoped`'s one `allowed_docs` CTE, but its only caller filled `p_client_ids` with every client id the tenant had — so the filter existed and admitted everything. 06-04 deleted that provisional lookup; the ids now come from the caller's `ClientScope` through one pure resolver, and the filtering still happens only in SQL. **What is still unmeasured:** no tenant has a second client yet, so isolation between two clients is true by construction and not by observation — 06-09 owns that.
- [x] **SCOPE-05**: The scope is a required argument in TypeScript, not an optional field — a call site that omits it must fail to compile rather than silently retrieve everything
  > **Closed by 06-04 on the TypeScript half; the WIRE half closed in 06-05 and is worth recording separately.** 06-04 had to ship `clientScope` as `.optional()` in both route bodies with a `?? { kind: 'shared' }` fallback, because nothing sent the field and requiring it would have 400'd every chat request for a wave. 06-05 deleted both fallbacks and both `.optional()`s: an absent scope is now a 400 from zod, so "the caller chose the firm-wide tier" and "the caller forgot the field" are finally distinguishable. The schema lives in `lib/rag/retrieve/scope.ts` and is imported by both routes, so the two cannot drift.
- [x] **SCOPE-06**: The second, currently unscoped read that renders document titles and quoted passages is scoped too — it is outside the retrieval function and is the most easily missed hole in the phase
- [ ] **SCOPE-07**: A cross-client isolation test proves a question scoped to client A cannot retrieve client B's chunk, run against the **deployed** URL, and proves the *filter* excluded it rather than the ranking
- [x] **SCOPE-08**: The chat carries a persistent client picker, visible on every turn, that does not reset between questions
  > **Closed by 06-08.** The picker's selection is `localStorage`-backed and re-validated against the live client list on load (an archived or deleted client cannot survive as a stale selection), and it persists across a turn, a reset, a stream error and a full page reload.
- [x] **SCOPE-09**: The documents list can be filtered by client and shows a visible shared bucket
  > **Closed by 06-07.** `listDocuments` applies the client filter with `.eq('client_id', …)` on the same query the tenant filter already sits on — never over a fetched array, which would ship every client's document titles to a page that asked for one client's. The selection rides a `?client=` search param so it survives a reload and a `router.refresh()`, and `GET /api/documents` honours the same param so the list's status poll cannot quietly replace a filtered page with everything. The shared bucket is the second option, named by its own row. `Всички клиенти` is the default **and exists on `/documents` only** — that page is a management list that retrieves nothing, while the chat picker is the retrieval scope; `grep -rn "Всички клиенти" components/chat/` returns nothing by design.
- [x] **SCOPE-10**: A client with documents is archived rather than hard-deleted, and its documents are not cascade-deleted
  > **Closed by 06-06. The guarantee was already structural after 06-05** — `archiveClient`/`restoreClient` stamp and clear `archived_at`, `lib/rag/store/clients.ts` contains no deletion call, no `DELETE` handler exists anywhere under `app/api/clients/`, `0004`'s `on delete restrict` backs it from the database side, and `tests/clients.test.mjs` asserts that absence. **What 06-06 adds is the user and the honesty of the copy:** an archive control behind a two-step inline confirm that says „Документите остават.", an „Архивиран" badge on the archived row, and „Възстанови" beside it. The control is deliberately NEUTRAL, not destructive red — painting it red would claim a data loss that does not happen, on a screen used under statutory retention obligations. **Not yet observed by a human in a browser; 06-10 owns that.**
- [x] **SCOPE-11**: Every answer carries a visible scope label naming what it was allowed to search, so a wrong-document answer is distinguishable from a correct one at a glance
  > **Closed by 06-08.** A `ScopeBadge` renders above every answered turn, fed by a per-turn `data-scope` value the server writes into the stream — never by the picker's current client-side state, which could have changed since the request that produced this particular answer was sent.
- [x] **SCOPE-12**: Refusal copy names the scope that was searched
  > **Closed by 06-08.** The same `ScopeBadge` renders above `RefusalCard` too; the refusal copy itself is byte-identical and `RefusalCard` was not modified — the badge is what supplies the scope, not a rewrite of the refusal text.
- [x] **SCOPE-13**: Citation chips carry the client name
  > **Closed by 06-08, the render 06-04 left waiting for.** The data has existed since 06-04 — `listChunkHeadingPaths` reads the name in the same scoped query that admits the chunk, and `RetrievedChunk.clientName` is non-optional — but nothing rendered it until now. `Citation` carries `clientId`/`clientName`, and `CitationChip.tsx` renders the name after the page range. Eleventh instance of this project's primitives-then-observability precedent (EXT-04/CHUNK-01, EMB-01/EMB-03, CHAT-02/CHAT-04, SCOPE-01/03/10/15 after 06-02) — this is where it closes.
- [x] **SCOPE-14**: Whether `client_id` is filtered by join or denormalised onto chunks is decided by an `explain (analyze, buffers)` probe against a seeded multi-client fixture — **two research documents reach opposite conclusions, so this is settled by output, not by argument**
- [ ] **SCOPE-15**: The Phase 5 fixtures — **the frozen 40 AND the held-out 20** — are re-run after scoping ships, because shared documents compete for the same top-k slots and can silently move either number. **Explicit carried risk from Phase 5's close (`gate: fail — accept`, 05-RESULTS.md §4/§8): the frozen 40 scored 32/40=0.800 but the held-out 20 scored only 8/20=0.400, non-overlapping Wilson intervals — a measured overfitting gap, not noise. The honest current retrieval-quality baseline is 0.400, not 0.800; re-measuring only the frozen 40 here would repeat the same mistake.**

---

## Future Requirements

Deferred until a real paying accountant has used the product. This ordering is deliberate: building the platform before confirming somebody buys is the exact failure of the user's previous project.

### Platform

- **AUTH-05**: Sign-up and log-in via Supabase Auth
- **AUTH-06**: RLS policies enforcing tenant isolation on every customer-data table
- **AUTH-07**: `tenant_id` derived from the authenticated session rather than an env var
- **QUAL-05**: Persisted, reloadable conversations
- **QUAL-06**: Background processing worker rather than inline (also unblocks raising the 20 MB upload cap)

### Retrieval, next round

- **LEX-08**: A ported BulStem implementation, if truncation stemming's positive control passes but real recall does not move
- **FUSE-10**: Per-scope retrieve-then-fuse (client top-k + shared top-k, merged), if `SCOPE-15` measures shared-document crowding
- **EVAL-08**: Client-scoped evaluation fixtures

### Ingestion

- **ING-01**: OCR for scanned PDFs
- **ING-02**: XLSX / HTML / EML extraction

---

## Out of Scope

Explicitly excluded. Anti-features carry the reason they are actively harmful, not merely deferred.

| Feature | Reason |
|---|---|
| **"BM25" as a claim or a mechanism** | `pg_search` / ParadeDB is not in Supabase's build manifest and cannot be installed. Claiming it in copy or plans creates a promise the platform cannot keep |
| **A Bulgarian dictionary inside Postgres** (`ispell`, hunspell, `synonym`, `thesaurus`) | Every data-driven template needs files under `$SHAREDIR/tsearch_data` on the DB server filesystem, which Supabase does not expose. Branch closed, confirmed by a 10-minute probe |
| **`unaccent`** | Verifiably inert on Bulgarian — the shipped rules file has exactly two Cyrillic rules and neither involves a Bulgarian letter. Pure cost |
| **A `GENERATED ALWAYS AS` tsvector column** | Cannot call the TypeScript normaliser, so it silently reintroduces index/query asymmetry — the single most likely way the lexical arm ends up matching nothing |
| **A user-facing hybrid/semantic toggle** | Exposes implementation detail; the product should be opinionated |
| **Showing the fused score to the user** | It is a rank artifact with no calibrated meaning. Reinforces the existing v1.0 ban on numeric confidence, which was justified by Bulgarian's inverted similarity populations |
| **Auto-generated synthetic eval questions** | Actively dangerous — inflates recall by reusing chunk vocabulary, the same mechanism already suspected of producing the measured lexical-vs-paraphrase gap |
| **Changing the 40-question fixture set mid-milestone** | Destroys the only valid before/after instrument |
| **LLM-as-judge answer metrics** | Reimports the non-determinism this milestone exists to eliminate |
| **Eval in CI on every PR, or a live quality dashboard** | Cost and noise against a fixture set this small |
| **A "search all clients" escape hatch anywhere in the UI** | It will get clicked by accident, and one accident is the leak the phase exists to prevent |
| **Auto-assigning a client by parsing document contents** | A wrong auto-assignment *is* the leak |
| **Client hierarchy, sub-entities, engagements** | One flat level only. Complexity nobody asked for |
| **Cascading delete of a client's documents** | Wrong given statutory retention obligations |
| **Per-client retrieval tuning knobs** | Exposes implementation detail and multiplies the configuration space the gate is already fragile against |
| **Anything requiring auth** — per-user permissions, ethical walls, audit logs, a client portal | No auth this milestone, by decision |
| **`text-embedding-3-large`** | Executed for real in v1.0 and reverted: worse on Bulgarian at 6.5× the cost. The model is not the lever |
| **Scanned PDFs / OCR, XLSX, PPTX** | Unchanged from v1.0 — cost and complexity cliff, deferred |

---

## Traceability

Populated at roadmap creation, 2026-08-26. Two phases, numbering continuing from v1.0.
The **Sequence** column names the hard-ordering step inside each phase (see ROADMAP.md § Hard internal sequence)
— those are dependencies, not preferences, and a plan order that violates them makes the phase's own numbers unreadable.

| Requirement | Phase | Sequence | Status |
|---|---|---|---|
| HARN-01 | 5 | 5.1 harness | Complete (05-02) |
| HARN-02 | 5 | 5.1 harness | Complete (05-02) |
| HARN-03 | 5 | 5.1 harness | Complete (05-02) |
| HARN-04 | 5 | 5.1 harness | Complete (05-02) |
| HARN-05 | 5 | 5.1 harness | Complete (05-03) |
| HARN-06 | 5 | 5.1 harness | Complete (05-03) |
| EVAL-01 | 5 | 5.1 harness — the reporting format `eval:compare` emits | Complete (05-03, final gate report 05-15) |
| EVAL-05 | 5 | 5.1 harness — reported on the baseline run | Complete (05-03) |
| EVAL-07 | 5 | 5.1 harness — fixture freeze declared | Complete (05-01) |
| HARN-07 | 5 | **5.2 baseline gate — blocks every retrieval change** | Complete (05-06) |
| EVAL-02 | 5 | **5.2 — declared in writing, dated, before the first gate run** | Complete (05-04) |
| LEX-01 | 5 | 5.3 lexical arm alone | Complete (05-05) |
| LEX-02 | 5 | 5.3 lexical arm alone | Complete (05-07) |
| LEX-03 | 5 | **5.3 — measured alone, before fusion exists** | Complete (05-09) |
| LEX-04 | 5 | **5.3 — positive control, gates fusion** | Complete (05-09) |
| LEX-05 | 5 | 5.3 lexical arm alone | Complete (05-09) |
| LEX-06 | 5 | 5.3 — swept on MRR, never on the gate metric | Complete (05-09) |
| LEX-07 | 5 | 5.3 lexical arm alone | Complete (05-05) |
| FUSE-05 | 5 | 5.3 — created here, not extended, not deferred to Phase 6 | Complete (05-08) |
| FUSE-01 | 5 | 5.4 fusion | Complete (05-10) |
| FUSE-02 | 5 | 5.4 fusion | Complete (05-10) |
| FUSE-03 | 5 | 5.4 fusion | Complete (05-10) |
| FUSE-04 | 5 | 5.4 fusion | Complete (05-11) |
| FUSE-06 | 5 | 5.4 fusion | Complete (05-11) — assertions 4 → 6, never weakened |
| FUSE-07 | 5 | 5.4 fusion | Complete (05-10) |
| REFUSE-01 | 5 | 5.4 refusal-signal measurement | Complete (05-12) |
| REFUSE-02 | 5 | 5.4 refusal-signal measurement | Complete (05-12) |
| REFUSE-03 | 5 | 5.4 refusal-signal measurement | Complete (05-12) |
| FUSE-08 | 5 | 5.5 gate — in-phase lever, only if 5.4 falls short | Complete (05-13) |
| FUSE-09 | 5 | 5.5 gate | **Not met (05-15)** — frozen 40 reached 32/40=0.800 but held-out scored 8/20=0.400, non-overlapping; D-10 overfitting-divergence; `gate: fail — accept` |
| REFUSE-04 | 5 | 5.5 gate — closes as met **or** as honestly unmet with the distributions as evidence | Complete (05-15) — honestly unmet (D-16), a declared passing outcome |
| EVAL-03 | 5 | **5.5 — authored after freeze, run once, BLOCKS the phase gate** | Complete (05-14 authored, 05-15 scored) |
| EVAL-04 | 5 | 5.5 gate | Complete (05-13) |
| EVAL-06 | 5 | 5.5 gate | Complete (05-13) |
| SCOPE-14 | 6 | **6.1 — `explain (analyze, buffers)` probe before the migration shape is committed** | Complete |
| SCOPE-04 | 6 | 6.2 enforcement | Complete (06-04) |
| SCOPE-05 | 6 | 6.2 enforcement | Complete (06-04 TypeScript, 06-05 wire) |
| SCOPE-06 | 6 | 6.2 enforcement — the read outside the retrieval function | Complete (06-04) |
| SCOPE-07 | 6 | 6.2 enforcement — against the deployed URL | Pending |
| SCOPE-01 | 6 | 6.3 write path + UI | Complete — store + API 06-05, /clients page 06-06 |
| SCOPE-02 | 6 | 6.3 write path + UI | Complete — writes 06-05, selector + per-row reassignment 06-07 |
| SCOPE-03 | 6 | 6.3 write path + UI | Pending — every known surface now names it (06-06's /clients page, 06-07's upload selector/reassignment/documents filter, 06-08's chat picker), but no plan closes it as its own deliverable; left for 06-10's human verification to confirm "everywhere" holds |
| SCOPE-08 | 6 | 6.3 write path + UI | Complete (06-08) — localStorage-backed, re-validated against the client list, survives a turn, a reset, a stream error and a reload |
| SCOPE-09 | 6 | 6.3 write path + UI | Complete — server-side ?client= filter, 06-07 |
| SCOPE-10 | 6 | 6.3 write path + UI | Complete — structural in 06-05, archive/restore UI 06-06 |
| SCOPE-11 | 6 | 6.3 write path + UI | Complete (06-08) — ScopeBadge above every answered turn, fed by a per-turn `data-scope` stream part, never by current picker state |
| SCOPE-12 | 6 | 6.3 write path + UI | Complete (06-08) — the same badge renders above RefusalCard; the refusal copy itself is byte-identical and RefusalCard is unmodified |
| SCOPE-13 | 6 | 6.3 write path + UI | Complete (06-08) — data landed 06-04, `Citation` carries clientId/clientName, and the chip renders the name after the page range |
| SCOPE-15 | 6 | **6.4 — necessarily the last thing in the milestone** | Pending |

**Coverage:**
- v1.1 requirements: 49 total
- Mapped to phases: 49 ✓ (Phase 5: 34 · Phase 6: 15)
- Unmapped: 0
- Duplicated across phases: 0

**Note on the SCOPE-14 probe.** It is listed under Phase 6 step 1 because that is where its output is *consumed* —
the migration shape is committed on its evidence. ROADMAP.md recommends *running* it during Phase 5 step 2, where
the cost is near zero and it de-risks the Phase 6 migration well in advance. Running it early does not move the
requirement to Phase 5.

**Note on REFUSE-04.** Its Phase 5 success criterion is deliberately written so that "gate 1 fires without calling
the model" and "recorded as honestly unmet with the measured distributions as evidence" are both passing outcomes.
A criterion that could only be met by the gate firing would silently delete the second half of the requirement.
Phase 3 closed `gate: fail — accept`; that precedent stands.

---
*Requirements defined: 2026-08-26*
*Last updated: 2026-09-14 — Phase 5 closed (05-15): 32 of 34 requirements Complete, FUSE-09 Not met (D-10 overfitting-divergence, `gate: fail — accept`), REFUSE-04 Complete as honestly-unmet (D-16). Phase 6 traceability unchanged, still Pending.*

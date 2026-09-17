# Roadmap: Cognexa

## Milestones

- ✅ **v1.0 RAG MVP** — Phases 1-4 (shipped 2026-08-24) — [archive](milestones/v1.0-ROADMAP.md) · [requirements](milestones/v1.0-REQUIREMENTS.md) · [summary](MILESTONES.md)
- 🔨 **v1.1 Retrieval Quality & Client Scoping** — Phases 5-6 (planned 2026-08-26) — [requirements](REQUIREMENTS.md) · [research](research/SUMMARY.md)

## Phases

<details>
<summary>✅ v1.0 RAG MVP (Phases 1-4) — SHIPPED 2026-08-24</summary>

- [x] Phase 1: Foundation, Upload & Full Schema (4/4 plans) — completed 2026-08-09
- [x] Phase 2: Text Extraction & Chunking (5/5 plans) — completed 2026-08-10
- [x] Phase 3: Embeddings, Vector Storage & the Bulgarian Retrieval Gate (6/6 plans) — completed 2026-08-20, **exit gate FAILED and accepted** (recall@5 0.600 vs 0.8)
- [x] Phase 4: RAG Chat, Citations & the Refusal Gate (11/11 plans) — completed 2026-08-24, **exit gate PASSED** (5/5 criteria on the deployed URL)

Full phase details, success criteria and the dated annotations are in
[milestones/v1.0-ROADMAP.md](milestones/v1.0-ROADMAP.md).

</details>

### 🔨 v1.1 Retrieval Quality & Client Scoping (Phases 5-6)

- [x] **Phase 5: Hybrid Lexical + Vector Retrieval, on a Deterministic Instrument** - Bulgarian retrieval finds the answering passage often enough to sell, measured on an instrument that cannot lie — completed 2026-09-14, **exit gate FAILED and accepted** (frozen 40: 32/40=0.800 passed; held-out: 8/20=0.400 did not, non-overlapping — D-10 overfitting-divergence, see 05-RESULTS.md)
- [ ] **Phase 6: Per-Client Document Scoping** - a question about one client is structurally incapable of reaching another client's document

## Phase Details

### Phase 5: Hybrid Lexical + Vector Retrieval, on a Deterministic Instrument
**Goal**: Bulgarian retrieval reaches a sellable hit rate on the committed 40-question set — via a lexical arm fused with the existing vector arm using Reciprocal Rank Fusion — and every number that says so is reproducible, comparable and reported in full. Refusal stops depending solely on the model's own abstention marker.
**Depends on**: Phase 4 (v1.0 — shipped)
**Requirements**: HARN-01, HARN-02, HARN-03, HARN-04, HARN-05, HARN-06, HARN-07, LEX-01, LEX-02, LEX-03, LEX-04, LEX-05, LEX-06, LEX-07, FUSE-01, FUSE-02, FUSE-03, FUSE-04, FUSE-05, FUSE-06, FUSE-07, FUSE-08, FUSE-09, REFUSE-01, REFUSE-02, REFUSE-03, REFUSE-04, EVAL-01, EVAL-02, EVAL-03, EVAL-04, EVAL-05, EVAL-06, EVAL-07

**Success Criteria** (what must be TRUE):

  1. **The instrument is trustworthy before anything is changed.** An evaluation run repeated on an unchanged corpus and unchanged code produces bit-identical output, compared on ranks and `content_hash` values rather than on floats or aggregates; a run against a drifted corpus refuses to emit a number at all; and the v1.0 baseline is re-measured on this new instrument with the *same individual questions* failing, committed as a baseline file, **before one line of retrieval code changes**. If the re-measurement does not land on 0.600 / 0.550, the divergence is explained in writing rather than absorbed — a harness that quietly produces a different number is a worse instrument than the one it replaced. recall@10 and recall@20 are reported alongside recall@5, so it is known whether a top-20 reranker fallback could ever recover the misses.

  2. **The lexical arm is proven to match something, alone, before it is ever fused.** A query copied verbatim out of a chunk retrieves that chunk at rank 1 (the positive control), and the arm's standalone recall is measured and recorded on the real fixtures. Only then is the mechanism chosen — `tsvector` + `ts_rank_cd` against `pg_trgm` `strict_word_similarity`, with PGroonga time-boxed to one session and dropped the moment its Cyrillic tokeniser fails the same control — by measurement rather than by argument. This criterion exists because a lexical index that silently matches nothing coalesces to zero for every row and produces a fused ranking byte-identical to pure vector search, which is indistinguishable from "hybrid did not help."

  3. **Retrieval is one function with one call site, and every hit is attributable.** A single SQL function computes the fusion and returns each result's lexical rank, lexical score, vector rank, vector score and fused score as columns; a committed boundary test proves there is exactly one call site for that RPC and for direct `chunks` reads; the superseded function signature is explicitly dropped so no unscoped overload survives; and the existing schema-drift assertions are updated to the new body rather than weakened to pass. The consequence a human can observe: on `/search`, every result shows all three ranks, and the eval attributes every hit to the lexical arm, the vector arm or fusion alone.

  4. **The gate is reported in full, or it has not been passed.** Bulgarian retrieval reaches **recall@5 ≥ 0.75** on the frozen 40-question set — reported as `N/40` with the discordant-pair counts (`b` miss→hit, `c` hit→miss), the McNemar p-value, and the count of configurations tried against a search space that was declared in writing and dated *before the first gate run*; accompanied by a subgroup non-regression check (conceptual questions must not get worse while concrete ones carry the average) and the hub-chunk histogram. **And a held-out set of at least 20 new Bulgarian questions, authored after implementation freeze, reviewed by the user and run exactly once, must also pass — it blocks this phase and no 40-question result substitutes for it.** A cross-encoder reranker over the top-20 is an in-phase lever if fusion alone falls short; the threshold does not move and the fixture set does not change.

  5. **Refusal rests on a measured judgement, and the honest outcome is a passing outcome.** Four candidate refusal signals are measured side by side across answerable and unanswerable populations in both languages, with a false-refusal regression arm measured in the same run so over-refusal cannot be traded silently for refusal coverage; the decision lives in an isolated, pure, unit-testable function decoupled from whichever signal wins. The phase then closes **either** with gate 1 firing on real unanswerable questions in both languages without the generation model being called, **or** with `CHAT-04` recorded as honestly unmet and the measured distributions committed as the evidence. A confident pick unsupported by separation between the populations is not an acceptable outcome; Phase 3's `gate: fail — accept` is the precedent.

**Hard internal sequence** (these are dependencies, not preferences — a plan order that violates them makes the phase's own numbers unreadable):

  1. Deterministic harness (HARN-01…06) — frozen query-embedding cache, corpus fingerprint, repeat-run identity assertion, deterministic secondary sort key threaded through fusion, `eval:compare`, recall@10/@20. Fixture set declared frozen (EVAL-07); McNemar / hub-chunk reporting built into the tooling (EVAL-01, EVAL-05).
  2. Baseline re-confirmation on the new instrument (HARN-07) + the lexical-overlap audit + the cheap platform probes. **Nothing in retrieval changes until this is committed.** The configuration search space is declared in writing here (EVAL-02), before any retrieval code exists, so it cannot be retrofitted. This is also the cheapest place to run the `explain (analyze, buffers)` probe that Phase 6 needs (SCOPE-14) — it de-risks the later migration shape at near-zero cost.
  3. Lexical arm alone (LEX-01…07) + its positive control (LEX-04) + the standalone measurement (LEX-03) + the new call-site boundary test (FUSE-05, created here because the lexical arm is itself a second path to chunk data). Truncation-stemming length is swept on MRR, never on the gate metric (LEX-06).
  4. RRF fusion in SQL (FUSE-01…07) and refusal-signal measurement (REFUSE-01…03). Fusion is computed in the SQL function, not in TypeScript, so Phase 6 has exactly one predicate location to enforce scoping in.
  5. Implementation freeze → held-out authoring → the statistical-honesty gate (FUSE-08 if needed, FUSE-09, REFUSE-04, EVAL-03, EVAL-04, EVAL-06). EVAL-03 cannot be an early task: a held-out set authored before freeze is not held out.

**Plans**: 15 plans in 13 waves (this phase is deliberately near-sequential: the Hard internal sequence is a dependency chain, not a preference)

Plans:
- [x] 05-01-PLAN.md — relocate every eval asset to eval/, label and freeze the 40, eval tenant, one-command corpus rebuild
- [x] 05-02-PLAN.md — frozen query-embedding cache, corpus fingerprint vs config stamp, repeat-run identity, tiebreak declared
- [x] 05-03-PLAN.md — recall@10/@20 from one retrieval, hub histogram, McNemar/Wilson, eval:compare
- [x] 05-04-PLAN.md — platform capability probes, and the dated configuration search space (EVAL-02)
- [x] 05-05-PLAN.md — normalizeForLexical and the vendored Bulgarian stop-word list
- [x] 05-06-PLAN.md — baseline re-confirmed on the new instrument + lexical-overlap audit (CHECKPOINT, blocks all retrieval change)
- [x] 05-07-PLAN.md — content_norm / content_tsv / GIN index, live write path, backfill
- [x] 05-08-PLAN.md — the retrieval boundary test (FUSE-05, created not extended)
- [x] 05-09-PLAN.md — the lexical arm alone: positive control, mechanism choice, MRR sweep, complementarity ceiling
- [x] 05-10-PLAN.md — RRF fusion in SQL, the superseded signature dropped, TypeScript reference and rewire
- [x] 05-11-PLAN.md — drift assertions 4 to 6+, /search three-rank drill-down (CHECKPOINT)
- [x] 05-12-PLAN.md — four refusal signals measured side by side, judgeRelevance, false-refusal arm
- [x] 05-13-PLAN.md — tuning in the declared space, attribution, subgroup check, implementation freeze (CHECKPOINT)
- [x] 05-14-PLAN.md — held-out authoring plus the run-once and after-freeze machinery (CHECKPOINT)
- [x] 05-15-PLAN.md — the gate run once, reported in full, and the phase verdict (CHECKPOINT)
**UI hint**: yes — limited to the `/search` three-rank debug drill-down (FUSE-04), a builder-facing page, not a customer-facing surface. Hybrid retrieval otherwise has no user-visible UI; its one user-visible consequence is that refusal behaviour changes.

**Wording constraint**: the mechanism is **"hybrid lexical + vector, fused with RRF."** The extension that would provide true term-frequency-saturated ranking (`pg_search` / ParadeDB) is confirmed absent from Supabase's build manifest and is not installable, so naming that algorithm anywhere — plan, commit message or outreach copy — promises something the platform cannot deliver. See REQUIREMENTS.md § Wording note and `research/STACK.md` § 1.1.

**Note on phase count, recorded rather than silently applied**: this roadmapper considered splitting the deterministic harness into its own phase (34 requirements is well beyond anything v1.0 carried, and a phase boundary enforces the "instrument before change" ordering harder than a plan boundary does). It was **not** done, because the user already decided this explicitly at milestone definition on 2026-08-25: *"the harness is the first plan of Phase 5, not a separate phase."* The ordering that a split would have protected is preserved instead as the **Hard internal sequence** above, and step 2 is a hard gate on the rest of the phase.

---

### Phase 6: Per-Client Document Scoping
**Goal**: An accounting firm's documents are organised by the client they belong to, and retrieval is structurally incapable of reaching a different client's document — enforced in the SQL, visible in the UI, and proven against the deployed URL.
**Depends on**: Phase 5
**Requirements**: SCOPE-01, SCOPE-02, SCOPE-03, SCOPE-04, SCOPE-05, SCOPE-06, SCOPE-07, SCOPE-08, SCOPE-09, SCOPE-10, SCOPE-11, SCOPE-12, SCOPE-13, SCOPE-14, SCOPE-15

**Success Criteria** (what must be TRUE):

  1. **The schema shape is settled by output, not by argument.** An `explain (analyze, buffers)` probe against a seeded multi-client fixture is run and its output committed **before the migration shape is chosen**, showing whether the `client_id` predicate lands inside the index scan node or at a higher join node. `research/STACK.md` (denormalise onto `chunks`) and `research/ARCHITECTURE.md` (filter by join) reach opposite conclusions and both name this same probe as the decider — **this roadmap deliberately picks neither side.** The sentinel-row-versus-`NULL` question for the shared tier is decided in the same step and for the same reason.

  2. **Client A's question cannot reach client B's chunk, and it is the filter that stops it.** A cross-client isolation test runs against the **deployed** URL and proves exclusion by the predicate rather than by the ranking. The scope is a *required* argument in TypeScript — a call site that omits it fails to compile rather than silently retrieving everything — and the second, non-retrieval read that renders document titles and quoted passages is scoped too, because it sits outside the retrieval function entirely and is the most easily missed hole in the phase. No path anywhere in the UI searches all clients.

  3. **The firm can run its client list, and the shared tier is a named thing.** A user can create, rename and archive a client — archiving never deletes or cascades its documents — assign a document to a client at upload, reassign it afterwards, and filter the documents list by client with a visible shared bucket. Firm-wide documents appear everywhere as **"Общи документи на кантората"**, including as their own row in the picker: never an empty field, never an unlabelled absence. No selection retrieves shared documents only; a selection retrieves that client plus the shared set.

  4. **The user can always see what an answer was allowed to search.** A persistent client picker is visible on every chat turn and does not reset between questions; every answer carries a scope label naming what was searched; refusal copy names the scope it searched; and citation chips carry the client name. Together these make a wrong-document answer visible at a glance instead of indistinguishable from a correct one.

  5. **Phase 5's number is re-measured after scoping is live, not assumed intact.** The frozen 40-question fixtures **and the held-out 20** are re-run through `eval:compare` once scoping ships, because shared documents compete for the same top-k slots as a client's own and can silently move either number. Whatever the comparison shows — movement or none — is recorded with its `b`/`c` counts. This is necessarily the last thing in the milestone.

**Plans**: 11 plans in 9 waves (near-sequential by necessity — the probe gates the migration shape,
the migration gates the retrieval function, the retrieval function gates the TypeScript contract, and
SCOPE-15 is last by requirement. Only the three UI plans 06-06/07/08 run in parallel)

Plans:
- [x] 06-01-PLAN.md — the SCOPE-14 explain probe: 4000-chunk multi-client fixture, six plans, both shapes, the decision committed first
- [x] 06-02-PLAN.md — migration 0004: clients table, sentinel per tenant, documents.client_id NOT NULL, backfill, and the migration-safety identity check
- [x] 06-03-PLAN.md — migration 0005: search_chunks_scoped with one allowed_docs CTE, the superseded signature dropped, all four proofs updated
- [x] 06-04-PLAN.md — ClientScope required in TypeScript, a runtime throw for the .mjs call sites, and the second read scoped + carrying the client name
- [x] 06-05-PLAN.md — clients store module, /api/clients, reassignment, server-side scope validation, and the whole Phase 6 copy set
- [x] 06-06-PLAN.md — the /clients page: create, inline rename, two-step archive confirm, restore, nav link
- [x] 06-07-PLAN.md — upload client selector, per-row reassignment, and the /documents client filter
- [ ] 06-08-PLAN.md — the chat client picker replaces the document dropdown, the per-turn scope badge, client names on citation chips
- [ ] 06-09-PLAN.md — the cross-client isolation test, nine assertions, byte-identical control, against the deployed URL
- [ ] 06-10-PLAN.md — human verification of the whole scoping surface on the deployed preview (CHECKPOINT)
- [ ] 06-11-PLAN.md — SCOPE-15: the scoping delta, then the frozen 40 AND the held-out 20 re-run, reported in full (CHECKPOINT)
**UI hint**: yes

**Coupling to Phase 5, stated so it is not discovered late**: shared-document top-k crowding is an unmeasured hypothesis, not a finding. If SCOPE-15 measures it, per-scope retrieve-then-fuse (client top-k + shared top-k, merged) is the mitigation — and it composes cleanly with the RRF machinery Phase 5 builds. It is carried in REQUIREMENTS.md § Future as `FUSE-10`, deliberately not pulled into this milestone on a hypothesis.

**⚠️ INHERITED RISK FROM PHASE 5, EXPLICIT AND NOT TO BE LOST: Phase 5 closed `gate: fail — accept` on measured overfitting.** The frozen configuration scored 32/40 = 0.800 on the fixed 40-question fixture set it was tuned against, but only 8/20 = 0.400 on 20 new, user-authored questions it had never seen — Wilson 95% intervals `[0.652, 0.895]` vs `[0.219, 0.613]`, **non-overlapping**. Full evidence: `05-RESULTS.md` §4/§8. This is directly relevant to Phase 6 planning, not a closed Phase 5 matter:
  - **The honest current baseline for "does retrieval find the right passage" is 0.400 on new questions, not the 0.800 the frozen 40 reports.** Any Phase 6 planning that reasons about retrieval quality (e.g. deciding whether scoping alone is expected to close a quality gap, or estimating headroom for outreach-readiness) should reason from the held-out number, not the frozen-40 number.
  - **SCOPE-15's re-measurement must not repeat the same mistake.** Re-running only the frozen 40 after scoping ships would again validate a configuration only against the exact set it can be indirectly tuned toward. SCOPE-15 is written above (Success Criterion 5) to re-run the held-out 20 as well specifically because of this finding — do not let a plan quietly narrow that back down to "the 40" alone.
  - **The gap is a property of the retrieval configuration measured in Phase 5, not of scoping.** Per-client scoping narrows the search space per query and may raise precision on its own (05-RESULTS.md §8), but nothing in Phase 5's evidence shows scoping would close an overfitting gap of this size — that is a hope, not a finding, and Phase 6 planning should not treat it as already addressed.
  - **This is a carried risk, not a blocker.** The user accepted the `gate: fail — accept` close and chose to proceed to Phase 6 anyway (2026-09-14) — the requirement here is that Phase 6 planning stays honest about it, not that Phase 6 is paused to fix it.

**Business trigger**: the day this phase is on production and passes measurement, the outreach emails to accounting firms go out. The prospect list is already built.

## Progress

| Phase | Milestone | Plans Complete | Status | Completed |
|-------|-----------|----------------|--------|-----------|
| 1. Foundation, Upload & Full Schema | v1.0 | 4/4 | Complete | 2026-08-09 |
| 2. Text Extraction & Chunking | v1.0 | 5/5 | Complete | 2026-08-10 |
| 3. Embeddings, Vector Storage & the Bulgarian Retrieval Gate | v1.0 | 6/6 | Complete — gate failed, accepted | 2026-08-20 |
| 4. RAG Chat, Citations & the Refusal Gate | v1.0 | 11/11 | Complete — gate passed | 2026-08-24 |
| 5. Hybrid Lexical + Vector Retrieval, on a Deterministic Instrument | v1.1 | 15/15 | Complete — gate failed, accepted | 2026-09-14 |
| 6. Per-Client Document Scoping | v1.1 | 7/11 | In Progress | - |

---
*Roadmap created: 2026-08-07 · v1.0 archived 2026-08-24 · v1.1 phases added 2026-08-26*

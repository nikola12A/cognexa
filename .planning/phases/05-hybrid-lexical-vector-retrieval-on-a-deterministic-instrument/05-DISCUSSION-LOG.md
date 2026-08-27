# Phase 5: Hybrid Lexical + Vector Retrieval, on a Deterministic Instrument - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-08-27
**Phase:** 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
**Areas discussed:** Corpus & freezing, Held-out set, If the gate falls short, Refusal trade-off

**Area selection:** the user selected all four offered gray areas.

---

## Area selection

| Option | Description | Selected |
|--------|-------------|----------|
| Corpus & freezing | HARN-03/EVAL-07 — what exactly is frozen, where fixtures live, can demo documents still be uploaded | ✓ |
| Held-out set | EVAL-03 — who authors, against which document, what "reviewed" means, when | ✓ |
| If the gate falls short | FUSE-08/EVAL-02 — reranker vs BulStem vs honest fail, plus the declared configuration budget | ✓ |
| Refusal trade-off | REFUSE-01…04 — wrong answer vs unnecessary refusal, and what if nothing separates | ✓ |

---

## Corpus & freezing

### Q1 — What is the frozen corpus?

| Option | Description | Selected |
|--------|-------------|----------|
| Rebuilt from files in git (recommended) | A script deletes everything and re-runs exactly N named documents through the real pipeline; restorable with one command after the Phase 3 empty-database incident | ✓ |
| Exactly what is in the database now | Faster, but the corpus becomes an unreproducible artifact of manual uploads | |
| Only the two Bulgarian documents | Cleanest Bulgarian measure, but a smaller corpus is an easier gate and would not describe a real firm | |

### Q2 — Is the gate measured with `document_title` scoping?

| Option | Description | Selected |
|--------|-------------|----------|
| With scoping, as the baseline was (recommended) | Only then are 0.750 and 0.600/0.550 the same measurement and McNemar compares the same task | ✓ |
| Unscoped, whole corpus | Closer to live `/chat`, but breaks comparability and mixes two effects | |
| Both, reported separately | Gate on scoped, unscoped as a non-blocking second column | |

### Q3 — Can new documents be uploaded for demos while Phase 5 runs?

| Option | Description | Selected |
|--------|-------------|----------|
| Yes — a separate eval tenant (recommended) | Eval runs against its own `tenant_id`; the schema is already multi-tenant so this costs a seed row | ✓ |
| No — the database is frozen | Zero work now, but blocks demoing with a real prospect's document | |
| A separate Supabase project | Full isolation, but a second database to migrate and the gate no longer measures the database the product uses | |

**Notes:** Claude flagged the architectural consequence — `getTenantId()` resolves from the
environment and no `lib/rag/store/` helper takes a tenant argument (ARCHITECTURE.md § C3), so
an eval tenant needs an explicit tenant-passing path. Recorded as D-03.

### Q4 — Which 40 questions?

| Option | Description | Selected |
|--------|-------------|----------|
| 20 prilojenie-6 + 20 НАП, unchanged (recommended) | Exactly the questions that produced 0.600 and 0.550 | ✓ |
| The same, but reviewed again first | Any edit forces a baseline re-measurement and 0.600/0.550 could move | |

### Q5 — Where do fixtures, baselines and the embedding cache live?

| Option | Description | Selected |
|--------|-------------|----------|
| `eval/` at the repository root (recommended) | Product assets, not phase documentation; Phase 6 re-runs them (SCOPE-15); today scattered across two phase directories | ✓ |
| Stay in `.planning/phases/` | Follows Phase 3/4 practice, but Phase 6 would read fixtures out of Phase 5's folder | |

---

## Held-out set

**Context presented before the questions:** the best-of-m simulation (true recall 0.625 passes
a 0.75 gate 76% of the time at m=20); misses cluster on conceptual questions and hits on
concrete ones; Phase 3's 20 questions were approved with zero rewrites.

### Q1 — Which document are the 20 held-out questions written against?

| Option | Description | Selected |
|--------|-------------|----------|
| The same two Bulgarian documents (recommended) | Measures overfitting to the 40, which is the actual question, and removes the user-supplied-document dependency that slipped twice | ✓ |
| A new Bulgarian accounting document | Stronger measure, but reintroduces the dependency that stalled Phases 3 and 4 and mixes two effects in one number | |
| Only the НАП document | Closer to the target market, but 20 new questions against one document starts exhausting its topics | |

### Q2 — Who authors them, and what does approval mean?

| Option | Description | Selected |
|--------|-------------|----------|
| Claude drafts 30, the user selects and rewords 20 (recommended) | Rewording is mandatory; it breaks the lexical overlap that inflates recall by construction | ✓ |
| The user writes all 20 from scratch | Cleanest held-out, slowest, requires reading both documents closely | |
| Claude drafts 20, the user approves | The Phase 3 approach — recorded as producing zero rewrites | |

### Q3 — Is the composition declared?

| Option | Description | Selected |
|--------|-------------|----------|
| Yes — 50/50 concrete/conceptual, declared up front (recommended) | Labelled in the fixture; makes the EVAL-04 subgroup check runnable on the held-out set too | ✓ |
| No — written naturally | More realistic, but no defence against an accidentally easy set | |

### Q4 — What if the 40 pass but the held-out set does not?

| Option | Description | Selected |
|--------|-------------|----------|
| The phase does not pass; recorded as overfitting (recommended) | Closes `gate: fail — accept` with both numbers; the held-out number is the one a customer will experience | ✓ |
| One round of fixes plus a second held-out set | A second chance costs exactly the property the held-out set exists to provide | |

### Q5 — Mechanical protection against an accidental early run?

| Option | Description | Selected |
|--------|-------------|----------|
| Yes — refuses to score without a signature and freeze commit (recommended) | `approved_by` + `frozen_at_commit`; same mechanism as `--preflight-only` and `PREFLIGHT: _blocked` | ✓ |
| No — discipline is enough | Less code, but discipline has demonstrably failed twice in this project | |

---

## If the gate falls short

**Context presented:** `FUSE-08` permits a cross-encoder reranker over the top-20 via the
already-installed `rerank()` — no new dependency, no new vendor account; Cohere is the only
vendor naming Bulgarian by ISO code. Order of magnitude given as ~$0.002/question and
+200–400 ms against a current ~$0.011/question and a 1228 ms median TTFT, explicitly flagged
as needing confirmation by the research agent.

### Q1 — How many times may recall@5 be measured on the 40 (the budget m)?

| Option | Description | Selected |
|--------|-------------|----------|
| At most 5, each logged (recommended) | Tuning happens on MRR and recall@10; recall@5 reserved for gating | ✓ |
| At most 10 | Wider search space, weaker final claim | |
| No cap, but every run logged | Satisfies EVAL-02 literally; harder to defend the final number | |

### Q2 — If fusion alone misses 0.75, is the reranker enabled?

| Option | Description | Selected |
|--------|-------------|----------|
| Yes, and it ships in the live product (recommended) | A gate number from a configuration the customer does not get describes a system that does not exist | ✓ |
| Only if it does not break TTFT under 2 s | Hard latency condition on the deployed URL | |
| Not in this phase | Simpler phase, leaves the strongest lever unused | |

### Q3 — If the reranker also falls short?

| Option | Description | Selected |
|--------|-------------|----------|
| Honest record, on to Phase 6 (recommended) | `gate: fail — accept` with full numbers; scoping is what unlocks sales and narrows the search space anyway | ✓ |
| A new Phase 5.1 with BulStem | `LEX-08` is in Future and gated on the positive control passing while recall does not move; delays sales | |

---

## Refusal trade-off

**Context presented:** gate 1 fires 0/6 on real unanswerable questions in both languages;
gate 2 (the model's marker) is the only net; `research/ARCHITECTURE.md` names this the least
settled item in the whole research set and offers six candidates without picking; a fused RRF
score is rank-derived and near-constant at the top so it cannot be thresholded;
`MIN_SIMILARITY` = 0.16 was set below the strict 0.1921 because a correct chunk was retrieved
at 0.1665.

### Q1 — Which is worse for an accounting firm?

| Option | Description | Selected |
|--------|-------------|----------|
| A confident wrong answer (recommended) | The accountant acts on it and answers to НАП; tune toward refusal coverage | ✓ |
| An unnecessary refusal | One refusal on a valid question kills a demo — exactly what happened at UAT 12 | |
| Equally bad | Pick purely on best separation between the populations | |

### Q2 — Is there a hard ceiling on false refusals (REFUSE-03)?

| Option | Description | Selected |
|--------|-------------|----------|
| Yes — a new signal may not worsen the current rate (recommended) | Currently 0 of 14; a signal that refuses even one answerable question is not shipped | ✓ |
| Yes, but softer — up to 1 in 20 | Allows trading a little over-refusal for more refusal coverage | |
| No — measured and reported only | Judgement call at the end | |

### Q3 — If none of the four signals separates the populations, what happens to gate 1?

| Option | Description | Selected |
|--------|-------------|----------|
| It stays as-is; `CHAT-04` recorded as honestly unmet (recommended) | REFUSE-04's second passing outcome; distributions committed as evidence; `judgeRelevance()` still built | ✓ |
| Remove gate 1 entirely | Less dead code, but makes the model the only net by architecture rather than by measurement | |

---

## Claude's Discretion

- The exact form of the `/search` three-rank drill-down (FUSE-04).
- The tie-break rule between `tsvector` + `ts_rank_cd` and `pg_trgm` `strict_word_similarity`
  when the measured difference is within noise.
- Whether the Phase 6 `explain (analyze, buffers)` probe (SCOPE-14) is run during this phase's
  step 2.
- Truncation-stemming length, via the declared MRR sweep (LEX-06).
- Naming of the new SQL function and migration file.

The user was offered these three (drill-down form, lexical tie-break, SCOPE-14 timing) as a
further discussion round and chose to leave them to Claude and the research agent.

## Deferred Ideas

- A new Bulgarian accounting document as the held-out corpus — rejected for this phase.
- A ported BulStem implementation (`LEX-08`) — Future.
- Per-scope retrieve-then-fuse (`FUSE-10`) — Phase 6, only if SCOPE-15 measures crowding.
- Client-scoped evaluation fixtures (`EVAL-08`) — Future.
- A second held-out set as a retry — explicitly rejected.
- Raising the 20 MB upload cap — unrelated; needs the background worker first.

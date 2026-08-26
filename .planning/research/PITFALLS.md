# Pitfalls Research

**Domain:** Adding hybrid lexical+vector retrieval and per-client sub-tenant scoping to a live, measured, Bulgarian-language RAG system
**Milestone:** v1.1 — Phase 5 (retrieval quality) and Phase 6 (client scoping)
**Researched:** 2026-08-25
**Confidence:** HIGH on the statistics and the Postgres/pgvector mechanics (computed or verified against official docs); MEDIUM on the Bulgarian-lexical recommendations (no published Bulgarian IR benchmark exists — this is the same evidence vacuum that made the `-large` swap necessary); MEDIUM on the Supabase-platform claims flagged inline.

---

## How to read this document

This is **not** general RAG hygiene. The project already learned, the hard way:

- that gates must be numbers (`RETROSPECTIVE.md` § What Worked),
- that a number without its configuration gets quoted wrong (Lesson 2),
- that offline tests say nothing about a live API contract (Lesson 4),
- that the model is not the lever (Lesson 5),
- that prerequisites deciding *what a number means* must block, not defer (Lesson 3).

Those are assumed. Everything below is **new failure surface created by the two specific changes in v1.1**, grounded in the v1.0 measurement record.

**The single most important section is § 0 and Pitfalls 1–4.** The milestone's gate — recall@5 ≥ 0.75 on 40 questions — can be passed dishonestly, by accident, with nobody noticing, and § 0 quantifies exactly how easily. Everything else is engineering.

---

## § 0 — The statistical floor: what n=40 can and cannot support

All numbers below are computed, not cited. Baseline is **23/40 = 0.575** (12/20 on the contract, 11/20 on the НАП document). The gate is **30/40 = 0.750**.

### 0.1 A single question is worth 2.5 points. Per document, 5 points.

29/40 = 0.725 fails. 30/40 = 0.750 passes. **The gate turns on one question.** Any per-document sub-score moves in 5-point steps, so "0.600 → 0.650" on one document is literally one question changing.

### 0.2 The confidence interval is enormous and the two numbers overlap

| Result | Point estimate | Wilson 95% CI | Width |
|---|---|---|---|
| 23/40 (baseline) | 0.575 | **[0.422, 0.715]** | 0.293 |
| 26/40 | 0.650 | [0.495, 0.779] | 0.284 |
| 28/40 | 0.700 | [0.546, 0.819] | 0.274 |
| 30/40 (gate) | 0.750 | **[0.598, 0.858]** | 0.260 |
| 12/20 (contract) | 0.600 | [0.387, 0.781] | 0.395 |
| 11/20 (НАП) | 0.550 | [0.342, 0.742] | 0.400 |

**Read as two independent samples, 0.575 and 0.750 are indistinguishable.** The intervals overlap across [0.598, 0.715]. Any claim of the form "we improved retrieval from 0.575 to 0.750" is, on unpaired evidence alone, **not supported**.

### 0.3 The gate itself is a noisy instrument

Probability of scoring ≥ 30/40 given a true underlying recall rate:

| True recall | P(passes the 0.75 gate) |
|---|---|
| 0.600 | 0.035 |
| 0.650 | 0.121 |
| 0.700 | **0.309** |
| 0.725 | 0.440 |
| 0.750 | **0.584** |
| 0.800 | 0.839 |
| 0.850 | 0.970 |

A genuinely-0.70 system passes 31% of the time. A genuinely-0.75 system **fails 42% of the time.** The gate is not a measurement; it is a coin weighted by the truth.

### 0.4 But the data is PAIRED — and that changes everything

The same 40 questions are run before and after. That makes this a **McNemar** problem, not a two-proportion problem, and McNemar is dramatically more powerful. What matters is not the net change but the **discordant pairs**: `b` = questions that went miss→hit, `c` = questions that went hit→miss.

Exact two-sided McNemar, minimum `b` required for p ≤ 0.05:

| Regressions `c` | Gains `b` needed | Net | p |
|---|---|---|---|
| 0 | **6** | +6 | 0.031 |
| 1 | **8** | +7 | 0.039 |
| 2 | **10** | +8 | 0.039 |
| 3 | **12** | +9 | 0.035 |
| 4 | 13 | +9 | 0.049 |
| 5 | 15 | +10 | 0.041 |
| 6 | 17 | +11 | 0.035 |

**The operative fact:** hitting the gate requires a net of **+7** (23 → 30). At net +7, the result is statistically real **only if at most one question regresses**. If 9 gain and 2 lose — same headline number, same 30/40, same "gate: pass" — **p = 0.065 and the improvement is not distinguishable from noise.**

> **Therefore: the gate must be reported as `30/40, b=N, c=M, McNemar p=X`, not as `0.750`.** A per-question before/after hit/miss table is not optional reporting polish; it is the only thing that makes the number mean anything at n=40. This costs one extra column in `eval-retrieval.mjs`.

### 0.5 The killer: tuning on the gate set

Simulation — pick the best of `m` configurations, all with the *same* true recall `p`, all scored on the same 40 questions (20 000 trials each):

| True recall | m=1 | m=5 | m=10 | m=20 | m=40 |
|---|---|---|---|---|---|
| **0.575** | E=0.574 / P(pass)=**0.02** | 0.664 / 0.08 | 0.693 / 0.16 | 0.718 / **0.29** | 0.740 / **0.50** |
| **0.625** | 0.625 / 0.06 | 0.713 / 0.30 | 0.741 / 0.51 | 0.764 / **0.76** | 0.785 / 0.94 |
| **0.650** | 0.649 / 0.12 | 0.736 / 0.48 | 0.763 / 0.72 | 0.786 / **0.93** | 0.806 / 0.99 |
| **0.700** | 0.701 / 0.32 | 0.783 / 0.84 | 0.808 / 0.97 | 0.829 / 1.00 | 0.848 / 1.00 |

**A system whose true recall is 0.625 — a real but modest +0.05 over baseline — passes the 0.75 gate 76% of the time if 20 configurations are tried on the same 40 questions.** It displays an average of 0.764. Nobody lies, nobody cheats, and the milestone closes on a number that is 0.14 too high.

Twenty configurations is not a pessimistic number. It is `rrf_k ∈ {20,40,60,100}` × `weights ∈ {1:1, 2:1, 1:2}` × `per-retriever top-k ∈ {20,30,60}` = 36 before anyone touches `ts_rank` normalization flags, chunk size, or `ef_search`.

*(Caveat, stated honestly: this simulation treats configurations as independent, which overstates the inflation somewhat because real configurations are correlated. It also assumes blind search, which understates it, because guided tuning finds the max faster than random draws do. The order of magnitude — roughly +0.10 to +0.15 of illusory recall from a normal amount of tuning — is robust.)*

### 0.6 What this means for the milestone (the honest recommendation)

1. **A train/test split of 40 is not a defence.** 28/12 leaves a test set with a ±0.25 CI. It would be theatre.
2. **The real defence is procedural, and it must be written into the phase plan:**
   - **Declare the configuration search space up front, in writing, before the first run**, and count `m`.
   - **Budget the number of gate re-runs.** Tune against a *development signal* (see below), touch the gate set as few times as possible, and log every single gate run with its config, dated. A gate run that is not logged did not happen.
   - **Report `m` alongside the number.** "0.775 selected from 14 configurations" is honest; "0.775" is not.
3. **The one defence that actually works at this n: a genuinely held-out set authored AFTER the implementation is frozen.** 20 new Bulgarian questions across both documents, written without looking at hybrid's output, run exactly once. This is the D-19b lesson again: it costs one session and it is what decides whether the number is real. **It should block the milestone gate, not be deferred.**
4. **Prefer a development signal that is not the gate metric.** MRR and recall@10 on the same fixtures move continuously and are far less prone to the "one question flipped" cliff. Tune on MRR; gate on recall@5. They are correlated enough to guide and different enough to reduce direct overfitting.

---

## Critical Pitfalls

### A. Measurement and evaluation

---

### Pitfall 1: Hybrid improves the fixture score by re-winning questions the vector retriever already wins

**What goes wrong:**
Lexical retrieval is added, recall@5 goes up, the gate passes, and the improvement is entirely on questions that were *already hits*, plus a handful of coin flips. The system is no better; the metric is.

**Why it happens:**
This project's measured facts make it near-certain if unchecked:
- **Hits cluster on CONCRETE questions** — a count, a currency amount, an email address, a deadline, a named exception.
- Those are exactly the questions carrying **un-paraphrasable literal tokens**. „ДДС", „чл. 15", „НАП", `2026-03-31`, an `@` address — the fixture-authoring rule paraphrases the *syntax around* a term; it cannot paraphrase the term itself.
- **Misses cluster on CONCEPTUAL questions** — roles, rights, "do I lose the option". These are precisely the questions whose answer is expressed in *different words* from the question. Lexical matching has the least to offer there, by construction.

So the naive prediction is the opposite of the milestone's assumption: **lexical search will fire hardest exactly where vector search already succeeds.**

**The project record contains two incompatible predictions about this, and nobody has noticed:**

| Source | Claim |
|---|---|
| `MILESTONES.md` § Known Gaps, `EMB-07` | "hybrid BM25 + vector search (most directly indicated — **the misses are overwhelmingly cases lexical matching would catch**)" |
| `PROJECT.md` § Current State + the v1.0 error analysis | **misses cluster on conceptual questions**; hits cluster on concrete ones |

These cannot both be true. The entire justification for Phase 5's chosen lever rests on the first one, and it was written as an assertion, not a measurement.

**How to avoid:**
**A lexical-overlap audit, run before one line of SQL is written.** This is a one-afternoon script, and it is the D-19b situation exactly: a cheap prerequisite that decides what the whole phase's number means.

For each of the 40 fixtures, compute:
- IDF-weighted token overlap between the question and its gold chunk, after truncation-stemming both sides (see Pitfall 8) — over the real corpus's document frequencies, not a generic list.
- Cross-tabulate against the current hit/miss label.

Then read the 2×2:

| | Current HIT | Current MISS |
|---|---|---|
| **High overlap** | vector already wins these — hybrid adds nothing | **the questions hybrid can actually win** |
| **Low overlap** | vector wins semantically — hybrid may *hurt* (Pitfall 6) | **hybrid cannot reach these. This is the ceiling.** |

**Decision rule, committed before the audit runs:** if the count of `MISS ∧ high-overlap` questions is **< 7**, hybrid alone cannot reach the gate even with perfect lexical retrieval, and the cross-encoder reranker stops being a "fallback lever" and becomes a Phase 5 co-requisite. Deciding this on day 1 instead of day 9 is worth the whole phase's schedule risk.

**Warning signs:**
- The set of hits after hybrid is a near-superset of the set of hits before, with gains concentrated on questions containing a literal number, date, email or article reference.
- Recall@5 rises but **recall@1 and MRR barely move** — fusion is reshuffling the same winners.
- Removing the vector arm entirely and running lexical-only scores close to the hybrid number.

**Phase to address:** **Phase 5, first plan — a blocking prerequisite before the harness is even parameterised.**

---

### Pitfall 2: "Hybrid helps" is asserted without any falsification test

**What goes wrong:**
The number goes up, so the change is declared to work. No experiment is ever run that *could have shown it didn't*. Six months later, real accountant questions score 0.55 and nobody can say why.

**Why it happens:**
An improving metric feels like evidence. It is only evidence against a hypothesis that was stated in a falsifiable form first — and "hybrid will improve retrieval" isn't one.

**How to avoid — five concrete controls, each a script, each cheap:**

| Control | What it does | What falsifies the improvement |
|---|---|---|
| **C1 — Arm isolation** | Score **lexical-only** and **vector-only** recall@5 on the same 40 fixtures, in the same run, and record both permanently. | If `lexical-only ≈ vector-only` *on the same question set* (same hits, not just the same score), fusion is reordering, not retrieving. |
| **C2 — Complementarity ceiling** | Compute `|hits(lexical) \ hits(vector)|` — questions lexical wins that vector loses. **This is the theoretical maximum gain from any fusion function.** | If that count is < 7, the gate is mathematically unreachable by RRF at any `k`. Stop tuning; pull the reranker in. |
| **C3 — Rarest-token ablation** | For each fixture, delete the single rarest token shared between question and gold chunk, re-run hybrid. | If the gain collapses, the "improvement" is one keyword per question — a brittle string match wearing a retrieval costume. |
| **C4 — Adversarial held-out set** | Author ≥ 20 new Bulgarian questions **after** the implementation is frozen, under a rule that maximally suppresses lexical overlap: every content word replaced with a synonym or a descriptive phrase; only genuinely un-paraphrasable named entities survive. Run **once**. | If hybrid's gain does not survive here, it does not generalise to paraphrasing users. |
| **C5 — Lexical-copy positive control** | Author ~10 questions lifted **verbatim** from gold chunks. | Both arms should be near 1.0. If hybrid isn't, the lexical index is broken (wrong tsconfig, wrong stemming, wrong tsquery constructor) and every other number in the phase is invalid. **Run this first — it is the smoke test for the whole lexical arm.** |

C5 is worth emphasising: it is the one control that catches a *silently non-functional* lexical index. Without it, an index that matches nothing produces `coalesce(..., 0.0)` for every row and the fused ranking is identical to pure vector search — a "hybrid" that is pure vector, scoring exactly the baseline, indistinguishable from "hybrid didn't help."

**Warning signs:**
- No script in `scripts/` reports a lexical-only number.
- The results document contains the word "improved" without a `b`/`c` breakdown.

**Phase to address:** Phase 5. C5 with the first lexical index; C1/C2 with the first fusion; C3 before the gate; C4 as the gate's companion.

---

### Pitfall 3: Non-determinism silently corrupts the before/after comparison

**What goes wrong:**
Run A gives 24/40, run B on identical code gives 22/40, and a real +2 improvement becomes invisible — or a real 0 becomes +2. `PROJECT.md` already records this as unexplained and explicitly names it as a Milestone-2 confounder.

**Why it happens — the actual causes, in this codebase, in likelihood order:**

1. **OpenAI embeddings are not deterministic.** Verified: the same input text returns *different* vectors across calls; community measurement reports ~10 unique embeddings per 100 trials of one sentence, with an observed run-to-run cosine as low as **0.968**. Part of this is the default `encoding_format: 'base64'` decode path, part is genuine server-side variation. `embedQuery()` embeds the question **fresh on every eval run**. At the measured similarity spread (max 0.4758, median 0.3413, gaps between rank 4 and rank 6 often < 0.01), a 0.968-cosine wobble is more than enough to reorder the top-5. **This alone can explain the observed non-determinism.**
2. **`match_chunks` has no deterministic tiebreaker.** The migration ends `order by c.embedding <=> p_query_embedding limit p_match_count`. Ties, or float-equal distances, resolve arbitrarily — and arbitrarily can change with plan shape, parallelism, or physical row order after a re-embed.
3. **HNSW is approximate.** Fixed `ef_search = 100` on the function makes it *stable*, but any index rebuild (`REINDEX`, a restore, a re-seed) changes the graph and therefore the approximate result set. The corpus was already lost and re-seeded once.
4. **The corpus itself moves.** `d.status = 'ready'` is in the WHERE clause: a document mid-reprocess silently drops out of every result.
5. **Generation-side variance** (`gpt-5.4-mini`) affects the *answer*, not retrieval — but it is what produced the "fluent wrong-document answer, then a refusal minutes later" observation, so it must be separated from retrieval variance rather than lumped with it.

**How to avoid — harness discipline, in order:**

- **Freeze the query embeddings.** Embed each of the 40 questions **once**, write the vectors to a committed fixture file keyed on `sha256(question_text) + embedding_model + embedding_dims`, and have the eval read from that file. This removes cause #1 entirely and makes the eval runnable offline and free. **This is the single highest-value item in the harness.**
- **Set `encoding_format: 'float'` on every embeddings call** (index-time and query-time). Cheap, and removes the base64-decode component of the variance for the write path too.
- **Add a deterministic tiebreaker** to `match_chunks`: `order by c.embedding <=> p_query_embedding, c.id`. One line, zero cost, removes cause #2 permanently. Do it in the same migration as the client column.
- **Assert corpus identity before the run.** The harness must fail loudly, not warn, if any of these drift: the set of `documents.content_hash` values, `count(chunks)`, `count(chunks where embedding is not null)`, `embedding_model`, `embedding_dims`, `pg_ts_config` name in use, and the `ef_search`/`iterative_scan` settings actually in force. Print the fingerprint at the top of every results file. *(This is Lesson 2 — record the configuration in the same sentence as the measurement — mechanised.)*
- **Prove determinism before measuring anything.** Run the baseline **three times** and assert the per-question hit/miss vectors are **bit-identical**, not that the aggregate matches. Three runs giving 23/40 by three different routes is a failure, and an aggregate-only check would pass it.
- **Re-confirm the 0.600 / 0.550 baseline on the new instrument** before any retrieval change. If the new harness reproduces 12/20 and 11/20 with the same *questions* failing, the instrument is trustworthy. If it reproduces the aggregate with different questions failing, **stop** — something in the harness is different from production and every subsequent number is unreadable.

**Warning signs:**
- Two consecutive baseline runs differ at all.
- The harness reads `MIN_SIMILARITY` from `lib/rag/config.ts` at import time and someone edits it — silently changing the measured population between runs.
- The results file has a recall number but no corpus fingerprint.

**Phase to address:** **Phase 5, plan 1 — before any retrieval change. Non-negotiable.** This is already stated in `PROJECT.md`; the contribution here is the *specific* list of causes and the specific assertions.

---

### Pitfall 4: Aggregate recall improves while a subgroup regresses

**What goes wrong:**
30/40 passes the gate. Underneath it, concrete questions went 18/20 → 20/20 and conceptual questions went 5/20 → 4/20. The product got *worse* at the thing accountants actually ask ("do I lose the option to…?") and the milestone recorded a pass.

**Why it happens:**
Adding a lexical arm to a fused ranking has to displace something. What it displaces is whatever was winning on semantics alone — the conceptual hits. Aggregate recall is blind to composition by design.

**How to avoid:**
- **Label every fixture with a `question_type` (`concrete` | `conceptual`) and a `document` before the phase starts**, and have `eval-retrieval.mjs` report recall@5 broken out by both. This is a one-time labelling pass over 40 rows.
- **Add a non-regression clause to the gate**, written into the phase's success criteria: *no subgroup of ≥ 10 questions may lose more than one question.* At n=20 per subgroup, one question is 5 points and two is 10 — a 10-point subgroup drop is a real signal even at this sample size and should block.
- **Report `b`/`c` per subgroup**, not just overall.
- Watch the per-document split too. The contract and the НАП document are different genres; a change that helps parliamentary legalese and hurts tax prose is a change that hurts the target customer.

**Warning signs:**
- Total recall up, recall@1 down.
- One document's sub-score improves by ≥ 3 questions while the other improves by 0 or fewer.
- Gains concentrated on the shortest questions.

**Phase to address:** Phase 5 (labelling in plan 1, gate clause in the phase success criteria).

---

### Pitfall 5: Recall@5 improves; answer quality and latency do not

**What goes wrong:**
Retrieval genuinely improves and the product does not, because (a) the *right* chunk now appears at rank 4 behind three plausible wrong ones and the model still writes from the wrong document, or (b) hybrid adds 400 ms to a p50 TTFT that is already 1228 ms with a documented Bulgarian tail (5 of 27 deployed runs over 2 s, **all five Bulgarian**).

**Why it happens:**
recall@5 asks "is the gold chunk in the top 5?" The product asks "did the model answer correctly?" These diverge whenever precision degrades — and hybrid, by pulling in candidates from a second retriever, *systematically* increases the number of plausible-but-wrong chunks in the context window.

**How to avoid:**
- **Report recall@1 and MRR beside recall@5, always.** If recall@5 rises while recall@1 falls, the gold chunk moved *into* the window but *down* it, and the model's job got harder, not easier. This is a real and common RRF outcome.
- **Re-run `chat:ttft` on the deployed URL after hybrid lands** and hold the existing < 2000 ms median criterion. Do not accept a localhost number — v1.0 established that deployed is the only URL that counts.
- **Re-run `chat:refusal` after hybrid lands.** Hybrid changes what reaches the model on unanswerable questions; the 6/6 refusal result is not inherited.
- **Add one end-to-end answer check to the gate**: take the questions that flipped miss→hit and confirm by hand that the *answer* is now correct and cited to the right document. Recall@5 measures the retriever; a human reading five answers measures the product. v1.0's own record shows a five-citation answer built entirely from the wrong document — the metric would not have caught it.
- Budget the latency: the FTS/trigram CTE runs on every query. `ts_rank_cd` is explicitly not indexable (Supabase's own recipe says so) and a trigram GIN scan over a growing `chunks.content` is worse. Measure the RPC's own `tookMs`, which `searchChunks` already returns, before and after.

**Warning signs:**
- recall@5 ↑, recall@1 ↓.
- `searchChunks` `tookMs` more than doubles.
- Bulgarian TTFT tail worsens (it is already the tail).

**Phase to address:** Phase 5 (metrics), Phase 5 exit gate (deployed TTFT + refusal re-run).

---

### Pitfall 6: The refusal threshold is rebuilt on a fused score whose scale is arbitrary

**What goes wrong:**
Gate 1 is re-implemented as `if (fusedScore < T) refuse`. `T` is tuned on the 15 known-unanswerable questions, passes, ships — and then over-refuses valid questions in front of a customer. This has **already happened once** in this project on the *old* threshold (UAT scenario 12: a valid Bulgarian question refused in front of the human).

**Why it happens — three compounding reasons:**

1. **An RRF score is not a relevance score.** `1/(k + rank)` is bounded by `1/(k+1)` and depends only on *rank*, never on how good the match is. With `rrf_k = 60`, a document at rank 1 in both arms scores `2/61 = 0.0328`; a document at rank 1 in both arms of a query where **nothing is relevant** scores the *identical* `0.0328`. **The top RRF score is very nearly constant across queries** — it carries almost no information about whether anything relevant was found. A threshold on it is a threshold on nothing.
2. **The underlying signal is inverted in Bulgarian.** v1.0 measured that the 15 unanswerable questions have a *higher* median top-1 similarity than the 20 answerable ones, on both `-small` and `-large`. A fused score built from a signal that is inverted does not become un-inverted by fusion.
3. **Over-refusal is invisible to the instrument that tests refusal.** `chat:refusal` measures refusals on questions that *should* be refused. It has no false-positive arm. A threshold that refuses everything scores 6/6.

**How to avoid:**
- **Do not threshold the fused score.** If gate 1 must be rebuilt, build it on something with an actual scale and an actual direction:
  - **Rank agreement** — did the same chunk appear in the top-N of *both* arms? This is a genuine consensus signal, is scale-free, and is exactly what RRF's design rewards; it just has to be read as a boolean, not squeezed into the score.
  - **A cross-encoder relevance score.** If the reranker is pulled in as the recall lever anyway, its output *is* a calibrated query-document relevance score and is the only signal in this system that could legitimately carry a threshold. **This is the strongest argument for pulling the reranker into Phase 5 regardless of whether hybrid hits 0.75.**
  - **Lexical-arm evidence**, e.g. "at least one query term with IDF above X appears in at least one retrieved chunk." Crude, but it has a meaning and it is not inverted.
- **Whatever is chosen, build the false-positive arm of the instrument first.** Extend `chat:refusal` to run the ~25 *answerable* fixture questions and assert **zero refusals**. A refusal gate without a false-refusal counter is not a gate; it is a way to make the pass number go up.
- **State the accepted false-refusal rate as a number in the phase's success criteria** (recommendation: 0 out of the answerable fixtures; a single false refusal blocks). At 0.6-going-on-0.75 recall the system already fails to find the passage 25% of the time — layering an aggressive threshold on top of that turns a *sometimes wrong* product into a *usually useless* one.
- **Keep gate 2 (the abstention marker).** It is measured at 6/6 in both languages and is currently the only working net. Gate 1 should be a *cheap short-circuit* for the obvious cases, not a replacement.

**What over-refusal looks like to a real user:** the accountant asks three questions, gets "не мога да отговоря на този въпрос въз основа на документите" three times, concludes the product does not work, and does not ask a fourth. There is no error, no log, no alert — just a lost customer. **Over-refusal is strictly worse for the business than the current behaviour**, because a wrong answer at least produces a complaint.

**Warning signs:**
- The chosen threshold's distribution across answerable and unanswerable questions overlaps by more than a little — plot it before shipping.
- The `ran`/`skipped` header flips to `skipped` on questions that used to be answered.
- Any tuning session that moves `T` to make the unanswerable count go up without re-running the answerable set.

**Phase to address:** Phase 5. `CHAT-04` is explicitly in scope; the false-refusal instrument must be built in the **same plan** as the threshold, not after it.

---

### B. Hybrid search and RRF

---

### Pitfall 7: Bulgarian full-text search with `to_tsvector('simple', ...)` fails silently on inflection

**What goes wrong:**
The lexical arm is built, everything runs, no errors — and it matches almost nothing on real Bulgarian. The fused ranking is then identical to pure vector search, and the phase measures "hybrid didn't help" when what actually happened is "hybrid was never running."

**Why it happens:**

- **PostgreSQL ships no Bulgarian stemmer.** Verified against the Snowball algorithm list: Czech, Polish, Russian and Serbian are present; **Bulgarian is not.** There is no `bulgarian` text search configuration and there will not be one.
- **`simple` does exactly two things: lowercase, and drop stop words.** No stemming, no morphology. `to_tsvector('simple', ...)` on Bulgarian is a lowercased word-form index.
- **Bulgarian inflection is heavy and almost entirely suffixal**, and the definite article is a *suffix*:
  - `договор` → `договорът` / `договора` (def.) → `договори` (pl.) → `договорите` (pl. def.)
  - `данък` → `данъкът` / `данъка` / `данъци` / `данъците`
  - verbs reach up to ~52 inflected forms.
- Under `simple`, `договорът` and `договора` and `договори` are **three unrelated lexemes**. A question asking „Какъв е срокът на **договора**?" against a chunk saying „настоящият **договор** се сключва…" produces **zero lexical match**. The most important content word in the query is the one that fails.
- **There is no Bulgarian stop-word list either.** `simple` with no `StopWords` keeps `и`, `на`, `в`, `за`, `с`, `от`, `да`, `се`, `че` — extremely high-frequency function words that will match essentially every chunk and feed directly into Pitfall 9.

**Custom dictionaries are not an escape hatch on hosted Supabase.** `ispell`/`hunspell` templates require the `.dict`/`.affix` files to be physically present in `$SHAREDIR/tsearch_data` on the database server's filesystem. A managed Postgres gives no filesystem access. *(MEDIUM confidence as a Supabase-specific claim — the mechanism is HIGH confidence from the PostgreSQL docs, but no Supabase page was found stating it explicitly. **Verify in 10 minutes in Phase 5** by running `select cfgname from pg_ts_config;` and attempting `create text search dictionary bg_ispell (template = ispell, dictfile = bg_bg, afffile = bg_bg);` — expect "could not open dictionary file".)*

**How to avoid — three real options, in order of recommendation:**

| Option | How | Strengths | Weaknesses |
|---|---|---|---|
| **1. Truncation stemming at both index and query time (recommended default)** | Normalise every token in TypeScript to a fixed-length prefix (`token.slice(0, 5..6)`) with `simple`, applied identically when building `content_tsv` and when building the tsquery. Store the stemmed text in a generated/maintained column. | Symmetric by construction — `договорът` and `договор` both become `догов`. Deterministic, testable offline, no server-side dependency, works with `websearch_to_tsquery`-style parsing you control. Bulgarian's suffixal morphology makes truncation unusually effective. | Over-stems: `данък`/`данни` could collide at length 4. Tune the length on the corpus (5–6 is the usual sweet spot for Slavic) and **measure it**, don't guess. |
| **2. A real Bulgarian stemmer ported to TypeScript** | Implement **BulStem** (Nakov 2003 — suffix-stripping rules with a 2-letter left context, available as Python/Java/C# ports and a published rule file). Apply at index time and query time, identically. | Genuinely the right answer linguistically; reported competitive with manually-checked lemmatisation. | A port is real work and a new correctness surface. Rules file is ~large. Realistically Phase 5 only if truncation measurably underperforms. |
| **3. Prefix matching with `to_tsquery('догов:*')`** | Index unstemmed with `simple`; strip suffixes from the *query* side and add `:*`. | No index-side change. | **Asymmetric and therefore broken half the time:** `договорът:*` does not match the indexed `договор`. Only works if the query side is *also* truncated — at which point it is option 1 with extra steps. **Also: `websearch_to_tsquery`, `plainto_tsquery` and `phraseto_tsquery` all refuse to emit prefix labels** — verified — so this forces hand-built `to_tsquery` strings, which means hand-built escaping, which means an injection surface on user text. |

**Is `pg_trgm` a real answer?** It is a *different* set of problems, and one of them is disqualifying if used naively:

- `similarity(text, text)` is **symmetric and normalised by the union of both trigram sets**. Comparing a ~10-word question against a ~500-token (≈1100-character Bulgarian) chunk gives a similarity near zero for *every* chunk, because the denominator is dominated by the chunk. The default `pg_trgm.similarity_threshold = 0.3` will match nothing, ever. **A naive `chunk.content % query` trigram arm returns the empty set and looks like "trigram doesn't work for Bulgarian."** It isn't; it is being used wrong.
- The correct operators are **`word_similarity()` / `strict_word_similarity()`** (`<%` / `<<%`, defaults 0.6 / 0.5), which find the best-matching *extent* inside the long string and do not penalise the extra length. `strict_word_similarity('договор', chunk)` genuinely finds `договора` (shared `дог`,`ого`,`гов`,`ово`,`вор`) with a decent score.
- Genuine trigram strengths here: it is **morphology-agnostic** (suffix differences cost a few trigrams, not the whole match), and it handles typos and Latin-transliterated Bulgarian.
- Genuine trigram weaknesses: no IDF whatsoever — a trigram match on `на` counts the same as one on `амортизация`; GIN trigram indexes over long text are large and slow; and pattern queries with few extractable trigrams degenerate to full index scans.

**Recommendation:** the milestone already commits to choosing this **by measurement** — that is the right call. Make the comparison **truncation-stemmed `tsvector` vs `strict_word_similarity` trigram**, not "tsvector vs `similarity()`", or the trigram arm will lose for the wrong reason.

**Warning signs (all three are silent failures — instrument for them explicitly):**
- `select count(*) from chunks where content_tsv @@ <query>` returns 0 or near-0 for real fixture questions. **Run this for all 40 questions and print the distribution before building anything on top.**
- The lexical-only recall@5 (control C1) is ≈ 0.
- The hybrid result set is byte-identical to the vector-only result set.
- The trigram arm returns nothing at the default threshold.

**Phase to address:** Phase 5, the lexical-index plan. **The zero-match check must run before the fusion function is written.**

---

### Pitfall 8: The tsquery is built with a function that cannot express what the index needs

**What goes wrong:**
Supabase's canonical hybrid-search recipe uses `websearch_to_tsquery(query_text)`. Copy it, and: (a) prefix matching is impossible (verified — `websearch_to_tsquery` "will not recognize tsquery operators, weight labels, or prefix-match labels in its input"), and (b) the *query* is not normalised the same way the *index* is, so the truncation-stemming from Pitfall 7 applies to one side only.

**Why it happens:**
The recipe is written for English, where `to_tsvector('english', ...)` and `websearch_to_tsquery('english', ...)` share the same dictionary and the symmetry is free. With a TypeScript-side normaliser there is no shared dictionary, and symmetry must be enforced by hand.

**How to avoid:**
- **One exported function, one call site.** Put the normaliser in `lib/rag/text/` (there is already a `text/` module) exported as a single `normalizeForLexical(s: string): string[]`, and make it the **only** producer of both the indexed text and the query terms. This is the project's established "one call site per external dependency" pattern applied to a pure function.
- **Assert the symmetry in a unit test**, not in a comment: for a table of Bulgarian inflection pairs (`договор`/`договорът`/`договора`/`договори`/`договорите`, `данък`/`данъка`/`данъци`, `фактура`/`фактурата`/`фактури`), assert every form normalises to the same token. This is a pure-function test — fast, offline, and it will catch the class of bug that otherwise costs a whole gate run.
- **Pass the query as `to_tsquery(array_to_string(terms, ' | '))` built from an already-normalised, already-escaped array**, not from raw user text. Never interpolate user text into a tsquery string.
- **Store the tsvector as a real column with a GIN index**, populated by the same TypeScript normaliser at write time — *not* as a `GENERATED ALWAYS AS (to_tsvector('simple', content))` column, because a generated column cannot call the TypeScript normaliser and would silently reintroduce the asymmetry.

**Warning signs:**
- The migration contains `to_tsvector('simple', content)` and the route contains a TypeScript normaliser. That pair is the bug.
- A Bulgarian query containing `&`, `|`, `!`, `:` or `'` throws a syntax error from `to_tsquery`.

**Phase to address:** Phase 5, lexical-index plan.

---

### Pitfall 9: Hybrid makes the hub-chunk problem worse, not better

**What goes wrong:**
v1.0 measured a **493-token chunk of mixed legal boilerplate that took rank 1 for 11 of 68 questions and a top-5 slot for 20 of 68**, while only 34 of 60 chunks ever reached rank 1. Add a lexical arm and this chunk gets *another* reason to rank first: it is long, it contains many distinct terms, and under an unnormalised `ts_rank` and an IDF-free trigram score, **term coverage is exactly what long boilerplate has the most of.**

**Why it happens:**

- **`ts_rank`'s default normalization is `0` — "ignores document length."** Verified in the PostgreSQL docs. Longer chunk, more matching lexemes, higher rank, mechanically.
- Bulgarian boilerplate is dense in exactly the high-frequency function words that `simple` does not stop-word out (§ Pitfall 7).
- `similarity()` trigram scoring has no IDF at all.
- **RRF rewards consensus.** A chunk that ranks in the top-5 of *both* arms for a query gets the maximum fused score. A hub chunk that ranks top-5 for everything in the vector arm *and* everything in the lexical arm is precisely the shape RRF was designed to promote. **Fusion amplifies a hub chunk rather than diluting it.**

**How to avoid:**

- **Set the `ts_rank` normalization bitmask explicitly and never take the default.** `2` (divide by document length) or `1` (divide by `1 + log(length)`) are the length-normalising options; `32` additionally rescales to 0–1. Recommend starting at `1|32` and comparing against `2|32`. Since chunks are token-sized and fairly uniform (min 287 / mean 446 / max 506 tokens) the effect is modest — but 506/287 is still a 1.8× length advantage handed out for free.
- **Prefer `ts_rank_cd` over `ts_rank`** — it is cover-density ranking and rewards query terms appearing *close together*, which is a much better proxy for "this passage is about the question" than raw term frequency. **Caveat, verified:** `ts_rank_cd` requires positional information and returns **zero** for stripped tsvectors. Never call `strip()` on `content_tsv`, and add a unit assertion that `ts_rank_cd` is non-zero for a known match.
- **Build a real Bulgarian stop-word list from the corpus itself.** Take the top ~150 tokens by document frequency across `chunks`, eyeball them, commit the list, and drop them in `normalizeForLexical`. This is a 30-minute job and it is the highest-leverage single fix for the lexical arm's hub problem — it directly removes the tokens boilerplate wins on.
- **Instrument the hub directly.** The eval harness should already report a **per-chunk top-5 appearance histogram** (v1.0 produced this data — make it a permanent output). Gate on it: *no single chunk may occupy a top-5 slot for more than ~25% of the 40 questions after hybrid.* If the boilerplate chunk goes from 20/68 to 30/40, hybrid made retrieval worse regardless of what recall@5 says.
- **Consider a per-document cap in the fusion CTE** (`row_number() over (partition by document_id) <= 3`). This is also directly useful for Phase 6 — it prevents one document monopolising the context window.
- **Note the alternative root fix:** the hub chunk is a symptom of ~500 tokens of *mixed* content. Smaller, more coherent chunks are already flagged in `PROJECT.md` as a live lever. It is out of Phase 5's stated scope, but if the hub histogram gets worse under hybrid, this is the lever to reach for — and it invalidates all `content_hash`-keyed fixtures, so it is a *re-baseline*, not a tweak.

**Warning signs:**
- The per-chunk top-5 histogram concentrates further after hybrid.
- The lexical arm's top-1 for many different questions is the same chunk id.
- Recall@5 flat, recall@1 down — the hub is squatting rank 1.

**Phase to address:** Phase 5. The histogram gate belongs in the phase's success criteria.

---

### Pitfall 10: `rrf_k` and the arm weights are tuned into the overfitting trap of § 0.5

**What goes wrong:**
`rrf_k` and `full_text_weight`/`semantic_weight` are swept, the best combination is kept, and the reported number is inflated by the exact mechanism quantified in § 0.5 — 20 configurations on 40 questions turns a true 0.625 into a displayed 0.764 three-quarters of the time.

**Why it happens:**
Sweeping is the obvious thing to do and there is no visible cost to doing it.

**How to avoid:**
- **Do not sweep `rrf_k`. Fix it at 60 and write down that you did.** The original RRF paper's k=60 was shown robust across benchmarks, and **the optimum is flat — MAP barely moves anywhere in k ∈ [20, 100]**. Supabase's own recipe uses 50. At n=40 the *measurable* difference between k=50 and k=60 is pure noise, so sweeping it buys nothing real and costs real inflation. One free parameter removed.
- **Fix the weights at 1:1 for the gate run.** If the arm-isolation control (C1) shows one arm is dramatically stronger, a single documented 2:1 adjustment is defensible — but treat "swept the weights" as an admission that `m` grew.
- **If tuning must happen, tune on MRR** (continuous, less cliff-prone) and reserve recall@5 for the gate.
- **Record `m` — the count of configurations evaluated against the 40 questions — in the results document, as a first-class number beside the recall.** This single reporting discipline is what makes § 0.5 visible rather than invisible.

**What over- and under-weighting look like in the results (useful for diagnosis, not for tuning):**

| Symptom | Reading |
|---|---|
| Results dominated by the hub/boilerplate chunk; short concrete questions win, conceptual questions vanish | Lexical arm over-weighted (or unnormalised `ts_rank` — see Pitfall 9) |
| Results near-identical to the v1.0 vector-only baseline | Lexical arm under-weighted, **or not matching at all** (Pitfall 7 — check the zero-match distribution before assuming it's a weight) |
| Gold chunk drops from rank 1 to rank 3–4 while recall@5 holds | Classic RRF consensus effect: a chunk winning one arm outright is out-scored by two chunks placing mid-table in both. Read it in recall@1/MRR, and note that it makes generation *harder* (Pitfall 5) |
| The number swings by ±3 questions between adjacent `k` values | You are measuring noise. Stop tuning `k`. |

**Phase to address:** Phase 5, fusion plan; enforced by the phase's success criteria wording.

---

### Pitfall 11: The fusion join is lossy or the CTE limits truncate before fusion

**What goes wrong:**
Chunks that one arm found and the other did not are dropped, so fusion can only ever *reorder* the intersection — the exact opposite of the point. Or both CTEs are limited to `match_count` (5), so fusion has nothing to fuse.

**Why it happens:**
An `inner join` between the two CTEs is the natural thing to write and it is wrong. Supabase's reference implementation is explicit on both counts: a **`full outer join`** on the id columns, with **each CTE limited to `least(match_count, 30) * 2`** — i.e. ~60 candidates per arm before fusion — and `coalesce(1.0 / (rrf_k + rank_ix), 0.0)` so a missing arm contributes 0 rather than NULL.

Two additional hazards specific to this codebase:

- **`p_min_similarity` must not be applied inside the vector CTE.** `match_chunks` currently has `1 - (c.embedding <=> ...) >= p_min_similarity` in the WHERE clause. At `MIN_SIMILARITY = 0.16` and a measured median top-1 of 0.3413, this is usually harmless — but it silently truncates the vector arm's candidate list *before* fusion, which is exactly the wrong place. The similarity floor belongs (if anywhere) on the final fused output, and given Pitfall 6 it arguably belongs nowhere.
- **`coalesce(..., 0.0)` must be present on both arms.** Without it, `NULL + 0.0164` is `NULL`, every one-arm-only row sorts to the end (or the front, depending on `NULLS FIRST`), and the full outer join is functionally an inner join with extra steps.

**How to avoid:**
- `full outer join ... on lexical.chunk_id = semantic.chunk_id`, `coalesce` on both reciprocal terms.
- Candidate depth per arm ≥ 30 (Supabase uses `least(match_count,30)*2`); at 143 chunks the cost is negligible and shallow candidate lists are the #1 cause of "RRF didn't help."
- **Assert the join is not lossy in a test:** construct a case where the lexical arm finds chunk X and the vector arm does not, and assert X appears in the fused output.
- Same `chunk_id` type on both sides. (Both come from `chunks.id uuid` here, so this is low-risk — but it is the most commonly reported RRF bug in the wild.)

**Warning signs:**
- `count(fused) < count(lexical) + count(vector) - count(intersection)`.
- Every fused row has both a `lexical_rank` and a `semantic_rank`.

**Phase to address:** Phase 5, fusion plan.

---

### Pitfall 12: Lexical index write-path cost blows the inline 300 s processing budget

**What goes wrong:**
A GIN trigram index over `chunks.content` plus a tsvector column makes `POST /api/documents/{id}/process` slower, and a 30-page document that used to be "comfortable, not marginal" at 300 s starts timing out — on a customer's first upload.

**Why it happens:**
- GIN index maintenance on insert is expensive, and the pipeline inserts every chunk of a document in one burst.
- `gin_trgm_ops` over ~1100-character Bulgarian chunks produces a *lot* of trigrams. Cyrillic is multibyte; the index is comfortably larger than the text.
- The TypeScript normaliser (truncation stemming or BulStem) runs per token per chunk on the same request that already does extraction + chunking + embedding.

**How to avoid:**
- **Measure the write path before and after**, on the real 15-page Bulgarian contract, and record the delta. `smoke-process.mjs` already exists for this.
- Prefer a **GIN tsvector index** over a **GIN trigram index** if the measurement is close — tsvector indexes are far smaller and faster to maintain, and this is a legitimate tiebreaker in the "tsvector vs pg_trgm" decision the milestone already commits to making by measurement.
- Do the normalisation in the **same pass** that already walks the chunk text; do not add a second full pass.
- If trigram wins on quality but loses on write cost, index a **derived, shortened column** (e.g. the stemmed token stream) rather than raw `content` — far fewer trigrams, most of the signal.
- **Note the real threshold:** at 143 chunks none of this matters. It matters at the first customer with 200 documents. The right response now is to *record the per-chunk write cost* so the queue decision (already deferred to a later milestone) has a number attached.

**Warning signs:**
- `smoke:process` wall time up more than ~20%.
- Supabase database size jumps disproportionately after the migration.

**Phase to address:** Phase 5, with the index migration. Measurement only — do not build a queue.

---

### C. Multi-client scoping

---

### Pitfall 13: Filtered HNSW under-returns — fewer than `limit` rows, silently

**What goes wrong:**
`match_chunks` gains a `client_id` filter. For a firm with 8 clients, the filter matches ~12% of chunks. **Verified pgvector behaviour: "with approximate indexes, filtering is applied *after* the index is scanned"** — so at `ef_search = 100`, roughly 12 candidates survive, and after the *other* four predicates already in the WHERE clause (`d.status = 'ready'`, `c.embedding is not null`, `p_document_ids`, `p_min_similarity`) it can be fewer than 5. **Retrieval quietly gets worse for exactly the customers who have more clients** — and the phase-5 recall number, measured with one client, will never show it.

**Why it happens:**
The current function already stacks five post-filters on the index scan and gets away with it because `tenant_id` matches 100% of rows. `client_id` is the first filter with real selectivity. The failure is silent by construction: the query returns rows, just fewer and worse ones.

**How to avoid:**
- **Enable iterative scans in the same migration as the `client_id` filter:** `set hnsw.iterative_scan = 'relaxed_order'` alongside the existing `set hnsw.ef_search = 100` on the function. Requires pgvector ≥ 0.8 — **verify the actual version first** (`select extversion from pg_extension where extname = 'vector';`), because `PROJECT.md` records only MEDIUM confidence on the minor Supabase ships. If it is < 0.8, the fallback is raising `ef_search` substantially (e.g. 400) and accepting the latency.
- **`relaxed_order` returns results slightly out of distance order** — verified. pgvector's documented remedy is a **materialized CTE with an outer re-sort**. **This matters more than usual here**, because RRF consumes *rank positions*: approximate ordering feeds wrong ranks into `1/(k+rank)` and corrupts the fusion. Either use `strict_order`, or wrap the vector CTE in `with ... as materialized (...)` and re-`order by` in the outer query before assigning `row_number()`.
- **Tune `hnsw.max_scan_tuples`** (default 20 000) if under-return persists; at 143 chunks it is irrelevant, at 50 000 chunks it is the knob.
- **Write the regression test now, at 143 chunks, while it is cheap:** seed a synthetic tenant with N clients where the target client owns ~10% of chunks, and assert `match_chunks` returns exactly `p_match_count` rows for a query with plenty of relevant material. This is the Phase 6 analogue of the Phase 3 tenant-isolation test that already exists in `retrieval-verify.mjs`.
- **Have the eval harness assert `rows.length === topK`** on every question and fail loudly if not. Under-return should be an error, not a shrug.

**Warning signs:**
- `searchChunks` returns 3 results when `topK = 5` and the corpus obviously contains more matching chunks.
- Recall drops as the number of clients grows, with no code change.

**Phase to address:** **Phase 6, in the same plan as the `client_id` filter.**

---

### Pitfall 14: A second, unscoped `match_chunks` overload survives the migration and stays callable

**What goes wrong:**
This is the most severe and most easily missed pitfall in Phase 6, and it is specific to this codebase.

`0001_init.sql` ends with:

```
revoke all on function public.match_chunks(uuid, extensions.vector, integer, double precision, uuid[]) from public;
grant execute on function public.match_chunks(uuid, extensions.vector, integer, double precision, uuid[])
  to anon, authenticated, service_role;
```

Phase 6 adds a `p_client_id` parameter. `create or replace function` **cannot change a function's signature** — adding a parameter creates a **new overload**. The old five-parameter `match_chunks` remains in the database, remains granted to `anon`, `authenticated` and `service_role`, and **remains callable over PostgREST**, which resolves RPC overloads by the set of JSON keys in the request body.

The result: a function that performs vector search across **every client in the tenant, with no client filter**, reachable from the public API, sitting there indefinitely. A stale browser bundle, a cached service worker, or a copy-pasted debug snippet calls the old signature and gets cross-client results. There is no error and no log line.

**Why it happens:**
`create or replace function` reads like "replace." For a changed signature it means "add." Everyone gets this wrong once.

**How to avoid:**
- **`drop function public.match_chunks(uuid, extensions.vector, integer, double precision, uuid[]);` explicitly, in the same migration, before creating the new one.** Not `drop function if exists match_chunks` without an argument list — with multiple overloads present that is ambiguous and errors.
- **Add an assertion to `db-verify.mjs`:** `select count(*) from pg_proc where proname = 'match_chunks'` must equal **exactly 1**. Run it against the hosted project (`db:verify:remote` already exists). This is a two-line check that closes the hole permanently, including against future signature changes.
- **Prefer making `p_client_id` non-defaultable and positionally early**, mirroring the existing `p_tenant_id` reasoning: a caller who forgets it gets a Postgres error, not a silent full-tenant search. The comment in the migration already articulates this principle — apply it again. *(Nuance: "no client selected" is a legitimate state meaning "shared documents only," so the parameter cannot be `not null`. Make it required-but-nullable: the RPC requires the key to be **present**, and `null` explicitly means "shared only" — never "unfiltered." See Pitfall 16.)*
- **Same discipline for `revoke`/`grant`:** the new signature needs its own grants; the old one's grants do not transfer and do not disappear.

**Warning signs:**
- `\df match_chunks` shows two rows.
- PostgREST returns results for a request body missing `p_client_id`.

**Phase to address:** **Phase 6, the schema plan. This is the single highest-severity item in Phase 6.**

---

### Pitfall 15: Isolation enforced at the call site rather than in the database

**What goes wrong:**
There is **no RLS and no auth in v1.1** — deliberately. The guarantee that client A's tax documents cannot reach client B's answer rests entirely on application code. The classic ways that leaks, all of which apply here:

1. **A second call site appears.** Today `lib/rag/retrieve/index.ts` is "the only file in this repository that names `match_chunks`," enforced by a committed boundary test. Phase 5 adds a *lexical* retriever and a *fusion* path. If the lexical arm is a separate query — or worse, a separate RPC, or a `supabaseAdmin.from('chunks').select()` — **it is a new, unguarded path to the same data**, and the tenancy-by-required-argument pattern does not automatically extend to it.
2. **A debug surface bypasses the filter.** `/search` already exists as an operator page with live top-k and threshold sliders. If it gains a "search all clients" toggle for convenience, that toggle is the leak.
3. **An eval/admin script queries without the filter.** `eval-corpus-dump.mjs`, `embed-backfill.mjs`, `retrieval-verify.mjs` all use the service-role key and bypass nothing because there is nothing to bypass. Fine today; a template for a leak tomorrow.
4. **The filter is applied to `documents` but not to `chunks`.** `chunks.tenant_id` is denormalised on purpose; `client_id` will live on `documents`. A join that filters `d.client_id` but selects from `c` without the join being an inner join, or a `left join`, reopens it.
5. **Citations and the sources panel.** Retrieval is filtered; the citation resolver does a *second* lookup by `chunk_id` (`listChunkHeadingPaths` already does exactly this). If that lookup is not client-filtered, a wrong `chunk_id` — from a stale UI, a replayed request, or a bug — resolves and renders **another client's document title and quoted passage** directly into the UI.
6. **Logs and error messages.** `console.error('[DATABASE] match_chunks', error)` and retrieved-excerpt logging put chunk content into Vercel logs with no client attribution.

**How to avoid:**
- **Extend the existing pattern rather than inventing a new one.** Every `lib/rag/` helper already takes `tenantId` as a required argument. Make `clientScope` an equally required argument on the same helpers, of an **explicit union type** — `{ kind: 'shared' } | { kind: 'client', clientId: string }` — so that "no client selected" is a *value the type system forces you to handle*, not an omitted parameter. An optional `clientId?: string` is the bug; a required discriminated union is the fix.
- **Extend the existing boundary test.** There is already a committed test asserting one call site per external dependency. Add: the lexical/fusion query must live in the same module and go through the same RPC; no file outside `lib/rag/retrieve/` may name the new function; no file may call `.from('chunks')` outside `lib/rag/store/`.
- **Do the filtering inside `match_chunks`**, as the milestone already requires. One SQL function, one filter, one place to get it right — and it is the same function RLS will later wrap.
- **Filter the citation resolver too.** Every read that turns a `chunk_id` into user-visible text must carry the same scope. Audit `listChunkHeadingPaths` and anything the sources panel calls.
- **Prefer failing closed.** If `clientScope` is somehow absent at runtime, throw — do not default to unfiltered. The current `p_tenant_id` design (no default, hard Postgres error) is the model.
- **Write the negative test in Phase 6 and run it against the deployed URL**, not localhost: two clients, one document each, ask client A's question, assert client B's `document_id` appears in **zero** results, **zero** citations, and **zero** rows of the sources panel. This is the Phase 6 exit gate's most important criterion.
- **Be explicit in the phase docs that this is not a security guarantee.** It is a correctness guarantee enforced by convention and tests. RLS is the guarantee, and it arrives with auth. Do not let the marketing line ("client-scoped") outrun the implementation — that is exactly the "what shipped that the words oversell" failure the project has already committed to avoiding.

**Warning signs:**
- Any new file that imports `ragClient()` or `supabaseAdmin`.
- Any function signature with `clientId?: string`.
- Grep for `match_chunks` returning more than one file.

**Phase to address:** Phase 6 primarily; **but the boundary test must be extended in Phase 5**, at the moment the lexical retriever is created, or Phase 6 inherits a second unguarded path.

---

### Pitfall 16: `client_id IS NULL` means "shared", and three-valued logic breaks it

**What goes wrong:**
The design is `documents.client_id uuid null`, where NULL means "shared across the firm" (laws, the firm's own rules). This is a reasonable schema choice with four well-known sharp edges, all of which produce **wrong retrieval scope, silently**:

1. **`client_id = $1` never matches NULL.** With no client selected (`$1 = null`), `client_id = null` is `NULL`, not `TRUE` — the WHERE clause filters *everything* out and retrieval returns zero rows for every question. Product looks broken.
2. **`client_id != $1` also never matches NULL.** Any "everything except client X" logic silently excludes the shared documents.
3. **`client_id NOT IN (subquery)` returns zero rows if the subquery contains a single NULL.** The classic. **Always `NOT EXISTS`, never `NOT IN`, on a nullable column.**
4. **`client_id = $1 OR client_id IS NULL` — the intended predicate — is correct but not index-friendly.** An `OR` over a nullable column commonly defeats a plain btree index; Postgres may pick a bitmap OR or a seq scan. Combined with post-filtered HNSW (Pitfall 13) this compounds.

**How to avoid:**
- **Write the predicate in the null-safe form and only this form:**
  `(p_client_id is null and d.client_id is null) or (p_client_id is not null and (d.client_id = p_client_id or d.client_id is null))`
  which simplifies to `d.client_id is null or d.client_id = p_client_id` — **note that this single expression already implements both required behaviours** (no selection → shared only, because `d.client_id = null` is never true; selection → that client plus shared). Write it once, comment it, and unit-test both branches.
- **Alternative worth considering: a sentinel UUID instead of NULL.** A `clients` row with a fixed id meaning "Shared" makes `client_id` `NOT NULL`, makes every predicate a plain equality or `IN (client, shared)`, makes the index a simple btree, and eliminates all four hazards above. The cost is one seed row per tenant and a UI label. **Given that three-valued-logic bugs are silent and this project has no RLS backstop, the sentinel is the safer design** — flag it as a genuine decision for the Phase 6 plan rather than defaulting to NULL because the milestone text says nullable.
- **Index it either way:** `create index documents_tenant_client_idx on documents (tenant_id, client_id)`. With NULL semantics, also consider a partial index `where client_id is null` for the shared set.
- **Test the truth table explicitly** — four cases: (no selection, shared doc) → hit; (no selection, client doc) → miss; (client A selected, shared doc) → hit; (client A selected, client B doc) → **miss**. Four assertions, and they are the entire semantic contract of the feature.

**Warning signs:**
- Zero results for every question after the migration (case 1).
- Shared documents invisible when a client *is* selected, or client documents visible when none is.
- `NOT IN` anywhere near `client_id`.

**Phase to address:** Phase 6, schema plan.

---

### Pitfall 17: The scope selector silently resets or defaults to "everything"

**What goes wrong:**
A UI failure that is a data-leak failure. Concretely:
- The selector defaults to "All clients" for convenience, and the accountant never changes it. Every answer is cross-client. **The default is the product's security posture.**
- The selection lives in React state, the user reloads or the stream errors, state resets, and the *next* question runs at a different scope than the visible dropdown suggests.
- The selection is read on the client and sent in the request body, but `POST /api/chat` does not validate that the `client_id` belongs to the caller's tenant.
- **The answer does not say which scope produced it.** v1.0's own record: a fluent five-citation answer from the wrong document was indistinguishable from a correct one. Add clients and there is now a *second* dimension of wrongness with no UI signal.
- Follow-up turns re-retrieve on the raw latest question (the current design) but the scope is not carried with the conversation, so turn 3 silently runs at a different scope than turn 1.

**How to avoid:**
- **There is no "All clients" option in v1.1.** The milestone's stated default — no selection → shared documents only — is the correct and safe default. Do not add an "everything" escape hatch "just for the demo"; the demo *is* the sales pitch, and a cross-client answer in front of an accountant ends the conversation.
- **Server-side validation is mandatory:** `POST /api/chat` must verify the submitted `client_id` exists **and** belongs to the caller's tenant, before retrieval. A client-supplied UUID is not a scope.
- **Render the active scope on the answer itself**, not only in the dropdown — a chip on each assistant turn reading „Клиент: Х" or „Общи документи". This makes the wrong-scope failure *visible*, which is the property v1.0 identified as missing. It is cheap and it is the difference between a bug and an undetectable bug.
- **Bind scope to the message, not to the page.** Store the scope on each user turn in the in-session conversation and send it with the turn, so the scope that produced an answer is a property of that answer.
- **Persist the selection across reload** (localStorage or URL param) and re-validate it server-side, so the visible dropdown and the effective scope cannot diverge.
- **Empty-scope UX:** a client with no documents plus no shared documents must produce a clear "this client has no documents yet" state, not a refusal. A refusal here reads as "the AI is broken" and compounds Pitfall 6.

**Warning signs:**
- The scope value appears in exactly one place in the UI.
- No server-side lookup of the submitted `client_id`.
- A citation chip naming a document the selected client does not own — **this specific check belongs in the Phase 6 exit gate.**

**Phase to address:** Phase 6, UI plan + chat route plan.

---

### Pitfall 18: Backfilling `client_id` onto documents that predate the concept

**What goes wrong:**
The migration adds `client_id`, existing documents get NULL, NULL means "shared" — and **every document uploaded before Phase 6 becomes visible to every client, permanently, by default.** Today that is 5 demo documents and harmless. The moment a real firm uploads before the scoping UI is complete, it is a live cross-client leak created by a schema default.

**Why it happens:**
"Nullable column, existing rows get NULL" is the path of least resistance, and NULL happens to mean the *least* restrictive thing.

**How to avoid:**
- **Decide the semantics of pre-existing rows explicitly in the migration, with a comment.** Two defensible answers: (a) backfill all existing documents to the sentinel "Shared" client, which is honest for the current 5 demo documents; or (b) backfill to a per-tenant "Unassigned" client that is *not* shared, which fails closed. **Recommend (b) for any tenant with more than one real document.** For the current corpus, (a) is correct and should be written down as a deliberate one-time decision, not a default.
- **Order of operations matters.** Ship the `clients` table and the upload-time assignment **before or with** the retrieval filter, never after. A window where documents can be uploaded without a client but retrieval is already scoped produces documents that are invisible; the reverse produces documents that are universally visible. The second is worse.
- **Make the assignment mandatory at upload** (client or explicitly "Shared"), so the NULL-means-shared path is only ever reachable by legacy rows, never by new ones. Then add `check (client_id is not null)` — or use the sentinel design from Pitfall 16, which gets this for free.
- **Remember the corpus is not durable.** The hosted database was found empty once. Any backfill must be idempotent and re-runnable, and the seed/backfill must live in a committed migration, not in a one-off session.
- **Re-run the retrieval eval after the backfill.** The fixtures are keyed on `content_hash`, so they survive — but if the backfill accidentally scopes a fixture document away from the eval's scope, recall drops to 0 and it will look like a retrieval regression. **The eval harness must declare its client scope explicitly** rather than inheriting a default.

**Warning signs:**
- `select count(*) from documents where client_id is null` is greater than the number of documents you *intend* to be firm-wide.
- The migration has no comment explaining what NULL means.
- The eval's recall drops to ~0 immediately after a Phase 6 migration — that is a scope bug, not a retrieval bug.

**Phase to address:** Phase 6, schema plan.

---

### Pitfall 19: Deleting a client orphans its documents and chunks

**What goes wrong:**
An accounting firm loses a client and deletes them. Then one of:
- `on delete cascade` on `documents.client_id` → **all of that client's documents and chunks are silently destroyed**, along with the Storage objects' database rows (but not the Storage objects themselves — those leak and keep costing money and keep holding tax data).
- `on delete set null` → the deleted client's documents become `client_id = NULL` = **shared**, and a departed client's tax documents become retrievable for every remaining client. The single worst outcome available.
- No FK action / `on delete restrict` → the delete errors and the UI shows a raw Postgres error.

**Why it happens:**
`documents.tenant_id` uses `on delete cascade` (correct — deleting a tenant should delete their data). Copying that pattern to `client_id` is the obvious move and is wrong, because a client is a *label* on a document, not its owner. And `set null` is the "safe-looking" alternative that is actually the leak.

**How to avoid:**
- **`on delete restrict`, plus an explicit product decision surfaced in the UI.** Deleting a client with documents must ask: reassign to another client, mark shared, or delete the documents too. Never decide this in a FK clause.
- **Prefer soft-delete** (`clients.archived_at`) for v1.1. An accounting firm keeps records for years; hard-deleting a client is almost never what they mean. Archived clients disappear from the selector but their documents stay scoped to them and stay unreachable from other clients. This sidesteps the entire problem for one nullable timestamp.
- **If documents are ever hard-deleted, delete the Storage object too.** Verify the existing delete path does this — if it does not, Phase 6 is the moment it becomes a compliance problem rather than a tidiness one, because the orphaned objects are a former client's tax data.
- **Never `set null`** on `client_id`. Write a comment in the migration saying why.

**Warning signs:**
- `on delete set null` or `on delete cascade` on `documents.client_id`.
- No archive concept in the `clients` table.
- Storage bucket size not tracking `documents` row count.

**Phase to address:** Phase 6, schema plan.

---

### Pitfall 20: Scoping changes the retrieval numbers, and the change is misread as a hybrid effect

**What goes wrong:**
Phase 6 lands, the eval is re-run, and recall changes. Was it the client filter narrowing the candidate pool (which v1.0 measured as **helping** — the scoped fixture was bit-identical while every unscoped fixture fell), or was it iterative-scan under-return (which hurts), or the backfill scoping a document out of range? Two changes, one number, no attribution.

**Why it happens:**
Phase 6's changes touch the same function whose output Phase 5 was gated on. `PROJECT.md` explicitly frames scoping as a *retrieval-quality lever*, which makes the confusion likely rather than possible.

**How to avoid:**
- **Freeze the Phase 5 number before Phase 6 starts**, and re-run the identical eval at the *same* scope immediately after the Phase 6 migration, **before** any behaviour change. It must be bit-identical. That is a pure migration-safety check and it takes one command.
- **Then, and separately, measure the scoping effect on purpose:** the same 40 questions with (a) no client filter, (b) the correct client selected. The delta is the scoping lever's real value, measured rather than assumed. This is the natural, cheap continuation of the Phase 4 scoped/unscoped observation and it is worth having as evidence for the sales conversation.
- **Report them as two numbers, never one.** Phase 5's gate number and Phase 6's scoped number are different measurements of different systems.

**Warning signs:**
- A Phase 6 results document that quotes a single recall number.
- The eval harness does not print its client scope.

**Phase to address:** Phase 6, first plan (the bit-identity check) and exit gate.

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|---|---|---|---|
| Embed eval queries live instead of from a frozen fixture | One less file; "it's the same text" | Verified: OpenAI embeddings are non-deterministic (~10 unique vectors per 100 identical calls, run-to-run cosine as low as 0.968). Every before/after comparison in the milestone becomes unreadable | **Never.** This is the harness's reason to exist |
| Copy Supabase's `hybrid_search` recipe verbatim | Working SQL in 10 minutes | `websearch_to_tsquery` + `to_tsvector('simple')` on Bulgarian matches almost nothing; the "hybrid" is pure vector search wearing a costume | As a *skeleton* for the CTE/join/RRF shape only. Never for the tsvector/tsquery construction |
| `create or replace function match_chunks` with a new parameter | Migration looks clean | Leaves an unscoped overload granted to `anon` and callable over PostgREST, indefinitely | **Never.** Always `drop function <full signature>` first, plus a `pg_proc` count assertion |
| `clientId?: string` optional parameter | Fewer call-site edits | The one call site that omits it is a cross-client leak with no error | **Never.** Required discriminated union |
| `on delete set null` on `documents.client_id` | Delete "just works" | A departed client's documents silently become firm-wide shared | **Never** |
| Nullable `client_id` with NULL = shared | Matches the milestone text; no sentinel row | Four separate three-valued-logic traps, all silent | Acceptable **if** the predicate is written null-safe once and the four-case truth table is tested. The sentinel-UUID design avoids all four for one seed row |
| Sweeping `rrf_k` and arm weights on the gate set | "We tuned it properly" | Quantified in § 0.5: ~20 configs turns a true 0.625 into a displayed 0.764 76% of the time | Acceptable only if `m` is declared up front and reported with the number |
| Skipping the labelled subgroup breakdown | Simpler results file | A pass that hides a conceptual-question regression; the product gets worse at what accountants ask | **Never** — it is one column |
| Reusing the v1.0 similarity floor as the hybrid refusal gate | `CHAT-04` looks closed | An RRF top score is near-constant across queries; the threshold means nothing, and over-refusal is invisible to the current instrument | **Never** without a false-refusal arm on `chat:refusal` |
| Skipping the deterministic tiebreaker in `order by` | One less token in the migration | Reintroduces run-to-run instability the harness exists to remove | **Never** — it is `, c.id` |

---

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|---|---|---|
| **PostgreSQL FTS** | `to_tsvector('bulgarian', ...)` | Does not exist — Snowball has no Bulgarian. `simple` + a TypeScript normaliser applied symmetrically |
| **PostgreSQL FTS** | `websearch_to_tsquery` for the query side | Verified: cannot emit prefix labels and does not share your TS normaliser. Build `to_tsquery` from a normalised, escaped term array |
| **PostgreSQL FTS** | Default `ts_rank` normalization (`0` = ignore length) | Pass the bitmask explicitly (`1\|32` or `2\|32`); prefer `ts_rank_cd` for proximity |
| **PostgreSQL FTS** | `strip()` on the tsvector to save space | Verified: `ts_rank_cd` returns **zero** for stripped vectors. Never strip |
| **PostgreSQL FTS** | Custom Bulgarian ispell/hunspell dictionary | Requires files in `$SHAREDIR/tsearch_data` — not available on managed Postgres *(verify in Phase 5)* |
| **pg_trgm** | `chunk.content % query` with default 0.3 threshold | `similarity()` is length-normalised and returns ~0 for a short query vs a 1100-char chunk. Use `strict_word_similarity` / `<<%` |
| **pgvector** | Adding `client_id` to the WHERE without touching scan settings | Verified: filtering happens *after* the index scan. Set `hnsw.iterative_scan` (needs ≥ 0.8 — check `extversion`) |
| **pgvector** | `relaxed_order` feeding ranks straight into RRF | Ranks are approximate. Use `strict_order`, or a **materialized CTE + outer re-sort** before `row_number()` |
| **pgvector** | `number[]` passed to the RPC | Already solved in this codebase (`JSON.stringify`) — do not regress it in the new fusion RPC |
| **PostgREST** | Function overloads resolved by request-body keys | Drop the old signature explicitly; assert exactly one `match_chunks` in `pg_proc` |
| **OpenAI embeddings** | Assuming identical input → identical vector | It does not. Set `encoding_format: 'float'` and cache query vectors in a committed fixture |
| **Supabase service role** | New retrieval path added outside `lib/rag/retrieve/` | Service role bypasses everything; there is no RLS backstop in v1.1. Extend the existing one-call-site boundary test to cover the lexical arm |

---

## Performance Traps

| Trap | Symptoms | Prevention | When it breaks |
|---|---|---|---|
| GIN trigram index over raw `chunks.content` | Processing wall time up; DB size up disproportionately; write path near the 300 s cap | Measure `smoke:process` before/after; index a derived stemmed column, or prefer tsvector | ~500+ chunks; sooner on Cyrillic (multibyte → more trigrams) |
| `ts_rank_cd` on a large candidate set | Chat TTFT tail worsens (already Bulgarian-skewed) | Supabase's own note: `ts_rank_cd` is not indexable — only rank rows that already passed `@@`. Keep candidate depth ~30–60 per arm | A few thousand chunks per tenant |
| Two full CTEs on every chat request | `searchChunks` `tookMs` more than doubles | Cap each arm; keep the `tenant_id`/`client_id` predicate *inside* both CTEs so neither scans the whole table | First multi-client tenant |
| Post-filtered HNSW with a selective `client_id` | Fewer than `topK` rows returned; recall degrades as client count grows, with no code change | Iterative scans + a seeded N-client regression test written now, at 143 chunks | ~10 clients / any tenant where one client owns < 20% of chunks |
| `client_id = $1 OR client_id IS NULL` defeating the index | Seq scans in `explain` | `(tenant_id, client_id)` btree + a partial index on the shared set; or the sentinel-UUID design | Thousands of documents |
| Re-embedding the corpus to test a chunk-size change | An afternoon plus API cost, and every `content_hash` fixture invalidated | Treat chunk-size changes as a **re-baseline**, budgeted as such, not a tweak | Any time the chunker changes |

---

## Security Mistakes

| Mistake | Risk | Prevention |
|---|---|---|
| Old unscoped `match_chunks` overload left granted to `anon` | Cross-client retrieval over the public API, silently, indefinitely | `drop function <full signature>`; assert `count(pg_proc where proname='match_chunks') = 1` in `db-verify` |
| Trusting a client-supplied `client_id` | A crafted request reads another client's documents — a firm's client A reading client B's tax data | Server-side: verify the id exists and belongs to the caller's tenant, before retrieval |
| Citation/sources lookup not client-filtered | Retrieval is scoped; the rendered chip shows another client's document title and quoted passage | Apply the same scope to every `chunk_id → text` read, including `listChunkHeadingPaths` |
| `on delete set null` on `client_id` | A departed client's documents become firm-wide shared | `on delete restrict` + soft-delete (`archived_at`) |
| Pre-Phase-6 documents defaulting to NULL = shared | Every legacy document becomes visible to every client by schema default | Explicit backfill decision written into the migration; prefer an "Unassigned" non-shared client for real tenants |
| An "All clients" convenience toggle on `/search` or in chat | The one place isolation is bypassed is the one place it will be used | Do not build it in v1.1 |
| Chunk content in `console.error` / logs | Client A's tax text in Vercel logs with no client attribution and no retention control | Log ids and counts, never content. Audit the existing `[DATABASE]` and retrieval logging in Phase 6 |
| Claiming "client-scoped" as a security guarantee in outreach copy | The guarantee is application-code convention with no RLS backstop; a single missed call site voids it. Selling it as isolation to firms handling real tax data is a liability, not a bug | State it accurately: scoped retrieval, RLS with auth in the next milestone. This is the "words oversell what shipped" failure the project has already committed to avoiding — and the outreach emails go out the day Phase 6 lands |
| Storage objects orphaned by document deletion | A former client's tax PDFs remain in the bucket after the firm believes they were deleted | Verify the delete path removes the Storage object; make it part of the Phase 6 gate |

---

## UX Pitfalls

| Pitfall | User impact | Better approach |
|---|---|---|
| Scope shown only in the dropdown | The accountant cannot tell which documents produced an answer — the same blindness v1.0 identified, now with a second failure axis | A scope chip on every assistant turn: „Клиент: Х" / „Общи документи" |
| Default = "all clients" | Every answer is cross-client, and the user never notices | Default = shared documents only, per the milestone. No "all" option in v1.1 |
| Over-refusal after the new gate 1 | Three refusals in a row and the prospect concludes the product does not work. No error, no log, no complaint — just a lost customer | False-refusal counter in `chat:refusal`; zero false refusals on the answerable fixtures as a gate criterion |
| A client with no documents produces a refusal | Reads as "the AI is broken" rather than "you haven't uploaded anything" | Detect empty scope before retrieval; distinct empty state |
| Scope silently resets on reload or stream error | The visible dropdown and the effective scope diverge — a UI bug that is a leak | Persist + re-validate server-side; bind scope to the message, not the page |
| Follow-up turns retrieved at a different scope than turn 1 | Turn 3 answers from a different client's documents than turn 1 | Store scope per user turn in the conversation |
| Wrong-document answers still indistinguishable from right ones | The v1.0 failure, unchanged: a fluent five-citation answer from the wrong source | Out of v1.1 scope by decision — but the scope chip is a cheap partial mitigation and is worth pulling in |

---

## "Looks Done But Isn't" Checklist

- [ ] **Lexical arm:** looks done — no errors, queries return. Often missing: it matches **nothing** on inflected Bulgarian. Verify by printing `count(*)` of `content_tsv @@ query` for **all 40 fixture questions** and by running the lexical-copy positive control (C5).
- [ ] **Hybrid fusion:** looks done — a fused ordering exists. Often missing: the join is `inner`, or `coalesce` is absent, so fusion can only reorder the intersection. Verify with a constructed one-arm-only case.
- [ ] **Deterministic harness:** looks done — two runs gave 23/40. Often missing: they gave 23/40 with **different questions** failing. Verify per-question hit/miss vectors are bit-identical across three runs.
- [ ] **Gate passed:** looks done — 30/40 = 0.750. Often missing: `b`, `c`, McNemar p, `m` (configs tried), and the subgroup breakdown. Without those the number is not interpretable at n=40.
- [ ] **Gate passed honestly:** looks done — the number is real. Often missing: a held-out set authored after the implementation was frozen and run exactly once.
- [ ] **`CHAT-04` closed:** looks done — refusals still 6/6. Often missing: the false-refusal arm. Verify zero refusals across the ~25 answerable fixtures.
- [ ] **Client filter:** looks done — client B's chunks do not appear. Often missing: the old unscoped RPC overload still exists. Verify `select count(*) from pg_proc where proname='match_chunks'` = 1.
- [ ] **Client filter (part 2):** looks done at one client. Often missing: under-return at realistic selectivity. Verify with a seeded N-client fixture asserting exactly `topK` rows.
- [ ] **Scope semantics:** looks done — the dropdown works. Often missing: the four-case truth table (no-selection × shared/client, selection × shared/other-client). Test all four.
- [ ] **Citations:** looks done — chips render. Often missing: the citation/heading lookup is not client-filtered. Verify a chip can never name a document outside the active scope.
- [ ] **Backfill:** looks done — the migration ran. Often missing: every legacy document is now firm-wide shared by default. Verify `count(documents where client_id is null)` equals the intended shared count.
- [ ] **Latency:** looks done — it feels fast locally. Often missing: a deployed measurement. Re-run `chat:ttft` on the deployed URL; localhost does not count in this project.
- [ ] **Write path:** looks done — a document processed. Often missing: the new index's cost against the 300 s cap on a real 15-page Bulgarian PDF, not a 3-page test file.

---

## Recovery Strategies

| Pitfall | Recovery cost | Recovery steps |
|---|---|---|
| Gate passed on an overfitted configuration | **HIGH** — outreach has already gone out on a false number | Run the held-out set. If the gain does not survive, re-open the phase and record a dated correction beneath the original number (the project's established pattern). Do not edit the original |
| Lexical arm matched nothing all along | MEDIUM | Delete the fusion numbers as invalid, fix the normaliser, re-run from the frozen baseline. The frozen query embeddings mean re-running is free |
| Non-determinism discovered mid-phase | MEDIUM | Every number taken before the determinism proof is void. Re-run all of them. Cheap if the harness landed first — this is precisely why it must be plan 1 |
| Hybrid measurably worsens conceptual questions | LOW if caught by the subgroup gate | Reduce the lexical weight, add stop-words, switch to `ts_rank_cd` with length normalization. If it persists, the lexical arm has a low ceiling — pull in the reranker |
| Old unscoped RPC overload found in production | **HIGH** — it is a live cross-client path | Drop it immediately; audit Vercel logs for calls using the old argument set; add the `pg_proc` assertion so it cannot recur |
| Cross-client leak reaches a customer | **CRITICAL** — for an accounting firm this is client tax data crossing between clients | Disable the client selector and revert to shared-only retrieval; notify; do not ship again without the negative test on the deployed URL |
| `client_id` backfilled wrong | LOW-MEDIUM | Idempotent, re-runnable backfill migration. This is why it must be a committed migration, not a session |
| Under-return discovered after launch | MEDIUM | `iterative_scan` + raise `ef_search`. Recoverable, but every recall number measured in the interim is invalid |
| Over-refusal shipped | MEDIUM — and invisible until a prospect walks | Revert gate 1 to the v1.0 "nothing came back" condition (a known-working state) while the threshold is re-derived. Keep gate 2 |
| Corpus lost again | LOW if the seed is a migration | Re-run the seed migration; re-verify `content_hash` fingerprints before any eval run |

---

## Pitfall-to-Phase Mapping

| # | Pitfall | Phase | Verification that prevention worked |
|---|---|---|---|
| 1 | Hybrid re-wins existing hits | **Phase 5, blocking prerequisite** | Lexical-overlap × hit/miss 2×2 exists; `MISS ∧ high-overlap` count is written down before any SQL |
| 2 | No falsification test | Phase 5, throughout | Controls C1–C5 exist as scripts and their outputs are in the results doc |
| 3 | Non-determinism | **Phase 5, plan 1** | 3 baseline runs, bit-identical per-question vectors; frozen query-embedding fixture committed; `, c.id` tiebreaker in the migration |
| 4 | Subgroup regression | Phase 5, plan 1 (labels) + exit gate | `question_type` and `document` breakdowns in every results file; non-regression clause in the success criteria |
| 5 | Answer quality / latency ignored | Phase 5 exit gate | recall@1 + MRR reported; `chat:ttft` and `chat:refusal` re-run on the **deployed** URL |
| 6 | Refusal threshold on a fused score | Phase 5, same plan as the threshold | `chat:refusal` has a false-refusal arm; zero false refusals on answerable fixtures |
| 7 | Bulgarian FTS matches nothing | Phase 5, lexical-index plan | Zero-match distribution printed for all 40 questions; C5 positive control near 1.0 |
| 8 | Asymmetric query/index normalisation | Phase 5, lexical-index plan | One exported normaliser; inflection-pair unit test passes |
| 9 | Hub chunks amplified | Phase 5, fusion plan + exit gate | Per-chunk top-5 histogram reported; no chunk exceeds ~25% of questions |
| 10 | `rrf_k` / weight overfitting | Phase 5, fusion plan | `rrf_k = 60` fixed and stated; `m` reported beside the recall number |
| 11 | Lossy fusion join | Phase 5, fusion plan | One-arm-only test case appears in the fused output; candidate depth ≥ 30 per arm |
| 12 | Write-path cost | Phase 5, index migration | `smoke:process` timing before/after recorded on the real 15-page Bulgarian PDF |
| 13 | Filtered HNSW under-return | **Phase 6, with the filter** | Seeded N-client fixture returns exactly `topK`; `extversion` checked; scan settings recorded |
| 14 | Surviving unscoped RPC overload | **Phase 6, schema plan** | `count(pg_proc where proname='match_chunks') = 1` asserted in `db:verify:remote` |
| 15 | Call-site isolation | **Boundary test extended in Phase 5**; enforced in Phase 6 | One call site; `clientScope` is a required discriminated union; two-client negative test green on the **deployed** URL |
| 16 | NULL = shared, three-valued logic | Phase 6, schema plan | Four-case truth table tested; no `NOT IN` on `client_id`; sentinel-vs-NULL decision recorded |
| 17 | Scope selector failures | Phase 6, UI + chat route | Scope chip on every assistant turn; server-side tenant validation of `client_id`; scope survives reload |
| 18 | Backfill semantics | Phase 6, schema plan | `count(documents where client_id is null)` equals the intended number; migration comment states what NULL means |
| 19 | Client deletion | Phase 6, schema plan | `on delete restrict` + `archived_at`; no `set null`; Storage object deletion verified |
| 20 | Phase 5 vs Phase 6 attribution | Phase 6, first plan + exit gate | Bit-identical eval immediately post-migration; scoped and unscoped reported as two numbers |

---

## Open questions this research could not resolve

- **Does Supabase's hosted Postgres genuinely forbid custom ispell/hunspell dictionaries?** The mechanism (files in `$SHAREDIR/tsearch_data`) is documented and strongly implies yes, but no Supabase page states it. **10-minute check in Phase 5.**
- **Which pgvector minor does Supabase currently ship?** `PROJECT.md` already carries this as MEDIUM confidence. Iterative scans need ≥ 0.8 and Phase 6 depends on them. **One query.**
- **What is the actual lexical-overlap profile of the 40 fixtures?** This is the pivot the whole phase turns on and it is unmeasured. Pitfall 1's audit resolves it in an afternoon.
- **Is there any published Bulgarian IR benchmark?** None found. Bulgarian is absent from MIRACL, which `PROJECT.md` already records. Every Bulgarian retrieval decision in this project has to be made on local measurement — that is not a gap in this research, it is the condition of the domain.
- **Do multilingual cross-encoder rerankers cover Bulgarian adequately?** Unverified here and it matters, because the reranker is both the recall fallback lever *and* the only credible source of a calibrated refusal score (Pitfall 6). **Belongs in STACK research, and should be answered before Phase 5 plans its fallback.**

---

## Sources

**Computed locally (HIGH — reproducible):**
- Wilson 95% confidence intervals, exact two-sided McNemar p-values, binomial gate-pass probabilities, and the best-of-`m` selection-bias simulation (20 000 trials per cell) — all computed 2026-08-25 against the project's own 23/40 baseline and 30/40 gate.

**Read from this repository (HIGH):**
- `supabase/migrations/0001_init.sql` — `match_chunks` body, `order by` without a tiebreaker, the five stacked WHERE predicates, `set hnsw.ef_search = 100`, the `revoke`/`grant` signature pair.
- `lib/rag/retrieve/index.ts` — single call site, `embedQuery` on every call, `JSON.stringify` requirement, `listChunkHeadingPaths` second lookup.
- `.planning/PROJECT.md`, `.planning/MILESTONES.md`, `.planning/RETROSPECTIVE.md` — the v1.0 measurement record.

**Official documentation (HIGH):**
- [PostgreSQL — Controlling Text Search](https://www.postgresql.org/docs/current/textsearch-controls.html) — `ts_rank` vs `ts_rank_cd`, the normalization bitmask (0/1/2/4/8/16/32), `ts_rank_cd` returning zero on stripped tsvectors, ranking cost.
- [PostgreSQL — Dictionaries](https://www.postgresql.org/docs/current/textsearch-dictionaries.html) — what `simple` does; ispell/hunspell requiring files in `$SHAREDIR/tsearch_data`.
- [Snowball — Stemming algorithms](https://snowballstem.org/algorithms/) — full language list. Czech, Polish, Russian, Serbian present; **Bulgarian absent**.
- [PostgreSQL — pg_trgm](https://www.postgresql.org/docs/current/pgtrgm.html) — `similarity` vs `word_similarity` vs `strict_word_similarity`, length asymmetry, default thresholds 0.3 / 0.6 / 0.5, GiST vs GIN.
- [pgvector README — Iterative Index Scans / Filtering](https://github.com/pgvector/pgvector) — post-index filtering, `hnsw.iterative_scan` (`off`/`strict_order`/`relaxed_order`), materialized-CTE re-sort for relaxed order, `max_scan_tuples` 20 000, `scan_mem_multiplier`.
- [Supabase Docs — Hybrid search](https://supabase.com/docs/guides/ai/hybrid-search) — the reference RRF function: `full outer join`, `least(match_count,30)*2` per arm, `rrf_k` default 50, `coalesce(1.0/(rrf_k+rank_ix), 0.0)` weighting, GIN requirement, "ts_rank_cd is not indexable".
- [Supabase Docs — HNSW indexes](https://supabase.com/docs/guides/ai/vector-indexes/hnsw-indexes) — dimension limits, pgvector version floors.

**Verified community / secondary (MEDIUM):**
- [PostgreSQL mailing list + community threads on `websearch_to_tsquery`](https://www.postgresql.org/message-id/CA%2B0DEqiZs7gdOd4ikmg%3D0UWG%2BSwWOLxPsk_JW-sx9WNOyrb0KQ%40mail.gmail.com) — `websearch_to_tsquery` does not recognise prefix-match labels; `to_tsquery` required for `:*`.
- [openai-python issue #868 — embeddings are not deterministic](https://github.com/openai/openai-python/issues/868) and [OpenAI community: "Why does OpenAI Embedding return different vectors for the same text input?"](https://community.openai.com/t/why-openai-embedding-return-different-vectors-for-the-same-text-input/144495) — ~10 unique embeddings per 100 identical calls; observed run-to-run cosine 0.968; the `encoding_format='float'` mitigation.
- [BulStem: Design and Evaluation of an Inflectional Stemmer for Bulgarian (Nakov, 2003)](http://lml.bas.bg/~nakov/bulstem/BulStem.pdf), with [Python](https://github.com/mhardalov/bulstem-py) and [C#](https://github.com/tbmihailov/bulstem-cs) ports — suffix rules with 2-letter left context; ~52 inflected verb forms in Bulgarian; reported competitive with checked lemmatisation.
- [Reciprocal Rank Fusion explained](https://blog.serghei.pl/posts/reciprocal-rank-fusion-explained/) and [Azure AI Search — Hybrid search ranking](https://learn.microsoft.com/en-us/azure/search/hybrid-search-ranking) — k=60 from the original paper, the flat optimum across k ∈ [20,100], consensus-over-outliers behaviour, deduplication and id-scheme join pitfalls.
- [Truto — Multi-tenant RAG data isolation](https://truto.one/blog/how-to-architect-strict-data-isolation-in-multi-tenant-rag-pipelines/) and [Securing pgvector with PostgreSQL RLS](https://kawshik.dev/blog/multi-tenant-rag-pgvector-postgres-rls.html) — application-layer filters as a fragile boundary; unfiltered analytics/log/cache side-channels; the "a legitimate question retrieves another tenant's higher-scoring chunk" failure mode.
- [pgvector issue #721 — HNSW index bypassed under filter selectivity](https://github.com/pgvector/pgvector/issues/721) — corroborates the under-return behaviour.

---
*Pitfalls research for: hybrid retrieval + client sub-scoping on a live Bulgarian RAG system*
*Researched: 2026-08-25*

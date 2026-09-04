# 05-SEARCH-SPACE.md — the declared configuration search space (EVAL-02)

**Declared:** 2026-08-30

Written at step 2 of the phase's hard internal sequence, **before any retrieval code exists**.
Nothing under `lib/rag/retrieve/`, `lib/rag/text/lexical.ts` or `supabase/migrations/0002*` has
been created or modified at the time of this commit; `git log --format='%ad %s' --date=short` is
the check. A search space written after the tuning has started is not a defence, it is a
description.

`research/PITFALLS.md` § 0.5 is why this file exists, and its numbers are the reason it is a cap
rather than a good intention. Best-of-`m` selection on the same 40 questions, 20 000 trials per
cell: a system whose **true** recall is 0.625 — a real but modest gain over baseline — passes a
0.75 gate **76 % of the time** if 20 configurations are tried, and displays an average of 0.764.
Nobody lies and nobody cheats; the milestone simply closes on a number roughly 0.14 too high.
Twenty configurations is not a pessimistic count: `rrf_k ∈ {20,40,60,100}` × weights ∈ {1:1, 2:1,
1:2} × per-arm depth ∈ {20,30,60} is already 36 before anyone touches a normalisation flag.

---

## 1. The cap (D-11)

**At most `m = 5` measurements of `recall@5` on the frozen 40 for the whole phase.**

Everything else is tuned on **MRR and recall@10**, which move continuously and do not have the
"one question flipped" cliff that a 40-question recall@5 has. `recall@5` is reserved for gating.
`mrrAt20` (05-03) is the intended development signal, precisely because it is not the gate metric.

The arithmetic that makes the cap real, rather than a slogan:

> **3 lexical mechanisms × 3 truncation values × 2 ranking bitmasks = 18 combinations are
> reachable.** At most **5** of them may ever be scored on `recall@5`. The other 13 are scored on
> **MRR and recall@10 only**, and a run scored that way is not a gate run and is not logged in
> `eval/baselines/gate-runs.md`.

The reranker on/off axis multiplies the reachable set further; it does not raise the cap. `m = 5`
is a budget over gate measurements, not over ideas.

## 2. The space

| Knob | Values | Status |
|---|---|---|
| Lexical mechanism | ts_rank_cd · pg_trgm strict_word_similarity · PGroonga | IN THE SPACE (LEX-05). PGroonga time-boxed to one session and dropped the moment its positive control fails |
| Truncation N | 4, 5, 6 | IN THE SPACE, swept on MRR only (LEX-06). 3 configurations |
| ts_rank_cd normalisation bitmask | 1\|32 vs 2\|32 | IN THE SPACE, judged on the hub histogram, never on recall. 2 configurations. Bitmask 0 is FORBIDDEN — it ignores document length and mechanically rewards longer chunks, feeding the measured hub-chunk problem |
| rrf_k | 60 | FIXED. Not swept. The optimum is flat across [20,100]; sweeping buys nothing at n=40 and costs real selection-bias inflation |
| Arm weights | 1:1 | FIXED. Weighting is the single fastest way to inflate m |
| Arm depths | 60 lexical / 60 semantic | FIXED, and deliberately INDEPENDENT of match_count. Supabase's own recipe sizes each arm as least(match_count,30)*2, which would make recall@5 and recall@20 describe two different retrieval systems |
| hnsw.ef_search | 100 | FIXED — already pinned on the function and asserted |
| hnsw.iterative_scan | unset | FIXED — Phase 5 has no selective predicate; this is Phase 6's decision, settled by its explain probe |
| Chunk size | 500 tokens | FIXED — a Phase 2 change, out of scope |
| Embedding model | text-embedding-3-small @ 1536 | FIXED — executed and reverted in v1.0: worse on Bulgarian at 6.5x the cost |
| Reranker | off, or cohere/rerank-v3.5 over the top 20 (top 10 if TTFT fails) | IN THE SPACE, and only under D-12 |
| MIN_SIMILARITY | 0.16 | FIXED (D-17). Not raised to make a refusal gate fire |

Twelve knobs. Four are IN THE SPACE, eight are FIXED. Anything not named in this table is FIXED by
omission: if a knob is discovered mid-phase that is not listed here, adding it is an amendment to
this file with its own date, not a free move.

### Bitmask 0 is forbidden, and why

`ts_rank_cd`'s default normalisation bitmask is `0`, which means *no normalisation at all*. A
longer chunk contains more matching lexemes and therefore scores higher, mechanically, regardless
of whether it answers anything. This project has already **measured** the failure that feeds:
chunk 37 of `prilojenie-6` took rank 1 for 11 of 68 questions and a top-5 slot for 20 of 68, and
only 34 of 60 chunks ever reached rank 1. A lexical arm with no IDF — `ts_rank_cd` has none, and
`pg_trgm` has none — can make that strictly worse. The two levers against it are the stop-word
list and the length-normalisation bitmask, which is why `1|32` and `2|32` are in the space and
`0` is out of it. `32` (divide by itself + 1) is carried in both because it scales the score into
`(0, 1)`; it is not a third option.

Two related traps, recorded here so they are not re-discovered as "hybrid did not help":
`ts_rank_cd` requires positional information and returns **zero for a stripped tsvector**, so
`strip()` is never called; and PGroonga's `pgroonga_score` returns 0 for every row when the plan
falls back to a sequential scan. Both are silent zeros that produce a fused ranking identical to
pure vector search.

## 3. What counts as a configuration

**One combination of (mechanism, truncation N, bitmask, reranker on/off) scored against
`recall@5` on the frozen 40.** That is the unit `m` counts.

Re-running the **identical** configuration after a corpus rebuild is a **re-baseline**, not a new
configuration. It is recorded in the log as such, with `re-baseline` in the notes column, and it
does not consume budget — but it also may not be quietly substituted for the original number,
because the two were measured against different corpora and the runner's fingerprint gate will say
so.

A run scored only on MRR / recall@10 is a **tuning run**. It is not a configuration for this
purpose, it is not logged in `gate-runs.md`, and it does not count against `m`.

## 4. The gate and the threshold

**`recall@5 >= 0.75 = 30/40`**, against a combined v1.0 baseline of **23/40 = 0.575**
(12/20 on `prilojenie-6`, 11/20 on the НАП document; `05-FREEZE.md` § 3).

The threshold does not move and the fixture set does not change. A single question is worth 2.5
points, so 29/40 = 0.725 fails and 30/40 = 0.750 passes: the gate turns on one question, and that
is a property of n=40 that is faced rather than smoothed away.

**`EVAL_RECALL_AT_5_GATE = 0.8` in `lib/rag/config.ts` is Phase 3's v1.0 gate.** It is no longer
read by the runner — 05-02 removed the comparison and the verdict entirely — and it is **not being
lowered**. The v1.1 gate is the number in this file, and it is rendered in 05-15. Editing that
constant to 0.75 would silently rewrite a recorded Phase 3 failure; leaving it untouched and
unread costs nothing.

## 5. The statistical reporting, declared now rather than after seeing the data

The data is **paired** — the same 40 questions before and after — so the test is McNemar over the
discordant pairs: `b` = miss→hit, `c` = hit→miss.

- **Primary p-value: the exact two-sided binomial McNemar.** Not because it is the best-calibrated
  variant, but because it is what `research/PITFALLS.md` § 0.4 used to compute the committed
  "minimum `b` required" table this phase is planning against. Switching after seeing the data
  moves the goalposts.
- **`pMid` (mid-p) is reported from the start**, alongside it, on every comparison. Declaring it
  now is what stops a later choice between the two from being a decision about the answer. The
  literature's argument that mid-p is better calibrated at these sizes is real but not settled;
  it is reported, not promoted.
- **Wilson 95% intervals accompany both point estimates.** 23/40 → `[0.422, 0.715]`;
  30/40 → `[0.598, 0.858]`. They overlap across `[0.598, 0.715]`, which is exactly why an unpaired
  reading of "0.575 → 0.750" is not supported and the paired one is.
- **The per-question before/after hit/miss table is not optional polish.** It is the only thing
  that makes `b` and `c` auditable, and `eval:compare` already names the flipped ids on both sides.

**The operative fact, stated before the numbers exist:** reaching the gate needs a net of **+7**
(23 to 30). At net +7 the result is real **only if at most one question regresses**. `b=9, c=2`
prints the same `30/40`, passes the same gate, and gives **p ≈ 0.065** — not distinguishable from
noise. This is why EVAL-01 forbids reporting a bare `0.750`, and why the required form is
`30/40, b=N, c=M, exact two-sided McNemar p=X, pMid=Y, Wilson [lo, hi], m=K configurations`.

## 6. The subgroup non-regression rule, as a number

**No subgroup of at least 10 questions may lose more than one question.** At n=20 per subgroup one
question is 5 points and two is 10; a 10-point subgroup drop is a real signal even here.

`b`/`c` are reported **per subgroup and per document**, not only overall. A change that helps
parliamentary legalese and hurts tax prose is a change that hurts the target customer, and the
aggregate cannot see it. `eval:compare` prints the literal token `SUBGROUP REGRESSION` when the
clause fires, and it names the questions that regressed.

Two limits of the rule, written down now so neither is discovered as a surprise:

- The `conceptual` subgroup of `eval-bg-niche` is **7 questions** and therefore below the
  threshold. It is also the weakest measured population in the corpus (0.143). The rule cannot
  protect it. That is the rule working as specified, not a defect — but a conceptual "improvement"
  there is one or two questions and must not be read as signal.
- A subgroup block is **omitted, never bucketed**, when a label is missing. A silent "other"
  bucket is how a non-regression clause stops covering half its rows without erroring.

## 7. The falsification commitment

Adding lexical matching to a system where **lexical overlap is already the strongest measured
predictor of retrieval success** will raise the fixture score partly **by construction**. The 40
fixtures were authored by paraphrasing, and paraphrase-recovery is the very signal a lexical arm
supplies. The project record also contains two incompatible predictions that nobody has
reconciled: `MILESTONES.md` says the misses are overwhelmingly cases lexical matching would catch;
`PROJECT.md` and the v1.0 error analysis say the misses cluster on **conceptual** questions, which
is where lexical matching has least to offer. Both were written as assertions. Neither was
measured.

The step-2 overlap audit (plan 05-06) settles it: for each of the 40 questions, the
normalised-token overlap between the question and its gold chunk, cross-tabulated against the v1.0
hit/miss outcome. It runs **before any retrieval code exists**, so its answer cannot be shaped by
the result it would embarrass.

**Recorded here, before the answer is known: either outcome of that audit is acceptable and
neither may be assumed.** If the misses concentrate in the low-overlap cell, the lexical arm has
little to offer them and the milestone's premise is wrong — and saying so at step 2 is cheap,
where saying it at step 5 is not. If a later gain lands on questions that were already hits and
already high-overlap, that is the pitfall firing, and the named `b`/`c` lists are what make it
visible.

## 8. The terminal states, declared as legitimate now rather than as a failure path later

1. **`gate: pass`** — the frozen 40 at `>= 0.75` **and** the held-out set of ≥20 new Bulgarian
   questions, authored after implementation freeze and run exactly once, also passing.
2. **`gate: fail — accept`** — the honest close, with the full numbers committed: `N/40`, `b`, `c`,
   both p-values, both Wilson intervals, and `m`. Precedent: Phase 3 closed `gate: fail — accept`
   at 0.600 against a gate of 0.8 and the gate was **not** weakened to 0.7. That precedent stands
   and this file does not create an exception to it.
3. **The 40 pass and the held-out set does not — the phase does not pass** (D-10). It closes
   `gate: fail — accept` with both numbers reported and the divergence named as overfitting. There
   is no second held-out set and no second round of tuning: a second attempt costs exactly the
   property the held-out set exists to provide.
4. **`REFUSE-04` closes as met, or as honestly unmet** with the measured distributions committed
   as evidence (D-16). **Both are passing outcomes for that requirement.** If none of the four
   candidate signals separates the answerable and unanswerable populations, gate 1 stays exactly as
   it is, `CHAT-04` is recorded as unmet, and the distributions are the deliverable. Gate 1 is not
   deleted — losing it would make the model the only refusal net by architecture rather than by
   measurement.

## 8.1 AMENDMENT A-1 — 2026-09-03 — the reranker's TRANSPORT, not the reranker

**What changes:** the reranker knob's row in § 2 reads *"off, or `cohere/rerank-v3.5` over the top 20
(top 10 if TTFT fails)"*. That names a **model**. It is reached by a direct HTTPS call to
`https://api.cohere.com/v2/rerank` rather than through the Vercel AI Gateway, which is what the
plan's `<interfaces>` block assumed.

**What does NOT change:** the model, the depth, the position of the knob in the space, or the cap.
`rerank-v3.5` reached directly is the **same declared point**, not a new one. `m` is unaffected.

**Why the amendment exists at all.** This file's own rule is that *"anything not named in this table
is FIXED by omission: if a knob is discovered mid-phase that is not listed here, adding it is an
amendment to this file with its own date, not a free move."* The transport was not named, so it was
fixed by omission, so changing it is an amendment. Letting a transport change in unremarked — on the
grounds that it is "only plumbing" — is precisely the move this rule exists to make expensive.

**The justification, which is a credential history rather than a preference.** Recorded in full in
`05-TUNING.md` § 6 and § 6.1:

1. `VERCEL_OIDC_TOKEN` in `.env.local` expired 2026-08-10, 24 days before use. Live call: **401
   `GatewayAuthenticationError`**.
2. The user created an `AI_GATEWAY_API_KEY`. The key authenticates. Live call: **403 — the Vercel AI
   Gateway requires a credit card on file to service requests.** Reproduced twice.
3. The user declined to add a card and created a free **Cohere trial key** instead. A single live
   sanity call to `POST https://api.cohere.com/v2/rerank` (`model: rerank-v3.5`, two Bulgarian
   documents) returned **HTTP 200**, relevance `0.6780931` vs `0.07359648`, `billed_units.search_units
   = 1`.

The Gateway was a transport to a model this file already declares. That transport is shut for
billing reasons that have nothing to do with retrieval quality; the model is reachable; the declared
measurement is therefore still available.

**Implementation constraint carried by the amendment: zero new dependencies.** `@ai-sdk/cohere@4.0.37`
(latest) pins `@ai-sdk/provider-utils@5.0.36` while this tree has `5.0.28` deduped everywhere, so
installing it would fork the tree — the exact trap `CLAUDE.md` documents for `@ai-sdk/openai` 4.0.46
against 4.0.45. Plain `fetch` is used. `4.0.28` would dedupe if a provider is ever wanted; that is
recorded in `deferred-items.md` so it does not have to be re-derived.

**A LIMIT THIS AMENDMENT DOES NOT REMOVE, and it is load-bearing for how the result may be written.**
The Cohere key is a **trial** key. Cohere's terms permit trial keys for evaluation and **forbid
production or commercial use**, and rate-limit rerank to 10 requests/minute with 1000 calls/month.
Consequently:

> **The reranker may be MEASURED on this key. It may NOT be claimed to ship.** D-12's requirement
> that the lever ship in the live product is **OWED AND UNMET** until a production key exists. Any
> sentence in this phase that says the reranker is in the customer's hands would be false, and the
> ledger, the tuning log and the summary all say so instead.

## 8.2 AMENDMENT A-2 — 2026-09-04 — `off` becomes a declared value of the lexical mechanism knob

**What changes:** § 2's mechanism row reads *"ts_rank_cd · pg_trgm strict_word_similarity ·
PGroonga"*. **`off` is added as a fourth value.** It was fixed by omission, so adding it is an
amendment with its own date.

**What does not change:** the cap, the gate, the threshold, the fixtures, or any other knob. This
adds one reachable configuration, and exactly one gate run is spent on it (run 3, `m` → 3 of 5).

**Why, and it is a mechanism read off committed data rather than a hope.** Gate run 2 reached 30/40
and failed § 5's at-most-one-regression clause with three regressions: `p6-10`, `n01`, `n19`. Their
pure-vector ranks in `eval/baselines/base-40.json` are **1, 1 and 1**. Every question that fails the
clause is a question the vector arm alone already ranks first, and two of the three
(`n01`, `n19`) are absent from the fused top 20 **entirely** — evicted by the lexical arm before the
reranker could see them. `recall@20` is **0.900** on the pure-vector pool against **0.875** on the
fused one, so the vector-only pool is also the strictly larger target for a reordering.

**It is one line, and that was proved before this amendment existed.** 05-10's `zzzqqq` control
measured `search_chunks_hybrid` with an empty `p_query_terms` array as **byte-identical to pure
vector search at all ten positions**, every `lexical_rank` NULL and rank 1's `fused_score` exactly
`1/61`. So `off` is not a new code path being introduced at the freeze; it is an input value whose
behaviour is already measured.

**What this amendment costs, stated before the run rather than discovered by it.** Disabling the
lexical arm deletes the arm's two unique contributions. `n18` has **no vector rank at any depth** and
therefore cannot be in a vector-only candidate pool at all — it is the question 05-09 measured as
retrieved by nothing else in this system, and the one a human verified end to end through `/chat`
with a correct citation in 05-11. **Choosing this configuration means choosing to lose it.** That is
recorded here, at the amendment, so it is a cost that was accepted rather than one that was noticed
afterwards.

## 9. The log

`eval/baselines/gate-runs.md` is append-only and opens with zero rows. **A gate run that is not
logged did not happen.** Every row carries its configuration, its date, the commit it was measured
at, and its `b`/`c`/`p` — so `m` is a count anyone can verify by reading the file rather than a
number someone remembers.

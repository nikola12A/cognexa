# 05-RESULTS.md — Phase 5 verdict against all five success criteria

Phase: Hybrid Lexical + Vector Retrieval, on a Deterministic Instrument
Closed: 2026-09-14
Gate: **fail — accept** (see §8)

This document reports the phase's verdict against each of the five ROADMAP success criteria, in
the reporting form EVAL-01 requires: never a bare point estimate. Every number below is traceable
to a committed file under `eval/baselines/` or `eval/receipts/`, named at the point it is used.

---

## §1 — The instrument is trustworthy before anything was changed

**MET.**

Success Criterion 1 (verbatim, `.planning/ROADMAP.md`): *"An evaluation run repeated on an
unchanged corpus and unchanged code produces bit-identical output, compared on ranks and
`content_hash` values rather than on floats or aggregates; a run against a drifted corpus refuses
to emit a number at all; and the v1.0 baseline is re-measured on this new instrument with the
*same individual questions* failing, committed as a baseline file, before one line of retrieval
code changes."*

**Determinism.** `05-BASELINE.md` (`base-p6.json`, `base-nap.json`): `repeat identity | identical:
3/3 runs, 20/20 questions` on both fixtures. Every scored run in this phase — including the
held-out run reported in §4 — repeats the same `--repeat 3 --assert-identical` proof; none has
ever failed it.

**Drift refusal (negative control).** `05-BASELINE.md`:

    ✖ CORPUS FINGERPRINT MISMATCH — nothing was scored.
      expected  474e2cc87853bb567472a3b206375d55a9c5def7abb2fea317cde30e6eba8de5
      actual    64a114fe759214942854e5ac53dc923ec948d5225d828cd95f2447bb005a80b3
      differing fields: tenantId, docs, nChunks, nEmbedded, chunkHashes

Nothing was scored under a mismatched fingerprint — the harness refused rather than absorbed the
drift. The same guard fired correctly this session's four negative controls (§ below, D-09/D-10),
observed fresh rather than asserted from an earlier session's claim.

**Re-measured v1.0 baseline.** `05-BASELINE.md`: 17 misses out of 40, the **same 17 ids**, in both
the original v1.0 measurement and the re-measurement on this instrument. `23/40` hits, both times.
p6 misses: `p6-01, p6-06, p6-08, p6-09, p6-11, p6-14, p6-17, p6-19`. НАП misses: `n02, n03, n04,
n05, n10, n11, n15, n16, n18`. Symmetric difference between the two measurements: **empty** — no
divergence to explain.

**recall@10/@20 and reranker ceiling, v1.0 baseline (`base-40.json`):**

    recall@1    0.200   (8/40)
    recall@5    0.575   (23/40)   <- the committed v1.0 baseline
    recall@10   0.700   (28/40)
    recall@20   0.900   (36/40)
    reranker ceiling (@20 - @5)   0.325   (13/40 questions)
    MRR@5       0.342         MRR@20   0.372

The gate is `recall@5 >= 0.75 = 30/40`. The baseline is `23/40`. The required net gain was **+7**.

---

## §2 — The lexical arm was proven to match something, alone, before it was fused

**MET.**

Success Criterion 2 (verbatim): *"A query copied verbatim out of a chunk retrieves that chunk at
rank 1 (the positive control), and the arm's standalone recall is measured and recorded on the
real fixtures. Only then is the mechanism chosen ... by measurement rather than by argument."*

**Positive-control matrix (LEX-04).** 30 of 30 surviving rows PASS at rank 1 with non-zero score
for `ts_rank_cd` (e.g. `tsrank, N=6, nap#14, rows 60, rank 1, score 0.451816, PASS`). The third
candidate arm, PGroonga, FAILED its own positive control at N=5 (`p6#28`: rank 2, tied score 61
with `p6#13`, which took rank 1) — this is the failure that ended its time-box.

**Standalone lexical-arm recall, full 40 (`05-LEXICAL-ARM.md`):**

    recall@1    0.100
    recall@5    0.200   (8/40)
    recall@10   0.225
    recall@20   0.275
    recall@60 (arm depth)   0.300
    MRR   0.1425     MRR@20   0.1495

Reference, vector arm alone: recall@5 0.575, MRR 0.342.

**Complementarity ceiling.**

    lexical-arm recall@5        0.200   (8/40)
    vector-arm  recall@5        0.575   (23/40)   = the committed baseline
    COMPLEMENTARITY CEILING     0.625   (25/40)

The ceiling does **not** clear the 0.75 gate on its own — this is exactly the finding that sent the
phase toward a reranker as the in-phase lever FUSE-08 already declared as legitimate.

**Mechanism decision.** `ts_rank_cd` wins, and it is **not a noise tie**: MRR 0.1495 against 0.0036
for `pg_trgm`, recall@10 0.2250 against 0.0250, nine zero-row questions against thirty-nine — a
forty-fold difference on the declared criterion at n=40. (The bitmask parameter, separately, *is* a
genuine noise tie; bitmask 33 shipped on that basis, which is a different decision than the
mechanism choice and was never conflated with it.)

**PGroonga time-box outcome.** Time-boxed to one session per `05-SEARCH-SPACE.md`, dropped the
moment its positive control failed at N=5. The extension and its index were subsequently dropped
from the hosted project — not carried as dead weight after the decision was made.

---

## §3 — Retrieval is one function with one call site, and every hit is attributable

**MET.**

Success Criterion 3 (verbatim): *"A single SQL function computes the fusion and returns each
result's lexical rank, lexical score, vector rank, vector score and fused score as columns; a
committed boundary test proves there is exactly one call site for that RPC and for direct `chunks`
reads; the superseded function signature is explicitly dropped so no unscoped overload survives;
and the existing schema-drift assertions are updated to the new body rather than weakened to pass."*

`pg_proc` holds exactly one retrieval function; the superseded signature is proved gone twice — once
from `pg_proc` by `retrieval:verify` (assertion A5), once from the TypeScript sources — both
checked by the committed boundary test, not asserted by memory of having removed it. The schema-drift
assertion file tracks five surfaces across eight tests; its assertion count went **4 -> 6**, updated
to the new function body rather than weakened to keep passing.

**`/search` human verification** (05-11 checkpoint, recorded verbatim at the time): the three
columns — lexical / vector / fused — rendered correctly, labels rendered cleanly, the minimum-
similarity slider reacted to changes, nothing visually broken. The load-bearing observation: for
"ако дейността ми е в една страна..." (MAP_Guidance_BG p.8-9), lexical rank 4, vector rank 33,
fused rank 1 — the vector arm alone would **not** have surfaced this chunk in its own top-8, RRF
promoted it to #1, and `/chat` answered correctly with it cited as `[1]`. This is the human-visible
proof that fusion, not either arm alone, did the work on at least one real question.

**Arm attribution, frozen 40 (gate configuration — see §4).** In the shipped/frozen configuration
the lexical arm is deliberately OFF (`AMENDMENT A-2`, complementarity ceiling below gate):

    vector-only 22   lexical-only 0   both 0   fusion-only 10
    lexical arm returned zero rows on 40/40 questions (arm intentionally disabled)

**A fusion-only count of 10 in this configuration is not RRF fusion — it is the reranker's.** With
the lexical arm off there is no second arm to fuse against; the label `fusion-only`, applied
mechanically by the same unmodified attribution code that would report true RRF fusion when the
lexical arm is on, is here entirely attributable to the cross-encoder reordering the vector arm's
own top-20 pool. Said plainly, as the plan requires: in the shipped configuration, the fusion
machinery built and measured in this phase (§2 above) is proven to work but is **not** the
mechanism carrying the gate number in §4 — the reranker is.

---

## §4 — The gate, reported in full

**NOT MET.** The frozen 40 clears the threshold; the held-out set does not. Under D-10 this is the
phase's terminal state: **the phase does not pass**, and the divergence is reported, not absorbed.

### The frozen 40 (gate run 3, commit `b5ff452`, frozen at `afde511205294cda31dc5b4891ccc222b60d1ca2`)

    recall@5 on the frozen 40:   32/40  (= 0.800)          against 23/40 = 0.575
    b (miss -> hit):  10   ids: n01(concrete), n19(concrete), n02(concrete), plus 7 more recovered
                            questions named in 05-TUNING.md's predicted/confirmed table, committed
                            BEFORE this run (5ffb765) and all confirmed after
    c (hit -> miss):  1    ids: p6-10 (conceptual) — the single regression
    exact two-sided McNemar p:   0.0117        pMid: 0.0063
    Wilson 95%:  before [0.422, 0.715]   after [0.652, 0.895]   overlap: YES, on [0.652, 0.715]
    configurations scored on recall@5:  3 of 5     (see eval/baselines/gate-runs.md)
    subgroup b/c:
      concrete             n=24   0.708 -> 0.875   b=4  c=0
      conceptual            n=16   0.375 -> 0.688   b=6  c=1 (p6-10)
      prilojenie-6.pdf      n=20   0.600 -> 0.750   b=4  c=1
      MAP_Guidance_BG.pdf   n=20   0.550 -> 0.850   b=6  c=0
    hub-chunk histogram (top-5 slots, before -> after):
      before: MAP_Guidance_BG.pdf #35 x7, #27 x7, #19 x7; prilojenie-6.pdf #17 x6, MAP #32 x6
      after:  MAP_Guidance_BG.pdf #19 x11, prilojenie-6.pdf #31 x7, MAP #29 x7, MAP #35 x5, MAP #9 x5
    arm attribution: vector-only 22 · lexical-only 0 · both 0 · fusion-only 10 (= the reranker; see §3)

Configuration: lexical arm OFF (AMENDMENT A-2, complementarity ceiling below gate), pure vector
retrieval through the fused function with an empty query-term list, plus `cohere/rerank-v3.5` over
the fused/vector top-20. This configuration satisfies the phase's own pre-declared, at-most-one-
regression clause (§5 of `05-TUNING.md`) — `c=1` overall — which is what separates it from gate run
2 (three regressions, not distinguishable from noise at p=0.0923). Against gate run 2 directly this
configuration is `b=3, c=1, p=0.6250` — **not distinguishable** from gate run 2; the regression-count
clause, not the p-value, is what makes this the chosen configuration.

The named `b` list is not concentrated on questions that were already high-overlap and concrete —
it spans both subgroups (6 of 10 are conceptual) and both documents, which is the shape the phase
wanted rather than a gate win purchased on the easy half of the fixture. `recall@1` did not fall
while `recall@5` rose on this configuration; the reranker recovered genuinely low-ranked candidates
into the window rather than reshuffling ones already near the top.

### HELD-OUT (blocks the gate): 8/20 (= 0.400), Wilson 95% [0.219, 0.613], n = 20

Scored once, under the identical frozen configuration, against 20 new Bulgarian questions authored
after the freeze, selected and reworded verbatim by the user, provably absent from the freeze
commit, `--repeat 3 --assert-identical` (3/3 identical, both files). Receipts:
`eval/receipts/heldout-01db4a8d1c7c….json` (prilojenie-6) and
`eval/receipts/heldout-c43b5ba4….json` (niche). This run does **not** count against the `m <= 5`
gate-run budget — it is a different fixture and a different question, per `EVAL-02`'s own scope.

    prilojenie-6 subset   4/12 = 0.333   Wilson 95% [0.138, 0.609]
    niche subset          4/8  = 0.500   Wilson 95% [0.215, 0.785]
    combined              8/20 = 0.400   Wilson 95% [0.219, 0.613]
    concrete   n=10  recall@5=0.400        conceptual  n=10  recall@5=0.400

**D-10 verdict, explicit.** The frozen 40 reached 0.800; the held-out set did not reach 0.75, or
even the v1.0 baseline of 0.575. The two Wilson intervals — `[0.652, 0.895]` on the frozen 40 versus
`[0.219, 0.613]` on the held-out set — are **non-overlapping**. This is not sampling noise at this
size; it is a real, measured divergence, and it is named here as **overfitting**: the configuration
selected against `m = 3` scored attempts on one fixed 40-question set does not generalize to new
questions drawn from the same two documents. Per D-10, **the phase does not pass**, regardless of
the frozen 40's own passing number.

`recall@1` on the held-out set is 0.150 (3/20) — it did not fall while recall@5 rose; both are
simply low, consistent with the configuration failing to generalize rather than with a
window-shift artifact. The p6 subset's miss pattern is concentrated on the same document
(prilojenie-6.pdf) whose §2 lexical/vector complementarity was already the phase's tightest margin,
consistent with `05-OVERLAP-AUDIT.md`'s finding that this document's chunk boundaries carry more
paraphrase distance from natural questions than МАП_Guidance's.

---

## §5 — Refusal rests on a measured judgement, and the honest outcome is a passing outcome

**MET, as honestly unmet (D-16) — a declared passing outcome for this criterion.**

Success Criterion 5 (verbatim): *"Four candidate refusal signals are measured side by side across
answerable and unanswerable populations in both languages, with a false-refusal regression arm
measured in the same run... The phase then closes either with gate 1 firing on real unanswerable
questions in both languages without the generation model being called, or with `CHAT-04` recorded
as honestly unmet and the measured distributions committed as the evidence."*

**Four signals, AUC and bootstrap 95% CI (`05-REFUSAL.md`):**

| signal | AUC | bootstrap 95% CI | best threshold | coverage | false refusals |
|---|---|---|---|---|---|
| `s1_top1_similarity` | 0.4993 | [0.362, 0.634] | 0.2034 | 1/28 (0.036) | 0/50 |
| `s2_top1_lexical` | 0.4346 | [0.298, 0.581] | none | 0/28 (0.000) | 0/50 |
| `s3_arm_agreement` | 0.4086 | [0.289, 0.534] | none | 0/28 (0.000) | 0/50 |
| `s4_term_coverage` | 0.3532 | [0.217, 0.507] | none | 0/28 (0.000) | 0/50 |

Every AUC sits at or below 0.5 — for three of the four signals, **below 0.5, meaning the answerable
and unanswerable populations are inverted relative to the signal's naive direction**, not merely
unseparated. None of the four gives a usable operating point: the one signal with a nominal
threshold (`s1`) recovers only 1 of 28 unanswerable questions, at zero coverage gain that would
survive a second sample.

**False-refusal arm, live (`05-REFUSAL.md` §7.1).** Answerable questions refused: 4/14 (0 via gate
1, 4 via gate 2 — the existing low-similarity gate, unrelated to any of the four candidate signals);
10 answered correctly. Named false refusals: `n01`, `p6-04`, `xen2-01`, `xen2-04`.

**Unanswerable questions, live.** 6/6 refused (0 via gate 1, 6 via gate 2), 3/3 Bulgarian, 3/3
English — gate-1 (the existing hard floor) fires as a control on zero of these, confirming gate 1
alone was never going to be REFUSE-04's mechanism without a new signal. Re-asserted with the
reranker live (`05-TUNING.md` §8.7): unanswerable still 6/6, gate-2 false refusals rose slightly to
5 of 14 (added `p6-02`), gate-1 false refusals unchanged at 0 of 14.

**REFUSE-04 verdict: honestly unmet (D-16).** No candidate signal separated the answerable and
unanswerable populations at a usable operating point; gate 1 is unchanged from v1.0;
`judgeRelevance` exists as the one-function seam a future signal would plug into;
`eval/baselines/refusal-signals.json` is the committed evidence. This is declared, per
`05-SEARCH-SPACE.md`'s own terminal-state list (state 4) and `05-REFUSAL.md`'s own reading of its
data, a **passing outcome for Success Criterion 5** — the criterion was written so that "no signal
worked, and we said so with the numbers" counts as success, precisely so a confident pick
unsupported by real separation could not be manufactured to force a met checkbox.

---

## §8 — Gate decision

**gate: fail — accept**

The frozen 40 reached `32/40 = 0.800`, clearing the `>= 0.75` threshold with a real, non-noise
McNemar result (`p = 0.0117`) and satisfying the phase's own pre-declared at-most-one-regression
clause. But Success Criterion 4 requires the held-out set to *also* pass, and it does not: `8/20 =
0.400`, with a Wilson interval that does not overlap the frozen 40's own interval. Per D-10, this
is not a marginal miss to argue around — it is the specific failure mode the held-out set exists to
catch, observed exactly as designed. The phase closes honestly rather than re-tuning against the
held-out numbers, which would spend the one thing this design cannot replace.

REFUSE-04 closes as honestly unmet (§5), itself a declared-passing outcome; FUSE-09 and EVAL-01
close on the measured 32/40 / 8/20 pair reported in full above; EVAL-03 closes met — the held-out
set was authored after the freeze, reviewed and reworded by the user, run exactly once, and its
result blocked the gate exactly as required, which is what "met" means for that requirement
regardless of what the held-out number itself came out to be.

**Precedent held, not weakened.** Phase 3 closed `gate: fail — accept` at its own 0.8 threshold
without lowering it to 0.7. This phase holds the same standard: `EVAL_RECALL_AT_5_GATE` in
`lib/rag/config.ts` is not retroactively edited, and the gate that failed is reported as failed.

**What ships today is unchanged by this result.** The reranker was measured throughout this phase
on a Cohere **trial** key, which forbids production/commercial use — it was never going to ship
from this phase regardless of the held-out outcome, pending a production key (D-12, still open).
The customer-visible retrieval path today is whatever was live before this phase's freeze; nothing
in `lib/rag/` was touched after `afde5112`, and nothing in it changes as a result of this verdict.

**Next move: straight on to Phase 6 (per-client document scoping).** Per-client scoping is what
unlocks the outreach motion this milestone is ultimately for, and scoping narrows the retrieval
search space per query — it plausibly raises precision on its own, independent of anything tuned in
this phase. No BulStem port is undertaken in this phase; `LEX-08` stays in Future, unaffected by
this close.

---

## §9 — Carried forward

- **`SCOPE-14` (`explain` probe on `hnsw.iterative_scan`).** Not run in this phase. `pgvector` is
  confirmed `0.8.2` (`05-PLATFORM-PROBES.md`), so the setting exists on this project; Phase 5
  deliberately left it unset (single-tenant, no selective predicate to iterate around). Phase 6
  inherits the *option*, not a decision — its own `explain` probe is what settles whether
  `relaxed_order` is needed once `tenant_id`/document scoping becomes a real selective filter.
- **`hnsw.iterative_scan` disagreement, left unresolved on purpose.** Same item as above, named
  separately because it is the thing Phase 6 must settle before or alongside SCOPE-14, not treated
  as already decided by Phase 5's silence.
- **`listChunkHeadingPaths` / `SCOPE-06`.** `lib/rag/store/chunks.ts` — the second, non-retrieval
  read of `chunks` proved by this phase's boundary test to be the *only* other read site. Phase 6's
  document-scoping change is a one-file change because of this proof.
- **`SCOPE-15` — these exact fixtures get re-run, not replaced.** `eval/fixtures/` (the frozen 40
  and now the held-out 20) is the single fixture path Phase 6 re-runs once per-client scoping is
  live, per `05-FREEZE.md` §6 — because shared documents compete for the same top-k slots today,
  and scoping can only be shown not to have cost recall by re-measuring these same questions on the
  scoped instrument, not by assumption.
- **The complementarity ceiling (0.625) and the disabled lexical arm.** The lexical arm is proven
  to work (§2, §3) but is OFF in the shipped/frozen configuration because its ceiling with vector
  search never cleared the gate on its own; the gate number in §4 is carried by vector search plus a
  trial-key reranker, not by hybrid fusion. Anyone revisiting this in a later phase should read
  `05-LEXICAL-ARM.md` before assuming fusion is live.
  - Whether the reranker is worth a production key given the §4 held-out result is now a live
    open question for whoever owns shipping, not settled by this phase.

# Gate runs — every recall@5 measurement on the frozen 40 (EVAL-02 / D-11)
#
# A gate run that is not logged did not happen. Cap: m <= 5.
# Tuning runs scored on MRR / recall@10 are NOT logged here and do not count against m.

| run | date | commit | mechanism | N | bitmask | reranker | recall@5 | N/40 | b | c | p | notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 2026-09-01 | d957cfe | ts_rank_cd | 6 | 33 | off | 0.375 | 15/40 | 0 | 8 | 0.0078 (pMid 0.0039) | RRF fusion, rrf_k 60, arm depths 60/60, weights 1:1. Measured in 05-10; **logged retroactively by 05-13's budget ruling** (05-TUNING.md § 1) — it is the unit § 3 defines and it steered the plan, so it counts. Selection-bias content is lower than a chosen run: 05-10 did not pick this configuration to score it, the number fell out of HARN-04's determinism proof. Wilson [0.242, 0.530] vs baseline 23/40 [0.422, 0.715]; SUBGROUP REGRESSION on all four subgroups. Evidence: eval/baselines/fused-40.json (merged from fused-p6.json + fused-nap.json), identical 3/3 on both halves. |

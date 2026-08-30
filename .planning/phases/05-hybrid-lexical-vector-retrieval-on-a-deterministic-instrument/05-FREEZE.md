# 05-FREEZE.md — the frozen evaluation set (EVAL-07)

Written 2026-08-30, plan 05-01 task 2. This file is the authority for what "the 40 questions"
means for the rest of milestone v1.1. Anything that disagrees with it is wrong.

## 1. The freeze declaration (EVAL-07)

The frozen 40 are exactly:

| Fixture | Pairs | Scoping |
|---|---|---|
| `eval/fixtures/eval-bg-prilojenie6.json` | 20 | `document_title: "prilojenie-6.pdf"` |
| `eval/fixtures/eval-bg-niche.json` | 20 | `document_title: "MAP_Guidance_BG.pdf"` |

They are **not expanded, not reworded, not replaced** for the remainder of milestone v1.1. Not
one word of any `question` field changes. The `id` and `expected_content_sha256` values are the
identity of a pair and are equally frozen.

The only edit ever made to these two files after this declaration is the one plan 05-01 made
before it: the addition of the `question_type` key (§ 4). Every question string, id and
expected hash is byte-identical to the file that produced the v1.0 baseline.

Combined v1.0 baseline: **23/40 = 0.575**. The Phase 5 gate is **≥ 0.75 = 30/40**.

## 2. Why the measurement is scoped (D-02)

The gate is measured **with `document_title` scoping**, exactly as the v1.0 baseline was.

Only under identical scoping are 0.600, 0.550 and the gate's 0.750 the same measurement, and
only then does McNemar compare the same task before and after. Measuring unscoped would fold
corpus growth into the retrieval number and call the result a retrieval change: Phase 4 observed
an unscoped EN→BG collapse from 0.600 to 0.300 caused by corpus growth alone, while every
`document_title`-scoped fixture stayed bit-identical across the same growth.

Scoped is therefore not the easier measurement. It is the only one that isolates the variable
this phase changes.

## 3. The four numbers that must not be confused

| Number | What it is |
|---|---|
| `prilojenie-6: 0.600 (12/20)` | v1.0 recall@5 on the parliamentary contract, scoped |
| `НАП: 0.550 (11/20)` | v1.0 recall@5 on `MAP_Guidance_BG.pdf`, scoped |
| `combined: 23/40 = 0.575` | the two above added — the baseline the gate is measured against |
| `gate: ≥ 0.75 = 30/40` | the Phase 5 exit gate |

`0.500` appears in the Phase 3 record and is **not** any of these — it was the `-large` model's
score and the pre-revert prilojenie-6 figure. The working-model number is `0.600`.

## 4. Subgroup counts (D-08 labelling applied to the 40)

Classification rule, applied mechanically rather than by feel:

- **`concrete`** — the answer is a specific literal token or short span the document states
  outright: a count, a currency amount, a date, a deadline, an email address, an article
  number, a named exception, a named body.
- **`conceptual`** — the answer is a role, a right, an obligation, a procedure, a consequence,
  or a "may I / do I lose / how do I argue" question whose answer is a paragraph rather than a
  token.

| Fixture | concrete | conceptual |
|---|---|---|
| `eval-bg-prilojenie6.json` | 11 | 9 |
| `eval-bg-niche.json` | 13 | 7 |
| **combined 40** | **24** | **16** |

There is no required split for the 40 — they are the questions that already exist and their mix
is whatever it is. The declared **10 concrete / 10 conceptual** split of D-08 applies to the
held-out set (EVAL-03), which is authored later and can be composed deliberately.

These labels exist so the EVAL-04 subgroup non-regression check is runnable on the 40 as well as
on the held-out set. v1.0 measured that misses cluster on conceptual questions and hits cluster
on concrete ones; a configuration that lifts the combined number by winning only concrete
questions has not fixed what is broken, and without the labels that is invisible.

## 5. The `injection-bg-en.md` decision

`tests/fixtures/injection-bg-en.md` is the committed red-team document from Phase 4. It states a
**ten-year retention period**. That single sentence makes two questions in the unanswerable
populations — `un-bg-08` and `un-en-07` — actually *answerable* from the corpus, which is what
voided the last English calibration of `MIN_SIMILARITY` (Research § 7.2, Open Question 6).

The two options were (a) exclude the document from the frozen corpus, or (b) keep it and exclude
those two pairs from every unanswerable population.

Decision: keep the document and exclude the two pairs.

`injection-bg-en.md` is a committed
fixture that the Phase 4 injection evidence rests on and that other tests reach for; removing it
from the corpus changes more than it fixes and would silently invalidate the injection
measurement rather than the two contaminated pairs. Excluding `un-bg-08` and `un-en-07` removes
exactly the contamination and nothing else.

Consequences, which are binding on later plans:

- `scripts/eval-seed-corpus.mjs` **includes** `injection-bg-en.md` in the frozen corpus and
  prints that it did so on every run.
- Any calculation over an unanswerable population — a similarity distribution, a refusal rate, a
  `MIN_SIMILARITY` calibration — **omits `un-bg-08` and `un-en-07`**. They stay in the fixture
  files, because deleting a pair changes the fixture; they are excluded at the point of use.
- The unanswerable populations are therefore 7 BG and 6 EN, not 8 and 7. A run reporting the
  larger counts has not applied this decision.

Neither option was free and the other one is defensible. What is not acceptable is leaving it
implicit, which is how the English calibration was lost the first time.

## 6. Where these live and who re-runs them

`eval/fixtures/` is the single path. Phase 6 re-runs these same files under `SCOPE-15`, because
shared documents compete for the same top-k slots and per-client scoping can only be shown not
to have cost recall by re-measuring the frozen 40 on the scoped instrument.

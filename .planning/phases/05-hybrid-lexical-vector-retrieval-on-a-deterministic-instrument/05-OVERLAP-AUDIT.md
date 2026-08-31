# 05-OVERLAP-AUDIT.md — the lexical-overlap falsification test

**Measured:** 2026-08-31 · `npm run eval:overlap -- eval/baselines/base-40.json --json eval/baselines/overlap-40.json`
**Baseline audited:** `eval/baselines/base-40.json` (23/40, corpus fp `64a114fe7592…`)
**Normaliser:** `normalizeForLexical` **imported** from `lib/rag/text/lexical.ts`, `N = 5`, 367-term stop list `6c6e9818…`

This ran **before any retrieval code exists**, so its answer cannot be shaped by the result it would
embarrass. `05-SEARCH-SPACE.md` § 7 recorded, before the answer was known, that either outcome is
acceptable and neither may be assumed.

The audit imports the shipped normaliser rather than reimplementing it, which is what makes it a
test of the *arm* rather than of a plausible-looking proxy for it: the intersection measured below
is exactly the set of terms `websearch_to_tsquery` will be given and exactly the set that
`content_norm` will hold. `grep -cE "toLowerCase|\p{L}|slice(0,"` on the script returns **0** — not
one step of the pipeline is re-expressed.

---

## 1. The split point

**Median overlap over the 40 = `0.0000`.** That is the declared split point, fixed in code before
the run: *HIGH when a question's overlap is at or above the median, LOW below it.*

**The declared split is therefore degenerate**, and that is not a defect in the rule — it is the
headline finding arriving through the rule. When the median is zero, every question satisfies
`overlap >= median` and the LOW column is empty by arithmetic rather than by measurement:

|                | High overlap | Low overlap |
| -------------- | ------------ | ----------- |
| v1.0 hit       | 23           | 0           |
| v1.0 miss      | 17           | 0           |

By `question_type`, same split, same degeneracy:

| conceptual (n=16) | High | Low |     | concrete (n=24) | High | Low |
| ----------------- | ---- | --- | --- | --------------- | ---- | --- |
| hit               | 6    | 0   |     | hit             | 17   | 0   |
| miss              | 10   | 0   |     | miss            | 7    | 0   |

A table with an empty column answers nothing, so the script prints beside it **the one
non-degenerate cut the data admits — `overlap > 0` versus `overlap = 0`** — and labels it for what
it is. **It was chosen after seeing the data and is descriptive, not a test.** It is not a tuned
threshold either: it is the boundary between "a term-matching arm has something to match on" and
"it has nothing at all".

|                | High (overlap > 0) | Low (overlap = 0) |
| -------------- | ------------------ | ----------------- |
| v1.0 hit       | 7                  | 16                |
| v1.0 miss      | 5                  | 12                |

**28 of the 40 gate questions share not one content term with the chunk that answers them.**

---

## 2. The numbers that matter

| | value |
|---|---|
| median overlap, all 40 | **0.0000** |
| mean overlap, the 23 hits | 0.1133 |
| mean overlap, the 17 misses | 0.0951 |
| median overlap, hits | 0.0000 |
| median overlap, misses | 0.0000 |
| miss rate where overlap > 0 | 5/12 = **0.417** |
| miss rate where overlap = 0 | 12/28 = **0.429** |
| **misses with ZERO lexical purchase** | **12 of 17** |
| misses with any lexical purchase | 5 of 17 |

**Overlap does not predict hit or miss on this fixture set.** 0.417 against 0.429 is one question of
difference; at n=12 and n=28 that is nothing at all. The lexical signal is not weakly informative
here — it is *absent* for most of the set and uninformative for the rest.

### By document — and the split is almost total

| document | n | questions with overlap > 0 | mean overlap |
|---|---|---|---|
| `prilojenie-6.pdf` | 20 | **0** | **0.0000** |
| `MAP_Guidance_BG.pdf` (НАП) | 20 | 12 | 0.2111 |

**Every one of the twenty parliamentary-contract questions has exactly zero content-term overlap
with its gold chunk**, hits included. All twelve non-zero questions are in the НАП document. Whatever
the vector arm is doing on `prilojenie-6` to reach 0.600, it is not recovering shared terms, because
there are none to recover.

### By question type — the two v1.0 claims turn out to be one claim

| type | n | misses | miss rate | overlap > 0 | mean overlap |
|---|---|---|---|---|---|
| concrete | 24 | 7 | 29.2 % | 10 | 0.1606 |
| conceptual | 16 | 10 | **62.5 %** | **2** | **0.0229** |

Conceptual questions carry both the higher miss rate **and** the near-zero overlap. They are the
population that misses most and the population a term-matching arm can reach least.

### The five misses that have any lexical purchase at all

| id | overlap | rank | type | shared terms |
|---|---|---|---|---|
| `n18` | 0.7500 | — (not retrieved) | concrete | `дейно` `подав` `стран` |
| `n02` | 0.3333 | 20 | concrete | `европ` `прави` |
| `n11` | 0.2000 | 19 | conceptual | `предс` |
| `n04` | 0.1667 | 12 | concrete | `държа` |
| `n10` | 0.1667 | 18 | conceptual | `случа` |

`n18` is the one genuinely encouraging row in this document: three of its four terms are in the gold
chunk and the vector arm did not retrieve it at all, even at depth 20. That is exactly the shape
"the vector arm failed and lexical matching would catch it" describes. **It is one question.** The
other four rest on one or two truncated stems (`случа` = "случай", `държа` = "държава") that are
common enough in a tax-procedure document to match many chunks, so a term arm would surface them
with poor precision rather than pick out the gold chunk.

### The twelve misses with no lexical purchase whatsoever

`p6-01, p6-06, p6-08, p6-09, p6-11, p6-14, p6-17, p6-19, n03, n05, n15, n16`

For these, the query the lexical arm will build contains **no term that occurs in the gold chunk**.
`ts_rank_cd`, `strict_word_similarity` and `pgroonga_score` alike return nothing for a chunk they
cannot match. This is not "ranks it too low"; it is "cannot see it".

---

## 3. Robustness — the two knobs that could have explained this away

| setting | zero-overlap of all 40 | zero-overlap of the 17 misses |
|---|---|---|
| N = 4 | 26 | 11 |
| **N = 5 (shipped)** | **28** | **12** |
| N = 6 | 28 | 12 |
| raw — no stop-word filter, no truncation | 1 | 1 |

**LEX-06 cannot rescue this.** The zero-overlap population is stable across the *entire declared
truncation sweep*; a shorter prefix matches more, never less, and N = 4 recovers two questions of
forty and one miss of seventeen. Whatever 05-09's MRR sweep chooses, it is not choosing its way out
of this.

**The raw row is the important control, and it says the filter is working, not that the paraphrase
is fake.** Unfiltered and untruncated, 39 of 40 questions "overlap" their gold chunk — because every
Bulgarian sentence shares `на`, `за`, `да`, `в` and `ли` with every other. Those are precisely the
tokens the 367-term stop list removes, and removing them is the whole reason it exists: an
IDF-less lexical arm matching on `на` would rank by chunk length, which is the measured hub-chunk
failure made worse. So the correct reading of "28 of 40 at zero" is **"once function words are
removed, there is nothing left in common"** — not "the normaliser ate the evidence".

---

## 4. Reconciling the two predictions in the project record

The record contains two claims that cannot both be true. Both were written as assertions. Neither
was measured until now.

| source | claim | verdict |
|---|---|---|
| **`MILESTONES.md` § Known Gaps** | "the misses are overwhelmingly cases lexical matching would catch" | **CONTRADICTED** |
| **`PROJECT.md`** + the v1.0 error analysis | the misses cluster on **conceptual** questions, where wording differs most and term matching has least to offer | **SUPPORTED** |

**The data supports `PROJECT.md`.**

`MILESTONES.md` is contradicted directly and by its own strongest word: not only are the misses not
*overwhelmingly* catchable by lexical matching, **12 of the 17 have no term in common with their
answer at all**, and the remaining five carry a median of one shared stem. The claim was never
measured; it was an inference from Phase 3's finding that *lexical overlap predicts retrieval
success*, and that finding was about questions the user phrased naturally, not about the 40
deliberately paraphrased fixtures the gate is scored on. Both statements are true at once — lexical
overlap does predict success **when it is present**, and on this fixture set it is almost never
present.

`PROJECT.md` is supported twice over: the conceptual subgroup carries the higher miss rate (62.5 %
against 29.2 %) and the lower overlap (mean 0.0229 against 0.1606). The two v1.0 observations that
looked like separate findings — "misses cluster on conceptual" and "lexical overlap predicts
success" — are the same finding seen from two sides.

---

## 5. Verdict

**The lexical arm is poorly aimed, and the milestone's premise is wrong for these questions.**

The misses concentrate in the LOW-overlap cell: 12 of the 17 gold chunks do not share the question's
terms at all, so no term-matching arm can find them. Saying this **now**, at step 2, is what this
audit exists for; saying it at step 5 would cost the phase a migration, three tuning plans and a
gate run.

**The phase still proceeds.** `05-SEARCH-SPACE.md` § 7 anticipated this outcome and did not make it
a stopping condition, and there are three reasons it remains worth building:

1. **The complementarity ceiling is real even when the arm is poorly aimed.** `n18` is retrieved by
   nothing today and shares three of its four terms with its answer. RRF exists to let one arm cover
   the other's blind spot, and this is one.
2. **The reranker ceiling is 0.325**, and FUSE-08 / D-12 operates on candidates the vector arm
   already returns, so it is untouched by this finding.
3. **`gate: fail — accept` is a declared legitimate close** (`05-SEARCH-SPACE.md` § 8.2), with the
   Phase 3 precedent behind it. A measured, explained failure is a phase outcome, not a phase defect.

**But the expectation is now set, and the gate will be read against it.** Two consequences that must
travel forward rather than be rediscovered at 05-13:

- **The arithmetic ceiling on the lexical arm alone.** The gate needs **+7** (23/40 → 30/40). Only
  **5** of the 17 misses have any lexical purchase at all. **Even a lexical arm that perfectly
  retrieved every one of them reaches 28/40 = 0.700 and does not pass.** The lexical arm cannot
  close this gate by itself, and that is arithmetic, not pessimism.
- **RRF cannot promote a chunk the lexical arm never ranks.** `fused = Σ 1/(k + rank)`: a gold chunk
  matched by only one arm scores strictly below a chunk matched by both. For the 12 zero-overlap
  misses, fusion is at best neutral and can be actively harmful, because it will promote chunks that
  *do* share the question's function-word-free terms above the gold chunk the vector arm had
  correctly ranked at 6–11. **`c` (hit → miss) is the number to watch in 05-13, not `b`.** The
  subgroup non-regression clause exists for exactly this, and on these numbers it is more likely to
  fire than the gate is to pass.

**What would have made this verdict wrong, stated so it is falsifiable:** if the misses had carried
the *high* overlap and the hits the low, or if the zero-overlap population had dissolved at N = 4,
or if the raw control had also read zero (which would have meant the fixtures share no words at all
with the corpus and the audit was measuring a bug). None of the three happened.

---

## 6. What this audit does NOT say

- **It does not say the corpus lacks lexical structure.** It measures question↔gold-chunk overlap on
  40 deliberately paraphrased questions. The anti-leakage rule that produced those questions is the
  direct cause of the number, and that rule was correct: a fixture that reused the document's wording
  would measure string matching.
- **It does not describe production.** Phase 3 recorded the still-open question of whether real
  accountants phrase questions lexically (the user's own browser test hit 0.6341 reusing `срок` and
  `договор` verbatim) or semantically like these fixtures. **If real users phrase lexically, a
  lexical arm helps them and this audit says nothing against it** — it says the *gate* cannot see
  that benefit. That tension is now measured on one side and still unmeasured on the other, and it
  is the single most decision-relevant unknown left in the milestone.
- **It does not pre-empt LEX-03 / LEX-04.** Whether the arm matches anything at all, and whether
  `ts_rank_cd` ever returns a non-zero score on this corpus, is still 05-09's positive control to
  run. This audit predicts what the arm will be *able* to reach; it does not prove the arm works.

---

## 7. The per-question table, sorted by overlap

`|Q|` is the number of distinct normalised terms the question yields; `shared` is how many of them
occur in the gold chunk. `rank` is the gold chunk's position in the 20-deep retrieved list, `—` when
it was not retrieved at all.

| id | overlap | hit | rank | type | \|Q\| | shared | shared terms | document |
|---|---|---|---|---|---|---|---|---|
| `n18` | 0.7500 | ✖ | — | concrete | 4 | 3 | `дейно` `подав` `стран` | НАП |
| `n08` | 0.6667 | ✓ | 4 | concrete | 3 | 2 | `обича` `стран` | НАП |
| `n07` | 0.5000 | ✓ | 2 | concrete | 2 | 1 | `подад` | НАП |
| `n12` | 0.5000 | ✓ | 1 | concrete | 4 | 2 | `изход` `прием` | НАП |
| `n02` | 0.3333 | ✖ | 20 | concrete | 6 | 2 | `европ` `прави` | НАП |
| `n13` | 0.2857 | ✓ | 2 | concrete | 7 | 2 | `дейст` `центр` | НАП |
| `n14` | 0.2857 | ✓ | 1 | concrete | 7 | 2 | `догов` `прила` | НАП |
| `n09` | 0.2000 | ✓ | 2 | concrete | 5 | 1 | `случа` | НАП |
| `n11` | 0.2000 | ✖ | 19 | conceptual | 5 | 1 | `предс` | НАП |
| `n04` | 0.1667 | ✖ | 12 | concrete | 6 | 1 | `държа` | НАП |
| `n10` | 0.1667 | ✖ | 18 | conceptual | 6 | 1 | `случа` | НАП |
| `n20` | 0.1667 | ✓ | 5 | concrete | 6 | 1 | `започ` | НАП |
| `n01` | 0.0000 | ✓ | 1 | concrete | 5 | 0 | — | НАП |
| `n03` | 0.0000 | ✖ | 19 | conceptual | 4 | 0 | — | НАП |
| `n05` | 0.0000 | ✖ | — | conceptual | 6 | 0 | — | НАП |
| `n06` | 0.0000 | ✓ | 2 | conceptual | 5 | 0 | — | НАП |
| `n15` | 0.0000 | ✖ | 9 | conceptual | 5 | 0 | — | НАП |
| `n16` | 0.0000 | ✖ | 19 | conceptual | 5 | 0 | — | НАП |
| `n17` | 0.0000 | ✓ | 2 | concrete | 6 | 0 | — | НАП |
| `n19` | 0.0000 | ✓ | 1 | concrete | 4 | 0 | — | НАП |
| `p6-01` | 0.0000 | ✖ | 6 | concrete | 3 | 0 | — | prilojenie-6 |
| `p6-02` | 0.0000 | ✓ | 3 | concrete | 3 | 0 | — | prilojenie-6 |
| `p6-03` | 0.0000 | ✓ | 1 | concrete | 4 | 0 | — | prilojenie-6 |
| `p6-04` | 0.0000 | ✓ | 3 | conceptual | 3 | 0 | — | prilojenie-6 |
| `p6-05` | 0.0000 | ✓ | 1 | conceptual | 7 | 0 | — | prilojenie-6 |
| `p6-06` | 0.0000 | ✖ | 9 | concrete | 4 | 0 | — | prilojenie-6 |
| `p6-07` | 0.0000 | ✓ | 1 | concrete | 4 | 0 | — | prilojenie-6 |
| `p6-08` | 0.0000 | ✖ | 7 | conceptual | 3 | 0 | — | prilojenie-6 |
| `p6-09` | 0.0000 | ✖ | — | conceptual | 4 | 0 | — | prilojenie-6 |
| `p6-10` | 0.0000 | ✓ | 1 | conceptual | 5 | 0 | — | prilojenie-6 |
| `p6-11` | 0.0000 | ✖ | — | concrete | 5 | 0 | — | prilojenie-6 |
| `p6-12` | 0.0000 | ✓ | 5 | concrete | 6 | 0 | — | prilojenie-6 |
| `p6-13` | 0.0000 | ✓ | 2 | concrete | 4 | 0 | — | prilojenie-6 |
| `p6-14` | 0.0000 | ✖ | 11 | conceptual | 5 | 0 | — | prilojenie-6 |
| `p6-15` | 0.0000 | ✓ | 3 | concrete | 5 | 0 | — | prilojenie-6 |
| `p6-16` | 0.0000 | ✓ | 3 | conceptual | 4 | 0 | — | prilojenie-6 |
| `p6-17` | 0.0000 | ✖ | 6 | conceptual | 5 | 0 | — | prilojenie-6 |
| `p6-18` | 0.0000 | ✓ | 5 | conceptual | 5 | 0 | — | prilojenie-6 |
| `p6-19` | 0.0000 | ✖ | 19 | concrete | 3 | 0 | — | prilojenie-6 |
| `p6-20` | 0.0000 | ✓ | 2 | concrete | 4 | 0 | — | prilojenie-6 |

### Two worked examples, so the zeros are readable rather than merely counted

**`p6-03` — a hit at rank 1 with zero lexical overlap.** Question: *„има ли таван на сумата, която
ще получим общо?"* → terms `таван сумат получ общо`. The gold chunk (#7) says *„максималната
стойност на договора"*. Same meaning, no shared term. The vector arm found it at rank 1; a lexical
arm would not have found it at all.

**`p6-05` — a hit at rank 1 with zero lexical overlap.** Question: *„ако парите вече трябва да идват
другаде, до кога да съобщим…"* → terms `парит идват друга съобщ става напра навре`. The gold chunk
(#11) says *„Изпълнителят е длъжен да уведомява писмено Възложителя за всички последващи промени…"*
— `уведомява`, not `съобщим`; a bank account, not `парите`.

**These two are hits.** The audit's finding is not that the corpus is unmatchable — it is that on
these questions the vector arm is doing all the work, and there is no lexical signal underneath it
for a second arm to add.

# 05-LEXICAL-ARM.md — the lexical arm, measured alone

**Measured:** 2026-09-01 · `npm run eval:lexical -- --positive-control` and `npm run eval:lexical -- --sweep`
**Corpus:** eval tenant `…0000e7`, 4 documents / 138 chunks, fingerprint `4cc812b164cc…`
**Vector baseline read against:** `eval/baselines/base-40.json` — 23/40 = 0.575, fingerprint `64a114fe…`
**Committed results:** `eval/baselines/lexical-control.json`, `eval/baselines/lexical-sweep.json`

All of this ran **before any fusion function exists**. That ordering is the whole point: an arm
that matches nothing coalesces to zero under reciprocal-rank fusion and produces a ranking
byte-identical to pure vector search, scoring exactly the baseline and reading from the outside
as "hybrid did not help". Once fusion exists there is no run that separates the two cases.

---

## 0. The five facts plans 05-10 and 05-13 read

1. **COMPLEMENTARITY CEILING = 0.625 (25/40). It does NOT clear the 0.75 gate.**
2. **Winning mechanism: `ts_rank_cd`.** Not a noise tie — it beats the trigram arm by roughly
   forty-fold on MRR and the third arm was dropped by its own positive control.
3. **Winning truncation length: N = 6**, chosen by the declared MRR sweep. **The margin is one
   question wide and must not be read as a finding.**
4. **The third arm is gone.** It failed LEX-04 at N = 5 and N = 6; its extension and index have
   been dropped from the hosted project, which reconciles 05-04's probe drift.
5. **Zero-row questions at the winning configuration: 9 of 40.** The arm returns no rows at all
   for nine questions, and it scores **zero on all twenty `prilojenie-6` questions** at any depth.

**`m` is still 0 of 5.** Nothing here was scored as a `recall@5` gate measurement — the unit `m`
counts is a *fused* retrieval configuration, and none exists. `eval/baselines/gate-runs.md` has
zero data rows and was not touched.

---

## 1. LEX-04 — the positive control

A query copied verbatim out of a chunk must retrieve that chunk at **rank 1** with a score
**strictly greater than zero**, unscoped by document, against all 138 chunks. Both halves matter:
the rank catches an arm that ranks wrongly, the non-zero score catches the silent-zero modes
(a tsvector that has lost its positional information; a bigram score that returns 0 because the
plan fell back to a sequential scan).

Five chunks, selected with the fixed seed **20260901** — the shortest, the longest, and three
drawn by a seeded Fisher–Yates over a content-hash-ordered pool, restricted to the two documents
the frozen fixtures name. Selection: `nap#14`, `nap#10`, `p6#28`, `nap#16`, `nap#20`.

### The correction the control needed, measured rather than assumed

The plan specifies the **first** ~40 words of a chunk as the query. The chunker carries a
deliberate overlap between adjacent chunks, so a chunk's **opening** words are verbatim its
predecessor's **closing** words. Measured: `MAP_Guidance_BG.pdf` #38 opens with
*"10.6 Форма и съдържание на искането … се подава в писмена форма."*, which is character-for-character
the tail of #37 — and the first-40-words control put **#37 at rank 1 at every truncation length**,
for two mechanisms. That is the arm behaving correctly on an ill-posed question, not a defect.

The query is therefore taken from the **middle** of the chunk. The assertion stays at rank 1
exactly as LEX-04 states it, instead of being relaxed to `rank <= 3`.

### The matrix — 30 surviving rows, every one PASS

| mechanism | N | chunk | rows | rank | score | verdict |
|---|---|---|---|---|---|---|
| tsrank | 4 | nap#14 | 60 | 1 | 0.451816 | PASS |
| tsrank | 4 | nap#10 | 60 | 1 | 0.509663 | PASS |
| tsrank | 4 | p6#28 | 60 | 1 | 0.473834 | PASS |
| tsrank | 4 | nap#16 | 60 | 1 | 0.484093 | PASS |
| tsrank | 4 | nap#20 | 60 | 1 | 0.391948 | PASS |
| trgm | 4 | nap#14 | 1 | 1 | 1.000000 | PASS |
| trgm | 4 | nap#10 | 1 | 1 | 1.000000 | PASS |
| trgm | 4 | p6#28 | 1 | 1 | 1.000000 | PASS |
| trgm | 4 | nap#16 | 2 | 1 | 1.000000 | PASS |
| trgm | 4 | nap#20 | 1 | 1 | 1.000000 | PASS |
| tsrank | 5 | nap#14 | 60 | 1 | 0.451816 | PASS |
| tsrank | 5 | nap#10 | 60 | 1 | 0.504287 | PASS |
| tsrank | 5 | p6#28 | 60 | 1 | 0.446957 | PASS |
| tsrank | 5 | nap#16 | 60 | 1 | 0.465148 | PASS |
| tsrank | 5 | nap#20 | 60 | 1 | 0.383316 | PASS |
| trgm | 5 | nap#14 | 1 | 1 | 1.000000 | PASS |
| trgm | 5 | nap#10 | 1 | 1 | 1.000000 | PASS |
| trgm | 5 | p6#28 | 1 | 1 | 1.000000 | PASS |
| trgm | 5 | nap#16 | 1 | 1 | 1.000000 | PASS |
| trgm | 5 | nap#20 | 1 | 1 | 1.000000 | PASS |
| tsrank | 6 | nap#14 | 60 | 1 | 0.451816 | PASS |
| tsrank | 6 | nap#10 | 60 | 1 | 0.504287 | PASS |
| tsrank | 6 | p6#28 | 60 | 1 | 0.446957 | PASS |
| tsrank | 6 | nap#16 | 60 | 1 | 0.465148 | PASS |
| tsrank | 6 | nap#20 | 60 | 1 | 0.374434 | PASS |
| trgm | 6 | nap#14 | 1 | 1 | 1.000000 | PASS |
| trgm | 6 | nap#10 | 1 | 1 | 1.000000 | PASS |
| trgm | 6 | p6#28 | 1 | 1 | 1.000000 | PASS |
| trgm | 6 | nap#16 | 1 | 1 | 1.000000 | PASS |
| trgm | 6 | nap#20 | 1 | 1 | 1.000000 | PASS |

**`ts_rank_cd` returns a non-zero value on this corpus.** As of 05-07 that sentence could not be
written; it can now, and this table is what licenses it.

### The dropped mechanism's rows, kept in full

The third arm was attempted because probe P5 measured that it bigram-splits Cyrillic. It is
time-boxed to one session and dropped the moment its positive control fails, and it failed:

| mechanism | N | chunk | rank | score | rank 1 went to | verdict |
|---|---|---|---|---|---|---|
| (third arm) | 4 | nap#14, nap#10, p6#28, nap#16, nap#20 | 1 | 39 / 55 / 65 / 48 / 37 | itself | PASS ×5 |
| (third arm) | 5 | nap#14, nap#10, nap#16, nap#20 | 1 | 39 / 51 / 42 / 31 | itself | PASS ×4 |
| **(third arm)** | **5** | **p6#28** | **2** | **61** | **p6#13, also 61** | **FAIL** |

It ties. `p6#28`'s own verbatim text scores **exactly 61**, and so does the unrelated `p6#13`,
which then wins on the declared `document_id, chunk_index` tiebreak. A bigram matcher over
Cyrillic generates matches across word boundaries, its score is an occurrence count with no
length normalisation and no inverse-document weighting, and the result is that a chunk cannot
reliably out-score its neighbours on its own content. That is precisely what LEX-04 exists to
catch, and it caught it. The run stopped at N = 5; N = 6 was never reached, which is the
time-box working.

**The extension and its index were then dropped from the hosted project.** That closes the
schema-drift item 05-04's probe run opened and 05-07 deliberately left to this plan:
`pg_extension` now holds `pg_trgm 1.6` and `vector 0.8.2` and nothing else, and `chunks` carries
exactly the seven indexes `supabase/migrations/` declares. Hosted schema and migrations agree.

**Negative control, observed.** With the time-box temporarily disabled the same two failures were
left inside the surviving matrix and `npm run eval:lexical -- --positive-control` exited **1**,
naming both. Restored, the real run exits **0** on 30 rows.

---

## 2. LEX-06 — the sweep

Every value of N re-normalises the whole corpus through the shipped backfill
(`npm run lexical:backfill -- --all --n <N>`), because a query normalised at one length against a
column written at another matches *sporadically* and therefore looks like it works. The corpus
fingerprint cannot catch a forgotten re-run — `nNormed`'s count does not move, only its content —
so `scripts/eval-lexical.mjs` re-reads three real chunks and recomputes `lexicalContent(content, n)`
in Node before **every** measurement.

**The selection is made on MRR, with recall@10 as the tiebreak. Never on recall@5**, which is
reserved for gating (D-11).

| mechanism | N | bitmask | MRR | recall@10 | zero-row questions |
|---|---|---|---|---|---|
| tsrank | 4 | 33 | 0.1114 | 0.2250 | 6 |
| tsrank | 4 | 34 | 0.0960 | 0.2250 | 6 |
| trgm | 4 | — | 0.0021 | 0.0000 | 38 |
| tsrank | 5 | 33 | 0.1113 | 0.2250 | 7 |
| tsrank | 5 | 34 | 0.1072 | 0.2250 | 7 |
| trgm | 5 | — | 0.0031 | 0.0250 | 39 |
| **tsrank** | **6** | **33** | **0.1495** | **0.2250** | **9** |
| tsrank | 6 | 34 | 0.1495 | 0.2250 | 9 |
| trgm | 6 | — | 0.0036 | 0.0250 | 39 |

`recall@5` is present in `eval/baselines/lexical-sweep.json` — the ceiling below cannot be stated
without it — and is deliberately absent from this table.

---

## 3. LEX-05 — the mechanism decision

**`ts_rank_cd` wins, and this is NOT a noise tie.** MRR 0.1495 against 0.0036; recall@10 0.2250
against 0.0250; nine zero-row questions against thirty-nine. A forty-fold difference on the
declared criterion at n=40 is a decision, not a coin toss.

**The trigram arm is measured as near-dead on real questions, and it is worth saying why rather
than just that.** It passes the positive control at similarity **1.000** — a verbatim extract of a
chunk is trivially a strict-word-similar extent of that chunk — and then returns **no rows at all
for 39 of the 40 fixture questions** at the documented default threshold of 0.5. The reason is
structural: `strict_word_similarity` compares the whole query against the best extent of the
chunk, so a six-term paraphrase against an ~1100-character chunk cannot clear 0.5 however well
aimed it is. The threshold is not a knob this phase may turn — `05-SEARCH-SPACE.md` fixes by
omission anything it does not list, and it does not list it. **This is the clean illustration of
why LEX-04 is a real gate and not a formality: a mechanism can pass the control perfectly and
still be useless, and only a measurement on real questions separates the two.**

**The bitmask is a genuine noise tie, and at the winning N it is not even that.** At N = 6 the
`1|32` and `2|32` rankings are **byte-identical on all 40 questions** — same MRR to four places,
same recall at every cutoff, same per-question ranks. At N = 5 they differ on exactly one
question (`n13`, rank 2 against rank 3). The precedent for a noise tie is explicit — Phase 3's
`-small` / `-large` decision concluded that when differences are noise the cheaper and simpler
option wins — so **bitmask 33** ships: it is `ts_rank_cd`'s own documented "divide by
1 + log(document length)" and it is the value the plan names first. Bitmask 0 was never
reachable; it is forbidden by `05-SEARCH-SPACE.md` for feeding the measured hub-chunk problem.

---

## 4. LEX-06 — the truncation length, and the disagreement it creates

**N = 6 ships**, because the rule declared before the data says MRR decides and MRR says 6.

**The margin is one question wide. It is noise, and this document says so rather than dressing it
as a finding.** `recall@10` is **identical (0.2250) at all three values**, so the declared
tiebreak carries no information at all, and the whole MRR difference decomposes into six question
movements:

| question | N=4 | N=5 | N=6 | Δ(1/rank), N6 − N5 |
|---|---|---|---|---|
| `n08` | 9 | 9 | **1** | **+0.889** |
| `n14` | 5 | 2 | 1 | +0.500 |
| `n18` | 1 | 2 | 1 | +0.500 |
| `n10` | 24 | 22 | 14 | +0.071 |
| `n09` | 25 | 24 | 15 | +0.067 |
| `n12` | 1 | 1 | 2 | −0.500 |
| | | | **sum +1.527 → ΔMRR +0.0382** | |

**One question — `n08` moving from rank 9 to rank 1 — is 58 % of the entire difference**, and
three of the remaining five are rank-1-against-rank-2 swaps. And the number this phase actually
turns on is unmoved: the **COMPLEMENTARITY CEILING is 0.625 at N = 4, at N = 5 and at N = 6, and
at both bitmasks** — nine configurations, one ceiling, the same two lexical-only wins in every
one of them. `05-OVERLAP-AUDIT.md` § 3 predicted exactly this ("LEX-06 cannot rescue this") from
the zero-overlap population's stability across the same sweep, and the retrieval measurement now
says the same thing about the ceiling.

### The disagreement with the morphology table, stated rather than smoothed

`tests/lexical.test.mjs` measures the opposite ordering. On the committed inflection table
**N = 4 collapses all four groups, N = 5 splits `данък` two ways, and N = 6 splits it three
ways** — the definite singular `данъка` breaks off as well, so on morphology 6 is the *worst* of
the three. 05-05 recorded that and said explicitly that it is evidence about Bulgarian morphology
rather than about retrieval, and that it would not pre-empt this sweep. It did not: retrieval MRR
chose the value the inflection table likes least.

**Both measurements stand and neither is softened.** The test was updated to the shipped value
and kept — including the assertion the shipped value now sits on the wrong side of. Overriding a
rule declared before the data because its winner is only one question ahead would substitute a
post-hoc criterion for a pre-declared one, which is the move `05-SEARCH-SPACE.md` exists to
prevent; the honest close is to follow the rule and label the margin.

**Cost of the change, recorded because it was paid:** `LEXICAL_TRUNCATION_N` 5 → 6, both tenants
re-backfilled (138/138 eval, 144/144 default), and the config stamp's `lexicalTruncationN` moves
in every future results file. The **corpus fingerprint does not move** — it stayed `4cc812b164cc…`
across the change, which is the obligation 05-07 handed over demonstrated live rather than
described. Retrieval is unaffected: the HARN-01 identity key against `eval/baselines/base-p6.json`
shows **0 differences on 20/20 questions**, and `recall@5` reproduces at **0.600, MRR 0.337**.

---

## 5. LEX-03 — the standalone measurement and the complementarity ceiling

### The arm alone, at `tsrank` / N = 6 / bitmask 33

| | @1 | @5 | @10 | @20 | @60 (arm depth) | MRR | MRR@20 |
|---|---|---|---|---|---|---|---|
| **lexical arm (40)** | 0.100 | 0.200 | 0.225 | 0.275 | **0.300** | 0.1425 | 0.1495 |
| vector arm (40), for reference | 0.200 | 0.575 | 0.700 | 0.900 | — | 0.342 | 0.372 |

Subgroups: **concrete** n=24, 8 hits, recall@5 **0.333**. **conceptual** n=16, **0 hits, recall@5
0.000**, recall@10 0.0625 (one question, `n11`, at rank 7). The arm is effectively blind to the
conceptual population — which is the population that misses most.

Per document: **`prilojenie-6` scores 0.000 at every cutoff, on all twenty questions, at the full
arm depth of 60.** Not one gold chunk is anywhere in the lexical list. Every hit the arm produces
is on the НАП document.

### The ceiling

```
lexical-arm recall@5        0.200   (8/40)
vector-arm  recall@5        0.575   (23/40)   = the committed baseline, and it agrees exactly
COMPLEMENTARITY CEILING     0.625   (25/40)
```

**NO FUSION CAN EXCEED THE CEILING.** Reciprocal-rank fusion reorders candidates; it cannot invent
one. A gold chunk in neither arm's top 5 has nothing in the fused list to displace anything with.
**0.625 is below the 0.75 gate**, so no amount of RRF tuning reaches it, and **D-12 (the reranker)
or D-13 (the honest close) applies immediately** — before the step-4 tuning loop rather than after
it. That is worth the whole plan: it saves the tuning loop from being run against an arithmetic
impossibility.

The gate needs 30/40. The two arms between them can supply 25. **Five questions short, and the
shortfall is arithmetic.**

| | count | ids |
|---|---|---|
| **lexical-only wins** | 2 | `n02`, `n18` |
| **vector-only wins** | 17 | `p6-02`, `p6-03`, `p6-04`, `p6-05`, `p6-07`, `p6-10`, `p6-12`, `p6-13`, `p6-15`, `p6-16`, `p6-18`, `p6-20`, `n01`, `n06`, `n09`, `n17`, `n19` |
| both arms | 6 | `n07`, `n08`, `n12`, `n13`, `n14`, `n20` |
| neither arm | 15 | `p6-01`, `p6-06`, `p6-08`, `p6-09`, `p6-11`, `p6-14`, `p6-17`, `p6-19`, `n03`, `n04`, `n05`, `n10`, `n11`, `n15`, `n16` |

### The honest caveat about depth

The arm is measured within its **declared arm depth** of 60, which `05-SEARCH-SPACE.md` fixes. A
gold chunk at lexical rank 61 therefore reads above as "absent from the lexical arm". That is the
right definition for this purpose — it is exactly what fusion will see — but it is **not** the
same claim as "the lexical arm cannot find it at all". At the full **arm depth** the arm reaches
0.300 against 0.275 at depth 20, so widening the depth would move `recallAtDepth` and would move
the ceiling by nothing, because the ceiling is a top-5 statistic.

### The hub warning for 05-10

The lexical arm's own hub histogram is `MAP_Guidance_BG.pdf` **#17 ×5, #19 ×5**, #1 ×4, #32 ×4,
#21 ×4. The vector arm's top hubs on the same corpus are #35, #27 and **#19**, each ×7. **`#19` is
a hub in both arms**, so reciprocal-rank fusion will compound it rather than average it away. An
IDF-less lexical arm can make the measured hub-chunk failure worse, which is why the
length-normalisation bitmask is in the space and bitmask 0 is out of it.

---

## 6. Does this agree with `05-OVERLAP-AUDIT.md`? Yes — and it is slightly worse.

The audit ran at step 2, before any retrieval code existed, and returned the verdict *"the lexical
arm is poorly aimed, and the milestone's premise is wrong for these questions."* It predicted:

| audit prediction (step 2) | measurement (step 3) | agree? |
|---|---|---|
| every one of the 20 `prilojenie-6` questions has zero overlap with its gold chunk | the arm scores **0.000 on all 20**, at depth 60 | **yes, exactly** |
| conceptual questions carry near-zero overlap (mean 0.0229) | conceptual recall@5 **0.000**, 0 of 16 | **yes** |
| only 5 of the 17 misses have any lexical purchase | **2** of them reach the lexical top 5 (`n02`, `n18`); the other three land at ranks 7, 14 and 29 | **yes, and the audit was the optimistic bound** |
| `n18` is "the one genuinely encouraging row" — three of four terms shared, retrieved by nothing | lexical **rank 1**; vector arm does not retrieve it at all, at any depth | **yes, by name** |
| a perfect lexical arm alone reaches 28/40 = 0.700 and does not pass | the real arm reaches 8/40 alone; **the two arms together reach 25/40 = 0.625** | **yes** |
| LEX-06 cannot rescue this — the zero-overlap population is stable across N ∈ {4,5,6} | the **ceiling is 0.625 at every N and every bitmask** | **yes** |

**There is no disagreement to report.** The audit predicted the shape and the two named questions,
and the measurement produced the shape and the same two questions. Where they differ, the audit
was the *upper* bound and reality came in under it: 2 recovered rather than 5.

`MILESTONES.md` § Known Gaps — "the misses are overwhelmingly cases lexical matching would catch" —
was contradicted by the audit and is now contradicted a second time by a working arm. It stays
contradicted. `PROJECT.md`'s conceptual-clustering account stays supported, now with a
lexical-arm conceptual recall@5 of exactly zero behind it.

---

## 7. What this document does NOT say

- **It does not say the lexical arm is worthless.** It finds two questions the vector arm cannot
  (`n02` at vector rank 20, `n18` at no rank at all), and `n18` is retrieved by nothing else in
  this system. That is real complementarity; it is just two questions wide.
- **It does not say fusion should be skipped.** FUSE-01…04 build the fused function and it is
  still worth building — the ceiling says fusion cannot reach 0.75 *alone*, not that it does
  nothing. What it does say is that the step-4 tuning loop must not be run in the expectation
  that it will find the gate.
- **It does not describe production.** These 40 questions were deliberately paraphrased to avoid
  reusing the document's wording. If real accountants phrase questions lexically — and the user's
  own browser test did, reusing `срок` and `договор` verbatim — the arm helps them and nothing here
  argues against it. It says the *gate* cannot see that benefit. That tension is now measured on
  one side and still unmeasured on the other.
- **It does not close FUSE-09.** No fused configuration has been scored. `m = 0 of 5`.

## 8. The warning 05-13 must not lose

**Watch `c`, not `b`.** Reciprocal-rank fusion cannot promote a chunk the lexical arm never ranks —
and for `prilojenie-6` that is *every* question. But it can **demote** one the vector arm had
correctly placed, by lifting a chunk that does share the question's terms above the gold chunk.
The 17 vector-only wins are the population at risk, twelve of them on the document where the
lexical arm contributes literally nothing but noise, and the subgroup non-regression clause is
more likely to fire than the gate is to pass.

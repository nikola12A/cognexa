# 05-BASELINE.md — the v1.0 baseline, re-measured on the new instrument (HARN-07)

**Measured:** 2026-08-31
**Commit at measurement:** the tree at `944e5c4` plus this plan's `--tenant` seam and `eval:merge`
**Corpus fingerprint:** `64a114fe759214942854e5ac53dc923ec948d5225d828cd95f2447bb005a80b3`
**Tenant:** `00000000-0000-0000-0000-0000000000e7` (`EVAL_TENANT_ID`)

This is the ROADMAP's step-2 gate. Nothing under `lib/rag/retrieve/`, `lib/rag/store/` or
`supabase/migrations/` changes until it is read and approved. Every later number in this phase is
read against this file.

**The criterion was never "0.600 again". It was the same individual questions failing.** Both are
true. The headline is:

> **The re-baseline reproduces v1.0 exactly — 0.600 on `prilojenie-6`, 0.550 on the НАП document,
> 23/40 = 0.575 combined — and the miss-set is IDENTICAL on both fixtures. The symmetric difference
> is empty. There is no divergence to attribute.**

---

## 0. What was run, in order

Every artefact below is a command that can be re-run. Nothing was hand-edited.

```
npm run eval:seed
npm run eval:freeze -- eval/fixtures/eval-bg-prilojenie6.json eval/fixtures/eval-bg-niche.json
npm run eval:retrieval -- eval/fixtures/eval-bg-prilojenie6.json --tenant eval \
    --frozen eval/cache/query-embeddings.json --write-fingerprint \
    --repeat 3 --assert-identical --json eval/baselines/base-p6.json
npm run eval:retrieval -- eval/fixtures/eval-bg-niche.json --tenant eval \
    --frozen eval/cache/query-embeddings.json --write-fingerprint \
    --repeat 3 --assert-identical --json eval/baselines/base-nap.json
npm run eval:retrieval -- eval/fixtures/eval-bg-prilojenie6.json --tenant eval \
    --json eval/baselines/base-live-vectors-p6.json
npm run eval:compare  -- eval/baselines/base-live-vectors-p6.json eval/baselines/base-p6.json
npm run eval:merge    -- eval/baselines/base-p6.json eval/baselines/base-nap.json \
    --json eval/baselines/base-40.json
```

### 0.1 `npm run eval:seed` — the rebuild, verbatim

```
  tenant    00000000-0000-0000-0000-0000000000e7  (EVAL_TENANT_ID — every write below lands here)
  ui tenant 00000000-0000-0000-0000-000000000001  (DEFAULT_TENANT_ID — deliberately untouched)
  tenants   row present: "Eval Tenant"
  05-FREEZE injection-bg-en.md is INCLUDED — un-bg-08 and un-en-07 must be excluded at the point of use

  wipe      injection-bg-en.md
  wipe      p516.pdf
  wipe      MAP_Guidance_BG.pdf
  wipe      prilojenie-6.pdf
  wipe      removed 4 document(s)

  seed      prilojenie-6.pdf     pages 15 · chars 43444 · chunks 55 · embedded 55 · language bg
  seed      MAP_Guidance_BG.pdf  pages 18 · chars 34288 · chunks 42 · embedded 42 · language bg
  seed      p516.pdf             pages 15 · chars 72127 · chunks 35 · embedded 35 · language en
  seed      injection-bg-en.md   pages -  · chars  4766 · chunks  6 · embedded  6 · language bg

  SEEDED 4 documents, 138 chunks, 138 embedded

  NOTE  This rebuild produced NEW chunk uuids and NEW vectors. It is a
        re-baseline event, not a restoration to bit-identity. Any number
        measured before this run is comparable only through content_hash.
```

The per-document chunk counts — **55 / 42 / 35 / 6** — reproduce the v1.0 record exactly, and the
character counts reproduce it exactly. The extraction and chunking halves of the pipeline are
therefore byte-reproducible from git; only the vectors and the row uuids are new.

### 0.2 `npm run eval:freeze` — a no-op, and that is a finding

```
  questions  40 distinct, 40 already cached, 0 to embed
  wrote eval/cache/query-embeddings.json — 40 entries, 1536 dims each
```

`git diff -- eval/cache/query-embeddings.json` is **empty** after the re-freeze. The plan says
"freeze the 40 query vectors against the rebuilt corpus"; the measured answer is that the query
side has no dependence on the corpus at all — the cache key is the normalised question text plus
the model and dimensions, so a corpus rebuild cannot invalidate it. Re-freezing after a rebuild is
free and is the right reflex, but it is a confirmation, not a re-measurement.

### 0.3 The two decisions `deferred-items.md` parked here

Both were parked by 05-01 and 05-02 for this plan. Both are answered, and neither answer is silent.

**(a) The corpus stays at FOUR documents, against v1.0's six.** `Terms of Service Template
(PDF).pdf` (5 chunks) and `headings-bg.docx` (1 chunk) stay out. Reason: the frozen 40 are
`document_title`-scoped (D-02), so a chunk outside the scoped document cannot enter their candidate
lists at any depth, and the measurement below proves it — every rank reproduces on a 138-chunk
corpus that was taken on a 143/144-chunk one. The bytes remain preserved at
`eval/corpus/not-declared/terms-of-service-template.pdf`, so this is a one-line change to `CORPUS`
if a later plan needs them.

**(b) The unscoped fixtures are NOT re-run here.** `eval-crosslingual-bg-en.json`,
`eval-crosslingual-en-bg.json`, `eval-unanswerable-bg.json` and `eval-unanswerable-en.json` are
untouched by this plan and carry no baseline in `eval/baselines/`. Reason: `eval-crosslingual-bg-en`
targets the Terms-of-Service template, which decision (a) leaves out of the corpus, so its preflight
would correctly refuse; and Phase 4 measured that **every** unscoped figure moves with corpus size
(EN→BG 0.600→0.300, EN→EN 0.750→0.500) and recorded the rule that no unscoped recall figure may be
carried across a corpus change. Re-running them here would produce four numbers that are comparable
to nothing. The unanswerable fixtures are the negative population REFUSE-04 needs, and **05-12 owns
them** — it is the plan that has a reason to read them.

---

## Q1. Which pair ids missed in v1.0, and which miss now?

**The criterion is the same individual questions failing, not the same aggregate.**

### `prilojenie-6` — 8 misses, both times

| | ids |
|---|---|
| v1.0 misses (`eval/baselines/v1.0/p4-eval-bg-prilojenie6.json`) | `p6-01, p6-06, p6-08, p6-09, p6-11, p6-14, p6-17, p6-19` |
| now (`eval/baselines/base-p6.json`) | `p6-01, p6-06, p6-08, p6-09, p6-11, p6-14, p6-17, p6-19` |
| **symmetric difference** | **∅ (empty)** |

### НАП / `MAP_Guidance_BG` — 9 misses, both times

| | ids |
|---|---|
| v1.0 misses (`eval/baselines/v1.0/p4-eval-bg-niche.json`) | `n02, n03, n04, n05, n10, n11, n15, n16, n18` |
| now (`eval/baselines/base-nap.json`) | `n02, n03, n04, n05, n10, n11, n15, n16, n18` |
| **symmetric difference** | **∅ (empty)** |

### Combined

17 misses out of 40, the same 17 ids, in both measurements. **`23/40` hits, both times.**

Every individual rank at or below 5 also reproduces exactly (`p6-02:3 p6-03:1 p6-04:3 p6-05:1
p6-07:1 p6-10:1 p6-12:5 p6-13:2 p6-15:3 p6-16:3 p6-18:5 p6-20:2`; `n01:1 n06:2 n07:2 n08:4 n09:2
n12:1 n13:2 n14:1 n17:2 n19:1 n20:5`). The v1.0 runs were taken at depth 5, so they carry no rank
beyond 5 and the deeper ranks below have no v1.0 counterpart to compare against — that is a limit of
the old instrument, not a divergence in this one.

**The harness does not differ from production.** Every later number in this phase is readable.

---

## Q2. Is the corpus fingerprint recorded, and did the rebuild change chunk uuids?

**Yes, and yes. This is a RE-BASELINE, not a restoration to bit-identity.**

`npm run eval:seed` drives `replaceChunks`, which deletes and re-inserts, so **every chunk uuid in
the eval tenant is new** and every vector was produced by a fresh embedding call. D-01's rebuild
does this by construction; it is the price of a corpus that lives in git rather than as the residue
of manual uploads.

What makes the re-baseline comparable at all is that **the fixtures are keyed on `content_hash`,
never on `chunks.id`.** The hash survives reprocessing because the chunker is deterministic — the
55/42/35/6 chunk counts and the character counts above are the evidence — so a fixture written
against the old rows resolves against the new ones. A uuid-keyed fixture would have read 0.000 here
and the phase would have looked catastrophically failed for a reason with nothing to do with
retrieval.

The fingerprint gate was **fired as a negative control before it was satisfied.** Running the
prilojenie-6 fixture at `--tenant eval` while it still carried the DEFAULT tenant's stamp halted the
run with exit 1 and named all five drifted fields:

```
  ✖ CORPUS FINGERPRINT MISMATCH — nothing was scored.
    expected  474e2cc87853bb567472a3b206375d55a9c5def7abb2fea317cde30e6eba8de5
    actual    64a114fe759214942854e5ac53dc923ec948d5225d828cd95f2447bb005a80b3
    differing fields: tenantId, docs, nChunks, nEmbedded, chunkHashes
      tenantId    was 00000000-…-000000000001   now 00000000-…-0000000000e7
      nChunks     was 144                        now 138
      nEmbedded   was 144                        now 138
      chunkHashes was dc007fd011180cb1fba56f89b1a4d585  now c11ade23766106ae11c1b761d5f90000
```

Both fixtures were then re-stamped with `--write-fingerprint`, which prints the value it replaced.
The recorded fingerprint of this baseline is
`64a114fe759214942854e5ac53dc923ec948d5225d828cd95f2447bb005a80b3` over **138 chunks, 138 embedded**.

**A note on how the tenant was reached, because it is a change to the instrument.** Until this plan,
`eval-retrieval.mjs` passed no tenant to anything, so every number Phase 5 had produced was measured
against `DEFAULT_TENANT_ID` — the tenant the UI writes to and a demo upload can move, which is
exactly the dependency D-01 and D-03 exist to remove. `--tenant eval|<uuid>` now threads the
explicit tenant through **all four** readers that take it: the corpus fingerprint, the document
lookup, the fixture preflight and `searchChunks` itself. A fingerprint taken of one tenant beside
ranks taken from another would be a stamp certifying the wrong corpus.

---

## Q3. Does the frozen-vector path change any rank versus a live-embed run?

**On recall: no — `b = 0`, `c = 0`, exact two-sided McNemar `p = 1.0000`, `pMid = 1.0000`.**
**On the candidate lists: yes, on 2 of 20 questions — and one of them is a materially different
query vector, not float noise.**

`npm run eval:compare -- base-live-vectors-p6.json base-p6.json`, the aggregate block:

| metric | live vectors | frozen vectors | delta |
|---|---|---|---|
| recall@1 | 0.200 (4/20) | 0.200 (4/20) | +0.000 |
| recall@5 | 0.600 (12/20) | 0.600 (12/20) | +0.000 |
| recall@10 | 0.800 (16/20) | 0.800 (16/20) | +0.000 |
| recall@20 | 0.900 (18/20) | 0.900 (18/20) | +0.000 |
| MRR@5 | 0.337 | 0.337 | +0.000 |

`b = 0` (no question went miss→hit), `c = 0` (none went hit→miss), `n = 0` discordant pairs, exact
two-sided McNemar `p = 1.0000`, `pMid = 1.0000`, Wilson 95% `[0.387, 0.781]` on both sides. **No id
is named on either side, because neither list has a member.** The subgroup split is unchanged
(concrete 0.636 → 0.636, conceptual 0.556 → 0.556) and the `hub chunks` histogram is unchanged in
every one of its five rows.

**Then the stronger check, because "recall did not move" is a weaker claim than the one this project
needs.** Comparing the two runs on the HARN-01 identity key — the ordered list of 20 content hashes
per question — rather than on aggregates:

- **Gold-chunk rank changed on 0 of 20 questions, at any depth from 1 to 20.**
- **The ordered candidate list differs on 2 of 20 questions:** `p6-18` (first differing position 18)
  and `p6-17` (first differing position 3).

These two are different in kind and both matter.

**`p6-18` is a genuine tie.** Chunks `#29` and `#9` score `0.3111` and `0.3116` — equal to four
decimals in both runs — and swap positions 18 and 19 between them. Nothing is wrong with the
vectors; the SQL has no secondary sort, so the order of two equal scores is whatever the plan
happened to emit. **This is the first direct measurement of why HARN-04 exists.**
`RETRIEVAL_TIEBREAK = 'document_id, chunk_index'` has been declared and stamped since 05-02 and no
SQL ordering site applies it yet. When 05-10 fuses two arms with `Σ 1/(k+rank)`, exact ties stop
being a curiosity at position 18 and become constant, at every position.

**`p6-17` is a different query vector.** Its whole tail reorders — 14 of 20 positions move — and
every similarity in the live run sits ~0.011–0.014 above the frozen one. Probing the cache directly
against a fresh embed of the same question text:

| question | cosine(frozen, live) | bit-identical dims | max per-dimension delta |
|---|---|---|---|
| `p6-17` | **0.99138787** | **4 / 1536** | 1.59e-2 |
| `p6-06` | 1.00005315 | 395 / 1536 | 9.16e-5 |

Per-question maximum similarity delta across all twenty: `p6-17` at **0.014302**, then `p6-18` at
0.000449, and the remaining eighteen between 0.000037 and 0.000221. **`p6-17` is thirty-two times
the next largest.**

**So the answer this project has been reasoning about since Phase 4, stated as a measurement:
`text-embedding-3-small` is *usually* reproducible for the same input — nineteen of twenty questions
came back at cosine 1.00000 to float noise — and it is *not always*. One question in twenty came
back at cosine 0.991, enough to reshuffle fourteen of its twenty candidate positions.** Today that
cost nothing: it moved no gold-chunk rank and no reported figure. That is the draw at n=20, not a
property of the system, and a phase whose gate turns on a single question cannot be run on a query
side that behaves this way. HARN-02 is not decoration, and the correct reading of "b=0, c=0" is
"freezing cost us nothing today", never "freezing was unnecessary".

---

## Q4. Is `minSimilarity: 0` still in force, and is the tenant the eval tenant?

Both are in the stamped `configStamp` of `eval/baselines/base-40.json`, quoted verbatim:

```json
{
  "embeddingModel": "text-embedding-3-small",
  "embeddingDims": 1536,
  "topK": 20,
  "minSimilarity": 0,
  "evalTopK": 5,
  "tenantId": "00000000-0000-0000-0000-0000000000e7",
  "retrievalFunction": "match_chunks",
  "retrievalTiebreak": "document_id, chunk_index",
  "lexicalNormalizerVersion": 1,
  "lexicalTruncationN": 5,
  "stopwordListSha256": "6c6e98181d584cbd1cfa5d8dd912903afdba12407abe142f652dd9b948190329",
  "frozenVectors": true,
  "hnswEfSearch": 100
}
```

`"minSimilarity": 0` — yes, still in force, on every scored run. A threshold inside the eval would
be circular: `MIN_SIMILARITY` is calibrated **from** this output (D-15), so letting it truncate the
candidate list first would make the measurement depend on its own result.

`"tenantId": "00000000-0000-0000-0000-0000000000e7"` — the eval tenant (`EVAL_TENANT_ID`), **not**
the default tenant `…000000000001`. This is the first measurement in the project's history taken
against a corpus the UI cannot touch.

`"hnswEfSearch": 100` — **read from `pg_proc.proconfig` on the live database on every run, not
assumed and not written down as a constant.** A redeploy of `match_chunks` without its `SET` clause
loses recall silently; reading the deployed value is what makes that visible instead.

---

## The full report block

### `prilojenie-6.pdf` — n=20, 55 chunks (`eval/baselines/base-p6.json`)

| metric | value |
|---|---|
| recall@1 | 0.200 (4/20) |
| **recall@5** | **0.600 (12/20)** — v1.0: **0.600** |
| recall@10 | 0.800 (16/20) |
| recall@20 | 0.900 (18/20) |
| **reranker ceiling (@20 − @5)** | **0.300 (6/20 questions)** |
| MRR@5 | 0.337 — v1.0: 0.337 |
| MRR@20 | 0.373 |
| subgroup | concrete n=11 @ 0.636 · conceptual n=9 @ 0.556 |
| top-1 similarity | min 0.2488 · p25 0.2959 · median 0.3413 · p75 0.3884 · max 0.4759 |
| repeat identity | `identical: 3/3 runs, 20/20 questions` |

### `MAP_Guidance_BG.pdf` (НАП) — n=20, 42 chunks (`eval/baselines/base-nap.json`)

| metric | value |
|---|---|
| recall@1 | 0.200 (4/20) |
| **recall@5** | **0.550 (11/20)** — v1.0: **0.550** |
| recall@10 | 0.600 (12/20) |
| recall@20 | 0.900 (18/20) |
| **reranker ceiling (@20 − @5)** | **0.350 (7/20 questions)** |
| MRR@5 | 0.348 — v1.0: 0.348 |
| MRR@20 | 0.370 |
| subgroup | concrete n=13 @ 0.769 · conceptual n=7 @ 0.143 |
| top-1 similarity | min 0.2358 · p25 0.2979 · median 0.3913 · p75 0.4634 · max 0.5364 |
| repeat identity | `identical: 3/3 runs, 20/20 questions` |

### Combined 40 — THE gate figure (`eval/baselines/base-40.json`)

| metric | value |
|---|---|
| recall@1 | 0.200 (8/40) |
| **recall@5** | **0.575 — `23/40`** (the declared v1.1 baseline, reproduced) |
| recall@10 | 0.700 (28/40) |
| recall@20 | 0.900 (36/40) |
| **reranker ceiling (@20 − @5)** | **0.325 (13/40 questions)** |
| MRR@5 | 0.342 |
| MRR@20 | 0.372 |
| subgroup | concrete n=24 @ 0.708 · conceptual n=16 @ 0.375 |
| top-1 similarity | min 0.2358 · p25 0.2979 · median 0.3613 · p75 0.4410 · max 0.5364 |

**The gate is `recall@5 ≥ 0.75 = 30/40`. The baseline is `23/40`. The required net gain is +7.**

### The reranker ceiling, interpreted in one line

**`0.325` combined — thirteen of the forty questions are already retrieved and merely ranked 6–20.**
A cross-encoder reordering the same candidates could in principle recover all thirteen, which alone
would reach `36/40 = 0.900`. So FUSE-08 / D-12 is not pre-empted and **D-13's honest close does not
follow from the ceiling.** The ceiling is an upper bound on a reranker and nothing more: it says the
lever is not dead, not that it will fire. Note also that the two documents differ in *shape* below
the cutoff — prilojenie-6 climbs 0.600 → 0.800 → 0.900 across @5/@10/@20, while the НАП document is
nearly flat to @10 (0.550 → 0.600) and then jumps to 0.900. On the НАП document a top-10 reranker
would recover **one** question; a top-20 one would recover seven.

### Hub chunks, and the comparison against v1.0

Combined top-5-slot histogram over the 40 questions:

```
  MAP_Guidance_BG.pdf #35  x7      prilojenie-6.pdf #17  x6
  MAP_Guidance_BG.pdf #27  x7
  MAP_Guidance_BG.pdf #19  x7
  MAP_Guidance_BG.pdf #32  x6
```

The v1.0 measurement is **not directly comparable and must not be quoted as though it were**: it was
taken over 68 questions from every fixture against a 60-chunk corpus, and this one is 20 questions
per document against 55- and 42-chunk documents. The v1.0 record reads *"chunk 37 of `prilojenie-6`
took rank 1 for 11 of 68 questions and a top-5 slot for 20 of 68; only 34 of 60 chunks ever reached
rank 1."* The equivalent statistics measured here, on the two scoped fixtures separately:

| | prilojenie-6 (20 q, 55 chunks) | НАП (20 q, 42 chunks) |
|---|---|---|
| distinct chunks reaching rank 1 | 11 of 20 questions | 12 of 20 questions |
| worst rank-1 hog | `#17` × 4 (20 % of questions) | `#40`, `#19`, `#31` × 3 each |
| worst top-5 hog (of 100 slots) | `#17` × 6, `#34` × 6 | `#27`, `#35`, `#19` × 7 each |
| distinct chunks holding any top-5 slot | 40 | 35 |

**The concentration is milder here than the v1.0 headline suggests, and the reason is the scope, not
an improvement.** v1.0's 11-of-68 figure pooled unscoped fixtures, where every chunk in the corpus
competes; these runs are `document_title`-scoped, so only one document's chunks can appear. The
honest statement is that hub concentration is real and measurable — one chunk takes a fifth of the
rank-1 slots on prilojenie-6, and three НАП chunks each take seven of a hundred top-5 slots — and
that it is **the axis `05-SEARCH-SPACE.md` judges the `ts_rank_cd` normalisation bitmask on.** A
lexical arm with no IDF can make this strictly worse, which is why bitmask `0` is forbidden.

---

## The divergence ladder

**Not applicable. There is no divergence to attribute.**

The five known causes — live query embeddings, a missing tiebreak, an HNSW graph rebuild, corpus
drift, environment drift — are listed in the runner's own diagnosis ladder and each would have shown
up as a moved rank or a moved miss-set. None did: `0.600`, `0.550` and `23/40` reproduce digit for
digit and both miss-sets are identical.

Two of the five causes were nonetheless *observed as live effects* and are recorded rather than
absorbed, because they will matter later even though they cost nothing today:

1. **Live query embeddings are not bit-reproducible** — cosine 0.991 on `p6-17` (Q3). This cause is
   neutralised for every scored run by `--frozen`, which is why the baseline reproduces.
2. **A missing tiebreak is already reachable** — `p6-18`'s two chunks tie at four decimals and swap
   (Q3). This cause is currently invisible in the reported figures because the tie sits at position
   18; HARN-04 closes it in 05-10, where fusion makes exact ties routine at every position.

Neither is a divergence. Both are named here so that if a later run *does* diverge, the ladder has
two rungs with measured evidence behind them instead of two hypotheses.

---

## Budget arithmetic

**This baseline does not count against the `m ≤ 5` budget.** `05-SEARCH-SPACE.md` § 3 defines the
unit `m` counts as *one combination of (mechanism, truncation N, bitmask, reranker on/off) scored
against `recall@5` on the frozen 40*, and defines re-running the identical configuration after a
corpus rebuild as a **re-baseline**, explicitly not a new configuration. That is exactly what this
is: no lexical mechanism exists, no truncation is applied to any index, no bitmask is set and no
reranker is wired. `eval/baselines/gate-runs.md` therefore gains **no row** from this plan and still
opens with zero. **`m` remains 0 of 5.**

---

## What is untouched

`git diff --stat HEAD -- supabase/migrations/ lib/rag/retrieve/index.ts lib/rag/store/` is **empty**.
`git log --oneline -- supabase/migrations/` shows only the two Phase-1 commits (`ea7ee77`,
`aaa00dd`). `match_chunks` is byte-identical to v1.0 and `supabase/migrations/` holds only
`0001_init.sql`. The only files this plan changed outside `eval/` and `.planning/` are
`scripts/eval-retrieval.mjs` (the `--tenant` seam and the extraction of its recall arithmetic),
`scripts/lib/summarize.mjs`, `scripts/eval-merge.mjs` and `package.json`.

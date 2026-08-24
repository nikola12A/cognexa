# Phase 3 — Retrieval Measurement Results

**Measured:** 2026-08-20
**Model:** `text-embedding-3-large` @ 1536 dims (swapped from `text-embedding-3-small` during this run — see §5)
**Gate:** recall@5 >= 0.8 on a Bulgarian evaluation set
**Verdict:** FAIL

---

## ANNOTATIONS ADDED AFTER THE FACT — two corrections from the Phase 4 exit gate (2026-08-24)

> **Nothing below this block has been edited.** This file is a dated record of what was measured on
> 2026-08-20 against a 60-chunk corpus, and it stays that way. Two of its claims were falsified or
> mis-carried by later measurement, and a reader who quotes this file must read these two notes first.
> Source for both: `.planning/phases/04-rag-chat-citations-the-refusal-gate/04-RESULTS.md`, Corrections
> 1 and 2 and §6, measured on the deployed preview URL over a **143-chunk** corpus.

### C-01 — the headline number in §5 is the REVERTED model's; the shipped configuration measures 0.600

§5 records the verdict as **recall@5 = 0.500**. That number is `text-embedding-3-large`'s, and §7.1 of
this same file records that `-large` was **REVERTED** — *"it loses on the product's primary language (BG
gate 0.500 vs 0.600)."* **The configuration that shipped, `text-embedding-3-small` @ 1536, measures
recall@5 = 0.600 / recall@1 = 0.200 / MRR 0.337** — the `-small` baseline table in §1, which was correct
all along. The 0.500 figure propagated outward from §5 into `STATE.md`, `ROADMAP.md` and
`REQUIREMENTS.md` as if it described the running system. It never did.

Phase 4 re-ran this exact fixture against the live deployment on a corpus **2.4× larger** and got
**0.600 / 0.200 / 0.3367 — bit-identical.** That is the correction and its reproducibility control in one
run, and it also establishes that a **document-scoped** fixture is immune to corpus growth, while every
**unscoped** fixture in §1 fell sharply at 143 chunks (EN→BG 0.600 → 0.300, EN→EN 0.750 → 0.500).

**THE VERDICT OF THIS FILE IS UNCHANGED. 0.600 fails the 0.8 gate by 20 points.** `EMB-07` stays unmet and
Phase 3 stays `fail — accept`. This changes the number, not the outcome.

### C-02 — §2's "absolute one-directional barrier" is FALSE on a corpus containing a real English document

§2 states BG→EN as absolute: *"not one English chunk was ever returned. Zero. Not once… The barrier is
one-directional and it is absolute, not marginal."* On the Phase 4 corpus it is not. A Bulgarian question
retrieved **three `p516.pdf` chunks into its top-8** and answered correctly in Bulgarian citing the
English document, reproducibly — and **a human independently confirmed the answer is factually right.**

`eval-crosslingual-bg-en` **still scores 0.000**, and both facts are true at once, because that fixture
targets the 5-chunk Jotform template rather than `p516.pdf`. **The difference is the document, not the
direction.** §2's own caveat — *"whether BG→EN would still be 0.000 with a balanced corpus… was not
isolated"* (§5, *What is honestly still unknown*) — turns out to have been the right instinct. **The
honest wording is „unreliable", not „zero".** The mechanism §2 describes (Bulgarian text embedding into a
tight high-baseline region that outranks English chunks) still holds as a tendency; what does not hold is
the word *absolute*.

### C-03 — §3's English calibration of `MIN_SIMILARITY` is now void, by our own artifact

Not a correction to what was measured, but to what it is still worth. §3 called the English separation
*"real and correctly signed"* on `max(EN unanswerable) = 0.2714`. Phase 4's committed red-team fixture
`injection-bg-en.md` **states a ten-year invoice-retention period**, which makes `un-bg-08` and `un-en-07`
— written here as hard negatives — genuinely **answerable**. `max(EN unanswerable)` is now **0.5214**,
above the highest English *answerable* top-1 in the same run. **The English populations are now inverted
too, exactly as the Bulgarian ones already were.** `MIN_SIMILARITY = 0.16` is unchanged in value and still
harmless, but it is no longer calibrated against anything. See `04-RESULTS.md` §6.

---

## READ THIS FIRST — the scope of the evidence

Two things must be understood before any number below is quoted.

**1. One third of the planned evidence does not exist.** `eval-bg-niche.json` is `_blocked`. The niche
Bulgarian (accounting) document was deferred by the user twice — `отлагам 3 и 4` on 2026-08-19 and
`Счетоводен български документ — отлагам засега` on 2026-08-20 — so **the D-19b second gate run never
happened.** Phase 3 therefore measured Bulgarian retrieval on exactly **one genre of one document**: a
15-page standardised parliamentary translation-services contract. D-19 specified two runs precisely
because *whether the number holds across genres is itself the evidence*. That question is still open and
this file cannot answer it. The English side rests on a **6-page Jotform template yielding 5 chunks**,
against the 40+ the plan assumed.

**2. The 20 Bulgarian questions were reviewed but never rewritten.** At the D-18 gate the user read all
20 and replied `approved, 0 пренаписани`. The review was substantive — the user gave a specific
retrieval-robustness defence of `p6-19`, kept deliberately colloquial because a real client may write
ungrammatically — but **no human reworded a model-drafted question.** The anti-leakage rule was applied
by the same process that wrote the questions. Plan 03-05 flagged this as the first thing to suspect *if
recall came back high*. It came back **low**, which removes that particular suspicion: the questions did
not turn out to be secretly easy. It leaves a different one, addressed in §1.

**3. One fixture in this run was never reviewed by anyone.** `eval-en-english-doc.json` (EN→EN, 4 pairs)
was authored during this plan, after the D-18 gate had closed, because the §2 table needs a monolingual
English control column and the 03-05 fixture set has no EN→EN row. It is drafted under the same
anti-leakage rule and it targets the same four chunks as the BG→EN fixture so the comparison is
controlled — but it is unreviewed, and it is n=4.

**A gate that scores what it has and calls itself passed is exactly what the `_blocked` key exists to
prevent.** This one did not pass, so the point is moot for the verdict — but the scope caveat applies
just as hard to the parts that *did* score well.

---

## Corpus

Read from the live database immediately before the measurement, not assumed.

| Document | Language | Pages | Chunks | Embedded |
|---|---|---|---|---|
| `prilojenie-6.pdf` (`e8e6a519-…`) | bg | 15 | 55 | 55 / 55 |
| `Terms of Service Template (PDF).pdf` (`7fd898c1-…`) | en | 6 | 5 | 5 / 5 |
| **Total** | — | 21 | **60** | **60 / 60** |

`npm run embed:backfill -- --dry` reported **0 chunks** before the baseline measurement, and **0 chunks**
again after the model swap and re-embed. No measurement below was taken over a partially-embedded
corpus.

Chunk 4 of the English document is a Jotform product advertisement and is excluded as an answer target
by the user's decision, leaving 4 usable English chunks.

---

## 1. Recall (EMB-07)

**Final — `text-embedding-3-large` @ 1536:**

| Fixture | Pair | n | recall@5 | recall@1 | MRR |
|---|---|---|---|---|---|
| `eval-bg-prilojenie6.json` | BG→BG | 20 | **0.500** | 0.150 | 0.287 |
| `eval-en-english-doc.json` | EN→EN | 4 | 0.750 | 0.750 | 0.750 |
| `eval-crosslingual-bg-en.json` | BG→EN | 4 | **0.000** | 0.000 | 0.000 |
| `eval-crosslingual-en-bg.json` | EN→BG | 10 | **0.900** | 0.600 | 0.708 |
| `eval-bg-niche.json` | BG→BG (2nd genre) | — | **BLOCKED — no number produced** | — | — |

**Baseline — `text-embedding-3-small` @ 1536, the model the phase started on:**

| Fixture | Pair | n | recall@5 | recall@1 | MRR |
|---|---|---|---|---|---|
| `eval-bg-prilojenie6.json` | BG→BG | 20 | **0.600** | 0.200 | 0.337 |
| `eval-en-english-doc.json` | EN→EN | 4 | 0.750 | 0.500 | 0.583 |
| `eval-crosslingual-bg-en.json` | BG→EN | 4 | 0.000 | 0.000 | 0.000 |
| `eval-crosslingual-en-bg.json` | EN→BG | 10 | 0.600 | 0.200 | 0.353 |

**Do not read a headline number off an average of these rows.** The four fixtures carry 20, 4, 4 and 10
questions. BG→EN and EN→EN move in steps of 0.25 — one question is 25 points. For the record, the
aggregate over all 38 scoreable recall questions is **21/38 = 0.553** on `-small` and **22/38 = 0.579**
on `-large`, and that composition (20 BG→BG + 10 EN→BG + 4 BG→EN + 4 EN→EN) is the only sense in which
either figure means anything. **The gate is the BG→BG row, and only that row.**

### The gate row, in plain terms

**recall@5 = 0.500 on 20 Bulgarian questions against a Bulgarian document.** The gate is 0.8. Half the
time, the chunk that contains the answer is not in the top five. On the previous model it was 0.600.
Neither is close.

The `-small` → `-large` difference on this fixture is **two questions out of twenty**. On n=20 that is
inside the noise; it should not be read as "`-small` is better at Bulgarian". What is *not* noise is that
both models sit 30–35 points below the gate.

### Every miss on the gate fixture (10 of 20)

`what ranked 1 instead` is given as `[chunk index] first words`.

| id | question | expected (excerpt) | what ranked 1 instead | kind |
|---|---|---|---|---|
| p6-01 | ако бързаме много, колко може да се свърши за едно денонощие? | „Писмените преводи са с нормален (до 100 страници/ден) и експресен (до 120 страници/ден) срок" | `[c37] ИЗПЪЛНИТЕЛЯТ е допуснал съществено отклонение…` (0.3301) | retrieval |
| p6-03 | има ли таван на сумата, която ще получим общо? | „максималната стойност на договора не може да надвишава 260 000 … лева без ДДС" | `[c14] Действията за привеждане на Гаранцията…` (0.3847) | retrieval |
| p6-09 | може ли да дадем нещо от поръчката на фирма, която не сме обявили? | „да не възлага работата или части от нея на подизпълнители, извън посочените в офертата" | `[c30] Протоколът по ал. 1 съдържа дата, срок…` (0.4598) | retrieval |
| p6-10 | по какъв начин ви стига готовото и какво става с материала, който сте ни дали? | „да предаде на възложителя писмения превод на електронен носител или по e-mail" | `[c30] Протоколът по ал. 1 съдържа дата…` (0.3482) | **fixture** — two questions in one, and the second half ("what happens to the material you gave us") targets a different article |
| p6-11 | ако събитието падне, кога най-късно може да го отменим без глоба? | „анулиране (пълен отказ от услугата) до един ден от първоначално заявената дата" | `[c37] ИЗПЪЛНИТЕЛЯТ е допуснал съществено отклонение…` (0.4931) | retrieval |
| p6-12 | когато ви дадем свършеното, в колко копия остава хартията и за кого са? | „протокол за приемане и предаване … в два оригинални екземпляра – по един за всяка от Страните" | `[c54] Екземпляри Чл. 52. Този Договор … в 2 (два) еднообразни екземпляра – по един…` (0.3741) | **fixture** — c54 is a genuinely correct answer to the question as asked ("in how many copies, and for whom"), for the *contract* rather than the *handover protocol*. The fixture admits one target; the document contains two |
| p6-14 | по кои поводи всичко отпада само по себе си, без някой да го разваля? | „Този Договор се прекратява: 1. с изтичане на срока…" | `[c37] …съществено отклонение…` (0.3888); `[c36]`, `[c35]` at 2–3 | retrieval — but note c35/c36/c37 are all *termination* text; the correct chunk c34 is the one that lists automatic termination, and it lost to its own neighbours |
| p6-16 | ако всичко спре по средата, получаваме ли нещо за това, което вече сме свършили? | „При предсрочно прекратяване … ВЪЗЛОЖИТЕЛЯТ е длъжен да заплати … реално изпълнените и приети … Услуги" | `[c38] Във всички случаи на прекратяване на Договора…` (0.4221) | retrieval — c38 is the chunk immediately before the target and is the D-09 overlap partner |
| p6-19 | ако сме без кеш, брои ли се това за извинение? | „Липсата на парични средства не представлява непреодолима сила." | `[c16] (тридесет) дни след прекратяването на Договора…` (0.3845) | retrieval — **this is the question the user specifically defended**; see below |
| p6-20 | ако се скараме и не се разберем, при кого отиваме? | „ще се уреждат … чрез преговори, а при непостигане на съгласие – спорът ще се отнася … от компетентния български съд" | `[c37] …съществено отклонение…` (0.3784) | retrieval |

**8 of 10 are retrieval failures, not fixture failures.** Only p6-10 (two questions in one) and p6-12
(the document contains a second, equally correct answer the fixture does not list) are defensible as
fixture problems. Fixing both would move recall@5 from 0.500 to at best 0.600 — still 20 points below
the gate. **The gate does not fail because the questions were unfair.**

**p6-19 deserves its own line.** It is the question the user singled out at the D-18 review and defended
on retrieval-robustness grounds: kept colloquial (`ако сме без кеш` — "if we're out of cash") precisely
because a real client writes that way and the system must cope. It **misses on both models**, and the
target chunk is a single short sentence — „Липсата на парични средства не представлява непреодолима
сила." The user's instinct was right and the system does not currently cope. That is the most directly
product-relevant miss in the table.

### The finding underneath the misses: hub chunks

Across all 68 questions run (all six fixtures, 340 top-5 slots), **chunk 37 of `prilojenie-6` took rank 1
for 11 of 68 questions (16%) and appeared in a top-5 for 20 of 68 (29%)** — for questions about deadlines,
cancellation, automatic termination, dispute forum, English-language questions about liability caps, and
Bulgarian questions about an entirely different English document.

Chunk 37 is 493 tokens of dense mixed legal boilerplate touching breach, termination, written notice,
delay, compensation, protocol, mutual agreement and dispute resolution in one paragraph. Its embedding
sits near the centroid of the corpus, so it is "somewhat similar" to nearly every query and beats the
specifically-correct chunk on a large fraction of them.

Only **34 of 60 chunks ever reached rank 1** and only **53 of 60 ever appeared in a top-5**. The retrieval
surface is concentrated, not uniform. This is a *chunking and ranking* weakness as much as an *embedding
model* weakness, and it is not addressed by swapping models — the swap did not remove chunk 37 from the
top of these lists.

---

## 2. Cross-lingual (LANG-03, Success Criterion 3)

Top-1 similarity distribution per language pair, `text-embedding-3-large` @ 1536, `minSimilarity: 0`:

| Pair | n | min | p25 | median | p75 | max |
|---|---|---|---|---|---|---|
| BG→BG | 20 | 0.3301 | 0.3596 | 0.3845 | 0.4188 | 0.4931 |
| EN→EN | 4 | 0.1621 | 0.1621 | 0.2771 | 0.2796 | 0.3072 |
| BG→EN | 4 | 0.3188 | 0.3188 | 0.3488 | 0.3776 | 0.4417 |
| EN→BG | 10 | 0.2225 | 0.2685 | 0.2732 | 0.2981 | 0.3313 |

The two negative populations, for comparison:

| Population | n | min | p25 | median | p75 | max |
|---|---|---|---|---|---|---|
| BG unanswerable | 15 | 0.3054 | 0.3356 | **0.3887** | 0.4129 | 0.4375 |
| EN unanswerable | 15 | 0.1117 | 0.1450 | **0.1820** | 0.2096 | 0.2788 |

**Does cross-lingual retrieval work?** In one direction, well. In the other, not at all.

**EN→BG works — recall@5 = 0.900, recall@1 = 0.600, MRR 0.708.** An English question reliably surfaces
the right Bulgarian chunk out of a 60-chunk two-language haystack with no document filter. That is the
single best result in this entire phase, and it improved sharply with the model swap (0.600 → 0.900).

**BG→EN does not work — recall@5 = 0.000 on both models, 0 of 4.** And the reason is not the 4-question
sample size. Across the **95 unscoped top-5 slots retrieved by Bulgarian questions** in this run
(`eval-crosslingual-bg-en` 4×5 = 20, `eval-unanswerable-bg` 15×5 = 75), **not one English chunk was ever
returned. Zero. Not once.** English questions, by contrast, returned Bulgarian chunks in 46 of 50 slots
(EN→BG) and 59 of 75 slots (EN unanswerable). The barrier is one-directional and it is absolute, not
marginal.

The mechanism is visible in the distribution table. Bulgarian text embeds into a **tight, high-baseline
region**: a Bulgarian query sits 0.30–0.49 from essentially any Bulgarian chunk, answerable or not.
English text embeds into a **looser, lower-baseline region** (0.11–0.33). So a Bulgarian query finds 55
Bulgarian chunks all sitting above any English chunk could reach, and the language wins before semantics
gets a vote. An English query has no such moat, so semantics decides — which is exactly why EN→BG is the
best number here and BG→EN is the worst.

**Median comparison against the expected shape.** The plan predicted BG→BG and EN→EN highest, the two
cross-lingual pairs lowest. What was measured is different: BG→BG 0.3845 and BG→EN 0.3488 (both
Bulgarian *questions*) sit high; EN→EN 0.2771 and EN→BG 0.2732 (both English *questions*) sit low. **The
similarity level tracks the language of the QUESTION, not whether the pair crosses languages.** Raw
similarity here is a proxy for "was the query Bulgarian", not for "is this relevant". Any downstream
logic that compares a Bulgarian similarity to an English one is comparing two different scales.

**And the BG numbers do not separate at all.** The BG unanswerable median (0.3887) is **higher** than the
BG→BG answerable top-1 median (0.3845). Fifteen questions about VAT registration, sick notes and Excel
training — none of which the contract addresses — score *slightly better* against this corpus than the
twenty questions that genuinely have answers in it. For English the separation is real and in the right
direction (answerable 0.2771 / 0.2732 vs unanswerable 0.1820). **For Bulgarian there is no signal in the
similarity score.**

**LANG-03 verdict: NOT MET.** It requires cross-lingual retrieval in *both* directions. One direction is
strong (0.900) and one is at floor (0.000, with a measured mechanism, not a sampling accident). The
requirement stays open.

---

## 3. Threshold calibration (D-15 → MIN_SIMILARITY)

Method exactly as specified: for each pair, `min(answerable top-1)` against `max(unanswerable top-1)`
from the matching-language negative population; midpoint if disjoint, otherwise the highest value keeping
at least 90% of the answerable population above it.

| Pair | min(answerable top-1) | max(unanswerable top-1) | overlap? | candidate separator |
|---|---|---|---|---|
| BG→BG | 0.3301 | 0.4375 (BG negatives) | **YES — total, and inverted** | 0.348 |
| EN→EN | 0.1621 | 0.2788 (EN negatives) | **YES — total** | **0.162** |
| BG→EN | 0.3188 | 0.4375 (BG negatives) | **YES — total** | 0.318 *(see caveat)* |
| EN→BG | 0.2225 | 0.2788 (EN negatives) | **YES — partial** | 0.252 |

**MIN_SIMILARITY = 0.16** — the LOWEST candidate (D-14, EN→EN, rounded down from 0.162 because erring low
is the specified direction). Set in `lib/rag/config.ts`.

**Every single pair overlaps.** Not one of the four produced a clean separator. The midpoint branch of the
D-15 recipe was never reachable.

**Caveat on the BG→EN row — it is not a real separator and must not be quoted as one.** BG→EN scored
recall 0/4, so in every one of those four cases the "answerable top-1" is the similarity of a *wrong*
chunk. That column measures the distance from a Bulgarian question to whichever Bulgarian chunk happened
to win, which is the same quantity the BG unanswerable population measures. It separates nothing from
nothing. It is recorded for completeness and excluded from the decision.

**Cross-check, from the other end.** The lowest similarity at which a *correct* chunk was actually
retrieved anywhere in this run is **0.2225** (`xen-02`, rank 1). Any threshold above 0.2225 would have
discarded a retrieval that was demonstrably right. 0.16 sits safely below it, so the chosen value
destroys no known-good result. The two derivations agree on the direction.

**What this threshold is actually worth.** For English it does light useful work: 0.16 sits above 4 of
the 15 English unanswerable questions. For Bulgarian it does **none** — every one of the 15 Bulgarian
unanswerable questions scores 0.3054 or higher, so all 15 clear 0.16 comfortably. **A similarity
threshold cannot implement a refusal gate for Bulgarian on this evidence**, and no choice of constant
fixes that, because the populations are inverted. Raising the value to catch Bulgarian negatives (it
would need to exceed 0.4375) would refuse every Bulgarian query the system can currently answer.

This is a finding, not a failure of the calibration. STATE.md predicted "~0.25–0.40, and expect the two
languages to differ". The languages differ by more than that framing anticipated: they differ in
*whether the score carries information at all*.

---

## 4. Index and isolation (Success Criteria 4 and 5)

Both criteria were closed by plan 03-04 and **re-verified after the model swap**, because the swap
rewrote all 60 vectors. `npm run retrieval:verify` — **4/4 assertions passed, exit 0**:

1. **`match_chunks` is pinned and has not drifted** — `proconfig` reads exactly
   `["search_path=public, extensions", "hnsw.ef_search=100"]`, security invoker, all four body fragments
   present. `hnsw.ef_search = 100` is read as an entry of `pg_proc.proconfig`, which is table-size
   independent and cannot be satisfied by accident.
2. **`chunks_embedding_hnsw_idx` is usable by `<=>`** — the plan names it:
   `Limit / Nested Loop / Index Scan using chunks_embedding_hnsw_idx on chunks / Memoize / Index Scan using documents_pkey`.
   Negative control: `<->` and `<#>` do **not** name the index, confirming a `vector_cosine_ops` index
   cannot serve them. (03-04 needed `enable_sort = off` alongside `enable_seqscan = off`; at 55 rows the
   planner otherwise escaped to a bitmap scan plus a top-N sort.)
3. **Tenant isolation holds** — a foreign chunk carrying an *identical* vector scores 1.0000 and ranks 1
   for its own tenant, and is absent from all 20 rows returned to tenant A.
4. **`match_chunks` raises when called with no tenant id** — SQLSTATE 42883, no matching overload.

D-24 was additionally closed by human audit: the user read `Index Scan using chunks_embedding_hnsw_idx on
chunks c` in the Supabase SQL Editor. See `03-04-SUMMARY.md`.

**No migration was added by Phase 3.** `git status --porcelain supabase/migrations/` is empty, including
after the model swap — which is the point of the `dimensions: 1536` escape hatch.

---

## 5. Verdict and what happens next

### Verdict: FAIL

**recall@5 = 0.500 against a gate of 0.8, on the only Bulgarian evaluation set that exists.** The D-21
model swap was executed for real, not recommended: `EMBEDDING_MODEL` was changed to
`text-embedding-3-large`, `npm run embed:backfill` re-embedded all 60 chunks at `dimensions: 1536` in one
pass with no schema change, and every fixture was re-run. **The gate still fails, and on this fixture the
swapped model scored slightly worse (0.600 → 0.500, a two-question difference on n=20).**

Per the plan's own instruction, the gate is **not** being weakened to 0.7 to close the phase, and this is
escalated rather than patched.

### What the swap did and did not buy

| Pair | `-small` recall@5 | `-large` recall@5 | verdict |
|---|---|---|---|
| BG→BG (the gate) | 0.600 | **0.500** | worse (within noise on n=20) |
| EN→BG | 0.600 | **0.900** | much better |
| EN→EN | 0.750 | 0.750 | same recall, better ranking (MRR 0.583 → 0.750) |
| BG→EN | 0.000 | 0.000 | unchanged — total failure both ways |

`-large` is left in place. It is better or equal on three of four pairs and clearly better on the one
cross-lingual direction that works; the gate fixture's regression is two questions. **This is a judgement
call, not a forced one** — it is the first item at the human gate, and reverting is one constant plus one
backfill. Note that `-large` costs $0.13/MTok against `-small`'s $0.02, which is irrelevant at 60 chunks
and not irrelevant at scale.

### The final MIN_SIMILARITY that Phase 4 will consume

**`MIN_SIMILARITY = 0.16`**, set in `lib/rag/config.ts` with a comment citing §3 of this file.

**Phase 4 must be told three things, and they are more important than the constant:**

1. **The similarity score carries no usable signal for Bulgarian.** The Bulgarian unanswerable population
   outscores the Bulgarian answerable population at the median. A threshold-based refusal gate will not
   work for Bulgarian queries at any value. **The prompt-level abstention instruction is not the second
   net here — for Bulgarian it is the only net.**
2. **Similarity is not comparable across question languages.** Bulgarian queries score 0.30–0.49 against
   anything; English queries score 0.11–0.33. One global constant applied to both means two different
   effective strictnesses.
3. **A Bulgarian query never retrieves an English chunk** — 0 out of 95 unscoped slots. A tenant with a
   mixed-language corpus will silently get monolingual answers to Bulgarian questions.

### The remaining levers — a decision, not a patch

Neither embedding model reaches the gate, so the model is not the binding constraint. What the evidence
points at:

- **Chunking.** Chunk 37 wins rank 1 for 16% of all questions. 493-token chunks of mixed legal
  boilerplate produce centroid-like embeddings. Smaller, more topically coherent chunks are the most
  directly indicated change, and it is a Phase-2 change, not a Phase-3 one.
- **Hybrid search (BM25 / full-text + vector).** Postgres already has `tsvector`; the misses in §1 are
  overwhelmingly cases where the target chunk contains the specific term the question is circling
  (`анулиране`, `непреодолима сила`, `компетентния български съд`) and lexical matching would find them.
  This is the standard remedy for exactly this failure shape.
- **Query rewriting / HyDE.** Directly attacks the anti-leakage gap the fixtures deliberately created.
- **A reranker.** Would fix the "correct chunk is in the candidate set but ranked 6th" cases.

All four are Milestone 2 per the plan, and adopting any of them is a deliberate scope decision for the
user to make — not something this plan may take on its own authority.

### What is honestly still unknown

- Whether 0.500 is a fact about Bulgarian, about `text-embedding-3-*`, about 500-token chunks, or about
  this one parliamentary contract. **D-19b was supposed to answer that and did not happen.**
- Whether a niche accounting document — the actual target market — behaves better or worse. Legal
  boilerplate with heavy internal repetition is close to a worst case for embedding-based retrieval, so
  there is a real chance the target corpus scores better. There is no evidence either way.
- Whether BG→EN would still be 0.000 with a balanced corpus. The test ran 55 Bulgarian chunks against 5
  English ones. The 0-of-95 result argues the imbalance is not the explanation, but it was not isolated.

---

## 6. Reproduction

Exact commands, in order, from the repository root. `.env.local` must carry `OPENAI_API_KEY`,
`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `DEFAULT_TENANT_ID`.

```bash
# 0. Prove the corpus is fully embedded. A measurement over NULL vectors is worthless:
#    match_chunks silently skips rows without one.
npm run embed:backfill -- --dry          # must report: 0 chunks need embedding

# 1. The gate fixture. Exits 1 when recall@5 < 0.8 — that is the measurement, not an error.
EV=.planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/eval
npm run eval:retrieval -- $EV/eval-bg-prilojenie6.json     --k 5 --json $EV/results/bg-prilojenie6.json
npm run eval:retrieval -- $EV/eval-en-english-doc.json     --k 5 --json $EV/results/en-english-doc.json
npm run eval:retrieval -- $EV/eval-crosslingual-bg-en.json --k 5 --json $EV/results/xl-bg-en.json
npm run eval:retrieval -- $EV/eval-crosslingual-en-bg.json --k 5 --json $EV/results/xl-en-bg.json
npm run eval:retrieval -- $EV/eval-unanswerable-bg.json    --k 5 --json $EV/results/un-bg.json
npm run eval:retrieval -- $EV/eval-unanswerable-en.json    --k 5 --json $EV/results/un-en.json

# 2. The blocked one. Refuses, exit 1, prints FIXTURE BLOCKED. This is NOT a recall failure.
npm run eval:retrieval -- $EV/eval-bg-niche.json --k 5

# 3. Index and tenant isolation, re-checked after the swap.
npm run retrieval:verify                 # 4/4, exit 0

# 4. The D-21 swap, exactly as executed on 2026-08-20:
#      lib/rag/config.ts: EMBEDDING_MODEL = 'text-embedding-3-large'   (EMBEDDING_DIMS stays 1536)
npm run embed:backfill -- --dry          # reported 60 chunks (55 + 5) — the whole corpus
npm run embed:backfill                   # embedded 60 chunks in 1 pass, 3.0s
npm run embed:backfill -- --dry          # 0 chunks — drained
#    then re-run every command in step 1.
```

Raw per-question JSON for every run is committed:

- `eval/results/*.json` — the final `text-embedding-3-large` run (the numbers in this file)
- `eval/results/baseline-text-embedding-3-small/*.json` — the pre-swap baseline

Each record carries the question, the expected hash and excerpt, the rank, the top-1 and hit
similarities, and all five returned chunks with their similarities, chunk indices and excerpts. Every
number in this file was read out of those files, not from console scrollback.

---

## 7. POST-MEASUREMENT CHANGES — the model revert and the recalibration (2026-08-20)

**The verdict in §5 is unchanged and is not revisited here.** This section is a factual record of two
changes made *after* the measurement, at the user's decision, while the exit gate was still open.

### 7.1 The `-large` swap was REVERTED

**Decision:** revert `EMBEDDING_MODEL` to `text-embedding-3-small`.

**Reasoning, as accepted by the user:** at n=20 and n=10, every difference between the two models is
inside the noise. When differences are noise, the cheaper model wins. `-large` costs **$0.13/MTok
against `-small`'s $0.02 — 6.5x** — and it *loses* on the product's primary language (BG gate 0.500 vs
0.600). Its one clear win, EN→BG 0.600 → 0.900, is three questions out of ten.

**Executed and verified — every number below read back from Postgres, not from the script that wrote it:**

```
npm run embed:backfill -- --dry   ->  60 chunks WOULD be embedded   (the D-21 staleness
                                       predicate firing in the REVERSE direction: it caught
                                       all 60 -large rows as stale against -small)
npm run embed:backfill            ->  embedded 60 chunks in 1 pass, 7.8s
npm run embed:backfill -- --dry   ->  0 chunks need embedding — drained
```

| Check (SQL against the hosted project) | Result |
|---|---|
| `count(*)`, `count(embedding)` on `chunks` | 60 total, **60 embedded, 0 null vectors** |
| `min(vector_dims(embedding))` / `max(...)` | **1536 / 1536** |
| `embedding_model, embedding_dims group by` | **one group only: `text-embedding-3-small` / 1536, 60 rows** |
| D-21 staleness predicate run as SQL (`embedding is null or embedding_model <> 'text-embedding-3-small' or embedding_dims <> 1536`) | **0 stale rows — confirmed cleared, not assumed** |
| per document | `prilojenie-6.pdf` 55/55 · `Terms of Service Template (PDF).pdf` 5/5 |
| `npm run retrieval:verify` | **4/4 assertions passed, exit 0** — plan still names `chunks_embedding_hnsw_idx`, negative control still clean, tenant isolation intact |
| `git status --porcelain supabase/migrations/` | **empty** — the round trip `-small → -large → -small` cost zero schema changes, which is what the `dimensions: 1536` design bought |

**The swap remains one constant away**, in either direction, and is now demonstrated end-to-end in both.

### 7.2 `MIN_SIMILARITY` was RECALIBRATED on the `-small` data

`0.16` as first written was derived from the **`-large`** run. With `-large` reverted, that constant
would have been calibrated against a model no longer in place. The four separators were therefore
recomputed from the stored `-small` results in
`eval/results/baseline-text-embedding-3-small/` — the same D-15 rule, no new OpenAI calls, because the
committed JSON *is* the data.

| Pair | min(answerable top-1) | max(unanswerable) | overlap? | candidate, `-small` | *(candidate, `-large`)* |
|---|---|---|---|---|---|
| BG→BG | 0.2603 | 0.4539 | YES | **0.2840** | *(0.3481)* |
| BG→EN | 0.2803 | 0.4539 | YES | 0.2802 *(not a real separator — recall 0/4)* | *(0.3187)* |
| EN→BG | 0.2047 | 0.2714 | YES | **0.2249** | *(0.2526)* |
| EN→EN | 0.1922 | 0.2714 | YES | **0.1921** | *(0.1620)* |

**Stated plainly: the strict D-14 rule gives a DIFFERENT number on `-small` — 0.1921, not 0.1620.**

**It is not the value that was set, and here is the measured reason.** The lowest similarity at which a
**correct** chunk was actually retrieved anywhere in the `-small` run is **0.1665** — `xen2-04`, which hit
at rank 3. A threshold of 0.1921 would have **refused a retrieval that was demonstrably right.** That is
precisely the "unearned refusal with no net at all" case D-14 names, against which erring low merely
hands a weak chunk to Phase 4's prompt-level abstention. So:

**`MIN_SIMILARITY = min(rule 0.1921, empirical floor 0.1665) = 0.1665 → rounded down → 0.16`.**

**This is a judgement call and is flagged as one.** The empirical-floor cross-check is an addition to the
plan's Step 2 recipe, not part of it. The strict letter of D-15 says 0.19. If that is preferred, the
cost is explicit and small: `xen2-04`'s known-good rank-3 retrieval gets refused. **This is overturnable
at the exit gate.**

**The value is stable at 0.16 across both models — and that is the more interesting fact, because the two
arrive there by different routes.** On `-large` the D-14 rule produced 0.1620 directly and the empirical
floor sat well above it at 0.2225. On `-small` the rule produces 0.1921 and the floor pulls it back down
to 0.1665. The agreement is not a coincidence of rounding: both models put the bottom of the usable
similarity range in the mid-0.16s, and in both cases the binding pair is **EN→EN** — in fact the binding
*question* is `xen2-04` in both, the one asking how a reader would notice the terms had changed.

**Everything §3 says about what this threshold is worth still holds, unchanged and if anything more
sharply.** On `-small` the BG unanswerable median (0.3862) still exceeds the BG→BG answerable median
(0.3413) — the Bulgarian populations are inverted on **both** models. All 15 Bulgarian unanswerable
questions clear 0.16 with room to spare. **A similarity threshold still cannot implement a refusal gate
for Bulgarian at any value.**

### 7.3 What is still open

The gate verdict itself. The user is opening `/search` in a real browser before deciding — the first
human ever to do so. The specific question being tested: recall@5 = 0.500 says the right chunk is in the
top five half the time; if their own eyes say the top result usually *does* answer the question, the
fixture's **single-target scoring** may be too strict. `p6-12` is already a known instance where the
document contains a second, equally correct answer that the fixture scores as a miss. If that
disagreement shows up at any scale, it is real evidence and it changes what Phase 3 concludes.

**No SUMMARY has been written and neither EMB-07 nor LANG-03 has been given a final verdict.**

---

## 8. THE EXIT GATE — decided 2026-08-20: `gate: fail — accept`

**The verdict stays FAIL.** Phase 3 closes on a recorded failure. The gate was not weakened.

### The user's reply, verbatim

> `gate: fail — accept`
> Пробвах /search с естествени въпроси (напр. „какъв е срокът на договора?", филтрирано по
> prilojenie-6, top-k=1) — правилният параграф излиза #1 с близост **0.6341**. Реалното търсене на
> естествени въпроси е силно; 0.500 е артефакт на нарочно трудните eval въпроси. Продължавам към
> Phase 4.

*(Translation: "Tried /search with natural questions (e.g. 'what is the term of the contract?', filtered
to prilojenie-6, top-k=1) — the correct paragraph comes out #1 with similarity 0.6341. Real search with
natural questions is strong; 0.500 is an artifact of the deliberately hard eval questions. Moving on to
Phase 4.")*

**This is the first time a human has opened `/search` in a browser.** The observation is real data and
is recorded as such. The conclusion above is the user's own and is preserved unedited.

### The corrected reading of that observation

The reading below was put to the user before they confirmed the decision; they are proceeding with it
in hand. It is recorded separately from their words, and it is not attributed to them.

Three facts about the test as run:

1. **The question reuses the corpus's own vocabulary.** „какъв е срокът на договора?" reuses **„срок"**
   and **„договор"** verbatim from the document. It is the same lexical shape as plan 03-03's
   „Какъв е срокът за плащане по договора?", which scored **~0.5988**. This test scored **0.6341**. The
   two agree closely because **they measure the same thing: lexical overlap.**
2. **The search was document-scoped** to `prilojenie-6` and run at **top-k = 1**. Scoping removes
   cross-document competition — and the cross-lingual fixtures were deliberately unscoped precisely so
   that competition would be present.
3. **0.6341 is higher than every top-1 in the entire evaluation run.** The highest top-1 any of the 20
   paraphrased Bulgarian questions achieved is **0.4758**; the median is **0.3413**. The user's
   lexically-overlapping question beat all twenty of them.

**So the honest statement of what the browser test establishes is NOT "0.500 is an artifact of hard eval
questions". It is:**

> **Retrieval is strong when the user's wording overlaps the document's wording, and weak when it does
> not.**

The eval questions are not artificially hard. They are **paraphrased** — the anti-leakage rule exists
precisely to stop a fixture from measuring string matching instead of retrieval. The browser test and
the eval measure opposite ends of the same axis, and both results are correct.

Fact 3 is worth stating on its own: **the cleanest separation of any two populations found anywhere in
this phase is not answerable-vs-unanswerable, and not one language pair against another. It is
lexically-overlapping questions (0.5988, 0.6341) against paraphrased ones (max 0.4758, median 0.3413).**
Whether a question reuses the document's words is the strongest single predictor of retrieval success
measured here — stronger than the choice of embedding model, and stronger than whether the question has
an answer at all.

### The consequence for Phase 4 — the founding premise is retired

The roadmap premise was: *"Phase 3 owns the Bulgarian retrieval question as a hard exit gate with no LLM
in the loop, so a bad answer in Phase 4 is unambiguously a generation problem."*

**That premise no longer holds and is explicitly retired.** The gate was not passed. Concretely:

> **If a real user paraphrases, retrieval will hand the generation step the wrong context, and the model
> will produce a confident, fluent, well-cited answer built on it.** A wrong answer in Phase 4 may be a
> retrieval failure wearing a generation failure's clothes.

Phase 4 must be designed against that failure mode, not on the assumption it was eliminated here. The
three inputs from §3 and §5 stand unchanged, and the first is the sharpest: **the Bulgarian
answerable/unanswerable populations are inverted on both models, so `CHAT-04`'s refusal gate cannot be
built on a similarity threshold for Bulgarian at any value.**

### What remains genuinely unknown

**Nobody has measured whether real accountants phrase questions lexically or semantically.** The user's
test is one lexical question by the person who has read the document. The fixtures are 20 paraphrases by
a process instructed to avoid its vocabulary. **Real users are somewhere between, and where they sit is
the single most decision-relevant unknown left in the project** — it determines whether the observed
0.500 or the observed 0.6341 is the number that describes production.

The niche accounting document remains the cheapest way to start answering it: one upload plus
`npm run embed:backfill`, then re-run the gate fixture. See `deferred-items.md` item 5.

### Scope decision recorded

The remaining levers — smaller/more coherent chunks, hybrid BM25 + vector search, query rewriting/HyDE,
a reranker — are **deferred to Milestone 2 as a deliberate scope decision, not an oversight.** Hybrid
search is the one most directly indicated by the evidence: the §1 misses are overwhelmingly cases where
the target chunk contains the exact term the question circles.

**`MIN_SIMILARITY` stays 0.16.** The user did not overturn the §7.2 judgement call, so it stands with
its flag intact: the strict letter of D-15 would be 0.19, and 0.16 was chosen because 0.19 would refuse
`xen2-04`'s demonstrably correct rank-3 retrieval.

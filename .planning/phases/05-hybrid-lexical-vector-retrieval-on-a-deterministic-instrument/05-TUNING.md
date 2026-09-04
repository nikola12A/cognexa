# 05-TUNING.md — the tuning log, the arm attribution, and the subgroup check

**Plan:** 05-13. **Opened:** 2026-09-02.

This file is the record required by `05-SEARCH-SPACE.md` § 9 and by plan 05-13's `<output>`.
Every gate run reported here also has a row in `eval/baselines/gate-runs.md`; that file is the
budget ledger and this one is the reasoning.

---

## § 0. The open verification from 05-11, closed by OBSERVATION — and its own recipe was ill-posed

05-11's checkpoint answer (b) was recorded as **PARTIAL**. The slider *label* re-render was
confirmed by the user; whether a result row displaying `близост —` **survives** a raised
„Минимална близост" threshold was not. `deferred-items.md` § OPEN VERIFICATION required 05-13 to
close it in its first minutes, because `/search` is the instrument this plan's tuning loop is
watched through.

**It is closed. The null-similarity row survives.** Observed, not read.

### How it was observed, and why this is observation rather than code reading

The slider is **not** a client-side filter. `components/search/SearchPanel.tsx:110` puts its value
into the POST body as `minSimilarity`; `app/api/search/route.ts:58` hands it to `searchChunks`;
`lib/rag/retrieve/index.ts:136` applies it. A POST at a raised threshold therefore drives exactly
the code path a dragged slider does, end to end, against the running dev server. The question text
was a string literal in a **UTF-8 file**, never passed through `argv` — 05-11 measured a Windows
shell mangling Cyrillic in the request body, which reads exactly like a dead lexical arm.

### The measurement — `n06`, „трябва ли да посоча сумата и в нашите пари, и в чуждите?"

| floor | rows | scored rows | `близост —` rows | the null row's fate |
|---|---|---|---|---|
| 0.00 | 20 | 19 | 1 (`prilojenie-6.pdf #17`, лекс. 3 · вект. —) | present at position 6 |
| 0.35 | 6 | 5 | 1 | **survives**, at position 3 — *above* a scored row at 0.3787 |
| 0.90 | **1** | **0** | **1** | **survives alone** |

**The 0.90 row is the whole proof, and it is two-directional in a single measurement.** The filter
demonstrably fires — all nineteen scored rows are dropped, including the vector arm's own rank-1
chunk at 0.3913 — and the null-similarity row is demonstrably exempt. Neither half can be vacuous:
a no-op filter would have returned 20 rows, and a filter that dropped nulls would have returned 0.

The row's ordinal position is preserved too, not merely its presence: at floor 0.35 it still sits
above `MAP_Guidance_BG.pdf #11` at similarity 0.3787, because the floor filters the fused output
and does not re-rank it.

`lib/rag/retrieve/index.ts:136` is correct **and now observed to be correct.** Those were different
things until this run, and this phase's discipline is that they stay different things.

### The finding that matters more than the answer: the prescribed recipe could not have tested it

`deferred-items.md` prescribes closing this by *"running `ако дейността ми е в една страна, а живея
в друга, къде подавам?` on `/search`, raising the slider to ~0.35, and confirming any row whose
`близост` column reads „—" is still present"*, and adds: *"If one disappears, that is a real defect
in the floor and it blocks 05-13."*

**That recipe is ill-posed in two independent ways, and both were measured before it was trusted.**

1. **`n18` at the UI's default `topK = 8` produces ZERO `близост —` rows.** Run it: eight rows come
   back and every one carries a similarity. There is nothing for the slider to filter, and the
   check would have passed **vacuously** — the exact failure mode 05-03 recorded when it refused to
   rely on a self-comparison giving `b=0, c=0`.

2. **The row the human actually watched is not a `близост —` row.** `лекс. 4 · вект. 33` on
   `MAP_Guidance_BG.pdf #17` carries **similarity 0.3146** — it is a *both-arms* row, not a
   lexical-only one. At a floor of 0.35 it is **correctly dropped**, because 0.3146 < 0.35.
   Somebody following the recipe literally would have watched the one row this whole phase cares
   about disappear at exactly the prescribed threshold, and the recipe told them in advance to
   read that as *"a real defect in the floor"* that *"blocks 05-13"*. **It would have been a false
   defect report against correct code, blocking the plan that is holding the phase's budget.**

That is why the branch was located first — eleven of the frozen 40 produce at least one
`близост —` row at `topK = 20` (`n06`, `n20`, `p6-03`, `p6-07`, `p6-10`, `p6-11`, `p6-12`, `p6-13`,
`p6-14`, `p6-16`, `p6-17`, `p6-18`) — and the observation was taken on one that genuinely
exercises it.

**Consequence for the tuning loop below: `/search` carries no unresolved question into it.**

---

## § 1. The budget decision 05-10 deferred — settled, in writing, before anything is spent

`deferred-items.md` § *"An open budget decision that belongs to 05-13"* asks one question:
**does `(ts_rank_cd, N = 6, bitmask 33, reranker off)` at 15/40 count as `m = 1`?**

### The answer is YES. It is gate run 1. `m` is now 1 of 5 before this plan measures anything.

The reasoning, and it is not a coin toss between two defensible bookkeeping conventions:

1. **It meets the definition of the unit `m` counts, exactly.** `05-SEARCH-SPACE.md` § 3: *"One
   combination of (mechanism, truncation N, bitmask, reranker on/off) scored against `recall@5` on
   the frozen 40. That is the unit `m` counts."* 05-10 scored precisely that combination against
   `recall@5` on precisely those 40 questions. There is no clause about intent, and adding one now
   would be a post-hoc criterion.
2. **The number was looked at, and it changed what happens next.** That is the whole of what `m`
   measures. The 15/40 is quoted in `STATE.md`, in three summaries and in this plan's own brief; it
   is the measurement that converted "the reranker is one of two live options" into "the budget goes
   to the reranker". A configuration whose result steered the search is a configuration that was
   selected on, whether or not anybody meant to select.
3. **The opposite ruling costs more than a unit of budget.** Not counting it would mean the phase's
   single most-cited number — *fusion is a regression* — is officially a run that, per § 9, *did not
   happen*. The phase would then be reporting a headline from a measurement its own ledger denies.
   Spending one of five to keep the ledger true is the cheap side of that trade.

**Against the ruling, stated rather than suppressed:** 05-10 did not choose that configuration in
order to score it — the `recall@5` fell out of a determinism proof that had to run the fixtures, and
`05-10-PLAN.md` explicitly forbade logging it. So the *selection-bias* content of this run is
genuinely lower than that of a run somebody chose to try. That is true, and it is why the row's
notes column says so. It is not enough to make the row disappear: `m` is a cap on **how many
recall@5 numbers exist to pick a winner from**, and this one exists.

**The row is therefore logged retroactively**, dated to the day it was measured (2026-09-01) and
stamped with the commit it was measured at (`d957cfe`), not with today's date. A ledger that
back-dates to today would misrepresent when the number entered the record.

### Gate run 1, reported in EVAL-01 form — and the combined figure is new

05-10 reported this per fixture (`p = 0.0625` and `p = 0.2500`, neither significant alone). Nobody
had run the comparison on the **combined 40**, which is the population the gate is scored on. It is
run here, from the two committed files, and it is a materially stronger statement:

```
before  vector, v1.0 baseline    23/40 = 0.575   Wilson 95% [0.422, 0.715]
after   fused RRF                15/40 = 0.375   Wilson 95% [0.242, 0.530]
b = 0   c = 8   exact two-sided McNemar p = 0.0078   pMid = 0.0039
intervals OVERLAP on [0.422, 0.530]
m = 1 configuration scored at this point
```

`p = 0.0078` on the combined 40. **The regression is not noise.** Read as two independent samples
the intervals still overlap, which is exactly why the paired test is the one that carries the claim
— and the paired test says the eight losses are real. 05-10's own reporting was, if anything, too
generous to itself.

The evidence file for this row is `eval/baselines/fused-40.json`, produced by
`npm run eval:merge -- eval/baselines/fused-p6.json eval/baselines/fused-nap.json --json
eval/baselines/fused-40.json` and committed, so the row's `N/40` is auditable without re-deriving it.

---

## § 2. The two ceiling checks, recorded BEFORE any reranker decision

Plan 05-13 (c) requires both to be checked first, because between them they can make the reranker
session either impossible to justify or unnecessary to run.

| check | source | value | verdict |
|---|---|---|---|
| **Complementarity ceiling** — the union of the two arms' own top fives | `05-LEXICAL-ARM.md` / 05-09 | **0.625 (25/40)** | **BELOW the 0.75 gate.** Fusion alone cannot reach it at any setting of any knob in the declared space. Confirmed at every `N` and every bitmask. |
| **Reranker ceiling** — `recall@20 − recall@5` | `05-BASELINE.md` / 05-06 | **0.325 (13/40)** on the v1.0 baseline; **0.500 (20/40)** on the fused lists | **NOT zero.** A reordering of candidates already retrieved has 13 questions to recover on the baseline and 20 on the fused lists. |

**Neither check terminates the plan.** The first says *do not look for the gate in RRF tuning* —
already the user's standing decision. The second says *D-13 does not apply without spending
anything*: a reranker over the top 20 has something real to work on. Under D-12 the budget goes to
the reranker, and that is what § 5 attempts.

**The depth shapes decide the depth, and they were measured in 05-06 rather than assumed.**
`prilojenie-6` climbs `0.600 → 0.800 → 0.900` across @5/@10/@20; the НАП document is nearly flat to
@10 (`0.550 → 0.600`) and then jumps to `0.900`. **A top-10 reranker recovers ONE question on НАП;
a top-20 one recovers SEVEN.** The reranker is therefore specified over the top **20**, and the
top-10 fallback named in the search space is a latency concession that would cost most of the
recoverable population on the harder document — a fact to be weighed against a TTFT number, not
adopted for tidiness.

**A third arithmetic fact, so nobody discovers it after the run.** The reranker sits on the *fused*
list, whose `recall@20` is **0.875 (35/40)**, against the vector baseline's **0.900 (36/40)**. So the
pool a reranker over the fused top 20 can reorder is one question smaller than the pool it would get
over pure vector search. A **perfect** reranker over the fused top 20 reaches 35/40 and passes; a
perfect one over the vector top 20 reaches 36/40. Both are hypothetical ceilings, not predictions.

---

## § 3. EVAL-06 — the arm attribution, filled in, on the fused 40

Computed by `attributeArm` at `k = 5`, the same eleven lines `/search` badges each row with, over
the 15 hits of `eval/baselines/fused-40.json`.

| attribution | n | ids |
|---|---|---|
| vector-only | **9** | `p6-04`, `p6-05`, `p6-07`, `p6-13`, `p6-15`, `p6-18`, `p6-20`, `n06`, `n09` |
| lexical-only | **0** | (none) |
| both | **6** | `n07`, `n08`, `n12`, `n13`, `n14`, `n20` |
| **fusion-only** | **0** | **(none)** |

Questions on which the lexical arm returned **zero rows at all**: **9 of 40** (`p6-01`, `p6-04`,
`p6-06`, `p6-08`, `p6-13`, `p6-18`, `p6-19`, `p6-20`, `n03`).

**The interpretation, and it must be read against both numbers rather than either alone.**
`fusion-only = 0` says every hit this configuration produces was already inside one arm's own top
five — **fusion did not produce a single hit by itself on any of the forty questions.** But
`fusion-only = 0` *with recall unchanged* is the signature of an index that matches nothing, and that
is **not** this case: recall moved by 8 questions, and the lexical arm returns rows on 31 of 40. The
arm matches. It matches the wrong chunks, and RRF promotes them.

So the honest sentence is narrower and worse than "the vector arm with extra steps": **it is the
vector arm with extra steps that cost it eight questions.** `lexical-only = 0` on top of it is
05-10's measurement re-derived through the shared rule rather than re-asserted — zero lexical-only
rows reach the top five, on any question.

---

## § 4. EVAL-04 — the subgroup non-regression check, as a stop rather than a note

`eval:compare` prints the literal token `SUBGROUP REGRESSION` when a subgroup of ≥ 10 questions loses
more than one, and this plan treats that token as a stop.

**It fires, on all four subgroups.**

| subgroup | n | before → after | b | c | lost |
|---|---|---|---|---|---|
| type `concrete` | 24 | 0.708 → 0.458 | 0 | **6** | `p6-02`, `p6-03`, `p6-12`, `n01`, `n17`, `n19` |
| type `conceptual` | 16 | 0.375 → 0.250 | 0 | **2** | `p6-10`, `p6-16` |
| doc `prilojenie-6.pdf` | 20 | 0.600 → 0.350 | 0 | **5** | `p6-02`, `p6-03`, `p6-10`, `p6-12`, `p6-16` |
| doc `MAP_Guidance_BG.pdf` | 20 | 0.550 → 0.400 | 0 | **3** | `n01`, `n17`, `n19` |

**The per-document split is real for the first time.** Until this plan, `eval:compare` took the
document label from the *file*, so a combined 40-question file collapsed into one group of 40 and the
"helps parliamentary legalese, hurts tax prose" check covered nothing. It now prefers the
record-level label, and the two documents come apart: both regress, and the parliamentary document
(`prilojenie-6`) regresses harder. **The change does not help one genre at the other's expense. It
hurts both.**

The 05-03 caveat still holds and is not quietly dropped: the НАП document's own `conceptual` split is
**7 questions**, below the ≥ 10 threshold, so the rule cannot protect the weakest measured population
in the corpus. Here that limit costs nothing — the clause fires four times over on the groups it does
cover.

---

## § 5. Reading the result against the step-2 audit — and the finding that is sharper than 05-10's

Plan 05-13 (d) asks two questions of the result. Both are answered from committed files.

### (i) Is the fixture-inflation risk firing? It cannot: `b` is empty.

`05-SEARCH-SPACE.md` § 7 warned that a lexical arm would raise the fixture score **partly by
construction**, and told this plan to check whether the gained questions are concrete and already
high-overlap. **There are no gained questions.** `b = 0` on all forty, at every subgroup. The
falsification risk the phase was most worried about did not fire, because the thing it was worried
about did not happen.

### (ii) Did `recall@1` fall while `recall@5` rose? No — both fell, and one of them fell off the end.

```
recall@1   0.200 (8/40)  ->  0.125 (5/40)     −0.075
recall@5   0.575 (23/40) ->  0.375 (15/40)    −0.200
```

The pattern the plan warned about — gold chunks moving *into* the window but *down* it, making the
model's job harder while recall improves — is not what happened. This is the blunter failure: chunks
left the window.

### The new finding: `c` lands on the zero-overlap population, 8 of 8

Cross-tabulating the eight lost questions against `eval/baselines/overlap-40.json` and against their
own per-arm ranks in `fused-40.json`:

| lost id | type | vector rank → fused rank | gold's lexical rank | overlap @ N=6 |
|---|---|---|---|---|
| `p6-02` | concrete | 3 → 9 | **null** | 0 |
| `p6-03` | concrete | 1 → 8 | **null** | 0 |
| `p6-10` | conceptual | 1 → 9 | **null** | 0 |
| `p6-12` | concrete | 5 → 6 | **null** | 0 |
| `p6-16` | conceptual | 3 → 8 | **null** | 0 |
| `n01` | concrete | 1 → **not retrieved at all** | **null** | 0 |
| `n17` | concrete | 2 → 10 | **null** | 0 |
| `n19` | concrete | 1 → **not retrieved at all** | **null** | 0 |

**Every one of the eight has zero question-to-gold-chunk overlap, and on every one of the eight the
lexical arm never returned the gold chunk at all — not at a bad rank, at no rank, within its full
depth of 60.** Five of the eight were at vector rank 1, 1, 1, 2 or 3: the vector arm had them
essentially right and fusion moved them out.

This is the **`c`-not-`b` warning, carried since 05-06 and repeated in 05-09, confirmed at the
per-question level rather than in aggregate.** `05-OVERLAP-AUDIT.md`'s mechanism was written before
any retrieval code existed: *"for the 12 zero-overlap misses, RRF cannot promote a chunk the lexical
arm never ranks, and it CAN demote one the vector arm had correctly placed."* The measured outcome is
that exact sentence with an 8-of-8 hit rate, and two of the demotions are not demotions at all —
`n01` and `n19` fell from rank 1 to outside the top 20.

For the record: **8 of the 15 surviving hits also have zero overlap**, so zero overlap is not
sufficient to lose a question. What distinguishes the eight is that a *different* chunk shared their
terms strongly enough to out-rank the right one — which is the IDF-less-arm hub problem, already
measured on the hub histogram (`#29` 0 → 6 top-5 slots, `#30` 0 → 5, while `#35` and `#19` fell
7 → 0).

**Nothing here is a reason to turn a knob.** `rrf_k`, the arm weights and the arm depths are FIXED by
a file written before any of this existed, and the fact that the mechanism is now understood is not a
licence to tune it after seeing the number.

---

## § 6. FUSE-08 — the reranker: pre-flighted, and BLOCKED on a credential nobody in this session has

Under D-12 the remaining budget goes to `cohere/rerank-v3.5` over the fused top 20. The two ceiling
checks in § 2 both permit it. **It was pre-flighted before a line of `lib/rag/rerank/` was written,
and it cannot run.**

### What was verified present

| check | result |
|---|---|
| `rerank` exported from `ai@7.0.73` | **yes** — `typeof rerank === 'function'`, verified by import, not by reading the plan |
| the project is linked to Vercel | **yes** — `.vercel/project.json` exists |
| `VERCEL_OIDC_TOKEN` present in `.env.local` | **yes**, 1138 characters |

### What it cannot do, measured rather than assumed

**The OIDC token expired 24 days ago.** Decoded from its own payload, not inferred from behaviour:

```
iss  https://oidc.vercel.com/nikola123
iat  2026-08-09T14:28:04Z
exp  2026-08-10T02:28:04Z          <- twelve-hour lifetime
now  2026-09-03T09:10:41Z
```

The plan's `<interfaces>` block records this token's *freshness* as unverified. It is now verified,
and it is stale. A live single call to `rerank({ model: 'cohere/rerank-v3.5', … })` with three short
Bulgarian documents was made anyway, so the failure is an observation rather than a deduction from an
`exp` claim:

```
GatewayAuthenticationError   statusCode 401
AI Gateway authentication failed: No authentication provided.
  Option 1 - API key:  AI_GATEWAY_API_KEY …
  Option 3 - OIDC token: run 'npx vercel link', then 'vc env pull'
cause: No authentication found. Please log in with the Vercel CLI (vercel login).
```

The declared fallback does not exist either: **`AI_GATEWAY_API_KEY` is not in `.env.local`**, and the
`vc env pull` refresh path is unavailable because **the Vercel CLI is not logged in on this machine**
— `~/AppData/Roaming/com.vercel.cli/auth.json` is absent, which is what the SDK's own `cause` line is
reporting. Logging in requires a browser and an email link.

**This is an authentication gate, not a defect and not a measurement.** No substitute was reached
for. In particular `OPENAI_API_KEY` is present and was **not** used: an LLM standing in for a
cross-encoder is `05-13`'s explicitly rejected option — it would re-import non-determinism into the
number the gate is measured on, break the retrieval/generation boundary that makes a bad answer
attributable, and lose on both cost and latency. A local cross-encoder is not in the declared space
either; adding one is an amendment to `05-SEARCH-SPACE.md` with its own date, not a free move.

**`m` stays at 1 of 5.** Nothing was scored.

### The second blocker, and it is not solved by a credential

The plan requires the latency criterion to be **re-asserted, not inherited**: *"Run
`npm run chat:ttft -- --base <deployed-url>` **in this plan** and re-run `npm run chat:refusal` too;
neither result carries over."* The reasoning is sound — reranking happens *before* the first
generated token, so it cannot hide behind the stream, and the shipped baseline is a deployed median
TTFT of 1228 ms against a < 2000 ms criterion with 5 of 27 runs over 2 s, all five Bulgarian.

**That instruction cannot be followed as written, for a reason that predates this plan.** The
deployed Vercel app runs pre-05-10 code that calls `match_chunks`, which migration `0003` dropped
from the hosted project; the local branch is ~60 commits ahead of `origin/master`; and the standing
user decision of 2026-09-01 is *leave it, do not push to restore it, nothing is to be pushed to
`origin` without asking*. So there is no deployed URL that runs this phase's retrieval at all, let
alone one that runs a reranker. Measuring TTFT against the current deployment would produce a number
describing code from before the fusion existed — **the precise failure quick task 260822-rk7 records:
a probe that hides which build it actually hit produces numbers describing a configuration nobody
chose.**

Recorded now rather than discovered at the end of a reranker session, because it changes what the
session can conclude. The three honest options are named in the checkpoint below and none of them is
"run it locally and call it deployed".

### What is NOT claimed here

- **Not** that the reranker would have failed. It was never measured; the two ceiling checks say it
  has 13 questions to recover on the baseline pool and 20 on the fused one, and that remains an
  untested hypothesis rather than either a promise or a write-off.
- **Not** that `gate: fail — accept` is now forced. D-13 is a legitimate terminal state and it is one
  of the options put to the user, but it is a decision, not an arithmetic consequence of an expired
  token.
- **Not** that anything under `lib/rag/rerank/` exists. The directory was not created. The
  `tests/rag-boundary.test.mjs` "the reranker surface is empty today" assertion still holds and still
  passes, which is the correct state for a surface that has not shipped.

### § 6.1 AMENDMENT — the credential was supplied, the gate MOVED, and it is still shut

The user chose option **A** (ship the reranker, measure TTFT locally and label it local) and created
an `AI_GATEWAY_API_KEY`, which is present in `.env.local`. `.gitignore:5` covers `.env*.local`; the
value has not been read, printed, logged or written into any committed file, and nothing below quotes
it.

**The key authenticates. The account cannot be billed, so the Gateway refuses to serve.** The same
one-call probe, re-run twice for confirmation, now returns a *different* failure:

```
before the key   401  GatewayAuthenticationError   "No authentication provided."
after the key    403  GatewayInternalServerError
                      "AI Gateway requires a valid credit card on file to service requests.
                       Please visit … add-credit-card … to add a card and unlock your free credits."
```

**That difference is the whole diagnosis, and it is worth stating precisely because the two look
alike from a distance.** A 401 means the request carried no usable identity. A 403 with this body
means the identity is fine and the *account* is not provisioned to spend. The key the user created
works. Reproduced identically on two consecutive calls, so it is not a transient.

**No route around it exists inside the declared stack.** `rerank()` with a plain model string
resolves through the AI Gateway by design; the only alternative is a direct vendor provider, and
`node_modules/@ai-sdk/` holds `gateway`, `mcp`, `openai`, `provider`, `provider-utils` and `react` —
**no `@ai-sdk/cohere`** — and no `COHERE_*` credential exists in `.env.local`. Reaching Cohere
directly would mean adding a dependency and a second vendor account mid-phase, which is a stack
change, not an execution detail. `OPENAI_API_KEY` remains present and remains unused, for the reason
already recorded.

**`m` stays at 1 of 5. Nothing was scored. `lib/rag/rerank/` still does not exist** — writing an
untestable module against a service that returns 403 would produce a surface the boundary test must
then start policing, in exchange for no measurement.

**The likely cost, since it bears on the decision:** the message says adding a card *unlocks free
credits*. The measured requirement is a card on file, not a charge. The estimate for this plan's
whole reranker session is unchanged and small — 40 questions × 3 repeat runs ≈ 120 rerank calls,
roughly **$0.25** at list price, plausibly $0 against free credits.

---

## § 7. The gate-run budget, and what is deliberately left for 05-14 and 05-15

Stated now, because a plan that spends its budget without saying what it left behind hands the next
plan an arithmetic problem instead of a number.

**Spent by this plan: 1** (gate run 1, § 1 — the retroactive log of 05-10's fused 15/40).
**Remaining against the `m ≤ 5` cap: 4.**

Had gate run 2 been possible it would have taken the count to 2 and left 3. It was not, so the count
stands at 1 and **this plan will not spend another** — the only configuration left worth scoring is
the reranker, and it cannot be reached.

**One scoping point that must not be fudged, in either direction.** `05-SEARCH-SPACE.md` § 1 caps
*"measurements of `recall@5` on the frozen 40"*, and `gate-runs.md`'s own header repeats that scope.
**The held-out set of 05-14/05-15 is not the frozen 40.** On the letter of the rule it does not
consume `m`; its "exactly once" property is guaranteed by D-10 and by the runner's freeze check, not
by this budget. Both readings are recorded rather than one being adopted silently:

- **Letter:** the held-out run is a different population and costs 0 of the 4 remaining.
- **Spirit:** it is a `recall@5` measurement that the phase's verdict turns on, so it belongs in the
  ledger for completeness.

**The ruling: log it, and do not charge it against the frozen-40 cap.** The row carries its
population in the notes column so no future reader mistakes it for a fifth frozen-40 configuration.
Under either reading the practical answer is the same and there is no squeeze: **4 frozen-40
measurements remain and the phase needs at most one more** (a re-score of whatever configuration
ships, if 05-15 decides to disable the lexical arm — the one-line change 05-10 proved restores 23/40
exactly). Nothing downstream is budget-constrained.

**AMENDED after gate run 2 was spent: `m` is now 2 of 5, and 3 remain.** This plan spends no more.
Of the three, **05-14/05-15 need at most one** — a re-score of the configuration that actually ships
— and the held-out run is logged without being charged. **At least two will go unspent, and that is
the intended outcome rather than a shortfall.** `05-SEARCH-SPACE.md` § 1's whole argument is that
best-of-`m` selection inflates the reported number; `m = 2` means the 30/40 below was selected from
two candidates, not twenty, and the selection-bias correction that applies to it is correspondingly
small. The unspent budget is evidence and it is reported beside the gate number, exactly as EVAL-01
requires.

---

## § 8. GATE RUN 2 — the reranker. It reaches 30/40 and it FAILS THE DECLARED CRITERION.

**Said first, because the two halves of this result are routinely confused and only one of them is
the phase's question.**

> **The reranker works, unambiguously, and by a large margin: against the fused configuration it is
> `b = 15, c = 0, p = 0.0001` with non-overlapping confidence intervals.**
>
> **The shipped system still does not clear the bar this phase declared in advance.** `30/40` is the
> threshold number and `05-SEARCH-SPACE.md` § 5 — written before any of this data existed — says a
> net +7 is real *only if at most one question regresses*. **Three regressed.** `SUBGROUP REGRESSION`
> fires. The exact `p` is `0.0923`, which is **worse than the `b = 9, c = 2` case that file named in
> advance as "not distinguishable from noise".**
>
> These do not cancel. The first is about the lever; the second is about the system.

### 8.1 The headline, in EVAL-01 form. Never a bare `0.750`.

Against the accepted v1.0 baseline (`eval/baselines/base-40.json`):

```
before  vector, v1.0 baseline     23/40 = 0.575   Wilson 95% [0.422, 0.715]
after   fused + rerank top-20     30/40 = 0.750   Wilson 95% [0.598, 0.858]
b = 10   c = 3
exact two-sided McNemar p = 0.0923      pMid = 0.0574
intervals OVERLAP on [0.598, 0.715]
m = 2 configurations scored
```

Against the fused configuration, which isolates the reranker and is the only comparison in which one
variable moved:

```
before  fused RRF                 15/40 = 0.375   Wilson 95% [0.242, 0.530]
after   fused + rerank top-20     30/40 = 0.750   Wilson 95% [0.598, 0.858]
b = 15   c = 0
exact two-sided McNemar p = 0.0001      pMid = 0.0000
intervals DO NOT OVERLAP
no subgroup regression: every subgroup gained and none lost a question
```

**`recall@20` moved by exactly `+0.000` across that second comparison** — 35/40 before and after. That
is the invariant the implementation was built to make checkable: the reranker reordered the same
candidate set and invented nothing. Per fixture it holds too (`prilojenie-6` 0.900 → 0.900, НАП
0.850 → 0.850).

The full ladder, and the movement is not confined to the gate cutoff:

| | @1 | @5 | @10 | @20 | MRR@5 |
|---|---|---|---|---|---|
| vector baseline | 0.200 | 0.575 | 0.700 | **0.900** | 0.342 |
| fused RRF | 0.125 | 0.375 | 0.675 | 0.875 | 0.204 |
| **fused + rerank** | **0.550** | **0.750** | **0.850** | 0.875 | **0.617** |

`recall@1` nearly triples against the baseline, `0.200 → 0.550`. That is the opposite of the failure
mode plan 05-13 (d) told this plan to watch for — gold chunks moving *into* the window but *down* it,
making the model's job harder while recall improves. Here they move to the top.

### 8.2 Why it still fails: the three that regressed, and TWO OF THEM ARE NOT THE RERANKER'S

`SUBGROUP REGRESSION` fires on `concrete` (c = 2: `n01`, `n19`) and on `MAP_Guidance_BG.pdf`
(c = 2: the same two). The clause permits one.

| still lost | type | baseline rank | fused rank | +rerank rank | gold's vector rank in the fused list |
|---|---|---|---|---|---|
| `p6-10` | conceptual | 1 | 9 | **15** | **1** |
| `n01` | concrete | 1 | not retrieved | **not retrieved** | **null — not in the top 20 at all** |
| `n19` | concrete | 1 | not retrieved | **not retrieved** | **null — not in the top 20 at all** |

**`n01` and `n19` are fusion's losses, not the reranker's, and the distinction is mechanical rather
than interpretive.** Their gold chunks are absent from the fused top 20 entirely. **A reranker
reorders; it cannot promote a row that is not in the list.** The baseline retrieved both at rank 1
and `recall@20` on the baseline is 0.900 against the fused 0.875 — the fusion is what pushed them out
of the candidate pool, and no reranking of that pool can recover them.

**Only `p6-10` is the reranker's own loss**, and it is a clean one: the vector arm ranks its gold
chunk **first** inside the fused candidate list and the cross-encoder demotes it to position 15.

So the honest apportionment of the three regressions is **2 to fusion, 1 to the reranker** — and the
subgroup clause fires on the two that fusion caused. That is a fact 05-15 needs when it decides
whether the lexical arm ships, because a vector-plus-reranker configuration would very likely keep
`n01` and `n19`. It is **not measured**, it is inferred from the candidate pools, and it is labelled
as inference rather than promoted to a result.

### 8.3 Watching `c`, not `b`: what happened to RRF's eight losses

| RRF lost | type | baseline → fused → +rerank | outcome |
|---|---|---|---|
| `p6-02` | concrete | 3 → 9 → **1** | recovered |
| `p6-03` | concrete | 1 → 8 → **1** | recovered |
| `p6-10` | conceptual | 1 → 9 → **15** | still lost |
| `p6-12` | concrete | 5 → 6 → **1** | recovered |
| `p6-16` | conceptual | 3 → 8 → **1** | recovered |
| `n01` | concrete | 1 → — → **—** | still lost (not in the pool) |
| `n17` | concrete | 2 → 10 → **3** | recovered |
| `n19` | concrete | 1 → — → **—** | still lost (not in the pool) |

**Five of the eight recovered, four of them to rank 1.** Every one of the three that did not is
explained above.

And the ten questions gained against the baseline, with the same movement shown rather than a count:

| gained | type | baseline → fused → +rerank |
|---|---|---|
| `p6-06` | concrete | 9 → 9 → **1** |
| `p6-14` | conceptual | 11 → 11 → **4** |
| `p6-17` | conceptual | 6 → 7 → **1** |
| `p6-19` | concrete | 19 → 19 → **2** |
| `n02` | concrete | 20 → 6 → **1** |
| `n10` | conceptual | 18 → 14 → **5** |
| `n11` | conceptual | 19 → 7 → **1** |
| `n15` | conceptual | 9 → 11 → **1** |
| `n16` | conceptual | 19 → 20 → **1** |
| `n18` | concrete | **not retrieved** → 11 → **1** |

**Six of the ten are `conceptual`** — the population `05-OVERLAP-AUDIT.md` measured as carrying near-zero
lexical overlap and a 62.5 % miss rate, and the population the lexical arm was measured blind to
(conceptual recall@5 exactly 0.000 in 05-09). The conceptual subgroup moves `0.375 → 0.688`. **That
is the subgroup this milestone's premise could not reach and a cross-encoder can**, and it is the
single most useful sentence in this file for deciding what Milestone 1 ships.

**`n18` closes its own loop.** 05-09 measured it as retrieved by nothing in this system at any depth;
05-11 recorded a human watching RRF put it at fused position 1 from vector rank 33 and `/chat` answer
it correctly; here it is **rank 1 on the frozen instrument** with `n02` beside it. Both of the lexical
arm's two genuine wins are hits, and `attributeArm` attributes them `lexical-only`.

### 8.4 EVAL-06 on the reranked run — and the honest limit of the four-way rule

| attribution | n | ids |
|---|---|---|
| vector-only | 14 | `p6-02`, `p6-03`, `p6-04`, `p6-05`, `p6-07`, `p6-12`, `p6-13`, `p6-15`, `p6-16`, `p6-18`, `p6-20`, `n06`, `n09`, `n17` |
| lexical-only | **2** | `n02`, `n18` |
| both | 6 | `n07`, `n08`, `n12`, `n13`, `n14`, `n20` |
| `fusion-only` | **8** | `p6-06`, `p6-14`, `p6-17`, `p6-19`, `n10`, `n11`, `n15`, `n16` |

**THE `fusion-only` LABEL IS NOW WRONG AND IT MUST NOT BE READ AS "FUSION FINALLY DID SOMETHING".**
`attributeArm` is a four-way rule over two arms, written in 05-11 when the pipeline had two stages.
It classifies a hit as `fusion-only` when *neither arm ranked the gold chunk in its own top five* —
which, with a third stage in the pipeline, is the residual category **"fusion or the reranker"**.

The arms' own ranks are byte-identical between the fused run and this one (same SQL, same depths,
same terms), and on the fused run `fusion-only` was **0**. **So all eight of these are the
reranker's.** The number is right; the word is stale. Left uncorrected in code rather than changed
at the freeze: `attributeArm` is what `/search` renders, and editing a shared display rule in the
same commit as a freeze is how a page and a number start disagreeing. Recorded in
`deferred-items.md` as the fifth attribution value a future plan should add.

The lexical arm returned **zero rows on 9 of 40** questions, unchanged — that is a property of the
arm, not of the reranker.

### 8.5 Determinism — measured, not assumed. The reranker is not a source of noise.

This was the open question a hosted model raises in a phase whose title is *a deterministic
instrument*, and the instrument answered it:

- **`identical: 3/3 runs, 20/20 questions` on BOTH fixtures**, on the full HARN-01 identity key
  (rank plus all twenty ordered content hashes per question).
- **Zero differences across two independent processes an hour apart.** `prilojenie-6` was run twice
  — `ranAt 16:30:23Z` and `17:30:02Z`, separate Node processes — and every one of the 20 identity
  keys matched. **Six repeat runs in total on that fixture, all identical.**
- **0 retries across all 40 questions**, so no run was quietly reshaped by a rate-limit recovery.

**What this licenses, and what it does not.** It licenses: *on this corpus, this candidate set and
these queries, `rerank-v3.5` returned the same ordering every time it was asked.* It does **not**
license "cross-encoders are deterministic" as a general claim, and it does not make the reranker
part of HARN-01's guarantee — HARN-01 is a property of the harness, and this is a measured property
of a vendor that can change it without telling anyone. **The mitigation is the measurement itself:
`--repeat 3 --assert-identical` runs on every future gate run and will fail loudly the day it stops
being true.** That is a stronger position than the frozen-vector cache gave the embedding side,
which needed freezing precisely because it was measured NOT to reproduce (05-06: `p6-17`,
cosine 0.9914 against its own frozen vector).

### 8.6 Cost and latency — measured on the vendor's own units, and LOCAL, never labelled deployed

**Cost.** `meta.billed_units.search_units` = **1 per question**, 40 units for the 40-question gate
run, 120 across its three repeats. At Cohere's list rate that is **$0.001 per question** — a gate run
of 40 questions costs about **4 cents**, and the whole session including probes and the live arms was
under **$0.25**. Cost is not a reason to reject this lever.

**Vendor latency, measured on the spaced eval run (n = 40, 0 retries) — this is the intrinsic figure:**

| fixture | min | median | max |
|---|---|---|---|
| `prilojenie-6` | 321 ms | **349 ms** | 916 ms |
| НАП | 321 ms | **371 ms** | 550 ms |

**TTFT, measured LOCALLY against `npm run dev`. LABELLED LOCAL. This is NOT the deployed criterion.**

| configuration | n | median | p90 / max | runs over 2000 ms |
|---|---|---|---|---|
| local control, reranker **off** | 9 | **1337 ms** | 2354 ms | 1 |
| local, reranker **on** (run A) | 9 | **1421 ms** | 1807 ms | **0** |
| local, reranker **on** (run B, on the shipped code) | 9 | **1487 ms** | 2686 ms | 1 |

**The control is the point.** A local median cannot be compared to the deployed 1228 ms baseline, so a
same-machine, same-hour before/after pair was measured instead. **The reranker's cost is roughly
+85 to +150 ms at the median** — consistent with the ~350 ms vendor call partially overlapping other
work, and inside the run-to-run spread at n = 9.

**Run B's 2686 ms outlier is attributable and is not the model.** The dev log shows that request's
rerank call taking **4451 ms with 0 retries** — the trial key soft-throttling a burst, not a slow
cross-encoder. The spaced measurement above (max 916 ms over 40 calls) is what the model actually
costs. **The tail is a trial-key artefact and a production key would have to be re-measured.**

**ANTI-VACUITY, because a TTFT number from a build without the reranker would look identical:** the
dev server was started with `COGNEXA_RERANK=1` and its log carries **21 `[SEARCH] rerank
cohere/rerank-v3.5` lines with 0 failures** across the refusal run, and one per timing run. The
reranker demonstrably ran during every measurement quoted here. The first attempt at this measurement
did **not** — `next dev` refused to start a second server for this directory, the probe hit a
pre-existing server on another port, and every run returned `fetch failed`. That run was discarded
rather than interpreted.

### 8.7 Refusal, re-asserted rather than inherited — and it got one question worse

`npm run chat:refusal`, both arms in one invocation, against `npm run dev` with the reranker on.
**LOCAL.** Committed as `eval/baselines/refusal-rerank-local.json`.

| arm | 05-12 (no reranker) | this run (reranker on) |
|---|---|---|
| unanswerable refused | 6/6 — 0 gate 1, 6 gate 2 | **6/6 — 0 gate 1, 6 gate 2** |
| gate-1 control | PASS | **PASS** |
| **gate 1 false refusals — the number D-15 binds** | **0 of 14** | **0 of 14** |
| gate-2 false refusals | 4 of 14 | **5 of 14** |
| false-refusal ids | `n01`, `p6-04`, `xen2-01`, `xen2-04` | `n01`, `p6-02`, `p6-04`, `xen2-01`, `xen2-04` |

**This IS like-for-like** — same script, same fixture, same corpus, same tenant, differing only by the
reranker — which 05-12's comparison against v1.0 explicitly was not. **The reranker adds exactly one
gate-2 false refusal, `p6-02`.**

Three things about that, in order of importance:

1. **`p6-02` is one of the questions the reranker RECOVERED on the frozen 40**, from fused rank 9 to
   rank 1. So on the scoped eval it is a win and on the unscoped chat corpus the model abstained over
   it. Those are two different corpora (4 documents / 138 chunks against 6 / 144) and two different
   scopings, so they are not in contradiction — but the pair is worth carrying into 05-15.
2. **One question at n = 14 is not distinguishable from noise** and is not presented as a regression
   with a p-value attached to it. It is presented as what it is: an id, named.
3. **05-12's non-attribution stands and is not weakened.** `chat:refusal` makes no retrieval call by
   design, so it cannot say whether the gold chunk was in the model's context. The settling
   measurement named in `05-REFUSAL.md` § 8.3 is still not run and is still owed to 05-15.

**All 21 requests in this run genuinely reranked — 0 fallbacks** (the server was given a 6.5 s
spacing, which is harmless here because refusal is not a latency measurement and the run is not
timed). Without it the trial key's 10/min limit would have degraded part of the arm, which is exactly
what happened in the run that found the defect below.

### 8.8 The defect the local measurement found, which would have shipped

**A rerank failure broke the whole request.** Running `chat:ttft` against a rate-limited key, six
consecutive rerank calls returned 429 after their retry, `RerankError` propagated out of
`searchChunks`, and **six chat requests that would otherwise have refused correctly returned an error
instead.** The refusal arm read `0/6 refused`. A vendor rate limit had become a broken product
surface.

Fixed in `996d645` under deviation Rule 2: `searchChunks` catches it, logs the failure **class** only
— never the response body, which is where a credential ends up echoed into a log — and returns the
**fused order**, which is a real ranking this phase has measured end to end.

**THE PRODUCT DEGRADES; THE INSTRUMENT REFUSES.** `eval-retrieval.mjs` stops the run on a non-null
`rerank.failed`, because a gate run that scored some questions unreranked would stamp `reranker: on`
over a configuration that was partly off — the one thing a config stamp exists to make impossible.
Gate run 2 predates the fix and is unaffected: both fixtures exited 0, all 40 questions carry a
search unit, and retries totalled 0.

**This is the argument for measuring against a running server rather than reasoning about the code.**
Nothing in the type system, the 260 tests, the typecheck or the build would have caught it.

### 8.9 What this result is NOT

- **NOT `gate: pass`.** 30/40 is the threshold number and the pre-declared criterion in
  `05-SEARCH-SPACE.md` § 5 is not met: three questions regressed where the rule permits one, and
  `p = 0.0923` sits on the wrong side of the case that file named in advance as noise. The verdict is
  05-15's; this file reports the numbers that make it, and it does not soften them because the
  headline figure is the one everybody was hoping for.
- **NOT a shipped reranker.** It was measured on a **trial key that forbids production use**.
  `isRerankEnabled()` is `false` everywhere. **D-12's shipping half is OWED AND UNMET.**
- **NOT a deployed latency result.** Every TTFT and refusal figure above is LOCAL, and the deployed
  re-assertion is recorded as owed in `deferred-items.md` because no deployed build runs this phase's
  retrieval at all.
- **NOT a substitute for the held-out set.** 05-14 authors it and 05-15 runs it once. A 40-question
  number the implementation was tuned against cannot answer the question the held-out set exists to
  ask, and reaching the threshold here makes that *more* important rather than less.

---

## § 9. GATE RUN 3 — PRE-REGISTERED PREDICTIONS, written before the run

**This section was committed BEFORE gate run 3 executed.** `git log` on this file is the proof. The
point of writing it first is that a prediction recorded afterwards is a description, and this run is
being spent to *test a mechanism* rather than to look for a better number.

Configuration: **vector arm only (`p_query_terms` empty, AMENDMENT A-2) + `cohere/rerank-v3.5` over
the top 20.** Everything else unchanged.

### The mechanism this run tests

`rerank-v3.5` is a cross-encoder: **it scores each `(query, document)` pair independently.** A
document's final rank therefore depends only on *how many other documents in the pool out-score it* —
not on the pool's original order. So a change of pool is predictable to the extent that the pool's
membership is known, and it is: `base-40.json` holds the pure-vector top 20 for all forty questions.

### The five contested questions, with the arithmetic each prediction rests on

| id | vector rank | in vector top-20 pool | chunks the reranker scored ABOVE its gold (hybrid run) | of those, also in the vector pool | **prediction** |
|---|---|---|---|---|---|
| `n01` | 1 | **yes, at 1** | never scored — absent from the hybrid pool | — | **recovered**, but genuinely uncertain |
| `n19` | 1 | **yes, at 1** | never scored — absent from the hybrid pool | — | **recovered**, but genuinely uncertain |
| `p6-10` | 1 | yes, at 1 | **14** | **11** | **STILL LOST — around rank 12** |
| `n02` | 20 | yes, at 20 — by one slot | **0** | 0 | **recovered at rank 1** |
| `n18` | **null** | **ABSENT at any depth** | 0 | 0 | **LOST. Certain.** |

### Where this contradicts the instruction that authorised the run, and why the data wins

The coordinator's case for this run states that all three regressions are fusion's and that `p6-10`
*"entered at fused rank 15 and the reranker left it there"*. **The committed files say otherwise:
`p6-10`'s gold entered the fused pool at rank 9 and the RERANKER moved it to 15.** The reranker
scored fourteen chunks above it, and **eleven of those fourteen are in the vector-only pool too.**
Since the cross-encoder's score for a pair does not depend on the pool, those eleven will out-score
it again.

**So `p6-10` is predicted to stay lost, and the "all three recovered" expectation is predicted to be
wrong.** It is the one of the three the reranker has actually judged, and it judged it eleventh at
best. My own earlier write-up said `p6-10` was the reranker's loss; that stands, and A-2's
justification is corrected here rather than in the amendment, because the amendment's *other*
argument — that `n01` and `n19` are evicted by fusion and that the vector pool is the larger target
— is sound and is what carries the run.

### The predicted result, as a number, before it is known

- **31/40**, from 30 − `n18` + `n01` + `n19`, with `p6-10` still lost and `n02` retained.
- **Range 29–32.** `n01` and `n19` carry the real uncertainty: their gold chunks have never been
  scored by this reranker, so it may demote them exactly as it demoted `p6-10`'s.
- **Regressions against the v1.0 baseline: 1** (`p6-10`). Losing `n18` is **not** a regression — its
  baseline rank is `null`, so it was never a baseline hit; it is a forfeited *gain*.
- **Therefore § 5's at-most-one-regression clause is predicted to be SATISFIED**, which is the
  criterion this run is being spent on. The threshold is not the question; the clause is.

**If the result is 31/40 with one regression, the prediction is confirmed and the freeze goes here.
If `n01` and `n19` do not recover, the prediction is refuted, gate run 3 is a worse configuration
than gate run 2, and the freeze goes back to the hybrid — with both numbers recorded side by side
and neither deleted.**

---

## § 10. GATE RUN 3 — the result. 32/40, and the first configuration to satisfy § 5.

**All five pre-registered predictions were confirmed, including the one that contradicted the
instruction authorising the run.**

| id | prediction (committed at `5ffb765`) | outcome | |
|---|---|---|---|
| `n01` | recovered, uncertain | **rank 2 — hit** | ✔ |
| `n19` | recovered, uncertain | **rank 2 — hit** | ✔ |
| `p6-10` | **still lost, around rank 12** | **rank 14 — miss** | ✔ |
| `n02` | recovered at rank 1 | **rank 1 — hit** | ✔ |
| `n18` | lost, certain | **not retrieved** | ✔ |

`p6-10` is the one that mattered. The instruction that authorised this run predicted all three
regressions would be recovered; the committed data said `p6-10` would not be, because the reranker
had already scored fourteen chunks above its gold and eleven of those fourteen sit in the vector pool
too. **It came back at rank 14.** A cross-encoder scores pairs independently, so changing the pool
could not change its verdict on that document — only its competition. That is now a measured
property of this lever rather than an argument about it.

### The headline, in EVAL-01 form, against both references

**Against the accepted v1.0 baseline:**

```
before  vector, v1.0 baseline        23/40 = 0.575   Wilson 95% [0.422, 0.715]
after   vector + rerank top-20       32/40 = 0.800   Wilson 95% [0.652, 0.895]
b = 10   c = 1
exact two-sided McNemar p = 0.0117      pMid = 0.0063
intervals OVERLAP on [0.652, 0.715]
m = 3 configurations scored
```

**Against gate run 2 (hybrid + rerank), which is the honest comparison for choosing between them:**

```
before  hybrid + rerank              30/40 = 0.750   Wilson 95% [0.598, 0.858]
after   vector + rerank              32/40 = 0.800   Wilson 95% [0.652, 0.895]
b = 3 (n01, n04, n19)   c = 1 (n18)
exact two-sided McNemar p = 0.6250      pMid = 0.3750
```

**THE TWO CONFIGURATIONS ARE NOT DISTINGUISHABLE FROM EACH OTHER.** `p = 0.6250` on four discordant
pairs. Nobody should read `0.800` as "better than `0.750`" on the strength of two questions. **What
separates them is not the size of the number, it is the pre-declared clause.**

### Why this one is frozen: § 5, not the threshold

`05-SEARCH-SPACE.md` § 5, written at step 2 before any retrieval code existed:

> reaching the gate needs a net of **+7**. At net +7 the result is real **only if at most one
> question regresses**.

| | gate run 2 (hybrid + rerank) | **gate run 3 (vector + rerank)** |
|---|---|---|
| recall@5 | 30/40 = 0.750 | **32/40 = 0.800** |
| `b` / `c` vs baseline | 10 / **3** | 10 / **1** |
| exact McNemar `p` | 0.0923 | **0.0117** |
| § 5's at-most-one clause | **VIOLATED** | **SATISFIED** |
| `SUBGROUP REGRESSION` | fires (concrete c=2, НАП c=2) | **does not fire — satisfied on every subgroup** |
| `recall@20` vs baseline | 0.875 (−0.025) | **0.900 (+0.000)** |

`recall@20` at `+0.000` says the reranker reordered **the baseline's own candidate pool** and nothing
was lost from it — the cleanest form of the invariant this implementation was built to make
checkable.

**`p = 0.0117` also clears the trap § 5 set in advance.** That section warned that `b=9, c=2` prints
the same `30/40` and gives `p ≈ 0.065`, "not distinguishable from noise". Gate run 2 landed at
`0.0923`, worse than the warning case. Gate run 3 is a factor of eight below it.

### What it costs, and the cost was accepted before the run rather than discovered by it

**`n18` is gone.** AMENDMENT A-2 recorded this before the run: its gold chunk has no vector rank at
any depth, so a vector-only pool cannot contain it. This is the question 05-09 measured as retrieved
by nothing else in this system, that 05-11 recorded a human watching RRF lift from vector rank 33 to
fused position 1, and that the same human verified end to end through `/chat` with a correct
citation. **The frozen configuration cannot answer it.**

Recorded plainly because the phase's own rule is that the two facts about fusion may not be used to
soften each other. Fusion is an aggregate regression **and** it is the only path to `n18`. Freezing
the vector-only configuration is choosing the aggregate and paying for it with that question, on a
40-question fixture where it is worth 2.5 points and where a human has seen what it is worth to a
customer.

`n02` — the lexical arm's other unique win, at vector rank 20 — **survives**, at rank 1. It was
inside the pool by a single slot.

### The subgroup picture, which is the reason this is not merely a bigger number

| subgroup | n | baseline → frozen | b | c |
|---|---|---|---|---|
| `concrete` | 24 | 0.708 → **0.875** | 4 | **0** |
| `conceptual` | 16 | 0.375 → **0.688** | 6 | 1 (`p6-10`) |
| `prilojenie-6.pdf` | 20 | 0.600 → **0.750** | 4 | 1 |
| `MAP_Guidance_BG.pdf` | 20 | 0.550 → **0.850** | 6 | **0** |

**The conceptual subgroup nearly doubles, 0.375 → 0.688.** That is the population `PROJECT.md` and
the v1.0 error analysis said the misses cluster on, that `05-OVERLAP-AUDIT.md` measured as carrying
mean overlap 0.0229, and that 05-09 measured the lexical arm as scoring **exactly 0.000** on. **The
milestone's premise was that lexical matching would reach those questions. It could not, and this
phase measured that twice. A cross-encoder does.** Six of the ten gained questions are conceptual.

Both documents improve, so the "helps parliamentary legalese, hurts tax prose" failure — checkable
per document for the first time since this plan's Task 1 — does not fire in either direction.

### EVAL-06 on the frozen run, and the label is now doubly stale

vector-only **22**, lexical-only **0**, both **0**, `fusion-only` **10**; the lexical arm returned
zero rows on **40 of 40** questions, which is the arm being off and is the anti-vacuity check for
this configuration rather than a finding.

**There is no fusion in this configuration at all** — one arm cannot be fused with anything — so the
ten rows `attributeArm` calls `fusion-only` are, without ambiguity, **the reranker's**. § 8.4 already
recorded that the four-way rule predates the third pipeline stage; here the residual class has only
one possible cause. The count is right and the word is wrong, and the fix is deferred rather than
made at the freeze, for the reason `deferred-items.md` gives.

### Determinism, again, on a different pool

`identical: 3/3 runs, 20/20 questions` on **both** fixtures, on the full ordered identity key. Nine
repeat runs across three configurations now, all identical. Anti-vacuity for the arm being off:
`[SEARCH] terms 0 (lexical arm OFF)` on **60 of 60** calls per fixture, zero calls with a non-empty
term list, and `configStamp.lexicalArm = 'off'` in both results files.

### The budget after this run

**`m` = 3 of 5. Two remain, and this plan spends neither.** 05-14/05-15 need at most one — a
re-score of whatever ships, if anything changes — and the held-out run is logged without being
charged against the frozen-40 cap (§ 7). **The 32/40 was selected from three candidates, not twenty**,
and that is reported beside it as EVAL-01 requires.

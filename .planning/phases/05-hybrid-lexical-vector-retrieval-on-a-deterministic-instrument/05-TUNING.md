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

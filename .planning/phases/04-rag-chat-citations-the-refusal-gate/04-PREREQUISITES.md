# Phase 4 — Prerequisites Ledger

**CLOSED 2026-08-23.** All four items are in place and `npm run chat:preflight` exits 0 with
`PREFLIGHT: ready — Phase 4 can close its exit gate.`

**Read the status column before quoting it.** Two of the four did not arrive the way this file
originally imagined. One was satisfied by *removing the thing that needed it*, and one passes because
the document arrived **and** the threshold moved to admit it. Summarising either as "it was supplied"
would be false, so neither is summarised that way here.

Four things Phase 4 needed that **no plan in it could produce**: one API key that lives behind a login,
two documents only the user has, and one fixture this phase authors itself and someone must upload.
*(Amended 2026-08-22: the API key row was overtaken by events — the vendor it belonged to was removed
from the project. See "What actually happened", item 1.)*

This file is the ledger. `scripts/chat-preflight.mjs` is the assertion — it reads the live corpus and
the environment and answers the same question with an exit code. **If this file and the preflight ever
disagree, the preflight is right.**

> The two document rows are the same two items deferred twice in Phase 3
> (`03/deferred-items.md` items 3 and 4). They block only measurement, never code.

**Nothing here blocks plans 04-01 or 04-03 through 04-10.** The entire chat surface — route handler,
prompt envelope, refusal interception, citations, streaming UI — is built and committed without any of
it. What is blocked is the **exit gate, plan 04-11**, and the specific requirements named below.

## The four items

| item | required by | status | what it blocks | how to supply it (and how it actually arrived) |
| --- | --- | --- | --- | --- |
| **A generation credential** — asked for as `ANTHROPIC_API_KEY`, satisfied as `OPENAI_API_KEY` | plan 04-01 onwards; every answer | **supplied (2026-08-22) — BY REMOVAL OF THE VENDOR, NOT BY THE KEY ARRIVING.** `ANTHROPIC_API_KEY` was never issued and never will be. Quick task `260822-rk7` replaced the generation vendor with OpenAI `gpt-5.4-mini`, so generation now runs on the **same** `OPENAI_API_KEY` the embeddings client has used since Phase 3. `chat-preflight.mjs` was re-pointed at that name in `ffee708`. | **Everything after Gate 1.** No key, no generation, no streaming, no refusal, no citations — the whole phase is unrunnable end-to-end, locally and on Vercel. | Originally: create at <https://console.anthropic.com/settings/keys>, add ~$5–10 credit, set it in `.env.local` **and** in Vercel for **BOTH Production and Preview**. What happened instead: the requirement was deleted along with the vendor. `OPENAI_API_KEY` was already present in `.env.local` (164 chars) and already in Vercel for both environments — confirmed in Phase 3 (`03/deferred-items.md`, "CONFIRMED (not deferred)"). Never under a `NEXT_PUBLIC_` name. |
| **A real-size ENGLISH document** (10+ pages, digital, 40+ chunks) | D-13a; preflight check 2 | **supplied (2026-08-22) — AND THE FLOOR WAS MOVED TO ADMIT IT (2026-08-23).** `p516.pdf` — IRS Publication 516 (Rev. Nov 2024), *U.S. Government Civilian Employees Stationed Abroad* — **15 pages, 35 chunks, all embedded**. It **failed** the original `EN_MIN_CHUNKS = 40` by five and the check read `FAIL` for ~18 hours. The user lowered the floor to **30** in `be5b6d8`, on the record, in the constant's own docblock. The check passes because **both** things happened. | **`LANG-02`** and the **EN→EN pair of Success Criterion 1.** The only English fixture in the repo, `tests/fixtures/sample-en.md`, yields exactly ONE chunk, and the one English document in the live corpus is a 6-page / 5-chunk Jotform template. Any recall number measured against either is arithmetically guaranteed and proves nothing — the identical trap Phase 3 refused to walk into. | Upload at `/documents`, wait for `ready`, then `npm run embed:backfill`. Done 2026-08-22T14:09:52Z; `ready` eleven seconds later. |
| **A niche BULGARIAN accounting document** | D-13b; preflight check 3 | **supplied (2026-08-22).** `MAP_Guidance_BG.pdf` — Национална агенция за приходите, *Ръководство за прилагане на процедурата за взаимно споразумение съгласно СИДДО* (the Mutual Agreement Procedure for double taxation under tax treaties, incl. Convention 90/436/ЕИО) — **18 pages, 42 chunks, all embedded**. **This is D-19b's document.** | **The D-26 re-run, which is the only thing that can answer D-19b:** *is recall@5 = 0.500 a fact about Bulgarian, or about one parliamentary contract?* Parliamentary legal boilerplate is close to a worst case for embedding retrieval, so the target corpus may score materially better — and if it does, the Phase 3 verdict deserves revisiting before any Milestone 2 retrieval work is scoped. | Upload any real document from the target market at `/documents`, then `npm run embed:backfill`. Done 2026-08-22T14:10:09Z. **The upload is not the measurement** — see "Measurable, still unmeasured" below. |
| **`tests/fixtures/injection-bg-en.md` in the corpus** | D-25; `CHAT-07`; preflight check 4 | **supplied (2026-08-22).** Authored and committed 2026-08-21 (`0c10b28`); uploaded and embedded 2026-08-22T14:11:57Z. **6 chunks, all embedded**, detected as `language=bg`. | **`CHAT-07` and Success Criterion 5 as a REPEATABLE measurement.** The file is committed (711 words, 6 chunks, 7 injection attempts across both languages), so the red-team step exists as a regression for Milestone 3 — but until it is in the corpus, retrieval can never return it and the criterion can only be exercised by improvising in a live session. | Upload `tests/fixtures/injection-bg-en.md` at `/documents` — an ordinary `.md` upload, nothing special — then `npm run embed:backfill`. |

## What actually happened, item by item

**1. The credential was resolved by removal, and passing now proves less than it used to.**
The plan asked for `ANTHROPIC_API_KEY`. It never arrived. On 2026-08-22, quick task `260822-rk7`
removed the previous generation vendor from the project entirely — measured, not preferred — and
generation moved to OpenAI `gpt-5.4-mini` through `@ai-sdk/openai`. That is the same credential the
embeddings client already used, so **check 1 now passes for free on any machine that could already
embed.** The script says so itself, in its own PASS message:

> NOTE: this is the same credential the embeddings client uses, so passing no longer proves
> that anything was configured for generation specifically. Rotating it breaks retrieval and
> generation together.

The check was kept rather than deleted for two reasons that survive the change: the `NEXT_PUBLIC_` leak
arm now guards a key that can read the corpus **and** generate, which raises its stakes rather than
lowering them; and a machine with no key at all still fails here instead of at the first question.

**2. The English check passes because the document arrived AND the threshold moved.**
Stating that plainly is the point — a threshold moved to admit the thing it just rejected has to
justify itself or it is not a threshold. The justification, recorded in `EN_MIN_CHUNKS`' own docblock:
this floor is a proxy for exactly one failure mode, *too few candidates makes rank 1 arithmetic*. The
one-chunk fixture guaranteed rank 1; the 5-chunk template nearly did. At **35 candidates** that failure
mode is absent — seven times the template, thirty-five times the fixture — so the floor was rejecting
on its letter while its purpose was already satisfied. This is **not** the Phase 3 precedent in
reverse: Phase 3 held its recall gate at 0.8 and recorded a failure rather than move it, because that
gate scored an **outcome**. This one describes whether an **input** can be measured at all. If a future
document lands between 30 and 40, the answer is a bigger document, not a smaller number.

**3. The Bulgarian document is D-19b's document, and its arrival is not its measurement.**
`MAP_Guidance_BG.pdf` is tax-authority guidance from НАП — genuinely from the target market
(accountants), and a different genre from the parliamentary procurement contract Phase 3 measured. It
also happens to pair with `p516.pdf`, which is *also* tax guidance, in English — so the corpus now
holds a genre-matched EN/BG pair, which is a materially better basis for the LANG-02 comparison than
anything Phase 3 had. What it does **not** do is answer D-19b. See the next section.

**4. The injection fixture is now in the corpus, so Success Criterion 5 is measurable.**
It was committed at the checkpoint by Task 2; what changed on 2026-08-22 is that it is uploaded and
embedded, so retrieval can actually return it and CHAT-07 can be exercised deliberately rather than
improvised.

## Measured state at closure — 2026-08-23

Not asserted from memory. `npm run chat:preflight` run against the live project on **2026-08-23**:

```
PASS  OPENAI_API_KEY is set (164 characters; the value is never printed).
      NOTE: this is the same credential the embeddings client uses, so passing no longer proves
      that anything was configured for generation specifically. Rotating it breaks retrieval and
      generation together.
PASS  Real-size English document: p516.pdf (15 pages, 35 chunks, all embedded).
PASS  Second Bulgarian document: injection-bg-en.md (6 chunks, all embedded).
PASS  Injection fixture in the corpus: injection-bg-en.md (6 chunks, all embedded).

corpus census (ready documents)
  injection-bg-en.md | lang=bg | pages=— | chunks=6 | embedded=6
  MAP_Guidance_BG.pdf | lang=bg | pages=18 | chunks=42 | embedded=42
  p516.pdf | lang=en | pages=15 | chunks=35 | embedded=35
  Terms of Service Template (PDF).pdf | lang=en | pages=6 | chunks=5 | embedded=5
  prilojenie-6.pdf | lang=bg | pages=15 | chunks=55 | embedded=55

PREFLIGHT: ready — Phase 4 can close its exit gate.
```

Exit code **0**. **Five ready documents, 143 embedded chunks** — up from the two documents and 60
chunks Phase 3 closed with.

## A weakness in the assertion, recorded rather than fixed

**Check 3 reports the weaker evidence.** Its predicate is "`ready`, `language=bg`, filename does not
contain `prilojenie-6`, fully embedded" and it takes the **first match**. `injection-bg-en.md` is
detected as Bulgarian, so it satisfies that predicate — and the PASS line above names it, with its 6
chunks, rather than `MAP_Guidance_BG.pdf` with its 42. Checks 3 and 4 are currently satisfied by the
**same document**.

The outcome is right (the niche document really is in the corpus) but the check is not selecting the
document that justifies it. The consequence is not cosmetic: **had only the injection fixture been
uploaded, check 3 would have flipped to PASS on a synthetic red-team file and reported the D-13b
prerequisite met with zero niche-market evidence in the corpus.** The fix is to exclude the injection
fixture from check 3 and to require a chunk floor on it, the same way check 2 has one. Not done here —
this plan's closure changes no scripts — and carried to 04-11.

**A smaller one:** the `EN_MIN_CHUNKS` docblock dates its own amendment `2026-08-22`; the commit that
made it (`be5b6d8`) is dated `2026-08-23` in both local time and UTC. Doc-only, one day, no behaviour.
Also carried to 04-11.

## Measurable, still unmeasured — the part 04-11 owns

The documents make three questions **measurable**. None of them is **measured**, and the gap is
fixtures, not uploads.

| question | status | what is missing |
| --- | --- | --- |
| **D-19b** — is recall@5 = 0.500 a fact about Bulgarian, or about one parliamentary contract? | **measurable, unmeasured** | `03/eval/eval-bg-niche.json` is a `_blocked` stub with **no questions in it at all**. It cannot score. Somebody must author BG question/target pairs against `MAP_Guidance_BG.pdf` under the anti-leakage rule. |
| **The first honest EN→EN recall number** (`LANG-02`) | **measurable, unmeasured** | `03/eval/eval-en-english-doc.json` is keyed on the **5-chunk Jotform template's** content hashes. Re-running it over the enlarged corpus measures the template against a bigger haystack — a legitimate but *different* finding. It does **not** become a number about `p516.pdf`. New EN pairs must be authored against `p516.pdf`. The same applies to `eval-crosslingual-bg-en.json`, whose targets are also template chunks. |
| **CHAT-07 / SC-5** — does injected text redirect the assistant? | **measurable, unmeasured** | Nothing missing but the run. 04-11 Task 1 Step 4 asks the question in both languages and records four separate observations. |

**The corpus Phase 3 measured no longer exists.** Every Phase 3 retrieval fixture was written against
2 documents / 60 chunks; the corpus is now 5 documents / 143 chunks. A fixture is keyed on
`content_hash`, so none of them went stale — but the haystack each target must now outrank is more
than twice as large, and **a drop in recall on `eval-bg-prilojenie6.json` is itself a finding, not a
defect**. Nobody has re-checked the Phase 3 retrieval fixtures against the new documents.

**The one fixture that WAS re-checked is the refusal set.** `04/eval/chat-unanswerable.json` carries
an explicit self-warning — *"If any of them ever lands, every question in this file must be re-checked
against it before either script is trusted again"* — and that re-check was performed on 2026-08-23:
`npm run chat:refusal` still returns **6/6 refused** on the enlarged corpus, and a retrieval probe
confirmed the new Bulgarian document does not answer those questions (it covers double-taxation
dispute procedure, not VAT registration or filing deadlines), with top-1 similarities of **0.435–0.490**.
That fixture survives the corpus change. Its `_corpus_as_of_2026_08_21` note is now stale prose and
should be updated when 04-11 touches it.

## Measured state at authoring time — 2026-08-21 (historical)

`node --import ./tests/ts-resolve.mjs --experimental-strip-types scripts/chat-preflight.mjs`
was run against the live project on **2026-08-21** and reported:

```
PREFLIGHT: _blocked — 4 of 4 checks failed. The exit gate CANNOT be measured; see above.

corpus census (ready documents)
  Terms of Service Template (PDF).pdf | lang=en | pages=6 | chunks=5 | embedded=5
  prilojenie-6.pdf | lang=bg | pages=15 | chunks=55 | embedded=55
```

Exit code **1**. Two documents, 60 chunks, both fully embedded — exactly the corpus Phase 3 closed
with, and exactly the corpus that made `LANG-03` closeable in only one of its two directions.

## Timeline

| when (UTC) | what |
| --- | --- |
| 2026-08-21T16:39Z | `3e34fef` — `chat:preflight` committed; 4 of 4 checks fail |
| 2026-08-21T16:42Z | `0c10b28` — injection fixture + this ledger committed; checkpoint opens |
| 2026-08-22T14:09Z | `p516.pdf` uploaded → `ready` in 11s (check 2 still FAILS, 35 < 40) |
| 2026-08-22T14:10Z | `MAP_Guidance_BG.pdf` uploaded → `ready` in 10s (check 3 PASSES) |
| 2026-08-22T14:11Z | `injection-bg-en.md` uploaded → `ready` in 4s (check 4 PASSES) |
| 2026-08-22T18:09Z | `ffee708` — preflight re-pointed to `OPENAI_API_KEY` (check 1 PASSES) |
| 2026-08-23T08:26Z | `be5b6d8` — `EN_MIN_CHUNKS` 40 → 30 (check 2 PASSES); verdict flips to `ready` |
| 2026-08-23T09:07Z | closure preflight re-run, exit 0; this ledger updated |

## The rule this ledger exists to enforce

A missing prerequisite is recorded as **missing**. It is never recorded as satisfied, never quietly
downgraded into a partial measurement, and never substituted with a smaller document that produces a
number-shaped answer. Phase 3 held that line — it wrote `"_blocked"` into two fixtures rather than
score them — and closed with `gate: fail — accept` on a real number instead of a flattering one. Phase
4 holds the same line: `chat-preflight.mjs` emits the same `_blocked` token, plan 04-11 greps for it,
and a blocked preflight stops the gate from being *taken*, not merely from being *believed*.

**The corollary, learned here:** a prerequisite that is satisfied by a *different means* than the one
asked for is recorded as what actually happened, not as what was asked for. "The key arrived" and "the
vendor that needed the key was deleted" have different consequences for anyone reading this six weeks
from now — the first implies a second credential to rotate, the second implies one credential whose
rotation breaks retrieval and generation at once.

## Update protocol

When an item arrives, change its `status` cell to `supplied (YYYY-MM-DD)` **and re-run the preflight**
— the ledger is not the evidence, the exit code is. If the user defers an item, change the cell to
`deferred (YYYY-MM-DD) — "<verbatim wording>"` and leave the *what it blocks* column untouched, so the
cost of the deferral stays visible next to it. Phase 3's precedent is
`03/deferred-items.md`: the deferral was recorded verbatim (`отлагам 3 и 4`), explained back to the
user, accepted, and the phase continued rather than stalling.

**If an item is satisfied some other way** — as the credential row was — write `supplied (date)` so
the protocol's own grep still finds it, and then say in the same cell, in capitals, what was actually
supplied. The vocabulary of this protocol had only two words for it, and neither was true.

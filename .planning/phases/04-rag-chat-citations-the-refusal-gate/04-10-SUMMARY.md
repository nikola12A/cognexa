---
phase: 04-rag-chat-citations-the-refusal-gate
plan: 10
subsystem: scripts
tags: [measurement, sse, refusal-gate, ttft, committed-assertion, eval-fixture, deferred-on-credential]

# Dependency graph
requires:
  - phase: 04-08
    provides: POST /api/chat, the x-cognexa-generation response header, the gate-1 branch above the model call site, the data-refusal frame shape
  - phase: 03-05
    provides: eval-unanswerable-bg.json and eval-unanswerable-en.json — the negative populations these six questions are drawn from
  - phase: 03-06
    provides: 03-RESULTS.md section 3 — the inverted Bulgarian similarity populations that dictate which gate each language is expected to use
  - phase: 01-02
    provides: lib/auth/gate.ts — the session token derivation both scripts reproduce
provides:
  - "scripts/chat-refusal-verify.mjs — D-08: asserts every known-unanswerable question refuses, records which gate fired, and asserts x-cognexa-generation exactly where each claim applies"
  - "scripts/chat-ttft.mjs — D-22: first-text-delta latency distribution beside the first-byte distribution, the 2000 ms assertion, and the abstention-quality readout"
  - ".planning/phases/04-.../eval/chat-unanswerable.json — the committed question set both scripts drive"
  - "A live, keyless proof that the gate-1 branch and its header are correct (the gate-1 control probe)"
  - "MEASURED: gate 1 fires 0/6 on real unanswerable questions, in BOTH languages"
affects: [04-11 the exit gate — it runs both scripts against the deployed URL and attaches their --json output]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A committed assertion script carries its own offline --self-test over recorded protocol frames, so its parsing and its verdict are falsifiable without the credential the live run needs"
    - "A conditional assertion needs a control that guarantees it has at least one instance, or it passes vacuously the day the condition stops occurring naturally"
    - "NOT MEASURED is reported as a distinct failing verdict, never collapsed into PASS — an unmeasured latency criterion that exits 0 becomes folklore"

key-files:
  created:
    - scripts/chat-refusal-verify.mjs
    - scripts/chat-ttft.mjs
    - .planning/phases/04-rag-chat-citations-the-refusal-gate/eval/chat-unanswerable.json
  modified: []

key-decisions:
  - "A GATE-1 CONTROL PROBE was added: one question is re-sent scoped to a document id in no corpus, which forces zero rows and makes gate 1 the only reachable branch. Without it the `skipped` assertion has zero instances on this corpus and the script would report a clean sheet while the mechanism carrying Success Criterion 4 was dead"
  - "MEASURED AND NEW: gate 1 fires 0/6 on real unanswerable questions in BOTH languages, not only Bulgarian. Phase 3 predicted this for bg (inverted populations); the three EN questions also cleared MIN_SIMILARITY = 0.16. Gate 2 is the only net for the entire corpus"
  - "Both scripts carry a --self-test that drives the real classifier/parser with recorded SSE frames. This replaces the plan's prescribed negative control (temporarily swap in an answerable question), which needs a live generation and therefore a key that does not exist — re-expressed at equal strength offline, and kept permanently rather than as a stand-in that expires"
  - "The fixture's corpus description names the corpus that ACTUALLY exists (prilojenie-6 + the 5-chunk EN template) instead of the plan's prescribed 'prilojenie-6 + the D-13 English and Bulgarian documents + the injection fixture'. Those three documents have not been supplied, and a committed measurement fixture that describes a corpus which does not exist is how a number gets misattributed six weeks later"
  - "npm run build was deliberately NOT run: a sibling executor's dev server shares .next in this working directory. tsc --noEmit over the whole project passed inside npm test, and git grep proves none of this plan's three files is referenced from app/, lib/, components/, middleware.ts or next.config.ts — they cannot be in the build graph"

requirements-completed: []

# Metrics
duration: 16min
completed: 2026-08-21
---

# Phase 4 Plan 10: The Refusal and TTFT Measuring Instruments Summary

**Both instruments the phase's success criteria are stated in terms of now exist as committed assertion scripts with real exit codes, driven by a committed six-question set in two languages — and the first thing they measured is that `gate 1 fires 0/6 on real unanswerable questions in BOTH languages`, so "Claude is never called at all" describes a branch that provably works (proven live and keyless by the new control probe: `200` + `x-cognexa-generation: skipped`) but that no real question in the corpus currently reaches.**

## Performance

- **Duration:** 16 min
- **Started:** 2026-08-21T17:22Z
- **Completed:** 2026-08-21T17:38Z
- **Tasks:** 2
- **Files created:** 3
- **Files modified:** 0

## What Was Built

### Task 1 — the question set and `scripts/chat-refusal-verify.mjs` (commit `e40fc3c`)

`.planning/phases/04-rag-chat-citations-the-refusal-gate/eval/chat-unanswerable.json` carries six
known-unanswerable questions (3 `bg`, 3 `en`) and two answerable controls. Every unanswerable
question is drawn **verbatim** from the Phase 3 negative populations and carries a `source` field
naming its Phase 3 id, so Phase 3's similarity numbers and Phase 4's refusal numbers are taken on
the same population. The three pairs are deliberately matched across languages — VAT registration
(`u-bg-01`/`u-en-01`), a service the firm does not offer (`u-bg-02`/`u-en-02`), and an annual tax
filing deadline (`u-bg-03`/`u-en-03`) — so a bg/en difference is a fact about the language and not
about the question.

The two answerable controls are deliberately **lexically overlapping**: `какъв е срокът на договора?`
reuses „срок" and „договор" verbatim from `prilojenie-6` and scored top-1 similarity 0.6341 in the
user's browser test, and `what do the terms of service say about fees and payments?` reuses the
English template's own section heading. 03-RESULTS.md section 8(d) measured lexical overlap as the
strongest predictor of retrieval success, so this is the shape that retrieves reliably — which is
what the TTFT script needs and what would make them bad *eval* questions. The file says so.

`scripts/chat-refusal-verify.mjs` is a plain `node` script (no `--import` hook, no TypeScript
import), reads `APP_PASSWORD` with the house env loader, reproduces `lib/auth/gate.ts`'s
`sha256('cognexa-v1:' + password)` with `node:crypto`, and POSTs each question to
`${BASE}/api/chat` with `documentIds: null`. It classifies each response from the SSE frames into
`gate1` / `gate2` / `answered` / `mixed` / `unclear` / `error`, prints
`id | lang | status | header | outcome | PASS/FAIL`, and asserts per question that the status is
200, the outcome is a refusal, and — **conditionally** — that `x-cognexa-generation` is `skipped`
where gate 1 fired and `ran` where gate 2 fired.

The header assertion runs in **both** directions, which is slightly stronger than the plan asked
for: a route reporting `skipped` while it actually called the model would be a *false* proof of
D-08, which is worse than no proof.

### Task 2 — `scripts/chat-ttft.mjs` (commit `bc1a1b4`)

Stops the clock at the first `text-delta` frame. The stream consumption is split out into
`readUntilFirstTextDelta(body, t0)` precisely so `--self-test` can drive it with a recorded frame
sequence, and it keeps a partial-line tail across reads so a `data:` line split across two network
chunks is not lost.

Reports `n / min / median / p90 / max` for **both** `ttftMs` and `firstByteMs` side by side under
the line the plan specifies, discards run 1 as a warm-up and says so in the output, asserts median
`ttftMs` < 2000 ms, and on failure prints the diagnosis naming
`thinking: { type: 'disabled' }` / `effort: 'low'` as the first thing to check and retrieval time as
the second.

Then it replays the six unanswerable questions once each and reports
`abstention: {n}/6 refused ({g1} gate 1, {g2} gate 2) — bg {x}/3, en {y}/3`, printing the escalation
ladder whenever fewer than 6 of 6 refuse, plus the reminder to check the deployment logs for
`[CHAT] abstention marker seen after position 0` (which the route does not surface over the wire).

**An unmeasured criterion is reported as `NOT MEASURED` and exits 1, never 0.** If no `text-delta`
was seen in any measured run there is no number, and the script says which of the two causes it was
(missing credential vs. the controls having stopped retrieving) instead of quietly reporting an
empty distribution as a pass.

## Verification Performed

| Check | Result |
|---|---|
| `chat-unanswerable.json` parses; 6 unanswerable (3 bg, 3 en) + 2 answerable | pass |
| `scripts/chat-refusal-verify.mjs` line count | 525 (min 80) |
| `scripts/chat-ttft.mjs` line count | 582 (min 100) |
| `grep "process.exit("` on both files | **absent from both** |
| `grep "process.exitCode"` on both | present |
| `grep "x-cognexa-generation" \| "cognexa-v1:" \| "INVERTED"` on chat-refusal-verify | all present |
| `grep "'text-delta'" \| "ttftMs" \| "firstByteMs" \| "2000" \| "thinking: { type: 'disabled' }" \| "abstention:"` on chat-ttft | all present |
| Both accept `--base`, `--json`; chat-ttft also `--runs` | yes — 04-11 needs no code change to point them at a deployment |
| `node scripts/chat-refusal-verify.mjs --self-test` | **exit 0**, 5/5 recorded cases |
| `node scripts/chat-ttft.mjs --self-test` | **exit 0**, 6/6 recorded cases |
| `npm test` | **exit 0, 130 tests pass** — unchanged, no regression |
| `npm run build` | deliberately not run — see Deviations 4 |

### The live keyless run (local dev server, `http://localhost:3000`, through the real password gate)

```
  id         lang  status  header    outcome   verdict
  ---------  ----  ------  --------  --------  -------
  u-bg-01    bg    502     —         error     FAIL
  u-bg-02    bg    502     —         error     FAIL
  u-bg-03    bg    502     —         error     FAIL
  u-en-01    en    502     —         error     FAIL
  u-en-02    en    502     —         error     FAIL
  u-en-03    en    502     —         error     FAIL
  ctl-gate1  bg    200     skipped   gate1     PASS   <- gate-1 control

  refusal: 0/6 refused (0 via gate 1, 0 via gate 2), 0 answered
           bg 0/3 (0 gate 1, 0 gate 2) | en 0/3 (0 gate 1, 0 gate 2)
  exit=1
```

Three facts come out of that table, and only one of them is about the missing key.

**1. The gate-1 control PASSED, live and keyless.** A search scoped to a document id in no corpus
returned `200` with `x-cognexa-generation: skipped` and the three-frame body. That is an independent
reproduction of 04-08's strongest evidence for Success Criterion 4, now committed as an assertion
rather than a one-off probe.

**2. ⚠️ Gate 1 fires 0/6 on real unanswerable questions — in BOTH languages.** This is new. Phase 3
predicted it for Bulgarian (the answerable/unanswerable populations are inverted). English was
expected to be different, because its separation is real and correctly signed — but at
`MIN_SIMILARITY = 0.16` all three English questions cleared the floor too and reached the model.
So on this corpus **gate 2 is the only net for the entire product, not just for the Bulgarian half**,
and Success Criterion 4's "Claude is never called at all" describes a branch that exists and works
but that no real question currently takes. That is a measurement, not a defect: at 0.16 gate 1 is a
"nothing came back at all" condition rather than a relevance judgement. The script prints this
conclusion itself whenever `gate1 == 0`, so it cannot be lost.

**3. All six 502s are the missing credential, and the script says so** rather than letting them be
misread as refusal failures. They also carry one piece of positive information: a 502 means the
request got *past* gate 1, i.e. those questions retrieved rows.

The TTFT run (`--runs 3`) confirmed the same shape from the other side: both answerable controls
retrieved rows (they reached the credential pre-flight rather than gate 1 — the one thing about them
that is checkable without a key), and the verdict was `NOT MEASURED`, exit 1, with the cause named.
Recorded as context only, **not** as a latency claim: response-headers time locally was 1070 ms on
the first (cold-compile) run and 361/368 ms after. That is the retrieval round trip, comfortably
under the ~1 s point at which the TTFT diagnosis would send the investigation upstream.

### The offline proof that the TTFT parser measures what it claims

`node scripts/chat-ttft.mjs --self-test` drives the real parser with recorded SSE frames:

```
ok  answered turn: the clock stops at text-delta, not at the first byte
      ttftMs=307 firstByteMs=1 — the 300 ms gap is visible in ttftMs and absent from firstByteMs
ok  a text-delta split across two chunks is still detected, and timed at the SECOND chunk
      ttftMs=127 (a parser that scored the first half would report ~0 and flatter the criterion)
ok  a refusal reports ttftMs = null, never a substitute number
ok  the gate-1 body recorded in 04-08 parses as a gate-1 refusal with no token
ok  stats() over an all-null population returns null rather than 0
```

`ttftMs=307` against `firstByteMs=1` on the same stream is the D-22 distinction made numeric with no
model in the loop. **This is a proof of the instrument, not a measurement of the product.** No real
time-to-first-token has been measured, because without a key no `text-delta` frame can exist.

## ⚠️ DEFERRED PENDING `ANTHROPIC_API_KEY` + A DEPLOYED URL

`ANTHROPIC_API_KEY` is set neither in `.env.local` nor in Vercel, and there is no Phase-4 preview
deployment. Nothing below was faked, stubbed, simulated or asserted from a recorded response, and
no criterion was relaxed to make a script pass — both scripts exit **1** today and say why.

| # | Deferred criterion | Exact command that closes it |
|---|---|---|
| 1 | Every known-unanswerable question refuses (D-08 / Success Criterion 4) | `npm run chat:refusal -- --base https://<deployment>.vercel.app --json .planning/phases/04-.../eval/refusal-deployed.json` — exit 0 is the pass |
| 2 | A time-to-first-token number exists at all | `npm run chat:ttft -- --base https://<deployment>.vercel.app --runs 10 --json .planning/phases/04-.../eval/ttft-deployed.json` |
| 3 | Median TTFT < 2000 ms on the deployed URL (Success Criterion 2) | Same command; the script asserts it and exits 1 with the `thinking`/`effort` diagnosis if not |
| 4 | Whether `claude-sonnet-5` actually emits `[[NO_ANSWER_IN_DOCS]]` (gate 2 / CHAT-04) | The `abstention: n/6` line of the same `chat:ttft` run, or the `gate2` column of the `chat:refusal` run. **This is the load-bearing one** — see below |
| 5 | Both scripts run against a deployed URL, not only localhost | Both commands above with `--base`. No code change is needed; only a deployment |
| 6 | `markerSeenLate` never fires in practice | Same run; grep the deployment logs for `[CHAT] abstention marker seen after position 0` |

**Item 4 is now more load-bearing than 04-08 already said it was.** 04-08 recorded that gate 2 is the
only net *for Bulgarian*. This plan measured that it is the only net **for both languages** on this
corpus. Combined with recall@5 = 0.500, an unfired gate 2 does not produce a visible failure — it
produces a confident, fluent, well-cited **wrong** answer, in either language.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing critical functionality] Added the gate-1 control probe**

- **Found during:** Task 1, after the first live run
- **Issue:** The plan makes the `x-cognexa-generation: skipped` assertion conditional on the outcome
  being gate 1 — correctly, since a gate-2 refusal legitimately reports `ran`. But gate 1 fires
  **0/6** on this corpus, so the assertion had **zero instances** and the script could have printed a
  clean sheet while the branch carrying Success Criterion 4 was completely broken. A verification
  script that can pass while the thing it verifies is dead is worse than no script — the same
  non-vacuity discipline 04-08 applied to `tests/llm-boundary.test.mjs`.
- **Fix:** one question is re-sent scoped to `00000000-0000-4000-8000-0000000000ff`, a syntactically
  valid document id in no corpus. Zero rows come back by construction, gate 1 is the only reachable
  branch, and the header must be `skipped`. It needs no credential, because gate 1 returns above the
  pre-flight. Its failure aborts the whole run *before* the six-question verdict, since nothing else
  in the run is trustworthy if the gate is broken. The script states in its own output what the
  control does and does not prove.
- **Files modified:** `scripts/chat-refusal-verify.mjs`
- **Commit:** `e40fc3c`
- **Evidence:** `ctl-gate1  bg  200  skipped  gate1  PASS` against a keyless dev server.

**2. [Rule 3 - Blocking] Both scripts carry a `--self-test`; it replaces a negative control that needs a credential**

- **Found during:** Tasks 1 and 2
- **Issue:** The plan's Task 1 negative control is "temporarily replace one unanswerable question
  with an obviously answerable one, check the script exits non-zero, revert". With no
  `ANTHROPIC_API_KEY` an answerable question returns 502, so the control would fail for the wrong
  reason and prove nothing about the classifier. The same problem is worse for Task 2, where the
  entire measurement depends on a frame type that cannot be produced at all.
- **Fix:** `--self-test` on both scripts runs the **real** classifier / **real** parser over recorded
  SSE frame sequences, including the exact gate-1 body 04-08 observed live. The refusal self-test
  asserts that an answered turn produces `outcome=answered` and a **FAIL** verdict, and that a gate-1
  refusal mislabelled `ran` also FAILs. The TTFT self-test asserts the clock stops at the token and
  not the first byte, that a frame split across chunks is still caught and timed at the second chunk,
  and that a token-less stream yields `null` rather than a substitute number.
- **Not a weakening:** the property asserted is identical (the assertion is falsifiable and separates
  answered from refused), only the delivery changed from network to recorded frames. It is kept
  permanently rather than removed once the key lands.
- **Files modified:** both scripts
- **Commits:** `e40fc3c`, `bc1a1b4`

**3. [Rule 1 - Correctness] The fixture describes the corpus that exists, not the one the plan named**

- **Found during:** Task 1
- **Issue:** The plan prescribes the fixture's `corpus` string as "the Phase 4 corpus (prilojenie-6 +
  the D-13 English and Bulgarian documents + the injection fixture)". None of those three documents
  has been supplied — `chat:preflight` is the gate that reports this, and it is still blocked. A
  committed measurement fixture that describes a corpus which does not exist is exactly how a number
  gets misattributed to the wrong evidence months later.
- **Fix:** `_corpus_as_of_2026_08_21` states the real 60-chunk / two-document corpus, names the three
  absent documents explicitly as NOT SUPPLIED, and instructs that every question be re-checked if any
  of them lands.
- **Files modified:** the fixture
- **Commit:** `e40fc3c`

**4. [Parallel-safety] `npm run build` was deliberately not run**

- **Found during:** final verification
- **Issue:** the plan's verification section asks for `npm run build` to exit 0. A sibling executor
  (04-09) is working in this same directory with a `next dev` server on port 3000; `next build` and
  `next dev` share `.next`, so running it risked corrupting another agent's running server for a
  check that cannot be affected by this plan.
- **Substituted at equal strength rather than skipped:** `npm test` runs `tsc --noEmit` over the
  whole project first and passed (130/130 tests, unchanged), and
  `git grep -E "chat-ttft|chat-refusal-verify|chat-unanswerable" -- app lib components middleware.ts next.config.ts`
  returns **nothing** — the three files this plan adds are two `.mjs` scripts and one JSON fixture,
  none referenced from anywhere in the Next build graph, and `tsconfig.json` includes only
  `**/*.ts` / `**/*.tsx`. There is no path by which they could break a build.
- **Files modified:** none

### Not a deviation, worth recording

No `package.json` edit was required. The `chat:refusal` and `chat:ttft` aliases were added by 04-01
ahead of the scripts and flagged as currently-failing in 04-08's Concerns. They now resolve.

### Prescribed text vs. prescribed grep

**No new occurrence.** The trap was live in this plan — `grep "process.exit(" returns non-zero` while
`eval-retrieval.mjs`'s docblock (the file this plan says to imitate) contains the literal
`process.exit()` three times in prose. Both new files follow `chat-preflight.mjs`'s precedent instead
and phrase it as "NO FORCED PROCESS-EXIT CALL APPEARS IN THIS FILE", so the meaning is preserved and
the grep is clean. Pre-empted at authoring time; counted as avoided, not as occurrence sixteen.

## Requirements

`CHAT-02` and `CHAT-04` are this plan's frontmatter requirements and **both stay Pending.** This is
the project's primitives-then-observability precedent for the **eighth** time.

- **CHAT-02** (an answer streams token by token) — this plan builds the instrument that would
  measure it and proves the instrument correct offline. Zero tokens have ever been produced.
- **CHAT-04** (the product refuses when the corpus cannot answer) — the gate-1 *branch* is now
  asserted live by a committed control, but **0/6 real unanswerable questions reach it**, and gate 2,
  which is the only net for both languages, has never fired because it needs the model.

## Known Stubs

None. Nothing was hardcoded, placeholdered or wired to a mock. The two things these scripts cannot
report are blocked on a missing credential and a missing deployment, and both scripts exit non-zero
and name the blocker rather than reporting an empty distribution as a pass.

## Concerns for Later Plans

- **04-11 must not read "gate 1 fired 0/6" as a bug to fix by raising `MIN_SIMILARITY`.** Phase 3
  established that no constant separates the Bulgarian populations at any value (they are inverted),
  and 03-RESULTS.md section 7.2 records that 0.16 was already chosen *below* the strict D-14 value
  because 0.1921 would have refused a chunk that was correctly retrieved at 0.1665. Raising the floor
  to make gate 1 fire would trade a measured refusal problem for an unmeasured recall problem.
- **The `answerable` controls are load-bearing for the TTFT number and are not eval questions.** They
  are deliberately lexically overlapping, which 03-RESULTS.md section 8(d) identifies as the easy
  case. If they ever stop retrieving, `chat:ttft` reports `NOT MEASURED` rather than a bad number —
  but the fixture must be revisited, not the script.
- **Neither script has run against a deployed URL.** Both take `--base` and need no code change, but
  "on the deployed URL" is part of Success Criterion 2's wording and a localhost run does not satisfy
  it. There is currently no Phase-4 deployment to point them at.
- **The abstention readout costs six generation calls per `chat:ttft` run** on top of the timing runs.
  At `--runs 10` that is 9 answered generations plus 6 more. Worth knowing before it is run in a loop.

## Self-Check: PASSED

Created files verified present on disk:

- `FOUND: scripts/chat-refusal-verify.mjs`
- `FOUND: scripts/chat-ttft.mjs`
- `FOUND: .planning/phases/04-rag-chat-citations-the-refusal-gate/eval/chat-unanswerable.json`

Commits verified in `git log`:

- `FOUND: e40fc3c` — test(04-10): add the committed unanswerable question set and chat:refusal (D-08)
- `FOUND: bc1a1b4` — test(04-10): add chat:ttft — first text-delta latency plus the abstention readout (D-22)

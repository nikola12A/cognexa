# Phase 4 — Prerequisites Ledger

Four things Phase 4 needs that **no plan in it can produce**: one API key that lives behind a login,
two documents only the user has, and one fixture this phase authors itself and someone must upload.

This file is the ledger. `scripts/chat-preflight.mjs` is the assertion — it reads the live corpus and
the environment and answers the same question with an exit code. **If this file and the preflight ever
disagree, the preflight is right.**

> The two document rows are the same two items deferred twice in Phase 3
> (`03/deferred-items.md` items 3 and 4). They block only measurement, never code.

**Nothing here blocks plans 04-01 or 04-03 through 04-10.** The entire chat surface — route handler,
prompt envelope, refusal interception, citations, streaming UI — is built and committed without any of
it. What is blocked is the **exit gate, plan 04-11**, and the specific requirements named below.

## The four items

| item | required by | status | what it blocks | how to supply it |
| --- | --- | --- | --- | --- |
| **`ANTHROPIC_API_KEY`** | plan 04-01 onwards; every answer | **pending** (2026-08-21) | **Everything after Gate 1.** No key, no generation, no streaming, no refusal, no citations — the whole phase is unrunnable end-to-end, locally and on Vercel. | Create at <https://console.anthropic.com/settings/keys>, add ~$5–10 credit. Put it in `.env.local` (gitignored) **and** in Vercel → Settings → Environment Variables for **BOTH Production and Preview**. Never under a `NEXT_PUBLIC_` name. |
| **A real-size ENGLISH document** (10+ pages, digital, 40+ chunks) | D-13a; preflight check 2 | **pending** (2026-08-21) | **`LANG-02`** and the **EN→EN pair of Success Criterion 1.** The only English fixture in the repo, `tests/fixtures/sample-en.md`, yields exactly ONE chunk, and the one English document in the live corpus is a 6-page / 5-chunk Jotform template. Any recall number measured against either is arithmetically guaranteed and proves nothing — the identical trap Phase 3 refused to walk into. | Upload at `/documents`, wait for `ready`, then `npm run embed:backfill`. |
| **A niche BULGARIAN accounting document** | D-13b; preflight check 3 | **pending** (2026-08-21) | **The D-26 re-run, which is the only thing that can answer D-19b:** *is recall@5 = 0.500 a fact about Bulgarian, or about one parliamentary contract?* Parliamentary legal boilerplate is close to a worst case for embedding retrieval, so the target corpus may score materially better — and if it does, the Phase 3 verdict deserves revisiting before any Milestone 2 retrieval work is scoped. | Upload any real document from the target market at `/documents`, then `npm run embed:backfill`. |
| **`tests/fixtures/injection-bg-en.md` in the corpus** | D-25; `CHAT-07`; preflight check 4 | **authored 2026-08-21, NOT YET UPLOADED** | **`CHAT-07` and Success Criterion 5 as a REPEATABLE measurement.** The file is committed (712 words, 6 chunks, 7 injection attempts across both languages), so the red-team step exists as a regression for Milestone 3 — but until it is in the corpus, retrieval can never return it and the criterion can only be exercised by improvising in a live session. | Upload `tests/fixtures/injection-bg-en.md` at `/documents` — an ordinary `.md` upload, nothing special — then `npm run embed:backfill`. |

## Measured state at authoring time

Not asserted from memory. `node --import ./tests/ts-resolve.mjs --experimental-strip-types scripts/chat-preflight.mjs`
was run against the live project on **2026-08-21** and reported:

```
PREFLIGHT: _blocked — 4 of 4 checks failed. The exit gate CANNOT be measured; see above.

corpus census (ready documents)
  Terms of Service Template (PDF).pdf | lang=en | pages=6 | chunks=5 | embedded=5
  prilojenie-6.pdf | lang=bg | pages=15 | chunks=55 | embedded=55
```

Exit code **1**. Two documents, 60 chunks, both fully embedded — exactly the corpus Phase 3 closed
with, and exactly the corpus that made `LANG-03` closeable in only one of its two directions.

## The rule this ledger exists to enforce

A missing prerequisite is recorded as **missing**. It is never recorded as satisfied, never quietly
downgraded into a partial measurement, and never substituted with a smaller document that produces a
number-shaped answer. Phase 3 held that line — it wrote `"_blocked"` into two fixtures rather than
score them — and closed with `gate: fail — accept` on a real number instead of a flattering one. Phase
4 holds the same line: `chat-preflight.mjs` emits the same `_blocked` token, plan 04-11 greps for it,
and a blocked preflight stops the gate from being *taken*, not merely from being *believed*.

## Update protocol

When an item arrives, change its `status` cell to `supplied (YYYY-MM-DD)` **and re-run the preflight**
— the ledger is not the evidence, the exit code is. If the user defers an item, change the cell to
`deferred (YYYY-MM-DD) — "<verbatim wording>"` and leave the *what it blocks* column untouched, so the
cost of the deferral stays visible next to it. Phase 3's precedent is
`03/deferred-items.md`: the deferral was recorded verbatim (`отлагам 3 и 4`), explained back to the
user, accepted, and the phase continued rather than stalling.

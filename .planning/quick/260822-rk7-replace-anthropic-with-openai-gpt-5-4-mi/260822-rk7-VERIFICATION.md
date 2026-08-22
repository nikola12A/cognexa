---
phase: quick/260822-rk7-replace-anthropic-with-openai-gpt-5-4-mi
verified: 2026-08-22T19:10:00Z
status: gaps_found
score: 7/8 must-haves verified (1 CRITICAL live-behavior gap)
gaps:
  - truth: "The chat route generates a real answer when called through the live /api/chat route with a valid OPENAI_API_KEY"
    status: failed
    reason: >
      `app/api/chat/route.ts` calls `openai.chat('gpt-5.4-mini')` with
      `providerOptions.openai.reasoningEffort = 'minimal'`. Live-tested against the real
      OpenAI API with a valid, working OPENAI_API_KEY: EVERY generation request — answerable
      or unanswerable, Bulgarian or English — returns a 400 from OpenAI:
      "Unsupported value: 'reasoning_effort' does not support 'minimal' with this model.
      Supported values are: 'none', 'low', 'medium', 'high', and 'xhigh'." The route catches
      this via `classifyGenerationError` and emits a generic SSE error frame
      ("Отговорът не можа да бъде генериран..."), so the product currently cannot answer
      ANY chat question, not just refusal cases. This is a total regression of the chat
      feature, verified live via `npm run chat:refusal` (6/6 FAIL, all outcome=unclear) and
      via a direct curl to /api/chat for both an unanswerable and an answerable question.
    artifacts:
      - path: "app/api/chat/route.ts"
        issue: "providerOptions.openai.reasoningEffort is hardcoded to 'minimal', a value the live gpt-5.4-mini API rejects with a 400 invalid_request_error on every call"
    missing:
      - "A reasoningEffort value gpt-5.4-mini actually accepts. Direct-probed against the live API: 'low' returns 200 with reasoning_tokens: 0 for a trivial prompt (same as what 'minimal' was claimed to produce). 'none' was not probed but is listed by OpenAI's own error message as also valid."
      - "Re-run Gate 0's measurement (abstention marker position, false-refusal rate, TTFT) with the corrected reasoningEffort value — the existing Gate 0 table in app/api/chat/route.ts docblock, STACK.md, CLAUDE.md, PROJECT.md, ROADMAP.md, STATE.md and 04-RESEARCH.md § A-02 all report numbers for 'minimal', which was never actually callable against gpt-5.4-mini. Every quoted 688ms/18-18/0-14 figure needs re-measurement or explicit retraction once the value changes."
      - "Correct scripts/chat-ttft.mjs's TTFT_DIAGNOSIS and ESCALATION_LADDER, which currently tell an operator to check that reasoningEffort is 'minimal' — the value that is itself the bug."
---

# Quick Task 260822-rk7: Replace Anthropic with OpenAI gpt-5.4-mini — Verification Report

**Task Goal:** Remove the previous generation vendor (Anthropic/Claude) entirely from the Cognexa
app and generate chat answers with OpenAI `gpt-5.4-mini` via `@ai-sdk/openai`, while leaving
embeddings, UI, streaming, `[n]` citations, the refusal card, the sources panel and the document
filter unchanged.

**Verified:** 2026-08-22
**Status:** gaps_found
**Re-verification:** No — initial verification

## Headline Finding

The vendor-removal and re-pointing work is thorough and code-level-correct: the previous vendor's
name is gone everywhere it should be, embeddings are untouched, the boundary test is live-proven,
documentation is honestly amended, and all 171 offline tests plus the production build pass.

**But the shipped code does not work.** Live-tested against the real `/api/chat` route with a
real, valid `OPENAI_API_KEY` and a real dev server: **every single generation request fails.**
`gpt-5.4-mini` rejects `reasoningEffort: 'minimal'` at the OpenAI API level with a 400
`invalid_request_error`. This is not a corpus problem, not a retrieval problem, and not a
refusal-gate problem — it is unconditional: answerable questions fail exactly the same way as
unanswerable ones. No user can currently get an answer out of this route, in any language, for
any document.

This was not caught by any of the automated checks in the plan (`npm test`, `npm run build`,
`npm run typecheck`, the two acceptance greps, the offline `--self-test` scripts) because none of
them make a real network call to the real API. It was only caught by the live end-to-end check
this verification was explicitly asked to run.

## Live Reproduction

Dev server started on port 3000 (was free before, stopped and confirmed free after):

```
npm run chat:refusal
```

Result — **6/6 FAIL**, every known-unanswerable question classified `unclear` (neither a refusal
frame nor any text-delta observed), despite `status 200` and `header: ran`:

```
  id         lang  status  header    outcome   verdict
  u-bg-01    bg    200     ran       unclear   FAIL
  u-bg-02    bg    200     ran       unclear   FAIL
  u-bg-03    bg    200     ran       unclear   FAIL
  u-en-01    en    200     ran       unclear   FAIL
  u-en-02    en    200     ran       unclear   FAIL
  u-en-03    en    200     ran       unclear   FAIL
  ctl-gate1  bg    200     skipped   gate1     PASS   <- gate-1 control (unaffected — it returns above the model call)

  FAIL  6/6 known-unanswerable question(s) did not refuse: ...
```

Direct `curl` to `/api/chat` for the same unanswerable question, and separately for a real
answerable question ("Какъв е срокът на договора?"), both return only:

```
data: {"type":"data-stage","data":{"stage":"generating"},"transient":true}
data: {"type":"error","errorText":"Отговорът не можа да бъде генериран. Опитайте пак след малко."}
data: [DONE]
```

The dev server log shows the actual cause — the AI SDK's own error object from the real OpenAI
call:

```
statusCode: 400
responseBody: {
  "error": {
    "message": "Unsupported value: 'reasoning_effort' does not support 'minimal' with this
                 model. Supported values are: 'none', 'low', 'medium', 'high', and 'xhigh'.",
    "type": "invalid_request_error",
    "param": "reasoning_effort",
    "code": "unsupported_value"
  }
}
```

The request was confirmed hitting the real, correctly-authenticated model
(`"model": "gpt-5.4-mini-2026-03-17"` echoed in a direct probe) — this is not a stale key, a
routing bug, or a rate limit. `reasoning_effort: 'minimal'` is simply not an accepted value for
this specific model, even though the AI SDK's TypeScript types (which are a family-wide union, not
per-model) allow it to compile.

**Diagnostic probe (not part of the shipped code, informational only):** a direct call to
`api.openai.com/v1/chat/completions` with `model: 'gpt-5.4-mini'` and `reasoning_effort: 'low'`
returned `200` with `reasoning_tokens: 0` — the same "near-zero reasoning" property the plan
wanted from `'minimal'`. This is not a prescription (re-measurement is needed, see gap), just
evidence that a working value likely exists nearby.

Server stopped after testing; `netstat` confirms port 3000 is free again.

## The Seven Requirements

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 1 | `@ai-sdk/anthropic` and every `ANTHROPIC_API_KEY` reference gone from code, `.env.example`, env docs | ✓ VERIFIED | Both acceptance greps from Task 5 silent (exit 1, no output). `.env.example` contains only the merged `OPENAI_API_KEY` block. `package.json` has no `@ai-sdk/anthropic`. |
| 2 | `/api/chat` generates via `@ai-sdk/openai`, using the existing `OPENAI_API_KEY` | ⚠️ PARTIAL | Code correctly imports `@ai-sdk/openai` and calls `openai.chat('gpt-5.4-mini')` reading `process.env.OPENAI_API_KEY`. **But the call never succeeds** — see Headline Finding. The wiring is right; the configured parameter value is wrong. |
| 3 | Everything else unchanged: same system prompt content, streaming, `[n]` citations, refusal card, document filter, whole UI and behaviour | ⚠️ PARTIAL | Code is byte-identical where required (`git diff --stat d9ebf89..HEAD` confirms `lib/rag/embed/`, `lib/rag/retrieve/`, `lib/rag/chat/marker.ts`, `lib/rag/chat/pump.ts`, `components/` are absent from the changed-files list). `tests/prompt.test.mjs` (part of the 171 passing) proves the rendered prompt is unchanged. **But "behaviour" is not unchanged — the product used to be able to generate an answer given a valid key, and as shipped now it cannot, for any question, ever.** |
| 4 | Gate 2 (abstention marker at the start of the stream) works with the new model | ✗ FAILED | Live-tested: gate 2 cannot fire because generation errors out before any token — including the abstention marker — can ever be produced. Offline `--self-test` scripts pass (they replay recorded frames and never call the real API), which is why this was not caught before. |
| 5 | Key-missing check and all error copy reference only `OPENAI_API_KEY` | ✓ VERIFIED | `lib/rag/messages.ts:73` — `generationKeyMissing` names only `OPENAI_API_KEY`. `scripts/chat-refusal-verify.mjs`'s `KEYLESS_GENERATION_BODY` regex matches that Bulgarian copy. No `ANTHROPIC_API_KEY` string remains in `scripts/`, `lib/`, or `app/`. |
| 6 | Embeddings untouched — still `openai` package, `text-embedding-3-small` | ✓ VERIFIED | `lib/rag/config.ts:33-34` — `EMBEDDING_MODEL = 'text-embedding-3-small'`, `EMBEDDING_DIMS = 1536`, unmodified. `lib/rag/embed/` absent from the 20-file diff against `d9ebf89`. |
| 7 | `CLAUDE.md` and docs state the LLM decision is OpenAI | ✓ VERIFIED | `CLAUDE.md` L16 now reads "OpenAI `gpt-5.4-mini` via `@ai-sdk/openai` — locked 2026-08-22..."; `.planning/PROJECT.md` L91 matches; `.planning/research/STACK.md` carries the B-1 amendment block and 4 occurrences of `gpt-5.4-mini`. |

## Automated Checks (all re-run live, not trusted from SUMMARY)

| Check | Required | Actual |
|---|---|---|
| `npm test` | pass 171, fail 0 | **pass 171, fail 0** — confirmed by direct re-run |
| `npm run build` | exit 0 | **exit 0** — confirmed by direct re-run |
| Acceptance grep 1 (code/config/tests) | silent | **silent** — confirmed |
| Acceptance grep 2 (instruction docs) | silent | **silent** — confirmed |
| `npm ls @ai-sdk/provider-utils` | ONE version, `5.0.28`, deduped everywhere | **confirmed** — single `5.0.28` throughout the tree |
| `tests/llm-boundary.test.mjs` falsification demo | fails when generation dependency planted in `lib/rag/retrieve/`, clean after revert | **confirmed live** — planted import made 2 assertions fail naming the file; revert restored 171/171 and `git status --short lib/` was empty |
| `git diff --stat d9ebf89..HEAD` | only the 20 files the plan claims, embed/retrieve/marker/pump/components absent | **confirmed** — 22 files changed (20 code/doc files + this task's own PLAN/SUMMARY) |
| `npm run chat:refusal -- --self-test` | 5/5 as recorded | **confirmed** — 5/5 |
| `npm run chat:ttft -- --self-test` | all 5 checks ok | **confirmed** — all ok |
| Task 4 occurrence counts (`generationKey` x4, `generation_key` x3, `OPENAI_API_KEY` x2 in preflight) | exact counts | **confirmed exactly**: 4, 3, 2 |
| **`npm run chat:refusal` (live, against real dev server)** | 6/6 refuse | **6/6 FAIL — every question errors, none refuse, none answer** |

## Honesty Requirements Check

- **Gate 0's TTFT 688ms figure**: every location that quotes it (`app/api/chat/route.ts` docblock,
  `STACK.md` § 3, `CLAUDE.md`, `PROJECT.md`, `04-RESEARCH.md` § A-02, `STATE.md`) correctly and
  consistently states it was measured **from a local machine, BEFORE this migration, NOT from the
  deployed URL**. No file claims otherwise. This holds — **but see the new finding**: that 688ms
  figure was measured with `reasoningEffort: 'minimal'`, a value that this verification proved the
  live `gpt-5.4-mini` API does not accept at all. The number cannot be reproduced against the
  shipped configuration; it describes a call that cannot currently be made.
- **Success Criterion 2 (deployed-URL TTFT)**: confirmed UNMEASURED everywhere it's referenced.
  Nothing claims it is met. (It also cannot be measured until the `reasoning_effort` gap is fixed,
  since `npm run chat:ttft` against a live server would hit the identical 400.)
- **Rule 1 deviation in `scripts/chat-ttft.mjs`**: confirmed as described — "switching thinking OFF"
  → "pinning the reasoning effort to its lowest setting" and the printed section header were
  reworded; no assertion, statistic, or comparison value was altered. Read the full file; nothing
  beyond prose changed.

## Requirements Coverage (Phase 4 frontmatter: CHAT-01, CHAT-02, CHAT-04)

| Requirement | Description | Status | Evidence |
|---|---|---|---|
| CHAT-01 | User can ask a question and receive an answer grounded in documents | ✗ BLOCKED | No answer can currently be generated at all — every generation call 400s. |
| CHAT-02 | The answer streams token by token | ✗ BLOCKED | No token is ever produced to stream. |
| CHAT-04 | When no chunk passes the relevance threshold, the app refuses without calling generation | ✓ SATISFIED (unaffected) | Gate 1 returns above the model call site and is untouched by this bug — confirmed live via the `ctl-gate1` control (200 / `x-cognexa-generation: skipped`). |

These three were already `Pending` in `.planning/REQUIREMENTS.md` before this quick task (Phase 4
is mid-flight); this task did not close them, and CHAT-01/CHAT-02 cannot close until the
`reasoning_effort` gap is fixed.

## Anti-Patterns Found

None of the classic stub patterns (hardcoded empty returns, `TODO`/placeholder markers, ignored
fetch results) — the code is a real, fully-wired implementation. The defect here is a single wrong
runtime configuration value (`reasoningEffort: 'minimal'`) accepted by the type system but rejected
by the live API for this specific model. Severity: 🛑 Blocker — it makes the entire chat feature
non-functional, not merely a missing edge case.

## Data-Flow Trace

`app/api/chat/route.ts` → `streamText({ model: openai.chat('gpt-5.4-mini'), providerOptions: {
openai: { reasoningEffort: 'minimal' } } })` → real OpenAI Chat Completions endpoint. The data flow
is correctly wired end to end (retrieval results really reach the prompt, citations really stream
before tokens, the model really would be called) — but the terminal hop (the actual OpenAI call)
fails on every invocation, so no real answer data ever reaches the client. Status: **wired but
non-functional at the network boundary** — worse than "hollow" (empty data flowing through) because
here no data flows through at all; the pipe is connected to a value the far end refuses.

## Human Verification Required

None — the live check requested by the task (`npm run chat:refusal` against a real dev server with
a real key) was performed directly and is conclusive. No further human testing is needed to confirm
the gap; a human/agent is needed to choose and apply the fix (correct `reasoningEffort` value,
re-measure Gate 0, update the docblocks/instruments that currently document `'minimal'` as correct).

## Gaps Summary

Everything **structural** about this migration — dependency swap, call-site re-pointing, docblock
re-attribution, the boundary test's re-specification, the three instrument scripts, and the
purge/amend split across instruction vs. historical documents — was executed carefully and matches
the plan exactly, verified line-by-line against the actual files rather than trusted from the
SUMMARY. All 171 tests pass, the build is clean, both acceptance greps are silent, and the
provider-utils dedupe holds.

The single gap is severe enough to block the phase goal outright: **`reasoningEffort: 'minimal'`,
the one configuration value everything else in this plan was built around, is rejected by the real
`gpt-5.4-mini` API.** Every generation request — answerable or unanswerable, in either language —
currently fails with a 400 before producing any token. This means the product cannot currently
answer a single chat question, which is a regression, not merely an incomplete feature: before this
task, the previous vendor's code path was at least structurally callable (no key was ever supplied,
so it was never proven to work end-to-end either, per STATE.md's own "seven claims deferred" note —
but this task had a working key and still cannot produce an answer).

The plan's own "Gate 0 measured evidence" — the table claiming `'minimal'` was accepted and
produced ~0 reasoning tokens with 688ms median TTFT — could not have been produced by a probe that
actually called the live chat-completions endpoint with `reasoning_effort: 'minimal'` for
`gpt-5.4-mini`, since that call fails outright as shown above. Whatever probe produced that table
either used a different parameter, a different endpoint, or a different effective configuration
than what was ultimately shipped. This is worth investigating before the next fix, so the same gap
does not reappear under a new value.

Recommended next step: pick a `reasoningEffort` value the live API actually accepts (`'low'` was
spot-probed and returned 200 with `reasoning_tokens: 0`; `'none'` is also listed as valid by
OpenAI's error message and was not probed), update `app/api/chat/route.ts` and the four places that
quote the Gate 0 table with a genuinely re-measured result, and re-run `npm run chat:refusal` and
`npm run chat:ttft` live before considering this phase's generation swap complete.

---

_Verified: 2026-08-22_
_Verifier: Claude (gsd-verifier)_

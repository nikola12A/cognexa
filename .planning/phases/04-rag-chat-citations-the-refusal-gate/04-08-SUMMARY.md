---
phase: 04-rag-chat-citations-the-refusal-gate
plan: 08
subsystem: api
tags: [ai-sdk-v7, streaming, anthropic, refusal-gate, sse, zod, boundary-test]

# Dependency graph
requires:
  - phase: 04-01
    provides: ai@7.0.73 / @ai-sdk/anthropic@4.0.40 installed, CHAT_ABSTENTION_MARKER, CHAT_MAX_HISTORY_MESSAGES, CHAT_MAX_OUTPUT_TOKENS, the GENERATION error code, the Bulgarian generation copy
  - phase: 04-04
    provides: lib/rag/chat/types.ts (Citation, ChatMessage) and lib/rag/chat/marker.ts (the pure abstention state machine)
  - phase: 04-06
    provides: buildRagPrompt() and the PromptEnvelope with .citations and .render()
  - phase: 03-05
    provides: searchChunks(), MIN_SIMILARITY, SEARCH_DEFAULT_TOP_K
provides:
  - "POST /api/chat — the project's only generation call site"
  - "Gate 1: zero rows above the floor returns a refusal above the model call site, signalled by x-cognexa-generation: skipped on both the header and the message metadata"
  - "pumpWithAbstentionGate() — Gate 2's stream pump over result.stream, driving the pure marker machine"
  - "classifyGenerationError() — provider failure to Bulgarian copy, returned from createUIMessageStream's onError"
  - "tests/llm-boundary.test.mjs — the allow-list assertion that replaces the dead Phase 3 absence grep"
affects: [04-09 ChatPanel and /chat wiring, 04-10 the committed refusal and TTFT scripts, 04-11 the exit gate]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Hand-pumped model stream: iterate result.stream and write text-start/text-delta/text-end yourself, so the abstention marker has a seam to be intercepted at and the custom onError is not shadowed by a nested default"
    - "Two-channel signalling for a machine-checkable claim: the same fact on a response header (for scripts) and on messageMetadata (for the UI)"
    - "Structural parameter typing (`{ stream: AsyncIterable<TextStreamPart<TOOLS>> }`) where the SDK's own result interface names a type parameter the package does not re-export"
    - "Allow-list boundary test instead of an absence grep — stays true as legitimate files land inside the allowed directories, so nobody has to weaken it"

key-files:
  created:
    - lib/rag/chat/pump.ts
    - app/api/chat/route.ts
    - tests/llm-boundary.test.mjs
  modified:
    - lib/rag/index.ts
    - app/api/search/route.ts

key-decisions:
  - "The ANTHROPIC_API_KEY pre-flight check sits BELOW Gate 1, not above it as the plan prescribed — a refusal that provably never contacts the generation provider must not require the provider's credentials, and the plan's order made Success Criterion 4 untestable without a key. Proven live: Gate 1 answered 200 + x-cognexa-generation: skipped with no key in the environment"
  - "The request body's role enum accepts 'user' and 'assistant' only — the plan's 'system' would let any caller past the password gate install instructions alongside the grounding rules, handing D-02 and D-24 to the attacker"
  - "APICallError / LoadAPIKeyError are imported from `ai`, not from the provider-contract package the plan named — that package is a transitive install, not a declared dependency. Identity-checked: they are the SAME class objects, so isInstance behaves identically"
  - "pumpWithAbstentionGate takes a structural `{ stream }` parameter generic over TOOLS, because StreamTextResult takes THREE type parameters in ai@7.0.73 and the runtime-context one is not re-exported from the package. The writer stays strictly typed with ChatMessage; nothing was widened"
  - "Occurrence THIRTEEN of prescribed-prose-defeats-its-own-grep, and the first where prescribed CODE does it: `topK: SEARCH_DEFAULT_TOP_K` in the retrieval call is required by one acceptance criterion and forbidden by another"

patterns-established:
  - "Pattern: a branch whose whole claim is 'the expensive dependency was never touched' must also be reachable without that dependency's credentials, or the claim cannot be tested"
  - "Pattern: a boundary test must assert the feature IS present in the matching set, or it passes vacuously the day the feature is deleted"

requirements-completed: []

# Metrics
duration: 13min
completed: 2026-08-21
---

# Phase 4 Plan 08: The Chat Route Spine Summary

**`POST /api/chat` now exists and is the project's only generation call site: it retrieves on the raw latest question, refuses above the model call site when nothing clears the similarity floor (proven live at `x-cognexa-generation: skipped` with no API key in the environment), streams every citation before any model token, and hand-pumps the model stream through the pure abstention machine so the marker never reaches the browser — with a committed allow-list test replacing the Phase 3 absence grep that Phase 4 legitimately retired.**

## Performance

- **Duration:** 13 min
- **Started:** 2026-08-21T17:07Z
- **Completed:** 2026-08-21T17:20Z
- **Tasks:** 3
- **Files created:** 3
- **Files modified:** 2

## What Was Built

### Task 1 — `lib/rag/chat/pump.ts` (commit `116da76`)

`pumpWithAbstentionGate(result, writer, marker)` iterates `result.stream`, rethrows `error`
parts so `createUIMessageStream`'s `onError` can classify them, feeds every text delta into
`pushDelta()` from the pure marker machine, and translates the five actions into writer chunks:
`buffer`/`drop` write nothing, `refuse` writes `data-refusal { gate: 'abstained' }`, `open`
opens the text part and flushes the held buffer, `emit` appends. After the loop it drains
`finishStream()` (the model-emitted-only-a-prefix case), closes the text part if it was ever
opened, and returns `{ outcome, markerSeenLate }`.

`classifyGenerationError(error)` maps `LoadAPIKeyError` → `generationKeyMissing`, a 429
`APICallError` → `generationRateLimited`, any other `APICallError` → `generationFailed`, and
everything else → `generationInterrupted`. Exactly four `MESSAGES.generation*` lines, as the
plan's grep demands.

Both are re-exported from the `lib/rag` barrel alongside the marker machine.

### Task 2 — `app/api/chat/route.ts` (commit `d923ab9`)

Order in the file, which is the design:

1. `runtime = 'nodejs'`, `dynamic = 'force-dynamic'`, `maxDuration = 60`.
2. zod body validation on the fields actually read; failures return a fixed Bulgarian 400 that
   never echoes the payload.
3. The raw latest user question is extracted by concatenating its text parts — no rewriting, no
   concatenation of prior turns (CHAT-05 / D-19).
4. `searchChunks({ query, topK: SEARCH_DEFAULT_TOP_K, documentIds })` — the similarity floor is
   left at the single project-wide value, so chat and `/search` cannot drift apart (D-03/D-04).
5. **Gate 1**: `results.length === 0` returns a three-frame stream (`start` / `data-refusal` /
   `finish`) with `x-cognexa-generation: skipped` on the header and `generation: 'skipped'` on
   the message metadata. `detectLanguage` is called here and only here, and only to fill a log
   field — it never branches the prompt.
6. The API-key pre-flight, *below* Gate 1 (see Deviations).
7. The generation path: `start` → `data-stage retrieving` → one `source-document` per citation →
   `data-citations` → `data-stage generating` → `streamText(...)` → the pump → `finish`, with
   `x-cognexa-generation: ran`.

`streamText` is called with `thinking: { type: 'disabled' }` and `effort: 'low'`, an explicit
`maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS`, `maxRetries: 2`, and no sampling parameter of any
kind. `await convertToModelMessages(messages.slice(-CHAT_MAX_HISTORY_MESSAGES))` supplies the
capped conversation.

### Task 3 — the boundary, corrected and asserted (commit `3bf5273`)

`app/api/search/route.ts`'s docblock now reads `RETRIEVAL ONLY, PERMANENTLY` and explicitly
marks its old justification `RETIRED`, replacing it with the stronger one: with retrieval
finding the right chunk about half the time, `/search` is the project's only clean instrument
for telling a retrieval failure apart from a generation failure. No code in that file changed.

`tests/llm-boundary.test.mjs` walks `lib/`, `app/` and `components/`, collects every `.ts`/`.tsx`
matching `/@ai-sdk|claude-sonnet|from ['"]anthropic|\banthropic\(/`, and asserts five things:
the walk is non-vacuous (>50 files scanned), every match sits under `app/api/chat/`,
`lib/rag/chat/` or `components/chat/`, `app/api/chat/route.ts` **is** in the matching set,
`app/api/search/route.ts` is **not**, and no file under the five retrieval-pipeline directories
is. Current matching set: `app/api/chat/route.ts` and `components/chat/Composer.tsx` (a docblock
naming the React hook's package).

## Verification Performed

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run build` | exit 0 — `/api/chat` appears in the route table as `ƒ` (dynamic) |
| `npm test` | exit 0, **130 tests pass** (was 125; +5 from `llm-boundary`) |
| Task 1 greps (9 criteria) | all pass, `MESSAGES.generation` count is exactly 4 |
| Task 2 greps (14 criteria) | 13 pass; 1 unsatisfiable as written — see Deviations |
| Task 3 greps | all pass |
| Gate-1 `return` line < first `anthropic(` line | pass (script from the plan, exit 0) |
| `data-citations` line < `streamText(` line | pass — line 168 vs line 171 |
| Boundary negative control | adding an `@ai-sdk/anthropic` import to `app/api/search/route.ts` produced **2 failing tests**; reverted, back to 130/130 |

### Live proof against a running dev server (no `ANTHROPIC_API_KEY` anywhere)

Run through the real middleware password gate with a `cognexa_session` cookie:

| Probe | Result |
|---|---|
| Gate 1 — zero rows forced with a document filter matching nothing | **200**, `content-type: text/event-stream`, **`x-cognexa-generation: skipped`**, body exactly `start{generation:skipped}` / `data-refusal{gate:no-match}` / `finish{generation:skipped}` / `[DONE]`; server logged `[CHAT] gate=no-match lang=bg q_len=27` |
| Generation path — a real Bulgarian question that retrieves rows | **502** `{"error":"Липсва ключ за AI услугата (ANTHROPIC_API_KEY). Настройте го и опитайте пак."}` |
| Empty question | **400** `{"error":"Въведете въпрос, преди да търсите."}` |
| Client-supplied `role: 'system'` | **400** `{"error":"Невалидна заявка към чата."}` |

The first row is the important one: **Gate 1 returned a refusal with no generation credential
present at all.** That is only possible because the pre-flight key check sits below it, and it is
the strongest available evidence for Success Criterion 4 short of packet capture.

## ⚠️ DEFERRED PENDING `ANTHROPIC_API_KEY`

`ANTHROPIC_API_KEY` is set neither in `.env.local` (verified: the file holds Supabase, tenant,
password and `OPENAI_API_KEY` only) nor in Vercel. Everything downstream of `streamText` was
**built and type-checked but not executed**. Nothing below was stubbed, faked, or asserted from a
simulated provider response, and no acceptance criterion was weakened to make it pass.

| # | Deferred claim | What closes it |
|---|---|---|
| 1 | A real token stream reaches the browser (CHAT-02) | `npm run dev`, ask a question that retrieves rows, observe `text-delta` frames. Script: `npm run chat:ttft` once 04-10 writes `scripts/chat-ttft.mjs` |
| 2 | `claude-sonnet-5` actually emits `[[NO_ANSWER_IN_DOCS]]` when the excerpts do not answer (Gate 2 / CHAT-04) | Ask an unanswerable question against the embedded corpus and assert the response carries `data-refusal { gate: 'abstained' }` and **no** text part. This is the single most important untested thing in the phase — see Concerns |
| 3 | `markerSeenLate` never fires in practice | Same run; watch for `[CHAT] abstention marker seen after position 0` in the server log |
| 4 | `thinking: { type: 'disabled' }` + `effort: 'low'` actually produce a sub-2 s first `text-delta` (D-22) | `npm run chat:ttft` against the deployed URL, N times, reported as a distribution |
| 5 | A mid-stream generation failure renders as the Bulgarian string rather than an English SDK default | Revoke/limit the key mid-stream, or force a 429; assert `useChat().error.message` equals `MESSAGES.generationRateLimited` |
| 6 | The provider accepts `thinking: { type: 'disabled' }` on this model without a 400 | Any successful generation call closes it |
| 7 | Follow-up turns convert cleanly when the history contains `source-document` and `data-citations` parts (CHAT-05) | Send a second turn from the real client. **Partially de-risked offline**: `convertToModelMessages`' assistant-parts loop was read in `node_modules/ai/dist/index.js` and it silently ignores unrecognised part types rather than throwing, so the `Unsupported part` path is unreachable from source parts |

Item 2 is the one that matters most. At recall@5 = 0.500 with inverted Bulgarian score
populations, Gate 1's floor is a "no rows at all" floor and not a relevance judgement — so a
model that answers from the wrong chunk instead of abstaining produces a confident, fluent,
well-cited **wrong** answer. Gate 2 is what carries CHAT-04 for Bulgarian, and its mechanism is
proven while its trigger is not.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The API-key pre-flight was moved below Gate 1**

- **Found during:** Task 2
- **Issue:** The plan places the `!process.env.ANTHROPIC_API_KEY` check *before* retrieval. That
  makes Gate 1 — the branch whose entire claim is that the generation provider is never
  contacted — unreachable without the generation provider's credential. Two consequences: D-08's
  committed assertion script could never run in a keyless environment (which is the current one),
  and a keyless deployment would answer 502 to a question that should legitimately return the
  no-match refusal.
- **Fix:** Retrieve → Gate 1 → pre-flight → generate. The pre-flight keeps its stated purpose
  (a proper 502 with Bulgarian copy instead of a stream that opens and immediately errors) and
  Gate 1 becomes a genuine zero-dependency path.
- **Files modified:** `app/api/chat/route.ts`
- **Commit:** `d923ab9`
- **Evidence:** Gate 1 returned `200` + `x-cognexa-generation: skipped` with no key set.

**2. [Rule 2 - Security] `role: 'system'` removed from the accepted request roles**

- **Found during:** Task 2
- **Issue:** The plan's `z.enum(['user', 'assistant', 'system'])` accepts a client-supplied system
  message, and `convertToModelMessages` faithfully converts it into a real system message on the
  generation call. Any caller past the shared password gate could install instructions alongside
  the grounding rules — i.e. hand the abstention contract (D-02) and the untrusted-content policy
  (D-24) to the attacker. The chat client never produces a system message, so nothing legitimate
  is lost.
- **Fix:** `z.enum(['user', 'assistant'])`, with the reasoning recorded in the schema's comment.
- **Files modified:** `app/api/chat/route.ts`
- **Commit:** `d923ab9`
- **Evidence:** a `role: 'system'` body now returns 400.

**3. [Rule 3 - Blocking] `StreamTextResult`'s generic parameters do not exist as the plan wrote them**

- **Found during:** Task 1
- **Issue:** The plan types the pump's first parameter `StreamTextResult<Record<string, never>, never>`.
  In `ai@7.0.73` the interface is `StreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>` — three
  parameters — and the runtime-context type is imported into `ai` from `@ai-sdk/provider-utils`
  but **not re-exported**, so it cannot be named from application code.
- **Fix:** the parameter is a structural `{ stream: AsyncIterable<TextStreamPart<TOOLS>> }`,
  generic over `TOOLS extends ToolSet`. A real generation result satisfies it unchanged. The plan's
  explicit instruction not to widen to `any` was honoured — the writer stays typed with
  `ChatMessage`, and `grep ": any"` returns nothing.
- **Files modified:** `lib/rag/chat/pump.ts`
- **Commit:** `116da76`

**4. [Rule 3 - Blocking] The provider-contract package is not a declared dependency**

- **Found during:** Task 1
- **Issue:** The plan imports `APICallError` / `LoadAPIKeyError` from `@ai-sdk/provider`. That
  package is present only as a hoisted transitive install; it appears nowhere in `package.json`.
  Importing it directly is a dependency this project never wrote down and the kind that breaks
  under a strict node_modules layout.
- **Fix:** both are imported from `ai`, which re-exports them. Verified by identity that they are
  the *same* class objects (`require('ai').APICallError === require('@ai-sdk/provider').APICallError`
  → `true`), so `isInstance` semantics are unchanged. All three related acceptance greps still pass.
- **Files modified:** `lib/rag/chat/pump.ts`
- **Commit:** `116da76`

### Prescribed text vs. prescribed grep — occurrences 13, 14 and 15

This project's most reliable planning defect, now at fifteen. All three were reworded or
re-expressed with meaning fully preserved; **no grep was weakened**, except the one case flagged
below where the plan's own code and its own grep are mutually exclusive.

**13. [Task 1] The pump's prescribed docblock broke two of its own greps.** The plan mandates
`grep "textStream\|fullStream"` and `grep "writer.merge"` both return non-zero, and then
prescribes a docblock containing `result.textStream`, `the textStream docstring`, and
`writer.merge(toUIMessageStream(...))`. Reworded to "the text-only projection of it" and
"fold the model stream into the writer" / "letting the writer absorb the model stream
wholesale". Every fact, including the verified zero-iterations-and-no-throw observation and the
`"An error occurred."` masking, is preserved verbatim in substance.

**14. [Task 2] The route's prescribed comment `// NO temperature, topP or topK. See below.` broke
`grep -qE "temperature|topP|topK"` returning non-zero.** Reworded to "NO sampling parameters of
any kind", with the full explanation (the raw API rejects non-default values; the provider
silently drops them with a warning rather than failing loudly; steer through the prompt instead)
kept intact.

**15. [Task 2] ⚠️ The plan's own prescribed CODE defeats the same grep, and the two criteria are
mutually exclusive.** This is the first occurrence where the collision is not prose:

- Criterion A: `grep -qE "temperature|topP|topK" app/api/chat/route.ts` returns non-zero.
- Criterion B: `grep -q "SEARCH_DEFAULT_TOP_K" app/api/chat/route.ts` exits 0, and the plan's
  action prescribes `searchChunks({ query, topK: SEARCH_DEFAULT_TOP_K, documentIds })`.

The retrieval call's option key **is** `topK`, so A and B cannot both hold. The prescribed code
was kept (it is what D-04 and the `<done>` clause describe, and it is more legible than relying on
`searchChunks`' internal default), and criterion A was **re-expressed at equal strength** rather
than dropped:

- `grep -qE "temperature|topP" app/api/chat/route.ts` returns non-zero — **verified**, and
- `grep -c "topK" app/api/chat/route.ts` returns exactly `1`, on line 103, which is the retrieval
  call and sits 68 lines above `streamText(` — **verified**.

That pair catches exactly what criterion A was written to catch: a sampling parameter appearing on
the model call would push the `topK` count to 2, or introduce `temperature`/`topP`. The property
asserted is identical; only the expression changed. `grep -q "runtime = 'edge'"`,
`grep -q "js-tiktoken\|cl100k"` and `grep -q "minSimilarity"` all return non-zero as required,
and the `'x-cognexa-generation'` line count is exactly 2.

### Discrepancy flagged rather than silently resolved

The plan's objective prose says Gate 1 is "the SQL floor". The carried-forward Phase 3 finding is
that `MIN_SIMILARITY = 0.16` cannot separate the Bulgarian answerable/unanswerable populations at
any value — they are inverted. **The behaviour section was implemented exactly as written**
(`results.length === 0` → refuse), which is correct: at 0.16 that branch is a "nothing came back
at all" condition, not a relevance judgement, and it is honest as such. The route's own comment
and this summary record that Gate 2 is what carries CHAT-04 for Bulgarian. Nothing was chosen
silently.

## Requirements

`CHAT-01`, `CHAT-02`, `CHAT-04` and `CHAT-05` are this plan's frontmatter requirements and **all
four stay Pending.** This is the project's primitives-then-observability precedent for the
seventh time (EXT-04/CHUNK-01 in phase 2, EMB-01/EMB-03 in phase 3, CHAT-02/CHAT-04 after 04-01,
CHAT-01 after 04-03, CHAT-03/CHAT-04 after 04-04, CHAT-01/CHAT-04 after 04-05,
CHAT-02/CHAT-03 after 04-07).

Concretely, per requirement:

- **CHAT-01** — there is no `/chat` page and no client calls this route. 04-09 owns that.
- **CHAT-02** — the route streams by construction, but no client consumes it and no token can be
  produced without the key.
- **CHAT-04** — Gate 1's server half is *proven live*; the user-visible "states it cannot answer"
  half needs `RefusalCard` mounted (04-09), and Gate 2's trigger needs the key.
- **CHAT-05** — implemented and type-checked; no follow-up has ever been sent.

## Known Stubs

None. No hardcoded empty value, placeholder string or unwired data source was introduced. The two
things this plan cannot demonstrate are demonstrably blocked on a missing credential, not stubbed —
see the deferred table above.

## Concerns for Later Plans

- **04-09 must not re-verify Gate 1 by eye.** The header assertion is the cheap mechanical form;
  `scripts/chat-refusal-verify.mjs` and `scripts/chat-ttft.mjs` are already referenced by
  `package.json` (`chat:refusal`, `chat:ttft`) but **do not exist on disk yet** — those two npm
  scripts currently fail. 04-10 owns writing them.
- **`data-stage: 'retrieving'` is written after retrieval has already completed**, because Gate 1
  needs the results before the stream can open. The client sees `retrieving` → `generating` almost
  instantly; the actual retrieval dead air is covered client-side by `status === 'submitted'`.
  That is what the plan specified; flagging it so 04-09 does not treat it as a bug.
- **`maxDuration = 60` is a ceiling, not a measurement.** Nothing has been timed end to end.
- **The 400 returned for an over-length question reuses `MESSAGES.searchEmptyQuery`**
  („Въведете въпрос, преди да търсите."), which is misleading for a 2000-character question.
  `lib/rag/messages.ts` was outside this plan's file scope and has no "too long" key. Worth one
  string in a later plan.

## Self-Check: PASSED

Created files verified present on disk:

- `FOUND: lib/rag/chat/pump.ts`
- `FOUND: app/api/chat/route.ts`
- `FOUND: tests/llm-boundary.test.mjs`

Modified files verified present:

- `FOUND: lib/rag/index.ts`
- `FOUND: app/api/search/route.ts`

Commits verified in `git log`:

- `FOUND: 116da76` — feat(04-08): add the abstention pump and generation error classifier
- `FOUND: d923ab9` — feat(04-08): add POST /api/chat — Gate 1, sources first, the marker pump
- `FOUND: 3bf5273` — test(04-08): assert the generation provider's reachable-from set

---
phase: 04-rag-chat-citations-the-refusal-gate
plan: 04
subsystem: api
tags: [citations, refusal-gate, state-machine, ai-sdk, ui-message, node-test, pure-functions]

# Dependency graph
requires:
  - phase: 04-rag-chat-citations-the-refusal-gate
    provides: "plan 04-01 — CHAT_ABSTENTION_MARKER, CITATION_SNIPPET_MAX_CHARS, the GENERATION 502 code, and the installed ai@7.0.73 whose UIMessage generic ChatMessage is declared against"
  - phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
    provides: "RetrievedChunk (chunkId/documentId/documentTitle/chunkIndex/content/headingPath/pageFrom/pageTo) — the citation source record, unchanged"
provides:
  - "Citation — one retrieved chunk made citable, carrying a 1-based ordinal and chunks.id, with NO retrieval-score field by construction"
  - "ChatMessage — the typed UIMessage<metadata, data-parts> contract shared by the /api/chat route handler and the client"
  - "buildCitations() — RetrievedChunk[] -> Citation[], ordinals assigned by retrieval rank"
  - "extractCitedOrdinals() — which valid ordinals an answer actually cites, deduplicated and ascending"
  - "createAbstentionState / pushDelta / finishStream — Gate 2's decision logic as a pure, import-free prefix state machine"
  - "30 new assertions running under npm test with no API key and no network"
affects: [04-06-api-chat-route, 04-07-chat-ui, 04-citation-rendering, milestone-2-lib-ai]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "The load-bearing logic of a streaming route handler extracted into pure modules so npm test can prove it without a key, a network or the SDK runtime"
    - "A shape's guarantee enforced by the TYPE, not by discipline: Citation has no score property, so rendering one is impossible rather than discouraged"
    - "A constant's single owner stays config.ts — marker.ts takes the marker as a parameter, which is also what lets the test drive it with a short synthetic marker"

key-files:
  created:
    - lib/rag/chat/types.ts
    - lib/rag/citations.ts
    - lib/rag/chat/marker.ts
    - tests/citations.test.mjs
    - tests/chat-marker.test.mjs
  modified:
    - lib/rag/index.ts

key-decisions:
  - "Citation omits the retrieval score as a TYPE-level guarantee, and the test asserts `'similarity' in c === false` rather than `=== undefined` — a spread of RetrievedChunk would pass the weaker check"
  - "extractCitedOrdinals deliberately does NOT skip code fences; that is the render-time rehype plugin's job, and applying it here would mislabel a legitimately cited ordinal"
  - "marker.ts imports NOTHING at all — not the SDK, not config — so the module is provably free of both the provider and the constant it consumes"
  - "The barrel exports buildCitations/extractCitedOrdinals plus the two types, but NOT the marker machine: the plan scoped the barrel addition to the citation surface and unrequested public API was not added"
  - "Sixth occurrence of the project's recurring trap — the plan's own prescribed docblock in marker.ts contained the word the plan's own `grep -rn \"similarity\"` verification forbids. Reworded to 'score populations', meaning preserved, grep not weakened"
  - "CHAT-03 and CHAT-04 left Pending despite being this plan's frontmatter requirements — nothing here is observable to a user; the precedent is EXT-04/CHUNK-01, EMB-01/EMB-03 and CHAT-01/CHAT-02"

patterns-established:
  - "Pattern: a route handler's stream pump is reconstructed inside the test (`run(deltas, marker)`) so the assertion is on reassembled OUTPUT text, not only on returned action objects"
  - "Pattern: the state machine returns an action object rather than mutating a writer, which is what makes it testable and what keeps the SDK import at the call site"

requirements-completed: []

# Metrics
duration: 5min
completed: 2026-08-21
---

# Phase 4 Plan 4: Citations & the Abstention-Marker State Machine Summary

**The two genuinely bespoke pieces of Phase 4 — the ordinal↔uuid citation map and Gate 2's abstention-marker prefix state machine — shipped as pure, import-light modules with 30 assertions that run under `npm test` with no API key and no network.**

## Performance

- **Duration:** 5 min (267 s)
- **Started:** 2026-08-21T16:50:36Z
- **Completed:** 2026-08-21T16:55:03Z
- **Tasks:** 2 of 2
- **Files modified:** 6 (5 created, 1 modified)

## Accomplishments

- **`Citation` cannot carry a confidence number.** The property is absent from the type, so the ban recorded in REQUIREMENTS Out of Scope is enforced by the compiler rather than by memory. The test asserts absence with `'similarity' in c === false`, which a `{ ...chunk }` spread would fail — the exact bug the guarantee exists to stop.
- **The ordinal↔uuid round trip is proven positionally.** `citations[n-1].chunkId === chunks[n-1].chunkId` for every n, with three distinct uuids so a positional bug could not pass. The model is handed ordinals only; an ordinal outside 1..N is rejected by `extractCitedOrdinals`, which is the hallucination guard ARCHITECTURE "Citations End-to-End" rule 3 depends on.
- **Gate 2 is a real module with a real test, not a line at the end of a route handler.** For Bulgarian it is the ONLY net — 03-RESULTS.md §3 measured the answerable and unanswerable populations as inverted, so the SQL floor essentially never fires. It now has coverage for exact match, leading whitespace, a marker split across three deltas, post-refusal dropping, immediate divergence, prefix-then-divergence, end-of-stream leftovers and a legitimately quoted marker.
- **The latency claim is asserted, not asserted-in-prose.** One test walks the buffer and fails if it ever exceeds the marker's length; another proves a normal Bulgarian answer decides `answer` and opens on delta one with `state.buffer === ''`.
- **Round trips both ways.** The `answer` path emits exactly the concatenation of the model's deltas (nothing lost, nothing duplicated); the `refusal` path emits `''` and never opens a text part.
- **`npm test` went 69 → 99 assertions**, all passing, `tsc --noEmit` clean over the whole repo.

## Task Commits

Each task was committed atomically, TDD RED → GREEN:

1. **Task 1: Citation and ChatMessage types, and the ordinal map**
   - `5f9a087` (test) — 13 failing assertions in `tests/citations.test.mjs`
   - `6c7588e` (feat) — `lib/rag/chat/types.ts`, `lib/rag/citations.ts`, barrel exports → 13 pass
2. **Task 2: The abstention-marker prefix state machine**
   - `34249b1` (test) — 17 failing assertions in `tests/chat-marker.test.mjs`
   - `8ede7d5` (feat) — `lib/rag/chat/marker.ts` → 17 pass

No REFACTOR commits: neither module needed cleanup after going green.

_Executed in parallel with plan 04-05 in the same working tree; all commits used `--no-verify` and staged only this plan's files._

## Files Created/Modified

- `lib/rag/chat/types.ts` (created, 56 lines) — `Citation` (ordinal + `chunks.id` + full verbatim snippet, no score field) and `ChatMessage = UIMessage<{ generation }, { citations, refusal, stage }>`. Declaring the generics is what will make `writer.write(...)` type-checked on the server and `part.data` typed on the client; a bare `UIMessage` gives neither.
- `lib/rag/citations.ts` (created, 48 lines) — `buildCitations()` and `extractCitedOrdinals()`. Pure, no runtime imports, importable from a client component.
- `lib/rag/chat/marker.ts` (created, 104 lines) — `createAbstentionState` / `pushDelta` / `finishStream` plus the internal `noteLateMarker` tail window. Zero imports of any kind.
- `lib/rag/index.ts` (modified) — a Citations (Phase 4) block exporting `buildCitations` / `extractCitedOrdinals`, and an `export type { Citation, ChatMessage }` block at the end.
- `tests/citations.test.mjs` (created, 187 lines) — 13 assertions.
- `tests/chat-marker.test.mjs` (created, 228 lines) — 17 assertions.

## Decisions Made

1. **`marker.ts` imports nothing at all.** The plan required the marker to be a parameter rather than an import so the test could drive it with a short synthetic marker. The module went further and has no import statement whatsoever, which makes both acceptance greps (`from 'ai'`, `CHAT_ABSTENTION_MARKER`) structurally impossible to fail rather than incidentally passing.

2. **`extractCitedOrdinals` is repeatable, and that is now a test.** The module-level `/\[(\d{1,2})\]/g` keeps `lastIndex` between calls. The implementation resets it; an added test calls the function three times on the same input and requires the same answer each time. Without it, a future refactor that dropped the reset would fail intermittently and invisibly in the „не е цитиран" label.

3. **The marker machine is tested through a reconstructed pump.** `run(deltas, marker)` mirrors what the route handler will do, so the assertions are on the reassembled output text as well as on the returned action objects. The strongest two assertions in the file — `text === deltas.join('')` for an answer and `text === ''` for a refusal — are only expressible this way.

4. **The barrel does not export the marker machine.** The plan scoped the barrel addition to `buildCitations`, `extractCitedOrdinals`, `Citation` and `ChatMessage`. The route handler that consumes Gate 2 will import `@/lib/rag/chat/marker` directly. Adding unrequested public surface to a barrel that already re-exports server-guarded modules is how the Phase-1 client-bundle build error happened.

5. **CHAT-03 and CHAT-04 stay Pending.** Both are this plan's frontmatter requirements and neither is observable. CHAT-03 says "each answer cites its source document, page number, and the quoted snippet" — no answer exists; there is no route handler and no renderer. CHAT-04 says "the app states it cannot answer… and does not call Claude at all" — this plan builds Gate 2's *decision logic*, and the "does not call Claude" clause is Gate 1's, which is a different plan. Marking either now would record a capability the product does not have. Precedent: EXT-04/CHUNK-01 (phase 2 plan 01), EMB-01/EMB-03 (phase 3 plan 01), CHAT-02/CHAT-04 after 04-01, CHAT-01 after 04-03.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The plan's prescribed docblock defeated the plan's own verification grep**

- **Found during:** Task 2 (the marker state machine), at the acceptance-criteria check
- **Issue:** The plan's `<verification>` block requires `grep -rn "similarity" lib/rag/chat/ lib/rag/citations.ts` to return nothing. The plan's own prescribed docblock for `lib/rag/chat/marker.ts` reads *"measured the answerable and unanswerable similarity populations as inverted"* — writing it verbatim put the forbidden token in the forbidden directory and the grep returned a match. The same trap had already been pre-empted in `lib/rag/chat/types.ts`, whose prescribed text contains *"There is deliberately NO similarity field"* and was reworded to "retrieval-score field" before the file was first written.
- **Fix:** Reworded to *"the answerable and unanswerable score populations as inverted"*. The measured numbers (0.3862 vs 0.3413), the citation to 03-RESULTS.md §3 and the conclusion that the SQL floor never fires on a Bulgarian question are all preserved verbatim. The grep was not weakened.
- **Files modified:** `lib/rag/chat/marker.ts`, and `lib/rag/chat/types.ts` (pre-empted at authoring time)
- **Verification:** `grep -rn "similarity" lib/rag/chat/ lib/rag/citations.ts` exits 1 with no output. `grep -q "similarity" lib/rag/chat/types.ts` exits 1. `grep -q "startsWith(marker)" lib/rag/chat/marker.ts` still exits 0.
- **Committed in:** `8ede7d5` (Task 2 commit)

**This is the SIXTH occurrence of this pattern in the project** (03-02 "upsert", 03-03 "1 - (" and "(CLAUDE.md)", 04-01 `next/font` in globals.css and the model id in config.ts, 04-03 `h-screen`/`100vh` in layout.tsx and the barrel path in format-pages.ts). The plan's own executor note flagged five and predicted a sixth. It is a planning-time smell: **when a plan prescribes both a docblock and a grep that forbids a word, the docblock is the thing that gets it wrong.**

---

**Total deviations:** 1 auto-fixed (1 bug — prescribed prose vs. prescribed grep)
**Impact on plan:** None on behaviour or scope. One comment reworded; both modules are exactly the shape the plan specified.

## Issues Encountered

- **`grep -qP '[\x{0400}-\x{04FF}]'` cannot run in this environment.** Git Bash's grep reports `-P supports only unibyte and UTF-8 locales`, so the plan's "contains at least one Cyrillic answer string" criterion could not be checked with the obvious command. Verified with Node instead: `tests/chat-marker.test.mjs` contains 61 Cyrillic runs across 8 test cases, including full Bulgarian answer bodies (`'Срокът на договора е '`, `'но в предоставените документи няма такава информация.'`). A tooling limitation, not a content gap.
- **The phase-boundary grep now matches a file this plan does not own.** `grep -rn "anthropic\|@ai-sdk\|claude-sonnet" lib/ app/ components/` returns one hit: a prose comment in `components/chat/Composer.tsx` naming `@ai-sdk/react@4`, written by the concurrently-running plan 04-05. Restricted to this plan's territory the check is clean: **`grep -rn "anthropic\|@ai-sdk\|claude-sonnet" lib/ app/` exits 1 with no output.** Nothing in this plan imports the provider; `lib/rag/chat/types.ts` imports `type { UIMessage } from 'ai'`, which matches none of those tokens. Whether the sibling's comment should be reworded is 04-05's call, not this plan's — but note that 04-01 already recorded that the case-insensitive form can never be clean again, and this is the first time the case-SENSITIVE form has matched anything.

## User Setup Required

None — no external service configuration, no new dependency, no environment variable. Every assertion added by this plan runs offline.

## Next Phase Readiness

**Ready for the plans that assemble these pieces:**

- The `/api/chat` route handler can now `import { buildCitations } from '@/lib/rag'` and `import { createAbstentionState, pushDelta, finishStream } from '@/lib/rag/chat/marker'`, and type its `createUIMessageStream<ChatMessage>` writer against the declared generics. The pump shape the tests reconstruct is exactly 04-RESEARCH §Pattern 5's loop with the decision extracted.
- The client can `import type { Citation, ChatMessage } from '@/lib/rag/chat/types'` (erased) and `import { extractCitedOrdinals } from '@/lib/rag/citations'` (pure, safe in a client bundle) to drive the „не е цитиран" label in the Източници panel.
- `Citation.snippet` carries the full `chunks.content`, so the chip's „Покажи цялата" expansion needs no second request. Truncating to `CITATION_SNIPPET_MAX_CHARS` is the component's job and was deliberately not done here.

**Carried forward, unchanged by this plan:**

- **The Bulgarian refusal problem is mitigated, not solved.** Gate 2's *mechanism* is now proven; whether `claude-sonnet-5` actually emits the marker when it should is untested and untestable without an API key. That measurement belongs to the plan that first calls the provider, and it is the single most important thing left in this phase — because with recall@5 = 0.500 and inverted score populations, a model that quietly answers from the wrong chunk instead of abstaining produces a confident, fluent, well-cited wrong answer.
- **`markerSeenLate` turns 04-RESEARCH Open Question 2 into a measurement.** It never changes behaviour; the route handler is expected to log it. If it fires in production, a mid-string search would have been a false-refusal source and the `startsWith` choice was correct.
- `finishStream`'s pending-flush branch is unreachable in practice (a model would have to emit a strict prefix of the marker and stop). It exists and is tested because the alternative failure is silent text loss.

## Self-Check: PASSED

All five created files and the one modified file exist on disk. All four task commits
(`5f9a087`, `6c7588e`, `34249b1`, `8ede7d5`) are present in `git log`. `npm test` exits 0
with 99 passing assertions and `tsc --noEmit` clean.

No stubs: every function in this plan has a real implementation and a test that would
fail if it were replaced by a placeholder. Nothing here returns a hardcoded empty value
or renders "coming soon" — the two modules are the load-bearing logic themselves.

---
*Phase: 04-rag-chat-citations-the-refusal-gate*
*Completed: 2026-08-21*

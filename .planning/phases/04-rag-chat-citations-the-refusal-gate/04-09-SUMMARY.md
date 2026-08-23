---
phase: 04-rag-chat-citations-the-refusal-gate
plan: 09
subsystem: ui
tags: [chat-ui, ai-sdk, usechat, streaming, citations, refusal, autoscroll, partial-failure, checkpoint-partially-exercised]

# Dependency graph
requires:
  - phase: 04-03
    provides: the h-[100dvh] dashboard shell with an unpadded, width-unconstrained <main>, which is what lets /chat own a full-height column and a bottom-pinned composer
  - phase: 04-05
    provides: Composer, StageIndicator, RefusalCard and both empty states
  - phase: 04-07
    provides: AnswerBody, CitationChip and the „Източници (N)" disclosure
  - phase: 04-08
    provides: POST /api/chat — the transient data-stage frames, the data-citations frame ahead of the first token, the data-refusal frame, and the classified Bulgarian error copy
provides:
  - "components/chat/MessageTurn.tsx — a refusal returns above every line that could render a chip or the sources panel, so the suppression is structural rather than a condition someone can forget"
  - "components/chat/MessageTurn.tsx — the partial-failure turn: prose kept, labelled „незавършен отговор", retry sends a NEW turn"
  - "components/chat/ChatPanel.tsx — useChat over DefaultChatTransport with a FUNCTION body, throttle 50, stages from onData only, conditional auto-scroll, client-held reset"
  - "app/(dashboard)/chat/page.tsx — the /chat server page; /chat is no longer a 404"
  - "app/page.tsx — / redirects to /chat, so signing in lands on the product's strongest screen"
  - "OBSERVED ONCE, LOCALLY BY A HUMAN: a Bulgarian question at /chat streamed cited Bulgarian prose with a [1] marker and the „Източници" panel present"
  - "SIX checkpoint items that were NOT exercised, handed forward to 04-11's UAT rather than assumed"
affects: [04-11 the exit gate — its UAT must pick up the six unexercised items below, and its scenario-5 copy is stale after UI-SPEC amendment A-01]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A rule that must never be violated is enforced by an early RETURN placed above every line that could violate it, not by a condition repeated at each call site"
    - "A transport body that reads mutable UI state is a FUNCTION over a ref, so a filter change lands on the next request without tearing down and rebuilding the chat"
    - "A checkpoint that a human answered PARTIALLY is recorded item by item — what they looked at is recorded as observed, and what they did not is carried forward by name"

key-files:
  created:
    - components/chat/MessageTurn.tsx
    - components/chat/ChatPanel.tsx
    - app/(dashboard)/chat/page.tsx
  modified:
    - app/page.tsx

key-decisions:
  - "The transport's `body` is a function reading a ref that an effect keeps current — an object literal captures the document filter at construction and silently searches the previous turn's scope"
  - "A failure BEFORE the stream opens arrives as the route's raw JSON envelope, so ChatPanel unwraps `{\"error\":\"…\"}` to the Bulgarian sentence inside it rather than rendering braces and an English field name on the product's most visible screen (commit 71ed780)"
  - "An HTTP failure with no assistant message to hang the notice on gets a SYNTHETIC empty assistant turn, so the notice and its retry keep their single call site in MessageTurn instead of growing a second one in ChatPanel"
  - "FOUR of the checkpoint's eleven steps were answered by the human. The other seven are recorded as NOT exercised, not as passed — six of them are named and handed to 04-11"
  - "No requirement is marked complete by this plan. CHAT-05 has never been exercised anywhere in this project; CHAT-01/02/03 have one local, single-question observation, and the phase's requirement closure belongs to 04-11 on the DEPLOYED URL"

requirements-completed: []

# Metrics
duration: 6min implementation (2026-08-21T20:27→20:33 +03:00); checkpoint open 2026-08-21 → 2026-08-23
completed: 2026-08-23
---

# Phase 4 Plan 9: MessageTurn, ChatPanel, the /chat Page and the Landing Redirect Summary

**`/chat` is assembled and is the screen the operator lands on — a full-height transcript with a bottom-pinned composer, a streamed cited answer, a refusal card that structurally cannot ship evidence beside it, and a mid-stream failure that keeps the prose it already showed. A human ran it in a real browser and approved FOUR things; the checkpoint asked for eleven, and the other seven are recorded here as unexercised rather than as passed.**

## Performance

- **Duration:** 6 min of implementation (task commits `00063e1` 20:27:23 → `857e28d` 20:33:17, +03:00, 2026-08-21). The blocking checkpoint then stayed open from 2026-08-21 to 2026-08-23.
- **Tasks:** 3 of 3 (Task 3's code half shipped; its human half was answered in part — see below)
- **Files created:** 3
- **Files modified:** 1
- **Application code changed while closing this plan:** none

## What Was Built

### Task 1 — `components/chat/MessageTurn.tsx` (commit `00063e1`)

One turn, four shapes: the user's question, the assistant's cited answer, a refusal, and an answer whose generation died partway.

The plan said this file owns two rules and must not get either wrong, and both are enforced by structure rather than by discipline:

1. **A refusal renders the refusal card and returns.** `if (refusal) return <RefusalCard … />` sits above every line that could render a `CitationChip` or the `SourcesPanel` — asserted mechanically (`indexOf('RefusalCard') < indexOf('CitationChip')` and `< indexOf('SourcesPanel')`). The route emits `data-citations` **before** the first token, so a gate-2 refusal genuinely arrives with retrieved evidence attached; suppressing it is the point, because evidence beside a refusal reads as "it found something after all" and both gates must render identically.
2. **A mid-stream failure keeps the partial prose**, labels it „незавършен отговор" at `text-xs text-neutral-600`, and offers „Опитай пак" which sends a **new** turn rather than mutating the failed one. Case B (zero tokens ever arrived) replaces the turn outright, so an empty card is never left on screen.

`--color-destructive` appears exactly once in the file (the notice), `role="alert"` exactly once, and the marker→chip pairing is per-turn state so two answers on screen do not fight over one open passage.

### Task 2 — `components/chat/ChatPanel.tsx` (commits `3eef893`, `71ed780`)

`useChat<ChatMessage>` over a `DefaultChatTransport` constructed **once**, with `body: () => ({ documentIds: documentIdRef.current ? [documentIdRef.current] : null })`. The function form is the decision: an object literal captures the filter at construction, so the second turn would silently search the scope the first turn was given. `throttle: 50` limits React re-renders without holding the stream back. Stage frames arrive through `onData` only and the row is removed the instant the streaming assistant turn has a `text` part. Auto-scroll pins the transcript only when the reader is already within `CHAT_AUTOSCROLL_THRESHOLD_PX` of the bottom.

`71ed780` is an auto-fix, not a rewrite — see Deviations 1.

### Task 3, code half — `app/(dashboard)/chat/page.tsx` and `app/page.tsx` (commit `857e28d`)

A server page mirroring `search/page.tsx`: `force-dynamic`, `listDocuments()`, mapped to `{id,title,status}`, **no wrapper element** (a centred padded column here would re-break the shell 04-03 built and push the composer off screen). `app/page.tsx` redirects to `/chat` with a comment saying the change is deliberate.

## The human checkpoint — what was actually observed

The checkpoint was raised as `blocking` and the human ran a live dev server. They replied „одобрено" to **four** specific items. Those four, and only those four, are recorded as observed:

| # | What the human looked at | What they reported |
|---|---|---|
| 1 | `/chat` answering „какъв е срокът на договора?" | Streamed **Bulgarian prose** with a `[1]` citation and the „Източници" panel **present** |
| 2 | The refusal card for an off-topic question | The **new outline control** („Потърси сам в документите"), confirmed as no longer confusable with the header nav entry |
| 3 | *(context — belongs to quick task `260821-vcf`)* cookie deleted → `/search?q=тест` → login | Field **pre-filled „тест"**, counter `4 / 1000` |
| 4 | *(context — belongs to quick task `260821-vcf`)* `/login?next=https://evil.com` → login | Stays on localhost, lands on `/chat` |

Items 3 and 4 are **not this plan's** — they close a different task and are recorded here for one reason only: together they show that the refusal card's `/search?q=<question>` escape hatch is a **live destination**, and that it survives an auth bounce. That is the destination step 6 of this checkpoint hands the reader to.

Nothing beyond these four rows was reported, and nothing beyond them is claimed anywhere in this document.

## ⚠️ NOT VERIFIED — six items carried into 04-11's UAT

The checkpoint asked for eleven steps. **The four approvals above do not cover them.** The following were never exercised and must not be read as passed. 04-11 owns them:

1. **Step 4's interaction half — the citation pairing.** Clicking an inline `[n]` marker to turn it blue and open its matching chip, and „Покажи цялата" / „Скрий" expanding and collapsing the full passage. The human saw *that* a `[1]` marker rendered; nobody clicked one. This is the interactive half of `CHAT-03`.
2. **Step 7 — the follow-up (`CHAT-05`).** A short follow-up answered using the prior conversation. **Never exercised anywhere in this project**, by a human or by a script. `CHAT_MAX_HISTORY_MESSAGES` has never been observed doing anything.
3. **Step 8 — the document filter scoping an answer's SOURCES to one document.** The filter's plumbing (the function `body`) is asserted by code inspection only; no one has watched the „Източници" list narrow to a single document after changing the dropdown between turns. This is the one behaviour the plan singled out as the failure the function-body decision exists to prevent, so it is unobserved precisely where it matters.
4. **Step 10 — auto-scroll.** Scrolling up mid-stream and the view staying put. The threshold arithmetic is unobserved; a sign error here is invisible in code review and obvious in a browser.
5. **Step 2's no-documents variant.** The empty state shown when the corpus holds no `ready` document. **Unreachable without emptying the corpus** (five ready documents, 143 embedded chunks), so it is recorded as unverified rather than deferred to a step someone might attempt destructively.
6. **Step 11's mobile clause — chips going full width** at ~380px. The single-column layout and the pinned composer were not reported either; the chip-width rule is called out separately because `MessageTurn` implements it with a conditional wrapper class (`w-full` when expanded, `w-full sm:max-w-md` otherwise) that only a narrow viewport exercises.

Beyond those six, these steps were also **not reported**, and are noted so 04-11 does not inherit a false baseline: step 1's landing/nav check as a check in its own right, step 2's *with*-documents empty state and its example chips, step 3's **ordering** claim (chips must arrive before any text), step 5's detail (every retrieved chunk listed, uncited ones marked „не е цитиран", and no percentage or decimal anywhere), step 6's click-through from the card to a pre-filled `/search`, and step 9 („Нов разговор" clearing the transcript without a page reload).

## What changed under this checkpoint while it was open

The checkpoint was raised on 2026-08-21 into a world that no longer exists, and three things moved before it was answered:

- **The keyless/with-key split is obsolete.** The checkpoint was raised when `ANTHROPIC_API_KEY` did not exist and it divided the eleven steps into 4½ doable and 6½ blocked. Quick task `260822-rk7` **removed that vendor entirely**: generation runs on OpenAI `gpt-5.4-mini` through the existing `OPENAI_API_KEY`. There is no second key and there never will be. Every step is now reachable — which is exactly why the six above are carried as *unexercised* rather than as *blocked*.
- **The refusal card's escape hatch was redesigned** — outline control, new copy „Потърси сам в документите", recorded as **A-01** in `04-UI-SPEC.md` (commit `d9ebf89`, files owned by 04-05). **Checkpoint step 6 as written tests the OLD control** („Провери в Търсене", bare underlined text). The human's approval item 2 is against the new one.
- **The corpus grew from 2 documents to 5** (143 embedded chunks): `MAP_Guidance_BG.pdf` (bg, 18pp, 42 chunks), `p516.pdf` (en, 15pp, 35 chunks) and `injection-bg-en.md` (bg, 6 chunks) landed beside `prilojenie-6.pdf` and the ToS template. `npm run chat:preflight` reports **`ready`**, re-run at this plan's close.

## The „broken link" reported at this checkpoint was not a defect

The one negative finding raised at this checkpoint — „Провери в Търсене" landing on `/search` with an empty field and no `?q=` — was investigated in `.planning/debug/refusal-search-link-empty-q.md` (commit `42e664c`) and **no code was changed**, deliberately. Six hypotheses were eliminated against a real headed Chrome driven over the DevTools Protocol with real mouse events: the anchor's `href` carried the fully percent-encoded question, `history.pushState` received it verbatim, the textarea prefilled, the counter read `19 / 1000`, and it held at both 1280×900 and 440×900. The symptom is produced by clicking the **header nav** „Търсене" (`href="/search"`), which sits on screen beside the card at the moment of a refusal.

The corroboration is what made it actionable rather than a shrug: **the debug session's own first automated selector, written before it knew the answer, matched the same wrong control.** Two independent agents, same mistake — which is a fact about the screen, not about the tester. That is the evidence behind A-01, and it is why the fix was a change of *form* (a bordered control reads as "an action about this message"; bare underlined text reads as navigation) rather than a change of wording, which Bulgarian cannot deliver here because both labels share a root.

The investigation also logged two out-of-scope findings. One of them — `middleware.ts` dropping the query string on the auth redirect — was subsequently fixed by quick task `260821-vcf` (`6d6c267`), and the human's approval items 3 and 4 are that fix observed. The other, `SearchPanel.tsx:38`'s remount assumption, is still standing and still fragile.

## Verification Performed

Machine checks re-run at this plan's close, with no application file changed:

| Check | Result |
|---|---|
| `npm test` (runs `tsc --noEmit` over the whole project first) | **exit 0 — 171 pass, 0 fail** |
| `grep -rnE "toFixed\|\.similarity" components/chat/` | no match (exit 1) — no retrieval score can reach the screen |
| `grep -rn "from '@/lib/rag'" components/chat/` | no match (exit 1) — the server-only barrel is absent from every client component |
| `MessageTurn`: `RefusalCard` index < `CitationChip` and < `SourcesPanel` | **true** — the suppression is structural |
| `MessageTurn`: `text-destructive` count / `role="alert"` count | `1` / `1` |
| `MessageTurn`: `data-refusal`, `scrollIntoView`, `max-w-[85%]`, `chatPartialAnswerLabel`, `chatRetry` | all present |
| `ChatPanel`: `DefaultChatTransport`, `api: '/api/chat'`, `body: () =>`, `throttle: 50`, `onData`, `data-stage`, `CHAT_AUTOSCROLL_THRESHOLD_PX`, `max-w-3xl`, `overscroll-contain`, `min-h-0 flex-1`, `setMessages([])`, `import type { ChatMessage }` | all present |
| `ChatPanel`: `experimental_throttle`, `max-w-4xl`, `isLoading`, `handleSubmit`, `handleInputChange`, a literal `64` | all absent |
| `app/(dashboard)/chat/page.tsx`: `force-dynamic` + `listDocuments`, no `mx-auto`/`max-w-`/`px-6`/`py-8`, no `'use client'` | all hold |
| `app/page.tsx`: `redirect('/chat')` present, `/documents` absent | holds |
| `npm run chat:preflight` | **`ready`** — 5 ready documents, 143 chunks, all embedded |
| `npm run build` | **deliberately not re-run** — see Deviations 4 |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The route's JSON envelope was rendered raw to the user**

- **Found during:** Task 2 (ChatPanel)
- **Issue:** Two different failures reach the same place. A failure *inside* an open stream arrives as the route's classified Bulgarian sentence and is fine. A failure *before* the stream opens is an HTTP status, and the transport throws with the **raw response body** as `error.message` — for this route a JSON envelope. Unmodified, `/chat` would put `{"error":"…"}` — braces and an English field name — in front of the operator on the product's most visible screen.
- **Fix:** `readableFailure()` unwraps `{ error: string }` when the message starts with `{`, falls through to the raw text if it is not JSON after all, and falls back to `MESSAGES.generationInterrupted` only if there is nothing at all. The stream-internal path is untouched and still passes through verbatim.
- **Files modified:** `components/chat/ChatPanel.tsx`
- **Commit:** `71ed780`
- **Verification at the time:** observed live — `POST /api/chat` returned 502 with exactly that envelope.

**2. [Rule 2 - Missing critical] A pre-stream failure had no turn to attach itself to**

- **Found during:** Task 2
- **Issue:** If the request fails before the stream opens, `useChat` produces **no assistant message**. The notice and its retry had nothing to hang on and the user's question would have vanished into silence.
- **Fix:** a synthetic empty assistant turn (`{ id: 'pending-failure', role: 'assistant', parts: [] }`) is rendered when `status === 'error'` and the last message is not an assistant message. It routes through `MessageTurn`'s zero-token branch, so the notice and its retry keep their single call site instead of being duplicated into `ChatPanel`.
- **Files modified:** `components/chat/ChatPanel.tsx`
- **Commit:** `3eef893`

**3. [Checkpoint fallout, outside this plan's file set] The refusal escape hatch became an outline control**

- **Found during:** Task 3's checkpoint, via the debug investigation it triggered
- **Issue:** the escape hatch and the header nav entry shared the keyword „Търсене" and the same bare-underlined form; a human and an automated selector independently followed the wrong one, and the wrong one fails **silently** on a legitimate-looking page.
- **Fix:** form and copy changed — bordered control, „Потърси сам в документите". Recorded as amendment **A-01** in `04-UI-SPEC.md` with the evidence.
- **Files modified:** `components/chat/RefusalCard.tsx`, `lib/rag/messages.ts`, `04-UI-SPEC.md` — **all owned by plan 04-05, not by this one.** Recorded here because it is what closes this checkpoint's only negative finding.
- **Commit:** `d9ebf89`
- **Consequence for 04-11:** its UAT scenario 5 still names „Провери в Търсене". That copy no longer exists.

**4. [Parallel-safety] `npm run build` was not re-run at this plan's close**

- **Found during:** final verification
- **Issue:** the plan's verification asks for `npm run build`. A dev server is live on port 3000 in this working directory and `next build` and `next dev` share `.next`; running it would risk corrupting a running server — the same constraint 04-10 recorded for the same reason.
- **Substituted at equal strength rather than skipped:** `npm test` runs `tsc --noEmit` over the whole project and exits 0 with 171 tests passing, and **no application file has changed since the task commits** — the working tree carries no modification to `components/`, `app/` or `lib/`. There is no edit between the last build-verified state and this one for a build to catch.
- **Files modified:** none

---

**Total deviations:** 4 (1 bug, 1 missing-critical, 1 checkpoint-driven redesign outside the file set, 1 parallel-safety substitution)
**Impact on plan:** no scope creep. Two auto-fixes were required for the failure path to be readable at all; the third is the checkpoint's own finding closed on evidence; the fourth substitutes a check without weakening it.

### Prescribed text vs. prescribed grep

**No new occurrence.** This plan's grep criteria are all scoped to `components/chat/`, `app/(dashboard)/chat/page.tsx` and `app/page.tsx`, so nothing written in this document can defeat one. The plan's one prose criterion — *"the 11 steps are recorded in the SUMMARY with what was actually observed, not with 'verified'"* — is honoured in substance: no checkpoint step is recorded as passed on the strength of anything but the human's own four replies, and the word "verified" appears above only against machine checks that were actually run. The project's running count of the trap therefore stands at **eighteen**, unchanged.

## Issues Encountered

- The checkpoint returned **partial** approval, which the resume signal did not anticipate — it asked for „одобрено" *or* a list of failing step numbers, and got „одобрено" against four items of its own choosing. Recording that as "all 11 passed" was the available shortcut and would have handed 04-11 a false baseline for the two behaviours nobody has ever seen work (`CHAT-05`, the document filter's effect on sources). It is recorded item by item instead.
- The checkpoint's step 6 tested a control that was replaced while the checkpoint was open, so the step as written is no longer executable. The human's approval is against the replacement.

## Requirements

**`CHAT-01`, `CHAT-02`, `CHAT-03` and `CHAT-05` all stay Pending.** This plan marks nothing complete.

- **`CHAT-01`** (ask a question, get an answer grounded in the uploaded documents) — the evidence now *exists* for the first time in the project: one Bulgarian question, one streamed cited answer, one local dev server. One question on one document in one language is not the requirement, and the phase's requirement closure is 04-11's job on the **deployed URL** across all four language pairs.
- **`CHAT-02`** (streams token by token) — the human reported streamed prose, locally. Success Criterion 2 asks for a first-token measurement **on the deployed URL**, and no such number has ever been taken.
- **`CHAT-03`** (each answer cites document, page and snippet) — a `[1]` marker rendered and the „Источници" panel was present. The chip's contents, the page number and the marker→chip pairing were **not** looked at (carried item 1).
- **`CHAT-05`** (follow-ups work within a session) — **never exercised, by anyone, anywhere in this project.** Marking it would be a false claim.

This is the **ninth** instance of the project's primitives-then-observability precedent (`EXT-04`/`CHUNK-01`, `EMB-01`/`EMB-03`, then `CHAT-*` after 04-01, 04-03, 04-04, 04-05, 04-07, 04-08, 04-10) — with one difference worth naming: for the first eight the requirement was *unobservable*. Here it is observable and was observed once. The bar for closing it is the exit gate's, not this plan's.

## Known Stubs

None. Nothing on this screen is hardcoded, placeholdered or wired to mock data — the transcript comes from the live route, the document filter from `listDocuments()`, and every string from `lib/rag/messages.ts`. The two states that render without real data (the no-documents empty state, carried item 5) do so because the corpus condition for them is genuinely absent, not because they are stubbed.

## Concerns for Later Plans

- **04-11 must not treat this screen as verified.** Six named items were never exercised, two of them (`CHAT-05`, the filter's effect on sources) never anywhere in the project. Its UAT as written covers the follow-up (scenario 6), scroll (10) and mobile (11) but **not** the citation pairing interaction, **not** the document filter, and **not** the no-documents empty state. Those three need adding.
- **04-11's UAT scenario 5 quotes dead copy.** It names „Провери в Търсене"; A-01 replaced it with the outline control „Потърси сам в документите". A human handed that scenario will look for a control that does not exist. `04-11-PLAN.md` is not this plan's file and was left untouched.
- **The confusable-pair finding has one half still open.** A-01 changed the card. `components/shell/AppHeader.tsx`'s „Търсене" nav entry is unchanged, which is correct — but it means the mitigation lives entirely in one of the two controls.
- **`SearchPanel.tsx:38` still assumes a remount** for `useState(initialQuery)` to pick up a new `?q=`. Verified true today by the debug session. If a future change makes `/search` persist across that navigation, the refusal card's hand-off silently stops prefilling and nothing fails loudly.
- **The corpus is five documents deep now, and the retrieval numbers behind this screen are Phase 3's.** recall@5 = 0.500 on Bulgarian with inverted score populations: a wrong answer seen at 04-11 is more likely a retrieval failure wearing a generation failure's clothes. The „Източници" panel is the instrument that tells the two apart, and it is the one part of this screen a human has seen only in passing.

## Next Phase Readiness

`/chat` is complete, reachable, and is the landing screen. 04-11 can deploy and run its instruments against it without touching this plan's files. What it inherits: four observed behaviours, six named unexercised ones, and four requirements that are now *observable* for the first time and close on its evidence, not on this plan's.

## Self-Check: PASSED

Created/modified files verified present on disk:

- `FOUND: components/chat/MessageTurn.tsx`
- `FOUND: components/chat/ChatPanel.tsx`
- `FOUND: app/(dashboard)/chat/page.tsx`
- `FOUND: app/page.tsx`

Commits verified in `git log`:

- `FOUND: 00063e1` — feat(04-09): add MessageTurn — user, answer, refusal, partial failure
- `FOUND: 3eef893` — feat(04-09): add ChatPanel — useChat, the transport, stages, auto-scroll, reset
- `FOUND: 71ed780` — fix(04-09): unwrap the route's JSON envelope before showing a failure
- `FOUND: 857e28d` — feat(04-09): add the /chat page and land the operator on it
- `FOUND: 42e664c` — docs(04-09): record the refusal-search-link investigation
- `FOUND: d9ebf89` — fix(chat): make the refusal escape hatch an outline control with distinct copy (04-05's files; this checkpoint's finding)

---
*Phase: 04-rag-chat-citations-the-refusal-gate*
*Completed: 2026-08-23*
</content>
</invoke>

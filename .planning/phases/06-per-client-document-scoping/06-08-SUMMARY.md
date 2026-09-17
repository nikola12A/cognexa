---
phase: 06-per-client-document-scoping
plan: 08
subsystem: chat-ui
tags: [scoping, chat, citations, ui, resumed-session]
requires:
  - "06-04: RetrievedChunk.clientId/clientName from the scoped second read; ClientScope type"
  - "06-05: clientScope REQUIRED on /api/chat's wire; assertClientInTenant; listClientNames; the Phase 6 copy set"
provides:
  - "The chat client picker — the only retrieval-scope control in chat, persisted across turns and reloads"
  - "data-scope: a per-turn stream part naming what the request actually searched"
  - "ScopeBadge — the neutral per-turn scope label, on answers and refusals alike"
  - "Citation.clientId / Citation.clientName, rendered on every chip"
affects:
  - "06-09: the isolation test now has three visible surfaces to assert against, not just the SQL predicate"
  - "06-10: the human verification surface for the chat half of the phase is complete"
tech-stack:
  added: []
  patterns:
    - "Per-turn truth travels on the stream, not in client state — the server is the only party that knows what it searched"
    - "One wrapper component every branch returns through, so a cross-cutting UI element cannot be forgotten on one path"
    - "localStorage preferences are validated against server data on rehydration, never trusted as-is"
key-files:
  created:
    - components/chat/ScopeBadge.tsx
  modified:
    - components/chat/ChatPanel.tsx
    - components/chat/Composer.tsx
    - components/chat/MessageTurn.tsx
    - components/chat/CitationChip.tsx
    - app/(dashboard)/chat/page.tsx
    - app/api/chat/route.ts
    - lib/rag/chat/types.ts
    - lib/rag/citations.ts
    - tests/citations.test.mjs
decisions:
  - "The badge reads a server-written data-scope stream part, not the client's captured send-time value"
  - "The client list is read server-side in chat/page.tsx rather than fetched from GET /api/clients"
  - "A client scope naming the sentinel shared row is deliberately not special-cased in the route"
  - "SCOPE-03 left Pending — this plan satisfies its chat clause only; 'everywhere' spans 06-06 and 06-07"
metrics:
  duration: ~50min (resumed session)
  tasks: 3
  files: 10
  completed: 2026-09-17
---

# Phase 6 Plan 08: Chat Client Picker, Scope Badge and Client-Named Citations Summary

The chat now tells the truth about what it was allowed to search: a persistent client picker replaces the inert document dropdown, every assistant turn — answered or refused — wears a neutral badge naming the scope that turn was actually sent with, and every citation chip names the client its document belongs to.

## What Was Built

**Task 1 — the picker replaces the dropdown, and it persists (SCOPE-08).**
`Composer.tsx` had already been converted in the interrupted session; this session finished the other half. `ChatPanel.tsx`'s `documentId` state and its write-only `documentIdRef` became `clientId`/`clientIdRef`, and the transport's request body now sends `clientScope: { kind: 'client', clientId } | { kind: 'shared' }` — read through the ref at request-build time, so a scope change lands on the next request rather than retroactively on an open one. The selection is persisted to `localStorage` under one named key, with the firm-wide tier stored as the *absence* of the key so "never chose" and "chose the firm-wide tier" rehydrate identically. `chat/page.tsx` now reads the client list server-side alongside the documents.

**Task 2 — the scope badge (SCOPE-11, SCOPE-12).**
New `ScopeBadge.tsx`: text-only, neutral surface/border/text, `aria-label` carrying the same string it displays. `lib/rag/chat/types.ts` gained a `scope: { clientName: string | null }` data part, and `app/api/chat/route.ts` writes it as the first frame of *both* streams — the gate-1 refusal stream and the main generation stream. `MessageTurn.tsx` routes every assistant branch through a single new `AssistantTurn` wrapper that renders the badge above the turn.

**Task 3 — client names on citations (SCOPE-13).**
`Citation` gained `clientId`/`clientName`, mapped through `buildCitations` from the `RetrievedChunk` fields 06-04 added. `CitationChip.tsx` appends one neutral `· {clientName}` span after the page range on the existing baseline row.

## Key Decisions

**1. The badge reads the server's `data-scope` part, never the client's own send-time value.**
The plan allowed either and preferred the stream part; it is the right preference for a reason worth recording. "What the picker held when I built the body" and "what the server actually searched" are separated by a round trip and by server-side re-validation (`assertClientInTenant` can reject an id the client happily sent). A badge built from the client's belief would, in exactly the failure case that matters, state the right scope over a search that used a different one — which is strictly worse than no badge, because it manufactures confidence. Making it a *per-turn* part is the second half: switching the picker cannot retro-label turns already on screen.

**2. The client list is read server-side, not fetched from `GET /api/clients`.**
The plan named the route. `/chat` is already a `force-dynamic` server component that hands `documents` down as plain data, so a client-side fetch would buy a loading state and a flash of a picker containing only its default row, in exchange for nothing. The property SCOPE-03 actually requires — that the firm-wide row is labelled from the sentinel client's own `name` in the data rather than from a hardcoded string — is unchanged; only the transport differs. `MESSAGES.sharedClientName` remains the fallback.

**3. A client scope naming the sentinel shared row is not special-cased.**
`{ kind: 'client', clientId: <the shared row> }` would produce the mildly redundant „Търсено в: Общи документи на кантората + общи документи". The picker cannot produce it — it sends `{ kind: 'shared' }` for that tier — and `resolveScopeIds` already dedupes the id, so *retrieval is correct either way*. Detecting it would cost an extra round trip on the hot path of every scoped request to fix a sentence only a hand-built API call can reach.

**4. SCOPE-03 was deliberately NOT ticked.**
Its wording is "presented **everywhere** as a named scope". This plan satisfies its chat clause completely, but the upload selector and the `/documents` filter belong to 06-07 and the `/clients` page to 06-06. Ticking it here would claim three surfaces on the evidence of one. Annotated in the traceability table instead — the same honesty precedent as 06-05 ticking none of its four.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `ChatPanel.tsx` was left in a non-compiling state by the interrupted session**
- **Found during:** Task 1, at resumption
- **Issue:** `Composer.tsx` had been fully converted to the client picker (`clients`, `clientId`, `onClientChange`), but `ChatPanel.tsx` still passed `documents`/`documentId`/`onDocumentIdChange`. The new `ClientOption` type and the storage-key constant had been added but were unused. The prop contract did not typecheck.
- **Fix:** Completed the conversion as Task 1 specified. No work was redone — `Composer.tsx` was left exactly as the prior session committed it.
- **Files modified:** `components/chat/ChatPanel.tsx`
- **Commit:** f7c1f52

**2. [Rule 2 - Missing critical functionality] `app/(dashboard)/chat/page.tsx` was not in the plan's file list**
- **Found during:** Task 1
- **Issue:** The plan's `files_modified` named only the two components, but `Composer` now requires a `clients` prop and nothing was supplying one. The picker cannot exist without a data source.
- **Fix:** The page reads `listClients()` in parallel with `listDocuments()` and hands down an explicitly narrowed projection (id, name, isShared, archivedAt) rather than the full `ClientSummary`.
- **Files modified:** `app/(dashboard)/chat/page.tsx`
- **Commit:** f7c1f52

**3. [Rule 2 - Missing critical functionality] `tests/citations.test.mjs` had to change, and gained a test**
- **Found during:** Task 3
- **Issue:** The test pins `Object.keys(citation).sort()` to an exact list — the assertion that stops a `{...chunk}` spread leaking retrieval scores into a citation. Adding two fields necessarily fails it. The plan required `npm run test` to pass without naming the file.
- **Fix:** Added both keys to the pinned set, made the fixture **mixed-tier** (two chunks under a client, one under the shared row — what a client-scoped search actually returns), and added a test asserting the *values* per chunk, not merely their presence. A key-set pin would not catch a chip showing its neighbour's client name, which is the bug that ships silently.
- **Files modified:** `tests/citations.test.mjs`
- **Commit:** 9b1b1d1

**4. [Rule 1 - Bug] The ScopeBadge docblock defeated the plan's own grep — occurrence eleven**
- **Found during:** Task 2 verification
- **Issue:** `grep -nE "bg-accent|text-accent|🔎|svg" components/chat/ScopeBadge.tsx` must return nothing. My docblock explained *why* there is no icon by quoting 06-CONTEXT.md's rejected „🔎 …" sketch, and thereby contained the exact character the check forbids.
- **Fix:** Reworded to describe the rejected form rather than reproduce it, with the trap named inline. Meaning preserved; the grep was not weakened.
- **Files modified:** `components/chat/ScopeBadge.tsx`
- **Commit:** 36b1c87

### Deliberate Non-Deviations

`lib/rag/messages.ts` was **not** touched, though `chatDocumentFilterLabel` and `chatDocumentFilterAll` are now dead. It is outside this plan's file set, inside 06-06's and 06-07's, and its empty diff is one of this plan's own acceptance criteria. Logged as deferred item 7, with a warning that „Всички документи" is one word from the „Всички клиенти" escape hatch the phase bans — deleting those keys is right, retargeting them is the leak.

## Verification

All plan-level checks pass:

| Check | Result |
|---|---|
| `npm run build` | exits 0, compiled successfully |
| `npm test` | 282 pass, 0 fail, 5 skipped (286 total; was 281 pass before Task 3's new test) |
| `npx tsc --noEmit` | clean |
| `grep -rn "documentId" components/chat/` | nothing |
| `grep -rn "Всички клиенти" components/chat/` | nothing |
| `git diff components/chat/RefusalCard.tsx` | empty — the refusal copy is byte-identical |
| `git diff lib/rag/messages.ts` | empty |
| `git diff --stat package-lock.json` | empty |
| `grep -c "text-xs" components/chat/CitationChip.tsx` | 5, versus 4 at HEAD~ — exactly +1 |
| `grep -nE "bg-accent\|text-accent\|🔎\|svg" ScopeBadge.tsx` | nothing |
| `grep -n "clientId" components/chat/MessageTurn.tsx` | nothing — no picker-level read |

## What This Does NOT Prove

**Nothing here was run against a browser or a deployment.** The build compiles, the types check and the pure logic is unit-tested, but no assertion in this plan observes a rendered badge, a persisted selection surviving an actual reload, or a chip carrying a real client's name from a real query. Specifically unmeasured:

- That `localStorage` rehydration behaves across a genuine page reload (the re-validation path is reasoned, not run).
- That the badge's client name agrees with the client whose document was actually retrieved. `clientName` reaches the chip from `listChunkHeadingPaths` — a *different* query than the predicate that admitted the chunk. **06-09's isolation test, assertion 5, is what keeps those two agreeing**, and until it runs, a chip could name a client whose document was not the one retrieved: the exact failure this field exists to expose, wearing the costume of the fix.
- That a refusal renders its badge. The route writes `data-scope` before the refusal part, and `MessageTurn` renders every branch through one wrapper, so it holds structurally — but it has not been seen.

06-10 owns the human verification of all of it.

## Self-Check: PASSED

- `components/chat/ScopeBadge.tsx` — FOUND
- `components/chat/ChatPanel.tsx` — FOUND
- `components/chat/MessageTurn.tsx` — FOUND
- `components/chat/CitationChip.tsx` — FOUND
- `lib/rag/citations.ts` — FOUND
- `lib/rag/chat/types.ts` — FOUND
- `app/api/chat/route.ts` — FOUND
- `app/(dashboard)/chat/page.tsx` — FOUND
- Commit f7c1f52 — FOUND
- Commit 36b1c87 — FOUND
- Commit 9b1b1d1 — FOUND
- All commits on `worktree-agent-a7688ed1f0032bd09`, none on `master` — VERIFIED

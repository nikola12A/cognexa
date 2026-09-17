---
phase: 06-per-client-document-scoping
plan: 07
subsystem: ui
tags: [typescript, nextjs, react, tailwind, scoping, multi-tenancy, i18n]

requires:
  - phase: 06-per-client-document-scoping
    provides: "06-05's GET /api/clients, PATCH /api/documents/{id}, ClientSummary.isShared, the required clientId on upload-url, and the 37-key Bulgarian copy set"
provides:
  - "components/upload/UploadDropzone.tsx — a client selector above the drop target, defaulting to the named shared tier, that dead-ends the upload when no client can be named"
  - "components/upload/DocumentList.tsx — a per-row client select firing PATCH /api/documents/{id} on change, optimistic with a reverting failure path"
  - "components/upload/DocumentsClientFilter.tsx — the navigation mechanism for the /documents filter, holding no copy and no policy"
  - "app/(dashboard)/documents/page.tsx — the client filter, its option order, and the Всички клиенти default"
  - "listDocuments(explicitTenantId, { clientId }) — a required, explicitly nullable client filter applied on the same query as the tenant filter"
  - "GET /api/documents?client= — the same filter on the wire, so the list's poll cannot contradict the page"
  - "DocumentSummary.clientId — the documents list projection now carries its owning client"
affects: [06-08, 06-09, 06-10, 06-11]

tech-stack:
  added: []
  patterns:
    - "A filter that narrows a list is applied in the query the tenant filter already sits on, never over an already-fetched array — the browser form ships every client's titles to a page that asked for one client's"
    - "An optional options BAG whose field is REQUIRED and explicitly nullable: omitting the bag is a visible statement, but a caller that wants everything must pass null rather than let a field go missing"
    - "A server component owns the copy and the option order; a `'use client'` sibling owns only the event handler, so the decisions stay where a reader looks for them"
    - "A poll that re-fetches a filtered list re-states its filter to the server rather than applying it to the response"

key-files:
  created:
    - components/upload/DocumentsClientFilter.tsx
  modified:
    - components/upload/UploadDropzone.tsx
    - components/upload/DocumentList.tsx
    - app/(dashboard)/documents/page.tsx
    - app/api/documents/route.ts
    - lib/rag/store/documents.ts
    - lib/rag/types.ts

decisions:
  - "Всички клиенти is written into app/(dashboard)/documents/ and deliberately nowhere under components/chat/ — /documents is a management list that retrieves nothing, the chat picker is the retrieval scope"
  - "The boundary guard's ban on an optional clientId was obeyed rather than allow-listed, even though listDocuments is not retrieval"
  - "Archived clients are ABSENT from the upload selector and PRESENT in the /documents filter — the asymmetry is the Interaction Contract, not an oversight"
  - "The poll had to learn the filter, or a filtered page would clear itself on the next tick"

metrics:
  duration: "~35min (this resumption; Task 1 landed in an earlier session)"
  tasks_completed: 3
  files_changed: 7
  completed: 2026-09-17
---

# Phase 6 Plan 7: Client Assignment and Filtering on /documents Summary

A document's client is now chosen before the file is picked, changeable from its row without
leaving the page, and filterable server-side — with the firm-wide tier appearing as its own
named row in all three controls.

## What Was Built

**Task 1 — the upload client selector** (landed in an earlier session as `636b85e`).
A `<select>` above the drop target, rendered before a file is picked, defaulting to the shared
tier found by `isShared` rather than by its Bulgarian name. Archived clients are absent. When the
client list cannot be loaded the drop target goes dead and says so, because `documents.client_id`
is `NOT NULL` and an upload that cannot name a client cannot be created at all.

**Task 2 — per-row reassignment.** Every row carries an inline client select that fires
`PATCH /api/documents/{id}` immediately on `change` — no save button, no batch UI, no
confirmation. The change is optimistic in the row with a saving state, `router.refresh()` on
success, and on failure the previous value is put back and the reason goes in the list's existing
error line. The row's own client is always an option even when that client is archived, so moving
a document off an archived client does not first require silently changing its current value.

**Task 3 — the /documents client filter.** `listDocuments` gained a client filter applied with
`.eq('client_id', …)` on the same query the tenant filter already sits on. The selection is
driven by a `?client=` search param, so it survives a reload and a `router.refresh()`. The option
order — `Всички клиенти` first as the default, the shared tier second by its own name, then every
other client including archived ones with their badge — lives in the page, next to the comment
explaining why that first option exists here and must never be copied into the chat picker.

## Key Decisions

**The "all clients" option is a management affordance, not a scope.** `/documents` retrieves
nothing; it lists. The chat picker is the retrieval scope and an "all clients" entry there would
make a cross-client answer the default — the exact leak this phase exists to prevent. The two
controls look alike, which is why the reasoning is written above the option rather than left for a
later reader to reconstruct. `grep -rn "Всички клиенти" components/chat/` returns nothing, and
06-08's acceptance criteria grep for precisely that.

**The boundary guard was obeyed, not argued with.** `tests/rag-boundary.test.mjs` surface 6
forbids `clientId?:` anywhere under `lib/`, `app/` and `components/`, with an explicit "do not add
an allow-list". The first implementation of the filter tripped it. The guard is aimed at the
retrieval scope and `listDocuments` is not retrieval — but the fix it prescribes ("make the field
required and construct the union at the call site") is better here anyway: the field is now
`clientId: string | null` inside an optional bag, so "show every client" is something a call site
states rather than something a missing field produces. Both product call sites pass it explicitly.

**Archived clients appear in one control and not the other.** Absent from the upload selector,
because archiving is how a firm says it no longer works with these people and offering them a
fresh upload contradicts that. Present in the `/documents` filter and in a row's own select,
because their documents are still listed here and a filter that could not name them would make
those documents unreachable.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The inherited wip commit did not compile as a pair**

- **Found during:** Task 2, before writing any new code
- **Issue:** The previous session's `0f56364` declared `DocumentSummary.clientId` in `types.ts` but
  wrote `client_id` in `toSummary` in `documents.ts`. The two halves contradicted each other.
- **Fix:** `toSummary` now emits `clientId: row.client_id ?? ''`. The fallback is unreachable —
  `client_id` has been `NOT NULL` since 0004's backfill — and exists only because typegen cannot
  express that, so the camelCase projection can stay non-optional.
- **Files modified:** `lib/rag/store/documents.ts`
- **Commit:** `aa9c561`

**2. [Rule 2 - Missing critical functionality] The list's poll would have cleared the filter**

- **Found during:** Task 3
- **Issue:** `DocumentList` polls `/api/documents` while any document is `uploaded` or
  `processing`. That route had no filter, so the first poll tick on a filtered page would have
  replaced the filtered list with every document in the tenant — the filter appearing to clear
  itself for no reason the user could see, while a document was processing, which is exactly when
  a user is watching the page.
- **Fix:** `GET /api/documents` accepts the same `?client=` param, `DocumentList` takes a
  `clientFilter` prop and re-states it on every poll. The filter is re-stated to the server rather
  than applied to the response, so the page and the poll cannot disagree.
- **Files modified:** `app/api/documents/route.ts`, `components/upload/DocumentList.tsx`,
  `app/(dashboard)/documents/page.tsx`
- **Commit:** `6d8e960`

### Scope Deviations

**A fourth file was created: `components/upload/DocumentsClientFilter.tsx`.** The plan named three
modified files. `/documents/page.tsx` is a server component — it calls `listDocuments` — and a
`<select>` that navigates on `change` needs an event handler, which a server component cannot
carry. Rather than move the filter's copy and option order into a client component (where the
plan's acceptance criteria could not see them, and where a reader would not look for them), the
new file holds *only* the `router.push`. It contains no copy and makes no policy. Zero new
dependencies, as specified.

### Occurrence TWELVE of prescribed-prose-defeats-its-own-grep

Task 2's acceptance criteria require `grep -rnE "toast|Toast" components/upload/DocumentList.tsx`
to return nothing, and the plan's own action text instructs the executor to write "**No toast**" in
the code. The docblock explaining why the failure path uses the existing error line duly contained
the forbidden word. Reworded to name the concept without the string, with a parenthetical saying
why the wording is contorted, so the next editor does not "fix" it back. Meaning preserved, grep
never weakened. This is the project's twelfth instance and the pattern is now fully predictable:
when a plan prescribes both a docblock and a grep forbidding a word, the docblock is what gets it
wrong.

## Verification

- `npx tsc --noEmit` — clean
- `npm run build` — exits 0, `/documents` still `ƒ` (dynamic)
- `npm run test` — 286 tests, **281 pass, 0 fail**, 5 skipped
- `grep -rn "Всички клиенти" components/chat/` — nothing
- `grep -rnE "Spinner|animate-spin|skeleton" app/(dashboard)/documents/` — nothing
- `grep -rnE "toast|Toast" components/upload/DocumentList.tsx` — nothing
- `git diff --stat package-lock.json` — empty
- Every `px-`/`py-` value added by the DocumentList diff is `px-2` / `py-1`, both on the spec
  scale. No added line carries `px-2.5` or `py-1.5`, and no `text-red-600` line was touched.

**`npm run lint` is broken repository-wide and was NOT run.** `next lint` was removed in Next 16;
the script fails with "Invalid project directory provided, no such directory: …\lint" on an
unmodified checkout. Pre-existing and out of this plan's scope — logged to `deferred-items.md`.
`tsc --noEmit` and the test suite were used as the verification gate instead.

## Requirements

- **SCOPE-02** (assigned at upload, reassignable afterwards) — **Complete.** Both halves are now
  reachable by a user: the selector before the file is picked, and the per-row select.
- **SCOPE-09** (documents list filters by client, visible shared bucket) — **Complete.**
- **SCOPE-03** (firm-wide documents named **everywhere**) — **left Pending on purpose.** All three
  controls this plan owns present the shared tier as its own named row, but "everywhere" includes
  the chat picker, which 06-08 builds. Ticking it here would claim a surface that does not exist
  yet. Thirteenth instance of the project's primitives-then-observability precedent.

## What This Unblocks

06-08 can build the chat picker knowing the `Всички клиенти` string exists only under
`app/(dashboard)/documents/` and will not collide with its greps. 06-09's isolation test and
06-10's human verification now have a UI that can actually assign, reassign and filter — before
this plan, 06-05's write paths had no users at all.

## Known Stubs

None.

## Self-Check: PASSED

All six source files exist on disk and all three task commits (`636b85e`, `aa9c561`, `6d8e960`)
are present in `git log`, on branch `worktree-agent-ac539b96799ef18a6`.

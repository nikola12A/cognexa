---
phase: 06-per-client-document-scoping
plan: 06
subsystem: ui
tags: [nextjs, react, tailwind, app-router, scoping, i18n, bulgarian]

requires:
  - phase: 06-per-client-document-scoping
    provides: "06-05's listClients/ClientSummary.isShared, GET/POST /api/clients, PATCH /api/clients/{id}, and the 37-key Phase 6 MESSAGES copy set"
provides:
  - "/clients — the client-management route, server-rendered, no skeleton and no spinner"
  - "components/clients/ClientList.tsx — rows with inline rename and a two-step inline archive confirm, plus the archived badge and restore"
  - "components/clients/ClientCreateRow.tsx — the create row carrying the ONE new accent-filled primary Phase 6 adds"
  - "The fourth AppHeader nav link — Чат · Документи · Клиенти · Търсене"
affects: [06-07, 06-08, 06-09, 06-10]

tech-stack:
  added: []
  patterns:
    - "A confirm is a two-step INLINE run (question span + two neutral text buttons), never a dialog — the app has no dialog primitive and this phase adds none"
    - "A non-destructive action is painted neutral: archive keeps the documents, so a red button would claim a loss that does not happen"
    - "A mutation ends in router.refresh(); the server component owns the list and the refresh IS the update. No toast primitive exists and none was added"
    - "Any focusable text input is text-base (16px) — below it, iOS Safari auto-zooms and throws the dvh-sized layout off screen"
    - "New markup uses px-3 py-1; the shipped .5-step button paddings are grandfathered where they already exist and are not copied"

key-files:
  created:
    - components/clients/ClientList.tsx
    - components/clients/ClientCreateRow.tsx
    - app/(dashboard)/clients/page.tsx
  modified:
    - components/shell/AppHeader.tsx

decisions:
  - "The empty state and the list are rendered TOGETHER when a firm has only the sentinel row, rather than the empty state replacing the list"
  - "The shared tier's row is withheld its rename and archive actions via the derived isShared flag, never by matching its Bulgarian display name"
  - "Task 1's work, carried in from the interrupted session as a wip commit, was amended into a proper feat commit rather than re-done"
  - "npm run lint is broken repo-wide (next lint was removed in Next 16) and was NOT fixed here — out of scope, logged as deferred item 7"

metrics:
  duration: "~45min this session (Task 1 authored in a prior, interrupted session)"
  completed: 2026-09-17
  tasks: 3
  files: 4
---

# Phase 6 Plan 6: The /clients page Summary

The firm can now run its client list from a dedicated server-rendered page — create, rename in place, archive behind a two-step inline confirm whose copy says the documents remain, and restore — reachable as the fourth header nav link.

## What Was Built

**Task 1 — `components/clients/ClientList.tsx`** (`702baf8`, amended from the interrupted session's `1f13212`)

Rows in `DocumentList`'s verbatim list shell (`divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white`, `px-4 py-3`), each carrying the client name, its document count (or „Няма документи"), and an action run:

- **Rename** swaps the name for an `<input>` in place with Запази / Отказ, submitting `PATCH /api/clients/{id}` with `{ name }`. Enter submits, Escape cancels.
- **Archive** is the two-step inline confirm lifted from `Composer.tsx`'s „Нов разговор" run: the trigger is replaced in place by the question span (`Да архивирам ли „{clientName}“? Документите остават.`) and two neutral text buttons. No dialog, no modal.
- An **archived** row keeps its badge and swaps archive for Възстанови (`PATCH { archived: false }`).
- Busy labels replace the button text and disable it; errors render per-row with a cause and a next step (409 → duplicate-name copy, mapped from the status rather than trusted from the body).

**Task 2 — `ClientCreateRow.tsx` + `app/(dashboard)/clients/page.tsx`** (`b8d770a`)

The create row `POST`s `/api/clients` and holds the one new accent-filled control Phase 6 adds. The page is a server component calling `listClients()` directly — no fetch to its own origin — with the `/documents` wrapper verbatim (`h-full overflow-y-auto` + `mx-auto max-w-4xl px-6 py-8`, not `/chat`'s `max-w-3xl`), `dynamic = 'force-dynamic'` so a `router.refresh()` re-runs it for real, and a `clientListFailed` sentence instead of the list on a store failure.

**Task 3 — `components/shell/AppHeader.tsx`** (`f9a3a45`)

`Чат · Документи · Клиенти · Търсене`, the new label from `MESSAGES.clientsNavLink`. Geometry untouched: the diff contains no `gap-4`, `px-6`, `py-4` or height line at all.

## Key Decisions

**1. The empty state and the list render together, not instead of each other.**

A firm that has only the sentinel row sees both the named empty state („Все още няма клиенти" + „…Дотогава всичко живее в „Общи документи на кантората“.") **and** the list containing that one shared-tier row. Replacing the list with the empty state would hide the shared tier at exactly the moment the empty-state copy names it, and SCOPE-03 requires the tier to exist as a named thing everywhere the user can see their documents. The plan's "never a blank list" is satisfied more strongly this way than by a swap.

**2. The shared tier is recognised by `isShared`, never by its name.**

`page.tsx` filters it out of the has-any-clients count and `ClientList` withholds its rename and archive actions, both through the flag `listClients` derives by comparing the row id against the tenant's `sharedClientId`. SCOPE-03 freezes that Bulgarian string, but recognising a security-relevant row by a display string is how a rename becomes an outage — the rule 06-05 set, followed here.

**3. Task 1 was amended, not rebuilt.**

The interrupted session had already written the component and, critically, had already finished rewording the docblock that quoted the grandfathered `.5` paddings in code form — the file's own acceptance criteria grep for their absence. Verified clean before touching anything, then `git commit --amend` turned the `wip` commit into the task commit it should have been. Nothing in the file changed in this session.

## Deviations from Plan

### Auto-fixed Issues

None. No bug, missing-critical-functionality or blocking issue was hit; the three tasks executed as written.

### Out of scope, not fixed

**`npm run lint` is broken repository-wide.** The script is `next lint`, which Next 16 removed — it now reads `lint` as a project directory and exits with `Invalid project directory provided`. This is pre-existing, affects every plan equally, and is not caused by this plan's changes, so per the scope boundary it was logged to `deferred-items.md` (item 7) rather than fixed inside a UI plan. Task 1's `verify` block named it; the build and the full test suite were run in its place and both pass.

## Verification

| Check | Result |
|---|---|
| `npm run build` | exits 0; `/clients` appears in the route table as `ƒ` (dynamic) |
| `npm run test` (tsc --noEmit + 286 node tests) | 281 pass, 0 fail, 5 skipped |
| `grep -rc "bg-accent" components/clients/` | `ClientCreateRow.tsx:1`, `ClientList.tsx:0` — exactly one |
| `grep -rnE "px-2\.5\|py-1\.5" components/clients/` | nothing |
| `grep -rnE "text-red-\|--color-destructive" components/clients/` | nothing |
| `grep -rnE "dialog\|Dialog\|modal\|Modal" ClientList.tsx` | nothing |
| `grep -rnE "Spinner\|animate-spin\|skeleton" app/(dashboard)/clients/ components/clients/` | nothing |
| `grep -c "href=" components/shell/AppHeader.tsx` | 4 |
| `grep -rn "57px" components/ app/` | nothing |
| `grep -nE "leading-\|max-w-3xl" app/(dashboard)/clients/page.tsx` | nothing |
| `git diff --stat package-lock.json` | empty — zero new dependencies |

## Known Stubs

None. Every control on this page is wired to a live route: the create row to `POST /api/clients`, rename/archive/restore to `PATCH /api/clients/{id}`, and the list to `listClients()` on the server.

What is **not** on this page by design and belongs to sibling plans in the same wave: the upload client selector and the per-row reassignment on `/documents` (06-07), and the chat client picker (06-08).

## Requirements Closed

- **SCOPE-01** — a user can create and rename a client. Store and API landed in 06-05; the page that lets a human do it is this plan. Closed.
- **SCOPE-10** — a client is archived rather than hard-deleted and its documents are not cascade-deleted. The guarantee is structural (no deletion call, no `DELETE` handler, `ON DELETE RESTRICT`); this plan supplies the archive control, the archived badge and the restore that make non-destruction observable. Closed.

Neither was ticked by 06-05, which recorded the twelfth instance of this project's primitives-then-observability precedent. This plan is where they become observable, which is the same precedent closing.

## Self-Check: PASSED

- `components/clients/ClientList.tsx` — FOUND
- `components/clients/ClientCreateRow.tsx` — FOUND
- `app/(dashboard)/clients/page.tsx` — FOUND
- `components/shell/AppHeader.tsx` — FOUND (modified)
- Commit `702baf8` — FOUND
- Commit `b8d770a` — FOUND
- Commit `f9a3a45` — FOUND

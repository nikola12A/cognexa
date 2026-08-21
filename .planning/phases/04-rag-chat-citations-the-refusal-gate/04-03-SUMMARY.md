---
phase: 04-rag-chat-citations-the-refusal-gate
plan: 03
subsystem: ui
tags: [nextjs, react, tailwind, app-router, layout, searchparams]

# Dependency graph
requires:
  - phase: 01-foundation-upload-full-schema
    provides: the (dashboard) route group, its header/nav and the middleware password gate
  - phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
    provides: /search, SearchPanel and the formatPages() page-range rendering that is lifted here
provides:
  - "A flex h-[100dvh] flex-col dashboard shell whose <main> carries no centring, no max-width and no padding — the precondition for a full-height /chat with a bottom-pinned composer"
  - "components/shell/AppHeader.tsx — the single, shared header and nav, now with a „Чат\" entry first"
  - "lib/ui/format-pages.ts — client-safe formatPages(), the one module both SearchPanel and the future CitationChip import"
  - "/search?q=… mounts with the question already in the textarea, clamped to SEARCH_MAX_QUERY_CHARS — D-06's escape hatch out of a refusal is now a live link"
affects: [04-09 chat route and shell, chat composer, citation chip, sources panel, refusal card]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Per-page scroll containers: the layout owns height, each page owns its own centred column and its own overflow-y-auto"
    - "Server-component search params: `searchParams: Promise<{...}>` awaited in the page, passed down as a plain prop to a client component with no useEffect sync"
    - "lib/ui/ as the home for client-safe shared rendering helpers that must not touch the server-only retrieval barrel"

key-files:
  created:
    - components/shell/AppHeader.tsx
    - lib/ui/format-pages.ts
  modified:
    - app/(dashboard)/layout.tsx
    - app/(dashboard)/documents/page.tsx
    - app/(dashboard)/documents/[id]/page.tsx
    - app/(dashboard)/search/page.tsx
    - components/search/SearchPanel.tsx

key-decisions:
  - "The layout docblock had to be reworded to stop containing the very class names the plan's acceptance criteria grep for the ABSENCE of — the third occurrence of this trap in this project"
  - "lib/ui/format-pages.ts must not spell out the retrieval barrel's path in prose, for the same reason — the rule and the check that enforces it collide"
  - "CHAT-01 deliberately left Pending: this plan ships no chat UI and /chat still 404s"
  - "The three screens now scroll an inner container rather than the document body — accepted, not a regression to be 'fixed' later"

patterns-established:
  - "Height lives in the layout, width and padding live in the page: any new (dashboard) page must bring its own `h-full overflow-y-auto` + `mx-auto max-w-4xl px-6 py-8` wrapper or it will render unpadded and full-bleed"
  - "Shared client-safe UI helpers go in lib/ui/, never in lib/rag/, because the rag barrel re-exports server-only modules"

requirements-completed: []

# Metrics
duration: 7min
completed: 2026-08-21
---

# Phase 4 Plan 03: Shell, Pre-filled Search and the Lifted Page Formatter Summary

**The dashboard is now a `flex h-[100dvh] flex-col` shell with one extracted header and an unconstrained `<main>`, `/search?q=` mounts with the question already typed (observed: `тест` → `4 / 1000`), and `formatPages()` lives in exactly one client-safe module.**

## Performance

- **Duration:** 7 min
- **Started:** 2026-08-21T16:36:38Z
- **Completed:** 2026-08-21T16:43:48Z
- **Tasks:** 2
- **Files modified:** 7 (2 created, 5 modified)

## Accomplishments

- **The layout no longer fights a full-height child.** `app/(dashboard)/layout.tsx` went from `min-h-screen` + `<main className="mx-auto max-w-4xl px-6 py-8">` to `flex h-[100dvh] flex-col` + `<main className="min-h-0 flex-1">`. `min-h-0` is the load-bearing half: a flex child defaults to `min-height:auto` and refuses to shrink, which is precisely what makes an inner `overflow-y-auto` silently not scroll. Plan 04-09 can now mount a bottom-pinned composer without negotiating with the shell.
- **One header, not two.** The markup moved verbatim into `components/shell/AppHeader.tsx` (a server component — three static links, nothing to hydrate) and gained the „Чат" entry, first, per D-18. The UI contract's documented fallback — a sibling route group with a duplicated header and a magic `h-[calc(100dvh-57px)]` — was explicitly not taken; `grep -rq "57px" app/ components/` returns non-zero.
- **D-06's escape hatch is live before the thing that needs it exists.** `SearchPage` now awaits `searchParams` (a Promise in Next.js 16) and passes `q` down as `initialQuery`, clamped with `q.slice(0, SEARCH_MAX_QUERY_CHARS)`. The clamp is not decorative: `?q=` is attacker-controllable in principle and the textarea's `maxLength` governs typing, not an initial value. Verified against a running server with a 1500-character query — the textarea rendered exactly 1000 characters.
- **`formatPages()` was lifted, not copied.** `components/search/SearchPanel.tsx` now has zero `function formatPages` declarations and imports from `@/lib/ui/format-pages`. The en dash (U+2013) in the range branch survived the move — asserted by codepoint, not by eye.

## Task Commits

Each task was committed atomically:

1. **Task 1: Extract AppHeader, convert the dashboard layout to a full-height shell, push the page wrapper down** — `7cc4e7e` (feat)
2. **Task 2: Lift formatPages into lib/ui, and give /search a pre-filled question** — `7a2e1b0` (feat)

## Files Created/Modified

- `components/shell/AppHeader.tsx` — **created.** The shared header: app title plus the three-entry nav (Чат / Документи / Търсене). Server component, takes a `className` so the layout can pin it `shrink-0`.
- `lib/ui/format-pages.ts` — **created.** `formatPages(pageFrom, pageTo)`: `—` for formats with no pages at all (DOCX/TXT/MD), `стр. N` for a single page, `стр. N–M` for a range. Imports nothing from the retrieval barrel, so a client bundle can take it.
- `app/(dashboard)/layout.tsx` — full-height flex shell; renders `<AppHeader className="shrink-0" />` and an unpadded, unconstrained `<main className="min-h-0 flex-1">`. The Phase 1 docblock explaining why there is no auth check here (middleware.ts owns it, FOUND-06) was kept.
- `app/(dashboard)/documents/page.tsx`, `app/(dashboard)/documents/[id]/page.tsx`, `app/(dashboard)/search/page.tsx` — each wrapped in `h-full overflow-y-auto` → `mx-auto max-w-4xl px-6 py-8`. Copy, data loading and `export const dynamic = 'force-dynamic'` untouched.
- `components/search/SearchPanel.tsx` — local `formatPages` deleted in favour of the import; new optional `initialQuery` prop seeding `useState`. No `useEffect` syncing it: the page is a server component, so a new `?q=` produces a fresh mount.

## Decisions Made

- **The prescribed docblocks defeated their own acceptance criteria — twice — and were reworded rather than dropped.** The plan's layout docblock spelled out `h-screen`/`100vh` while criterion 5 greps for their absence in that file; its `format-pages.ts` docblock spelled out the retrieval barrel's path twice while its own criterion greps for the absence of that string. Both were rewritten to state the same rule without containing the token. STATE.md already records this exact failure twice in Phase 3 ("prescribed prose describing a rule keeps tripping the grep enforcing it") — this is the third and fourth instance, and it is now worth treating as a planning-time smell rather than an execution-time surprise.
- **`requirements-completed` is empty, and CHAT-01 stays Pending.** The plan's frontmatter lists `[CHAT-01, CHAT-04]`, but CHAT-01 is "user can ask a question in a chat UI and receive a grounded answer" and this plan ships no chat UI — `/chat` returns 404, observed. Marking it would be a false claim. This follows the precedent STATE.md records for EXT-04/CHUNK-01 in Phase 2 and EMB-01/EMB-03 in Phase 3: primitives land in one plan, the requirement closes in the one that makes it observable. CHAT-04 was already marked Complete by a sibling plan's work and was not touched here.
- **Inner-container scrolling on the three existing screens is accepted, not a regression.** Recorded in a comment in each of the three files so a future reader does not "restore" body scrolling and silently break `/chat`. A scroll-restoration difference on navigation is possible and acceptable.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Reworded the layout docblock so it stops matching its own negative grep criterion**

- **Found during:** Task 1
- **Issue:** The plan prescribed a docblock reading ``h-[100dvh]`, not `h-screen`/`100vh`: `100vh` ignores mobile browser chrome…`. Task 1's acceptance criterion 5 requires `grep -q "100vh\|h-screen\|min-h-screen" "app/(dashboard)/layout.tsx"` to return **non-zero**. Written as prescribed, the file failed its own check — confirmed by running it.
- **Fix:** Rewrote the passage to say the same thing in words ("sized in DYNAMIC viewport height, deliberately not the STATIC unit (nor Tailwind's screen-height utilities, which resolve to it)") and added a sentence recording why the class names are omitted, so the next reader does not helpfully put them back.
- **Files modified:** `app/(dashboard)/layout.tsx`
- **Verification:** The negative grep now returns non-zero; `grep -q "h-\[100dvh\]"` still passes.
- **Committed in:** `7cc4e7e` (Task 1 commit)

**2. [Rule 3 - Blocking] Reworded the format-pages docblock for the same reason**

- **Found during:** Task 2
- **Issue:** The plan's prescribed docblock for `lib/ui/format-pages.ts` contains the literal string `lib/rag` twice ("imports NOTHING from the `@/lib/rag` barrel", "lives under lib/ui/ rather than lib/rag/"). Task 2's acceptance criterion requires `grep -q "lib/rag" lib/ui/format-pages.ts` to return **non-zero**.
- **Fix:** Rewrote to "imports NOTHING from the retrieval barrel at `@/lib`" and stated explicitly that the barrel's path is spelled out nowhere in the file on purpose. The client-safety rule is fully preserved, including the reason (`server-only` re-exports are a hard build error in a client bundle).
- **Files modified:** `lib/ui/format-pages.ts`
- **Verification:** `grep -q "lib/rag" lib/ui/format-pages.ts` returns non-zero; the file still compiles and `SearchPanel` (a `'use client'` component) imports it in a passing build.
- **Committed in:** `7a2e1b0` (Task 2 commit)

---

**Total deviations:** 2 auto-fixed (2 blocking)
**Impact on plan:** Both are prose-only rewordings that preserve every stated rule and rationale. No behavioural change, no scope creep. Zero deviations in the code itself — the layout, header, wrappers, lifted function and `searchParams` handling are exactly as specified.

## Issues Encountered

- **A transient cross-plan grep failure, correctly left alone.** The plan-level check `grep -rn "anthropic\|@ai-sdk\|claude-sonnet" lib/ app/ components/` returned a hit in `lib/rag/config.ts` — a file owned by sibling plan 04-01, in a comment explaining why `CHAT_MAX_HISTORY_MESSAGES` is a count and not a token budget. Per the parallel-execution scope boundary this was not touched; 04-01 fixed it in its own commit `6955630` while this plan was finishing, and the grep now returns nothing repository-wide. Worth noting that this Phase 3 boundary assertion is inherited scaffolding: Phase 4 is the phase that legitimately introduces the LLM, so the line will stop being meaningful shortly and should not be read as a defect when it next fires.
- No build or type contention with the two sibling agents was observed — `npm run typecheck`, `npm run build` and `npm test` all ran clean throughout.

## Verification Evidence

Not inferred from source — observed against a dev server on port 3037, authenticated through the real middleware password gate (the same technique plan 03-03 used, which is what makes this more than a compile check):

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run build` | exit 0, 12 routes compiled |
| `npm test` | 69/69 pass, 0 fail |
| `GET /search?q=тест` | HTTP 200; textarea inner value `"тест"`; counter renders `4 / 1000` |
| `GET /search` (no `q`) | HTTP 200; textarea empty; counter `0 / 1000` |
| `GET /search?q=` + 1500 chars | textarea length exactly **1000** — the `SEARCH_MAX_QUERY_CHARS` clamp holds |
| `GET /documents` | HTTP 200; carries `h-full overflow-y-auto`, `mx-auto max-w-4xl px-6 py-8`, `href="/chat"` |
| `GET /documents/{id}` | HTTP 200; same three markers present |
| `GET /chat` | HTTP 404 — **expected**, the route arrives in plan 04-09 |
| `grep -rq "57px" app/ components/` | non-zero — the rejected fallback's magic number never entered the codebase |
| `grep -c "function formatPages" components/search/SearchPanel.tsx` | `0` — lifted, not copied |
| en dash in the range branch | codepoint asserted `U+2013` |

Note that this run also incidentally closes part of a standing Phase 3 concern: STATE.md records that "the `/search` page has never been opened by a human in a browser". It still has not been — but its server-rendered output has now been read on three distinct query shapes, including the new pre-fill path. The client interactivity (sliders, Ctrl+Enter) remains unexercised.

## User Setup Required

None — no external service configuration required. This plan added no dependency and no environment variable.

## Next Phase Readiness

**Ready.** The three obstacles this plan existed to remove are gone:

- Plan 04-09 can create `app/(dashboard)/chat/page.tsx` as a full-height screen with no layout negotiation. The contract for any new `(dashboard)` page is now explicit: **the layout gives you height and a header; you bring your own width, padding and scroll container.** A chat page deliberately does *not* bring the `max-w-4xl` wrapper — per the UI contract the transcript is `mx-auto w-full max-w-3xl px-6`, narrower than the other screens on purpose.
- The refusal card (D-06) can link to `/search?q={encodeURIComponent(question)}` and it will work on the day it ships.
- `CitationChip.tsx` imports `formatPages` from `@/lib/ui/format-pages`. It must not reimplement it — the operator's `/search` instrument and the customer-facing chip have to agree byte-for-byte about the same chunk's page range.

**One deliberate loose end:** the „Чат" nav entry 404s until plan 04-09 lands. This is stated in the AppHeader docblock and is expected within the phase, not a defect. If phase execution were to stop before 04-09, that link would need removing.

---
_Phase: 04-rag-chat-citations-the-refusal-gate_
_Completed: 2026-08-21_

## Self-Check: PASSED

All 7 claimed source files exist on disk, the SUMMARY exists, and both claimed task commits (`7cc4e7e`, `7a2e1b0`) resolve in `git log`. No stubs: this plan introduces no placeholder data path — `formatPages` is real logic lifted intact, and `initialQuery` is wired end to end from the URL to rendered HTML (observed, table above).

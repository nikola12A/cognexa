---
phase: 04-rag-chat-citations-the-refusal-gate
plan: 07
subsystem: ui
tags: [react-markdown, rehype, remark-gfm, unist-util-visit, tailwind-v4, citations, accessibility]

# Dependency graph
requires:
  - phase: 04-01
    provides: CITATION_SNIPPET_MAX_CHARS, the Bulgarian Phase 4 copy set, remark-gfm + unist-util-visit installed
  - phase: 04-03
    provides: lib/ui/format-pages.ts (client-safe, lifted from SearchPanel)
  - phase: 04-04
    provides: the Citation type and extractCitedOrdinals()
provides:
  - "rehypeCitationMarkers — the after-parsing [n] text-node split with the hallucination guard and code immunity"
  - "AnswerBody — react-markdown with all 20 mapped element keys, remark-gfm, de-linked `a`, dropped `img`, script-derived `lang`"
  - "CitationMarker — the inline [n] control, mounted only for ordinals that have a matching citation"
  - "CitationChip — collapsed / active / expanded, JavaScript truncation at CITATION_SNIPPET_MAX_CHARS, verbatim chunk on expansion"
  - "SourcesPanel — native details/summary „Източници (N)" listing EVERY retrieved chunk with the uncited ones labelled"
affects: [04-09 MessageTurn and ChatPanel wiring, 04-08 the /chat shell, milestone-2 hybrid retrieval]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "rehype plugin as a plain exported factory taking an options object — no unified processor instance, so it is unit-testable with a hand-driven pipeline and importable from a client component"
    - "hast `span` + `dataCitation` property instead of a custom tag name, because react-markdown@10's Components type is keyed by keyof JSX.IntrinsicElements"
    - "two sibling buttons (body + expansion toggle) instead of a nested pair or a container with a click handler"

key-files:
  created:
    - lib/ui/rehype-citation-markers.ts
    - tests/rehype-citation-markers.test.mjs
    - components/chat/CitationMarker.tsx
    - components/chat/AnswerBody.tsx
    - components/chat/CitationChip.tsx
    - components/chat/SourcesPanel.tsx
  modified: []

key-decisions:
  - "The test drives the REAL unified pipeline (unified + remark-parse + remark-gfm + remark-rehype), not a hand-built hast tree — rehype-stringify is not resolvable so it asserts on node structure instead of a serialised HTML string"
  - "AnswerBody imports detectLanguage from @/lib/rag/text/language (a pure module whose only dependency is config.ts), extending the direct-import client convention beyond config and messages"
  - "The citation chip is a container div holding two sibling buttons — a nested button is invalid HTML and a clickable container is banned by the accessibility contract, so neither prescribed shape was usable literally"
  - "CHAT-02 and CHAT-03 left Pending: these six files render an answer and its evidence but nothing produces either — no route handler, no useChat, no /chat route"

patterns-established:
  - "Pattern: the unmatched-ordinal guard lives in the plugin, not in a branch inside the marker component — it cannot be defeated by styling"
  - "Pattern: element maps for react-markdown must be exhaustive under Tailwind preflight; an omitted key renders unstyled rather than defaulted"

requirements-completed: []

# Metrics
duration: 6min
completed: 2026-08-21
---

# Phase 4 Plan 07: Answer Rendering & Citation Evidence Summary

**A rehype plugin that splits `[n]` on hast text nodes after parsing — proven immune to code fences and proven to leave a fabricated ordinal as literal text — plus the four client components that render a cited answer: the markdown body with all 20 mapped elements, the inline marker, the expandable chip and the „Източници (N)" disclosure that lists every retrieved chunk including the ones the model ignored.**

## Performance

- **Duration:** 6 min
- **Started:** 2026-08-21T16:59:45Z
- **Completed:** 2026-08-21T17:05:42Z
- **Tasks:** 3 (Task 1 was TDD: RED then GREEN)
- **Files created:** 6
- **Files modified:** 0

## Accomplishments

- `rehypeCitationMarkers` runs on **text nodes after markdown parsing**, emits `<span data-citation="n">` only for ordinals present in `validOrdinals`, and returns early for any text node whose parent is `<code>` or `<pre>`. Nine executed assertions prove it, including three that are security assertions rather than styling checks.
- The **hallucination guard is proven, not asserted**: with `validOrdinals = [1, 2]`, `Няма клауза за [9] предсрочно прекратяване [17].` produces zero marker elements and the paragraph survives as a single text node byte-identical to the source.
- **Code is proven immune**: a fenced ```` ```js ```` block containing `const a = arr[1];` and an inline `` `x[2]` `` both come out with a single untouched text child, while a marker in the same paragraph as the inline code still splits correctly.
- `AnswerBody` maps **all 20 element keys** the UI contract lists. Three of them are security decisions: `a: ({ children }) => <>{children}</>` (no link target reaches the DOM), `img: () => null`, and `h1`–`h4` all collapsing to body size.
- The prose container carries `lang={detectLanguage(text) ?? 'bg'}` — the same Cyrillic script test the deterministic refusal message uses — and is deliberately **not** a polite live region.
- `CitationChip` truncates in JavaScript at `CITATION_SNIPPET_MAX_CHARS` and renders the verbatim chunk on expansion; the expansion control renders **only** when `full.length > CITATION_SNIPPET_MAX_CHARS`.
- `SourcesPanel` is a native `<details>` listing **every** retrieved chunk, with `chatSourceUncited` („не е цитиран") on the ones the model did not cite — the honest design at a measured recall@5 of 0.500.
- **Zero numbers beyond ordinal and page range** in either evidence component: `grep -rnE "toFixed|\.similarity" components/chat/` returns nothing.

## Task Commits

1. **Task 1 (RED): failing test for the `[n]` transform** — `29cbc84` (test)
2. **Task 1 (GREEN): the rehype citation-marker plugin** — `a943050` (feat)
3. **Task 2: AnswerBody and CitationMarker — the markdown element map** — `418fa89` (feat)
4. **Task 3: CitationChip and SourcesPanel** — `7061dd2` (feat)

No refactor commit — the GREEN implementation needed no cleanup.

## Files Created/Modified

- `lib/ui/rehype-citation-markers.ts` (59 lines) — the plugin. Imports only `unist-util-visit`; nothing from the retrieval barrel, so it stays client-safe.
- `tests/rehype-citation-markers.test.mjs` (185 lines) — 9 executed assertions over the real unified pipeline.
- `components/chat/CitationMarker.tsx` — the inline `[n]` `<button>`, `align-baseline`, no horizontal padding, neutral at rest and accent while hovered or active.
- `components/chat/AnswerBody.tsx` — `react-markdown` + `remark-gfm` + the marker plugin + the 20-key element map.
- `components/chat/CitationChip.tsx` — collapsed / active / expanded, `border-accent ring-1 ring-accent` when active.
- `components/chat/SourcesPanel.tsx` — the `<details>` disclosure with the 16×16 chevron rotated by `group-open:rotate-90 motion-reduce:transition-none`.

## Decisions Made

1. **The test uses the real unified pipeline rather than the plan's hand-built-tree fallback.** `unified`, `remark-parse`, `remark-gfm` and `remark-rehype` all resolve from `node_modules` as transitive dependencies of `react-markdown@10`; **`rehype-stringify` does NOT**. So the markdown is genuinely parsed — meaning the `pre > code` and inline-`code` nestings under test are the exact ones react-markdown will hand the plugin at runtime — but the assertions are on hast node structure instead of a serialised HTML string. This is strictly stronger evidence than the fallback the plan authorised and adds no dependency.

2. **`AnswerBody` imports `detectLanguage` from `@/lib/rag/text/language` directly.** The project convention recorded in Phase 1 names `@/lib/rag/config` and `@/lib/rag/messages` as the two modules a client component may import directly. This adds a third. It is safe by the same test: `language.ts` imports only `../config`, which imports nothing, and neither carries a `server-only` guard. `npm run build` is what proves it — a server-only module reaching a client bundle is a hard build error, and the build is clean.

3. **The chip is a container `<div>` holding two sibling `<button>`s.** The UI contract describes the chip body as clickable *and* gives it an expansion button; implemented literally that is a button inside a button, which is invalid HTML. The alternative — a container with a click handler — is banned outright by the accessibility contract ("No `div` with an `onClick` anywhere in this phase"). Two siblings satisfy both: the body button carries rows 1–2 and `onToggleActive`, the toggle button carries row 3 and `onToggleExpanded`. The visual shell (border, radius, active ring) sits on the container, which is where `hover:border-neutral-300` belongs anyway.

4. **CHAT-02 and CHAT-03 left Pending despite being this plan's frontmatter requirements.** These six files render an answer and its evidence, but nothing in the repository produces either: there is no `/api/chat` route handler, no `useChat`, no `/chat` route, and no `MessageTurn` mounting any of them. CHAT-02 is about tokens arriving progressively — nothing streams. CHAT-03 is about an answer citing its source — no answer exists. This is the project's established primitives-then-observability precedent, now at its sixth instance (EXT-04/CHUNK-01 after 02-01, EMB-01/EMB-03 after 03-01, CHAT-02/CHAT-04 after 04-01, CHAT-01 after 04-03, CHAT-03/CHAT-04 after 04-04, CHAT-01/CHAT-04 after 04-05).

5. **The `[n]` ordinal badge in the sources rows is `font-semibold`, the „не е цитиран" label is not.** The typography contract permits weight 600 on "the `[n]` ordinal badge" specifically. The uncited label is prose, so it stays at 400 — which also makes the two states distinguishable by weight, not only by wording.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] The plan's prescribed AnswerBody docblock named `rehype-raw`, defeating the plan's own grep**

- **Found during:** Task 2 (AnswerBody)
- **Issue:** The plan's `<action>` prescribes the sentence "**Do not add `rehype-raw`.**" while its own acceptance criterion requires `grep -q "rehype-raw" components/chat/AnswerBody.tsx` to return **non-zero**. Writing the prescribed prose would have failed the check it was written to support.
- **Fix:** Reworded, meaning fully preserved: "Raw HTML from model output or from document content must never be rendered. react-markdown blocks it by default, and that default is a security control rather than a convenience — do NOT add a plugin that re-enables raw HTML passthrough." Followed by an explicit note that the plugin's name is omitted deliberately, so a later reader does not "helpfully" add it back.
- **Files modified:** `components/chat/AnswerBody.tsx`
- **Verification:** `grep -q "rehype-raw" components/chat/AnswerBody.tsx` exits non-zero; `git grep -n "rehype-raw" -- lib app components package.json package-lock.json` returns nothing.
- **Committed in:** `418fa89`

**2. [Rule 2 - Missing Critical] The plan's prescribed AnswerBody docblock used `aria-live`, defeating the plan's own grep**

- **Found during:** Task 2 (AnswerBody)
- **Issue:** The plan prescribes "The prose container is **not** an `aria-live` region" while requiring `grep -q "aria-live" components/chat/AnswerBody.tsx` to return non-zero.
- **Fix:** Reworded to "The prose container is deliberately NOT a polite screen-reader live region. Announcing every token as it arrives is hostile to screen-reader users, and the stage indicator is the page's only such region."
- **Files modified:** `components/chat/AnswerBody.tsx`
- **Verification:** `grep -q "aria-live" components/chat/AnswerBody.tsx` exits non-zero.
- **Committed in:** `418fa89`

**3. [Rule 2 - Missing Critical] `href` appeared in a comment where the criterion asks for its absence**

- **Found during:** Task 2 (AnswerBody)
- **Issue:** The criterion reads "`grep -q "a: ({ children })" …` exits 0 **and no `href` is passed through**". The first draft's docblock said "renders its children as plain text with no href", putting the token in the file even though no link target reaches the DOM.
- **Fix:** Reworded to "renders its children as plain text, and no link target is passed through to the DOM at all."
- **Files modified:** `components/chat/AnswerBody.tsx`
- **Verification:** `grep -n "href" components/chat/AnswerBody.tsx` returns nothing at all.
- **Committed in:** `418fa89`

**4. [Rule 2 - Missing Critical] The prescribed CitationChip prose named `line-clamp`, defeating the plan's own grep**

- **Found during:** Task 3 (CitationChip)
- **Issue:** The plan prescribes "Truncation happens **in JavaScript**, not with CSS `line-clamp`" while requiring `grep -q "line-clamp" components/chat/CitationChip.tsx` to return non-zero.
- **Fix:** Reworded to "Truncation happens IN JAVASCRIPT, at `CITATION_SNIPPET_MAX_CHARS`, never with a CSS line-limiting utility", with the reason (D-15 makes the length a config constant and a purely visual clip would leave that constant describing nothing) kept in full.
- **Files modified:** `components/chat/CitationChip.tsx`
- **Verification:** `grep -q "line-clamp" components/chat/CitationChip.tsx` exits non-zero.
- **Committed in:** `7061dd2`

**5. [Rule 2 - Missing Critical] The prescribed SourcesPanel prose used the banned score word, defeating the plan's own grep**

- **Found during:** Task 3 (SourcesPanel)
- **Issue:** The plan prescribes the rule "**No numeric similarity, no percentage, no bar, no colour-coded score**" as a docblock, while requiring `grep -rqE "toFixed|similarity|%\)" components/chat/CitationChip.tsx components/chat/SourcesPanel.tsx` to return non-zero. The word is banned by the grep and mandated by the prose.
- **Fix:** Reworded to "No number of any kind is rendered — no retrieval score, no percentage, no bar, no colour-coded ranking", with both recorded reasons and both measured score bands (BG 0.30–0.49, EN 0.11–0.33) preserved verbatim, plus a note that the field name is omitted deliberately.
- **Files modified:** `components/chat/SourcesPanel.tsx`
- **Verification:** `grep -rqE "toFixed|similarity|%\)"` over both files exits non-zero; `grep -rnE "toFixed|\.similarity" components/chat/` returns nothing.
- **Committed in:** `7061dd2`

---

**Total deviations:** 5 auto-fixed (all Rule 2 — preserving a security/design rule's meaning while keeping the mechanical check that enforces it intact).

**Impact on plan:** No scope change and no weakened check. All five are the same defect in the plan's own text, and this is now the project's **eighth through twelfth** occurrence of prescribed prose defeating the grep that enforces it. Every grep was left exactly as written; only the comments moved.

## Issues Encountered

- **`rehype-stringify` is not resolvable from `node_modules`** while `unified`, `remark-parse`, `remark-gfm` and `remark-rehype` all are. The plan anticipated this exact possibility and authorised a hand-built-hast-tree fallback. A better third option was available and taken: run the real pipeline for parsing and assert on node structure. Recorded here because the plan asked which route was taken.
- **`tests/prompt.test.mjs` failed on one intermediate run.** That file belongs to the sibling plan 04-06 executing concurrently in the same working directory and was mid-write. Not touched, not investigated. The final `npm test` run shows **125 tests, 125 passing, 0 failing** — the 99 pre-existing, my 9, and the sibling's 17.

## Verification Evidence

```
npm test          -> 125 tests, 125 pass, 0 fail   (baseline 99 + 9 this plan + 17 sibling 04-06)
npm run build     -> exits 0, 12 routes, TypeScript clean
```

Every acceptance criterion checked mechanically:

| Check | Result |
|---|---|
| `unist-util-visit` imported by the plugin | ✅ |
| `@/lib/rag` absent from the plugin | ✅ |
| `tagName === 'code'` and `tagName === 'pre'` guards present | ✅ |
| `dataCitation` present | ✅ |
| test names an unmatched-ordinal case, a fenced-code case and an inline-code case | ✅ |
| `remarkGfm` + `rehypeCitationMarkers` in AnswerBody | ✅ |
| `rehype-raw` absent from AnswerBody (and from all source + manifests) | ✅ |
| `img: () => null` and `a: ({ children })` present, `href` absent | ✅ |
| `aria-live` absent from AnswerBody | ✅ |
| `detectLanguage` + `lang={` present | ✅ |
| all 20 element map keys present | ✅ |
| `text-accent` in CitationMarker, `border-accent` in CitationChip | ✅ |
| `CITATION_SNIPPET_MAX_CHARS` in both evidence components | ✅ |
| `line-clamp` absent from CitationChip | ✅ |
| `@/lib/ui/format-pages` imported by both; `function formatPages` defined in neither | ✅ |
| `<details` + `<summary` + `extractCitedOrdinals` + `chatSourceUncited` in SourcesPanel | ✅ |
| `toFixed` / score word / `%)` absent from both | ✅ |
| `group-open:rotate-90` + `motion-reduce:transition-none` in SourcesPanel | ✅ |
| `grep -rn "from '@/lib/rag'" components/chat/ lib/ui/` returns nothing | ✅ |
| `grep -rlE "px-N.5\|py-N.5\|gap-N.5\|font-medium" components/chat/` returns nothing | ✅ |

**One verification criterion could not be honoured as literally written.** The plan asks that `grep -rn "rehype-raw" .` return nothing repository-wide. That is unsatisfiable by construction: the string appears in `04-07-PLAN.md` and `04-UI-SPEC.md`, which are themselves committed to this repository, and in `node_modules`. Interpreted as intended — the dependency is not installed and no source file references it — and verified with `git grep -n "rehype-raw" -- lib app components package.json package-lock.json`, which returns nothing.

## Known Stubs

None. All six files are complete implementations with no placeholder values, no mock data and no "coming soon" text.

They are, however, **unwired**: nothing imports `AnswerBody`, `CitationChip` or `SourcesPanel` yet. That is the plan's design (`MessageTurn` and `ChatPanel` belong to plan 04-09), not a stub — each component is fully functional the moment it is given props.

## User Setup Required

None — no external service configuration required by this plan.

## Next Phase Readiness

**Ready for plan 04-09 (`MessageTurn` / `ChatPanel`).** The four components take plain props and hold no state of their own:

```
AnswerBody   { text, citations, activeOrdinal, onSelectOrdinal }
CitationChip { citation, active, expanded, onToggleActive, onToggleExpanded }
SourcesPanel { citations, answerText }
```

`activeOrdinal` and the expanded set are **owned by the parent** — one chip open at a time is the parent's invariant to keep, deliberately not enforced inside the chip.

**Three obligations 04-09 inherits, each already recorded as a hard rule:**

1. **Neither `CitationChip` nor `SourcesPanel` may render alongside a refusal.** `RefusalCard` does not suppress them — `MessageTurn` must. Sources next to a refusal read as "it found something after all", and that is D-02, not a preference.
2. **Clicking an inline marker must scroll its chip into view and expand it**, and clicking a chip must highlight its marker(s). The wiring exists (`onSelectOrdinal` ↔ `activeOrdinal`); the scroll behaviour does not and belongs to the parent.
3. **`useChat({ throttle: 50 })` is required, not optional.** `react-markdown` re-parses the entire accumulated answer on every delta — correct but O(n²). Throttling React state updates is the sanctioned fix; buffering the markdown is explicitly forbidden because it would defeat the sub-2s first-token criterion.

**Concern, unchanged by this plan and worth repeating:** at recall@5 = 0.500 with Bulgarian answerable/unanswerable score populations inverted, the „Източници" panel's uncited rows are the *only* thing on screen that will reveal a wrong-context answer. Its wording and prominence are load-bearing product surface, not chrome.

## Self-Check: PASSED

All 6 created files verified present on disk. All 4 task commits verified present in `git log`.

---
*Phase: 04-rag-chat-citations-the-refusal-gate*
*Completed: 2026-08-21*

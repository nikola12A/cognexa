---
status: awaiting_human_verify
trigger: "The „Провери в Търсене\" link on the refusal card lands on /search with an EMPTY query field. No ?q= in the URL."
created: 2026-08-21T00:00:00Z
updated: 2026-08-21T00:00:00Z
---

## Current Focus

hypothesis: NOT A CODE DEFECT — the reported symptom is produced by clicking the header nav
  „Търсене" (href `/search`), not the refusal card's „Провери в Търсене" (href `/search?q=...`).
test: A/B in one headed Chrome session, real trusted mouse clicks, same refusal turn each time
expecting: card link preserves ?q= and prefills; nav link reproduces the report exactly
next_action: human clicks the CARD link once to confirm; no code change made

## Symptoms

expected: Clicking „Провери в Търсене" on the refusal card navigates to /search with the original question prefilled
actual: Lands on /search with an EMPTY query field; human reports "no ?q= in the URL"
errors: none
reproduction: Scope filter to "Terms of Service Template", ask „Как се лекува грип?" -> gate-1 refusal (keyless) -> click the link
started: Reported at the 04-09 human-verify checkpoint

## Eliminated

- hypothesis: A — `question` is empty at runtime, so the href is the literal `/search?q=`, which Next
    normalises to `/search`
  evidence: TWO independent disproofs. (1) Real Chrome, refusal rendered: the anchor's
    getAttribute('href') is `/search?q=%D0%9A%D0%B0%D0%BA%20%D1%81%D0%B5%20%D0%BB%D0%B5%D0%BA%D1%83%D0%B2%D0%B0%20%D0%B3%D1%80%D0%B8%D0%BF%3F`
    — the fully encoded „Как се лекува грип?". `textOf` works. (2) Client-navigating to a literal
    `/search?q=` leaves `location.search === "?q="` — Next does NOT strip an empty query, so even an
    empty question could not have produced "no ?q= in the URL".
  timestamp: observation-1, observation-5

- hypothesis: B — the href is right but Next's client navigation / router cache drops the query
  evidence: history.pushState received `/search?q=%D0%9A...` verbatim; location.search matched;
    textarea read „Как се лекува грип?"; counter `19 / 1000`. Held true after replaying the human's
    full nav tour (Документи -> Търсене -> Чат, which populates the App Router client cache) and
    after a 4s prefetch dwell.
  timestamp: observation-2, observation-3

- hypothesis: C — SearchPanel's `useState(initialQuery)` misses a new `?q=` because the component is
    not remounted (its line-38 comment ASSUMES a remount)
  evidence: Navigating /search -> /search?q=... in-place still prefilled the field („Как се лекува
    грип?", `19 / 1000`). The remount does happen today. The assumption is fragile but not the bug.
  timestamp: observation-4

- hypothesis: D — the middleware auth redirect strips the query string
  evidence: The mechanism is REAL — `middleware.ts:24` sets `url.search = '?next=' + encodeURIComponent(pathname)`,
    dropping `?q=`; verified `/search?q=тест` with no cookie -> `307 /login?next=%2Fsearch`. But it
    CANNOT have fired here: the cookie is a 30-day maxAge cookie and the human was demonstrably
    authenticated on /chat at the moment of the click — an invalid cookie would have bounced /chat too.
  timestamp: observation-6

- hypothesis: E — the card link is unclickable / overlapped at the ~440px mobile width the human used
  evidence: At 440x900, elementFromPoint at the link's centre returns the anchor itself
    (topmostIsTheLink: true), rect 125.6x21 at (44,347).
  timestamp: observation-7

- hypothesis: F — the human tested stale code
  evidence: Working tree clean, `git diff HEAD` empty for components/chat, components/search and
    app/(dashboard)/search. RefusalCard.tsx last changed in 9289212 (04-05), well before the checkpoint.
  timestamp: observation-8

## Evidence

- timestamp: init
  checked: package.json, global npm, browser caches
  found: No Playwright/Puppeteer anywhere; Chrome 
    at "C:/Program Files/Google/Chrome/Application/chrome.exe" and Node 24 with a built-in WebSocket
  implication: Drove the real app over the Chrome DevTools Protocol directly — real browser, real clicks

- timestamp: A/B (headed Chrome, one session, real trusted mouse events)
  checked: same gate-1 refusal turn produced twice; clicked the card link, then the nav link
  found: |
    A) „Провери в Търсене" href=/search?q=%D0%9A...
       -> url http://localhost:3000/search?q=%D0%9A...  search "?q=%D0%9A..."  field "Как се лекува грип?"  counter 19 / 1000
    B) „Търсене" (header nav) href=/search
       -> url http://localhost:3000/search             search ""              field ""                    counter 0 / 1000
  implication: B reproduces the human's report verbatim; A works. The hand-off is not broken.

- timestamp: corroboration
  checked: my own first automated selector, written before I knew the answer
  found: A naive `text.includes('Търсене')` matched the HEADER nav link, not the card link,
    and produced exactly /search + empty field + 0 / 1000
  implication: An automated agent and a human independently reached for the same wrong „Търсене".
    The two links are genuinely confusable and the wrong one fails SILENTLY on a legitimate-looking page.

- timestamp: regression baseline
  checked: npm test (which runs `tsc --noEmit` first)
  found: 130/130 pass, typecheck clean, zero application files changed
  implication: Nothing was broken by this investigation

## Resolution

root_cause: |
  No defect in the chat -> search question hand-off. The refusal card renders
  href="/search?q=<encoded question>", the navigation preserves it, and SearchPanel prefills the
  textarea. The reported symptom (/search, no ?q=, empty field) is produced by clicking the HEADER
  NAV „Търсене" (href="/search") instead of the card's „Провери в Търсене" — both links contain the
  word „Търсене" and are on screen together, and the wrong one lands on a plausible-looking empty
  search page with no error.
fix: NONE. No code change made — changing correct, verified-working code would be the actual defect.
verification: |
  Real headed Chrome over CDP, real mouse events, the human's exact repro (ToS document scoped,
  „Как се лекува грип?", gate-1 keyless refusal). Card link: ?q= preserved, field prefilled,
  counter 19 / 1000. Confirmed at 1280x900 and 440x900, after the human's nav tour, and after a
  prefetch dwell.
files_changed: []

## Out-of-scope findings (NOT fixed — outside the permitted file set)

- middleware.ts:24 drops the query string on the auth redirect:
    url.search = `?next=${encodeURIComponent(pathname)}`   // pathname only
  A session that lapses on /search?q=... returns the user to a bare /search. Not what bit the human
  (30-day cookie, and they were authenticated), but it is a real latent bug. Fix would be
  `encodeURIComponent(pathname + search)`.

- components/search/SearchPanel.tsx:38 documents an assumption ("a new `?q=` produces a fresh mount")
  that `useState(initialQuery)` depends on. Verified TRUE today. If a future change makes /search
  persist across the navigation, the field silently stops prefilling. Left alone deliberately.

- components/shell/AppHeader.tsx — the nav label „Търсене" vs the card's „Провери в Търсене" is the
  confusable pair. Outside the permitted file set; flagged, not changed.

---
phase: quick
plan: 260821-vcf
subsystem: auth
tags: [login, redirect, open-redirect, middleware, query-string, edge-safe]
requires:
  - "lib/auth/gate.ts (SESSION_COOKIE, sessionToken, timingSafeEqual) — unchanged"
  - "tests/ts-resolve.mjs — lets node --test import a .ts module directly"
provides:
  - "lib/auth/redirect.ts — both halves of the `next` round trip in one dependency-free module"
  - "A lapsed session on /search?q=… returns to that exact question, not to an empty field"
  - "An open-redirect refusal on `next`, proven against 16 hostile off-origin inputs"
  - "DEFAULT_POST_LOGIN_PATH — one exported constant answering 'where does a signed-in user start'"
affects:
  - "middleware.ts"
  - "app/login/page.tsx"
  - "Milestone 2 auth rewrite — safeNextPath is the seam a real session system reuses"
tech-stack:
  added: []
  patterns:
    - "Zero-import string module, so the same file is safe on the Edge runtime and in a client component (follows the lib/rag/chat/marker.ts precedent from 04-04)"
    - "Validation as an exported pure function rather than inline in onSubmit — the difference between 'the rule was thought about' and 'the rule is proven against 21 inputs'"
    - "Pure substring inspection, no URL parse against a synthetic base — a sentinel base would be a fabricated fact and re-serialising would rewrite the value rather than judge it"
    - "Characters <= U+0020 and U+007F refused outright rather than trimmed, because browsers discard TAB/LF/CR while parsing a URL"
key-files:
  created:
    - lib/auth/redirect.ts
    - tests/redirect.test.mjs
  modified:
    - middleware.ts
    - app/login/page.tsx
decisions:
  - "D-1: the post-login default moved /documents -> /chat. Offered for reversal at the checkpoint and NOT taken."
  - "D-2: validation is an exported pure function in lib/auth/redirect.ts, not inline in the client component — a check buried in onSubmit is reachable only through a browser, and this repo has no browser automation"
  - "D-3: the module imports nothing at all; one half runs on Edge, the other in the browser"
  - "D-4: pure string inspection, no URL parse against a synthetic base"
  - "D-5: app/api/auth/login/route.ts NOT touched — `next` never reaches it"
  - "D-6: CONSIDERED AND DECLINED — refusing next=/login; the middleware never emits it and it would render the form once, not loop"
metrics:
  duration: 3min execution, checkpoint open ~34h
  tasks: 3
  files: 4
completed: 2026-08-23
---

# Quick 260821-vcf: Preserve the Query String in the Login Redirect Summary

**The `next` parameter now carries the query string through a lapsed session and is refused unless it is a same-origin relative path — two defects on the same value, fixed in one dependency-free module with 38 unit tests.**

## Performance

- **Duration:** ~3 min of execution (plan written 22:44, second commit 22:47 on 2026-08-21); the blocking checkpoint then stayed open until human verification on 2026-08-23
- **Tasks:** 3 of 3 (two `auto`, one blocking `checkpoint:human-verify`)
- **Files modified:** 4 (2 created, 2 modified)

## The Two Defects

**Defect 1 (reported).** `middleware.ts` encoded only `pathname`, so the query string was discarded. A session that lapsed on `/search?q=тест` came back to an empty search field — which mattered concretely because `/search?q=` was built in plan 04-03 specifically so the chat refusal card's escape hatch carries the question over.

**Defect 2 (found while confirming Defect 1).** `app/login/page.tsx` consumed `next` with no validation at all, so `/login?next=https://evil.com` sent the user off-origin after a successful login. The password was not a defence: the attacker sends the victim the crafted link and the victim supplies the password themselves. The two shipped together because widening the accepted value in Defect 1 makes Defect 2 strictly easier to reach.

## The `location` Header, Before and After

**Before** (recorded in the plan's objective, measured live on 2026-08-21 against the pre-change code):

```
GET /search?q=%D1%82%D0%B5%D1%81%D1%82  ->  307
location: /login?next=%2Fsearch
```

The `?q=` is simply gone.

**After** (measured mechanically against a live dev server on `http://localhost:3000` at checkpoint close, 2026-08-23):

```
GET /search?q=%D1%82%D0%B5%D1%81%D1%82  ->  307
location: /login?next=%2Fsearch%3Fq%3D%25D1%2582%25D0%25B5%25D1%2581%25D1%2582
```

which decodes to `/search?q=%D1%82%D0%B5%D1%81%D1%82` — the original path and query, intact.

## The `%25` Is Correct — Do Not "Fix" It

The `%25` sequences in that header are not a double-encoding bug. The query arrives at the middleware **already percent-encoded** (`тест` is already `%D1%82%D0%B5%D1%81%D1%82` on `req.nextUrl.search`). `encodeURIComponent` then encodes that value a second time to make it a safe *parameter value*, turning each `%` into `%25`. `URLSearchParams.get('next')` on the login page decodes exactly once, returning `/search?q=%D1%82%D0%B5%D1%81%D1%82`. One encode on top of an encoded value, one decode — the pair balances.

Anyone who "simplifies" this by dropping the `encodeURIComponent` will break the `&` case: a path like `/documents?a=1&b=2` would end the `next` parameter at the `&` and silently truncate. The round-trip test in `tests/redirect.test.mjs` pins the exact byte string above for this reason.

## Task Commits

1. **Task 1: Create `lib/auth/redirect.ts` and prove every rule (TDD)** — `1c6b335` `test(quick-vcf): add lib/auth/redirect.ts with unit-tested next-path rules`
2. **Task 2: Rewire `middleware.ts` and `app/login/page.tsx`** — `6d6c267` `fix(quick-vcf): preserve the query string on the login redirect and validate next`
3. **Task 3: Confirm both defects in a real browser** — blocking checkpoint, no files; approved by the human on 2026-08-23. Record closed by this SUMMARY's own commit.

## Files Created/Modified

- `lib/auth/redirect.ts` — created. Owns both halves: `buildNextParam(pathname, search)` writes the parameter (dropping the router's own `_rsc`), `safeNextPath(candidate, fallback?)` reads it back and judges it, and `DEFAULT_POST_LOGIN_PATH` holds the landing. Verified to import nothing: `grep -cE '^import|require\(' lib/auth/redirect.ts` prints `0`.
- `tests/redirect.test.mjs` — created. 38 tests over every documented rule, each hostile input in its own named `test()` so a regression names the exact string that got through.
- `middleware.ts` — modified, 3 lines. Destructures `search` alongside `pathname` and routes the redirect value through `buildNextParam`. The `PUBLIC_PATHS` early return, the `APP_PASSWORD` 500, the `/api/` 401 branch and the matcher are untouched. **Not renamed** — STATE.md records the deprecated filename as a deliberate choice, with the rename deferred to the Milestone 2 auth rewrite.
- `app/login/page.tsx` — modified, 2 lines plus an import. Reads `next` and passes it through `safeNextPath` before assigning `window.location.href`. Every Bulgarian string, the error rendering and the pending state are byte-identical.

`app/api/auth/login/route.ts` is unmodified, per D-5 — it validates the password, sets the cookie and returns `{ok:true}`; `next` never reaches it.

## Verification

**Automated, re-measured at checkpoint close:**

- `node --test tests/redirect.test.mjs` → **38 tests, 38 pass, 0 fail**. Composition: 5 accepted shapes, 21 refusals, 6 `buildNextParam` cases, 2 round-trip cases, plus the `DEFAULT_POST_LOGIN_PATH` assertion, the two fallback-argument tests and the set-size guard.
- Of the 21 refusals, **16 are open-redirect or hostile-scheme cases** (both absolute schemes, two embedded-credential forms including the `good.example@evil.com` userinfo trick, `//` and `///`, the three backslash spellings, a script-executing scheme in lowercase *and* mixed case, a `data:` URL, the TAB/LF/CR forms browsers would normalise back into `//host`, and a leading-space variant). The remaining 5 are shape refusals: `search`, `../admin`, `''`, `null`, `undefined`.
- The full suite stands at **171 passing** (orchestrator-reported); no code was changed while closing this record.

**Acceptance greps, all re-run and all passing:**

| Check | Expected | Observed |
|---|---|---|
| imports in `lib/auth/redirect.ts` | 0 | 0 |
| query-dropping form in `middleware.ts` | 0 | 0 |
| `buildNextParam` in `middleware.ts` | 2 | 2 |
| `'/documents'` in `app/login/page.tsx` | 0 | 0 |
| `safeNextPath` in `app/login/page.tsx` | 2 | 2 |
| `next`-parameter reads across `app/` + `components/` | 1, in `app/login/page.tsx` | 1, line 22 |

**Human, in a real browser against a live dev server on `http://localhost:3000` — be precise about what was and was not exercised:**

The human confirmed **two flows** and replied „одобрено":

1. **Defect 1, end to end (plan steps 1–5).** Deleted the `cognexa_session` cookie, visited `/search?q=тест`, was bounced to the login page, entered the password, and landed back on `/search` with „тест" already in the textarea and the counter reading `4 / 1000`. This is the whole point of the fix, observed rather than inferred.
2. **Defect 2, the absolute-URL case (plan step 6).** `/login?next=https://evil.com` followed by a successful login stayed on `localhost` and landed on `/chat`. No navigation left the origin.

The human did **not** separately report the `//evil.com` (step 7) and `/\evil.com` (step 8) variants as individual browser observations. Those two are covered by named unit tests on `safeNextPath` — which is where the validation actually lives, and is the same code path the observed `https://evil.com` case exercised. This SUMMARY records two browser observations, not three, deliberately.

Likewise, the `/chat` landing was observed via the **refused-`next`** path, which returns exactly `DEFAULT_POST_LOGIN_PATH`; a separate no-parameter login (step 9) was not separately reported. The constant's value is additionally pinned by a direct assertion, so D-1 cannot drift silently.

**Nothing the human reported differed from the expected result.** There is no deviation to record from Task 3.

## Decisions & Deviations

**D-1 — the post-login default moved `/documents` → `/chat`, and the offer to revert was not taken.**

`app/page.tsx` already redirects the root to `/chat` and carries this comment in the repository: *"Deliberate, not accidental: chat IS the product, so signing in lands on the strongest screen."* That comment describes the login landing, and the login page disagreed with it — the codebase held two different answers to "where does a signed-in user start". The checkpoint explicitly offered the human the chance to keep `/documents`, noting it is a single constant and one test. **They approved without asking to revert**, and the landing they observed was `/chat`. Recorded here so a future reader knows the option was put on the table and declined, not overlooked.

**Deviations from the plan: none.** All three tasks executed as written. The implementation in `lib/auth/redirect.ts` matches the plan's prescribed content byte for byte, which is expected — the plan had executed it against all 33 documented cases before it was written.

**Auto-fixes applied: none.** No bug, missing-critical-functionality or blocking issue arose.

**Known stubs: none.** No hardcoded empties, placeholders or unwired data sources were introduced.

**On the recurring prescribed-prose-vs-grep trap** (eighteen occurrences project-wide): checked and not applicable here. This SUMMARY quotes `encodeURIComponent(pathname)` and the `next`-parameter read while the acceptance criteria count those strings — but those greps are scoped to `middleware.ts` and to `app/` + `components/` respectively, and this file lives under `.planning/quick/`. No criterion was weakened or reworded.

## Next Phase Readiness

`safeNextPath` is the seam the Milestone 2 auth rewrite reuses: when a real session system replaces the password gate, the open-redirect rule and its 21 proven inputs move with it unchanged, because the module depends on nothing. `middleware.ts` keeps its deprecated filename until that rewrite, as STATE.md records.

The one deliberate gap left open, per D-6: a `next=/login` value is accepted rather than refused. It would render the login form a second time rather than loop — `/login` is in `PUBLIC_PATHS` and the cookie is already set by then — and the middleware never emits it, since `/login` is never the blocked path. If a future change makes `/login` non-public, revisit that rule.

## Self-Check: PASSED

All four shipped files exist on disk (`lib/auth/redirect.ts`, `tests/redirect.test.mjs`, `middleware.ts`, `app/login/page.tsx`), as do this SUMMARY and the PLAN. Both task commits `1c6b335` and `6d6c267` are present in history. The redirect suite was re-run at close: 38 tests, 38 pass, 0 fail. Every acceptance grep in the table above was re-run and matched.

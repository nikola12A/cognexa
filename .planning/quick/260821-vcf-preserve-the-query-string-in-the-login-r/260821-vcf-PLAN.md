---
phase: quick
plan: 260821-vcf
type: execute
wave: 1
depends_on: []
files_modified:
  - lib/auth/redirect.ts
  - tests/redirect.test.mjs
  - middleware.ts
  - app/login/page.tsx
autonomous: false
requirements: [QUICK-VCF-01, QUICK-VCF-02]

must_haves:
  truths:
    - "A session that lapses on /search?q=тест returns the user to /search?q=тест, not to a bare /search"
    - "?next=https://evil.com sends the user to the in-app default after login, never off-origin"
    - "?next=//evil.com and ?next=/\\evil.com are refused the same way"
    - "A successful login with no next parameter lands on /chat"
    - "Both halves of the round trip are unit-testable without a browser"
  artifacts:
    - path: "lib/auth/redirect.ts"
      provides: "buildNextParam (writes the parameter) and safeNextPath (reads it back), plus DEFAULT_POST_LOGIN_PATH"
      exports: ["buildNextParam", "safeNextPath", "DEFAULT_POST_LOGIN_PATH"]
    - path: "tests/redirect.test.mjs"
      provides: "Unit coverage of every accept/refuse rule and the exact middleware->login round trip"
    - path: "middleware.ts"
      provides: "Redirect that carries pathname AND query string"
    - path: "app/login/page.tsx"
      provides: "Validated consumption of the next parameter"
  key_links:
    - from: "middleware.ts"
      to: "lib/auth/redirect.ts"
      via: "buildNextParam(pathname, search)"
      pattern: "buildNextParam"
    - from: "app/login/page.tsx"
      to: "lib/auth/redirect.ts"
      via: "safeNextPath(requested)"
      pattern: "safeNextPath"
---

<objective>
Fix two defects that live on the same value — the `next` round trip on the password gate.

**Defect 1 (reported).** `middleware.ts:24` encodes only `pathname`, so the query string is
discarded. Verified live: `/search?q=тест` with no cookie returns `307` to `/login?next=%2Fsearch`.
A session that lapses on `/search?q=...` therefore comes back to an empty search field. This
matters concretely because `/search?q=` was built in plan 04-03 specifically so the chat refusal
card's escape hatch carries the question over.

**Defect 2 (found while confirming Defect 1).** `app/login/page.tsx:22` consumes `next` with no
validation whatsoever, so `/login?next=https://evil.com` sends the user off-origin after a
successful login. The password is not a defence: the attacker sends the victim the crafted link and
the victim supplies the password themselves.

They ship together because widening the accepted value in Defect 1 makes Defect 2 strictly easier
to reach.

Purpose: a lapsed session must return the user to exactly where they were, and `next` must never be
able to point off this origin.
Output: one dependency-free module owning both halves, unit tests for every rule, and two call
sites rewired to it.
</objective>

<decisions>

**D-1 — The post-login default changes from `/documents` to `/chat`.**
This was the adjacent question and the answer is yes, change it. `app/page.tsx` already redirects
the root to `/chat` and carries this comment in the repository today: *"Deliberate, not accidental:
chat IS the product, so signing in lands on the strongest screen."* That comment describes the
login landing, and the login page currently disagrees with it. Leaving the two as they are means
the codebase holds two different answers to "where does a signed-in user start". The new value
lives in exactly one exported constant, `DEFAULT_POST_LOGIN_PATH`, and reverting it is a one-token
edit. **Scope is that constant and nothing else** — no nav order, no route changes, no header edits.

**D-2 — The validation is a pure string function in `lib/auth/redirect.ts`, not inline in the
client component.** `npm test` already loads `tests/ts-resolve.mjs`, so a `.ts` module is directly
importable by `node --test`. A check buried inside `onSubmit` in a client component is reachable
only through a browser, and this project has no browser automation installed. An exported function
is the difference between "the rule was thought about" and "the rule is proven against 21 hostile
inputs".

**D-3 — The module imports nothing at all.** The `buildNextParam` half executes on the Edge runtime
inside `middleware.ts`; the `safeNextPath` half executes in the browser inside a client component.
Anything reachable from this file would have to be safe in both. Zero imports makes that
unarguable, and follows the `lib/rag/chat/marker.ts` precedent from plan 04-04.

**D-4 — Validation is pure string inspection, with no `URL` parse against a synthetic base.** A
sentinel base would be a fabricated fact, and re-serialising through `URL` would rewrite the value
rather than judge it. Every rule below is a substring test, which is why every rule below has a
test.

**D-5 — `app/api/auth/login/route.ts` is NOT touched, and does not need to be.** It validates the
password, sets the cookie and returns `{ok:true}`; `next` never reaches it. Moving the redirect
server-side would mean converting the `fetch`-based submit into a form POST that follows a
`Location` — a materially larger change than these two defects justify, and it would delete the
error-message rendering the current flow depends on.

**D-6 — CONSIDERED AND DECLINED: refusing `next=/login`.** A self-referential value would render
the login form a second time rather than loop, because `/login` is in `PUBLIC_PATHS` and the cookie
is already set by then. The middleware never emits it either — `/login` is public, so it is never
the blocked path. Adding a rule for a value nothing produces would widen the contract for no
measured benefit.

</decisions>

<context>
@.planning/STATE.md
@.planning/debug/refusal-search-link-empty-q.md

@middleware.ts
@app/login/page.tsx
@app/api/auth/login/route.ts
@lib/auth/gate.ts
@tests/paths.test.mjs

<interfaces>
<!-- Contracts the executor needs. Do not go looking for these in the codebase. -->

Existing, unchanged — lib/auth/gate.ts:
```typescript
export const SESSION_COOKIE: string;                        // 'cognexa_session'
export function sessionToken(password: string): Promise<string>;
export function timingSafeEqual(a: string, b: string): boolean;
```

Existing, unchanged — app/page.tsx:
```typescript
export default function Home(): never;                      // redirect('/chat')
```

NEW, created by Task 1 — lib/auth/redirect.ts:
```typescript
export const DEFAULT_POST_LOGIN_PATH: string;               // '/chat'
export function buildNextParam(pathname: string, search: string): string;
export function safeNextPath(
  candidate: string | null | undefined,
  fallback?: string,
): string;
```

Test harness facts (already true, do not change):
- `npm test` runs `tsc --noEmit && node --import ./tests/ts-resolve.mjs --experimental-strip-types --test tests/*.test.mjs`
- A new `tests/*.test.mjs` file is picked up automatically by that glob.
- Test files import application source with an explicit `.ts` extension, e.g.
  `import { x } from '../lib/rag/store/paths.ts';` — see `tests/paths.test.mjs`.
- 130 tests pass today. No prettier and no eslint config exists in this repo, so formatting is
  whatever is written.
- `tsconfig.json` has `strict: true` and does NOT set `noUncheckedIndexedAccess`.
</interfaces>
</context>

<tasks>

<task type="auto" tdd="true">
  <name>Task 1: Create lib/auth/redirect.ts and prove every rule in tests/redirect.test.mjs</name>
  <files>lib/auth/redirect.ts, tests/redirect.test.mjs</files>

  <behavior>
`safeNextPath` ACCEPTS and returns unchanged (5 cases):
    - `/search`
    - `/search?q=%D1%82%D0%B5%D1%81%D1%82`
    - `/a/b/c?x=1&y=2#frag`
    - `/` (a lone slash)
    - `/@notahost` (an at-sign inside a same-origin path is ordinary)

`safeNextPath` REFUSES, returning `DEFAULT_POST_LOGIN_PATH` (21 cases):
    - `https://evil.com` and `http://evil.com`
    - `https://user:pass@evil.com` and `https://good.example@evil.com`
    - `//evil.com` and `///evil.com`
    - `/\evil.com`, `\\evil.com`, `\/evil.com`
    - a scheme that executes script, in lowercase and in mixed case
    - `data:text/html,<script>`
    - `/\t/evil.com`, `/\n/evil.com`, `/\r/evil.com` (browsers discard those three while parsing a
      URL, which would hand the browser the protocol-relative form back)
    - `' //evil.com'` (leading space)
    - `search` and `../admin` (no leading slash)
    - `''`, `null`, `undefined`

`safeNextPath` honours an explicit second argument: `safeNextPath('//evil.com', '/documents')`
returns `'/documents'`, proving the fallback is a parameter and not a hardcoded branch.

`buildNextParam` (6 cases):
    - `('/search', '?q=%D1%82%D0%B5%D1%81%D1%82')` -> `'/search?q=%D1%82%D0%B5%D1%81%D1%82'`
    - `('/search', '')` -> `'/search'`
    - `('/search', '?q=')` -> `'/search?q='` (an empty value survives; Next does not strip it)
    - `('/search', '?q=a&_rsc=1abc')` -> `'/search?q=a'`
    - `('/search', '?_rsc=1abc')` -> `'/search'`
    - `('/documents', '?a=1&b=2')` -> `'/documents?a=1&b=2'`

`DEFAULT_POST_LOGIN_PATH === '/chat'` is asserted directly, so D-1 cannot drift silently.

The round trip, which is the one test that pins the exact bytes the human will read in the address
bar at Task 3:
```js
const value = buildNextParam('/search', '?q=%D1%82%D0%B5%D1%81%D1%82');
const location = `/login?next=${encodeURIComponent(value)}`;
// location === '/login?next=%2Fsearch%3Fq%3D%25D1%2582%25D0%25B5%25D1%2581%25D1%2582'
const readBack = new URLSearchParams(location.slice(location.indexOf('?'))).get('next');
// safeNextPath(readBack) === '/search?q=%D1%82%D0%B5%D1%81%D1%82'
```
The `%25` sequences are correct and are not a bug: the query arrives already percent-encoded,
`encodeURIComponent` encodes it a second time, and `URLSearchParams.get` decodes exactly once.
One encode on top of an encoded value, one decode — the pair balances. All three literals above
were executed before this plan was written and are exact.
  </behavior>

  <action>
Create `lib/auth/redirect.ts` with exactly this content:

```typescript
/**
 * The `next` round trip on the password gate: the middleware writes the
 * parameter, the login form reads it back. Both halves live here so the write
 * and the read are unit-tested together and cannot drift apart.
 *
 * No runtime dependencies, deliberately. The writing half executes on the Edge
 * runtime and the reading half executes in the browser inside a client
 * component, so anything reached from this file would have to be safe in both.
 * Pure string inspection is also what makes every rule below directly testable.
 */

/**
 * Where a successful login lands when it carries no usable destination.
 * Matches the root route's own redirect target, so the application holds one
 * answer to "where does a signed-in user start" rather than two.
 */
export const DEFAULT_POST_LOGIN_PATH = '/chat';

/** Appended by the router to its own fetches; it must not survive the round trip. */
const ROUTER_PARAM = '_rsc';

/**
 * Builds the value of the `next` parameter from the request that was blocked.
 * Carrying the query string is the whole point: a session that lapses on
 * /search?q=... must come back to that question, not to an empty field.
 */
export function buildNextParam(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete(ROUTER_PARAM);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/**
 * Returns `candidate` only when it is a same-origin relative path; otherwise
 * returns `fallback`.
 *
 * Accepted shape: one leading slash, then a character that is neither a second
 * slash nor a backslash. Everything else is refused, which covers absolute
 * URLs (including ones carrying an embedded credential), the protocol-relative
 * `//host` form, the backslash spellings browsers normalise into it, and any
 * non-slash scheme such as one that would execute script.
 *
 * Characters at or below U+0020, plus U+007F, are refused outright rather than
 * trimmed away: browsers discard tab, LF and CR while parsing a URL, so a
 * tolerant reading of `/<tab>/host` would hand the browser `//host` back.
 */
export function safeNextPath(
  candidate: string | null | undefined,
  fallback: string = DEFAULT_POST_LOGIN_PATH,
): string {
  if (typeof candidate !== 'string' || candidate.length === 0) return fallback;
  for (let i = 0; i < candidate.length; i++) {
    const code = candidate.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return fallback;
  }
  if (!candidate.startsWith('/')) return fallback;
  if (candidate.startsWith('//') || candidate.startsWith('/\\')) return fallback;
  return candidate;
}
```

This implementation was executed against all 33 cases in `<behavior>` before this plan was written
and passes every one. If a test you write disagrees with it, re-read the case before changing the
implementation.

Then create `tests/redirect.test.mjs` covering every bullet in `<behavior>`. Follow the
`tests/paths.test.mjs` house style: `import test from 'node:test'`,
`import assert from 'node:assert/strict'`, and

```js
import {
  buildNextParam,
  safeNextPath,
  DEFAULT_POST_LOGIN_PATH,
} from '../lib/auth/redirect.ts';
```

Drive the refusal cases from an array of hostile inputs with one `test()` per input (or one `test()`
looping with a per-input assertion message) so a regression names the exact string that got
through. A single `assert.deepEqual` over the whole array is not acceptable — when it fails it must
say which input broke.

Do NOT add a comment to this test file that quotes the old `middleware.ts` line.
  </action>

  <verify>
    <automated>node --import ./tests/ts-resolve.mjs --experimental-strip-types --test tests/redirect.test.mjs</automated>
  </verify>

  <done>
- The command above exits 0 with at least 25 passing tests and 0 failing.
- `grep -cE '^import|require\(' lib/auth/redirect.ts` prints `0` — the module reaches nothing.
- `npx tsc --noEmit` exits 0.
  </done>
</task>

<task type="auto">
  <name>Task 2: Rewire middleware.ts and app/login/page.tsx to the module</name>
  <files>middleware.ts, app/login/page.tsx</files>

  <action>
**middleware.ts** — three edits, no comment added anywhere in this file.

1. Add to the import block at the top:
   `import { buildNextParam } from '@/lib/auth/redirect';`
2. Line 7 becomes: `const { pathname, search } = req.nextUrl;`
3. Line 24 becomes:
   ``url.search = `?next=${encodeURIComponent(buildNextParam(pathname, search))}`;``

Nothing else in the file changes. The `PUBLIC_PATHS` early return, the `APP_PASSWORD` 500, the
`/api/` 401 branch and the matcher all stay exactly as they are. **Do not rename this file** —
STATE.md records the deprecated `middleware.ts` convention as a deliberate choice, with the rename
deferred to the Milestone 2 auth rewrite.

**app/login/page.tsx** — two edits.

1. Add below the existing `react` import:
   `import { safeNextPath } from '@/lib/auth/redirect';`
2. Replace the first statement inside `if (res.ok) { ... }` (currently lines 21-22) with exactly
   these two statements:

```typescript
        const requested = new URLSearchParams(window.location.search).get('next');
        window.location.href = safeNextPath(requested);
```

   Keep `.get('next')` on one physical line — a verification below counts occurrences of that call
   across `app/` and `components/` and a wrapped call would not be found. The two-statement shape
   exists for exactly that reason; do not collapse it back into one long line.

Nothing else in the login page changes: the form, the error rendering, the pending state and every
Bulgarian string stay byte-identical. Add no comment to this file.
  </action>

  <verify>
    <automated>npm test</automated>
  </verify>

  <done>
- `npm test` exits 0: `tsc --noEmit` clean, all suites pass (the 130 pre-existing tests plus the new
  redirect suite), 0 failing.
- `grep -c 'encodeURIComponent(pathname)' middleware.ts` prints `0` — the query-dropping form is gone.
- `grep -c 'buildNextParam' middleware.ts` prints `2` — the import and the single call site.
- `grep -c "'/documents'" app/login/page.tsx` prints `0`.
- `grep -c 'safeNextPath' app/login/page.tsx` prints `2` — the import and the single call site.
- `grep -rn "get('next')" app/ components/` prints exactly one line, and it is in
  `app/login/page.tsx`.
- `git diff --stat` lists exactly `middleware.ts` and `app/login/page.tsx` for this task.
  </done>
</task>

<task type="checkpoint:human-verify" gate="blocking">
  <name>Task 3: Confirm both defects in a real browser</name>
  <files>(no files — verification only)</files>

  <what-built>
The `next` parameter now carries the query string, and is refused unless it is a same-origin
relative path. The post-login default moved to `/chat` (D-1).
  </what-built>

  <action>
Automate the half that does not need a human, and report the measurement, BEFORE pausing.

1. Start the dev server in the background: `npm run dev`
2. Once it is listening:
   `curl -s -o /dev/null -D - "http://localhost:3000/search?q=%D1%82%D0%B5%D1%81%D1%82"`
3. Quote the status line and the `location` header verbatim in your checkpoint message. Expect:
   - `HTTP/1.1 307 Temporary Redirect`
   - `location: /login?next=%2Fsearch%3Fq%3D%25D1%2582%25D0%25B5%25D1%2581%25D1%2582`

   That is Defect 1's server half, proven with no browser. Before this change the same request
   returned `location: /login?next=%2Fsearch` — quote both so the diff is on the record. If the
   observed `location` differs from the expected string above, STOP and report it instead of
   pausing for the human: Task 1's round-trip test pins those exact bytes, so a mismatch means the
   test and the running code disagree and one of them is wrong.

4. Leave the dev server running for the human, then present `<how-to-verify>`.
  </action>

  <how-to-verify>
Defect 1 — the query survives a lapsed session:
  1. Open DevTools > Application > Cookies > `http://localhost:3000` and delete `cognexa_session`
     (or use a fresh private window).
  2. Visit `http://localhost:3000/search?q=тест`.
  3. Expect to be bounced to the login page, with `next=` in the address bar now carrying the
     encoded `?q=` and not just `/search`.
  4. Enter the password.
  5. Expect to land back on `/search` with „тест" already in the textarea and the counter reading
     `4 / 1000`.

Defect 2 — `next` cannot leave this origin:
  6. Fresh private window. Visit `http://localhost:3000/login?next=https://evil.com` and log in.
     Expect to land on `/chat` on `localhost:3000`. Any navigation to evil.com is a failure.
  7. Repeat with `?next=//evil.com` — expect `/chat`.
  8. Repeat with `?next=/\evil.com` — expect `/chat`.

D-1 — the new default:
  9. Fresh private window. Visit `http://localhost:3000/login` with no parameter and log in.
     Expect `/chat`, not `/documents`. If you would rather keep `/documents`, say so — it is the
     single constant `DEFAULT_POST_LOGIN_PATH` in `lib/auth/redirect.ts` and one test asserts it.
  </how-to-verify>

  <verify>
    <automated>curl -s -o /dev/null -D - "http://localhost:3000/search?q=%D1%82%D0%B5%D1%81%D1%82"</automated>
  </verify>

  <done>
- The curl above printed `307` and
  `location: /login?next=%2Fsearch%3Fq%3D%25D1%2582%25D0%25B5%25D1%2581%25D1%2582`.
- The human reported the result of steps 1-9, and steps 6-8 showed no navigation off
  `localhost:3000`.
  </done>

  <resume-signal>Type "approved", or describe which numbered step misbehaved and what you saw</resume-signal>
</task>

</tasks>

<verification>
- `npm test` exits 0 — `tsc --noEmit` clean, 130 pre-existing tests still passing, new redirect
  suite passing, 0 failing.
- `grep -cE '^import|require\(' lib/auth/redirect.ts` prints `0` (Edge- and browser-safe by
  construction, per D-3).
- `grep -c 'encodeURIComponent(pathname)' middleware.ts` prints `0`.
- `grep -rn "get('next')" app/ components/` prints exactly one line, in `app/login/page.tsx`, and
  that file also contains `safeNextPath` twice.
- `git status --short` shows exactly four paths: `lib/auth/redirect.ts`, `tests/redirect.test.mjs`,
  `middleware.ts`, `app/login/page.tsx`. `app/api/auth/login/route.ts` is unmodified (D-5) and
  `middleware.ts` is not renamed.
- Live: an unauthenticated `GET /search?q=%D1%82%D0%B5%D1%81%D1%82` returns `307` with
  `location: /login?next=%2Fsearch%3Fq%3D%25D1%2582%25D0%25B5%25D1%2581%25D1%2582`.
- Human: the Task 3 checkpoint approved.
</verification>

<success_criteria>
1. A lapsed session on `/search?q=тест` returns the user to `/search?q=тест` with the question
   prefilled — verified by a human in a browser, not inferred from source.
2. `?next=https://evil.com`, `?next=//evil.com` and `?next=/\evil.com` all land on
   `DEFAULT_POST_LOGIN_PATH` after a successful login. No navigation leaves this origin.
3. Every refusal rule is proven by a named unit test over a hostile input, runnable with no browser
   and no network.
4. The post-login default is `/chat`, stated as a decision (D-1) with its reason, held in one
   exported constant, and asserted by a test.
5. Exactly four files changed. `app/api/auth/login/route.ts` untouched; `middleware.ts` not renamed.
</success_criteria>

<output>
Commit as two commits matching the task split:
- `test(quick-vcf): add lib/auth/redirect.ts with unit-tested next-path rules`
- `fix(quick-vcf): preserve the query string on the login redirect and validate next`

Then write `.planning/quick/260821-vcf-preserve-the-query-string-in-the-login-r/260821-vcf-SUMMARY.md`
recording:
- The exact `location` header measured live, before and after.
- The D-1 decision and whether the human kept `/chat` at the checkpoint.
- The `%25` double-encode explanation, so the next reader does not "fix" it.
- Anything the human reported at Task 3 that was not the expected result.
</output>
</content>

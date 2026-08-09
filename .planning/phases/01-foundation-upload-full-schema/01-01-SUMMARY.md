---
phase: 01-foundation-upload-full-schema
plan: 01
subsystem: infra
tags: [nextjs, react, tailwind, typescript, supabase, zod, web-crypto, middleware, rag]

# Dependency graph
requires: []
provides:
  - "Next.js 16.3.0 App Router project on the locked stack, building clean"
  - "Shared-password gate over every page and API route (middleware.ts + /login + POST /api/auth/login)"
  - "lib/auth/gate.ts — SESSION_COOKIE, sessionToken(), timingSafeEqual()"
  - "lib/rag/ module skeleton: tenant.ts, store/client.ts, config.ts, errors.ts, types.ts, index.ts"
  - "lib/ai/ reserved and empty (README.md only)"
  - ".env.example documenting all five required environment variables"
affects: [01-02 schema and migrations, 01-03 upload API, 01-04 documents UI, phase-02 extraction, phase-03 embeddings, phase-04 chat]

# Tech tracking
tech-stack:
  added:
    - "next@16.3.0"
    - "react@19.2.8 / react-dom@19.2.8"
    - "typescript@7.0.2"
    - "tailwindcss@4.3.3 + @tailwindcss/postcss@4.3.3"
    - "@supabase/supabase-js@2.112.2"
    - "zod@4.4.3"
    - "server-only@0.0.1"
    - "supabase@2.111.0 (CLI, devDependency)"
  patterns:
    - "Tenancy seam: getTenantId() is the only reader of DEFAULT_TENANT_ID"
    - "Client seam: ragClient() is the only Supabase client factory, guarded by import 'server-only'"
    - "Constants live in lib/rag/config.ts; no call site inlines a tunable value"
    - "RagError carries a user-facing message + an HTTP status; the underlying failure stays on cause"
    - "Route handlers import from lib/rag/index.ts only, never from lib/rag/store/*"
    - "Web Crypto (crypto.subtle) instead of node:crypto so one helper serves both the middleware and Node runtimes"

key-files:
  created:
    - "package.json"
    - "tsconfig.json"
    - "next.config.ts"
    - "postcss.config.mjs"
    - ".env.example"
    - "app/layout.tsx"
    - "app/page.tsx"
    - "app/globals.css"
    - "app/login/page.tsx"
    - "app/api/auth/login/route.ts"
    - "middleware.ts"
    - "lib/auth/gate.ts"
    - "lib/rag/config.ts"
    - "lib/rag/errors.ts"
    - "lib/rag/types.ts"
    - "lib/rag/tenant.ts"
    - "lib/rag/store/client.ts"
    - "lib/rag/index.ts"
    - "lib/ai/README.md"
    - "tests/gate.test.mjs"
  modified:
    - "CLAUDE.md"

key-decisions:
  - "Scaffolded the Next.js project by hand rather than via create-next-app, because the working directory already held .git/.planning/.claude and the generator refuses or clobbers"
  - "Kept the deprecated middleware.ts file convention (Next 16 prefers proxy.ts) because plan acceptance criteria name it explicitly and the gate is verified working; logged for a later rename"
  - "Session cookie value is SHA-256('cognexa-v1:' + password) via Web Crypto — one helper works in both the middleware and Node runtimes with no node:crypto import"
  - "tests/gate.test.mjs re-declares the two pure gate helpers because the suite runs under bare `node --test` with no TypeScript loader"

patterns-established:
  - "Milestone-2 seam pattern: tenant.ts and store/client.ts are the only two files Milestone 2 rewrites; getTenantId() is async today purely to keep that change non-viral"
  - "Public-surface pattern: lib/rag/index.ts is the sole import target for route handlers"
  - "Gate pattern: middleware matcher covers /api/* so API routes 401 and pages 307 to /login before any routing happens"

requirements-completed: [FOUND-01, FOUND-05, FOUND-06]

# Metrics
duration: 4min
completed: 2026-08-07
---

# Phase 01 Plan 01: Scaffold, Password Gate, and lib/rag Skeleton Summary

**Next.js 16.3.0 / React 19.2.8 / Tailwind 4.3.3 app with a Web Crypto shared-password gate over every route and the `lib/rag/` tenancy + client seams in place.**

## Performance

- **Duration:** 4 min
- **Started:** 2026-08-07T10:06:15Z
- **Completed:** 2026-08-07T10:10:37Z
- **Tasks:** 3
- **Files modified:** 22 (21 created, 1 modified)

## Accomplishments

- A production build of the locked stack succeeds with every version pinned exactly as CLAUDE.md specifies — `next@16.3.0`, `react@19.2.8`, `typescript@7.0.2`, `tailwindcss@4.3.3`, `@supabase/supabase-js@2.112.2`, `supabase@2.111.0`. Tailwind v4 is CSS-first: there is no `tailwind.config.*` anywhere.
- FOUND-06 is satisfied and verified live against a running dev server: `GET /api/documents` returns `401`, `GET /documents` returns `307 → /login?next=%2Fdocuments`, a wrong password returns `401` with no `Set-Cookie`, and the correct password returns `200` with `cognexa_session=…; Path=/; Max-Age=2592000; HttpOnly; SameSite=lax` — after which both paths pass the gate.
- FOUND-05 is structurally satisfied: `getTenantId()` in `lib/rag/tenant.ts` is the only file in the repository that reads `DEFAULT_TENANT_ID` (verified by grep across all `.ts`/`.tsx`), `ragClient()` is the only Supabase client factory and is guarded by `import 'server-only'`, and `lib/ai/` contains exactly one file: `README.md`.
- `tests/gate.test.mjs` gives 7 passing assertions over the two pure gate helpers, runnable with bare `node --test` and no test framework dependency.

## Task Commits

Each task was committed atomically:

1. **Task 1: Scaffold the Next.js 16 + Tailwind 4 + TypeScript 7 project** — `2688a38` (chore)
2. **Task 2: Shared-password gate over every page and API route (FOUND-06)** — `24023a1` (feat)
3. **Task 3: lib/rag/ skeleton and the reserved-empty lib/ai/ (FOUND-05)** — `34c7a03` (feat)

## Files Created/Modified

**Scaffold**
- `package.json` / `package-lock.json` — pinned stack, `engines.node >= 22.0.0`, `db:reset` / `db:types` scripts ready for plan 01-02
- `tsconfig.json` — strict, bundler resolution, `@/*` path alias, `next` plugin
- `next.config.ts`, `postcss.config.mjs`, `.gitignore`, `.env.example`
- `app/layout.tsx` — root layout, `lang="bg"`, Tailwind base styling
- `app/page.tsx` — redirects to `/documents`
- `app/globals.css` — `@import "tailwindcss";`

**Password gate**
- `lib/auth/gate.ts` — `SESSION_COOKIE`, `sessionToken()` (Web Crypto SHA-256), `timingSafeEqual()`
- `middleware.ts` — matcher over everything but `_next/static`, `_next/image`, `favicon.ico`; 401 for `/api/*`, 307 to `/login` for pages; 500 if `APP_PASSWORD` is unset
- `app/api/auth/login/route.ts` — `runtime = 'nodejs'`, zod-validated body, constant-time compare, httpOnly 30-day cookie, never echoes the submitted password
- `app/login/page.tsx` — client page, Bulgarian labels, inline error, honours `?next=`
- `tests/gate.test.mjs` — 7 assertions
- `.env.local` — gitignored; `APP_PASSWORD=cognexa` for local development. The same value is set on Vercel production and preview, stored Sensitive (so it cannot be read back via `vercel env ls` or `vercel env pull` — only re-set).

**RAG skeleton**
- `lib/rag/config.ts` — `STORAGE_BUCKET`, `MAX_UPLOAD_BYTES`, `SIGNED_UPLOAD_TTL_SECONDS`, `ALLOWED_MIME_TYPES`, `EMBEDDING_MODEL`, `EMBEDDING_DIMS`
- `lib/rag/errors.ts` — `RagError` + `toHttpStatus` over the 7-code taxonomy
- `lib/rag/types.ts` — `DocumentStatus`, `DocumentRecord` (Phase 1 subset)
- `lib/rag/tenant.ts` — `getTenantId()`, the Milestone-2 tenancy seam
- `lib/rag/store/client.ts` — `ragClient()`, `import 'server-only'` on line 1
- `lib/rag/index.ts` — the public surface
- `lib/ai/README.md` — `RESERVED` marker with the prompt segment order

**Modified**
- `CLAUDE.md` — `next dev` appends a `nextjs-agent-rules` block on every run; committed so the tree stays clean

## Decisions Made

- **Hand-authored scaffold, no `create-next-app`.** The directory already contained `.git`, `.planning`, `.claude`, and `CLAUDE.md`. This was the plan's instruction and it was correct.
- **Kept `middleware.ts` despite the Next 16 deprecation notice.** Next 16.3.0 prefers `proxy.ts` and prints a codemod hint, but the build wires the file correctly (`ƒ Proxy (Middleware)` in the route table) and the gate was verified working end-to-end. The plan's `must_haves.artifacts` and acceptance criteria name `middleware.ts` explicitly. Renaming is deferred, not forgotten — see `deferred-items.md`.
- **Web Crypto over `node:crypto`.** `crypto.subtle.digest` is available in both the middleware runtime and the Node route handler, so one `sessionToken()` implementation serves both. This is what lets the login endpoint set exactly the value the middleware will later check.
- **`tests/gate.test.mjs` re-declares the two helpers rather than importing the TypeScript source.** The plan's verify command is bare `node --test` with no loader or transpiler in the dependency list; importing `lib/auth/gate.ts` would require adding one. The duplication is 12 lines of pure functions and the file says so at the top.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Next.js rewrote `tsconfig.json`'s `jsx` from `preserve` to `react-jsx`**
- **Found during:** Task 1 (scaffold)
- **Issue:** The plan specified `"jsx": "preserve"`. `next build` classifies this as a *mandatory* change and rewrites the file itself, also appending `.next/dev/types/**/*.ts` to `include`.
- **Fix:** Accepted Next's rewrite rather than fighting the toolchain. No functional difference — Next uses the React automatic runtime either way.
- **Files modified:** `tsconfig.json`
- **Verification:** `npx tsc --noEmit` exits 0; `npm run build` exits 0.
- **Committed in:** `2688a38`

**2. [Rule 3 - Blocking] `next dev` appends a `nextjs-agent-rules` block to `CLAUDE.md`**
- **Found during:** Task 2 (gate verification against a running dev server)
- **Issue:** `next dev` writes an agent-instructions block into `CLAUDE.md` on every run (`node_modules/next/dist/server/lib/generate-agent-files.js`). Left uncommitted it produces a permanently dirty tree, and the block itself says so.
- **Fix:** Committed the block with Task 2.
- **Files modified:** `CLAUDE.md`
- **Verification:** `git status --short` is clean of it after commit; it does not reappear on subsequent runs.
- **Committed in:** `24023a1`

**3. [Rule 2 - Missing Critical] `/api/auth/login` returns 500 when `APP_PASSWORD` is unset**
- **Found during:** Task 2
- **Issue:** The plan's route sketch used `process.env.APP_PASSWORD!` — a non-null assertion. With the variable unset, `sessionToken(undefined)` would hash the literal string `"undefined"`, meaning the password `undefined` would unlock the entire application on a misconfigured deployment.
- **Fix:** Guard at the top of the handler returning `500 { error: 'Server is not configured.' }`, mirroring what the middleware already does.
- **Files modified:** `app/api/auth/login/route.ts`
- **Verification:** Build passes; the guard mirrors the middleware's verified 500 path.
- **Committed in:** `24023a1`

**4. [Rule 2 - Missing Critical] Malformed login bodies return 401, not a zod stack trace**
- **Found during:** Task 2
- **Issue:** `LoginBody.parse()` on a non-JSON or malformed body throws, which would surface a zod error (echoing the received input) to the client — the "raw errors must never reach the UI" rule from the research.
- **Fix:** Wrapped the parse in try/catch returning the same generic `401 { error: 'Грешна парола / Wrong password' }` as a wrong password. The submitted value is never reflected.
- **Files modified:** `app/api/auth/login/route.ts`
- **Verification:** `curl` with a wrong password returns `401` with no `Set-Cookie`.
- **Committed in:** `24023a1`

**5. [Rule 3 - Blocking] `tsconfig.tsbuildinfo` and `.claude/settings.local.json` were untracked build/local artifacts**
- **Found during:** Task 1
- **Issue:** `tsc --noEmit` with `incremental: true` emits `tsconfig.tsbuildinfo` at the repo root; `.claude/settings.local.json` is machine-local.
- **Fix:** Added `*.tsbuildinfo` and `.claude/settings.local.json` to `.gitignore`; deleted the stray tsbuildinfo.
- **Files modified:** `.gitignore`
- **Verification:** `git status --short` shows no untracked build artifacts.
- **Committed in:** `2688a38`

---

**Total deviations:** 5 auto-fixed (3 blocking, 2 missing-critical)
**Impact on plan:** Two of the five (#3, #4) close real security holes in the plan's own route sketch — a misconfigured deployment would have accepted the literal password `undefined`. The rest are toolchain reality. No scope creep; no new dependencies beyond the pinned list.

## Known Stubs

- **`app/page.tsx` redirects to `/documents`, which does not exist yet.** Requesting `/` currently 307s to `/login`, and after authentication 404s. This is explicitly called out in the plan ("until then the redirect 404s, which is expected and acceptable") and is resolved by plan **01-04**, which creates the documents page.
- **`.env.local` has empty Supabase values.** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are placeholders. Nothing in this plan calls `ragClient()`, so nothing fails; plan **01-02** creates the Supabase project and fills them. `ragClient()` throws `RagError('CONFIG', …)` rather than constructing a broken client if called before then.

## Issues Encountered

- **The Next 16 `middleware` → `proxy` rename.** The build prints a deprecation warning. Investigated: the file is still honoured (route table shows `ƒ Proxy (Middleware)`) and behaves correctly under live `curl` verification. Left as `middleware.ts` to match the plan's acceptance criteria; logged in `deferred-items.md` for a rename at the Milestone 2 auth rewrite, when the file is being touched anyway.
- **Verifying the gate required a running server.** Started `next dev` in the background, ran the six verification `curl`s, then terminated the listener on port 3000 by PID. All six checks passed.

## User Setup Required

**External services require manual configuration before plan 01-02 can run.**

Plan 01-01 itself needs no external service — the app builds and the password gate works with `APP_PASSWORD` alone. But the plan's `user_setup` block declares Supabase, and the three Supabase keys in `.env.local` are still empty:

| Variable | Where to get it |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase Dashboard → Project Settings → API → Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase Dashboard → Project Settings → API → anon public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase Dashboard → Project Settings → API → service_role key (SECRET) |

Create the project at https://supabase.com/dashboard — prefer an EU region (eu-central) to colocate with Vercel `fra1`.

`APP_PASSWORD` is set to `cognexa` in `.env.local` for development, and the same value was carried to Vercel production and preview in plan 01-04. It is a weak shared gate, adequate for the Milestone 1 demo; rotate it before any real customer documents are uploaded, and expect Milestone 2 auth to replace the mechanism entirely.

## Next Phase Readiness

**Ready for plan 01-02 (schema + migrations):**
- `supabase@2.111.0` is installed as a devDependency; `npm run db:reset` and `npm run db:types` are wired.
- `lib/rag/store/client.ts` is the single place plan 01-02 adds the `createClient<Database>` generic after typegen.
- `.env.example` already documents `DEFAULT_TENANT_ID=00000000-0000-0000-0000-000000000001`, which `0001_init.sql` must seed as the single tenant row.

**Ready for plans 01-03 / 01-04:**
- `lib/rag/config.ts` already holds `STORAGE_BUCKET`, `MAX_UPLOAD_BYTES`, `SIGNED_UPLOAD_TTL_SECONDS`, and `ALLOWED_MIME_TYPES` — the upload route and UI must import these, not inline them.
- `lib/rag/index.ts` is the import target; nothing outside `lib/rag/` may import `lib/rag/store/*`.
- Any new API route is gated automatically by the middleware matcher — no per-route auth code needed.

**Blockers:** none. Supabase credentials are needed by 01-02, not by anything shipped here.

## Self-Check: PASSED

All 21 created files verified present on disk. All 3 task commits verified in `git log`. `npx tsc --noEmit` exit 0, `npm run build` exit 0, `node --test tests/gate.test.mjs` exit 0.

---
*Phase: 01-foundation-upload-full-schema*
*Completed: 2026-08-07*

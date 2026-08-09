# Deferred Items — Phase 01

Discoveries logged during execution that are out of scope for the plan that found them.

## From 01-01

- **`middleware.ts` is a deprecated file convention in Next.js 16.3.0.** The build emits
  `⚠ The "middleware" file convention is deprecated. Please use "proxy" instead.` and offers
  `npx @next/codemod@canary middleware-to-proxy .`. The gate works correctly as `middleware.ts`
  (build reports `ƒ Proxy (Middleware)`; 401/307 behaviour verified live), and plan 01-01's
  `must_haves.artifacts` and acceptance criteria name `middleware.ts` explicitly, so it was left
  as-is. Rename to `proxy.ts` in a later plan or at the Milestone 2 auth rewrite, when the gate
  file is being touched anyway.

## From 01-02

- **`tests/schema.test.sql` has never been run against a from-zero replay.** Docker Desktop is not
  installed on the development machine and the user declined to install it during this plan, so
  `supabase db reset` (and therefore `npm run db:verify`) has not executed once. The assertions
  *have* passed against the hosted project via the new `npm run db:verify:remote`, which proves the
  live schema is correct but not that `0001_init.sql` replays cleanly into an empty database. Run
  `npm run db:verify` the first time Docker is available. **This is the single most valuable
  outstanding check in Phase 1** — a migration that only works because it was applied once, in
  order, against a specific database is a latent problem for every future environment.

- **`npx supabase db diff` drift detection is unavailable without Docker.** `db diff` provisions a
  *shadow database* in a container to compute the delta, so it fails with
  `LegacyDeclarativeShadowDbError` regardless of `--db-url`. The weaker substitute used in 01-02 is
  `supabase db push --dry-run`, which reports `Remote database is up to date` by consulting the
  remote `supabase_migrations.schema_migrations` history table. That detects *missing migrations*
  but NOT *hand-edits made in the dashboard*. Re-enable the real check when Docker exists.

- **The Supabase CLI is not authenticated on this machine.** There is no access token, so `supabase
  link`, `supabase login`, `--linked`, and `gen types --project-id` are all unavailable. Everything
  in 01-02 went through `--db-url` with the connection string from the gitignored `.env.local`.
  Running `npx supabase login` once would restore the shorter command forms.

- **`@supabase/postgres-meta` is a 172-package devDependency added only to work around the CLI's
  Docker requirement for typegen.** If `supabase gen types` ever gains a container-free path (the
  error code is `LegacyContainerRuntimeNotFoundError`, which hints one is planned), delete
  `scripts/gen-types.mjs`, drop the dependency, and point `db:types` back at the CLI. It is a
  devDependency only and never enters the Next.js bundle.

## From 01-04

All four items below are *verification gaps*, not defects. In every case the server-side behaviour
is machine-verified against the deployed app; what is missing is a human observing it. They are
recorded so that "the human approved Phase 1" is never read as "a human saw all of this".

- **A >4.5 MB file has never been uploaded from a real browser.** The user's browser upload during
  the 01-04 checkpoint was under 4.5 MB; they explicitly accepted the automated 6 MB production
  smoke run in its place ("I don't have such a large PDF at hand"). This is low risk by
  construction: the dropzone PUTs to a `*.supabase.co` signed URL, so Vercel's 4.5 MB body cap is
  never in the request path at any size, and the user's smaller upload already proved the browser
  CORS + cross-origin-PUT leg end to end. **What is genuinely unproven is client-side behaviour at
  size:** peak memory in `hashFile` (`file.arrayBuffer()` materialises the whole file, so a 30 MB
  PDF means a 30 MB buffer plus the digest) and whether the XHR progress bar renders sensibly over
  a long transfer. A one-minute check the first time a large PDF is at hand. Consider switching
  `hashFile` to a streaming digest if a 20 MB file struggles on a low-memory device.

- **The >20 MB oversized rejection message has never been seen rendered in the UI.** The server
  returns it correctly (`npm run smoke` check j: `File is 23.8 MB. The maximum upload size is
  20 MB.`) and `UploadDropzone` renders `body.error` verbatim, so the wiring is sound in both
  halves — but no one has watched the string appear on screen.

- **The duplicate re-upload rejection message has never been seen rendered in the UI.** Same
  situation (smoke check h: 409 naming `content_hash` and the existing document).

- **No one has looked at the Supabase Dashboard after a delete.** Both facts the dashboard would
  show are machine-verified — the smoke script lists the Storage prefix with the service-role key
  before and after the delete (check k), and `tests/schema.test.sql` asserts
  `storage.buckets where id='documents' and public=false` via `npm run db:verify:remote`. Only the
  eyeball confirmation is missing.

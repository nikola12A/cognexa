# Cognexa — session handoff (last updated 2026-11-28)

Read this first in any new session. It records what exists, how the owner works,
and what is pending. It contains NO secrets: no access codes, passwords or keys.
`.planning/` is excluded from Vercel uploads (`.vercelignore`) and the GitHub repo is
private, so nothing here reaches the live site.

## 1. The owner and how they work (follow this)

- Nikola (Bulgarian, 9th grade, project author). **Always reply in Bulgarian.** Mostly
  works from a phone; prefers short, plain explanations and screenshots in chat.
- **Process rule, non-negotiable:** build on the branch → give a preview link (and
  screenshots) → wait for an explicit "одобрявам" → only then deploy to production.
  Never touch production without approval.
- Questions marked "само въпрос" / "не пипай нищо" → explain only, change nothing.
- Never ask for tokens in chat. Keys go through the secure credential form
  (`request_credential`) or the owner types them into Vercel/Supabase themselves.

## 2. Infrastructure

| What | Where |
|---|---|
| Production | https://cognexa-blond.vercel.app (Vercel project `cognexa`) |
| Preview (branch) | https://cognexa-git-claude-koneksa-memories-rrh6zz-nikola123.vercel.app — protected by Vercel auth; a session cannot open it, the owner can |
| Work branch | `claude/koneksa-memories-rrh6zz` |
| Deploy | fast-forward `master` to the branch (`git push origin HEAD:master`) → Vercel builds production |
| Database | Supabase project `yttujpeftwtxfhlifxly` (Postgres 17, pgvector, Storage) |

- **Preview and production share ONE database.** Migrations are written additive so
  production code keeps working before the new code is approved. Data created while
  testing a preview is visible on production.
- Migrations are applied through the Supabase Management API
  (`/v1/projects/<ref>/database/query`) and recorded in
  `supabase_migrations.schema_migrations`; types regenerated from
  `/v1/projects/<ref>/types/typescript` into `lib/database.types.ts` (strip the
  `__InternalSupabase` block).
- Vercel env var names: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  (not used by the code), `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`,
  `DEFAULT_TENANT_ID` (scripts only), `AUTH_SECRET` (preview + production; signs
  sessions and keys the access-code hashes — **changing it invalidates every access
  code and session**), `APP_PASSWORD` / `GUEST_PASSWORD` (obsolete since accounts; may
  be deleted with the owner's OK).
- Session network secrets used by Claude: Vercel API and Supabase Management API
  (owner-created tokens; remind the owner to revoke them when work stops).

## 3. What the product is now

Multi-firm SaaS: every firm (restaurant, pharmacy, shop…) has its own documents,
warehouse, requests and people, and sees nothing of the others.

- **RAG chat** (`app/api/chat/route.ts`, `lib/rag/`): hybrid retrieval (vector +
  lexical, RRF), gate 1 refuses without calling the model, gate 2 abstention marker,
  `[n]` citations. Warehouse questions get 5 read-only tools
  (`lib/warehouse/server/chat-tools.ts`, pure queries in `lib/warehouse/chat/query.ts`);
  staff get only stock/expiry/issues tools over a redacted snapshot. Without tools the
  prompt is byte-identical to the original document prompt.
- **Warehouse** (`app/(dashboard)/warehouse/*`, `lib/warehouse/`): warehouses, suppliers,
  articles, stock derived from receipts − issues, batches/expiry, FEFO issuing,
  negative stock, AI invoice reading (`lib/warehouse/extract/`), invoice originals in
  the private `invoices` bucket.
- **Requests** (`/warehouse/requests`): staff request re-orders; articles below minimum file
  automatic requests (`lib/warehouse/requests.ts`, no duplicates, `trigger_stock`);
  admin orders (supplier, pre-filled e-mail) or rejects; header badge.
- **Accounts** (`lib/auth/`): sign-in with a system-generated 12-symbol access code
  (HMAC lookup, signed session cookie, middleware checks the live row with a 30 s
  cache). Roles: owner (platform), admin, staff (= old guest permissions). Staff never
  receive prices, invoice details or supplier firm data (`lib/warehouse/redact.ts`);
  Фирми/Доставки/Фактури are closed to them. Login throttle 10/15 min per client.
- **Pages:** Екип (`/team`, admin: people and codes), Платформа (`/platform`, owner:
  firms, contacts, plans, new admin code, stop firm), Абонамент (`/billing`, admin).
- **Self-registration** (`/register`, `app/api/auth/register`): creates firm + admin,
  shows the code once, signs in. Honeypot; 3/day per client, 50/day global.
  Contact is stored, not verified (no e-mail yet).
- **Plans** (`lib/billing/`): trial 14 days, Старт 9 €, Про 19 €, Макс 79 €, internal
  (owner's firm). Metered per firm per month: chat answers that reach the model and
  invoice readings (`ai_usage_take` atomic function); people capped per plan. Expired
  plan stops AI only. Payment not wired: owner uses "+1 месец платен" / "+14 дни".

Firms in the DB: the owner's "Cognexa Демо — хранителен склад" (default tenant,
plan internal), an evaluation tenant (hidden), and test firms the owner created
(e.g. Аптека „Здраве“, Тест Морско) — ask before deleting any.

Migrations 0001–0015 (0015 = wh_update_receipt for editing receipts): warehouse, receipt RPC,
RLS lockdown of RAG tables, purchase requests, automatic requests, accounts,
self-signup, plans and usage, Макс plan.

Tests: `npm test` (tsc + node:test), 347 passing at last run.

## 4. Pending / next (owner has agreed in principle; each still needs a preview + approval)

1. **E-mail** (confirmation at registration, new code by e-mail): needs a Resend account
   and a domain the owner owns — asked, not yet answered.
2. **Online payment** with Stripe, starting in test mode — needs the owner's Stripe account.
3. **Measure real AI cost per answer** and show it per firm; re-check plan limits
   ("Про" at 3000 answers for 19 € may be unprofitable if an answer costs ~2 cents).
4. **Competition document** (Word, 5 pages, structure copied from a "WardlineAI"
   reference): author Никола Красимиров Георгиев, 9 клас, ПГЕХТ „Проф. Асен Златаров“;
   supervisor Зорница Ярославова Христова (phone and position still missing). Section
   4.5.2 needs jury access codes — offered to create "Жури – администратор" and
   "Жури – служител" accounts; awaiting a yes. The .docx lives only in the chat
   (not in the repo); regenerate from this description if lost.
5. Operator scripts `scripts/chat-probe.mjs`, `chat-refusal-verify.mjs`,
   `chat-ttft.mjs`, `scope-isolation-verify.mjs` still build the old password cookie
   and no longer authenticate — update to sign in with an access code.
6. Housekeeping with the owner's OK: delete `APP_PASSWORD` / `GUEST_PASSWORD` from
   Vercel; remove test firms; owner should reissue the access codes that were shown in
   chat.

## 5. English URLs + corrections (approved, LIVE since commit 4c15551)

- **Addresses are English.** Pages: /warehouse (locations, products, stock, stock/issue,
  batches, suppliers, deliveries, invoices, requests), /team, /platform, /billing,
  /register. APIs: /api/warehouse/*. Every old Bulgarian address (/sklad/…, /ekip,
  /platforma, /abonament, /registracia) answers with a permanent redirect
  (`next.config.ts`), so links already handed out keep working.
- **Corrections everywhere data is typed:** edit warehouses, products, suppliers
  (/warehouse/suppliers/[id]/edit), receiving documents with their lines
  (/warehouse/invoices/[id]/edit, atomic `wh_update_receipt`, migration 0015) or delete
  them; cancel a mistaken stock issue (list on /warehouse/stock/issue); correct or
  withdraw a pending request (staff too; automatic ones are rejected, not withdrawn);
  rename a person and the firm (/team).

## 6a. Competition documents — DONE (2026-11-29), owner paused this topic

Delivered in chat only (not in the repo): documentation PDF (5 pages, Times New Roman 14,
1.5 spacing, author/supervisor contacts filled, supervisor position deliberately omitted),
brochure PDF (2 pages A4), static presentation PDF (14 slides) + an interactive HTML
version, README PDF, and `Cognexa-source.zip` (app, components, lib, supabase, root
config only; no .planning, eval, scripts, tests, CLAUDE.md; no GitHub link anywhere).
Two jury accounts were created BY THE OWNER on /team (admin "Иван Тестов", staff
"Пенчо Тестов"); their codes are printed in the documentation §4.5.2 and were shown in
chat — never copy them into the repo; suggest disabling them after the competition.
The owner's review asked to keep the honest limitations; the "1,2 s" TTFT figure is the
August 2026 deployed measurement and is labelled as such. Item 4 in §4 is closed.

## 6. State at 2026-11-28 (end of the long session)

- Production = branch = commit 4c15551. Nothing unapproved is waiting on the branch.
- **Open request from the owner:** "make these documents too, without the declaration"
  — a Google Drive folder of competition documents. Drive cannot be reached from the
  container; the owner was asked to download each file (except the declaration) and
  upload it in chat, and to say whether they are WardlineAI samples to redo for
  Cognexa or blank forms. Produce Word files the same way as the description:
  author Никола Красимиров Георгиев, 9 клас, ПГЕХТ „Проф. Асен Златаров“,
  phone/e-mail as in the existing description (ask the owner, never guess);
  supervisor Зорница Ярославова Христова, zuza05@abv.bg (phone, position missing).
- The competition description (.docx, 5 pages) was delivered in chat only; its build
  script lived in the old session's scratchpad and is gone. Ask the owner to upload it
  again if it must be changed.

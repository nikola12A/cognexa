---
phase: quick-261215-wug-inbox
plan: 01
subsystem: warehouse / automation
tags: [inbox, ai-classification, invoices, price-impact, recipes]
requires: [0007 wh_create_receipt, 0016 recipes, existing invoice extraction + confirmation screen]
provides: [wh_inbox_items, wh_create_receipt_from_inbox, /inbox, /api/warehouse/inbox*, receipt price impact, recipe price badges]
affects: [invoices/new, invoices/[id], invoices list, Рецептурник list, header]
tech-stack:
  added: []
  patterns: [one AI call for classify + extract, signed Storage upload, DB-locked single confirmation, deterministic before/after price shift]
key-files:
  created:
    - supabase/migrations/0019_warehouse_inbox.sql
    - lib/warehouse/inbox.ts
    - lib/warehouse/extract/inbox-schema.ts
    - lib/warehouse/extract/classify.ts
    - lib/warehouse/recipes/price-impact.ts
    - lib/warehouse/server/inbox.ts
    - lib/warehouse/server/price-impact.ts
    - app/api/warehouse/inbox/route.ts
    - app/api/warehouse/inbox/upload-url/route.ts
    - app/api/warehouse/inbox/[id]/route.ts
    - app/api/warehouse/inbox/[id]/file/route.ts
    - app/api/warehouse/receipts/[id]/impact/route.ts
    - app/api/warehouse/recipes/price-changes/route.ts
    - app/(dashboard)/inbox/page.tsx
    - components/inbox/InboxComposer.tsx
    - components/inbox/InboxList.tsx
    - components/shell/InboxButton.tsx
    - components/warehouse/PriceImpactPanel.tsx
    - tests/warehouse-inbox.test.mjs
    - tests/warehouse-price-impact.test.mjs
    - tests/warehouse-inbox-boundary.test.mjs
  modified:
    - lib/database.types.ts
    - lib/warehouse/recipes/index.ts
    - lib/warehouse/extract/index.ts
    - lib/warehouse/server/recipes.ts
    - lib/warehouse/server/repo.ts
    - app/api/warehouse/receipts/route.ts
    - components/shell/AppHeader.tsx
    - components/warehouse/WarehouseStore.tsx
    - app/(dashboard)/warehouse/invoices/new/page.tsx
    - app/(dashboard)/warehouse/invoices/[id]/page.tsx
    - app/(dashboard)/warehouse/invoices/page.tsx
    - app/(dashboard)/warehouse/recipes/page.tsx
    - tests/roles.test.mjs
decisions:
  - "Classification and invoice extraction are ONE model call (D-A); one takeAi('extract') per inbox input"
  - ".txt/.csv are read in the browser and sent as text, because the shared `invoices` bucket only accepts images and PDF and its settings are not changed"
  - "A typed price with no VAT note goes into unitPriceNet with the warning „Проверете дали цената е без ДДС.“"
metrics:
  duration: ~2h
  completed: 2026-12-15
---

# Quick 261215-wug: Входяща кутия (automation stage 1) Summary

There is now one door, `/inbox`, for photos, PDFs, .txt/.csv files and typed text. One `gpt-5.4-mini` call says what the input is. If it is an invoice, the same call reads it. Invoices then go through the EXISTING confirmation screen into stock. The database refuses a second confirmation. After an invoice is confirmed, the invoice page shows which article prices changed and which recipes got more or less expensive, nested ones included. Everything is deterministic, and changes of 5 % or more are highlighted. Other kinds are stored and marked „Очаква следващ етап“.

## What was built

**Task 1: schema and pure logic (commit `15cdab7`)**
- Migration `0019_warehouse_inbox.sql`, additive only:
  - the table `wh_inbox_items`. It has kind/ai_kind/confidence/status checks, a source-shape check, the original text or Storage path, the extracted jsonb, warnings, who and when for both creation and decision, and a unique `receipt_id`;
  - the function `wh_create_receipt_from_inbox`. It locks the row with `for update`, requires invoice + awaiting_confirmation, calls the existing `wh_create_receipt`, and marks the row confirmed;
  - RLS is on with no policies. Anon and authenticated are revoked. The function is SECURITY INVOKER and only service_role may execute it.
- `lib/warehouse/inbox.ts`: kinds, statuses, Bulgarian labels, honest next-stage messages, `statusForKind`, `canSetKind`/`canReject`, `isTenantInboxPath`, `inboxStoragePath`, `classifyInputKind` and the D-G limits.
- `lib/warehouse/extract/inbox-schema.ts`: the strict-mode schema and `normaliseClassification`. Low confidence becomes `unclear`. Invoice data goes through `normaliseExtraction`, and non-invoices get `invoice = null`.
- `lib/warehouse/recipes/price-impact.ts`:
  - `receiptPriceShift` (before/after around one receipt, so it stays stable for old receipts);
  - `recentPriceShift`;
  - `recipesUsingArticles` (reverse reachability, cycle-safe);
  - `recipeImpacts` (through `costRecipe` per output unit; drops changes under half a cent; flags „нова цена“; sorted);
  - `impactSummary` (the exact Bulgarian sentences);
  - `formatMoney` / `formatPct`.

**Task 2: AI, server and API (commit `f979d3f`, plus fix `aea3d48`)**
- `extractDocument` now also accepts `{ text }`. Typed text is framed as data, never as instructions.
- `classify.ts` / `classifyInboxInput` is one `generateText` call. Its system prompt lists the kinds with Bulgarian examples and reuses the invoice INSTRUCTIONS. Text is cut at 60 000 chars, with a warning.
- `lib/warehouse/server/inbox.ts`:
  - signed upload, create, list, get, set kind, reject, source loading from Storage, the inbox item for a receipt, and the signed file URL;
  - every read and update filters `tenant_id`; the insert carries `tenant_id: t`.
- `repo.createReceipt(inv, file?, { inboxItemId, identity })`:
  - calls the inbox RPC; `wh_inbox_state` becomes 409 and `wh_inbox_not_found` becomes 404;
  - copies the inbox original in Storage to `<tenant>/<receipt>/<name>` and links it;
  - if the copy fails, it uses the same fileWarning pattern as today.
- `loadDeliveryRows()` was split out of `loadDeliveryPrices()`, which behaves the same as before.
- `lib/warehouse/server/price-impact.ts` provides `receiptImpact` and `recentRecipeImpacts(14)`.
- New routes. Every handler starts with an admin check:
  - `POST /api/warehouse/inbox/upload-url`;
  - `GET/POST /api/warehouse/inbox` (`maxDuration` 60; if the AI fails, the item is still stored as unclear/new with a warning);
  - `GET/PATCH /api/warehouse/inbox/[id]` (re-labelling to Фактура without data runs the existing extraction once);
  - `GET /api/warehouse/inbox/[id]/file` (302 to a 60 s URL);
  - `GET /api/warehouse/receipts/[id]/impact`;
  - `GET /api/warehouse/recipes/price-changes`.
- `POST /api/warehouse/receipts` takes an optional `inboxItemId` (validated as a uuid). When it is set, the form file is never used.

**Task 3: UI (commit `185309e`)**
- `InboxButton` in the header, for admins only. The icon shows on every screen size (`px-2` below sm), and the label shows from xl.
- `/inbox`:
  - the composer has a drop zone, „Снимай“ (camera), „Качи файл“, a textarea and „Изпрати“;
  - it shows „Качвам…“ / „Разпознавам…“ while working;
  - the result card has kind and status badges, the title, the reason, amber warnings and the next action;
  - the list has status chips, a kind select, expandable details, „Прегледай и потвърди“, „Виж фактурата“, a kind picker and „Отхвърли“ (asks for confirmation first).
- `invoices/new?inbox=<id>`:
  - reads the item and picks the mode;
  - shows the original through the admin-only file redirect;
  - fills the form with the EXISTING `apply()` and shows an amber banner;
  - skips the attach-file check and submits with `inboxItemId`, then goes to `/warehouse/invoices/<id>?from=inbox`;
  - if the item is not open, it shows a notice (with a link to the receipt if confirmed) and fills nothing.
- Invoice view:
  - shows the „Дошла от Входяща кутия“ badge with a link to /inbox;
  - after confirmation, shows the success banner „Фактурата е записана. Ето как се промениха цените:“;
  - `PriceImpactPanel` shows the summary, the article table (with „нова цена — преди нямаше доставка“) and the recipe list. Rows at 5 % or more have a red ring and a „≥ 5 %“ badge.
- Invoice list: a „Входяща кутия →“ card.
- Рецептурник list:
  - each card gets a badge, „Поскъпна +3,5 %“ / „Поевтиня −2,1 %“: amber-800 normally, red at 5 % or more, with before → after in its title;
  - a notice at the top: „През последните 14 дни се смени цената на N артикула — засегнати M рецепти.“;
  - if the fetch fails, the list shows no badges and nothing else changes.

## Decisions D-A … D-G (as planned)
- D-A: one call returns the kind and the invoice data, and counts as one `takeAi('extract')`. A second reading happens only when a human re-labels an item to Фактура and it has no data.
- D-B: the existing confirmation screen, via `?inbox=<id>` and the existing `apply(doc)`.
- D-C: files go browser → signed URL in bucket `invoices` at `<tenant>/inbox/<uuid>/<name>`. The server checks `isTenantInboxPath` before any download. On confirmation, the original is COPIED to the receipt's own path.
- D-D: the double-confirm lock lives in the database (`for update` plus the state check, all in one transaction, plus the unique receipt_id).
- D-E: before/after around one receipt, using the prices.ts ordering. Badges look at the latest receipt of each article entered in the last 14 days.
- D-F: invoice → awaiting_confirmation; sales/event_order/recipe/other_document → awaiting_stage; unclear (or low confidence) → new. `ai_kind` is kept after a human changes the kind.
- D-G: text up to 20 000 chars, images/PDF up to 20 MB, .txt/.csv up to 200 KB. Word/Excel get the Bulgarian refusal message.

## Database: 0019 was applied

- **Before:** the last rows of `schema_migrations` were 0018, 0017 and 0016. `wh_inbox_items` did not exist. Counts: 16 receipts, 41 receipt lines, 18 migrations.
- **Probe**, entirely inside `BEGIN … ROLLBACK` on the default tenant:

  | Action | Result |
  |---|---|
  | text inbox item (invoice, awaiting_confirmation) + RPC with a 1-line receipt | returns an id; the row is `confirmed`, `receipt_id` matches, decided_by_name/at are set |
  | second confirmation of the same item | `P0001 wh_inbox_state: вече е обработен` |
  | the same item called with a random other tenant | `P0002 wh_inbox_not_found` |
  | status 'bogus' | `23514 wh_inbox_items_status_check` |
  | source 'file' without a path | `23514 wh_inbox_items_source_shape` |
  | confirming a 'sales' item | `P0001 wh_inbox_state` |
  | a second item pointing at the same receipt | `23505 wh_inbox_items_receipt_key` |

  The counts after the ROLLBACK were **identical**, and the table did not exist afterwards.
- **Applied** in ONE transaction, together with `('0019','warehouse_inbox',[sql])`. The script reported `APPLIED 0019`.
- **Read-only check afterwards:** exactly one 0019 row, the function exists once, RLS is on, and there are 0 inbox rows.
- **Types:** `npm run db:types` gave +121 lines and 0 removed. The only `__InternalSupabase` match is the generator's own helper line, which was already there.

## Verification

- **Tests:** 450 run, 450 pass, 0 fail, 0 skipped. The baseline was 431, so 19 are new:
  - 8 inbox tests;
  - 6 price-impact tests;
  - 4 boundary tests;
  - 1 roles test.
- `tests/llm-boundary.test.mjs` passes, and its allow-list was not edited.
- **`npx tsc --noEmit`:** 0 errors. `Cognexa/` was moved aside for the run.
- **`npx next build`:**
  - `Cognexa/` was moved to the scratchpad for these runs and moved straight back. It had 33 629 entries before and after, and it was not deleted.
  - The build exited 0.
  - The route list includes `/inbox`, `/api/warehouse/inbox`, `/api/warehouse/inbox/[id]`, `/api/warehouse/inbox/[id]/file`, `/api/warehouse/inbox/upload-url`, `/api/warehouse/receipts/[id]/impact` and `/api/warehouse/recipes/price-changes`.
- **Live AI probe** (local, two typed inputs, no database):
  - „от Балкан Фреш 60 кисели млека по 0,95“ → `invoice`, medium confidence; supplier Балкан Фреш, 1 line of 60 × 0,95 = 57; number, date and ЕИК are null; warning „Проверете дали цената е без ДДС.“ It took 3 s.
  - „кетъринг за 40 души в събота…“ → `event_order`, high confidence, invoice null. It took 1.5 s.
- `git diff` against the plan commit, for `supabase/migrations`, shows only `0019_warehouse_inbox.sql`.

## Deviations from Plan

1. **[Rule 3 - Blocking] .txt/.csv do not go through Storage.** The `invoices` bucket (0006) only accepts JPEG/PNG/WEBP/PDF, so a text file PUT would be refused. Changing the bucket's settings on the shared database was avoided. Instead, the browser reads the file and sends `{ text, fileName }` as JSON (up to 200 KB). The item stores the text with `file_name` set. No route reads file bytes. (Commits f979d3f / 185309e.)
2. **[Rule 1 - Bug] The typed price was dropped.** The first live probe returned the line without 0,95 because it was "unclear whether with VAT". I added one extraction rule: a written price with no VAT note goes into `unitPriceNet`, with a warning. Commit `aea3d48`.
3. **[Rule 1 - Test precision] Insert vs tenant filter.** The boundary test requires `.eq('tenant_id'` after every `.from('wh_`. An insert has no filter, so for `.insert(` the test now requires `tenant_id: t,` in the row instead. The plan's grep "each `from('wh_inbox_items')` followed by `.eq('tenant_id'`" holds for every statement except that one insert.
4. **Query string read from `window.location`** in `invoices/new` and `invoices/[id]` instead of `useSearchParams`. This avoids the Suspense boundary requirement. The behaviour is the same.
5. **The kind picker** is offered on `new` and `awaiting_stage` items, as the plan lists. An invoice awaiting confirmation can be rejected, and then re-sent if it was misclassified.
6. **Not done here:** the manual browser smoke (it needs a signed-in admin, and passwords are never entered by the agent) and the 360 px / 1024 px header check. Both are listed for the human below.

## For the human to test (preview, signed in as an admin)
1. On a phone-width screen (about 360 px) and a laptop, check that the header shows the inbox-tray icon and does not overflow. On a wide screen the label „Входяща кутия“ appears.
2. Open the inbox and type: `от Балкан Фреш 60 кисели млека по 0,95` → Изпрати. Expect „Фактура / стокова разписка“ and a „Прегледай и потвърди“ button.
3. Click it. The invoice form should be prefilled: supplier Балкан Фреш (or the „Добави като нова фирма“ prompt), a line of 60 × 0,95, and an EMPTY invoice number. Pick the article, type a number, and press „Запази и заскладай“.
4. The invoice page should show „Дошла от Входяща кутия“, the green banner and the „Промени в цените“ section.
5. Go back to /inbox and open the same „Прегледай и потвърди“ link again (or the browser back button). The page must say the item is already confirmed and must not prefill.
6. Upload a photo of a real invoice and a PDF. Both should be recognised. On the confirmation page the original should be visible or openable.
7. Type `кетъринг за 40 души в събота`. Expect „Поръчка за събитие“, „Очаква следващ етап“ and the honest message. Try „Отхвърли“ on it.
8. Open Рецептурник. Recipes that use an article whose price changed in the last 14 days show an amber or red badge.
9. As a staff user (Служител), /inbox must redirect away, and there must be no inbox icon.

**Caution:** the shared database means step 3 creates a REAL receipt (status Чернова). Delete it afterwards if it was only a test. Deleting the receipt does not delete the inbox original.

## Known Stubs
None. The "Очаква следващ етап" messages are intentional stage-1 behaviour, stated honestly in the UI.

## Self-Check: PASSED
- All created files exist on disk.
- Commits 15cdab7, f979d3f, aea3d48 and 185309e are in `git log`.

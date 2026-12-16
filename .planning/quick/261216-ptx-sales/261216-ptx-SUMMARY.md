---
phase: quick-261216-ptx-sales
plan: 01
subsystem: warehouse / automation
tags: [inbox, sales, recipes, stock-issue, fefo, ai-classification]
requires: [0019 wh_inbox_items, 0016 recipes, 0006 wh_stock_issues, existing explode / allocateFefo / syncLowStockRequests]
provides: [wh_sales, wh_sale_lines, wh_create_sale_from_inbox, /inbox/[id]/sales, /api/warehouse/inbox/[id]/sales, /api/warehouse/inbox/[id]/sales/preview, soldFromInbox in planned-actual]
affects: [inbox list + composer, /warehouse/stock/issue, recipes/[id]/actual, loadState (issues carry saleId)]
tech-stack:
  added: []
  patterns: [same single classify call extended, server re-computes the proposal on confirm, DB-locked single confirmation, pure planner shared by preview and confirm]
key-files:
  created:
    - supabase/migrations/0020_warehouse_sales.sql
    - lib/warehouse/sales.ts
    - lib/warehouse/server/sales.ts
    - app/api/warehouse/inbox/[id]/sales/route.ts
    - app/api/warehouse/inbox/[id]/sales/preview/route.ts
    - app/(dashboard)/inbox/[id]/sales/page.tsx
    - components/inbox/SalesConfirm.tsx
    - components/inbox/SalesResultPanel.tsx
    - tests/warehouse-sales.test.mjs
    - tests/warehouse-sales-boundary.test.mjs
  modified:
    - lib/database.types.ts
    - lib/warehouse/inbox.ts
    - lib/warehouse/types.ts
    - lib/warehouse/extract/inbox-schema.ts
    - lib/warehouse/extract/classify.ts
    - lib/warehouse/extract/index.ts
    - lib/warehouse/server/inbox.ts
    - lib/warehouse/server/repo.ts
    - lib/warehouse/server/schemas.ts
    - app/api/warehouse/recipes/[id]/planned-actual/route.ts
    - app/(dashboard)/inbox/page.tsx
    - app/(dashboard)/warehouse/stock/issue/page.tsx
    - app/(dashboard)/warehouse/recipes/[id]/actual/page.tsx
    - components/inbox/InboxComposer.tsx
    - components/inbox/InboxList.tsx
    - tests/warehouse-inbox.test.mjs
    - tests/roles.test.mjs
decisions:
  - "Sales are read by the SAME classify call (one takeAi('extract')); the catalog sends ACTIVE recipes only"
  - "statusForKind('sales') → awaiting_confirmation; legacy awaiting_stage sales items are confirmable too"
  - "The confirm route re-computes the proposal on the server and passes the rows to ONE RPC — client quantities are never trusted"
  - "Sale lines snapshot recipe code/name/unit; the recipe's own lines are NOT frozen (a later recipe edit does not rewrite history, but the sale does not remember the old composition either)"
metrics:
  completed: 2026-12-16
  tasks: 3
  files: 27
---

# Quick 261216-ptx: Продажби → изписване по рецепта (automation stage 2) Summary

A sales input in the Входяща кутия is now taken all the way to a stock issue. It can be typed text („днес продадохме 40 таратора и 25 обяда“), or a photo or PDF of a Z-report or list. The same single AI call that classifies the input also reads the sold lines and names each one as one of the firm's recipes, or leaves it null. A human then reviews a proposed issue: every recipe is broken down (nested ones too) to stock articles at gross quantities with losses, allocated by batch with the earliest expiry first, and shortages show in red. Only „Потвърди и изпиши“ writes anything: one database transaction, once. The page then shows what was issued, what is now below its minimum, and the automatic purchase requests that the existing mechanism filed.

## What was built

**Task 1: schema and pure logic (commit `c538e52`)**
- Migration `0020_warehouse_sales.sql`, additive only:
  - `wh_sales`: date, warehouse, note, who, and `inbox_item_id`, unique when set;
  - `wh_sale_lines`: recipe id plus a snapshot of code/name/unit, the written name, and quantity > 0;
  - nullable `sale_id` on `wh_stock_issues` and on `wh_inbox_items` (unique when set), both added with `add column if not exists`;
  - `wh_create_sale_from_inbox(p_tenant_id, p_item_id, p_sale, p_lines, p_issues, p_user_id, p_user_name)`. It locks the inbox row with `for update`. It requires kind sales and status awaiting_confirmation or awaiting_stage. It checks that the warehouse, every recipe and every article belong to the tenant. Then it inserts the sale, its lines and the issues (reason Продажба, `sale_id`) and marks the item confirmed;
  - RLS is on with no policies. Anon and authenticated are revoked. The function is SECURITY INVOKER and only service_role may execute it.
- `lib/warehouse/sales.ts` (pure):
  - `matchRecipe`: first the AI's `ourRecipe` (code or name, even when the model echoes the whole „КОД — Име (единица)“ catalog line), then the written code, then the exact name, then a conservative fuzzy match. Ties go to the single active recipe; otherwise null.
  - `salesRequirements`: `explode` for each line, summed. Cycles and missing recipes become errors for that line only.
  - `planSalesIssue`: `computeBatches` in the chosen warehouse, then `allocateFefo` without expired stock. A shortfall becomes one row with batch ''. Values are rounded to 3 decimals; anything that rounds to 0 is dropped with an info note.
  - `salesWarnings`: draft or inactive recipes (nested ones too, each named once), a missing recipe, a missing quantity.
  - `belowMinimum`: the same rule `lowStockCandidates` uses.
  - `saleNote`.
- `inbox-schema.ts`: `SalesExtractionSchema` (every field required but nullable) and `normaliseSalesExtraction`. `normaliseClassification` keeps `sales` only for kind sales.
- `inbox.ts`: `statusForKind('sales')` is now `'awaiting_confirmation'`. Also added `isConfirmableSales` and `SALES_NO_LINES_WARNING`, and the legacy message was reworded.
- `types.ts`: `StockIssue` gains optional `saleId` and `saleInboxItemId`.

**Task 2: AI, server and API (commit `f204137`)**
- `classify.ts`:
  - a sales block in the instructions, with the „40 таратора“ example;
  - `recipesSegment()` lists the active recipes as „КОД — Име (единица)“, up to 400;
  - it is still ONE call, with the same model, `reasoningEffort: 'low'`, 6000 tokens and 1 retry. `extractDocument` (invoices) is unchanged.
- `server/inbox.ts`:
  - the catalog also loads `wh_recipes` (active only);
  - items expose `sales` and `saleId`;
  - the D-C split: `extracted` is set only for invoices without a sales shape, and `sales` only for kind sales with `type:'sales'`;
  - sales are stored as `{ type: 'sales', ...sales }`.
- `server/sales.ts` (server-only; every `.from('wh_…')` filters `tenant_id`):
  - `loadSalesContext`, `previewSale` (read only), `confirmSale`, `saleResult` and `soldQuantity`;
  - `confirmSale` re-computes the proposal and calls the RPC. It maps `wh_inbox_state` to 409, `wh_inbox_not_found` to 404 and `wh_sale_ref` to 422.
- `repo.loadState` also reads `wh_sales (id, inbox_item_id)`, and its issues carry `saleId` / `saleInboxItemId`.
- `schemas.SaleDraftBody` accepts only `{ date, warehouseId, lines: [{ recipeId, quantity, writtenName }] }`.
- Routes. Each handler checks for admin in its first statement:
  - `GET/POST /api/warehouse/inbox/[id]/sales`. POST then runs `syncLowStockRequests()`, exactly like POST /api/warehouse/issues, and returns `{ saleId, filed, result }` with 201;
  - `POST …/sales/preview`, which writes nothing;
  - planned-actual returns `soldFromInbox`, or `null` if it cannot be read.
- `app/api/warehouse/inbox/[id]/route.ts` needed **no edit**. Its re-extract path tests `!cur.extracted`, and a sales-shaped json now maps to `extracted = null`.

**Task 3: UI (commit `3fde8dc`)**
- `/inbox/[id]/sales`:
  - header and eyebrow as planned, the original in a collapsible block (text, or a link to the file), and the AI's warnings in amber;
  - a confirmed item shows `SalesResultPanel`; a rejected one shows a notice;
  - an open item shows `SalesConfirm`: the date (from the AI, else today), a warehouse with „Изписване“ (none → red message), and per line „Както е написано“, a recipe select (status suffix, an AI/по име/по код hint), quantity with a decimal comma, Премахни, and „+ Добави ред“;
  - a 400 ms debounced preview shows: article, gross need, available, remaining, FEFO batches, red shortage rows with „Недостиг X — ще остане отрицателна наличност“, amber expired-skipped notes, and the non-stock components as info;
  - „Потвърди и изпиши“ is disabled while anything is missing, loading or blocking. On a shortage it asks with window.confirm. A 409 shows the server text and reloads into the result view.
- `SalesResultPanel`:
  - the green banner, the sold lines, and what was issued per article and batch (with expiry);
  - „Под минимума след изписването“, with sellable / minimum and the request state („Създадена автоматична заявка“ / „Вече има отворена заявка“ / „Няма заявка“), the `filed` sentence, and links to Заявки, the issues and the inbox.
- Inbox list and composer card:
  - sales items that are awaiting_confirmation (or legacy awaiting_stage) get „Прегледай и изпиши“;
  - confirmed sales get „Виж изписването →“;
  - the kind picker is also offered on open sales items, so a wrong classification can be corrected;
  - invoice, event_order, recipe and other_document behaviour is unchanged.
- `/warehouse/stock/issue`: recent issues made by a sale get „Изписано по продажба от Входяща кутия →“, linking to `/inbox/<id>/sales`.
- `recipes/[id]/actual`: when the answer has `soldFromInbox.quantity > 0`, it shows „По продажби от Входяща кутия в периода: N порции (k продажби) — Използвай“. The button fills in the quantity and re-runs the report.
- The `/inbox` page description now says that sales go all the way too. The old text claimed that only invoices did, which was no longer true.

## Database: 0020 was applied

- **Before:** the last rows of `schema_migrations` were 0019, 0018 and 0017. Counts: 27 issues, 5 inbox items, 19 migrations, 20 receipts.
- **Probe**, entirely inside `BEGIN … ROLLBACK` on the default tenant, with the real migration SQL executed first:

  | Action | Result |
  |---|---|
  | sales item (awaiting_confirmation) + RPC with 1 line, 2 issue rows | returns an id; item `confirmed` with a matching `sale_id`, decided_by_name/at set; 2 issues, both reason Продажба with `sale_id`; 1 sale line; `wh_sales.inbox_item_id` linked |
  | second confirmation of the same item | `P0001 wh_inbox_state: вече е обработен` |
  | the same item with a random other tenant | `P0002 wh_inbox_not_found` |
  | random article id | `P0001 wh_sale_ref: артикул` |
  | random recipe id | `P0001 wh_sale_ref: рецепта` |
  | random warehouse | `P0001 wh_sale_ref: склад` |
  | no lines | `P0001 wh_sale_ref: няма редове` |
  | legacy sales item in awaiting_stage | confirms |
  | invoice-kind item | `P0001 wh_inbox_state` |
  | a second wh_sales row for the same inbox item | `23505 wh_sales_inbox_item_key` |

  After the ROLLBACK the counts were **identical** (27 / 5 / 19 / 20), and `to_regclass('public.wh_sales')` was null.
- **Applied** in ONE transaction, together with `('0020','warehouse_sales',[sql])`. The script reported `APPLIED 0020`. Counts afterwards: issues 27, inbox 5, migrations 20.
- **Read-only check afterwards:**
  - exactly one 0020 row, and the function exists (not SECURITY DEFINER);
  - RLS is on for `wh_sales` and `wh_sale_lines`;
  - `sale_id` is nullable on `wh_stock_issues` and `wh_inbox_items`;
  - 0 sales and 0 sale lines.
- **Types:** `npm run db:types` gave +158 lines and 0 removed.

## Live AI probe (local, no database writes)

Catalog: active recipes „T1 — Тест-Таратор (порция)“ and „T2 — Тест-Обяд (порция)“.

| Input | Runs | Result |
|---|---|---|
| „днес продадохме 40 таратора и 25 обяда“ | 3 | 3/3 `sales`, high confidence, date null; lines таратора 40 порция → T1, обяда 25 порция → T2. All 3 matched (`how: ai`). In run 3 the model echoed the catalog line „T1 — Тест-Таратор“, which `matchRecipe` still resolves. 1.3–2.8 s. |
| „Z-отчет 15.12.2026: Таратор 12 бр., Обяд 8 бр., Кафе 30 бр. Общо 412,50 лв.“ | 1 | `sales`, date 2026-12-15; Таратор 12 → T1, Обяд 8 → T2, Кафе 30 → ourRecipe null (not invented). The money total was NOT used as a quantity; the model warned about it. |
| „от Балкан Фреш 60 кисели млека по 0,95“ (negative case) | 2 | 2/2 `invoice`, `sales = null`; Балкан Фреш ООД, 60 × 0,95. Stage-1 behaviour is unchanged. |

**Read-only check on the demo firm's real data** (no writes): `loadRecipeGraph` + `loadState` + the pure planner were run for 40 × Тест-Таратор in СК-001. The result was a draft warning, Кисело мляко need 53.333 / available 110 / remains 56.667, Олио 0.04 from batch О-2610, 2 issue rows and 1 non-stock resource. **All three demo recipes are „Чернова“.** That means the AI's recipe list is EMPTY for this firm, because only active recipes are sent. Matching then relies on the deterministic matcher, which resolves „таратора“ → „Тест-Таратор“ and „обяда“ → „Тест-Обяд“ as `по име`, and every proposal shows the amber draft warning.

## Verification

- **Tests:** 469 run, 469 pass, 0 fail, 0 skipped. The baseline was 450, so 19 are new:
  - 11 in `warehouse-sales.test.mjs`;
  - 4 in `warehouse-sales-boundary.test.mjs`;
  - 3 more in `warehouse-inbox.test.mjs`;
  - 1 roles test.

  Changed existing expectations:
  1. **On purpose (D-B):** `statusForKind('sales')` is now `awaiting_confirmation`.
  2. **Forced by the schema:** the existing `InboxClassificationSchema.safeParse(...)` fixtures now include `sales: null`. The field is required-but-nullable (OpenAI strict), so a valid model output always carries it. The assertion itself (valid accepted, bogus kind rejected) is unchanged.
- `tests/llm-boundary.test.mjs` passes, and its allow-list was not edited.
- Every `.from('wh_` in `lib/warehouse/server/sales.ts` is followed by `.eq('tenant_id'`; the boundary test asserts this.
- `lib/warehouse/sales.ts` calls `explode(` and `allocateFefo(` and has no scaling, loss or FEFO maths of its own.
- **`npx tsc --noEmit`:** 0 errors.
- **`npx next build`:** exit 0. The route list includes `/inbox/[id]/sales`, `/api/warehouse/inbox/[id]/sales` and `/api/warehouse/inbox/[id]/sales/preview`.
- **Cognexa/ folder:** for tsc and the build it was moved into the scratchpad and moved straight back each time. It had 33 629 entries before and after every move, and it was never deleted.
- `git diff a5cecb4 -- supabase/migrations` shows only `0020_warehouse_sales.sql`.

## Deviations from Plan

1. **[Rule 1 - Bug] Plural matching.** The plan's fuzzy rule (`nameSimilarity` ≥ 0.6) compares whole words, so „таратори“ never matches „Таратор“ (score 0). `matchRecipe` therefore also uses a stem-aware Dice score: two words count as the same when they share a prefix of at least 4 letters and differ by at most 3 letters at the end. The threshold is the same and ambiguity is still null. This is what makes the demo firm's draft-only recipes match. Commit c538e52.
2. **[Rule 1 - Bug] The AI echoes catalog lines.** In one of the three live runs, `ourRecipe` came back as „T1 — Тест-Таратор“, not „T1“. `matchRecipe` also tries the parts around „—“ and without „(единица)“. Covered by a test.
3. **[Rule 1 - Test precision] The docblock tripped its own grep.** The pure module's docblock said „no server-only“, and the boundary test forbids that string. I reworded the docblock; the grep was not weakened.
4. **HTTP status for `wh_sale_ref`:** it comes back as **422** (the codebase maps `WarehouseError('INVALID')` to 422 everywhere), not the 400 the plan mentions. Bad request bodies still get 400 from `parseJson`.
5. **Kind picker on open sales items:** added so that a misclassified sales item can be re-labelled the same way as before, now that sales no longer sit in `awaiting_stage`.
6. **Copy fix:** the `/inbox` page description is not in the plan's file list, but it was updated because it claimed that only invoices go all the way.
7. **Blocking when nothing is a stock article:** a draft whose recipes contain no stock articles is blocked („Рецептите нямат складови артикули — няма какво да се изпише.“). Otherwise it would create an empty sale.
8. **Not done here:** the browser smoke test. It needs a signed-in admin, and the agent never enters passwords. It is listed below.

## For the human to test (preview, signed in as an admin)

**Caution:** preview and production share ONE database. Pressing „Потвърди и изпиши“ in step 4 writes REAL stock issues into the demo firm. If it was only a test, delete them afterwards: open Склад → Изписване, find the rows marked „Изписано по продажба от Входяща кутия →“, and press „Отмени“ on each one. The sale record itself stays (only the stock comes back).

1. Open **Входяща кутия**. Type `днес продадохме 40 таратора и 25 обяда` and press **Изпрати**. Expect the kind „Продажби“, the status „Чака потвърждение“ and the button **„Прегледай и изпиши“**.
2. Click it. You should see:
   - two lines: „таратора“ → Тест-Таратор with quantity 40, and „обяда“ → Тест-Обяд with quantity 25;
   - today's date and a warehouse;
   - an amber warning that the recipes are drafts („чернова“).
3. Look at **„Предложено изписване“**:
   - articles such as Кисело мляко with gross quantities, what is in stock, what will remain, and batches with their dates;
   - change 40 to 4000: a red row „Недостиг … — ще остане отрицателна наличност“ should appear;
   - set it back to 40.
4. Press **„Потвърди и изпиши“**. If there is a shortage, the browser asks you first. Expect the green banner „Изписано по продажба — N реда …“, the issued articles per batch, and „Под минимума след изписването“, with the request state for each.
5. Go back in the browser and press „Потвърди и изпиши“ again, or open the page from another tab and confirm there. Expect the refusal „Тази продажба вече е изписана или отхвърлена.“, after which the page shows the result panel. **No second issue may appear.**
6. In the inbox list the item now shows **„Виж изписването →“**. It opens the same panel.
7. Open **Склад → Изписване**. Under „Последни изписвания“ the new rows show „Изписано по продажба от Входяща кутия →“, and the link leads back to the panel.
8. Open **Рецептурник → Тест-Таратор → Нормативно срещу действително**. Choose a period that contains today and press Сравни. Under the quantity you should see „По продажби от Входяща кутия в периода: 40 порция (1 продажба) — Използвай“. Clicking it fills in 40 and compares again.
9. Negative case: type `от Балкан Фреш 60 кисели млека по 0,95`. It must still be „Фактура“ with „Прегледай и потвърди“, exactly as before.
10. As a staff user (Служител), `/inbox/<id>/sales` must redirect away.
11. Clean-up, if it was only a test: cancel the sale's issues on Склад → Изписване, as described in the caution above.

## Known limits / stubs

- **Recipe versions are not frozen on sale lines.** Each line stores the recipe's code, name and unit at the time of the sale, but not its composition. The issues themselves are what was actually taken from stock, so stock history stays correct either way.
- **Event orders and banquets are stage 3.** Their behaviour was not touched.
- `soldQuantity` reads at most 5 000 sale lines per recipe, which is fine at this scale.
- No stubs block the goal.

## Self-Check: PASSED
- Created files exist: 0020, `lib/warehouse/sales.ts`, `lib/warehouse/server/sales.ts`, both routes, the page, both components, and both test files.
- Commits c538e52, f204137 and 3fde8dc are in `git log`.

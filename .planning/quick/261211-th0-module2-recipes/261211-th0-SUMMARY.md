---
phase: quick-261211-th0-module2-recipes
plan: 01
subsystem: warehouse / recipes (Module 2, stage 1)
tags: [recipes, costing, nesting, cycle-guard, migration-0016, admin-only]
requires: [wh_articles, wh_receipts, wh_receipt_lines, wh_counterparties, tenants, touch_updated_at]
provides: [wh_recipes, wh_recipe_lines, wh_recipe_lines_guard, wh_save_recipe, lib/warehouse/recipes, /warehouse/recipes, /api/warehouse/recipes]
affects: [lib/auth/roles.ts SKLAD_ADMIN_SECTIONS, components/warehouse/sections.ts nav, lib/warehouse/server/repo.ts exports]
tech-stack:
  added: []
  patterns: [pure-functions-shared-by-browser-and-node-test, header+lines-in-one-RPC, DB-trigger-as-backstop]
key-files:
  created:
    - lib/warehouse/recipes/{types,cycle,scale,explode,prices,cost,index}.ts
    - tests/warehouse-recipes.test.mjs
    - tests/warehouse-recipes-boundary.test.mjs
    - supabase/migrations/0016_warehouse_recipes.sql
    - lib/warehouse/server/recipes.ts
    - app/api/warehouse/recipes/route.ts
    - app/api/warehouse/recipes/[id]/route.ts
    - app/(dashboard)/warehouse/recipes/page.tsx
    - app/(dashboard)/warehouse/recipes/[id]/page.tsx
    - components/warehouse/recipes/{RecipeLinesEditor,CostingView,ExplosionView,RecipeHeaderFields}.tsx
  modified:
    - lib/database.types.ts
    - lib/warehouse/server/repo.ts
    - lib/warehouse/server/schemas.ts
    - lib/auth/roles.ts
    - components/warehouse/sections.ts
    - tests/roles.test.mjs
    - tests/warehouse-redact.test.mjs
decisions:
  - "No calculation is stored in stage 1 — costing is computed live each time, so AC4 (an edit must not change historical calculations) holds trivially; versions/snapshots are stage 3"
  - "Last delivery price counts EVERY receiving document regardless of its status (Чернова/Осчетоводена/Платена) — the same rule stock already uses"
  - "Missing price = null and „липсва цена“; the total sums known lines only and is marked incomplete — never an average or estimate"
  - "Repo reads are paged (1000 rows per page) and load the tenant's receipts/suppliers whole instead of .in(ids) — avoids PostgREST's row cap and over-long URLs"
metrics:
  duration: ~35min
  completed: 2026-12-11
  tasks: 3
  files: 26
---

# Quick 261211-th0 Plan 01: Module 2 stage 1 — recipes and costing Summary

A recipe book on top of the existing warehouse: composite structures with six component types, unlimited nesting, cycle refusal (in the UI, in the server and in a database trigger), live costing at the last delivery price that shows missing prices honestly, scaling, and an explosion down to the stock materials. Admin only. Saving a recipe never moves stock.

## What was built

**Task 1 — pure logic (`lib/warehouse/recipes/`, commit `699dbef`)**
- `findCyclePath` / `cycleMessage` / `allowedChildRecipes`: the message reads e.g. „Циклично влагане: Торта (R-01) → Крем (R-02) → Торта (R-01). Структура не може да съдържа себе си — нито пряко, нито чрез друга структура.“ The picker list hides every structure that would make a cycle.
- `scaleFactor`, `round6`, `formatQty6` (bg-BG, up to 6 decimals).
- `explode`: aggregated primary stock materials across all levels, plus labour/machine/service/extra as „Други ресурси“. No depth limit (50-level test).
- `lastDeliveryPrices`: latest by document date → receipt creation time → line number. `vatIncluded: false` always.
- `costRecipe`: per line, per sub-structure subtotal, total, per unit, `complete`, `missingArticleIds`. Non-stock lines use only their own rate.
- 14 unit tests in `tests/warehouse-recipes.test.mjs`.

**Task 2 — schema, repo, API, access (commit `4a2404e`)**
- Migration `0016_warehouse_recipes.sql` (additive only): `wh_recipes`, `wh_recipe_lines` (shape check per kind, quantity > 0, no self-reference), the BEFORE trigger `wh_recipe_lines_guard` (per-tenant advisory lock, same-tenant checks on the recipe, article and child, and a `with recursive` reachability check that raises `wh_recipe_cycle`), the `wh_save_recipe` RPC (header and lines in one transaction), RLS on with no grants to anon/authenticated. Nothing in it touches `wh_stock_issues`.
- `lib/warehouse/server/recipes.ts`: `loadRecipeGraph`, `loadDeliveryPrices`, `saveRecipe` (returns NOT_FOUND / INVALID / CONFLICT with the cycle path), `deleteRecipe` (refused with the parents' names while the structure is still nested somewhere). Every `.from('wh_…')` filters `tenant_id`, and a test enforces it.
- `RecipeBody` zod schema, and the routes `GET/POST /api/warehouse/recipes` and `GET/PUT/DELETE /api/warehouse/recipes/[id]`. Each handler returns 403 to anyone who isn't an admin, on top of the middleware check.
- `'recipes'` was added to `SKLAD_ADMIN_SECTIONS`, so staff are redirected away from the pages. The nav entry „Рецептурник“ is admin only.
- Tests: a new roles test (staff are refused on the pages and every API method, and get no nav link) and `tests/warehouse-recipes-boundary.test.mjs` (0016 is additive and enables RLS on both tables, no `wh_stock_issues` anywhere in the recipe code, every query filters by tenant).

**Task 3 — UI (commit `ea57ac1`)**
- `/warehouse/recipes`: search, status filter, cards (code, name, category, status badge, „Добив“, number of components, „Вложена в N структури“), and an inline „+ Нова структура“ form that opens the editor.
- `/warehouse/recipes/[id]`: 01 Данни · 02 Компоненти (add by type, a cycle-safe sub-structure picker, ▲/▼, Премахни, decimal comma accepted) · 03 Мащабиране (shows the coefficient) · 04 Калкулация (computed live from the unsaved state; last delivery shown as date · № · supplier · quantity × unit price · без ДДС; red „липсва цена“; amber „Непълна калкулация…“ notice; sub-structures expand) · 05 Разгъване („Само справка — не изписва нищо от склада.“). There is a sticky save bar with „Има незаписани промени“, and deleting asks for confirmation first.

## Decisions flagged in the plan

- **No historical calculations yet (AC4):** stage 1 stores no calculations at all. Costing is recomputed every time the page opens, so there is no stored history for an edit to change. Versions and snapshots are stage 3; nothing claims they exist.
- **Last price counts every receipt, regardless of status:** drafts, posted and paid invoices all count, which is the same rule stock already uses. If a draft invoice has the newest date, its price is the one shown.

## Database: 0016 was applied

- Before applying: `supabase_migrations.schema_migrations` held `0015 / warehouse_update_receipt` with a one-element `statements` array, and no 0016 objects existed.
- Applied in ONE transaction together with the row `('0016', 'warehouse_recipes', [sql])`. Result: `APPLIED 0016`.
- Probe, run entirely inside `BEGIN … ROLLBACK` on the default tenant:
  - B inside A → OK
  - A inside B → refused: `P0001 wh_recipe_cycle: циклично влагане` (the trigger works)
  - a direct insert of A→A → refused by the trigger first (`wh_recipe_cycle`); the `not_self` check would also refuse it
  - a duplicate code, different case → `23505 wh_recipes_tenant_code_key`, which the app shows as „Този код вече съществува.“
  - a service line without a rate → `23514 wh_recipe_lines_shape`
  - an article from another tenant → `23503 article not found for this tenant`
  - an own-tenant article line plus a labour line → OK
  - updating with the wrong tenant → `P0002`
  - **After ROLLBACK, probe rows left: 0.** No live data was created or changed.
- Types were regenerated with `npm run db:types`. There was no `__InternalSupabase` block to remove. The file now includes `wh_recipes`, `wh_recipe_lines` and `Functions.wh_save_recipe`.

## Verification

- Tests: `node --import ./tests/ts-resolve.mjs --experimental-strip-types --test tests/*.test.mjs` gives **370 tests, 370 pass, 0 fail, 0 skipped**. That is 15 new tests: 14 for the recipe logic, 1 for roles, and 3 boundary tests, with one older test updated.
- `npx tsc --noEmit`: no errors outside the stale `Cognexa/` folder.
- `npx next build`: **fails in the normal tree, but only because of type errors inside the stale untracked `Cognexa/` folder** (`Cognexa/app/(dashboard)/chat/page.tsx`, `Cognexa/middleware.ts`, `Cognexa/app/api/auth/login/route.ts`). None of those errors are in our code. To prove our code builds, the folder was moved aside for one build and immediately moved back (14 entries before and after, not deleted). That build **succeeded (exit 0)** and lists `/warehouse/recipes`, `/warehouse/recipes/[id]`, `/api/warehouse/recipes` and `/api/warehouse/recipes/[id]`.
- `git diff origin/master --stat -- supabase/migrations` shows only `0016_warehouse_recipes.sql`. The grep for drop/rename/alter column/wh_stock_issues in 0016 finds nothing. (The local `master` ref is stale, so the comparison uses `origin/master`.)
- `.env.zip`, `Cognexa/`, `.claude/` and the `.url` file are still untracked and were not committed. The branch is `claude/koneksa-memories-rrh6zz` and nothing was pushed.

## Deviations from Plan

1. **[Rule 1 - Bug] Existing test `tests/warehouse-redact.test.mjs`** asserted that there are exactly 3 admin-only nav sections. Adding „Рецептурник“ makes it 4, so the test now expects +4 and also checks that staff don't see `recipes`. Commit `4a2404e`.
2. **[Rule 2 - Correctness] Paged reads in the recipe repo.** PostgREST caps a response at 1000 rows by default, and a firm with more receipt lines would silently get wrong "last prices". Reads now page through `.range()`. Receipts and suppliers are loaded whole for the tenant (paged) instead of `.in(receiptIds)`, which could produce an over-long URL. Tenant filtering is unchanged.
3. **[Rule 3] One extra component file**, `components/warehouse/recipes/RecipeHeaderFields.tsx`. It holds the header form, decimal-comma parsing and the status badge colours shared by the list and the editor, so the form isn't duplicated.
4. `RecipeCycleError` declares its `path` field explicitly instead of using a constructor parameter property, because `--experimental-strip-types` cannot strip parameter properties.
5. The cycle test from the plan's first bullet is asserted from both sides: editing B gives `['B','A','B']`, editing A gives `['A','B','A']`. Both follow the rule that the path starts and ends at the structure being edited.

## Known Stubs

None. Every screen reads real data from the API, and the empty-state texts are real UI.

## Left open

- **Manual smoke test in the browser was not done.** This environment has no admin access code, and the test and live sites share one database. The pure logic, the API's type safety and the database behaviour are all covered by tests and the rollback probe, but the screens have not been clicked through. That should happen on the preview.
- `next build` in the real working tree keeps failing until the stale `Cognexa/` folder is removed or excluded from `tsconfig`. That is the owner's decision (LD-9), so I didn't change it.
- Not pushed. The orchestrator pushes after review.

## Как да го пробваш на тестовия линк (за собственика)

Влез като администратор → Склад → „Рецептурник“. Натисни „+ Нова структура“, напиши код (напр. Т-КРЕМ), име „Тест крем“, мярка „кг“, добив 1 → „Създай“. Добави компонент „Складов артикул“ (напр. мляко) и „Трудов ресурс“ (Сладкар, ч, 15 €). Запази. После направи „Тест торта“ и добави „Вложена структура“ → „Тест крем“. Отвори пак крема и опитай да добавиш тортата — няма да я има в списъка (така няма как да стане кръг). Виж „Калкулация“: при артикул без доставка пише червено „липсва цена“ и сумата е отбелязана като непълна. Смени „Желано количество“ на двойно — всичко се удвоява. Накрая изтрий двете тестови структури (базата е обща с живия сайт). Служителят не вижда „Рецептурник“ изобщо.

## Self-Check: PASSED

- Files: all created files exist (verified by the build route list and git).
- Commits: `699dbef`, `4a2404e`, `ea57ac1` present on `claude/koneksa-memories-rrh6zz`.

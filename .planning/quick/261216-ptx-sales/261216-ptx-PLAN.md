---
phase: quick-261216-ptx-sales
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  # Task 1 — schema + pure logic + tests
  - supabase/migrations/0020_warehouse_sales.sql
  - lib/database.types.ts
  - lib/warehouse/sales.ts
  - lib/warehouse/inbox.ts
  - lib/warehouse/extract/inbox-schema.ts
  - lib/warehouse/types.ts
  - tests/warehouse-sales.test.mjs
  - tests/warehouse-sales-boundary.test.mjs
  - tests/warehouse-inbox.test.mjs
  # Task 2 — AI + server + API
  - lib/warehouse/extract/classify.ts
  - lib/warehouse/server/inbox.ts
  - lib/warehouse/server/sales.ts
  - lib/warehouse/server/repo.ts
  - lib/warehouse/server/schemas.ts
  - app/api/warehouse/inbox/route.ts
  - app/api/warehouse/inbox/[id]/route.ts
  - app/api/warehouse/inbox/[id]/sales/route.ts
  - app/api/warehouse/inbox/[id]/sales/preview/route.ts
  - app/api/warehouse/recipes/[id]/planned-actual/route.ts
  - tests/roles.test.mjs
  # Task 3 — UI
  - app/(dashboard)/inbox/[id]/sales/page.tsx
  - components/inbox/SalesConfirm.tsx
  - components/inbox/SalesResultPanel.tsx
  - components/inbox/InboxComposer.tsx
  - components/inbox/InboxList.tsx
  - app/(dashboard)/warehouse/stock/issue/page.tsx
  - app/(dashboard)/warehouse/recipes/[id]/actual/page.tsx
autonomous: true
requirements: [SALES-01, SALES-02, SALES-03, SALES-04, SALES-05, SALES-06]

must_haves:
  truths:
    - "Typed „днес продадохме 40 таратора и 25 обяда“ (or a photo/PDF of a Z-report) in /inbox is classified Продажби in ONE AI call that also returns lines {name as written, ourRecipe (exact code/name from the firm's ACTIVE recipes or null), quantity, unit}; unknown values are null with a Bulgarian warning, never invented; the item is „Чака потвърждение“ with „Прегледай и изпиши“"
    - "/inbox/<id>/sales shows per sold line a recipe picker (prefilled from ourRecipe, else the deterministic matcher, human can change) and a quantity, a date (default today) and a warehouse; below it the PROPOSED issue: all recipes exploded (nested included) to stock articles at GROSS quantities with losses, summed per article, with current stock in that warehouse, what remains, red shortage rows (negative allowed, clearly shown), amber warnings for draft/inactive recipes, and non-stock components listed as info only"
    - "Nothing leaves stock until „Потвърди и изпиши“; the server re-computes the proposal itself (never trusts client quantities) and one RPC (wh_create_sale_from_inbox) locks the inbox row, inserts the sale + its lines + the FEFO-allocated issues (reason Продажба) and marks the item confirmed in ONE transaction; a second confirm returns 409"
    - "After confirming, a result panel lists what was issued (per article and batch), articles now below minimum, and whether an automatic purchase request was filed or one is already open (existing syncLowStockRequests); re-opening the page later shows the same panel"
    - "Each such issue on /warehouse/stock/issue shows „Изписано по продажба от Входяща кутия →“ linking to /inbox/<id>/sales; the inbox list links a confirmed sales item to its result; the planned-vs-actual page offers „По продажби от Входяща кутия в периода: N“ to fill the produced/sold quantity"
    - "Staff (guest) cannot reach /inbox/<id>/sales or /api/warehouse/inbox/<id>/sales*; every query filters tenant_id; migration 0020 is additive only"
    - "All 450 existing tests stay green (one stage-1 expectation intentionally updated: sales → awaiting_confirmation); new pure modules have node --test coverage; tsc + next build pass"
  artifacts:
    - path: "supabase/migrations/0020_warehouse_sales.sql"
      provides: "wh_sales, wh_sale_lines, wh_stock_issues.sale_id, wh_inbox_items.sale_id, wh_create_sale_from_inbox RPC (additive only)"
      contains: "create table public.wh_sales"
    - path: "lib/warehouse/sales.ts"
      provides: "matchRecipe, salesRequirements, planSalesIssue, salesWarnings, belowMinimum — pure"
    - path: "lib/warehouse/server/sales.ts"
      provides: "loadSalesContext, previewSale, confirmSale, saleResult, soldQuantity — server-only, tenant-filtered"
    - path: "app/(dashboard)/inbox/[id]/sales/page.tsx"
      provides: "Продажби — преглед и изписване"
  key_links:
    - from: "lib/warehouse/sales.ts"
      to: "explode / allocateFefo"
      via: "reuses lib/warehouse/recipes explode (gross + losses, nested) and lib/warehouse/stock allocateFefo — no duplicated math"
      pattern: "explode\\(|allocateFefo\\("
    - from: "lib/warehouse/server/sales.ts"
      to: "wh_create_sale_from_inbox"
      via: "db().rpc after server-side re-computation"
      pattern: "wh_create_sale_from_inbox"
    - from: "app/api/warehouse/inbox/[id]/sales/route.ts"
      to: "syncLowStockRequests"
      via: "called after a successful confirm, exactly like POST /api/warehouse/issues"
      pattern: "syncLowStockRequests"
    - from: "components/inbox/SalesConfirm.tsx"
      to: "/api/warehouse/inbox/[id]/sales/preview"
      via: "debounced POST on every edit"
      pattern: "sales/preview"
---

<objective>
Automation, stage 2: „Продажби → изписване по рецепта“, starting from the Входяща кутия.
A sales input (typed text, photo/PDF of a POS/Z-report or list) is read by the SAME single classify
call into sold lines matched to the firm's recipes; a human reviews a proposed stock issue (recipes
exploded to stock articles at gross quantities with losses, FEFO by batch, shortages shown) and only
„Потвърди и изпиши“ writes it — atomically, once — then sees what is now below minimum and which
automatic purchase requests the existing mechanism filed.

NOT in scope (stage 3): event orders / banquets. Do not touch event_order behaviour.

Purpose: the owner stops translating "40 таратора" into grams of кисело мляко by hand; stock follows
sales with one confirmation.
Output: migration 0020 + RPC, pure lib/warehouse/sales.ts + tests, extended classify, sales API,
/inbox/[id]/sales confirmation page + result panel, traceability links, PvA sold-quantity hint.
</objective>

<execution_context>
@$HOME/.claude/get-shit-done/workflows/execute-plan.md
@$HOME/.claude/get-shit-done/templates/summary.md
</execution_context>

<context>
@./CLAUDE.md
@COGNEXA-HANDOFF.md
@.planning/quick/261215-wug-inbox/261215-wug-PLAN.md      (structure precedent)
@.planning/quick/261215-wug-inbox/261215-wug-SUMMARY.md   (how 0019 was probed/applied; deviations — e.g. .txt/.csv sent as text)
@supabase/migrations/0019_warehouse_inbox.sql             (header, security block, wh_create_receipt_from_inbox — MIRROR it)
@supabase/migrations/0006_warehouse.sql                   (wh_stock_issues; wh_stock view)
@lib/warehouse/inbox.ts
@lib/warehouse/extract/inbox-schema.ts
@lib/warehouse/extract/classify.ts
@lib/warehouse/extract/index.ts                           (InboxCatalog, catalogSegment)
@lib/warehouse/server/inbox.ts                            (COLUMNS, row mapping, inboxCatalog, setInboxKind)
@lib/warehouse/server/repo.ts                             (loadState, createIssues, syncLowStockRequests, getTenantId, db, fail, WarehouseError)
@lib/warehouse/server/recipes.ts                          (loadRecipeGraph)
@lib/warehouse/server/recipe-actuals.ts
@lib/warehouse/stock.ts
@lib/warehouse/requests.ts
@lib/warehouse/recipes/explode.ts
@lib/warehouse/match.ts
@app/(dashboard)/warehouse/stock/issue/page.tsx           (existing issue flow — FEFO, shortfall → batch '' row, reason Продажба excludes expired)
@app/api/warehouse/issues/route.ts
@app/api/warehouse/recipes/[id]/planned-actual/route.ts
@components/inbox/InboxList.tsx
@components/inbox/InboxComposer.tsx
@tests/warehouse-inbox-boundary.test.mjs                  (boundary test style to mirror)

<interfaces>
Existing, use directly (verified in the codebase):

lib/warehouse/recipes (index re-exports; pure, folder-internal imports only):
  explode(graph: RecipeGraph, recipeId, desiredQty) => Explosion
    // materials at GROSS incl. losses (grossQuantity), recurses into nested recipes, scaleFactor(outputQty, qty)
    // throws RecipeCycleError / Error('Липсва вложена структура')
  Explosion = { materials: {articleId, quantity}[]; resources: {kind: NonStockKind, name, unit, rate, quantity}[] }
  Recipe = { id, code, name, category, description, unit, outputQty, status: 'Активна'|'Чернова'|'Неактивна' }
  RecipeGraph = { recipes: Record<id, Recipe>; lines: Record<id, RecipeLine[]> }
  round6(x), KIND_LABELS (component kinds), RecipeCycleError

lib/warehouse/stock.ts:
  computeBatches(invoices: Invoice[], issues: StockIssue[], warehouseId?: string): Batch[]   // derived stock
  allocateFefo(batches: Batch[], quantity, { includeExpired?, today? }) => { allocations: {batch, expiryDate, quantity}[]; shortfall }
    // skips expired unless includeExpired; earliest expiry first; rounds to 3 decimals
  stockByArticle(batches, today) => Map<articleId, ArticleStock>  // .available, .expired …
  expiryState(expiryDate, today)
  Existing issue page rule (follow it): reason 'Продажба' → includeExpired false; any shortfall → one extra row
  { batch: '', quantity: shortfall } (the unbatched pool, may go negative).

lib/warehouse/requests.ts: lowStockCandidates(state, today), suggestedQuantity, AUTO_REQUESTER
lib/warehouse/server/repo.ts:
  loadState(): Promise<WarehouseState>   // { articles, warehouses, invoices, issues, requests, … } all tenant-filtered
  syncLowStockRequests(state?): Promise<number>   // idempotent, never throws; called by POST /api/warehouse/issues
  createIssues(rows)  // NOT used here — the sale path inserts issues inside the RPC
lib/warehouse/types.ts:
  StockIssue = { id, date, warehouseId, articleId, batch, quantity, reason: IssueReason, note }   // gains saleId / saleInboxItemId (optional)
  ISSUE_REASONS = ['Продажба','Вътрешна употреба','Брак','Трансфер']; Warehouse.operations includes 'Изписване'
lib/warehouse/match.ts: normaliseName(s), nameSimilarity(a, b), ARTICLE_MATCH_THRESHOLD (0.6)
lib/warehouse/extract/index.ts: InboxCatalog = { suppliers: string[]; articles: string[] }, catalogSegment(catalog)
lib/warehouse/extract/inbox-schema.ts: InboxClassificationSchema (kind, confidence, title, reason, invoice), normaliseClassification, NO_LINES_WARNING
lib/warehouse/inbox.ts: statusForKind (sales currently → 'awaiting_stage'), canSetKind, canReject, NEXT_STAGE_MESSAGES
lib/warehouse/server/inbox.ts: inboxCatalog() (suppliers + active articles), row → InboxItem mapping (extracted = invoice doc)
0019: wh_inbox_items (kind/status checks; status 'awaiting_confirmation' already allowed for any kind), receipt_id unique;
      wh_create_receipt_from_inbox(p_tenant_id, p_item_id, p_receipt, p_lines, p_user_id, p_user_name) — the pattern to mirror.
Route conventions: runtime 'nodejs', dynamic 'force-dynamic', first line `if ((await currentRole()) !== 'admin') return forbidden()`,
  parseJson(req, schema) + errorResponse(err) from lib/warehouse/server/http.ts; WarehouseError('CONFLICT'|'NOT_FOUND'|'INVALID', msg).
</interfaces>
</context>

<design_decisions>
D-A (one AI call, extended). The classify schema gains `sales: SalesExtractionSchema.nullable()` beside
`invoice`. SalesExtraction = `{ date: string|null (YYYY-MM-DD, only if written), lines: [{ name: string (as
written), ourRecipe: string|null (EXACT code or name from our list), quantity: number|null, unit: string|null }],
warnings: string[] }` — every field required-but-nullable (OpenAI strict). Catalog: `InboxCatalog` gains optional
`recipes: string[]` formatted „КОД — Име (единица)“ for ACTIVE recipes only; a separate `recipesSegment()` is appended
by classify.ts only (extractDocument for invoices is unchanged). Still ONE takeAi('extract') per input. No second AI
call anywhere in this stage: a human re-labelling an item to Продажби gets an empty line list to fill by hand.

D-B (status). statusForKind('sales') → 'awaiting_confirmation' (was awaiting_stage). Legacy sales items still in
awaiting_stage are also confirmable (UI shows the button, RPC accepts both). NEXT_STAGE_MESSAGES.sales is kept but
reworded for that legacy case: „Отворете „Прегледай и изпиши“, за да изпишете продажбите по рецептите.“

D-C (storage of the AI result). wh_inbox_items.extracted holds `{ type: 'sales', ...SalesExtraction }` for sales.
The server mapping exposes `extracted` (invoice doc) ONLY when kind='invoice' and the json has no `type:'sales'`,
and `sales` ONLY when kind='sales' and `type==='sales'`. setInboxKind to 'sales' leaves sales=null (manual lines);
to 'invoice' from a sales-shaped extracted → treated as "no invoice data" → existing re-extract path.

D-D (one source of truth for the proposal). The pure `planSalesIssue` runs on the SERVER for both preview and
confirm. The confirm route ignores any client quantities beyond {recipeId, quantity, writtenName} per line,
date, warehouseId: it reloads state + graph, recomputes, and passes the resulting issue rows to the RPC.

D-E (stock model — follow the existing issue flow, invent nothing). Batches are derived (computeBatches over
receipts − issues) in the chosen warehouse; allocation is allocateFefo with includeExpired=false (reason
Продажба, same as /warehouse/stock/issue); any shortfall → one extra row with batch '' (negative stock allowed,
shown red). Quantities rounded to 3 decimals (numeric(14,3), quantity > 0); an article whose total rounds to 0 is
dropped with an info warning. Expired stock that was skipped is reported as an amber warning per article.

D-F (one transaction, once). `wh_create_sale_from_inbox(p_tenant_id uuid, p_item_id uuid, p_sale jsonb,
p_lines jsonb, p_issues jsonb, p_user_id uuid, p_user_name text) returns uuid`: lock the inbox row `for update`;
not found → 'wh_inbox_not_found'; kind <> 'sales' or status not in ('awaiting_confirmation','awaiting_stage') →
'wh_inbox_state: вече е обработен'; warehouse / every recipe_id / every article_id must belong to p_tenant_id
else 'wh_sale_ref'; at least one sale line; insert wh_sales, wh_sale_lines, wh_stock_issues (reason 'Продажба',
note, sale_id); update inbox row status 'confirmed', sale_id, decided_by/_name/_at. Server maps
wh_inbox_state → 409 „Тази продажба вече е изписана или отхвърлена.“, wh_inbox_not_found → 404, wh_sale_ref → 400.

D-G (traceability + PvA). wh_stock_issues.sale_id (nullable FK, on delete set null) and wh_inbox_items.sale_id
(unique where not null). wh_sales.inbox_item_id links back. loadState additionally reads wh_sales (id,
inbox_item_id) so StockIssue carries `saleId` and `saleInboxItemId`. Planned-vs-actual: the issues already count
as actual (reason Продажба, by date); the route additionally returns `soldFromInbox: { quantity, sales }` = sum of
wh_sale_lines.quantity for that recipe with sale_date in the period, and the page offers it as the
produced/sold quantity. Sale lines snapshot recipe_code/recipe_name/unit (recipe versions are NOT frozen — note
in SUMMARY).

D-H (after confirm). The route calls `syncLowStockRequests()` exactly like POST /api/warehouse/issues, then
builds the result from a fresh loadState: issued rows per article/batch, `belowMinimum` for the affected
articles (sellable < minStock, all warehouses, expired excluded — same rule as lowStockCandidates), and per
such article whether an open (Чакаща/Поръчана) request exists and whether it is automatic (requestedRole
'system'), plus `filed` count. GET on a confirmed item rebuilds the same result from stored issues (by sale_id).
</design_decisions>

<tasks>

<task type="auto" tdd="true">
  <name>Task 1: Migration 0020 + pure sales module + schema/status changes + tests (and apply the migration)</name>
  <files>supabase/migrations/0020_warehouse_sales.sql, lib/database.types.ts, lib/warehouse/sales.ts, lib/warehouse/inbox.ts, lib/warehouse/extract/inbox-schema.ts, lib/warehouse/types.ts, tests/warehouse-sales.test.mjs, tests/warehouse-sales-boundary.test.mjs, tests/warehouse-inbox.test.mjs</files>
  <behavior>
    tests/warehouse-sales.test.mjs (pure, no DB):
    - matchRecipe: ourRecipe equal to a code (case-insensitive) or to a name (normaliseName) → that recipe, how 'ai'; ourRecipe pointing at nothing → falls back; null ourRecipe + written „таратори“ with one recipe „Таратор“ → match via nameSimilarity ≥ 0.6, how 'fuzzy'; two equally good candidates → null (conservative); written code „R-012“ → how 'code'.
    - salesRequirements: Таратор (outputQty 10 порции; 1 kg кисело мляко gross, краставици net 0.6 with a 'cleaning' waste 20 % → gross 0.75) × 40 → кисело мляко 4, краставици 3; Обяд containing nested Таратор 0.5 + article хляб → nested quantities added into the same article totals; two sold lines of the same recipe summed; labour/service lines appear in `resources`, never in `materials`; a cyclic graph → an `errors` entry for that line, other lines still computed; unknown recipeId → error „Рецептата не е намерена“.
    - planSalesIssue: batches A (exp 2026-12-20, 3), B (exp 2026-12-30, 5) need 4 → allocations A 3 + B 1, remaining 4; need 10 → A 3 + B 5 + row batch '' 2, shortfall 2, level 'shortage'; an expired batch is skipped and reported in `expiredSkipped`; totals rounding to 0.000 are dropped with an info warning; every row has reason 'Продажба', the given date/warehouseId/note; quantities have ≤ 3 decimals and are > 0.
    - salesWarnings: recipe status 'Чернова' → „Рецептата „X“ е чернова — проверете я преди изписване.“; 'Неактивна' → „Рецептата „X“ е неактивна.“; line without recipe → „Ред „…“: изберете рецепта.“; quantity null/≤ 0 → „Ред „…“: липсва количество.“
    - belowMinimum(articles, state-like input, articleIds): returns only affected articles with sellable < minStock, using stockByArticle (expired excluded).
    tests/warehouse-inbox.test.mjs (update + extend; existing 8 tests keep passing except the one intentional change):
    - statusForKind('sales') === 'awaiting_confirmation'; event_order/recipe/other_document still 'awaiting_stage'.
    - normaliseClassification: kind sales keeps a normalised `sales` (lines trimmed; quantity ≤ 0 or non-finite → null + warning „Ред „…“: количеството не се чете — попълнете.“; date not YYYY-MM-DD → null); kind sales with sales null or 0 lines → warning „Не успях да прочета продадените позиции — попълнете ръчно.“; kind ≠ sales → sales null; invoice behaviour unchanged.
    tests/warehouse-sales-boundary.test.mjs (mirror warehouse-inbox-boundary):
    - 0020: no `drop `, no `rename`, no `alter column`; `alter table public.X` only for wh_sales, wh_sale_lines (enable RLS), wh_stock_issues and wh_inbox_items — and every alter of the two existing tables is `add column if not exists` with a nullable column; RLS enabled on both new tables; revoke from anon/authenticated; the function is security invoker and granted to service_role only.
    - every `.from('wh_` in lib/warehouse/server/sales.ts is followed by `.eq('tenant_id'` (skip if the file does not exist yet; remove the skip in Task 2).
    - lib/warehouse/sales.ts imports only from ./stock, ./match, ./requests?, ./types, ./recipes (no server-only, no @ai-sdk, no supabase).
  </behavior>
  <action>
    1. `supabase/migrations/0020_warehouse_sales.sql` — ADDITIVE ONLY (shared preview/prod DB). Copy the header comment style + security block of 0019. Contents (per D-F/D-G):
       - `create table public.wh_sales (id uuid pk default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete cascade, inbox_item_id uuid references public.wh_inbox_items(id) on delete set null, sale_date date not null, warehouse_id uuid not null references public.wh_warehouses(id) on delete restrict, note text not null default '' check (char_length(note) <= 500), created_by uuid references public.app_users(id) on delete set null, created_by_name text not null default '', created_at timestamptz not null default now())`; indexes `(tenant_id, sale_date)`, unique `(inbox_item_id) where inbox_item_id is not null`.
       - `create table public.wh_sale_lines (id uuid pk, tenant_id uuid not null references tenants on delete cascade, sale_id uuid not null references public.wh_sales(id) on delete cascade, line_no integer not null check (line_no >= 1), recipe_id uuid references public.wh_recipes(id) on delete set null, recipe_code text not null default '', recipe_name text not null default '', unit text not null default '', written_name text not null default '', quantity numeric(14,3) not null check (quantity > 0), unique (sale_id, line_no))`; index `(tenant_id, recipe_id)`.
       - `alter table public.wh_stock_issues add column if not exists sale_id uuid references public.wh_sales(id) on delete set null;` + index `(tenant_id, sale_id) where sale_id is not null`.
       - `alter table public.wh_inbox_items add column if not exists sale_id uuid references public.wh_sales(id) on delete set null;` + unique index `(sale_id) where sale_id is not null`.
       - the function from D-F (plpgsql, `set search_path = public`, security invoker). Read 0019's wh_create_receipt_from_inbox and the wh_stock_issues columns before writing; insert issues with `jsonb_to_recordset(p_issues) as x(article_id uuid, batch text, quantity numeric, issue_date date, note text)` and reason 'Продажба'.
       - RLS on wh_sales + wh_sale_lines, no policies; `revoke all ... from anon, authenticated`; `revoke all on function ... from public, anon, authenticated; grant execute ... to service_role`.
    2. Apply EXACTLY as 0019 was (read 261215-wug-SUMMARY "Database: 0019 was applied" and reuse the same Management-API script approach): record before-counts (issues, inbox items, migrations); probe inside `BEGIN … ROLLBACK` on the default tenant — create a sales inbox item (awaiting_confirmation) + call the RPC with 1 line + 2 issue rows → returns id, item 'confirmed' with sale_id, issues carry sale_id; second call → `wh_inbox_state`; other tenant → `wh_inbox_not_found`; an article id of another tenant/random → `wh_sale_ref`; an invoice-kind item → `wh_inbox_state`; counts identical after ROLLBACK. Then apply in ONE transaction with the `supabase_migrations.schema_migrations` row ('0020', 'warehouse_sales', [sql]). Then `npm run db:types`; confirm the diff only adds lines.
    3. `lib/warehouse/types.ts`: StockIssue gains optional `saleId?: string | null; saleInboxItemId?: string | null` (optional so every existing constructor keeps compiling).
    4. `lib/warehouse/inbox.ts`: statusForKind per D-B; reword NEXT_STAGE_MESSAGES.sales; export `SALES_NO_LINES_WARNING`.
    5. `lib/warehouse/extract/inbox-schema.ts` (still NO AI import): `SalesExtractionSchema` (D-A, with `.describe()` hints in Bulgarian), add `sales: SalesExtractionSchema.nullable()` to InboxClassificationSchema; `InboxClassification.sales: SalesExtraction | null`; `normaliseSalesExtraction(raw)`; normaliseClassification per behavior. Export the `SalesExtraction` type.
    6. `lib/warehouse/sales.ts` — PURE (runs in browser and node --test). Imports: `./recipes` (explode, round6, RecipeCycleError, types), `./stock` (computeBatches, allocateFefo, stockByArticle, expiryState), `./match` (normaliseName, nameSimilarity, ARTICLE_MATCH_THRESHOLD), `./types`. Exports:
       - `SaleLineInput = { recipeId: string | null; quantity: number | null; writtenName: string }`
       - `matchRecipe(written, ourRecipe, recipes: Recipe[]) => { recipeId: string | null; how: 'ai'|'code'|'name'|'fuzzy'|null }` (matching against ALL recipes, preferring Активна on ties; ambiguous → null).
       - `salesRequirements(graph, lines) => { materials: {articleId, quantity}[]; resources: Explosion['resources']; errors: {index, message}[] }` — calls `explode` per line (never re-implements scaling/losses), sums with round6.
       - `planSalesIssue({ materials, invoices, issues, warehouseId, date, note, today }) => { rows: Omit<StockIssue,'id'>[]; perArticle: { articleId, required, available, remaining, shortfall, expiredSkipped, allocations }[]; info: string[] }` — per D-E (computeBatches(invoices, issues, warehouseId) filtered to the article, allocateFefo(..., { includeExpired: false, today })).
       - `salesWarnings(graph, lines) => string[]` and `belowMinimum({ articles, invoices, issues }, articleIds, today) => { articleId, sellable, minStock }[]`.
       - `saleNote(dateIso) => 'Продажба от Входяща кутия — ДД.ММ.ГГГГ'` (≤ 500 chars).
    7. Write the three test files from the behavior block; update the one stage-1 expectation (sales → awaiting_confirmation) in tests/warehouse-inbox.test.mjs and say so in the SUMMARY.
  </action>
  <verify>
    <automated>node --import ./tests/ts-resolve.mjs --experimental-strip-types --test tests/warehouse-sales.test.mjs tests/warehouse-sales-boundary.test.mjs tests/warehouse-inbox.test.mjs tests/warehouse-inbox-boundary.test.mjs tests/warehouse-recipes.test.mjs tests/warehouse-recipes-boundary.test.mjs</automated>
  </verify>
  <done>New + updated tests pass; 0020 probed (results recorded) and applied once with its schema_migrations row; lib/database.types.ts contains wh_sales, wh_sale_lines, sale_id on wh_stock_issues and wh_inbox_items, and wh_create_sale_from_inbox.</done>
</task>

<task type="auto">
  <name>Task 2: Sales reading in the classify call, sales server module, preview/confirm API, PvA sold quantity</name>
  <files>lib/warehouse/extract/classify.ts, lib/warehouse/server/inbox.ts, lib/warehouse/server/sales.ts, lib/warehouse/server/repo.ts, lib/warehouse/server/schemas.ts, app/api/warehouse/inbox/route.ts, app/api/warehouse/inbox/[id]/route.ts, app/api/warehouse/inbox/[id]/sales/route.ts, app/api/warehouse/inbox/[id]/sales/preview/route.ts, app/api/warehouse/recipes/[id]/planned-actual/route.ts, tests/roles.test.mjs</files>
  <action>
    AI (only in lib/warehouse/extract/ — llm-boundary allow-list stays untouched):
    - classify.ts: CLASSIFY_INSTRUCTIONS gain a sales block: „Ако kind е sales — попълни sales: за всеки продаден артикул/ястие name (както е написано), quantity (само ако е написано; „40 таратора“ → 40), unit (порция/бр./кг или null), ourRecipe = ТОЧНИЯТ код или име от нашия списък с рецепти, ако очевидно е същото (множествено число, умалително, съкращение), иначе null. date само ако е написана. Никога не измисляй количества; суми в пари не са количества. Иначе sales = null.“ Keep „Ако kind е invoice … иначе invoice = null“. Append `recipesSegment(catalog?.recipes)` (defined here: lists up to 400 recipes, „Нашите рецепти (КОД — Име (единица))“) after catalogSegment. Same model / reasoningEffort 'low' / maxOutputTokens 6000 / maxRetries 1 — one call (D-A).
    - lib/warehouse/server/inbox.ts: `inboxCatalog()` also loads `wh_recipes` (code, name, unit, status) `.eq('tenant_id', t)` and returns `recipes` for status 'Активна' only; COLUMNS + mapping add `sale_id` → `saleId`, and the D-C split (`extracted` invoice-only, `sales` sales-only); createInboxItem stores `{ type: 'sales', ...classification.sales }` when kind is sales; setInboxKind follows D-C. The route `app/api/warehouse/inbox/route.ts` needs no change beyond passing the extended catalog (verify; edit only if needed). `app/api/warehouse/inbox/[id]/route.ts`: when PATCH set_kind targets invoice and the stored extracted is sales-shaped, treat it as missing (existing re-extract path).
    - repo.ts loadState: also select `wh_sales` (id, inbox_item_id) `.eq('tenant_id', t)` and map issues with `saleId: r.sale_id ?? null`, `saleInboxItemId` from that map. No other behaviour change.
    - schemas.ts: `SaleDraftBody = z.strictObject({ date: isoDate, warehouseId: uuid, lines: z.array(z.strictObject({ recipeId: uuid, quantity: z.number().positive().max(1e6), writtenName: text(200) })).min(1).max(200) })` (reuse the file's isoDate/uuid/text helpers).
    - NEW `lib/warehouse/server/sales.ts` (`import 'server-only'`; every `.from('wh_…')` followed by `.eq('tenant_id', t)`):
      - `loadSalesContext(itemId)` → `{ item, recipes: Recipe[] (all, with status), suggestions: { writtenName, quantity, unit, recipeId, how }[] (matchRecipe over item.sales lines), date: item.sales?.date ?? null, warehouses (active with 'Изписване') }`; NOT_FOUND if not this tenant's; INVALID if kind ≠ sales.
      - `previewSale(itemId, draft)` → loads loadRecipeGraph + loadState; `salesRequirements` → `planSalesIssue` → returns `{ perArticle (with article name/code/unit), resources, warnings: [...salesWarnings, ...info, ...errors] , rows }`. Errors (cycle / missing recipe) block confirm: return `blocking: true`.
      - `confirmSale(itemId, draft, identity)` → recompute via previewSale (D-D); blocking → WarehouseError('INVALID', first error); rpc `wh_create_sale_from_inbox` with p_sale {sale_date, warehouse_id, note: saleNote(date)}, p_lines (line_no, recipe_id, recipe_code, recipe_name, unit, written_name, quantity), p_issues (rows); map errors per D-F; returns saleId.
      - `saleResult(itemId)` → for a confirmed item: sale header + lines, issues `.eq('sale_id', saleId)` with article names, `belowMinimum` for those articles (from a fresh loadState), and per article the open request status (Чакаща/Поръчана, automatic or manual).
      - `soldQuantity(recipeId, from, to)` → sum of wh_sale_lines.quantity joined to wh_sales with sale_date in [from, to] (two tenant-filtered queries is fine) → `{ quantity, sales }`.
    - Routes (runtime 'nodejs', dynamic 'force-dynamic', admin check first, parseJson + errorResponse):
      - `GET /api/warehouse/inbox/[id]/sales` → confirmed ? `{ status: 'confirmed', result: saleResult }` : `{ status, context: loadSalesContext }`.
      - `POST /api/warehouse/inbox/[id]/sales/preview` body SaleDraftBody → previewSale (read-only; nothing written).
      - `POST /api/warehouse/inbox/[id]/sales` body SaleDraftBody → confirmSale → `const filed = await syncLowStockRequests()` (same as app/api/warehouse/issues/route.ts, per D-H) → 201 `{ saleId, filed, result: await saleResult(id) }`; 409 on second confirm.
      - planned-actual route: add `soldFromInbox: await soldQuantity(id, q.from, q.to)` to the JSON (wrapped so a failure returns null, never breaks the report).
    - tests/roles.test.mjs: guestMayAccess false for GET /inbox/<uuid>/sales, GET/POST /api/warehouse/inbox/<uuid>/sales, POST /api/warehouse/inbox/<uuid>/sales/preview. Remove the skip guard in tests/warehouse-sales-boundary.test.mjs.
    - Live AI probe (local, no DB write, like stage 1): run classifyInboxInput on „днес продадохме 40 таратора и 25 обяда“ with a small fake recipe catalog („R-001 — Таратор (порция)“, „R-002 — Обедно меню (порция)“) → kind sales, 2 lines, quantities 40/25, ourRecipe matched or null; and on „от Балкан Фреш 60 кисели млека по 0,95“ → still invoice with sales null. Record both in the SUMMARY.
  </action>
  <verify>
    <automated>node --import ./tests/ts-resolve.mjs --experimental-strip-types --test tests/*.test.mjs</automated>
  </verify>
  <done>Full suite green (450 + new); llm-boundary passes unedited; every new handler 403s non-admins; preview writes nothing; confirm is one RPC; `npx tsc --noEmit` clean (Cognexa/ moved OUTSIDE the repo for the run and moved back immediately, success or failure — never deleted).</done>
</task>

<task type="auto">
  <name>Task 3: Confirmation page, result panel, inbox buttons, issue traceability, PvA hint</name>
  <files>app/(dashboard)/inbox/[id]/sales/page.tsx, components/inbox/SalesConfirm.tsx, components/inbox/SalesResultPanel.tsx, components/inbox/InboxComposer.tsx, components/inbox/InboxList.tsx, app/(dashboard)/warehouse/stock/issue/page.tsx, app/(dashboard)/warehouse/recipes/[id]/actual/page.tsx</files>
  <action>
    Bulgarian UI, dark theme, reuse components/warehouse/ui (PageHeader, Section, Badge, INPUT). Never `text-amber-900` on dark — use `text-amber-800`. Read node_modules/next/dist/docs for dynamic route `params` (Promise in Next 16) before writing the page; follow how app/(dashboard)/warehouse/recipes/[id]/page.tsx reads its id.
    - `app/(dashboard)/inbox/[id]/sales/page.tsx` (client): PageHeader „Продажби — преглед и изписване“, eyebrow „AI само предлага — нищо не излиза от склада без „Потвърди и изпиши““. Fetch GET /api/warehouse/inbox/<id>/sales. Confirmed → `SalesResultPanel`. Rejected → notice + link back. Otherwise → `SalesConfirm`. Show the original (text, or file link /api/warehouse/inbox/<id>/file) in a collapsible block and the AI warnings in amber.
    - `components/inbox/SalesConfirm.tsx`: date input (default sales.date ?? today, local date), warehouse select (warehouses with 'Изписване'; none → red „Няма склад, в който е разрешено изписване.“). Lines table: „Както е написано“, recipe picker (`<select>` of all recipes „КОД — Име (единица)“, status suffix „· чернова“/„· неактивна“, prefilled from suggestion; a small „AI“/„по име“ hint from `how`; empty option „— изберете —“), quantity (decimal comma accepted) + recipe unit, remove; „+ Добави ред“. On every valid change debounce 400 ms → POST …/sales/preview. Proposal section „Предложено изписване“: table per article (артикул, нужно бруто, налично в склада, ще остане, партиди FEFO as „партида · срок · кол.“), shortage rows red with „Недостиг X — ще остане отрицателна наличност“, expired-skipped amber; warnings list (draft/inactive recipes amber, missing recipe/quantity); „Не се изписва (нескладови компоненти)“ info list from resources (KIND_LABELS from lib/warehouse/recipes). Primary button „Потвърди и изпиши“ disabled while: any line lacks recipe/quantity, preview loading, blocking errors, or no warehouse; if any shortage, window.confirm(„Някои артикули ще останат с отрицателна наличност. Продължавам?“). POST …/sales; 409 shows the server text and reloads into the result view; success → render SalesResultPanel with the response.
    - `components/inbox/SalesResultPanel.tsx`: green banner „Изписано по продажба — N реда, дата …, склад …“; sold lines; issued per article/batch; „Под минимума след изписването“ list with sellable / min and the request state („Създадена автоматична заявка“ / „Вече има отворена заявка“ / „Няма заявка“) + link „Заявки →“ /warehouse/requests; `filed` count sentence when > 0; link „Към изписванията →“ /warehouse/stock/issue and „Към Входящата кутия“.
    - InboxComposer result card + InboxList row: for kind 'sales' with status awaiting_confirmation OR awaiting_stage → primary „Прегледай и изпиши“ → /inbox/<id>/sales (instead of the next-stage message); confirmed sales with saleId → „Виж изписването“ → same URL. Invoice behaviour untouched; event_order/recipe/other_document unchanged.
    - /warehouse/stock/issue recent-issues list: when `x.saleInboxItemId` → append a Link „Изписано по продажба от Входяща кутия →“ to /inbox/<id>/sales (when saleId but no inbox id → plain text „Изписано по продажба“).
    - recipes/[id]/actual page: when the answer has `soldFromInbox?.quantity > 0` show under the quantity input „По продажби от Входяща кутия в периода: 65 порции (3 продажби) — Използвай“; the button sets the quantity field and re-runs. Silently hidden when null.
  </action>
  <verify>
    <automated>node --import ./tests/ts-resolve.mjs --experimental-strip-types --test tests/*.test.mjs && npx tsc --noEmit</automated>
  </verify>
  <done>With Cognexa/ moved outside the repo temporarily (moved back afterwards, no matter what; entry count unchanged): `npx tsc --noEmit` and `npx next build` pass and the build route list includes /inbox/[id]/sales and the two new APIs; full suite green. Commit by explicit paths only (never .env.zip, Cognexa/, .claude/, the .url file); no push to master. SUMMARY lists a human smoke script (type a sale → review → confirm → result panel → second confirm refused → issue link → PvA hint) and warns that confirming on the shared DB writes REAL issues (delete them from /warehouse/stock/issue if only a test).</done>
</task>

</tasks>

<verification>
- `node --import ./tests/ts-resolve.mjs --experimental-strip-types --test tests/*.test.mjs` — all green, ≥ 450 + new; the only edited old expectation is statusForKind('sales').
- `tests/llm-boundary.test.mjs` passes WITHOUT editing its allow-list; no AI import outside lib/warehouse/extract/.
- `grep -n "from('wh_" lib/warehouse/server/sales.ts` — each followed by `.eq('tenant_id'`.
- 0020: no drop / rename / alter column; existing tables only get `add column if not exists`; recorded once in schema_migrations; probe showed second confirm refused and cross-tenant refs refused.
- `grep -n "explode(\|allocateFefo(" lib/warehouse/sales.ts` — reuse, no duplicated scaling/loss/FEFO math.
- Staff session: /inbox/<id>/sales redirects away; /api/warehouse/inbox/<id>/sales → 403.
</verification>

<success_criteria>
- A sales text/photo/PDF in the inbox becomes structured sold lines matched to the firm's recipes in the same single AI call; nothing is invented.
- The human reviews a gross, loss-aware, nested-exploded, FEFO-allocated proposal with shortages and recipe-status warnings, and only „Потвърди и изпиши“ writes it — atomically and once.
- The result shows what was issued, what is now below minimum and the automatic purchase requests from the existing mechanism.
- Issues, the sale and the inbox item link to each other; planned-vs-actual can use the sold quantity for the period.
</success_criteria>

<output>
After completion, create `.planning/quick/261216-ptx-sales/261216-ptx-SUMMARY.md` (same shape as 261215-wug-SUMMARY.md: what was built per task, decisions D-A…D-H, "Database: 0020 was applied" with probe results, live AI probe, test counts, deviations, human test script, known limits — recipe versions not frozen on sale lines; event orders are stage 3).
</output>

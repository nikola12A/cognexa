-- ============================================================================
-- 0020 — Automation, stage 2: „Продажби → изписване по рецепта“ (from the Входяща кутия).
--
-- ADDITIVE ONLY. Test and live share ONE database, so this migration only adds:
--   * two new tables: wh_sales (one confirmed sale) and wh_sale_lines (what was sold,
--     per recipe, with a snapshot of the recipe's code / name / unit);
--   * one nullable column on wh_stock_issues (sale_id) and one on wh_inbox_items
--     (sale_id) — `add column if not exists`, nothing existing is changed;
--   * one new function, wh_create_sale_from_inbox: lock the inbox row, check it is a
--     sales item still open, check every reference belongs to the tenant, insert the
--     sale + its lines + the stock issues (reason Продажба) and mark the row confirmed —
--     all in ONE transaction, so the same inbox item can never be issued twice.
-- Nothing that exists is removed or redefined.
--
-- The issue rows are computed by the server (recipes exploded to stock articles at
-- gross quantities, FEFO by batch) — the function only checks and stores them. A sales
-- item never moves stock by itself: only a human pressing „Потвърди и изпиши“ calls it.
--
-- Security, exactly like 0006 / 0016 / 0017 / 0018 / 0019: tenant_id on every row, ROW
-- LEVEL SECURITY enabled with NO policies, nothing granted to anon / authenticated.
-- Only the server's service role reaches these tables. The function is SECURITY INVOKER.
-- ============================================================================

create table public.wh_sales (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  inbox_item_id    uuid references public.wh_inbox_items(id) on delete set null,
  sale_date        date not null,
  warehouse_id     uuid not null references public.wh_warehouses(id) on delete restrict,
  note             text not null default '' check (char_length(note) <= 500),
  created_by       uuid references public.app_users(id) on delete set null,
  created_by_name  text not null default '',
  created_at       timestamptz not null default now()
);
create index wh_sales_tenant_date_idx on public.wh_sales (tenant_id, sale_date);
-- One inbox item → at most one sale.
create unique index wh_sales_inbox_item_key on public.wh_sales (inbox_item_id) where inbox_item_id is not null;

create table public.wh_sale_lines (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  sale_id       uuid not null references public.wh_sales(id) on delete cascade,
  line_no       integer not null check (line_no >= 1),
  -- The recipe as it was at sale time (snapshot of code / name / unit; the recipe's
  -- lines are NOT frozen — see the stage-2 summary).
  recipe_id     uuid references public.wh_recipes(id) on delete set null,
  recipe_code   text not null default '',
  recipe_name   text not null default '',
  unit          text not null default '',
  written_name  text not null default '',
  quantity      numeric(14,3) not null check (quantity > 0),
  unique (sale_id, line_no)
);
create index wh_sale_lines_tenant_recipe_idx on public.wh_sale_lines (tenant_id, recipe_id);

-- Traceability: an issue made by a sale points at it; the inbox item points at its sale.
alter table public.wh_stock_issues add column if not exists sale_id uuid references public.wh_sales(id) on delete set null;
create index if not exists wh_stock_issues_sale_idx on public.wh_stock_issues (tenant_id, sale_id) where sale_id is not null;

alter table public.wh_inbox_items add column if not exists sale_id uuid references public.wh_sales(id) on delete set null;
create unique index if not exists wh_inbox_items_sale_key on public.wh_inbox_items (sale_id) where sale_id is not null;

-- ---------- confirm an inbox sales item → sale + stock issues, exactly once ----------
create function public.wh_create_sale_from_inbox(
  p_tenant_id  uuid,
  p_item_id    uuid,
  p_sale       jsonb,
  p_lines      jsonb,
  p_issues     jsonb,
  p_user_id    uuid,
  p_user_name  text
) returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_kind      text;
  v_status    text;
  v_id        uuid;
  v_wh        uuid;
  v_date      date;
  v_bad       integer;
begin
  select kind, status into v_kind, v_status
  from public.wh_inbox_items
  where tenant_id = p_tenant_id and id = p_item_id
  for update;

  if not found then
    raise exception 'wh_inbox_not_found' using errcode = 'P0002';
  end if;
  if v_kind <> 'sales' or v_status not in ('awaiting_confirmation', 'awaiting_stage') then
    raise exception 'wh_inbox_state: вече е обработен' using errcode = 'P0001';
  end if;

  v_wh   := (p_sale->>'warehouse_id')::uuid;
  v_date := (p_sale->>'sale_date')::date;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'wh_sale_ref: няма редове' using errcode = 'P0001';
  end if;
  if p_issues is null or jsonb_typeof(p_issues) <> 'array' then
    raise exception 'wh_sale_ref: няма изписване' using errcode = 'P0001';
  end if;

  -- Every reference must be this tenant's (foreign keys alone accept any tenant's row).
  if not exists (select 1 from public.wh_warehouses where tenant_id = p_tenant_id and id = v_wh) then
    raise exception 'wh_sale_ref: склад' using errcode = 'P0001';
  end if;
  select count(*) into v_bad
  from jsonb_to_recordset(p_lines) as x(recipe_id uuid)
  where x.recipe_id is null
     or not exists (select 1 from public.wh_recipes r where r.tenant_id = p_tenant_id and r.id = x.recipe_id);
  if v_bad > 0 then
    raise exception 'wh_sale_ref: рецепта' using errcode = 'P0001';
  end if;
  select count(*) into v_bad
  from jsonb_to_recordset(p_issues) as x(article_id uuid)
  where x.article_id is null
     or not exists (select 1 from public.wh_articles a where a.tenant_id = p_tenant_id and a.id = x.article_id);
  if v_bad > 0 then
    raise exception 'wh_sale_ref: артикул' using errcode = 'P0001';
  end if;

  insert into public.wh_sales (tenant_id, inbox_item_id, sale_date, warehouse_id, note, created_by, created_by_name)
  values (p_tenant_id, p_item_id, v_date, v_wh, coalesce(p_sale->>'note', ''), p_user_id, coalesce(p_user_name, ''))
  returning id into v_id;

  insert into public.wh_sale_lines (tenant_id, sale_id, line_no, recipe_id, recipe_code, recipe_name, unit, written_name, quantity)
  select p_tenant_id, v_id, x.line_no, x.recipe_id, coalesce(x.recipe_code, ''), coalesce(x.recipe_name, ''),
         coalesce(x.unit, ''), coalesce(x.written_name, ''), x.quantity
  from jsonb_to_recordset(p_lines) as x(line_no integer, recipe_id uuid, recipe_code text, recipe_name text,
                                        unit text, written_name text, quantity numeric);

  insert into public.wh_stock_issues (tenant_id, issue_date, warehouse_id, article_id, batch, quantity, reason, note, sale_id)
  select p_tenant_id, coalesce(x.issue_date, v_date), v_wh, x.article_id, coalesce(x.batch, ''), x.quantity,
         'Продажба', coalesce(x.note, ''), v_id
  from jsonb_to_recordset(p_issues) as x(article_id uuid, batch text, quantity numeric, issue_date date, note text);

  update public.wh_inbox_items
     set status = 'confirmed',
         sale_id = v_id,
         decided_by = p_user_id,
         decided_by_name = coalesce(p_user_name, ''),
         decided_at = now()
   where tenant_id = p_tenant_id and id = p_item_id;

  return v_id;
end;
$$;

-- ---------- lock-down (same as 0006 / 0016 / 0017 / 0018 / 0019) ----------
alter table public.wh_sales enable row level security;
alter table public.wh_sale_lines enable row level security;
revoke all on public.wh_sales from anon, authenticated;
revoke all on public.wh_sale_lines from anon, authenticated;

revoke all on function public.wh_create_sale_from_inbox(uuid, uuid, jsonb, jsonb, jsonb, uuid, text) from public, anon, authenticated;
grant execute on function public.wh_create_sale_from_inbox(uuid, uuid, jsonb, jsonb, jsonb, uuid, text) to service_role;

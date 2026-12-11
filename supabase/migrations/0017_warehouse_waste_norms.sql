-- ============================================================================
-- 0017 — Module 2, stage 2: waste and technological-yield norms
--        („Фири и технологични добиви“) + the per-firm profile „Обществено хранене“.
--
-- ADDITIVE ONLY. Test and live share ONE database, so this migration only adds:
--   * one column on tenants (food_service_profile, default false = today's behaviour);
--   * two columns on wh_recipe_lines (qty_mode default 'gross', losses default '[]' —
--     every existing line therefore behaves exactly as in stage 1);
--   * two new tables (the norm directory and its journal) with their triggers;
--   * a backward-compatible replacement of wh_save_recipe: SAME signature, the new
--     line keys are optional with defaults, so the code currently live (which sends
--     neither key) gets identical results.
-- Nothing that exists is removed or renamed and no existing column is changed.
--
-- The norm directory ships EMPTY. There are no built-in percentages anywhere — not
-- here, not in a seed, not in code. A firm enters its own norms with their source.
--
-- Norms never move stock: nothing here reads or writes stock issues or receipts.
--
-- Security, exactly like 0006 / 0016: tenant_id on every row, ROW LEVEL SECURITY
-- enabled with NO policies, nothing granted to anon / authenticated. Only the
-- server's service role reaches these tables. Functions are SECURITY INVOKER.
-- ============================================================================

-- ---------- firm profile „Обществено хранене“ (default OFF) ----------
alter table public.tenants add column food_service_profile boolean not null default false;

-- ---------- recipe lines: entry mode and applied losses ----------
alter table public.wh_recipe_lines add column qty_mode text not null default 'gross'
  check (qty_mode in ('net', 'gross'));
alter table public.wh_recipe_lines add column losses jsonb not null default '[]'::jsonb
  check (jsonb_typeof(losses) = 'array');

-- ---------- the norm directory ----------
create table public.wh_waste_norms (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  -- Either a specific stock article, or a product group (matched to the article category).
  article_id       uuid references public.wh_articles(id) on delete restrict,
  product_group    text not null default '',
  stage            text not null check (stage in ('thawing', 'cleaning', 'peeling', 'deboning', 'boiling', 'baking', 'frying', 'other')),
  loss_type        text not null check (loss_type in ('primary', 'prep', 'thermal', 'yield', 'other')),
  -- waste = % of the GROSS quantity lost; yield = output as % of the INPUT quantity.
  basis            text not null check (basis in ('waste', 'yield')),
  percent          numeric(9,4) not null,
  start_state      text not null default '',
  end_state        text not null default '',
  unit_basis       text not null default '',
  source_type      text not null check (source_type in ('published', 'standard', 'industry', 'internal', 'manual')),
  doc_name         text not null default '',
  publisher        text not null default '',
  doc_version      text not null default '',
  introduced_on    date,
  valid_from       date,
  valid_to         date,
  status           text not null default 'Проект' check (status in ('Проект', 'Проверена', 'Одобрена', 'Неактивна')),
  note             text not null default '',
  created_by       uuid references public.app_users(id) on delete set null,
  created_by_name  text not null default '',
  updated_by       uuid references public.app_users(id) on delete set null,
  updated_by_name  text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint wh_waste_norms_target check (article_id is not null or length(trim(product_group)) > 0),
  constraint wh_waste_norms_percent check (
    (basis = 'waste' and percent >= 0 and percent < 100)
    or (basis = 'yield' and percent > 0 and percent <= 1000)
  ),
  constraint wh_waste_norms_validity check (valid_to is null or valid_from is null or valid_to >= valid_from)
);
create index wh_waste_norms_tenant_idx on public.wh_waste_norms (tenant_id);
create index wh_waste_norms_tenant_article_idx on public.wh_waste_norms (tenant_id, article_id);
create index wh_waste_norms_tenant_stage_idx on public.wh_waste_norms (tenant_id, stage);
create trigger wh_waste_norms_touch_updated_at before update on public.wh_waste_norms
  for each row execute function public.touch_updated_at();

-- Guard: an article-level norm must point at the SAME tenant's article.
create function public.wh_waste_norms_guard() returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if new.article_id is not null
     and not exists (select 1 from public.wh_articles where id = new.article_id and tenant_id = new.tenant_id) then
    raise exception 'wh_waste_norms: article not found for this tenant' using errcode = '23503';
  end if;
  return new;
end;
$$;

create trigger wh_waste_norms_guard before insert or update on public.wh_waste_norms
  for each row execute function public.wh_waste_norms_guard();

-- ---------- the journal: who, when, field, old → new ----------
create table public.wh_waste_norm_history (
  id               bigint generated always as identity primary key,
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  norm_id          uuid references public.wh_waste_norms(id) on delete cascade,
  recipe_id        uuid references public.wh_recipes(id) on delete set null,
  action           text not null check (action in ('create', 'update', 'status', 'line_override')),
  field            text not null default '',
  old_value        text not null default '',
  new_value        text not null default '',
  changed_by       uuid references public.app_users(id) on delete set null,
  changed_by_name  text not null default '',
  changed_at       timestamptz not null default now(),
  constraint wh_waste_norm_history_target check (norm_id is not null or recipe_id is not null or action = 'line_override')
);
create index wh_waste_norm_history_tenant_norm_idx
  on public.wh_waste_norm_history (tenant_id, norm_id, changed_at desc);

-- Written by the database on EVERY insert/update of a norm, so no write path can skip it.
create function public.wh_waste_norms_journal() returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_new jsonb := to_jsonb(new);
  v_old jsonb;
  k     text;
begin
  if tg_op = 'INSERT' then
    insert into public.wh_waste_norm_history
      (tenant_id, norm_id, action, field, old_value, new_value, changed_by, changed_by_name)
    values (new.tenant_id, new.id, 'create', '', '', trim_scale(new.percent)::text || ' ' || new.basis,
            new.created_by, new.created_by_name);
    return new;
  end if;

  v_old := to_jsonb(old);
  for k in select jsonb_object_keys(v_new) loop
    if k in ('id', 'tenant_id', 'created_at', 'updated_at', 'created_by', 'created_by_name', 'updated_by', 'updated_by_name') then
      continue;
    end if;
    if (v_new -> k) is distinct from (v_old -> k) then
      insert into public.wh_waste_norm_history
        (tenant_id, norm_id, action, field, old_value, new_value, changed_by, changed_by_name)
      values (
        new.tenant_id, new.id,
        case when k = 'status' then 'status' else 'update' end,
        k,
        case when k = 'percent' then trim_scale(old.percent)::text else coalesce(v_old ->> k, '') end,
        case when k = 'percent' then trim_scale(new.percent)::text else coalesce(v_new ->> k, '') end,
        new.updated_by, new.updated_by_name
      );
    end if;
  end loop;
  return new;
end;
$$;

create trigger wh_waste_norms_journal after insert or update on public.wh_waste_norms
  for each row execute function public.wh_waste_norms_journal();

-- ---------- save a structure: same signature, new optional line keys ----------
create or replace function public.wh_save_recipe(
  p_tenant_id  uuid,
  p_recipe_id  uuid,
  p_recipe     jsonb,
  p_lines      jsonb
) returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if jsonb_typeof(p_lines) <> 'array' then
    raise exception 'wh_save_recipe: lines must be an array' using errcode = '22023';
  end if;

  if p_recipe_id is null then
    insert into public.wh_recipes (tenant_id, code, name, category, description, unit, output_qty, status)
    values (
      p_tenant_id,
      p_recipe->>'code',
      p_recipe->>'name',
      coalesce(p_recipe->>'category', ''),
      coalesce(p_recipe->>'description', ''),
      coalesce(p_recipe->>'unit', 'бр.'),
      coalesce((p_recipe->>'output_qty')::numeric, 1),
      coalesce(p_recipe->>'status', 'Чернова')
    )
    returning id into v_id;
  else
    update public.wh_recipes set
      code        = p_recipe->>'code',
      name        = p_recipe->>'name',
      category    = coalesce(p_recipe->>'category', ''),
      description = coalesce(p_recipe->>'description', ''),
      unit        = coalesce(p_recipe->>'unit', 'бр.'),
      output_qty  = coalesce((p_recipe->>'output_qty')::numeric, 1),
      status      = coalesce(p_recipe->>'status', 'Чернова')
    where id = p_recipe_id and tenant_id = p_tenant_id
    returning id into v_id;
    if v_id is null then
      raise exception 'wh_save_recipe: recipe not found for this tenant' using errcode = 'P0002';
    end if;
  end if;

  delete from public.wh_recipe_lines where recipe_id = v_id and tenant_id = p_tenant_id;

  -- An empty array is allowed: a draft with no lines yet.
  -- qty_mode / losses are optional: a caller that omits them gets stage-1 behaviour.
  insert into public.wh_recipe_lines
    (tenant_id, recipe_id, position, kind, article_id, child_recipe_id, name, unit, quantity, rate, note,
     qty_mode, losses)
  select p_tenant_id, v_id, l.ord::int,
         l.value->>'kind',
         nullif(l.value->>'article_id', '')::uuid,
         nullif(l.value->>'child_recipe_id', '')::uuid,
         coalesce(l.value->>'name', ''),
         coalesce(l.value->>'unit', ''),
         (l.value->>'quantity')::numeric,
         (l.value->>'rate')::numeric,
         coalesce(l.value->>'note', ''),
         coalesce(nullif(l.value->>'qty_mode', ''), 'gross'),
         coalesce(l.value->'losses', '[]'::jsonb)
  from jsonb_array_elements(p_lines) with ordinality as l(value, ord);

  return v_id;
end;
$$;

-- ---------- lock-down (same as 0006 / 0016) ----------
alter table public.wh_waste_norms        enable row level security;
alter table public.wh_waste_norm_history enable row level security;
revoke all on public.wh_waste_norms, public.wh_waste_norm_history from anon, authenticated;

revoke all on function public.wh_waste_norms_guard() from public, anon, authenticated;
revoke all on function public.wh_waste_norms_journal() from public, anon, authenticated;
revoke all on function public.wh_save_recipe(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.wh_save_recipe(uuid, uuid, jsonb, jsonb) to service_role;

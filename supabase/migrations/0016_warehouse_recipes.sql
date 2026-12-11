-- ============================================================================
-- 0016 — Module 2, stage 1: recipes / composite structures („Рецептурник“).
--
-- ADDITIVE ONLY. This migration only CREATES new objects (two tables, their
-- indexes and triggers, one guard function and one save function). Nothing that
-- already exists is altered, renamed or removed, so the live site keeps working
-- unchanged while the new code waits for approval (test and live share one DB).
--
-- A structure is a list of lines on top of the existing article catalogue:
--   * article  — a stock article (wh_articles), priced at its LAST delivery;
--   * recipe   — another structure (nesting to any depth, one structure may be
--                used by many parents; a structure may never contain itself);
--   * service / labour / machine / extra — valued by their own rate only.
--
-- Saving a structure moves NO stock: nothing here writes receipts or issues.
-- Costing is computed live in code; stage 1 stores no calculations.
-- Stage 2 (losses / yields) will add a separate table or new nullable columns
-- later — deliberately nothing for it now.
--
-- Security, exactly like 0006: tenant_id on every row, ROW LEVEL SECURITY
-- enabled with NO policies, nothing granted to anon / authenticated. Only the
-- server's service role reaches these tables. Functions are SECURITY INVOKER.
-- ============================================================================

-- ---------- structures ----------
create table public.wh_recipes (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  code         text not null check (length(trim(code)) > 0),
  name         text not null check (length(trim(name)) > 0),
  category     text not null default '',
  description  text not null default '',
  unit         text not null default 'бр.' check (length(trim(unit)) > 0),
  output_qty   numeric(18,6) not null default 1 check (output_qty > 0),
  status       text not null default 'Чернова' check (status in ('Активна', 'Чернова', 'Неактивна')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
-- The index name contains "code", so the app maps a duplicate to „Този код вече съществува.“
create unique index wh_recipes_tenant_code_key on public.wh_recipes (tenant_id, lower(code));
create index wh_recipes_tenant_idx on public.wh_recipes (tenant_id);
create trigger wh_recipes_touch_updated_at before update on public.wh_recipes
  for each row execute function public.touch_updated_at();

-- ---------- structure lines ----------
create table public.wh_recipe_lines (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  recipe_id        uuid not null references public.wh_recipes(id) on delete cascade,
  position         integer not null check (position >= 1),
  kind             text not null check (kind in ('article', 'recipe', 'service', 'labour', 'machine', 'extra')),
  article_id       uuid references public.wh_articles(id) on delete restrict,
  child_recipe_id  uuid references public.wh_recipes(id) on delete restrict,
  name             text not null default '',
  unit             text not null default '',
  quantity         numeric(18,6) not null check (quantity > 0),
  -- EUR per unit, without VAT. Only for service / labour / machine / extra.
  rate             numeric(14,4) check (rate is null or rate >= 0),
  note             text not null default '',
  created_at       timestamptz not null default now(),
  constraint wh_recipe_lines_shape check (
    (kind = 'article' and article_id is not null and child_recipe_id is null and rate is null)
    or (kind = 'recipe' and child_recipe_id is not null and article_id is null and rate is null)
    or (kind in ('service', 'labour', 'machine', 'extra') and article_id is null and child_recipe_id is null
        and rate is not null and length(trim(name)) > 0 and length(trim(unit)) > 0)
  ),
  constraint wh_recipe_lines_not_self check (child_recipe_id is distinct from recipe_id)
);
create index wh_recipe_lines_tenant_recipe_idx on public.wh_recipe_lines (tenant_id, recipe_id, position);
create index wh_recipe_lines_child_idx on public.wh_recipe_lines (child_recipe_id);
create index wh_recipe_lines_tenant_article_idx on public.wh_recipe_lines (tenant_id, article_id);

-- ---------- guard: same tenant everywhere, and no cyclic nesting ----------
-- The database is the backstop for EVERY write path, not only the app's.
create function public.wh_recipe_lines_guard() returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_cycle boolean;
begin
  -- Serialise structure writes per tenant: two concurrent saves cannot each add
  -- one half of a cycle and both pass the check below.
  perform pg_advisory_xact_lock(hashtextextended('wh_recipes:' || new.tenant_id::text, 0));

  if not exists (select 1 from public.wh_recipes where id = new.recipe_id and tenant_id = new.tenant_id) then
    raise exception 'wh_recipe_lines: recipe not found for this tenant' using errcode = '23503';
  end if;

  if new.kind = 'article'
     and not exists (select 1 from public.wh_articles where id = new.article_id and tenant_id = new.tenant_id) then
    raise exception 'wh_recipe_lines: article not found for this tenant' using errcode = '23503';
  end if;

  if new.kind = 'recipe' then
    if not exists (select 1 from public.wh_recipes where id = new.child_recipe_id and tenant_id = new.tenant_id) then
      raise exception 'wh_recipe_lines: child recipe not found for this tenant' using errcode = '23503';
    end if;
    -- Everything reachable from the new child. UNION (not UNION ALL) so it terminates.
    with recursive reach(id) as (
      select new.child_recipe_id
      union
      select l.child_recipe_id
      from public.wh_recipe_lines l
      join reach r on l.recipe_id = r.id
      where l.kind = 'recipe' and l.tenant_id = new.tenant_id and l.id <> new.id
    )
    select exists (select 1 from reach where id = new.recipe_id) into v_cycle;
    if v_cycle then
      raise exception 'wh_recipe_cycle: циклично влагане' using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$$;

create trigger wh_recipe_lines_guard before insert or update on public.wh_recipe_lines
  for each row execute function public.wh_recipe_lines_guard();

-- ---------- save a structure: header + lines in ONE transaction ----------
create function public.wh_save_recipe(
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
  insert into public.wh_recipe_lines
    (tenant_id, recipe_id, position, kind, article_id, child_recipe_id, name, unit, quantity, rate, note)
  select p_tenant_id, v_id, l.ord::int,
         l.value->>'kind',
         nullif(l.value->>'article_id', '')::uuid,
         nullif(l.value->>'child_recipe_id', '')::uuid,
         coalesce(l.value->>'name', ''),
         coalesce(l.value->>'unit', ''),
         (l.value->>'quantity')::numeric,
         (l.value->>'rate')::numeric,
         coalesce(l.value->>'note', '')
  from jsonb_array_elements(p_lines) with ordinality as l(value, ord);

  return v_id;
end;
$$;

-- ---------- lock-down (same as 0006) ----------
alter table public.wh_recipes      enable row level security;
alter table public.wh_recipe_lines enable row level security;
revoke all on public.wh_recipes, public.wh_recipe_lines from anon, authenticated;

revoke all on function public.wh_recipe_lines_guard() from public, anon, authenticated;
revoke all on function public.wh_save_recipe(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.wh_save_recipe(uuid, uuid, jsonb, jsonb) to service_role;

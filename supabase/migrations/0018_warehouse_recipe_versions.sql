-- ============================================================================
-- 0018 — Module 2, stage 3: recipe versions („версии и исторически снимки“) and
--        saved, frozen calculations („записани калкулации“).
--
-- ADDITIVE ONLY. Test and live share ONE database, so this migration only adds:
--   * two new tables (wh_recipe_versions, wh_recipe_calculations) with indexes;
--   * a guard trigger (a saved calculation must point at the same tenant's recipe
--     and at a version OF THAT recipe);
--   * an immutability trigger on both tables: a historical row can never be
--     updated (deletes still cascade from an explicit, confirmed recipe deletion);
--   * three new functions: wh_recipe_snapshot (read), wh_snapshot_recipe_version
--     (append version N+1) and wh_save_recipe_v2 (save + version in ONE call);
--   * a one-off backfill: every existing structure gets version 1 = its current state.
-- Nothing that exists is changed or removed. wh_save_recipe keeps its definition and
-- signature, so the code currently live keeps working exactly as before (it simply
-- does not create versions; the new code catches up automatically).
--
-- Versions and calculations never move stock: nothing here reads or writes stock
-- movements or receipts. A calculation stores the prices it used as plain data.
--
-- Security, exactly like 0006 / 0016 / 0017: tenant_id on every row, ROW LEVEL
-- SECURITY enabled with NO policies, nothing granted to anon / authenticated. Only
-- the server's service role reaches these tables. Functions are SECURITY INVOKER.
-- ============================================================================

-- ---------- versions: an immutable snapshot on every save ----------
create table public.wh_recipe_versions (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  recipe_id        uuid not null references public.wh_recipes(id) on delete cascade,
  version_no       integer not null check (version_no >= 1),
  -- { recipe: {id, code, name, category, description, unit, output_qty, status}, lines: [...] }
  snapshot         jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  change_note      text not null default '',
  created_by       uuid references public.app_users(id) on delete set null,
  created_by_name  text not null default '',
  created_at       timestamptz not null default now(),
  constraint wh_recipe_versions_no_key unique (recipe_id, version_no)
);
create index wh_recipe_versions_tenant_recipe_idx
  on public.wh_recipe_versions (tenant_id, recipe_id, version_no desc);

-- ---------- saved calculations: a frozen, server-built snapshot ----------
create table public.wh_recipe_calculations (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  recipe_id          uuid not null references public.wh_recipes(id) on delete cascade,
  recipe_version_id  uuid not null references public.wh_recipe_versions(id) on delete cascade,
  version_no         integer not null,
  target_qty         numeric(18,6) not null check (target_qty > 0),
  -- EUR, without VAT. The sum of KNOWN values; `complete` says whether a price was missing.
  total              numeric(18,6) not null,
  per_unit           numeric(18,6) not null,
  complete           boolean not null,
  snapshot           jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  note               text not null default '',
  created_by         uuid references public.app_users(id) on delete set null,
  created_by_name    text not null default '',
  created_at         timestamptz not null default now()
);
create index wh_recipe_calculations_tenant_recipe_idx
  on public.wh_recipe_calculations (tenant_id, recipe_id, created_at desc);

-- ---------- guard: same tenant, and the version belongs to this recipe ----------
create function public.wh_recipe_calculations_guard() returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.wh_recipes where id = new.recipe_id and tenant_id = new.tenant_id) then
    raise exception 'wh_recipe_calculations: recipe not found for this tenant' using errcode = '23503';
  end if;
  if not exists (
    select 1 from public.wh_recipe_versions
    where id = new.recipe_version_id and tenant_id = new.tenant_id and recipe_id = new.recipe_id
  ) then
    raise exception 'wh_recipe_calculations: version not found for this recipe' using errcode = '23503';
  end if;
  return new;
end;
$$;

create trigger wh_recipe_calculations_guard before insert on public.wh_recipe_calculations
  for each row execute function public.wh_recipe_calculations_guard();

-- ---------- immutability: history is never rewritten ----------
create function public.wh_recipe_history_immutable() returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  raise exception 'wh_immutable: историческият запис не може да се променя' using errcode = 'P0001';
end;
$$;

create trigger wh_recipe_versions_immutable before update on public.wh_recipe_versions
  for each row execute function public.wh_recipe_history_immutable();
create trigger wh_recipe_calculations_immutable before update on public.wh_recipe_calculations
  for each row execute function public.wh_recipe_history_immutable();

-- ---------- the current state of one structure, as a snapshot (NULL if absent) ----------
create function public.wh_recipe_snapshot(p_tenant_id uuid, p_recipe_id uuid) returns jsonb
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'recipe', jsonb_build_object(
      'id', r.id, 'code', r.code, 'name', r.name, 'category', r.category, 'description', r.description,
      'unit', r.unit, 'output_qty', r.output_qty, 'status', r.status
    ),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'position', l.position, 'kind', l.kind, 'article_id', l.article_id, 'child_recipe_id', l.child_recipe_id,
        'name', l.name, 'unit', l.unit, 'quantity', l.quantity, 'rate', l.rate, 'note', l.note,
        'qty_mode', l.qty_mode, 'losses', l.losses
      ) order by l.position)
      from public.wh_recipe_lines l
      where l.recipe_id = r.id and l.tenant_id = p_tenant_id
    ), '[]'::jsonb)
  )
  from public.wh_recipes r
  where r.id = p_recipe_id and r.tenant_id = p_tenant_id
$$;

-- ---------- append version N+1 of one structure ----------
create function public.wh_snapshot_recipe_version(
  p_tenant_id  uuid,
  p_recipe_id  uuid,
  p_note       text,
  p_user_id    uuid,
  p_user_name  text
) returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_snapshot jsonb;
  v_no       integer;
  v_id       uuid;
begin
  -- Serialise version numbering per structure: two concurrent saves cannot both take N+1.
  perform pg_advisory_xact_lock(hashtextextended('wh_recipe_versions:' || p_recipe_id::text, 0));

  v_snapshot := public.wh_recipe_snapshot(p_tenant_id, p_recipe_id);
  if v_snapshot is null then
    raise exception 'wh_snapshot_recipe_version: recipe not found for this tenant' using errcode = 'P0002';
  end if;

  select coalesce(max(version_no), 0) + 1 into v_no
  from public.wh_recipe_versions
  where recipe_id = p_recipe_id and tenant_id = p_tenant_id;

  insert into public.wh_recipe_versions
    (tenant_id, recipe_id, version_no, snapshot, change_note, created_by, created_by_name)
  values
    (p_tenant_id, p_recipe_id, v_no, v_snapshot, coalesce(p_note, ''), p_user_id, coalesce(p_user_name, ''))
  returning id into v_id;

  return jsonb_build_object('version_id', v_id, 'version_no', v_no);
end;
$$;

-- ---------- save a structure AND record its new version, in ONE transaction ----------
-- Calls the existing wh_save_recipe unchanged, so both save paths write lines identically.
create function public.wh_save_recipe_v2(
  p_tenant_id  uuid,
  p_recipe_id  uuid,
  p_recipe     jsonb,
  p_lines      jsonb,
  p_note       text,
  p_user_id    uuid,
  p_user_name  text
) returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_id  uuid;
  v_ver jsonb;
begin
  v_id := public.wh_save_recipe(p_tenant_id, p_recipe_id, p_recipe, p_lines);
  v_ver := public.wh_snapshot_recipe_version(p_tenant_id, v_id, coalesce(p_note, ''), p_user_id, coalesce(p_user_name, ''));
  return jsonb_build_object('recipe_id', v_id) || v_ver;
end;
$$;

-- ---------- backfill: every existing structure starts at version 1 ----------
insert into public.wh_recipe_versions (tenant_id, recipe_id, version_no, snapshot, change_note, created_by_name)
select r.tenant_id, r.id, 1, public.wh_recipe_snapshot(r.tenant_id, r.id),
       'Начално състояние (преди версиите)', 'Система'
from public.wh_recipes r;

-- ---------- lock-down (same as 0006 / 0016 / 0017) ----------
alter table public.wh_recipe_versions     enable row level security;
alter table public.wh_recipe_calculations enable row level security;
revoke all on public.wh_recipe_versions, public.wh_recipe_calculations from anon, authenticated;

revoke all on function public.wh_recipe_calculations_guard() from public, anon, authenticated;
revoke all on function public.wh_recipe_history_immutable() from public, anon, authenticated;
revoke all on function public.wh_recipe_snapshot(uuid, uuid) from public, anon, authenticated;
revoke all on function public.wh_snapshot_recipe_version(uuid, uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function public.wh_save_recipe_v2(uuid, uuid, jsonb, jsonb, text, uuid, text) from public, anon, authenticated;
grant execute on function
  public.wh_recipe_snapshot(uuid, uuid),
  public.wh_snapshot_recipe_version(uuid, uuid, text, uuid, text),
  public.wh_save_recipe_v2(uuid, uuid, jsonb, jsonb, text, uuid, text)
  to service_role;

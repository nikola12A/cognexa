-- Automation 3. An event uses its inbox UUID as its own ID, including on request links.
-- The preview snapshot is immutable. No reservations, sales or stock issues are posted.
create table public.wh_events (
  id uuid primary key references public.wh_inbox_items(id) on delete restrict,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_date date not null,
  warehouse_id uuid not null references public.wh_warehouses(id),
  guests integer check (guests > 0),
  reserve_pct numeric(5,2) not null default 0 check (reserve_pct between 0 and 100),
  note text not null default '' check (char_length(note) <= 500),
  materials jsonb not null check (jsonb_typeof(materials) = 'array' and jsonb_array_length(materials) > 0),
  created_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create index wh_events_by_date on public.wh_events (tenant_id, event_date);

create table public.wh_event_lines (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  event_id uuid not null,
  line_no integer not null check (line_no > 0),
  recipe_id uuid references public.wh_recipes(id) on delete set null,
  recipe_code text not null,
  recipe_name text not null,
  unit text not null,
  quantity numeric(14,3) not null check (quantity > 0),
  primary key (event_id, line_no),
  foreign key (tenant_id, event_id) references public.wh_events(tenant_id, id) on delete cascade
);
alter table public.wh_purchase_requests add column if not exists event_id uuid;
alter table public.wh_purchase_requests add constraint wh_request_event
  foreign key (tenant_id, event_id) references public.wh_events(tenant_id, id);
create unique index wh_event_request_once on public.wh_purchase_requests (event_id, article_id) where event_id is not null;

alter table public.wh_events enable row level security;
alter table public.wh_event_lines enable row level security;
revoke all on public.wh_events, public.wh_event_lines from public, anon, authenticated;
grant select, insert on public.wh_events, public.wh_event_lines to service_role;

-- Aggregate before PostgREST pagination. A dated batch is usable through its expiry day.
create function public.wh_event_supply(p_tenant_id uuid, p_date date, p_ids uuid[])
returns table (
  article_id uuid, name text, code text, unit text, minimum numeric,
  available numeric, expired numeric, pending numeric, ordered numeric, late numeric
)
language sql stable security invoker set search_path = public, pg_temp
as $supply$
  with stock as (
    select b.article_id, sum(b.available) as qty,
      sum(b.available) filter (where b.expiry_date < p_date and b.available > 0) as past
    from public.wh_stock_batches b
    where b.tenant_id = p_tenant_id and b.article_id = any(p_ids)
    group by b.article_id
  ), requests as (
    select r.article_id,
      sum(r.quantity) filter (where r.status = 'Чакаща') as pending,
      sum(r.ordered_quantity) filter (where r.status = 'Поръчана' and
        (r.expected_date is null or r.expected_date <= p_date)) as ordered,
      sum(r.ordered_quantity) filter (where r.status = 'Поръчана' and r.expected_date > p_date) as late
    from public.wh_purchase_requests r
    where r.tenant_id = p_tenant_id and r.article_id = any(p_ids) and r.status in ('Чакаща','Поръчана')
    group by r.article_id
  )
  select a.id, a.name, a.code, a.unit, a.min_stock, coalesce(s.qty,0) - coalesce(s.past,0),
         coalesce(s.past,0), coalesce(r.pending,0), coalesce(r.ordered,0), coalesce(r.late,0)
  from public.wh_articles a
  left join stock s on s.article_id = a.id
  left join requests r on r.article_id = a.id
  where a.tenant_id = p_tenant_id and a.active and a.id = any(p_ids)
  order by a.id
$supply$;
revoke all on function public.wh_event_supply(uuid,date,uuid[]) from public, anon, authenticated;
grant execute on function public.wh_event_supply(uuid,date,uuid[]) to service_role;

create function public.wh_create_event_from_inbox(
  p_tenant_id uuid, p_item_id uuid, p_event jsonb, p_lines jsonb, p_materials jsonb, p_user_id uuid
) returns uuid
language plpgsql security invoker set search_path = public, pg_temp
as $confirm$
declare
  v_date date := (p_event->>'date')::date;
  v_wh uuid := (p_event->>'warehouseId')::uuid;
  v_name text;
  v_kind text;
  v_status text;
  v_ids uuid[];
begin
  select kind, status into v_kind, v_status from public.wh_inbox_items
    where tenant_id = p_tenant_id and id = p_item_id for update;
  if not found then raise exception 'wh_inbox_not_found'; end if;
  if v_kind <> 'event_order' or v_status not in ('awaiting_confirmation','awaiting_stage') then
    raise exception 'wh_inbox_state';
  end if;
  select name into v_name from public.app_users
    where tenant_id = p_tenant_id and id = p_user_id and active and role in ('admin','owner');
  if not found or v_date is null or v_date < (now() at time zone 'Europe/Sofia')::date or
    not exists (select 1 from public.wh_warehouses where tenant_id = p_tenant_id and id = v_wh
      and active and 'Приемане' = any(operations)) then
    raise exception 'wh_event_ref';
  end if;
  if coalesce(jsonb_array_length(p_lines),0) not between 1 and 200 or
     coalesce(jsonb_array_length(p_materials),0) = 0 or exists (
      select 1 from jsonb_to_recordset(p_lines) l("recipeId" uuid) where not exists (
        select 1 from public.wh_recipes r where r.tenant_id = p_tenant_id
          and r.id = l."recipeId" and r.status <> 'Неактивна'
      )
  ) then raise exception 'wh_event_ref'; end if;

  -- Serialize overlapping confirmations, then compare the supply the person saw.
  select array_agg(distinct m.article_id) into v_ids from jsonb_to_recordset(p_materials) m(article_id uuid);
  perform id from public.wh_articles where tenant_id = p_tenant_id and id = any(v_ids) and active
    order by id for update;
  if cardinality(v_ids) <> jsonb_array_length(p_materials) or
     (select count(*) from public.wh_articles where tenant_id = p_tenant_id and id = any(v_ids) and active)
       <> cardinality(v_ids) then raise exception 'wh_event_ref'; end if;
  if exists (
    select 1 from public.wh_event_supply(p_tenant_id, v_date, v_ids) a
    join jsonb_array_elements(p_materials) m on a.article_id = (m->>'article_id')::uuid
    where not (m @> to_jsonb(a))
  ) then raise exception 'wh_event_changed'; end if;

  insert into public.wh_events (tenant_id, id, event_date, warehouse_id, guests, reserve_pct, note, materials, created_by)
  values (p_tenant_id, p_item_id, v_date, v_wh, (p_event->>'guests')::integer,
    (p_event->>'reserve')::numeric, coalesce(p_event->>'note',''), p_materials, p_user_id);

  insert into public.wh_event_lines (tenant_id, event_id, line_no, recipe_id, recipe_code, recipe_name, unit, quantity)
  select p_tenant_id, p_item_id, l.ord, r.id, r.code, r.name, r.unit, (l.data->>'quantity')::numeric
    from jsonb_array_elements(p_lines) with ordinality as l(data, ord)
    join public.wh_recipes r on r.tenant_id = p_tenant_id and r.id = (l.data->>'recipeId')::uuid;
  insert into public.wh_purchase_requests
    (tenant_id, event_id, article_id, warehouse_id, quantity, note, requested_by, requested_role)
  select p_tenant_id, p_item_id, m.article_id, v_wh, m.proposed,
    'За събитие на ' || to_char(v_date,'DD.MM.YYYY'), v_name, 'admin'
    from jsonb_to_recordset(p_materials) m(article_id uuid, proposed numeric)
    where m.proposed > 0;
  update public.wh_inbox_items set status = 'confirmed', decided_by = p_user_id,
    decided_by_name = v_name, decided_at = now()
    where tenant_id = p_tenant_id and id = p_item_id;
  return p_item_id;
end;
$confirm$;
revoke all on function public.wh_create_event_from_inbox(uuid,uuid,jsonb,jsonb,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.wh_create_event_from_inbox(uuid,uuid,jsonb,jsonb,jsonb,uuid) to service_role;

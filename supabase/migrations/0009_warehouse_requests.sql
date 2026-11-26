-- 0009 — Заявки: a storekeeper asks for an article to be re-ordered; an admin approves
-- (orders it from a supplier) or rejects; the order is later marked received.
--
--   Чакаща ──► Поръчана ──► Получена
--      └─────► Отхвърлена
--
-- Same rules as every wh_ table: tenant_id on every row, RLS on with no policies, the
-- browser roles revoked — only the server (service role) reads or writes.

create table public.wh_purchase_requests (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id),
  article_id      uuid not null references public.wh_articles(id),
  warehouse_id    uuid not null references public.wh_warehouses(id),
  quantity        numeric(14,3) not null check (quantity > 0),
  note            text not null default '' check (char_length(note) <= 500),
  requested_by    text not null check (char_length(requested_by) between 1 and 80),
  requested_role  text not null check (requested_role in ('admin', 'guest')),
  status          text not null default 'Чакаща' check (status in ('Чакаща', 'Поръчана', 'Отхвърлена', 'Получена')),
  supplier_id     uuid references public.wh_counterparties(id),
  ordered_quantity numeric(14,3) check (ordered_quantity is null or ordered_quantity > 0),
  expected_date   date,
  decision_note   text not null default '' check (char_length(decision_note) <= 500),
  decided_at      timestamptz,
  received_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- An ordered request always names who it was ordered from and how much.
  constraint wh_purchase_requests_ordered_has_supplier
    check (status not in ('Поръчана', 'Получена') or (supplier_id is not null and ordered_quantity is not null))
);

create index wh_purchase_requests_tenant_status on public.wh_purchase_requests (tenant_id, status, created_at desc);

create trigger wh_purchase_requests_touch before update on public.wh_purchase_requests
  for each row execute function public.touch_updated_at();

alter table public.wh_purchase_requests enable row level security;
revoke all on table public.wh_purchase_requests from anon, authenticated;
grant all on table public.wh_purchase_requests to service_role;

-- 0010 — Automatic requests: an article that falls below its minimum stock files a
-- request by itself, and the admin decides whether to order it.
--
-- requested_role gains 'system'. trigger_stock records the sellable stock that caused
-- an automatic request: after the admin rejects (or receives) one, a new automatic
-- request is filed only once the stock has changed again — not on every page load.
-- The partial unique index makes "one open automatic request per article" a database
-- fact, so two simultaneous checks cannot both file one.

alter table public.wh_purchase_requests drop constraint wh_purchase_requests_requested_role_check;
alter table public.wh_purchase_requests add constraint wh_purchase_requests_requested_role_check
  check (requested_role in ('admin', 'guest', 'system'));

alter table public.wh_purchase_requests add column trigger_stock numeric(14,3);

create unique index wh_purchase_requests_one_open_auto
  on public.wh_purchase_requests (tenant_id, article_id)
  where requested_role = 'system' and status in ('Чакаща', 'Поръчана');

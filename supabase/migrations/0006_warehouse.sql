-- ============================================================================
-- 0006 — Warehouse module (склад): companies, warehouses, counterparties,
-- articles, receiving documents (+ lines with optional batch / expiry), issues.
--
-- ADDITIVE ONLY. Nothing in this migration alters, renames or drops an existing
-- object: the RAG tables (documents, chunks, clients, tenants) are untouched, so
-- the running chat cannot be affected by applying it — the failure mode of the
-- 0003 rollout (code and schema out of step) does not exist here.
--
-- Every table:
--   * carries tenant_id (CLAUDE.md, Multi-tenancy) and is filtered by it in code;
--   * has ROW LEVEL SECURITY ENABLED with NO policies, and no grants to anon /
--     authenticated: only the server's service role (which bypasses RLS) can read
--     or write. Nothing here is reachable with the public anon key.
--
-- Prefix wh_ keeps the module apart from the RAG schema (e.g. wh_counterparties
-- vs the RAG `clients` table, which means something else).
--
-- Stock is NEVER stored: it is derived (received − issued) by the view
-- wh_stock_batches, exactly as the prototype's lib/warehouse/stock.ts derives it.
-- ============================================================================

-- ---------- our own legal entities („Предприятие") ----------
create table public.wh_companies (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  name            text not null check (length(trim(name)) > 0),
  eik             text not null default '',
  vat_number      text not null default '',
  city            text not null default '',
  address         text not null default '',
  representative  text not null default '',
  phone           text not null default '',
  email           text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index wh_companies_tenant_idx on public.wh_companies (tenant_id);

-- ---------- warehouses ----------
create table public.wh_warehouses (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants(id) on delete cascade,
  code                text not null check (length(trim(code)) > 0),
  name                text not null check (length(trim(name)) > 0),
  kind                text not null check (kind in (
                        'Основен', 'Склад за хранителни стоки', 'Хладилен склад', 'Производствен',
                        'Търговски', 'Склад за суровини', 'Склад за готова продукция', 'Друг')),
  company_id          uuid references public.wh_companies(id) on delete restrict,
  address             text not null default '',
  responsible_person  text not null default '',
  phone               text not null default '',
  active              boolean not null default true,
  operations          text[] not null default '{}'
                        check (operations <@ array['Приемане','Изписване','Трансфер','Инвентаризация','Връщане']),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
-- „Уникален код на склада" — per tenant, case-insensitive.
create unique index wh_warehouses_tenant_code_key on public.wh_warehouses (tenant_id, lower(code));

-- ---------- counterparties (Фирми / доставчици), spec §4.1–4.2 ----------
create table public.wh_counterparties (
  id                      uuid primary key default gen_random_uuid(),
  tenant_id               uuid not null references public.tenants(id) on delete cascade,
  person_type             text not null default 'Юридическо лице' check (person_type in ('Юридическо лице', 'Физическо лице')),
  role                    text not null default 'Доставчик' check (role in (
                            'Доставчик', 'Клиент', 'Клиент и доставчик', 'Производител', 'Посредник', 'Транспортна фирма', 'Други')),
  name                    text not null check (length(trim(name)) > 0),
  eik                     text not null default '' check (eik = '' or eik ~ '^\d{9}(\d{4})?$'),
  vat_number              text not null default '',
  country                 text not null default 'България',
  city                    text not null default '',
  address                 text not null default '',
  correspondence_address  text not null default '',
  representative          text not null default '',
  phone                   text not null default '',
  email                   text not null default '',
  website                 text not null default '',
  contact_person          text not null default '',
  bank                    text not null default '',
  iban                    text not null default '',
  bic                     text not null default '',
  currency                text not null default 'EUR',
  payment_method          text not null default 'Банков превод',
  payment_term_days       integer not null default 30 check (payment_term_days >= 0),
  price_list              text not null default '',
  discount_percent        numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  credit_limit            numeric(14,2) not null default 0 check (credit_limit >= 0),
  notes                   text not null default '',
  active                  boolean not null default true,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create unique index wh_counterparties_tenant_eik_key on public.wh_counterparties (tenant_id, eik) where eik <> '';
create index wh_counterparties_tenant_idx on public.wh_counterparties (tenant_id);

-- ---------- articles (номенклатура) ----------
create table public.wh_articles (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  code        text not null check (length(trim(code)) > 0),
  barcode     text not null default '' check (barcode = '' or barcode ~ '^\d{8}(\d{5})?$'),
  name        text not null check (length(trim(name)) > 0),
  category    text not null default 'Други храни',
  unit        text not null default 'бр.',
  vat_rate    numeric(5,2) not null default 20 check (vat_rate in (0, 9, 20)),
  min_stock   numeric(14,3) not null default 0 check (min_stock >= 0),
  storage     text not null default 'Сухо, стайна температура',
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index wh_articles_tenant_code_key on public.wh_articles (tenant_id, lower(code));
create unique index wh_articles_tenant_barcode_key on public.wh_articles (tenant_id, barcode) where barcode <> '';

-- ---------- receiving documents: invoice / delivery note (spec 6.1) ----------
create table public.wh_receipts (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  doc_type      text not null default 'Фактура' check (doc_type in ('Фактура', 'Стокова разписка')),
  number        text not null check (length(trim(number)) > 0),
  doc_date      date not null,
  due_date      date,
  supplier_id   uuid not null references public.wh_counterparties(id) on delete restrict,
  warehouse_id  uuid not null references public.wh_warehouses(id) on delete restrict,
  vat_rate      numeric(5,2) not null default 20 check (vat_rate in (0, 9, 20)),
  source        text not null default 'Ръчно въвеждане' check (source in ('Снимка', 'Качен файл', 'Ръчно въвеждане')),
  status        text not null default 'Чернова' check (status in ('Чернова', 'Осчетоводена', 'Платена')),
  -- The original photo / PDF in the private `invoices` bucket: '<tenant_id>/<receipt_id>/<file>'.
  file_path     text,
  file_name     text,
  notes         text not null default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index wh_receipts_tenant_date_idx on public.wh_receipts (tenant_id, doc_date desc);
create index wh_receipts_supplier_idx on public.wh_receipts (supplier_id);

create table public.wh_receipt_lines (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  receipt_id   uuid not null references public.wh_receipts(id) on delete cascade,
  line_no      integer not null check (line_no >= 1),
  article_id   uuid not null references public.wh_articles(id) on delete restrict,
  quantity     numeric(14,3) not null check (quantity > 0),
  unit_price   numeric(14,4) not null check (unit_price >= 0),  -- without VAT
  batch        text not null default '',                        -- '' = no batch (optional)
  expiry_date  date,                                            -- null = no expiry (optional)
  constraint wh_receipt_lines_line_key unique (receipt_id, line_no)
);
create index wh_receipt_lines_article_idx on public.wh_receipt_lines (tenant_id, article_id);

-- ---------- issues (изписване); batch '' = the unbatched pool, may go negative ----------
create table public.wh_stock_issues (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  issue_date    date not null,
  warehouse_id  uuid not null references public.wh_warehouses(id) on delete restrict,
  article_id    uuid not null references public.wh_articles(id) on delete restrict,
  batch         text not null default '',
  quantity      numeric(14,3) not null check (quantity > 0),
  reason        text not null check (reason in ('Продажба', 'Вътрешна употреба', 'Брак', 'Трансфер')),
  note          text not null default '',
  created_at    timestamptz not null default now()
);
create index wh_stock_issues_article_idx on public.wh_stock_issues (tenant_id, article_id);

-- ---------- updated_at (reuses 0001's trigger function) ----------
create trigger wh_companies_touch_updated_at      before update on public.wh_companies      for each row execute function public.touch_updated_at();
create trigger wh_warehouses_touch_updated_at     before update on public.wh_warehouses     for each row execute function public.touch_updated_at();
create trigger wh_counterparties_touch_updated_at before update on public.wh_counterparties for each row execute function public.touch_updated_at();
create trigger wh_articles_touch_updated_at       before update on public.wh_articles       for each row execute function public.touch_updated_at();
create trigger wh_receipts_touch_updated_at       before update on public.wh_receipts       for each row execute function public.touch_updated_at();

-- ---------- derived stock per batch (never stored) ----------
-- security_invoker: the view runs with the caller's rights, so RLS on the base
-- tables applies to it too (a definer view would bypass it).
create view public.wh_stock_batches with (security_invoker = true) as
with received as (
  select r.tenant_id, r.warehouse_id, l.article_id, l.batch,
         min(l.expiry_date)                                   as expiry_date,
         min(r.doc_date)                                      as received_date,
         (array_agg(r.supplier_id order by r.doc_date))[1]    as supplier_id,
         sum(l.quantity)                                      as received,
         sum(l.quantity * l.unit_price) / nullif(sum(l.quantity), 0) as unit_price
  from public.wh_receipt_lines l
  join public.wh_receipts r on r.id = l.receipt_id
  group by r.tenant_id, r.warehouse_id, l.article_id, l.batch
), issued as (
  select tenant_id, warehouse_id, article_id, batch, sum(quantity) as issued
  from public.wh_stock_issues
  group by tenant_id, warehouse_id, article_id, batch
)
select coalesce(rc.tenant_id, i.tenant_id)        as tenant_id,
       coalesce(rc.warehouse_id, i.warehouse_id)  as warehouse_id,
       coalesce(rc.article_id, i.article_id)      as article_id,
       coalesce(rc.batch, i.batch)                as batch,
       rc.expiry_date,
       rc.received_date,
       rc.supplier_id,
       coalesce(rc.unit_price, 0)                 as unit_price,
       coalesce(rc.received, 0)                   as received,
       coalesce(i.issued, 0)                      as issued,
       coalesce(rc.received, 0) - coalesce(i.issued, 0) as available
from received rc
full join issued i
  on i.tenant_id = rc.tenant_id and i.warehouse_id = rc.warehouse_id
 and i.article_id = rc.article_id and i.batch = rc.batch;

-- ---------- lock down: service role only ----------
alter table public.wh_companies      enable row level security;
alter table public.wh_warehouses     enable row level security;
alter table public.wh_counterparties enable row level security;
alter table public.wh_articles       enable row level security;
alter table public.wh_receipts       enable row level security;
alter table public.wh_receipt_lines  enable row level security;
alter table public.wh_stock_issues   enable row level security;

revoke all on public.wh_companies, public.wh_warehouses, public.wh_counterparties, public.wh_articles,
              public.wh_receipts, public.wh_receipt_lines, public.wh_stock_issues, public.wh_stock_batches
  from anon, authenticated;

-- ---------- private bucket for invoice photos / PDFs ----------
-- No public URLs, ever; read through short-lived signed URLs from the server.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('invoices', 'invoices', false, 20971520, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

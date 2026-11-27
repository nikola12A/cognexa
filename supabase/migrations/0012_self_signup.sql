-- 0012 — Firms register themselves.
--
-- tenants gain: active (the platform owner can stop a firm — every session of its
-- people ends), how the firm came to be (owner-created or self-registered), and a
-- contact (who to call, where to send a new code). The contact is NOT verified yet:
-- there is no e-mail sending; it is what the firm typed.
--
-- signup_log: registrations per client (hashed IP), for throttling. Same rules as
-- every table: RLS on with no policies, browser roles revoked.

alter table public.tenants add column active boolean not null default true;
alter table public.tenants add column signup_source text not null default 'owner'
  check (signup_source in ('owner', 'self', 'system'));
alter table public.tenants add column business_type text not null default ''
  check (char_length(business_type) <= 60);
alter table public.tenants add column contact_name text not null default ''
  check (char_length(contact_name) <= 80);
alter table public.tenants add column contact_email text not null default ''
  check (char_length(contact_email) <= 200);
alter table public.tenants add column contact_phone text not null default ''
  check (char_length(contact_phone) <= 40);

create table public.signup_log (
  id          bigint generated always as identity primary key,
  key_hash    text not null,
  tenant_id   uuid references public.tenants(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index signup_log_key_time_idx on public.signup_log (key_hash, created_at desc);
create index signup_log_time_idx on public.signup_log (created_at desc);

alter table public.signup_log enable row level security;
revoke all on table public.signup_log from anon, authenticated;
grant  all on table public.signup_log to service_role;

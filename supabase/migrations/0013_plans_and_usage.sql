-- 0013 — Plans, the trial, and AI usage limits per firm.
--
-- Every firm is on a plan: trial (14 days from registration), start, pro, or
-- internal (the platform owner's own firm and the evaluation tenant — no limits).
-- AI work is what costs money, so it is what is metered: chat answers that reach the
-- model, and invoice readings. Counted per firm per calendar month by an atomic
-- "take one if under the limit" function, so two simultaneous requests cannot both
-- slip past the last unit.
--
-- Payment is not wired yet: paid_until is set by the owner by hand (or, later, by
-- the payment provider's webhook).

alter table public.tenants add column plan text not null default 'trial'
  check (plan in ('trial', 'start', 'pro', 'internal'));
alter table public.tenants add column trial_ends_at timestamptz not null default (now() + interval '14 days');
alter table public.tenants add column paid_until timestamptz;

update public.tenants set plan = 'internal' where id in ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000e7');

create table public.ai_usage (
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  period     text not null check (period ~ '^\d{4}-\d{2}$'),
  kind       text not null check (kind in ('chat', 'extract')),
  used       integer not null default 0 check (used >= 0),
  primary key (tenant_id, period, kind)
);

-- Takes one unit if the firm is under its limit; returns the new count, or null when
-- the limit is reached (nothing is taken then). p_limit null = unlimited.
create or replace function public.ai_usage_take(p_tenant_id uuid, p_period text, p_kind text, p_limit integer)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare v integer;
begin
  insert into public.ai_usage (tenant_id, period, kind, used) values (p_tenant_id, p_period, p_kind, 0)
  on conflict (tenant_id, period, kind) do nothing;
  update public.ai_usage set used = used + 1
   where tenant_id = p_tenant_id and period = p_period and kind = p_kind
     and (p_limit is null or used < p_limit)
  returning used into v;
  return v;
end $$;

alter table public.ai_usage enable row level security;
revoke all on table public.ai_usage from anon, authenticated;
grant  all on table public.ai_usage to service_role;
revoke execute on function public.ai_usage_take(uuid, text, text, integer) from public, anon, authenticated;
grant  execute on function public.ai_usage_take(uuid, text, text, integer) to service_role;

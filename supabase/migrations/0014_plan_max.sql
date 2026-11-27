-- 0014 — The "Макс" plan for larger firms.
alter table public.tenants drop constraint tenants_plan_check;
alter table public.tenants add constraint tenants_plan_check check (plan in ('trial', 'start', 'pro', 'max', 'internal'));

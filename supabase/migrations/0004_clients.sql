-- 0004_clients.sql — SCOPE-01 / SCOPE-03 / SCOPE-10. The WRITE side of per-client scoping.
--
-- Order of operations is not reversible (06-RESEARCH.md § Backfill): the clients table and the
-- assignment land BEFORE or WITH the retrieval filter, never after. A window in which documents
-- can be uploaded without a client while retrieval is already scoped produces invisible
-- documents; the reverse produces universally visible ones, and the second is worse.
--
-- SHAPE. `06-PROBE.md` measured both candidate shapes with `explain (analyze, buffers)` and its
-- DECISION line reads `shape = join`. This migration therefore adds the client column to
-- `public.documents` ONLY. Nothing is added to `public.chunks`: the denormalised shape has no
-- measured advantage on this function and would create a second copy of the same fact, which
-- Pitfall 6 says must then be kept in agreement forever. The probe is the reason, not taste.
--
-- SHARED TIER. `06-PROBE.md` DECISION line `shared_tier = sentinel`: the firm-wide tier is a real
-- client row, not a null. That keeps the column `not null`, keeps the predicate free of
-- three-valued logic, and lets the UI render the tier as a named thing that comes from data.

-- ---------------------------------------------------------------- clients
create table public.clients (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  name        text not null,
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint clients_tenant_name_key unique (tenant_id, name)
);

-- SCOPE-10: a client is ARCHIVED, never hard-deleted. The partial index is the picker's query.
create index clients_tenant_idx on public.clients (tenant_id) where archived_at is null;

create trigger clients_touch_updated_at
  before update on public.clients
  for each row execute function public.touch_updated_at();

comment on column public.clients.archived_at is
  'SCOPE-10. Non-null means archived: the client disappears from every picker but its documents '
  'stay attached and stay retrievable. Archiving is the only removal this product offers.';

-- ------------------------------------------------------- the shared sentinel
-- The sentinel id is DERIVED from the tenant id, so it survives a reseed, a restore and a fresh
-- environment with no configuration at all. Deliberately NOT an environment variable: a second
-- source of truth for this id would drift from the rows that reference it, and would not survive
-- a database reset the way a pure function of the tenant id does.
create or replace function public.shared_client_id(p_tenant_id uuid)
returns uuid language sql immutable as $$
  select (uuid_in(md5(p_tenant_id::text || ':shared')::cstring))::uuid;
$$;

comment on function public.shared_client_id(uuid) is
  'The firm-wide shared client of a tenant. Pure function of the tenant id — no row is read, so it '
  'is safe to call from anywhere and impossible to get a stale answer from.';

revoke all on function public.shared_client_id(uuid) from public;
grant execute on function public.shared_client_id(uuid) to service_role;

-- `Общи документи на кантората` is frozen verbatim by SCOPE-03 and 06-UI-SPEC.md § Copywriting
-- Contract. It is stored as the row's NAME, so every picker label reads it out of the data
-- instead of carrying a special case for "the one without a client".
insert into public.clients (id, tenant_id, name)
select public.shared_client_id(t.id), t.id, 'Общи документи на кантората'
  from public.tenants t
on conflict (id) do nothing;

-- ------------------------------------------------------- documents.client_id
alter table public.documents
  add column client_id uuid references public.clients(id) on delete restrict;

create index documents_tenant_client_idx on public.documents (tenant_id, client_id);

comment on column public.documents.client_id is
  'Restrict is deliberate. Cascading the delete would destroy a departed client''s documents and '
  'chunks while Storage objects leak, still holding tax data — banned by REQUIREMENTS Out of Scope. '
  'Nulling the reference would turn a departed client''s documents into firm-wide shared documents, '
  'which is the worst outcome available. documents.tenant_id behaves differently and correctly, '
  'because a tenant OWNS its documents; a client is a LABEL on a document, not its owner, so '
  'copying the tenant column''s referential action onto this one would be wrong. SCOPE-10 is the '
  'supported path: archive the client, keep the documents.';

-- ------------------------------------------------------------- the backfill
-- Idempotent and re-runnable: the hosted database has been found empty once already, and a
-- backfill that only works on one particular population is a backfill nobody can trust twice.
--
-- This covers EVERY tenant, which at the time of writing means both populated ones — the default
-- tenant the UI writes to and the evaluation tenant every measured number in milestone v1.1 is
-- read off. A backfill that missed the evaluation tenant would scope a fixture document out of
-- range and drop recall to nearly zero, and the corpus fingerprint would say nothing about it
-- (Pitfall 8), because the fingerprint does not read this column.
update public.documents d
   set client_id = public.shared_client_id(d.tenant_id)
 where d.client_id is null;

-- Setting `not null` here, in the same migration as the backfill, deletes the empty branch from
-- the codebase permanently rather than leaving a path only legacy rows could ever reach.
alter table public.documents alter column client_id set not null;

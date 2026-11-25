-- 0008 — Lock the RAG tables to the server.
--
-- Found 2026-11-25: chunks, clients, documents and tenants had row level security OFF
-- and the `anon` role held every privilege on them (Supabase's default grants). The
-- anon key is public by design (it ships to browsers under NEXT_PUBLIC_), so anyone
-- holding it could read, change or delete every document and chunk through PostgREST.
--
-- The application never uses the anon key: every read and write goes through route
-- handlers with the service role (CLAUDE.md, Supabase clients), which bypasses RLS and
-- keeps its own grants. So the fix is the same deny-by-default the warehouse tables got
-- in 0006: RLS on with NO policies, and the browser roles' privileges revoked — two
-- independent locks. Nothing the app does changes.

alter table public.tenants   enable row level security;
alter table public.clients   enable row level security;
alter table public.documents enable row level security;
alter table public.chunks    enable row level security;

revoke all on table public.tenants, public.clients, public.documents, public.chunks from anon, authenticated;
grant  all on table public.tenants, public.clients, public.documents, public.chunks to service_role;

-- The retrieval functions are SECURITY INVOKER (RLS would apply anyway), but the browser
-- roles have no business calling them at all.
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('search_chunks_scoped', 'shared_client_id', 'touch_updated_at')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- Future tables and functions created by migrations start closed to the browser roles,
-- instead of relying on each migration to remember the revoke.
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

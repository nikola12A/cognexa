-- ============================================================================
-- 0019 — Automation, stage 1: „Входяща кутия“ (one entry door for photos, PDFs,
--        files and free text).
--
-- ADDITIVE ONLY. Test and live share ONE database, so this migration only adds:
--   * one new table (wh_inbox_items) with indexes and the usual updated_at trigger;
--   * one new function, wh_create_receipt_from_inbox: lock the inbox row, check it
--     is an invoice still awaiting confirmation, create the receipt through the
--     EXISTING wh_create_receipt, mark the row confirmed — all in ONE transaction,
--     so the same inbox item can never become two receipts.
-- Nothing that exists is changed or removed. wh_create_receipt keeps its definition.
--
-- An inbox item never moves stock by itself. Only a human pressing „Запази“ on the
-- existing confirmation screen calls the function above.
--
-- Security, exactly like 0006 / 0016 / 0017 / 0018: tenant_id on every row, ROW
-- LEVEL SECURITY enabled with NO policies, nothing granted to anon / authenticated.
-- Only the server's service role reaches this table. Functions are SECURITY INVOKER.
-- ============================================================================

create table public.wh_inbox_items (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  kind             text not null default 'unclear'
                   check (kind in ('invoice', 'sales', 'event_order', 'recipe', 'other_document', 'unclear')),
  -- What the AI said, kept even after a human changes `kind` (traceability).
  ai_kind          text check (ai_kind is null or ai_kind in ('invoice', 'sales', 'event_order', 'recipe', 'other_document', 'unclear')),
  ai_confidence    text check (ai_confidence is null or ai_confidence in ('high', 'medium', 'low')),
  status           text not null default 'new'
                   check (status in ('new', 'awaiting_confirmation', 'confirmed', 'rejected', 'awaiting_stage')),
  source           text not null check (source in ('text', 'file')),
  original_text    text check (original_text is null or char_length(original_text) <= 200000),
  -- The original upload in the private `invoices` bucket: '<tenant_id>/inbox/<uuid>/<file>'.
  file_path        text,
  file_name        text not null default '',
  mime_type        text,
  byte_size        integer check (byte_size is null or byte_size >= 0),
  title            text not null default '',
  ai_reason        text not null default '',
  -- For invoices: the extracted document (same shape as the extraction endpoint returns).
  extracted        jsonb,
  warnings         jsonb not null default '[]'::jsonb,
  receipt_id       uuid references public.wh_receipts(id) on delete set null,
  created_by       uuid references public.app_users(id) on delete set null,
  created_by_name  text not null default '',
  decided_by       uuid references public.app_users(id) on delete set null,
  decided_by_name  text not null default '',
  decided_at       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint wh_inbox_items_source_shape check (
    (source = 'text' and original_text is not null) or (source = 'file' and file_path is not null)
  )
);
create index wh_inbox_items_tenant_created_idx on public.wh_inbox_items (tenant_id, created_at desc);
create index wh_inbox_items_tenant_status_idx  on public.wh_inbox_items (tenant_id, status);
-- One inbox item → at most one receipt.
create unique index wh_inbox_items_receipt_key on public.wh_inbox_items (receipt_id) where receipt_id is not null;

create trigger wh_inbox_items_touch_updated_at before update on public.wh_inbox_items
  for each row execute function public.touch_updated_at();

-- ---------- confirm an inbox invoice → receipt, exactly once ----------
create function public.wh_create_receipt_from_inbox(
  p_tenant_id  uuid,
  p_item_id    uuid,
  p_receipt    jsonb,
  p_lines      jsonb,
  p_user_id    uuid,
  p_user_name  text
) returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_kind   text;
  v_status text;
  v_id     uuid;
begin
  select kind, status into v_kind, v_status
  from public.wh_inbox_items
  where tenant_id = p_tenant_id and id = p_item_id
  for update;

  if not found then
    raise exception 'wh_inbox_not_found' using errcode = 'P0002';
  end if;
  if v_kind <> 'invoice' or v_status <> 'awaiting_confirmation' then
    raise exception 'wh_inbox_state: вече е обработен' using errcode = 'P0001';
  end if;

  v_id := public.wh_create_receipt(p_tenant_id, p_receipt, p_lines);

  update public.wh_inbox_items
     set status = 'confirmed',
         receipt_id = v_id,
         decided_by = p_user_id,
         decided_by_name = coalesce(p_user_name, ''),
         decided_at = now()
   where tenant_id = p_tenant_id and id = p_item_id;

  return v_id;
end;
$$;

-- ---------- lock-down (same as 0006 / 0016 / 0017 / 0018) ----------
alter table public.wh_inbox_items enable row level security;
revoke all on public.wh_inbox_items from anon, authenticated;

revoke all on function public.wh_create_receipt_from_inbox(uuid, uuid, jsonb, jsonb, uuid, text) from public, anon, authenticated;
grant execute on function public.wh_create_receipt_from_inbox(uuid, uuid, jsonb, jsonb, uuid, text) to service_role;

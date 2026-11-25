-- ============================================================================
-- 0007 — wh_create_receipt: write a receiving document and all its lines in ONE
-- transaction. supabase-js has no client-side transactions, and inserting the
-- header and the lines separately can leave a receipt without lines (or half of
-- them) if the second call fails — stock would then silently disagree with the
-- paper invoice. A function call is atomic: all of it lands, or none of it.
--
-- ADDITIVE ONLY: creates one function, alters nothing.
-- SECURITY INVOKER: runs with the caller's rights (the server's service role),
-- so it can never be a way around RLS. Executable by service_role only.
-- ============================================================================
create or replace function public.wh_create_receipt(
  p_tenant_id uuid,
  p_receipt   jsonb,
  p_lines     jsonb
) returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'wh_create_receipt: at least one line is required' using errcode = '22023';
  end if;

  insert into public.wh_receipts (
    tenant_id, doc_type, number, doc_date, due_date, supplier_id, warehouse_id,
    vat_rate, source, status, file_name, notes
  ) values (
    p_tenant_id,
    coalesce(p_receipt->>'doc_type', 'Фактура'),
    p_receipt->>'number',
    (p_receipt->>'doc_date')::date,
    nullif(p_receipt->>'due_date', '')::date,
    (p_receipt->>'supplier_id')::uuid,
    (p_receipt->>'warehouse_id')::uuid,
    coalesce((p_receipt->>'vat_rate')::numeric, 20),
    coalesce(p_receipt->>'source', 'Ръчно въвеждане'),
    coalesce(p_receipt->>'status', 'Чернова'),
    nullif(p_receipt->>'file_name', ''),
    coalesce(p_receipt->>'notes', '')
  )
  returning id into v_id;

  -- Supplier, warehouse and every article must belong to the same tenant: the
  -- foreign keys alone would accept another tenant's row.
  if not exists (select 1 from public.wh_counterparties where id = (p_receipt->>'supplier_id')::uuid and tenant_id = p_tenant_id)
     or not exists (select 1 from public.wh_warehouses where id = (p_receipt->>'warehouse_id')::uuid and tenant_id = p_tenant_id) then
    raise exception 'wh_create_receipt: supplier or warehouse not found for this tenant' using errcode = '23503';
  end if;

  insert into public.wh_receipt_lines (tenant_id, receipt_id, line_no, article_id, quantity, unit_price, batch, expiry_date)
  select p_tenant_id, v_id, l.ord::int, (l.value->>'article_id')::uuid,
         (l.value->>'quantity')::numeric, (l.value->>'unit_price')::numeric,
         coalesce(l.value->>'batch', ''), nullif(l.value->>'expiry_date', '')::date
  from jsonb_array_elements(p_lines) with ordinality as l(value, ord);

  if exists (
    select 1 from public.wh_receipt_lines rl
    join public.wh_articles a on a.id = rl.article_id
    where rl.receipt_id = v_id and a.tenant_id <> p_tenant_id
  ) then
    raise exception 'wh_create_receipt: article not found for this tenant' using errcode = '23503';
  end if;

  return v_id;
end;
$$;

revoke all on function public.wh_create_receipt(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.wh_create_receipt(uuid, jsonb, jsonb) to service_role;

-- 0015 — Correcting a receiving document: header and lines replaced in ONE
-- transaction, so stock (derived from lines) is never seen half-edited.
-- Same tenant checks as wh_create_receipt (0007). The original file stays attached.

create or replace function public.wh_update_receipt(
  p_tenant_id  uuid,
  p_receipt_id uuid,
  p_receipt    jsonb,
  p_lines      jsonb
) returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'wh_update_receipt: at least one line is required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.wh_counterparties where id = (p_receipt->>'supplier_id')::uuid and tenant_id = p_tenant_id)
     or not exists (select 1 from public.wh_warehouses where id = (p_receipt->>'warehouse_id')::uuid and tenant_id = p_tenant_id) then
    raise exception 'wh_update_receipt: supplier or warehouse not found for this tenant' using errcode = '23503';
  end if;

  update public.wh_receipts set
    doc_type     = coalesce(p_receipt->>'doc_type', 'Фактура'),
    number       = p_receipt->>'number',
    doc_date     = (p_receipt->>'doc_date')::date,
    due_date     = nullif(p_receipt->>'due_date', '')::date,
    supplier_id  = (p_receipt->>'supplier_id')::uuid,
    warehouse_id = (p_receipt->>'warehouse_id')::uuid,
    vat_rate     = coalesce((p_receipt->>'vat_rate')::numeric, 20),
    status       = coalesce(p_receipt->>'status', 'Чернова'),
    notes        = coalesce(p_receipt->>'notes', '')
  where id = p_receipt_id and tenant_id = p_tenant_id;
  if not found then
    raise exception 'wh_update_receipt: receipt not found for this tenant' using errcode = 'P0002';
  end if;

  delete from public.wh_receipt_lines where receipt_id = p_receipt_id and tenant_id = p_tenant_id;
  insert into public.wh_receipt_lines (tenant_id, receipt_id, line_no, article_id, quantity, unit_price, batch, expiry_date)
  select p_tenant_id, p_receipt_id, l.ord::int, (l.value->>'article_id')::uuid,
         (l.value->>'quantity')::numeric, (l.value->>'unit_price')::numeric,
         coalesce(l.value->>'batch', ''), nullif(l.value->>'expiry_date', '')::date
  from jsonb_array_elements(p_lines) with ordinality as l(value, ord);

  if exists (
    select 1 from public.wh_receipt_lines rl
    join public.wh_articles a on a.id = rl.article_id
    where rl.receipt_id = p_receipt_id and a.tenant_id <> p_tenant_id
  ) then
    raise exception 'wh_update_receipt: article not found for this tenant' using errcode = '23503';
  end if;
end;
$$;

revoke all on function public.wh_update_receipt(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.wh_update_receipt(uuid, uuid, jsonb, jsonb) to service_role;

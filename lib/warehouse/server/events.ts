import 'server-only';
import { createHash } from 'node:crypto';
import type { z } from 'zod';
import type { Identity } from '@/lib/auth/session';
import { getTenantId } from '@/lib/rag/tenant';
import { eventMaterial, sofiaDate, type EventMaterial } from '../events';
import { isConfirmableEvent } from '../inbox';
import { matchRecipe, salesRequirements, salesWarnings } from '../sales';
import { getInboxItem } from './inbox';
import { loadRecipeGraph } from './recipes';
import { db, fail, WarehouseError } from './repo';
import type { EventDraftBody } from './schemas';

export type EventDraft = z.infer<typeof EventDraftBody>;
const changed = 'Сметката се промени. Прегледайте новите количества, преди да потвърдите.';
const closed = 'Това събитие вече е обработено.';
const invalid = (message: string) => new WarehouseError('INVALID', message);

async function receivingWarehouses() {
  const t = await getTenantId();
  const { data, error } = await db().from('wh_warehouses').select('id,code,name')
    .eq('tenant_id', t).eq('active', true).contains('operations', ['Приемане']).order('code');
  if (error) fail('event warehouses', error);
  return data ?? [];
}

async function eventResult(id: string) {
  const t = await getTenantId();
  const c = db();
  const [event, lines, requests] = await Promise.all([
    c.from('wh_events').select('event_date,guests,note,reserve_pct,materials,warehouse_id')
      .eq('tenant_id', t).eq('id', id).single(),
    c.from('wh_event_lines').select('recipe_name,recipe_code,unit,quantity')
      .eq('tenant_id', t).eq('event_id', id).order('line_no'),
    c.from('wh_purchase_requests').select('id,article_id,quantity,ordered_quantity,status')
      .eq('tenant_id', t).eq('event_id', id).order('article_id'),
  ]);
  if (event.error) fail('event', event.error);
  if (lines.error) fail('event menu', lines.error);
  if (requests.error) fail('event requests', requests.error);
  const { data: warehouse, error } = await c.from('wh_warehouses').select('code,name')
    .eq('tenant_id', t).eq('id', event.data.warehouse_id).single();
  if (error) fail('event warehouse', error);
  return { ...event.data, warehouse, materials: event.data.materials as unknown as EventMaterial[],
    lines: lines.data, requests: requests.data };
}

export async function loadEvent(id: string) {
  const item = await getInboxItem(id);
  if (item.kind !== 'event_order') throw invalid('Този запис не е поръчка за събитие.');
  if (item.status === 'confirmed') return { status: 'confirmed' as const, item, result: await eventResult(id) };
  if (!isConfirmableEvent(item.kind, item.status)) return { status: 'closed' as const, item };
  const [graph, warehouses] = await Promise.all([loadRecipeGraph(), receivingWarehouses()]);
  const active = Object.values(graph.recipes).filter(r => r.status !== 'Неактивна').sort((a,b) => a.code.localeCompare(b.code,'bg'));
  const recipes = active.map(({ id, code, name, unit, status }) => ({ id, code, name, unit, status }));
  const suggestions = (item.event?.lines ?? []).map(l => ({
    ...matchRecipe(l.name, l.ourRecipe, active), name: l.name, quantity: l.quantity,
  }));
  return { status: 'open' as const, item, recipes, suggestions, warehouses, today: sofiaDate() };
}
export type EventView = Awaited<ReturnType<typeof loadEvent>>;

/** Both preview and confirmation recalculate against this firm's current graph and stock. */
export async function previewEvent(id: string, draft: EventDraft) {
  const item = await getInboxItem(id);
  if (!isConfirmableEvent(item.kind, item.status)) throw new WarehouseError('CONFLICT', closed);
  if (draft.date < sofiaDate()) throw invalid('Изберете днешна или бъдеща дата за събитието.');
  const [graph, warehouses, t] = await Promise.all([loadRecipeGraph(), receivingWarehouses(), getTenantId()]);
  if (!warehouses.some(w => w.id === draft.warehouseId)) throw invalid('Изберете активен склад за приемане.');
  const lines = draft.lines.map(l => ({ ...l, writtenName: '' }));
  for (const l of lines) {
    const recipe = graph.recipes[l.recipeId];
    if (!recipe || recipe.status === 'Неактивна') throw invalid('Проверете избраните рецепти.');
  }
  const requirements = salesRequirements(graph, lines);
  if (requirements.errors.length) throw invalid(requirements.errors[0].message);
  if (!requirements.materials.length) throw invalid('Избраните рецепти нямат складови артикули.');
  const warnings = salesWarnings(graph, lines).map(w => w.replace('преди изписване', 'преди потвърждение'));
  const qty = new Map(requirements.materials.map(m => [m.articleId, m.quantity]));
  const { data, error } = await db().rpc('wh_event_supply', {
    p_tenant_id: t, p_date: draft.date, p_ids: [...qty.keys()],
  });
  if (error) fail('event supply', error);
  if (data.length !== qty.size) throw invalid('Има неактивен или липсващ артикул. Проверете рецептите.');
  const materials = data.map(s => eventMaterial(s, qty.get(s.article_id)!, draft.reserve))
    .sort((a,b) => b.missing - a.missing || a.name.localeCompare(b.name, 'bg'));
  if (materials.some(m => !Number.isFinite(m.proposed) || m.proposed >= 1e11 || m.required <= 0))
    throw invalid('Проверете количествата в менюто и рецептите.');
  const fingerprint = createHash('sha256').update(JSON.stringify([id, draft, materials, warnings])).digest('hex');
  return { materials, warnings, fingerprint };
}
export type EventPreview = Awaited<ReturnType<typeof previewEvent>>;

export async function confirmEvent(id: string, draft: EventDraft, fingerprint: string, identity: Identity | null) {
  const t = await getTenantId();
  if (!identity || identity.role !== 'admin' || identity.tenantId !== t) throw invalid('Невалиден администратор.');
  const preview = await previewEvent(id, draft);
  if (preview.fingerprint !== fingerprint) throw new WarehouseError('CONFLICT', changed);
  const { lines, ...event } = draft;
  const { error } = await db().rpc('wh_create_event_from_inbox', {
    p_tenant_id: t, p_item_id: id, p_event: event, p_lines: lines,
    p_materials: preview.materials, p_user_id: identity.userId,
  });
  if (error) {
    if (error.message.includes('wh_inbox_state')) throw new WarehouseError('CONFLICT', closed);
    if (error.message.includes('wh_event_changed')) throw new WarehouseError('CONFLICT', changed);
    if (error.message.includes('wh_inbox_not_found')) throw new WarehouseError('NOT_FOUND', 'Записът не е намерен.');
    if (error.message.includes('wh_event_ref')) throw invalid('Проверете датата, склада, рецептите и артикулите.');
    fail('confirm event', error);
  }
  return id;
}

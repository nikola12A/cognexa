import 'server-only';
import { getTenantId } from '@/lib/rag/tenant';
import { currentIdentity } from '@/lib/auth/session';
import { db, fail, WarehouseError } from './repo';
import type {
  LossBasis, LossType, NormSourceType, NormStatus, ProcessStage, WasteNorm,
} from '../recipes';

/**
 * Module 2, stage 2 — the norm directory's only door to the database. Service role,
 * server only, so EVERY query filters tenant_id explicitly.
 *
 * The change journal (wh_waste_norm_history) for norms is written by a DATABASE
 * trigger on every insert/update, so it cannot be skipped; this file only reads it.
 * The one exception is a manual firm value typed on a recipe line, journaled here
 * (logLineOverrides). Norms are never deleted (status „Неактивна“ instead) and they
 * never move stock.
 */

type DbError = { code?: string; message?: string; details?: string };
type Page<T> = PromiseLike<{ data: T[] | null; error: DbError | null }>;

const PAGE = 1000;
async function all<T>(context: string, page: (from: number, to: number) => Page<T>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) fail(context, error);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

type NormRow = {
  id: string; article_id: string | null; product_group: string; stage: string; loss_type: string; basis: string;
  percent: number | string; start_state: string; end_state: string; unit_basis: string; source_type: string;
  doc_name: string; publisher: string; doc_version: string; introduced_on: string | null; valid_from: string | null;
  valid_to: string | null; status: string; note: string; created_by_name: string; updated_by_name: string;
  created_at: string; updated_at: string;
};

const toNorm = (r: NormRow): WasteNorm => ({
  id: r.id, articleId: r.article_id, productGroup: r.product_group, stage: r.stage as ProcessStage,
  lossType: r.loss_type as LossType, basis: r.basis as LossBasis, percent: Number(r.percent),
  startState: r.start_state, endState: r.end_state, unitBasis: r.unit_basis, sourceType: r.source_type as NormSourceType,
  docName: r.doc_name, publisher: r.publisher, docVersion: r.doc_version, introducedOn: r.introduced_on,
  validFrom: r.valid_from, validTo: r.valid_to, status: r.status as NormStatus, note: r.note,
  createdByName: r.created_by_name, updatedByName: r.updated_by_name, createdAt: r.created_at, updatedAt: r.updated_at,
});

export type NormInput = Omit<WasteNorm, 'id' | 'createdByName' | 'updatedByName' | 'createdAt' | 'updatedAt'>;

const normToDb = (n: NormInput) => ({
  article_id: n.articleId, product_group: n.articleId ? '' : n.productGroup.trim(), stage: n.stage, loss_type: n.lossType,
  basis: n.basis, percent: n.percent, start_state: n.startState, end_state: n.endState, unit_basis: n.unitBasis,
  source_type: n.sourceType, doc_name: n.docName, publisher: n.publisher, doc_version: n.docVersion,
  introduced_on: n.introducedOn, valid_from: n.validFrom, valid_to: n.validTo, status: n.status, note: n.note,
});

export type NormHistoryEntry = {
  action: 'create' | 'update' | 'status' | 'line_override';
  field: string; oldValue: string; newValue: string; changedByName: string; changedAt: string;
};

async function identity() {
  const who = await currentIdentity();
  if (!who) throw new WarehouseError('INVALID', 'Няма вписан потребител.');
  return who;
}

function mapWriteError(context: string, error: DbError): never {
  if (error.code === '23514') throw new WarehouseError('INVALID', 'Невалиден процент или период на валидност.');
  if (error.code === '23503') throw new WarehouseError('INVALID', 'Артикулът не е намерен.');
  fail(context, error);
}

/* ------------------------------------------------------------------ norms */

export async function loadNorms(): Promise<WasteNorm[]> {
  const t = await getTenantId();
  const c = db();
  const rows = await all('load waste norms', (a, b) => c.from('wh_waste_norms').select('*').eq('tenant_id', t).order('id').range(a, b));
  return (rows as NormRow[]).map(toNorm);
}

export async function loadNormWithHistory(id: string): Promise<{ norm: WasteNorm; history: NormHistoryEntry[] }> {
  const t = await getTenantId();
  const c = db();
  const [normRes, historyRes] = await Promise.all([
    c.from('wh_waste_norms').select('*').eq('tenant_id', t).eq('id', id).maybeSingle(),
    c.from('wh_waste_norm_history').select('action, field, old_value, new_value, changed_by_name, changed_at').eq('tenant_id', t).eq('norm_id', id).order('changed_at', { ascending: false }).order('id', { ascending: false }).limit(500),
  ]);
  if (normRes.error) fail('load waste norm', normRes.error);
  if (historyRes.error) fail('load waste norm history', historyRes.error);
  if (!normRes.data) throw new WarehouseError('NOT_FOUND', 'Нормата не е намерена.');
  return {
    norm: toNorm(normRes.data as NormRow),
    history: (historyRes.data ?? []).map((h) => ({
      action: h.action as NormHistoryEntry['action'], field: h.field, oldValue: h.old_value, newValue: h.new_value,
      changedByName: h.changed_by_name, changedAt: h.changed_at,
    })),
  };
}

export async function createNorm(input: NormInput): Promise<string> {
  const t = await getTenantId();
  const who = await identity();
  const { data, error } = await db().from('wh_waste_norms').insert({ ...normToDb(input), tenant_id: t, created_by: who.userId, created_by_name: who.name, updated_by: who.userId, updated_by_name: who.name }).select('id').single();
  if (error) mapWriteError('create waste norm', error);
  return (data as { id: string }).id;
}

export async function updateNorm(id: string, input: NormInput): Promise<void> {
  const t = await getTenantId();
  const who = await identity();
  const { data, error } = await db().from('wh_waste_norms').update({ ...normToDb(input), updated_by: who.userId, updated_by_name: who.name }).eq('tenant_id', t).eq('id', id).select('id');
  if (error) mapWriteError('update waste norm', error);
  if (!data || data.length === 0) throw new WarehouseError('NOT_FOUND', 'Нормата не е намерена.');
}

/* ------------------------------------------------------------------ profile */

export async function loadFoodServiceProfile(): Promise<boolean> {
  const t = await getTenantId();
  const { data, error } = await db().from('tenants').select('food_service_profile').eq('id', t).maybeSingle();
  if (error) fail('load food-service profile', error);
  return Boolean(data?.food_service_profile);
}

export async function setFoodServiceProfile(on: boolean): Promise<void> {
  const t = await getTenantId();
  const { error } = await db().from('tenants').update({ food_service_profile: on }).eq('id', t);
  if (error) fail('set food-service profile', error);
}

/* ------------------------------------------------------------------ recipe-line overrides */

export type LineOverride = { recipeId: string; normId: string | null; field: string; oldValue: string; newValue: string };

/** Journal of manual firm values typed on recipe lines (who, when, what replaced what). */
export async function logLineOverrides(rows: LineOverride[]): Promise<void> {
  if (rows.length === 0) return;
  const t = await getTenantId();
  const who = await identity();
  const { error } = await db().from('wh_waste_norm_history').insert(rows.map((r) => ({ tenant_id: t, action: 'line_override', recipe_id: r.recipeId, norm_id: r.normId, field: r.field, old_value: r.oldValue, new_value: r.newValue, changed_by: who.userId, changed_by_name: who.name })));
  if (error) fail('log line overrides', error);
}

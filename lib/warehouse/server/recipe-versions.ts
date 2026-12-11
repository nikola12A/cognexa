import 'server-only';
import { getTenantId } from '@/lib/rag/tenant';
import { currentIdentity, type Identity } from '@/lib/auth/session';
import { db, fail, WarehouseError } from './repo';
import { loadDeliveryPrices, loadRecipeGraph } from './recipes';
import {
  buildCalculationSnapshot, costRecipe, reachableRecipes, round6, sameRecipeContent, snapshotFromGraph,
  type ArticleLabel, type CalculationSnapshot, type NormHistoryRow, type RecipeGraph, type RecipeSnapshot,
  type RecipeVersion, type SavedCalculation, type VersionRef,
} from '../recipes';

/**
 * Module 2, stage 3 — recipe versions, saved calculations and the change journal's
 * door to the database. Service role, server only, so EVERY query filters tenant_id
 * explicitly. Versions and calculations are append-only (the database refuses any
 * UPDATE); nothing here moves stock.
 *
 * A saved calculation is computed HERE from the database's own state — the browser
 * only sends the quantity and an optional note, never totals, prices or versions.
 */

type DbError = { code?: string; message?: string; details?: string };
type Page<T> = PromiseLike<{ data: T[] | null; error: DbError | null }>;

/** PostgREST caps a response (1000 rows by default) — read everything in pages. */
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

type VersionRow = {
  id: string; recipe_id: string; version_no: number; snapshot: unknown; change_note: string;
  created_by_name: string; created_at: string;
};
const toVersion = (r: VersionRow): RecipeVersion => ({
  id: r.id, recipeId: r.recipe_id, versionNo: Number(r.version_no), snapshot: r.snapshot as RecipeSnapshot,
  changeNote: r.change_note, createdByName: r.created_by_name, createdAt: r.created_at,
});

type CalcRow = {
  id: string; recipe_id: string; recipe_version_id: string; version_no: number; target_qty: number | string;
  total: number | string; per_unit: number | string; complete: boolean; snapshot: unknown; note: string;
  created_by_name: string; created_at: string;
};
const CALC_COLUMNS = 'id, recipe_id, recipe_version_id, version_no, target_qty, total, per_unit, complete, snapshot, note, created_by_name, created_at';
const toCalc = (r: CalcRow): SavedCalculation => ({
  id: r.id, recipeId: r.recipe_id, recipeVersionId: r.recipe_version_id, versionNo: Number(r.version_no),
  targetQty: Number(r.target_qty), total: Number(r.total), perUnit: Number(r.per_unit), complete: r.complete,
  snapshot: r.snapshot as CalculationSnapshot, note: r.note, createdByName: r.created_by_name, createdAt: r.created_at,
});

/* ------------------------------------------------------------------ reads */

/** Code / name / unit / category of every article of the firm (labels for snapshots and reports). */
export async function loadArticleLabels(): Promise<Record<string, ArticleLabel>> {
  const t = await getTenantId();
  const c = db();
  const rows = await all('load article labels', (a, b) => c.from('wh_articles').select('id, code, name, unit, category').eq('tenant_id', t).order('id').range(a, b));
  const out: Record<string, ArticleLabel> = {};
  for (const r of rows) out[r.id] = { code: r.code, name: r.name, unit: r.unit, category: r.category ?? '' };
  return out;
}

/** Every version of one structure, newest first, with its snapshot. */
export async function listVersions(recipeId: string): Promise<RecipeVersion[]> {
  const t = await getTenantId();
  const c = db();
  const rows = await all('list recipe versions', (a, b) => c.from('wh_recipe_versions').select('id, recipe_id, version_no, snapshot, change_note, created_by_name, created_at').eq('tenant_id', t).eq('recipe_id', recipeId).order('version_no', { ascending: false }).range(a, b));
  return (rows as VersionRow[]).map(toVersion);
}

/** The latest version number of every structure of the firm (no snapshots). */
export async function loadLatestVersions(): Promise<Record<string, VersionRef>> {
  const t = await getTenantId();
  const c = db();
  const rows = await all('load latest versions', (a, b) => c.from('wh_recipe_versions').select('id, recipe_id, version_no, created_at, created_by_name').eq('tenant_id', t).order('id').range(a, b));
  const out: Record<string, VersionRef> = {};
  for (const r of rows) {
    const cur = out[r.recipe_id];
    if (!cur || Number(r.version_no) > cur.versionNo) {
      out[r.recipe_id] = { versionId: r.id, versionNo: Number(r.version_no), createdAt: r.created_at, createdByName: r.created_by_name };
    }
  }
  return out;
}

/** Saved calculations of one structure, newest first. */
export async function listCalculations(recipeId: string): Promise<SavedCalculation[]> {
  const t = await getTenantId();
  const c = db();
  const rows = await all('list recipe calculations', (a, b) => c.from('wh_recipe_calculations').select(CALC_COLUMNS).eq('tenant_id', t).eq('recipe_id', recipeId).order('created_at', { ascending: false }).order('id').range(a, b));
  return (rows as CalcRow[]).map(toCalc);
}

export async function latestCalculation(recipeId: string): Promise<SavedCalculation | null> {
  const t = await getTenantId();
  const { data, error } = await db().from('wh_recipe_calculations').select(CALC_COLUMNS).eq('tenant_id', t).eq('recipe_id', recipeId).order('created_at', { ascending: false }).limit(1);
  if (error) fail('load latest calculation', error);
  const row = (data ?? [])[0] as CalcRow | undefined;
  return row ? toCalc(row) : null;
}

/**
 * Norm-history rows relevant to one structure: changes of the norms it uses (now or in
 * any version / saved calculation) and the manual values typed on its lines.
 */
export async function loadRecipeJournalSources(recipeId: string, normIds: string[]): Promise<NormHistoryRow[]> {
  const t = await getTenantId();
  const c = db();
  const cols = 'id, norm_id, action, field, old_value, new_value, changed_by_name, changed_at';
  type H = { id: number; norm_id: string | null; action: string; field: string; old_value: string; new_value: string; changed_by_name: string; changed_at: string };
  const [byNorm, overrides] = await Promise.all([
    normIds.length
      ? all('load norm history for recipe', (a, b) => c.from('wh_waste_norm_history').select(cols).eq('tenant_id', t).in('norm_id', normIds).order('id').range(a, b))
      : Promise.resolve([]),
    all('load line overrides for recipe', (a, b) => c.from('wh_waste_norm_history').select(cols).eq('tenant_id', t).eq('action', 'line_override').eq('recipe_id', recipeId).order('id').range(a, b)),
  ]);
  const seen = new Set<number>();
  const out: NormHistoryRow[] = [];
  for (const h of [...(byNorm as H[]), ...(overrides as H[])]) {
    if (seen.has(h.id)) continue;
    seen.add(h.id);
    out.push({
      normId: h.norm_id, action: h.action, field: h.field, oldValue: h.old_value, newValue: h.new_value,
      changedByName: h.changed_by_name, changedAt: h.changed_at,
    });
  }
  return out;
}

/* ------------------------------------------------------------------ writes */

/**
 * Make sure every structure in `ids` has a version equal to its CURRENT state, and
 * return the version refs. A structure saved by older code (which did not version)
 * gets its missing version here, noted as automatic.
 */
export async function ensureCurrentVersions(graph: RecipeGraph, ids: string[], identity: Identity): Promise<Record<string, VersionRef>> {
  if (ids.length === 0) return {};
  const t = await getTenantId();
  const c = db();
  const rows = await all('load versions for calculation', (a, b) => c.from('wh_recipe_versions').select('id, recipe_id, version_no, snapshot, change_note, created_by_name, created_at').eq('tenant_id', t).in('recipe_id', ids).order('version_no', { ascending: false }).order('id').range(a, b));
  const latest = new Map<string, RecipeVersion>();
  for (const v of (rows as VersionRow[]).map(toVersion)) {
    const cur = latest.get(v.recipeId);
    if (!cur || v.versionNo > cur.versionNo) latest.set(v.recipeId, v);
  }
  const out: Record<string, VersionRef> = {};
  for (const id of ids) {
    const cur = latest.get(id);
    if (cur && sameRecipeContent(cur.snapshot, snapshotFromGraph(graph, id))) {
      out[id] = { versionId: cur.id, versionNo: cur.versionNo, createdAt: cur.createdAt, createdByName: cur.createdByName };
      continue;
    }
    const { data, error } = await c.rpc('wh_snapshot_recipe_version', {
      p_tenant_id: t, p_recipe_id: id, p_note: 'Автоматична версия — при запис на калкулация',
      p_user_id: identity.userId, p_user_name: identity.name,
    });
    if (error) {
      if (error.code === 'P0002') throw new WarehouseError('NOT_FOUND', 'Структурата не е намерена.');
      fail('snapshot recipe version', error);
    }
    const v = data as unknown as { version_id: string; version_no: number };
    out[id] = { versionId: v.version_id, versionNo: Number(v.version_no), createdByName: identity.name };
  }
  return out;
}

/** „Запиши калкулация“: computed on the server from the database's state and stored frozen. */
export async function saveCalculation(recipeId: string, targetQty: number, note: string): Promise<SavedCalculation> {
  const identity = await currentIdentity();
  if (!identity) throw new WarehouseError('INVALID', 'Няма вписан потребител.');
  const t = await getTenantId();
  const graph = await loadRecipeGraph();
  if (!graph.recipes[recipeId]) throw new WarehouseError('NOT_FOUND', 'Структурата не е намерена.');
  const ids = reachableRecipes(graph, recipeId);
  const [versions, prices, articles] = await Promise.all([
    ensureCurrentVersions(graph, ids, identity), loadDeliveryPrices(), loadArticleLabels(),
  ]);
  let node;
  try {
    node = costRecipe(graph, recipeId, targetQty, prices);
  } catch (e) {
    throw new WarehouseError('INVALID', (e as Error).message);
  }
  const snapshot = buildCalculationSnapshot({ node, graph, articles, versions });
  const root = versions[recipeId];
  const { data, error } = await db().from('wh_recipe_calculations').insert({ tenant_id: t, recipe_id: recipeId, recipe_version_id: root.versionId, version_no: root.versionNo, target_qty: targetQty, total: round6(node.total), per_unit: round6(node.perUnit), complete: node.complete, snapshot: JSON.parse(JSON.stringify(snapshot)), note: note.trim(), created_by: identity.userId, created_by_name: identity.name }).select(CALC_COLUMNS).single();
  if (error) {
    if (error.code === '23503') throw new WarehouseError('CONFLICT', 'Структурата или версията ѝ вече не съществува. Опреснете страницата.');
    fail('save calculation', error);
  }
  return toCalc(data as CalcRow);
}

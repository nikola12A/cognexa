import 'server-only';
import { getTenantId } from '@/lib/rag/tenant';
import { currentIdentity } from '@/lib/auth/session';
import { db, fail, WarehouseError } from './repo';
import { logLineOverrides, type LineOverride } from './waste-norms';
import {
  cycleMessage, findCyclePath, lastDeliveryPrices, lossText, normLabel, rowToLine, STAGE_LABELS, validateLosses,
  type DeliveryPrice, type DeliveryRow, type LineLoss, type NormSourceType, type NormStatus,
  type Recipe, type RecipeGraph, type RecipeLine, type RecipeStatus, type SnapshotLineRow,
} from '../recipes';

/**
 * Module 2, stage 1 — the recipes' only door to the database. Service role, server
 * only, so EVERY query filters tenant_id explicitly (no RLS safety net for the
 * service role). Saving a structure writes ONLY wh_recipes / wh_recipe_lines:
 * a recipe never moves stock.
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

const num = (v: number | string | null) => (v === null ? 0 : Number(v));

/* ------------------------------------------------------------------ reads */

export async function loadRecipeGraph(): Promise<RecipeGraph> {
  const t = await getTenantId();
  const c = db();
  const [recipes, lines] = await Promise.all([
    all('load recipes', (a, b) => c.from('wh_recipes').select('*').eq('tenant_id', t).order('id').range(a, b)),
    all('load recipe lines', (a, b) => c.from('wh_recipe_lines').select('*').eq('tenant_id', t).order('id').range(a, b)),
  ]);

  const graph: RecipeGraph = { recipes: {}, lines: {} };
  for (const r of recipes) {
    graph.recipes[r.id] = {
      id: r.id, code: r.code, name: r.name, category: r.category, description: r.description, unit: r.unit,
      outputQty: num(r.output_qty), status: r.status as RecipeStatus,
    };
    graph.lines[r.id] = [];
  }
  const sorted = [...lines].sort((x, y) => x.position - y.position);
  for (const l of sorted) {
    const list = graph.lines[l.recipe_id];
    if (!list) continue;
    // The SAME mapping the version snapshots use (stage 3), so live and history never differ.
    const line = rowToLine(l as unknown as SnapshotLineRow);
    if (line) list.push(line);
  }
  return graph;
}

/**
 * Last delivery price per article. Every receiving document counts, whatever its
 * status — stock already counts every receipt, so the price follows the same rule.
 */
export async function loadDeliveryPrices(): Promise<Record<string, DeliveryPrice>> {
  return lastDeliveryPrices(await loadDeliveryRows());
}

/** Every receipt line of the firm, flattened with its receipt's date / number / supplier (the raw input of the prices). */
export async function loadDeliveryRows(): Promise<DeliveryRow[]> {
  const t = await getTenantId();
  const c = db();
  const [lines, receipts, suppliers] = await Promise.all([
    all('load receipt lines', (a, b) => c.from('wh_receipt_lines').select('article_id, quantity, unit_price, line_no, receipt_id').eq('tenant_id', t).order('id').range(a, b)),
    all('load receipts', (a, b) => c.from('wh_receipts').select('id, number, doc_date, created_at, supplier_id').eq('tenant_id', t).order('id').range(a, b)),
    all('load suppliers', (a, b) => c.from('wh_counterparties').select('id, name').eq('tenant_id', t).order('id').range(a, b)),
  ]);
  const receiptById = new Map(receipts.map((r) => [r.id, r]));
  const supplierName = new Map(suppliers.map((s) => [s.id, s.name]));
  const rows: DeliveryRow[] = [];
  for (const l of lines) {
    const r = receiptById.get(l.receipt_id);
    if (!r) continue;
    rows.push({
      articleId: l.article_id, quantity: num(l.quantity), unitPrice: num(l.unit_price), lineNo: l.line_no,
      docDate: r.doc_date, docNumber: r.number, receiptCreatedAt: r.created_at, supplierName: supplierName.get(r.supplier_id) ?? '',
      receiptId: r.id,
    });
  }
  return rows;
}

/* ------------------------------------------------------------------ writes */

const lineToDb = (l: RecipeLine) =>
  l.kind === 'article'
    ? { kind: l.kind, article_id: l.articleId, quantity: l.quantity, note: l.note, qty_mode: l.qtyMode ?? 'gross', losses: l.losses ?? [] }
    : l.kind === 'recipe' ? { kind: l.kind, child_recipe_id: l.childRecipeId, quantity: l.quantity, note: l.note }
      : { kind: l.kind, name: l.name, unit: l.unit, rate: l.rate, quantity: l.quantity, note: l.note };

/**
 * Create (id = null) or replace a structure: header, lines AND its new immutable version
 * in ONE transaction (wh_save_recipe_v2). Returns the id and the new version number.
 */
export async function saveRecipe(
  id: string | null, recipe: Omit<Recipe, 'id'>, lines: RecipeLine[], changeNote = '',
): Promise<{ id: string; versionNo: number }> {
  const t = await getTenantId();
  const identity = await currentIdentity();
  const graph = await loadRecipeGraph();
  if (id !== null && !graph.recipes[id]) throw new WarehouseError('NOT_FOUND', 'Структурата не е намерена.');

  for (const l of lines) {
    if (l.kind === 'recipe' && !graph.recipes[l.childRecipeId]) throw new WarehouseError('INVALID', 'Вложената структура не е намерена.');
  }
  const articleIds = [...new Set(lines.flatMap((l) => (l.kind === 'article' ? [l.articleId] : [])))];
  const articleById = new Map<string, { name: string; code: string }>();
  if (articleIds.length) {
    const { data, error } = await db().from('wh_articles').select('id, name, code').eq('tenant_id', t).in('id', articleIds);
    if (error) fail('check recipe articles', error);
    if ((data ?? []).length !== articleIds.length) throw new WarehouseError('INVALID', 'Артикулът не е намерен.');
    for (const a of data ?? []) articleById.set(a.id, { name: a.name, code: a.code });
  }

  // Stage 2: waste / yield stages. The same stage twice is refused here too, not only in the UI.
  for (const l of lines) {
    if (l.kind !== 'article' || !l.losses) continue;
    const msg = validateLosses(l.losses);
    if (msg) throw new WarehouseError('INVALID', msg);
  }
  const normIds = [...new Set(lines.flatMap((l) => (l.kind === 'article'
    ? (l.losses ?? []).flatMap((x) => [x.normId, x.replacedNormId ?? null]).filter((v): v is string => Boolean(v))
    : [])))];
  const normById = new Map<string, { basis: string; percent: number; source_type: string; doc_name: string; publisher: string; doc_version: string; status: string }>();
  if (normIds.length) {
    const { data, error } = await db().from('wh_waste_norms').select('id, basis, percent, source_type, doc_name, publisher, doc_version, status').eq('tenant_id', t).in('id', normIds);
    if (error) fail('check recipe norms', error);
    if ((data ?? []).length !== normIds.length) throw new WarehouseError('INVALID', 'Нормата не е намерена.');
    for (const n of data ?? []) normById.set(n.id, { ...n, percent: Number(n.percent) });
  }
  const overrides = lines.some((l) => l.kind === 'article' && (l.losses ?? []).some((x) => x.source === 'manual'));
  // Always re-stamp: a browser can never supply who/when for a manual value.
  const stamped = stampManualLosses(
    lines, id === null ? [] : graph.lines[id] ?? [], recipe.code, articleById, normById, overrides ? identity : null,
  );
  lines = stamped.lines;

  if (id !== null) {
    // The UI already hides unsafe choices; this names the exact path for anything that gets through.
    const path = findCyclePath(graph, id, lines);
    if (path) throw new WarehouseError('CONFLICT', cycleMessage(path, graph));
  }

  const { data, error } = await db().rpc('wh_save_recipe_v2', {
    p_tenant_id: t,
    // null is a valid SQL argument here (= create); the generated type does not know that.
    p_recipe_id: id as string,
    p_recipe: {
      code: recipe.code, name: recipe.name, category: recipe.category, description: recipe.description,
      unit: recipe.unit, output_qty: recipe.outputQty, status: recipe.status,
    },
    p_lines: lines.map(lineToDb),
    p_note: changeNote.trim() || (id === null ? 'Създадена' : ''),
    // null is a valid SQL argument (no signed-in user); the generated type does not know that.
    p_user_id: (identity?.userId ?? null) as string,
    p_user_name: identity?.name ?? '',
  });
  if (error) {
    if ((error.message ?? '').includes('wh_recipe_cycle')) throw new WarehouseError('CONFLICT', 'Циклично влагане — структура не може да съдържа себе си.');
    if (error.code === 'P0002') throw new WarehouseError('NOT_FOUND', 'Структурата не е намерена.');
    fail('save recipe', error);
  }
  const saved = data as unknown as { recipe_id: string; version_id: string; version_no: number };
  const recipeId = saved.recipe_id;
  if (stamped.journal.length) await logLineOverrides(stamped.journal.map((j) => ({ ...j, recipeId })));
  return { id: recipeId, versionNo: Number(saved.version_no) };
}

/**
 * Manual firm values on recipe lines: who / when is stamped HERE (never trusted from
 * the browser). An unchanged manual value keeps its original stamp; a new or changed
 * one gets the current user and time and a journal row (old → new).
 */
function stampManualLosses(
  lines: RecipeLine[],
  saved: RecipeLine[],
  recipeCode: string,
  articleById: Map<string, { name: string; code: string }>,
  normById: Map<string, { basis: string; percent: number; source_type: string; doc_name: string; publisher: string; doc_version: string; status: string }>,
  who: { name: string } | null,
): { lines: RecipeLine[]; journal: Omit<LineOverride, 'recipeId'>[] } {
  const savedLoss = new Map<string, LineLoss>();
  for (const l of saved) {
    if (l.kind !== 'article') continue;
    for (const x of l.losses ?? []) savedLoss.set(`${l.articleId}|${x.stage}`, x);
  }
  const now = new Date().toISOString();
  const journal: Omit<LineOverride, 'recipeId'>[] = [];
  const out = lines.map((l): RecipeLine => {
    if (l.kind !== 'article' || !l.losses) return l;
    const losses = l.losses.map((x): LineLoss => {
      const { manualBy: _b, manualAt: _a, ...base } = x;
      if (x.source !== 'manual') return { ...base, replacedNormId: null };
      const prev = savedLoss.get(`${l.articleId}|${x.stage}`);
      if (prev && prev.source === 'manual' && prev.basis === x.basis && prev.percent === x.percent) {
        return { ...base, normId: null, manualBy: prev.manualBy, manualAt: prev.manualAt };
      }
      const replaced = x.replacedNormId ? normById.get(x.replacedNormId) : undefined;
      const oldValue = prev
        ? `${lossText(prev)} · ${prev.normLabel}`
        : replaced
          ? `${lossText({ basis: replaced.basis as LineLoss['basis'], percent: replaced.percent })} · ${normLabel({
            sourceType: replaced.source_type as NormSourceType, docName: replaced.doc_name, publisher: replaced.publisher,
            docVersion: replaced.doc_version, status: replaced.status as NormStatus,
          })}`
          : '—';
      const art = articleById.get(l.articleId);
      journal.push({
        normId: x.replacedNormId ?? null,
        field: `${recipeCode} · ${art ? `${art.name} (${art.code})` : l.articleId} · ${STAGE_LABELS[x.stage]}`,
        oldValue,
        newValue: `${lossText(x)} · ръчно въведена`,
      });
      return { ...base, normId: null, normLabel: 'Ръчно въведена', manualBy: who?.name ?? '', manualAt: now };
    });
    return { ...l, losses };
  });
  return { lines: out, journal };
}

export async function deleteRecipe(id: string): Promise<void> {
  const t = await getTenantId();
  const graph = await loadRecipeGraph();
  const parents = Object.entries(graph.lines)
    .filter(([pid, lines]) => pid !== id && lines.some((l) => l.kind === 'recipe' && l.childRecipeId === id))
    .map(([pid]) => graph.recipes[pid]);
  if (parents.length) {
    const names = parents.map((p) => `${p.name} (${p.code})`).join(', ');
    throw new WarehouseError('CONFLICT', `Структурата е вложена в: ${names}. Първо я премахнете оттам.`);
  }
  const { data, error } = await db().from('wh_recipes').delete().eq('tenant_id', t).eq('id', id).select('id');
  if (error) {
    if (error.code === '23503') throw new WarehouseError('CONFLICT', 'Структурата е вложена в друга структура. Първо я премахнете оттам.');
    fail('delete recipe', error);
  }
  if (!data || data.length === 0) throw new WarehouseError('NOT_FOUND', 'Структурата не е намерена.');
}

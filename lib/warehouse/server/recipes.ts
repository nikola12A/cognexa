import 'server-only';
import { getTenantId } from '@/lib/rag/tenant';
import { db, fail, WarehouseError } from './repo';
import {
  cycleMessage, findCyclePath, lastDeliveryPrices,
  type DeliveryPrice, type DeliveryRow, type NonStockKind, type Recipe, type RecipeGraph, type RecipeLine, type RecipeStatus,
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
    const quantity = num(l.quantity);
    if (l.kind === 'article' && l.article_id) list.push({ kind: 'article', articleId: l.article_id, quantity, note: l.note });
    else if (l.kind === 'recipe' && l.child_recipe_id) list.push({ kind: 'recipe', childRecipeId: l.child_recipe_id, quantity, note: l.note });
    else list.push({ kind: l.kind as NonStockKind, name: l.name, unit: l.unit, rate: num(l.rate), quantity, note: l.note });
  }
  return graph;
}

/**
 * Last delivery price per article. Every receiving document counts, whatever its
 * status — stock already counts every receipt, so the price follows the same rule.
 */
export async function loadDeliveryPrices(): Promise<Record<string, DeliveryPrice>> {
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
    });
  }
  return lastDeliveryPrices(rows);
}

/* ------------------------------------------------------------------ writes */

const lineToDb = (l: RecipeLine) =>
  l.kind === 'article' ? { kind: l.kind, article_id: l.articleId, quantity: l.quantity, note: l.note }
    : l.kind === 'recipe' ? { kind: l.kind, child_recipe_id: l.childRecipeId, quantity: l.quantity, note: l.note }
      : { kind: l.kind, name: l.name, unit: l.unit, rate: l.rate, quantity: l.quantity, note: l.note };

/** Create (id = null) or replace a structure: header and lines in ONE transaction (wh_save_recipe). */
export async function saveRecipe(id: string | null, recipe: Omit<Recipe, 'id'>, lines: RecipeLine[]): Promise<string> {
  const t = await getTenantId();
  const graph = await loadRecipeGraph();
  if (id !== null && !graph.recipes[id]) throw new WarehouseError('NOT_FOUND', 'Структурата не е намерена.');

  for (const l of lines) {
    if (l.kind === 'recipe' && !graph.recipes[l.childRecipeId]) throw new WarehouseError('INVALID', 'Вложената структура не е намерена.');
  }
  const articleIds = [...new Set(lines.flatMap((l) => (l.kind === 'article' ? [l.articleId] : [])))];
  if (articleIds.length) {
    const { data, error } = await db().from('wh_articles').select('id').eq('tenant_id', t).in('id', articleIds);
    if (error) fail('check recipe articles', error);
    if ((data ?? []).length !== articleIds.length) throw new WarehouseError('INVALID', 'Артикулът не е намерен.');
  }

  if (id !== null) {
    // The UI already hides unsafe choices; this names the exact path for anything that gets through.
    const path = findCyclePath(graph, id, lines);
    if (path) throw new WarehouseError('CONFLICT', cycleMessage(path, graph));
  }

  const { data, error } = await db().rpc('wh_save_recipe', {
    p_tenant_id: t,
    // null is a valid SQL argument here (= create); the generated type does not know that.
    p_recipe_id: id as string,
    p_recipe: {
      code: recipe.code, name: recipe.name, category: recipe.category, description: recipe.description,
      unit: recipe.unit, output_qty: recipe.outputQty, status: recipe.status,
    },
    p_lines: lines.map(lineToDb),
  });
  if (error) {
    if ((error.message ?? '').includes('wh_recipe_cycle')) throw new WarehouseError('CONFLICT', 'Циклично влагане — структура не може да съдържа себе си.');
    if (error.code === 'P0002') throw new WarehouseError('NOT_FOUND', 'Структурата не е намерена.');
    fail('save recipe', error);
  }
  return data as string;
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

import 'server-only';
import type { Identity } from '@/lib/auth/session';
import type { Json } from '@/lib/database.types';
import { getTenantId } from '@/lib/rag/tenant';
import { KIND_LABELS as COMPONENT_KIND_LABELS, type Recipe, type RecipeGraph } from '../recipes';
import {
  belowMinimum, matchRecipe, planSalesIssue, saleNote, salesRequirements, salesWarnings,
  type RecipeMatchHow, type SaleLineInput, type SalesArticlePlan,
} from '../sales';
import type { StockIssue } from '../types';
import { getInboxItem, type InboxItem } from './inbox';
import { loadRecipeGraph } from './recipes';
import { db, fail, loadState, WarehouseError, type WarehouseState } from './repo';

/**
 * Automation stage 2 — „Продажби → изписване по рецепта“, the server side. Service role, so EVERY
 * query here filters tenant_id explicitly. The proposal is computed by the pure lib/warehouse/sales.ts
 * for BOTH the preview and the confirmation (D-D): the confirmation never trusts client quantities,
 * it re-computes and hands the rows to ONE database function (wh_create_sale_from_inbox).
 */

export type SaleDraft = { date: string; warehouseId: string; lines: { recipeId: string; quantity: number; writtenName: string }[] };

export type SalesSuggestion = {
  writtenName: string; quantity: number | null; unit: string | null; recipeId: string | null; how: RecipeMatchHow | null;
};

export type SalesContext = {
  item: InboxItem;
  recipes: Recipe[];
  suggestions: SalesSuggestion[];
  date: string | null;
  warehouses: { id: string; code: string; name: string }[];
};

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function salesItem(itemId: string): Promise<InboxItem> {
  const item = await getInboxItem(itemId);
  if (item.kind !== 'sales') throw new WarehouseError('INVALID', 'Този запис не е продажба.');
  return item;
}

async function issueWarehouses(): Promise<{ id: string; code: string; name: string }[]> {
  const t = await getTenantId();
  const { data, error } = await db().from('wh_warehouses').select('id, code, name, active, operations').eq('tenant_id', t).order('code');
  if (error) fail('sales warehouses', error);
  return (data ?? [])
    .filter((w) => w.active && (w.operations as string[]).includes('Изписване'))
    .map((w) => ({ id: w.id, code: w.code, name: w.name }));
}

const byCode = (a: Recipe, b: Recipe) => a.code.localeCompare(b.code, 'bg');

/** What the page needs to start: the item, every recipe (with status), the matched suggestions, warehouses. */
export async function loadSalesContext(itemId: string): Promise<SalesContext> {
  const item = await salesItem(itemId);
  const [graph, warehouses] = await Promise.all([loadRecipeGraph(), issueWarehouses()]);
  const recipes = Object.values(graph.recipes).sort(byCode);
  const suggestions = (item.sales?.lines ?? []).map((l) => {
    const m = matchRecipe(l.name, l.ourRecipe, recipes);
    return { writtenName: l.name, quantity: l.quantity, unit: l.unit, recipeId: m.recipeId, how: m.how };
  });
  return { item, recipes, suggestions, date: item.sales?.date ?? null, warehouses };
}

export type SalesPreview = {
  perArticle: (SalesArticlePlan & { name: string; code: string; unit: string })[];
  resources: { kind: string; kindLabel: string; name: string; unit: string; quantity: number }[];
  warnings: string[];
  errors: string[];
  blocking: boolean;
  rows: Omit<StockIssue, 'id'>[];
};

type Computed = { preview: SalesPreview; graph: RecipeGraph; lines: SaleLineInput[] };

async function compute(itemId: string, draft: SaleDraft): Promise<Computed> {
  await salesItem(itemId);
  const [graph, state] = await Promise.all([loadRecipeGraph(), loadState()]);
  const wh = state.warehouses.find((w) => w.id === draft.warehouseId);
  if (!wh || !wh.active || !wh.operations.includes('Изписване')) {
    throw new WarehouseError('INVALID', 'Изберете склад, в който е разрешено изписване.');
  }
  const lines: SaleLineInput[] = draft.lines.map((l) => ({
    recipeId: l.recipeId, quantity: round3(l.quantity) > 0 ? round3(l.quantity) : null, writtenName: l.writtenName,
  }));
  const req = salesRequirements(graph, lines);
  const label = (i: number) => lines[i].writtenName.trim() || graph.recipes[lines[i].recipeId ?? '']?.name || `ред ${i + 1}`;
  const errors = req.errors.map((e) => `Ред „${label(e.index)}“: ${e.message}`);
  lines.forEach((l, i) => { if (l.quantity === null) errors.push(`Ред „${label(i)}“: липсва количество.`); });
  const names = Object.fromEntries(state.articles.map((a) => [a.id, a.name]));
  const plan = planSalesIssue({
    materials: req.materials, invoices: state.invoices, issues: state.issues,
    warehouseId: draft.warehouseId, date: draft.date, note: saleNote(draft.date), names,
  });
  if (!errors.length && plan.rows.length === 0) errors.push('Рецептите нямат складови артикули — няма какво да се изпише.');
  const art = new Map(state.articles.map((a) => [a.id, a]));
  const expired = plan.perArticle
    .filter((p) => p.expiredSkipped > 0)
    .map((p) => `„${names[p.articleId] ?? p.articleId}“: ${p.expiredSkipped} е с изтекъл срок — не се изписва при продажба.`);
  return {
    graph,
    lines,
    preview: {
      perArticle: plan.perArticle.map((p) => ({
        ...p, name: art.get(p.articleId)?.name ?? '—', code: art.get(p.articleId)?.code ?? '', unit: art.get(p.articleId)?.unit ?? '',
      })),
      resources: req.resources.map((r) => ({
        kind: r.kind, kindLabel: COMPONENT_KIND_LABELS[r.kind], name: r.name, unit: r.unit, quantity: r.quantity,
      })),
      warnings: [...salesWarnings(graph, lines), ...plan.info, ...expired],
      errors,
      blocking: errors.length > 0,
      rows: plan.rows,
    },
  };
}

/** The proposed issue for a draft. READ ONLY — nothing is written. */
export async function previewSale(itemId: string, draft: SaleDraft): Promise<SalesPreview> {
  return (await compute(itemId, draft)).preview;
}

/** Re-compute (never trusting the client) and write sale + lines + issues + inbox status in ONE transaction. */
export async function confirmSale(itemId: string, draft: SaleDraft, identity: Identity | null): Promise<string> {
  const { preview, graph, lines } = await compute(itemId, draft);
  if (preview.blocking) throw new WarehouseError('INVALID', preview.errors[0]);
  const t = await getTenantId();
  const p_lines = lines.map((l, i) => {
    const r = graph.recipes[l.recipeId as string];
    return {
      line_no: i + 1, recipe_id: r.id, recipe_code: r.code, recipe_name: r.name, unit: r.unit,
      written_name: l.writtenName.slice(0, 200), quantity: l.quantity,
    };
  });
  const p_issues = preview.rows.map((r) => ({
    article_id: r.articleId, batch: r.batch, quantity: r.quantity, issue_date: r.date, note: r.note,
  }));
  const uid = identity?.userId;
  const { data, error } = await db().rpc('wh_create_sale_from_inbox', {
    p_tenant_id: t, p_item_id: itemId,
    p_sale: { sale_date: draft.date, warehouse_id: draft.warehouseId, note: saleNote(draft.date) } as Json,
    p_lines: p_lines as unknown as Json,
    p_issues: p_issues as unknown as Json,
    p_user_id: (uid && UUID.test(uid) ? uid : null) as string,
    p_user_name: identity?.name ?? '',
  });
  if (error) {
    const msg = error.message ?? '';
    if (/wh_inbox_state/.test(msg)) throw new WarehouseError('CONFLICT', 'Тази продажба вече е изписана или отхвърлена.');
    if (/wh_inbox_not_found/.test(msg)) throw new WarehouseError('NOT_FOUND', 'Записът от Входящата кутия не е намерен.');
    if (/wh_sale_ref/.test(msg)) throw new WarehouseError('INVALID', 'Свързан запис (склад, рецепта или артикул) не е намерен.');
    fail('create sale from inbox', error);
  }
  console.info('[SKLAD] sale from inbox item=%s issues=%d', itemId, p_issues.length);
  return data as string;
}

export type SaleResult = {
  sale: { id: string; date: string; warehouseId: string; warehouseName: string; note: string; createdByName: string; createdAt: string };
  lines: { lineNo: number; recipeId: string | null; recipeCode: string; recipeName: string; unit: string; writtenName: string; quantity: number }[];
  issued: { articleId: string; name: string; code: string; unit: string; batch: string; expiryDate: string; quantity: number }[];
  belowMinimum: {
    articleId: string; name: string; unit: string; sellable: number; minStock: number;
    request: { status: string; automatic: boolean } | null;
  }[];
};

/** What a confirmed sale did — rebuilt from the stored rows, so re-opening the page shows the same panel. */
export async function saleResult(itemId: string, state?: WarehouseState): Promise<SaleResult> {
  const item = await getInboxItem(itemId);
  if (!item.saleId) throw new WarehouseError('NOT_FOUND', 'Тази продажба още не е изписана.');
  const t = await getTenantId();
  const c = db();
  const [sh, sl, si] = await Promise.all([
    c.from('wh_sales').select('id, sale_date, warehouse_id, note, created_by_name, created_at').eq('tenant_id', t).eq('id', item.saleId).maybeSingle(),
    c.from('wh_sale_lines').select('line_no, recipe_id, recipe_code, recipe_name, unit, written_name, quantity').eq('tenant_id', t).eq('sale_id', item.saleId).order('line_no'),
    c.from('wh_stock_issues').select('article_id, batch, quantity').eq('tenant_id', t).eq('sale_id', item.saleId).order('created_at'),
  ]);
  if (sh.error) fail('load sale', sh.error);
  if (sl.error) fail('load sale lines', sl.error);
  if (si.error) fail('load sale issues', si.error);
  const head = sh.data;
  if (!head) throw new WarehouseError('NOT_FOUND', 'Продажбата не е намерена.');
  const s = state ?? (await loadState());
  const art = new Map(s.articles.map((a) => [a.id, a]));
  const wh = s.warehouses.find((w) => w.id === head.warehouse_id);
  const expiry = (articleId: string, batch: string) => {
    if (!batch) return '';
    for (const inv of s.invoices) {
      if (inv.warehouseId !== head.warehouse_id) continue;
      const l = inv.lines.find((x) => x.articleId === articleId && x.batch === batch);
      if (l) return l.expiryDate;
    }
    return '';
  };
  const issued = (si.data ?? []).map((r) => ({
    articleId: r.article_id, name: art.get(r.article_id)?.name ?? '—', code: art.get(r.article_id)?.code ?? '',
    unit: art.get(r.article_id)?.unit ?? '', batch: r.batch, expiryDate: expiry(r.article_id, r.batch), quantity: Number(r.quantity),
  }));
  const below = belowMinimum(s, issued.map((x) => x.articleId)).map((b) => {
    const open = s.requests
      .filter((r) => r.articleId === b.articleId && (r.status === 'Чакаща' || r.status === 'Поръчана'))
      .sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0];
    return {
      ...b, name: art.get(b.articleId)?.name ?? '—', unit: art.get(b.articleId)?.unit ?? '',
      request: open ? { status: open.status, automatic: open.requestedRole === 'system' } : null,
    };
  });
  return {
    sale: {
      id: head.id, date: head.sale_date, warehouseId: head.warehouse_id, warehouseName: wh ? `${wh.code} · ${wh.name}` : '—',
      note: head.note, createdByName: head.created_by_name, createdAt: head.created_at,
    },
    lines: (sl.data ?? []).map((l) => ({
      lineNo: l.line_no, recipeId: l.recipe_id, recipeCode: l.recipe_code, recipeName: l.recipe_name, unit: l.unit,
      writtenName: l.written_name, quantity: Number(l.quantity),
    })),
    issued,
    belowMinimum: below,
  };
}

/** Planned vs actual: how much of a recipe was sold through the inbox in [from, to] (both inclusive). */
export async function soldQuantity(recipeId: string, from: string, to: string): Promise<{ quantity: number; sales: number }> {
  const t = await getTenantId();
  const c = db();
  const { data: lines, error } = await c.from('wh_sale_lines').select('sale_id, quantity').eq('tenant_id', t).eq('recipe_id', recipeId).limit(5000);
  if (error) fail('sold quantity lines', error);
  const ids = [...new Set((lines ?? []).map((l) => l.sale_id))];
  if (!ids.length) return { quantity: 0, sales: 0 };
  const { data: sales, error: e2 } = await c.from('wh_sales').select('id').eq('tenant_id', t).in('id', ids).gte('sale_date', from).lte('sale_date', to);
  if (e2) fail('sold quantity sales', e2);
  const inPeriod = new Set((sales ?? []).map((s) => s.id));
  const quantity = (lines ?? []).filter((l) => inPeriod.has(l.sale_id)).reduce((s, l) => s + Number(l.quantity), 0);
  return { quantity: round3(quantity), sales: inPeriod.size };
}

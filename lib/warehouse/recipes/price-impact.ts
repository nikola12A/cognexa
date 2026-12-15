/**
 * Automation stage 1 — what a new delivery did to prices and to recipe costs. Pure, deterministic, no AI.
 *
 * "Before" and "after" are always taken around ONE receiving document, using the same ordering as
 * prices.ts (document date, then receipt creation time, then line number):
 *   before = last delivery prices from the rows strictly before that receipt,
 *   after  = last delivery prices from the rows up to and including it.
 * That is stable for old receipts too, and equals the live change when the receipt is the newest.
 *
 * Imports only from this folder, so it runs in the browser AND in node --test.
 */
import { costRecipe } from './cost';
import { lastDeliveryPrices } from './prices';
import { RecipeCycleError, type DeliveryPrice, type DeliveryRow, type RecipeGraph } from './types';

export type PriceChange = {
  articleId: string;
  /** null = there was no earlier delivery of this article. */
  before: number | null;
  after: number;
  /** after − before; null when there is no before. */
  delta: number | null;
  /** Percent change; null when there is no before (or it was 0). */
  pct: number | null;
  kind: 'up' | 'down' | 'new';
  /** The receipt the new price came from. */
  receiptId?: string;
  docDate: string;
  docNumber: string;
  supplierName: string;
};

export type RecipeImpact = {
  recipeId: string;
  code: string;
  name: string;
  unit: string;
  /** Cost per ONE unit of output, EUR without VAT. */
  before: number;
  after: number;
  delta: number;
  /** null when the "before" calculation was incomplete (a component had no price yet). */
  pct: number | null;
  /** |pct| ≥ 5. */
  significant: boolean;
  /** A changed article had no price before — the "before" cost is missing that component. */
  newPrice: boolean;
  /** The "after" calculation still lacks a price somewhere. */
  incompleteAfter: boolean;
};

export type PriceShift = {
  before: Record<string, DeliveryPrice>;
  after: Record<string, DeliveryPrice>;
  changes: PriceChange[];
};

export const SIGNIFICANT_PCT = 5;
const EPS = 1e-9;

type Key = { docDate: string; receiptCreatedAt: string };
const earlier = (a: Key, b: Key): boolean =>
  a.docDate !== b.docDate ? a.docDate < b.docDate : a.receiptCreatedAt < b.receiptCreatedAt;

const laterRow = (a: DeliveryRow, b: DeliveryRow): boolean =>
  a.docDate !== b.docDate ? a.docDate > b.docDate
    : a.receiptCreatedAt !== b.receiptCreatedAt ? a.receiptCreatedAt > b.receiptCreatedAt
      : a.lineNo > b.lineNo;

function change(articleId: string, before: DeliveryPrice | undefined, after: DeliveryPrice): PriceChange | null {
  const base = {
    articleId, after: after.unitPrice, receiptId: after.receiptId,
    docDate: after.docDate, docNumber: after.docNumber, supplierName: after.supplierName,
  };
  if (!before) return { ...base, before: null, delta: null, pct: null, kind: 'new' };
  const delta = after.unitPrice - before.unitPrice;
  if (Math.abs(delta) < EPS) return null;
  return {
    ...base, before: before.unitPrice, delta,
    pct: before.unitPrice > 0 ? (delta / before.unitPrice) * 100 : null,
    kind: delta > 0 ? 'up' : 'down',
  };
}

/** The price changes ONE receipt caused (historically stable: compared with what came just before it). */
export function receiptPriceShift(rows: readonly DeliveryRow[], receiptId: string): PriceShift {
  const own = rows.filter((r) => r.receiptId === receiptId);
  if (!own.length) return { before: {}, after: {}, changes: [] };
  const key: Key = { docDate: own[0].docDate, receiptCreatedAt: own[0].receiptCreatedAt };
  const prior = rows.filter((r) => r.receiptId !== receiptId && earlier(r, key));
  const before = lastDeliveryPrices(prior);
  const after = lastDeliveryPrices([...prior, ...own]);
  const changes: PriceChange[] = [];
  const seen = new Set<string>();
  for (const r of own) {
    if (seen.has(r.articleId)) continue;
    seen.add(r.articleId);
    const c = change(r.articleId, before[r.articleId], after[r.articleId]);
    if (c) changes.push(c);
  }
  return { before, after, changes };
}

/**
 * Recent changes: every article whose LATEST receipt was entered (receiptCreatedAt) at or after `sinceIso`,
 * compared with its price just before that receipt. `after` is today's last-delivery map; `before` is the
 * same map with those articles rolled back one receipt — so it can be fed straight into recipeImpacts.
 */
export function recentPriceShift(rows: readonly DeliveryRow[], sinceIso: string): PriceShift {
  const after = lastDeliveryPrices(rows);
  const before: Record<string, DeliveryPrice> = { ...after };
  const latest = new Map<string, DeliveryRow>();
  for (const r of rows) {
    const cur = latest.get(r.articleId);
    if (!cur || laterRow(r, cur)) latest.set(r.articleId, r);
  }
  const changes: PriceChange[] = [];
  for (const [articleId, last] of latest) {
    if (last.receiptCreatedAt < sinceIso) continue;
    const prior = rows.filter((r) => r.articleId === articleId
      && (last.receiptId ? r.receiptId !== last.receiptId : true)
      && earlier(r, last));
    const prev = lastDeliveryPrices(prior)[articleId];
    if (prev) before[articleId] = prev; else delete before[articleId];
    const c = change(articleId, prev, after[articleId]);
    if (c) changes.push(c);
    else before[articleId] = after[articleId];
  }
  return { before, after, changes };
}

/** Every structure that uses any of these articles, directly or through nested structures. Cycle-safe. */
export function recipesUsingArticles(graph: RecipeGraph, articleIds: readonly string[]): string[] {
  const wanted = new Set(articleIds);
  const parents = new Map<string, string[]>();
  const found: string[] = [];
  const visited = new Set<string>();
  const queue: string[] = [];
  for (const [recipeId, lines] of Object.entries(graph.lines)) {
    for (const l of lines) {
      if (l.kind === 'recipe') {
        const list = parents.get(l.childRecipeId) ?? [];
        if (!list.includes(recipeId)) list.push(recipeId);
        parents.set(l.childRecipeId, list);
      } else if (l.kind === 'article' && wanted.has(l.articleId) && !visited.has(recipeId)) {
        visited.add(recipeId);
        queue.push(recipeId);
      }
    }
  }
  while (queue.length) {
    const id = queue.shift() as string;
    if (graph.recipes[id]) found.push(id);
    for (const p of parents.get(id) ?? []) {
      if (visited.has(p)) continue;
      visited.add(p);
      queue.push(p);
    }
  }
  return found;
}

/**
 * Per-unit cost of every affected structure before and after. Changes under half a cent are dropped.
 * Sorted by |pct| (unknown pct last), then by |delta|.
 */
export function recipeImpacts(
  graph: RecipeGraph,
  before: Record<string, DeliveryPrice>,
  after: Record<string, DeliveryPrice>,
  changedArticleIds: readonly string[],
): RecipeImpact[] {
  const out: RecipeImpact[] = [];
  for (const id of recipesUsingArticles(graph, changedArticleIds)) {
    const r = graph.recipes[id];
    const qty = r.outputQty > 0 ? r.outputQty : 1;
    let b, a;
    try {
      b = costRecipe(graph, id, qty, before);
      a = costRecipe(graph, id, qty, after);
    } catch (e) {
      if (e instanceof RecipeCycleError) continue;
      if (e instanceof Error && e.message === 'Липсва вложена структура') continue;
      throw e;
    }
    const delta = a.perUnit - b.perUnit;
    if (Math.abs(delta) < 0.005) continue;
    const newPrice = b.missingArticleIds.some((m) => changedArticleIds.includes(m));
    const pct = b.complete && b.perUnit > 0 ? (delta / b.perUnit) * 100 : null;
    out.push({
      recipeId: id, code: r.code, name: r.name, unit: r.unit,
      before: b.perUnit, after: a.perUnit, delta, pct,
      significant: pct !== null && Math.abs(pct) >= SIGNIFICANT_PCT,
      newPrice, incompleteAfter: !a.complete,
    });
  }
  return out.sort((x, y) => {
    if (x.pct === null && y.pct !== null) return 1;
    if (y.pct === null && x.pct !== null) return -1;
    const d = Math.abs(y.pct ?? 0) - Math.abs(x.pct ?? 0);
    return d !== 0 ? d : Math.abs(y.delta) - Math.abs(x.delta);
  });
}

const money = new Intl.NumberFormat('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct1 = new Intl.NumberFormat('bg-BG', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** 6,29 */
export const formatMoney = (n: number): string => money.format(n);
/** +3,5 % / −2,1 % */
export function formatPct(p: number): string {
  const sign = p > 0 ? '+' : p < 0 ? '−' : '';
  return `${sign}${pct1.format(Math.abs(p))} %`;
}

function item(i: RecipeImpact): string {
  const prices = `${i.name} ${formatMoney(i.before)} → ${formatMoney(i.after)} €`;
  return i.pct === null ? `${prices} (нова цена)` : `${prices}, ${formatPct(i.pct)}`;
}

/** „Поскъпнаха 2 рецепти: Таратор 6,29 → 6,51 €, +3,5 %; …. Поевтиня 1 рецепта: …“ */
export function impactSummary(impacts: readonly RecipeImpact[]): string {
  const up = impacts.filter((i) => i.delta > 0);
  const down = impacts.filter((i) => i.delta < 0);
  if (!up.length && !down.length) return 'Няма промени в себестойността на рецептите.';
  const parts: string[] = [];
  if (up.length) {
    const head = up.length === 1 ? 'Поскъпна 1 рецепта' : `Поскъпнаха ${up.length} рецепти`;
    parts.push(`${head}: ${up.map(item).join('; ')}`);
  }
  if (down.length) {
    const head = down.length === 1 ? 'Поевтиня 1 рецепта' : `Поевтиняха ${down.length} рецепти`;
    parts.push(`${head}: ${down.map(item).join('; ')}`);
  }
  return parts.join('. ');
}

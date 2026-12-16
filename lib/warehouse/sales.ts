/**
 * Automation stage 2 — „Продажби → изписване по рецепта“. PURE: no I/O, no server guard, no model calls —
 * runs in the browser, on the server and in node --test.
 *
 * One source of truth for the proposal (D-D): the server runs these for BOTH the preview and the
 * confirmation, so what a human approved is what gets written. Nothing here re-implements recipe
 * math or FEFO — scaling, losses and nesting come from `explode`, batches from `computeBatches`,
 * allocation from `allocateFefo` (the same rule as /warehouse/stock/issue with reason Продажба).
 */
import { explode, round6, type Explosion, type Recipe, type RecipeGraph } from './recipes';
import { allocateFefo, computeBatches, stockByArticle, type Allocation } from './stock';
import { ARTICLE_MATCH_THRESHOLD, nameSimilarity, normaliseName } from './match';
import type { Article, Invoice, StockIssue } from './types';

export type SaleLineInput = { recipeId: string | null; quantity: number | null; writtenName: string };

export type RecipeMatchHow = 'ai' | 'code' | 'name' | 'fuzzy';

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/* ------------------------------------------------------------------ matching */

/** Common stem of two words: „таратори“ / „таратора“ / „таратор“ are the same dish. */
function sameStem(a: string, b: string): boolean {
  if (a === b) return true;
  const min = Math.min(a.length, b.length);
  if (min < 4) return false;
  let i = 0;
  while (i < min && a[i] === b[i]) i++;
  return i >= 4 && i >= min - 2 && Math.max(a.length, b.length) - i <= 3;
}

/** Dice over words where a plural / article ending still counts as the same word. */
function stemSimilarity(a: string, b: string): number {
  const A = [...new Set(normaliseName(a).split(' ').filter((w) => w.length >= 2))];
  const B = [...new Set(normaliseName(b).split(' ').filter((w) => w.length >= 2))];
  if (!A.length || !B.length) return 0;
  let common = 0;
  const used = new Set<number>();
  for (const x of A) {
    const j = B.findIndex((y, k) => !used.has(k) && sameStem(x, y));
    if (j >= 0) { used.add(j); common++; }
  }
  return (2 * common) / (A.length + B.length);
}

/** Of several equally good recipes: the single active one, or none (conservative). */
function pickOne(cands: Recipe[]): Recipe | null {
  if (cands.length === 1) return cands[0];
  const active = cands.filter((r) => r.status === 'Активна');
  return active.length === 1 ? active[0] : null;
}

function byCodeOrName(value: string, recipes: Recipe[]): { recipe: Recipe; by: 'code' | 'name' } | null {
  const v = value.trim();
  if (!v) return null;
  const code = pickOne(recipes.filter((r) => r.code.trim().toLowerCase() === v.toLowerCase()));
  if (code) return { recipe: code, by: 'code' };
  const n = normaliseName(v);
  if (!n) return null;
  const name = pickOne(recipes.filter((r) => normaliseName(r.name) === n));
  return name ? { recipe: name, by: 'name' } : null;
}

/**
 * Which of our recipes a sold line is. The AI's `ourRecipe` (exact code or name) first; then the
 * written text as a code, as an exact name, and finally a conservative fuzzy match — ambiguous → null.
 */
export function matchRecipe(
  written: string, ourRecipe: string | null, recipes: Recipe[],
): { recipeId: string | null; how: RecipeMatchHow | null } {
  if (ourRecipe) {
    // The model may echo the catalog line „КОД — Име (единица)“: try the whole value, then its parts.
    const parts = [ourRecipe, ...ourRecipe.split(/\s+[—–-]\s+/), ourRecipe.replace(/\s*\([^)]*\)\s*$/, '')];
    for (const p of parts) {
      const hit = byCodeOrName(p.replace(/\s*\([^)]*\)\s*$/, ''), recipes);
      if (hit) return { recipeId: hit.recipe.id, how: 'ai' };
    }
  }
  const w = (written ?? '').trim();
  if (!w) return { recipeId: null, how: null };
  const direct = byCodeOrName(w, recipes);
  if (direct) return { recipeId: direct.recipe.id, how: direct.by };
  for (const token of w.split(/\s+/)) {
    const code = pickOne(recipes.filter((r) => r.code.trim().toLowerCase() === token.toLowerCase()));
    if (code) return { recipeId: code.id, how: 'code' };
  }
  let best = 0;
  let tied: Recipe[] = [];
  for (const r of recipes) {
    const s = Math.max(nameSimilarity(w, r.name), stemSimilarity(w, r.name));
    if (s > best + 1e-9) { best = s; tied = [r]; } else if (Math.abs(s - best) <= 1e-9 && s > 0) tied.push(r);
  }
  if (best < ARTICLE_MATCH_THRESHOLD) return { recipeId: null, how: null };
  const one = pickOne(tied);
  return one ? { recipeId: one.id, how: 'fuzzy' } : { recipeId: null, how: null };
}

/* ------------------------------------------------------------------ requirements */

const validQty = (q: number | null): q is number => typeof q === 'number' && Number.isFinite(q) && q > 0;

/**
 * Every sold line exploded to stock articles at GROSS (losses, nested structures) and summed per
 * article. Lines without a recipe or quantity are skipped here (salesWarnings names them); a line
 * that cannot be exploded (cycle, missing structure) becomes an error, the others still compute.
 */
export function salesRequirements(graph: RecipeGraph, lines: SaleLineInput[]): {
  materials: { articleId: string; quantity: number }[];
  resources: Explosion['resources'];
  errors: { index: number; message: string }[];
} {
  const materials = new Map<string, number>();
  const resources = new Map<string, Explosion['resources'][number]>();
  const errors: { index: number; message: string }[] = [];
  lines.forEach((l, index) => {
    if (!l.recipeId || !validQty(l.quantity)) return;
    if (!graph.recipes[l.recipeId]) { errors.push({ index, message: 'Рецептата не е намерена' }); return; }
    let ex: Explosion;
    try {
      ex = explode(graph, l.recipeId, l.quantity);
    } catch (e) {
      errors.push({ index, message: (e as Error).message });
      return;
    }
    for (const m of ex.materials) materials.set(m.articleId, round6((materials.get(m.articleId) ?? 0) + m.quantity));
    for (const r of ex.resources) {
      const key = JSON.stringify([r.kind, r.name, r.unit, r.rate]);
      const cur = resources.get(key);
      if (cur) cur.quantity = round6(cur.quantity + r.quantity);
      else resources.set(key, { ...r });
    }
  });
  return {
    materials: [...materials].map(([articleId, quantity]) => ({ articleId, quantity })),
    resources: [...resources.values()],
    errors,
  };
}

/* ------------------------------------------------------------------ the proposed issue */

export type SalesArticlePlan = {
  articleId: string;
  /** Gross quantity to issue, 3 decimals. */
  required: number;
  /** Sellable in this warehouse now (expired excluded; a negative pool counts). */
  available: number;
  /** available − required (may be negative). */
  remaining: number;
  /** What no batch covers — issued from the unbatched pool, which goes negative. */
  shortfall: number;
  /** Expired stock that was NOT used (reason Продажба never takes it). */
  expiredSkipped: number;
  allocations: Allocation[];
  level: 'ok' | 'shortage';
};

export function planSalesIssue(input: {
  materials: { articleId: string; quantity: number }[];
  invoices: Invoice[];
  issues: StockIssue[];
  warehouseId: string;
  date: string;
  note: string;
  today?: Date;
  /** Article names for the info messages (optional). */
  names?: Record<string, string>;
}): { rows: Omit<StockIssue, 'id'>[]; perArticle: SalesArticlePlan[]; info: string[] } {
  const today = input.today ?? new Date();
  const batches = computeBatches(input.invoices, input.issues, input.warehouseId);
  const rows: Omit<StockIssue, 'id'>[] = [];
  const perArticle: SalesArticlePlan[] = [];
  const info: string[] = [];
  for (const m of input.materials) {
    const required = round3(m.quantity);
    if (!(required > 0)) {
      info.push(`„${input.names?.[m.articleId] ?? m.articleId}“: количеството е под 0,001 — не се изписва.`);
      continue;
    }
    const mine = batches.filter((b) => b.articleId === m.articleId);
    const st = stockByArticle(mine, today).get(m.articleId);
    const available = round3(st ? st.available - st.expired : 0);
    const expiredSkipped = round3(st?.expired ?? 0);
    const { allocations, shortfall } = allocateFefo(mine, required, { includeExpired: false, today });
    const byBatch = new Map<string, number>();
    for (const a of allocations) if (a.quantity > 0) byBatch.set(a.batch, round3((byBatch.get(a.batch) ?? 0) + a.quantity));
    // Same as the issue screen: what no batch covers comes from the unbatched pool ('' — may go negative).
    if (shortfall > 0) byBatch.set('', round3((byBatch.get('') ?? 0) + shortfall));
    for (const [batch, quantity] of byBatch) {
      if (quantity > 0) {
        rows.push({ date: input.date, warehouseId: input.warehouseId, articleId: m.articleId, batch, quantity, reason: 'Продажба', note: input.note });
      }
    }
    perArticle.push({
      articleId: m.articleId, required, available, remaining: round3(available - required), shortfall, expiredSkipped,
      allocations: allocations.filter((a) => a.quantity > 0), level: shortfall > 0 ? 'shortage' : 'ok',
    });
  }
  return { rows, perArticle, info };
}

/* ------------------------------------------------------------------ warnings */

/** Lines a human must fix, and recipes (also nested ones) that are drafts or inactive. */
export function salesWarnings(graph: RecipeGraph, lines: SaleLineInput[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (id: string, path: Set<string>) => {
    const r = graph.recipes[id];
    if (!r || path.has(id)) return;
    if (!seen.has(id)) {
      seen.add(id);
      if (r.status === 'Чернова') out.push(`Рецептата „${r.name}“ е чернова — проверете я преди изписване.`);
      if (r.status === 'Неактивна') out.push(`Рецептата „${r.name}“ е неактивна.`);
    }
    const next = new Set(path).add(id);
    for (const l of graph.lines[id] ?? []) if (l.kind === 'recipe') walk(l.childRecipeId, next);
  };
  lines.forEach((l, i) => {
    const label = l.writtenName.trim() || (l.recipeId ? graph.recipes[l.recipeId]?.name : '') || `ред ${i + 1}`;
    if (!l.recipeId) out.push(`Ред „${label}“: изберете рецепта.`);
    if (!validQty(l.quantity)) out.push(`Ред „${label}“: липсва количество.`);
    if (l.recipeId) walk(l.recipeId, new Set());
  });
  return out;
}

/* ------------------------------------------------------------------ after the issue */

/**
 * Of the given articles, those whose sellable stock (all warehouses, expired excluded) is below
 * their minimum — the same rule lowStockCandidates files automatic requests by.
 */
export function belowMinimum(
  s: { articles: Article[]; invoices: Invoice[]; issues: StockIssue[] },
  articleIds: string[],
  today: Date = new Date(),
): { articleId: string; sellable: number; minStock: number }[] {
  const stock = stockByArticle(computeBatches(s.invoices, s.issues), today);
  const out: { articleId: string; sellable: number; minStock: number }[] = [];
  for (const id of new Set(articleIds)) {
    const a = s.articles.find((x) => x.id === id);
    if (!a || !a.active || !(a.minStock > 0)) continue;
    const st = stock.get(id);
    const sellable = round3(st ? st.available - st.expired : 0);
    if (sellable < a.minStock) out.push({ articleId: id, sellable, minStock: a.minStock });
  }
  return out;
}

/** The note every issue of a sale carries: „Продажба от Входяща кутия — ДД.ММ.ГГГГ“. */
export function saleNote(dateIso: string): string {
  const [y, m, d] = dateIso.split('-');
  return `Продажба от Входяща кутия — ${d}.${m}.${y}`.slice(0, 500);
}

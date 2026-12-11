/**
 * Module 2, stage 3 — recipe versions („версии и исторически снимки“). Pure.
 * No I/O, no imports outside this folder: runs in the browser AND in node --test.
 *
 * A version is an immutable snapshot of one structure's header + lines, taken by the
 * database (wh_recipe_snapshot) on every save. Its shape is RecipeSnapshot below —
 * the raw row shape, so numerics may arrive as strings ("1.000000").
 * `rowToLine` is THE mapping from a DB line row to a RecipeLine: the live graph
 * loader uses it too, so a snapshot and the live state can never map differently.
 */
import { lossText } from './norms';
import { QTY_MODE_LABELS, STAGE_LABELS, type LineLoss, type QtyMode } from './losses';
import { formatQty6 } from './scale';
import type { NonStockKind, Recipe, RecipeGraph, RecipeLine, RecipeStatus } from './types';

export type SnapshotLineRow = {
  position: number; kind: string; article_id: string | null; child_recipe_id: string | null; name: string; unit: string;
  quantity: number | string; rate: number | string | null; note: string; qty_mode: string; losses: unknown;
};

export type RecipeSnapshot = {
  recipe: {
    id: string; code: string; name: string; category: string; description: string; unit: string;
    output_qty: number | string; status: string;
  };
  lines: SnapshotLineRow[];
};

export type RecipeVersion = {
  id: string; recipeId: string; versionNo: number; snapshot: RecipeSnapshot; changeNote: string;
  createdByName: string; createdAt: string;
};

export type VersionRef = { versionId: string; versionNo: number; createdAt?: string; createdByName?: string };

export type FieldChange = { field: string; label: string; old: string; new: string };
export type LineDiff = { type: 'added' | 'removed' | 'changed'; key: string; label: string; changes: FieldChange[] };
export type VersionDiff = { header: FieldChange[]; lines: LineDiff[]; empty: boolean };

const num = (v: number | string | null | undefined): number => (v === null || v === undefined || v === '' ? 0 : Number(v));

/** A DB line row → RecipeLine. null for a row that cannot be a valid line. */
export function rowToLine(row: SnapshotLineRow): RecipeLine | null {
  const quantity = num(row.quantity);
  const note = row.note ?? '';
  if (row.kind === 'article') {
    if (!row.article_id) return null;
    return {
      kind: 'article', articleId: row.article_id, quantity, note,
      qtyMode: (row.qty_mode === 'net' ? 'net' : 'gross') as QtyMode,
      losses: (Array.isArray(row.losses) ? row.losses : []) as LineLoss[],
    };
  }
  if (row.kind === 'recipe') {
    if (!row.child_recipe_id) return null;
    return { kind: 'recipe', childRecipeId: row.child_recipe_id, quantity, note };
  }
  return { kind: row.kind as NonStockKind, name: row.name ?? '', unit: row.unit ?? '', rate: num(row.rate), quantity, note };
}

export function parseSnapshot(s: RecipeSnapshot): { recipe: Recipe; lines: RecipeLine[] } {
  const h = s.recipe;
  const recipe: Recipe = {
    id: h.id, code: h.code ?? '', name: h.name ?? '', category: h.category ?? '', description: h.description ?? '',
    unit: h.unit ?? '', outputQty: num(h.output_qty), status: h.status as RecipeStatus,
  };
  const lines = [...(s.lines ?? [])]
    .sort((a, b) => a.position - b.position)
    .map(rowToLine)
    .filter((l): l is RecipeLine => l !== null);
  return { recipe, lines };
}

/** The live state of one structure in the same shape the database snapshots. */
export function snapshotFromGraph(graph: RecipeGraph, recipeId: string): RecipeSnapshot {
  const r = graph.recipes[recipeId];
  if (!r) throw new Error('Структурата не е намерена.');
  const lines: SnapshotLineRow[] = (graph.lines[recipeId] ?? []).map((l, i) => {
    const base = { position: i + 1, quantity: l.quantity, note: l.note ?? '' };
    if (l.kind === 'article') {
      return {
        ...base, kind: 'article', article_id: l.articleId, child_recipe_id: null, name: '', unit: '', rate: null,
        qty_mode: l.qtyMode ?? 'gross', losses: (l.losses ?? []).map((x) => ({ ...x })),
      };
    }
    if (l.kind === 'recipe') {
      return { ...base, kind: 'recipe', article_id: null, child_recipe_id: l.childRecipeId, name: '', unit: '', rate: null, qty_mode: 'gross', losses: [] };
    }
    return { ...base, kind: l.kind, article_id: null, child_recipe_id: null, name: l.name, unit: l.unit, rate: l.rate, qty_mode: 'gross', losses: [] };
  });
  return {
    recipe: {
      id: r.id, code: r.code, name: r.name, category: r.category, description: r.description, unit: r.unit,
      output_qty: r.outputQty, status: r.status,
    },
    lines,
  };
}

/* ------------------------------------------------------------------ comparison */

const normLoss = (x: LineLoss) => ({
  stage: x.stage, lossType: x.lossType, basis: x.basis, percent: Number(x.percent), normId: x.normId ?? null,
  source: x.source, normLabel: x.normLabel ?? '', manualBy: x.manualBy ?? null, manualAt: x.manualAt ?? null,
});

function normalise(s: RecipeSnapshot): string {
  const { recipe, lines } = parseSnapshot(s);
  return JSON.stringify({
    header: [recipe.code, recipe.name, recipe.category, recipe.description, recipe.unit, recipe.outputQty, recipe.status],
    lines: lines.map((l) => l.kind === 'article'
      ? ['article', l.articleId, l.quantity, l.note, l.qtyMode ?? 'gross', (l.losses ?? []).map(normLoss)]
      : l.kind === 'recipe'
        ? ['recipe', l.childRecipeId, l.quantity, l.note]
        : [l.kind, l.name, l.unit, l.rate, l.quantity, l.note]),
  });
}

/** True when two snapshots describe the same structure content (ids, key order and numeric strings ignored). */
export function sameRecipeContent(a: RecipeSnapshot, b: RecipeSnapshot): boolean {
  return normalise(a) === normalise(b);
}

const HEADER_FIELDS: { field: keyof Recipe; label: string }[] = [
  { field: 'code', label: 'Код' },
  { field: 'name', label: 'Име' },
  { field: 'category', label: 'Категория' },
  { field: 'description', label: 'Описание' },
  { field: 'unit', label: 'Мярка' },
  { field: 'outputQty', label: 'Добив' },
  { field: 'status', label: 'Статус' },
];

const lossesText = (l: RecipeLine): string =>
  l.kind === 'article' && l.losses && l.losses.length
    ? l.losses.map((x) => `${STAGE_LABELS[x.stage] ?? x.stage} ${lossText(x)}`).join(' → ')
    : '—';

/** Comparable fields of one line, in display order. */
function lineFields(l: RecipeLine): FieldChange[] {
  const f: FieldChange[] = [{ field: 'quantity', label: 'Количество', old: '', new: formatQty6(l.quantity) }];
  if (l.kind === 'article') {
    f.push({ field: 'qty_mode', label: 'Нетно/Брутно', old: '', new: QTY_MODE_LABELS[l.qtyMode ?? 'gross'] });
    f.push({ field: 'losses', label: 'Етапи (фири/добиви)', old: '', new: lossesText(l) });
  } else if (l.kind !== 'recipe') {
    f.push({ field: 'rate', label: 'Ставка, €', old: '', new: formatQty6(l.rate) });
    f.push({ field: 'unit', label: 'Мярка', old: '', new: l.unit });
    f.push({ field: 'name', label: 'Наименование', old: '', new: l.name });
  }
  f.push({ field: 'note', label: 'Бележка', old: '', new: l.note || '—' });
  return f;
}

/** Stable identity of a line within one version: what it is + its occurrence number. */
function keyedLines(lines: RecipeLine[]): { key: string; line: RecipeLine }[] {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const base = line.kind === 'article' ? `article:${line.articleId}`
      : line.kind === 'recipe' ? `recipe:${line.childRecipeId}`
        : `${line.kind}:${line.name}|${line.unit}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { key: `${base}#${n}`, line };
  });
}

/** What changed from `prev` to `next`. prev = null → the first version (every line added). */
export function diffVersions(
  prev: RecipeSnapshot | null, next: RecipeSnapshot, labelOf: (l: RecipeLine) => string,
): VersionDiff {
  const b = parseSnapshot(next);
  const a = prev ? parseSnapshot(prev) : null;
  const header: FieldChange[] = [];
  if (a) {
    for (const { field, label } of HEADER_FIELDS) {
      const o = field === 'outputQty' ? formatQty6(a.recipe.outputQty) : String(a.recipe[field] ?? '');
      const n = field === 'outputQty' ? formatQty6(b.recipe.outputQty) : String(b.recipe[field] ?? '');
      if (o !== n) header.push({ field, label, old: o, new: n });
    }
  }
  const before = new Map(keyedLines(a ? a.lines : []).map((x) => [x.key, x.line]));
  const out: LineDiff[] = [];
  const nextKeys = new Set<string>();
  for (const { key, line } of keyedLines(b.lines)) {
    nextKeys.add(key);
    const old = before.get(key);
    if (!old) {
      out.push({ type: 'added', key, label: labelOf(line), changes: [] });
      continue;
    }
    const of = lineFields(old);
    const nf = lineFields(line);
    const changes: FieldChange[] = [];
    for (const f of nf) {
      const o = of.find((x) => x.field === f.field);
      const ov = o ? o.new : '—';
      if (ov !== f.new) changes.push({ field: f.field, label: f.label, old: ov, new: f.new });
    }
    if (changes.length) out.push({ type: 'changed', key, label: labelOf(line), changes });
  }
  for (const [key, line] of before) {
    if (!nextKeys.has(key)) out.push({ type: 'removed', key, label: labelOf(line), changes: [] });
  }
  return { header, lines: out, empty: header.length === 0 && out.length === 0 };
}

/* ------------------------------------------------------------------ graph helpers */

/** A copy of the graph with ONE structure replaced by a historical version. The input is not mutated. */
export function graphWithVersion(graph: RecipeGraph, recipeId: string, snapshot: RecipeSnapshot): RecipeGraph {
  const { recipe, lines } = parseSnapshot(snapshot);
  return {
    recipes: { ...graph.recipes, [recipeId]: { ...recipe, id: recipeId } },
    lines: { ...graph.lines, [recipeId]: lines },
  };
}

/** recipeId first, then every structure nested in it (any depth) exactly once. Cycle-safe. */
export function reachableRecipes(graph: RecipeGraph, recipeId: string): string[] {
  const out: string[] = [];
  const visited = new Set<string>();
  const walk = (id: string) => {
    if (visited.has(id) || !graph.recipes[id]) return;
    visited.add(id);
    out.push(id);
    for (const l of graph.lines[id] ?? []) if (l.kind === 'recipe') walk(l.childRecipeId);
  };
  walk(recipeId);
  return out;
}

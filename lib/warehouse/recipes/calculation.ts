/**
 * Module 2, stage 3 — saved („записани“) calculations. Pure.
 * No I/O, no imports outside this folder: runs in the browser AND in node --test.
 *
 * A saved calculation is a FROZEN, plain-data copy of one costing: the recipe
 * version, every line with the delivery price it used (document, date, supplier,
 * unit price, без ДДС), the norms applied, the nested structures' versions and the
 * totals. It is built field by field — never by spreading input objects — so a later
 * change to prices, norms or sub-structures cannot reach into it (AC4). The server
 * builds it; the browser only asks for one.
 */
import type { LossBasis, LossType, ProcessStage, QtyMode } from './losses';
import type { ComponentKind, CostLine, CostNode, RecipeGraph } from './types';
import type { VersionRef } from './versions';

export type ArticleLabel = { code: string; name: string; unit: string; category?: string };

export type SnapPrice = {
  receiptId: string | null; docNumber: string; docDate: string; supplierName: string;
  unitPrice: number; quantity: number; vatIncluded: false;
};

export type SnapNorm = {
  stage: ProcessStage; lossType: LossType; basis: LossBasis; percent: number; normId: string | null;
  source: 'norm' | 'manual'; normLabel: string; manualBy?: string; manualAt?: string;
};

export type SnapLine = {
  kind: ComponentKind; refId: string | null; code: string; label: string; unit: string;
  /** Scaled GROSS quantity for stock lines. */
  quantity: number; net: number | null; waste: number | null;
  qtyMode: QtyMode | null; norms: SnapNorm[]; rate: number | null;
  unitCost: number | null; total: number | null; missingPrice: boolean;
  price: SnapPrice | null; child: SnapNode | null; note: string;
};

export type SnapNode = {
  recipeId: string; code: string; name: string; unit: string; versionId: string | null; versionNo: number | null;
  quantity: number; factor: number; total: number; perUnit: number; complete: boolean; lines: SnapLine[];
};

export type CalculationSnapshot = {
  schema: 1;
  targetQty: number;
  root: SnapNode;
  nestedVersions: { recipeId: string; code: string; name: string; versionId: string | null; versionNo: number | null }[];
  missingArticles: { articleId: string; code: string; name: string }[];
  total: number; perUnit: number; complete: boolean;
};

export type SavedCalculation = {
  id: string; recipeId: string; recipeVersionId: string; versionNo: number; targetQty: number;
  total: number; perUnit: number; complete: boolean; snapshot: CalculationSnapshot; note: string;
  createdByName: string; createdAt: string;
};

const n = (x: number | null | undefined): number | null => (x === null || x === undefined ? null : Number(x));

export function buildCalculationSnapshot(input: {
  node: CostNode; graph: RecipeGraph; articles: Record<string, ArticleLabel>; versions: Record<string, VersionRef>;
}): CalculationSnapshot {
  const { graph, articles, versions } = input;
  const nested: CalculationSnapshot['nestedVersions'] = [];
  const rootId = input.node.recipeId;

  const snapLine = (cl: CostLine): SnapLine => {
    const l = cl.line;
    const common = {
      quantity: Number(cl.quantity), unitCost: n(cl.unitCost), total: n(cl.total), missingPrice: Boolean(cl.missingPrice),
      note: String(l.note ?? ''),
    };
    if (l.kind === 'article') {
      const a = articles[l.articleId];
      const norms: SnapNorm[] = (l.losses ?? []).map((x) => {
        const s: SnapNorm = {
          stage: x.stage, lossType: x.lossType, basis: x.basis, percent: Number(x.percent),
          normId: x.normId ?? null, source: x.source, normLabel: String(x.normLabel ?? ''),
        };
        if (x.manualBy) s.manualBy = String(x.manualBy);
        if (x.manualAt) s.manualAt = String(x.manualAt);
        return s;
      });
      const p = cl.price;
      return {
        kind: 'article', refId: l.articleId, code: a ? a.code : '', label: a ? a.name : l.articleId, unit: a ? a.unit : '',
        ...common,
        net: n(cl.net), waste: n(cl.waste), qtyMode: l.qtyMode ?? 'gross', norms, rate: null,
        price: p ? {
          receiptId: p.receiptId ?? null, docNumber: String(p.docNumber ?? ''), docDate: String(p.docDate ?? ''),
          supplierName: String(p.supplierName ?? ''), unitPrice: Number(p.unitPrice), quantity: Number(p.quantity), vatIncluded: false,
        } : null,
        child: null,
      };
    }
    if (l.kind === 'recipe') {
      const r = graph.recipes[l.childRecipeId];
      return {
        kind: 'recipe', refId: l.childRecipeId, code: r ? r.code : '', label: r ? r.name : l.childRecipeId, unit: r ? r.unit : '',
        ...common,
        net: null, waste: null, qtyMode: null, norms: [], rate: null, price: null,
        child: cl.child ? snapNode(cl.child) : null,
      };
    }
    return {
      kind: l.kind, refId: null, code: '', label: String(l.name), unit: String(l.unit),
      ...common,
      net: null, waste: null, qtyMode: null, norms: [], rate: Number(l.rate), price: null, child: null,
    };
  };

  const snapNode = (node: CostNode): SnapNode => {
    const r = graph.recipes[node.recipeId];
    const ref = versions[node.recipeId];
    if (node.recipeId !== rootId && !nested.some((x) => x.recipeId === node.recipeId)) {
      nested.push({
        recipeId: node.recipeId, code: r ? r.code : '', name: r ? r.name : '',
        versionId: ref ? ref.versionId : null, versionNo: ref ? ref.versionNo : null,
      });
    }
    return {
      recipeId: node.recipeId, code: r ? r.code : '', name: r ? r.name : '', unit: r ? r.unit : '',
      versionId: ref ? ref.versionId : null, versionNo: ref ? ref.versionNo : null,
      quantity: Number(node.quantity), factor: Number(node.factor), total: Number(node.total), perUnit: Number(node.perUnit),
      complete: Boolean(node.complete),
      lines: node.lines.map(snapLine),
    };
  };

  const root = snapNode(input.node);
  return {
    schema: 1,
    targetQty: Number(input.node.quantity),
    root,
    nestedVersions: nested,
    missingArticles: input.node.missingArticleIds.map((id) => {
      const a = articles[id];
      return { articleId: id, code: a ? a.code : '', name: a ? a.name : id };
    }),
    total: root.total, perUnit: root.perUnit, complete: root.complete,
  };
}

const round2 = (x: number) => Math.round(x * 100) / 100;
const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** Saved vs live total. `changed` ignores sub-cent float noise unless completeness changed. */
export function costDrift(
  saved: CalculationSnapshot, live: Pick<CostNode, 'total' | 'complete'>,
): { oldTotal: number; newTotal: number; diff: number; pct: number | null; changed: boolean } {
  const oldTotal = Number(saved.total);
  const newTotal = Number(live.total);
  const diff = round6(newTotal - oldTotal);
  const pct = oldTotal === 0 ? null : round2((diff / oldTotal) * 100);
  const changed = Math.abs(diff) >= 0.005 || saved.complete !== live.complete;
  return { oldTotal, newTotal, diff, pct, changed };
}

/** Structures (root or nested) that have a newer version than the one the saved calculation used. */
export function nestedDrift(
  saved: CalculationSnapshot, latest: Record<string, VersionRef>,
): { recipeId: string; code: string; name: string; savedNo: number | null; latestNo: number; isRoot: boolean }[] {
  const all = [
    { recipeId: saved.root.recipeId, code: saved.root.code, name: saved.root.name, versionNo: saved.root.versionNo, isRoot: true },
    ...saved.nestedVersions.map((v) => ({ ...v, isRoot: false })),
  ];
  const out: { recipeId: string; code: string; name: string; savedNo: number | null; latestNo: number; isRoot: boolean }[] = [];
  for (const v of all) {
    const cur = latest[v.recipeId];
    if (!cur) continue;
    if (v.versionNo === null || cur.versionNo > v.versionNo) {
      out.push({ recipeId: v.recipeId, code: v.code, name: v.name, savedNo: v.versionNo, latestNo: cur.versionNo, isRoot: v.isRoot });
    }
  }
  return out;
}

export type CompareRow = {
  key: string; label: string;
  oldQty: number | null; newQty: number | null;
  oldUnitCost: number | null; newUnitCost: number | null;
  oldTotal: number | null; newTotal: number | null;
  diff: number | null;
};

function keyed(lines: SnapLine[]): { key: string; line: SnapLine }[] {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const base = `${line.kind}|${line.refId ?? ''}|${line.refId ? '' : `${line.label}|${line.unit}`}`;
    const k = (seen.get(base) ?? 0) + 1;
    seen.set(base, k);
    return { key: `${base}#${k}`, line };
  });
}

/** Saved vs live, per top-level line (old vs new quantity, unit cost and value). */
export function compareWithLive(saved: CalculationSnapshot, liveSnap: CalculationSnapshot): CompareRow[] {
  const live = new Map(keyed(liveSnap.root.lines).map((x) => [x.key, x.line]));
  const rows: CompareRow[] = [];
  const used = new Set<string>();
  for (const { key, line } of keyed(saved.root.lines)) {
    const now = live.get(key) ?? null;
    if (now) used.add(key);
    rows.push({
      key, label: line.label,
      oldQty: line.quantity, newQty: now ? now.quantity : null,
      oldUnitCost: line.unitCost, newUnitCost: now ? now.unitCost : null,
      oldTotal: line.total, newTotal: now ? now.total : null,
      diff: now && line.total !== null && now.total !== null ? round6(now.total - line.total) : null,
    });
  }
  for (const [key, line] of live) {
    if (used.has(key)) continue;
    rows.push({
      key, label: line.label, oldQty: null, newQty: line.quantity, oldUnitCost: null, newUnitCost: line.unitCost,
      oldTotal: null, newTotal: line.total, diff: null,
    });
  }
  return rows;
}

/** Every line at every depth, depth-first (a sub-structure's lines follow it). */
export function flattenSnapshot(s: CalculationSnapshot): (SnapLine & { depth: number })[] {
  const out: (SnapLine & { depth: number })[] = [];
  const walk = (node: SnapNode, depth: number) => {
    for (const l of node.lines) {
      out.push({ ...l, depth });
      if (l.child) walk(l.child, depth + 1);
    }
  };
  walk(s.root, 0);
  return out;
}

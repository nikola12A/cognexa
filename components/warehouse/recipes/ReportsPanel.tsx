'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  buildCalculationSnapshot, buildJournal, calcCardReport, costRecipe, journalReport, lossReport, normsUsedReport,
  techCardReport,
  type ArticleLabel, type DeliveryPrice, type NormHistoryRow, type RecipeGraph, type RecipeLine, type RecipeVersion,
  type ReportTable, type SavedCalculation, type VersionRef, type WasteNorm,
} from '@/lib/warehouse/recipes';
import { INPUT } from '@/components/warehouse/ui';
import ReportTableView from './ReportTableView';

export const REPORT_OPTIONS = [
  { r: 'tech', label: 'Технологична карта' },
  { r: 'calc', label: 'Калкулационна карта (текуща)' },
  { r: 'losses', label: 'Брутно / нетно / фира' },
  { r: 'norms', label: 'Използвани норми и източници' },
  { r: 'journal', label: 'Журнал на промените' },
] as const;
export type ReportChoice = (typeof REPORT_OPTIONS)[number]['r'];

export type ReportContext = {
  recipeId: string; graph: RecipeGraph; prices: Record<string, DeliveryPrice>; norms: WasteNorm[];
  articles: Record<string, ArticleLabel>; latestVersions: Record<string, VersionRef>;
  versions: RecipeVersion[]; calculations: SavedCalculation[]; normHistory: NormHistoryRow[];
};

export function lineLabelFor(graph: RecipeGraph, articles: Record<string, ArticleLabel>) {
  return (l: RecipeLine) => {
    if (l.kind === 'article') {
      const a = articles[l.articleId];
      return a ? `${a.name} (${a.code})` : 'Непознат артикул';
    }
    if (l.kind === 'recipe') {
      const r = graph.recipes[l.childRecipeId];
      return r ? `${r.name} (${r.code})` : 'Изтрита структура';
    }
    return l.name;
  };
}

/** The same table for the screen, print and CSV. Throws on an invalid quantity (shown by the caller). */
export function buildRecipeReport(r: ReportChoice, qty: number, ctx: ReportContext): ReportTable {
  const { recipeId, graph, prices, norms, articles, latestVersions } = ctx;
  const recipe = graph.recipes[recipeId];
  const title = { code: recipe.code, name: recipe.name };
  switch (r) {
    case 'tech':
      return techCardReport(graph, recipeId, qty, articles, latestVersions[recipeId]);
    case 'calc': {
      const node = costRecipe(graph, recipeId, qty, prices);
      const snap = buildCalculationSnapshot({ node, graph, articles, versions: latestVersions });
      const t = calcCardReport(snap, { recipeCode: recipe.code, recipeName: recipe.name });
      return { ...t, title: `${t.title} (текуща, незаписана)` };
    }
    case 'losses':
      return lossReport(graph, recipeId, qty, prices, articles);
    case 'norms':
      return normsUsedReport(graph.lines[recipeId] ?? [], norms, articles, title);
    case 'journal':
      return journalReport(buildJournal({
        versions: ctx.versions, normHistory: ctx.normHistory, calculations: ctx.calculations, labelOf: lineLabelFor(graph, articles),
      }), title);
  }
}

/** „09 / Справки и печат“ — every report on screen, with Печат / PDF and CSV. Built from the SAVED state. */
export default function ReportsPanel({ ctx, desiredQty, dirty }: { ctx: ReportContext; desiredQty: number | null; dirty: boolean }) {
  const [choice, setChoice] = useState<ReportChoice>('tech');
  const code = ctx.graph.recipes[ctx.recipeId]?.code ?? '';
  let table: ReportTable | null = null;
  let error: string | null = null;
  if (desiredQty === null && choice !== 'norms' && choice !== 'journal') {
    error = 'Въведете валидно желано количество в „03 / Мащабиране“.';
  } else {
    try {
      table = buildRecipeReport(choice, desiredQty ?? 1, ctx);
    } catch (e) {
      error = (e as Error).message;
    }
  }
  const printHref = `/warehouse/recipes/${ctx.recipeId}/print?r=${choice}&qty=${desiredQty ?? 1}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <label htmlFor="report-choice" className="mb-1.5 block text-xs font-medium text-neutral-600">Справка</label>
          <select id="report-choice" value={choice} onChange={(e) => setChoice(e.target.value as ReportChoice)} className={INPUT}>
            {REPORT_OPTIONS.map((o) => <option key={o.r} value={o.r}>{o.label}</option>)}
          </select>
        </div>
        <Link href={`/warehouse/recipes/${ctx.recipeId}/actual`} className="min-h-10 rounded-full px-4 py-2 text-sm font-semibold text-neutral-700 ring-1 ring-neutral-300">
          Нормативно срещу действително →
        </Link>
      </div>
      {dirty ? <p className="text-xs text-amber-700">Справките са по последно записаното състояние.</p> : null}
      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
      {table ? <ReportTableView table={table} printHref={printHref} recipeCode={code} /> : null}
    </div>
  );
}

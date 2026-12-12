'use client';

import { useState } from 'react';
import {
  bgDateTime, buildCalculationSnapshot, calcCardReport, compareWithLive, costDrift, costRecipe, formatQty6, moneyText,
  type ArticleLabel, type DeliveryPrice, type RecipeGraph, type SavedCalculation, type VersionRef,
} from '@/lib/warehouse/recipes';
import { formatMoney } from '@/lib/warehouse/types';
import { Badge, INPUT } from '@/components/warehouse/ui';
import ReportTableView from './ReportTableView';

const money = (x: number | null) => (x === null ? '—' : formatMoney(x));
const qty = (x: number | null) => (x === null ? '—' : formatQty6(x));

/**
 * Saved calculations (stage 3): „Запиши калкулация“ stores a frozen snapshot computed
 * on the server; the list opens each read-only and compares it with today's costing.
 */
export default function SavedCalculations({
  recipeId, recipeCode, recipeName, unit, calculations, savedGraph, prices, articles, latestVersions,
  desiredQty, dirty, readOnly, onSave, busy,
}: {
  recipeId: string; recipeCode: string; recipeName: string; unit: string; calculations: SavedCalculation[];
  savedGraph: RecipeGraph; prices: Record<string, DeliveryPrice>; articles: Record<string, ArticleLabel>;
  latestVersions: Record<string, VersionRef>; desiredQty: number | null; dirty: boolean; readOnly: boolean; busy: boolean;
  onSave: (qty: number, note: string) => Promise<boolean>;
}) {
  const [note, setNote] = useState('');
  const [open, setOpen] = useState<{ id: string; mode: 'view' | 'compare' } | null>(null);
  const toggle = (id: string, mode: 'view' | 'compare') => setOpen((o) => (o && o.id === id && o.mode === mode ? null : { id, mode }));

  async function save() {
    if (desiredQty === null) return;
    if (await onSave(desiredQty, note)) setNote('');
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-neutral-500">
        Записаната калкулация не се променя, когато цените, нормите или вложените структури се променят.
      </p>
      {readOnly ? null : (
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-48 flex-1">
            <label htmlFor="calc-note" className="mb-1.5 block text-xs font-medium text-neutral-600">Бележка (по желание)</label>
            <input id="calc-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={INPUT} placeholder="напр. оферта за банкет" />
          </div>
          <button type="button" onClick={save} disabled={busy || dirty || desiredQty === null} className="btn-primary min-h-10 px-5 py-2.5 text-sm disabled:opacity-50">
            Запиши калкулация{desiredQty !== null ? ` за ${formatQty6(desiredQty)} ${unit}` : ''}
          </button>
          {dirty ? <p className="w-full text-xs text-amber-700">Първо запишете промените в рецептата.</p> : null}
        </div>
      )}

      {calculations.length === 0 ? <p className="text-sm text-neutral-500">Няма записани калкулации.</p> : (
        <ul className="space-y-2">
          {calculations.map((c) => {
            const mode = open?.id === c.id ? open.mode : null;
            return (
              <li key={c.id} className="rounded-xl p-3 text-sm ring-1 ring-neutral-300/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-neutral-900">
                      {bgDateTime(c.createdAt)} <span className="font-normal text-neutral-500">· {c.createdByName || '—'} · в.{c.versionNo}</span>{' '}
                      {c.complete ? null : <Badge tone="amber">Непълна</Badge>}
                    </p>
                    <p className="text-neutral-700">
                      {formatQty6(c.targetQty)} {c.snapshot.root.unit} · {formatMoney(c.total)} · {formatMoney(c.perUnit)} / {c.snapshot.root.unit}
                    </p>
                    {c.note ? <p className="text-xs break-words text-neutral-600">{c.note}</p> : null}
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => toggle(c.id, 'view')} aria-expanded={mode === 'view'} className="min-h-9 rounded-full px-3 py-1.5 text-xs font-semibold text-neutral-700 ring-1 ring-neutral-300">
                      {mode === 'view' ? 'Скрий' : 'Отвори'}
                    </button>
                    <button type="button" onClick={() => toggle(c.id, 'compare')} aria-expanded={mode === 'compare'} className="min-h-9 rounded-full px-3 py-1.5 text-xs font-semibold text-neutral-700 ring-1 ring-neutral-300">
                      Сравни с текущата
                    </button>
                  </div>
                </div>

                {mode === 'view' ? (
                  <div className="mt-3 border-t border-neutral-300/40 pt-3">
                    <ReportTableView
                      table={calcCardReport(c.snapshot, { recipeCode, recipeName, savedAt: c.createdAt, savedBy: c.createdByName })}
                      printHref={`/warehouse/recipes/${recipeId}/print?r=calc&calc=${c.id}`}
                      recipeCode={recipeCode}
                    />
                  </div>
                ) : null}

                {mode === 'compare' ? (() => {
                  let rows;
                  let drift;
                  try {
                    const node = costRecipe(savedGraph, recipeId, c.targetQty, prices);
                    const live = buildCalculationSnapshot({ node, graph: savedGraph, articles, versions: latestVersions });
                    rows = compareWithLive(c.snapshot, live);
                    drift = costDrift(c.snapshot, node);
                  } catch (e) {
                    return <p role="alert" className="mt-3 text-sm text-red-600">{(e as Error).message}</p>;
                  }
                  return (
                    <div className="mt-3 space-y-2 border-t border-neutral-300/40 pt-3">
                      <p className="font-medium text-neutral-900">
                        Общо: {moneyText(drift.oldTotal)} → {moneyText(drift.newTotal)}
                        {drift.pct !== null ? ` (${drift.pct > 0 ? '+' : ''}${String(drift.pct).replace('.', ',')} %)` : ''}
                        {drift.changed ? '' : ' — без промяна'}
                      </p>
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[32rem] text-left text-xs sm:text-sm">
                          <thead className="text-neutral-500">
                            <tr>
                              <th className="py-1.5 pr-3 font-medium">Компонент</th>
                              <th className="py-1.5 pr-3 text-right font-medium">Кол. (записана → сега)</th>
                              <th className="py-1.5 pr-3 text-right font-medium">Ед. цена</th>
                              <th className="py-1.5 pr-3 text-right font-medium">Стойност</th>
                              <th className="py-1.5 text-right font-medium">Разлика</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-300/40">
                            {rows.map((r) => (
                              <tr key={r.key} className="align-top">
                                <td className="py-1.5 pr-3 break-words">{r.label}</td>
                                <td className="py-1.5 pr-3 text-right whitespace-nowrap">{qty(r.oldQty)} → {qty(r.newQty)}</td>
                                <td className="py-1.5 pr-3 text-right whitespace-nowrap">{money(r.oldUnitCost)} → {money(r.newUnitCost)}</td>
                                <td className="py-1.5 pr-3 text-right whitespace-nowrap">{money(r.oldTotal)} → {money(r.newTotal)}</td>
                                <td className={`py-1.5 text-right whitespace-nowrap ${r.diff && r.diff > 0 ? 'text-red-600' : r.diff && r.diff < 0 ? 'text-green-700' : ''}`}>{money(r.diff)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <p className="text-xs text-neutral-500">„Сега“ = последно записаното състояние на рецептата по днешните последни доставни цени.</p>
                    </div>
                  );
                })() : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

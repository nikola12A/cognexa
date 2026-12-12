'use client';

import {
  applyNormUpdates, bgDate, costDrift, costRecipe, driftMessage, moneyText, nestedDrift, normDrift, STAGE_LABELS,
  type DeliveryPrice, type NormDrift, type RecipeGraph, type RecipeLine, type SavedCalculation, type VersionRef, type WasteNorm,
} from '@/lib/warehouse/recipes';
import type { Article } from '@/lib/warehouse/types';

const pctText = (p: number | null) => (p === null ? '' : ` (${p > 0 ? '+' : ''}${String(p).replace('.', ',')} %)`);

/**
 * Change notices on a recipe (stage 3). Nothing here is applied automatically:
 *  (a) a directory norm changed since the line was saved → per-line / all-lines update, confirmed by the admin;
 *  (b) the live cost differs from the latest saved calculation → „Запиши нова калкулация“;
 *  (c) a nested structure has a newer version than the one in the latest saved calculation.
 * (a) works on the lines on screen (so an update disappears from the list once applied);
 * (b) and (c) are built from the SAVED state.
 */
export default function RecipeNotices({
  recipeId, draftLines, norms, articleById, savedGraph, prices, latestCalculation, latestVersions, dirty, readOnly,
  onApplyNorms, onSaveCalculation, busy,
}: {
  recipeId: string; draftLines: RecipeLine[]; norms: WasteNorm[]; articleById: (id: string) => Article | undefined;
  savedGraph: RecipeGraph; prices: Record<string, DeliveryPrice>; latestCalculation: SavedCalculation | null;
  latestVersions: Record<string, VersionRef>; dirty: boolean; readOnly: boolean; busy: boolean;
  onApplyNorms: (next: RecipeLine[], note: string) => void; onSaveCalculation: (qty: number) => void;
}) {
  const drifts = normDrift(draftLines, norms);
  const changed = drifts.filter((d) => d.kind === 'changed');
  const label = (d: NormDrift) => {
    const a = articleById(d.articleId);
    return a ? `${a.name} (${a.code})` : 'Артикул';
  };

  let cost: ReturnType<typeof costDrift> | null = null;
  if (latestCalculation) {
    try {
      cost = costDrift(latestCalculation.snapshot, costRecipe(savedGraph, recipeId, latestCalculation.targetQty, prices));
    } catch {
      cost = null;
    }
  }
  const nested = latestCalculation ? nestedDrift(latestCalculation.snapshot, latestVersions).filter((x) => !x.isRoot) : [];

  if (drifts.length === 0 && !(cost && cost.changed) && nested.length === 0) return null;

  function apply(only: NormDrift[] | null) {
    const list = only ?? changed;
    const names = list.map((d) => `${label(d)} · ${STAGE_LABELS[d.stage]}`).join(', ');
    if (!confirm(`Да обновя ли нормата за: ${names}? Промяната ще бъде записана като нова версия едва когато натиснете „Запази“.`)) return;
    const next = applyNormUpdates(draftLines, norms, only ? only.map((d) => ({ lineIndex: d.lineIndex, stage: d.stage })) : undefined);
    onApplyNorms(next, `Обновени норми: ${names}`);
  }

  return (
    <div className="space-y-3">
      {drifts.length ? (
        <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-800/30">
          <p className="font-semibold">Промени в нормите</p>
          <ul className="mt-2 space-y-2">
            {drifts.map((d, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 break-words">{driftMessage(d, label(d))}</span>
                {d.kind === 'changed' && !readOnly ? (
                  <button type="button" onClick={() => apply([d])} disabled={busy} className="min-h-9 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-800/30 disabled:opacity-50">
                    Обнови
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          {changed.length > 1 && !readOnly ? (
            <button type="button" onClick={() => apply(null)} disabled={busy} className="mt-3 min-h-9 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-800/30 disabled:opacity-50">
              Обнови всички ({changed.length})
            </button>
          ) : null}
          <p className="mt-2 text-xs">Нищо не се променя автоматично. Обновеното се записва като нова версия едва с „Запази“.</p>
        </div>
      ) : null}

      {cost && cost.changed && latestCalculation ? (
        <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-800/30">
          <p className="break-words">
            Себестойността е променена: {moneyText(cost.oldTotal)} → {moneyText(cost.newTotal)}{pctText(cost.pct)} спрямо калкулацията от{' '}
            {bgDate(latestCalculation.createdAt)} (в.{latestCalculation.versionNo}, за {String(latestCalculation.targetQty).replace('.', ',')} {latestCalculation.snapshot.root.unit}).
          </p>
          {!readOnly ? (
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => onSaveCalculation(latestCalculation.targetQty)} disabled={busy || dirty} className="min-h-9 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-800/30 disabled:opacity-50">
                Запиши нова калкулация
              </button>
              {dirty ? <span className="text-xs">Първо запишете промените в рецептата.</span> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {nested.length ? (
        <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-800/30">
          {nested.map((n) => (
            <p key={n.recipeId} className="break-words">
              Вложената структура „{n.name}“ има по-нова версия (в.{n.latestNo}, в калкулацията е {n.savedNo === null ? 'без версия' : `в.${n.savedNo}`}).
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

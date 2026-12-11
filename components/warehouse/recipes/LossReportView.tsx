'use client';

import {
  costRecipe, formatQty6, QTY_MODE_LABELS, STAGE_LABELS, lossText, usedNorms,
  type CostNode, type DeliveryPrice, type RecipeGraph, type RecipeLine,
} from '@/lib/warehouse/recipes';
import { formatMoney, type Article } from '@/lib/warehouse/types';

const bgDate = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('bg-BG');
};

/**
 * „Фири и добиви — справка“: gross / net / waste per stock line and the norms used,
 * with their sources. On screen only (print and export are the next stage).
 * Normative waste creates NO stock movement.
 */
export default function LossReportView({ graph, recipeId, desiredQty, prices, articleById }: {
  graph: RecipeGraph; recipeId: string; desiredQty: number; prices: Record<string, DeliveryPrice>;
  articleById: (id: string) => Article | undefined;
}) {
  let node: CostNode;
  try {
    node = costRecipe(graph, recipeId, desiredQty, prices);
  } catch (e) {
    return <p role="alert" className="text-sm text-red-600">{(e as Error).message}</p>;
  }
  const rows = node.lines.flatMap((l) => {
    if (l.line.kind !== 'article') return [];
    const line = l.line;
    const art = articleById(line.articleId);
    const stages = (line.losses ?? []).map((x) => `${STAGE_LABELS[x.stage]} ${lossText(x)}`).join(', ');
    return [{
      key: l.index, name: art ? `${art.name} (${art.code})` : 'Непознат артикул', unit: art?.unit ?? '',
      mode: QTY_MODE_LABELS[line.qtyMode ?? 'gross'], gross: l.quantity, net: l.net ?? l.quantity, waste: l.waste ?? 0,
      stages, value: l.total,
    }];
  });
  const used = usedNorms((graph.lines[recipeId] ?? []) as RecipeLine[]);

  const waste = (w: number, unit: string) => (w < 0 ? `привес ${formatQty6(-w)} ${unit}` : `${formatQty6(w)} ${unit}`);

  return (
    <div className="space-y-4">
      {rows.length === 0 ? <p className="text-sm text-neutral-500">Няма складови артикули в структурата.</p> : (
        <>
          <ul className="space-y-2 sm:hidden">
            {rows.map((r) => (
              <li key={r.key} className="rounded-xl p-3 text-sm ring-1 ring-neutral-300/60">
                <p className="font-semibold break-words text-neutral-900">{r.name}</p>
                <p className="text-xs text-neutral-500">Режим: {r.mode}</p>
                <p className="mt-1">Брутно {formatQty6(r.gross)} {r.unit} · Нетно {formatQty6(r.net)} {r.unit}</p>
                <p>Фира/привес: {waste(r.waste, r.unit)}</p>
                <p className="text-xs text-neutral-600">{r.stages || 'без фира'}</p>
                <p className="mt-1 font-medium">{r.value !== null ? formatMoney(r.value) : <span className="text-red-600">липсва цена</span>}</p>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-neutral-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Артикул</th>
                  <th className="py-2 pr-3 font-medium">Режим</th>
                  <th className="py-2 pr-3 font-medium">Брутно</th>
                  <th className="py-2 pr-3 font-medium">Нетно</th>
                  <th className="py-2 pr-3 font-medium">Фира/Привес</th>
                  <th className="py-2 pr-3 font-medium">Етапи</th>
                  <th className="py-2 font-medium text-right">Стойност</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-300/40">
                {rows.map((r) => (
                  <tr key={r.key} className="align-top">
                    <td className="py-2 pr-3 break-words">{r.name}</td>
                    <td className="py-2 pr-3">{r.mode}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{formatQty6(r.gross)} {r.unit}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{formatQty6(r.net)} {r.unit}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{waste(r.waste, r.unit)}</td>
                    <td className="py-2 pr-3 text-xs">{r.stages || 'без фира'}</td>
                    <td className="py-2 text-right whitespace-nowrap">{r.value !== null ? formatMoney(r.value) : <span className="text-red-600">липсва цена</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div>
        <p className="mb-1 text-sm font-semibold text-neutral-900">Използвани норми и източници</p>
        {used.length === 0 ? <p className="text-sm text-neutral-500">Няма приложени норми.</p> : (
          <ul className="space-y-1 text-sm text-neutral-700">
            {used.map((u, i) => (
              <li key={i} className="break-words">
                • {u.source === 'manual'
                  ? `Ръчно въведена${u.manualBy ? ` · ${u.manualBy}` : ''}${u.manualAt ? ` · ${bgDate(u.manualAt)}` : ''}`
                  : u.normLabel}
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="text-xs text-neutral-500">
        Нормативната фира не създава складово движение и не намалява наличността. Печат и експорт — в следващия етап.
      </p>
    </div>
  );
}

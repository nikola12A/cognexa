'use client';

import { Badge } from '@/components/warehouse/ui';
import {
  costRecipe, formatQty6, isNonStock, KIND_LABELS, lineUnit,
  type CostLine, type CostNode, type DeliveryPrice, type RecipeGraph,
} from '@/lib/warehouse/recipes';
import { formatMoney, type Article } from '@/lib/warehouse/types';

const UNIT_PRICE = new Intl.NumberFormat('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const unitPrice = (n: number) => `${UNIT_PRICE.format(n)} €`;
const bgDate = (iso: string) => iso.split('-').reverse().join('.');

type Ctx = { graph: RecipeGraph; articleById: (id: string) => Article | undefined };

/**
 * Cost at last delivery prices, computed live from the edited state (nothing is stored).
 * A stock article with no delivery shows „липсва цена“ and the total is marked
 * incomplete — never an average, never an estimate.
 */
export default function CostingView({ graph, recipeId, desiredQty, prices, articleById }: Ctx & {
  recipeId: string; desiredQty: number; prices: Record<string, DeliveryPrice>;
}) {
  let node: CostNode;
  try {
    node = costRecipe(graph, recipeId, desiredQty, prices);
  } catch (e) {
    return <p role="alert" className="text-sm text-red-600">{(e as Error).message}</p>;
  }
  const unit = graph.recipes[recipeId]?.unit ?? '';
  const missingNames = node.missingArticleIds.map((id) => articleById(id)?.name ?? id);

  return (
    <div className="space-y-4">
      {node.empty ? <p className="text-sm text-neutral-500">Няма компоненти.</p> : <NodeLines node={node} ctx={{ graph, articleById }} />}

      {!node.complete ? (
        <div role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-800/30">
          <p className="font-semibold">Непълна калкулация — липсва цена за: {missingNames.join(', ')}.</p>
          <p className="mt-1">Сумата е само по компонентите с цена; не е използвана средна или прогнозна цена.</p>
        </div>
      ) : null}

      <div className="rounded-xl bg-neutral-100 px-4 py-3 ring-1 ring-neutral-300/60">
        <p className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm text-neutral-700">Себестойност (без ДДС){node.complete ? '' : ' — непълна'}</span>
          <span className="font-display text-xl font-bold text-neutral-900">{formatMoney(node.total)}</span>
        </p>
        <p className="mt-1 flex flex-wrap items-baseline justify-between gap-2 text-sm text-neutral-700">
          <span>За 1 {unit}</span>
          <span className="font-semibold">{formatMoney(node.perUnit)}</span>
        </p>
      </div>
    </div>
  );
}

function NodeLines({ node, ctx }: { node: CostNode; ctx: Ctx }) {
  return (
    <ul className="space-y-2">
      {node.lines.map((l) => <CostRow key={l.index} l={l} ctx={ctx} />)}
    </ul>
  );
}

function CostRow({ l, ctx }: { l: CostLine; ctx: Ctx }) {
  const { graph, articleById } = ctx;
  const line = l.line;
  const unit = lineUnit(line, graph.recipes, (id) => articleById(id)?.unit);
  const title =
    line.kind === 'article' ? (articleById(line.articleId)?.name ?? 'Непознат артикул')
      : line.kind === 'recipe' ? (graph.recipes[line.childRecipeId]?.name ?? 'Непозната структура')
        : line.name;
  const code =
    line.kind === 'article' ? articleById(line.articleId)?.code
      : line.kind === 'recipe' ? graph.recipes[line.childRecipeId]?.code : undefined;

  return (
    <li className="rounded-xl p-3 ring-1 ring-neutral-300/60">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-neutral-500">{l.index + 1}. {KIND_LABELS[line.kind]}</p>
          <p className="font-semibold break-words text-neutral-900">
            {title} {code ? <span className="font-mono text-xs text-accent">{code}</span> : null}
          </p>
          <p className="mt-0.5 text-sm text-neutral-700">
            {formatQty6(l.quantity)} {unit}
            {l.unitCost !== null ? <> × {unitPrice(l.unitCost)}</> : null}
          </p>
        </div>
        <div className="text-right">
          {l.total !== null ? (
            <p className="font-semibold text-neutral-900">{formatMoney(l.total)}</p>
          ) : (
            <Badge tone="red">липсва цена</Badge>
          )}
          {line.kind === 'recipe' && l.missingPrice && l.total !== null ? <p className="mt-1"><Badge tone="amber">непълна</Badge></p> : null}
        </div>
      </div>

      {line.kind === 'article' && l.losses && l.losses.stages.length ? (
        <p className="mt-1 text-xs text-neutral-600">
          Брутно {formatQty6(l.losses.gross)} · нетно {formatQty6(l.losses.net)} · {l.losses.waste < 0 ? `привес ${formatQty6(-l.losses.waste)}` : `фира ${formatQty6(l.losses.waste)}`} {unit} — оценено по брутното количество
        </p>
      ) : null}
      {line.kind === 'article' && l.price ? (
        <p className="mt-2 text-xs break-words text-neutral-500">
          Последна доставка: {bgDate(l.price.docDate)} · № {l.price.docNumber} · {l.price.supplierName || '—'} · {formatQty6(l.price.quantity)} {unit} × {unitPrice(l.price.unitPrice)} · без ДДС
        </p>
      ) : null}
      {line.kind === 'article' && !l.price ? (
        <p className="mt-2 text-xs text-red-600">Няма доставка на този артикул — цената не е известна.</p>
      ) : null}
      {isNonStock(line) ? (
        <p className="mt-2 text-xs text-neutral-500">Ставка {unitPrice(line.rate)} / {line.unit} · без ДДС</p>
      ) : null}

      {l.child ? (
        <details className="mt-2">
          <summary className="min-h-10 cursor-pointer py-2 text-sm font-semibold text-accent">
            Междинна структура — общо {formatMoney(l.child.total)}{l.child.complete ? '' : ' (непълна)'}
          </summary>
          <div className="mt-2 border-l-2 border-neutral-300/60 pl-3">
            {l.child.empty ? <p className="text-sm text-neutral-500">няма компоненти</p> : <NodeLines node={l.child} ctx={ctx} />}
          </div>
        </details>
      ) : null}
    </li>
  );
}

'use client';

import { explode, formatQty6, KIND_LABELS, type Explosion, type RecipeGraph } from '@/lib/warehouse/recipes';
import type { Article } from '@/lib/warehouse/types';

/** The structure broken down to primary stock materials, across every level. Reference only — moves no stock. */
export default function ExplosionView({ graph, recipeId, desiredQty, articleById }: {
  graph: RecipeGraph; recipeId: string; desiredQty: number; articleById: (id: string) => Article | undefined;
}) {
  let e: Explosion;
  try {
    e = explode(graph, recipeId, desiredQty);
  } catch (err) {
    return <p role="alert" className="text-sm text-red-600">{(err as Error).message}</p>;
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-neutral-500">Само справка — не изписва нищо от склада.</p>

      <div>
        <h3 className="mb-2 text-sm font-semibold text-neutral-900">Складови материали</h3>
        {e.materials.length === 0 ? <p className="text-sm text-neutral-500">Няма складови материали.</p> : (
          <ul className="divide-y divide-neutral-300/40 rounded-xl ring-1 ring-neutral-300/60">
            {e.materials.map((m) => {
              const a = articleById(m.articleId);
              return (
                <li key={m.articleId} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2.5 text-sm">
                  <span className="min-w-0 break-words">
                    {a ? <span className="font-mono text-xs text-accent">{a.code} </span> : null}
                    {a?.name ?? 'Непознат артикул'}
                  </span>
                  <span className="font-semibold whitespace-nowrap">{formatQty6(m.quantity)} {a?.unit ?? ''}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {e.resources.length ? (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-neutral-900">Други ресурси</h3>
          <ul className="divide-y divide-neutral-300/40 rounded-xl ring-1 ring-neutral-300/60">
            {e.resources.map((r, i) => (
              <li key={i} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2.5 text-sm">
                <span className="min-w-0 break-words">
                  <span className="text-xs text-neutral-500">{KIND_LABELS[r.kind]} · </span>{r.name}
                </span>
                <span className="whitespace-nowrap">
                  <span className="font-semibold">{formatQty6(r.quantity)} {r.unit}</span>
                  <span className="text-xs text-neutral-500"> · {r.rate} € / {r.unit}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

'use client';

import { useState } from 'react';
import {
  bgDateTime, diffVersions, formatQty6, KIND_LABELS, parseSnapshot, QTY_MODE_LABELS, STAGE_LABELS, lossText,
  type RecipeGraph, type RecipeLine, type RecipeVersion,
} from '@/lib/warehouse/recipes';
import type { Article } from '@/lib/warehouse/types';
import { Badge } from '@/components/warehouse/ui';

/** Versions of one structure (stage 3): who / when / note, a read-only view of each, and the diff against the previous one. */
export default function VersionHistory({ versions, graph, articleById }: {
  versions: RecipeVersion[]; graph: RecipeGraph; articleById: (id: string) => Article | undefined;
}) {
  const [open, setOpen] = useState<{ id: string; mode: 'view' | 'diff' } | null>(null);
  if (versions.length === 0) return <p className="text-sm text-neutral-500">Още няма версии.</p>;

  const labelOf = (l: RecipeLine) => {
    if (l.kind === 'article') {
      const a = articleById(l.articleId);
      return a ? `${a.name} (${a.code})` : 'Непознат артикул';
    }
    if (l.kind === 'recipe') {
      const r = graph.recipes[l.childRecipeId];
      return r ? `${r.name} (${r.code})` : 'Изтрита структура';
    }
    return l.name;
  };
  const unitOf = (l: RecipeLine) =>
    l.kind === 'article' ? articleById(l.articleId)?.unit ?? '' : l.kind === 'recipe' ? graph.recipes[l.childRecipeId]?.unit ?? '' : l.unit;

  const sorted = [...versions].sort((a, b) => b.versionNo - a.versionNo);
  const latestNo = sorted[0].versionNo;
  const toggle = (id: string, mode: 'view' | 'diff') => setOpen((o) => (o && o.id === id && o.mode === mode ? null : { id, mode }));

  return (
    <ul className="space-y-2">
      {sorted.map((v) => {
        const prev = versions.find((x) => x.versionNo === v.versionNo - 1) ?? null;
        const isOpen = open?.id === v.id ? open.mode : null;
        return (
          <li key={v.id} className="rounded-xl p-3 text-sm ring-1 ring-neutral-300/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-neutral-900">
                  Версия {v.versionNo} <span className="font-normal text-neutral-500">· {bgDateTime(v.createdAt)} · {v.createdByName || '—'}</span>{' '}
                  {v.versionNo === latestNo ? <Badge tone="green">Текуща</Badge> : null}
                </p>
                {v.changeNote ? <p className="text-xs break-words text-neutral-600">{v.changeNote}</p> : null}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => toggle(v.id, 'view')} aria-expanded={isOpen === 'view'} className="min-h-9 rounded-full px-3 py-1.5 text-xs font-semibold text-neutral-700 ring-1 ring-neutral-300">
                  {isOpen === 'view' ? 'Скрий' : 'Виж'}
                </button>
                <button type="button" onClick={() => toggle(v.id, 'diff')} aria-expanded={isOpen === 'diff'} className="min-h-9 rounded-full px-3 py-1.5 text-xs font-semibold text-neutral-700 ring-1 ring-neutral-300">
                  Разлики
                </button>
              </div>
            </div>

            {isOpen === 'view' ? (() => {
              const s = parseSnapshot(v.snapshot);
              return (
                <div className="mt-3 space-y-2 border-t border-neutral-300/40 pt-3">
                  <p className="text-xs text-neutral-500">Само за преглед — историческата версия не се редактира.</p>
                  <p className="break-words">
                    <span className="font-medium">{s.recipe.code} · {s.recipe.name}</span> · Добив {formatQty6(s.recipe.outputQty)} {s.recipe.unit} · {s.recipe.status}
                    {s.recipe.category ? ` · ${s.recipe.category}` : ''}
                  </p>
                  {s.recipe.description ? <p className="text-xs break-words text-neutral-600">{s.recipe.description}</p> : null}
                  {s.lines.length === 0 ? <p className="text-neutral-500">Няма компоненти.</p> : (
                    <ol className="space-y-1">
                      {s.lines.map((l, i) => (
                        <li key={i} className="break-words">
                          {i + 1}. <span className="text-neutral-500">{KIND_LABELS[l.kind]}:</span> {labelOf(l)} — {formatQty6(l.quantity)} {unitOf(l)}
                          {l.kind === 'article' ? ` · ${QTY_MODE_LABELS[l.qtyMode ?? 'gross']}` : ''}
                          {l.kind !== 'article' && l.kind !== 'recipe' ? ` · ${formatQty6(l.rate)} €/${l.unit}` : ''}
                          {l.kind === 'article' && l.losses?.length
                            ? <span className="block text-xs text-neutral-600">{l.losses.map((x) => `${STAGE_LABELS[x.stage]} ${lossText(x)}`).join(' → ')}</span>
                            : null}
                          {l.note ? <span className="block text-xs text-neutral-500">{l.note}</span> : null}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              );
            })() : null}

            {isOpen === 'diff' ? (() => {
              if (!prev) {
                return <p className="mt-3 border-t border-neutral-300/40 pt-3 text-neutral-600">{v.versionNo === 1 ? 'Първа версия.' : 'Предишната версия не е налична.'}</p>;
              }
              const d = diffVersions(prev.snapshot, v.snapshot, labelOf);
              return (
                <div className="mt-3 space-y-1 border-t border-neutral-300/40 pt-3">
                  <p className="text-xs text-neutral-500">Спрямо версия {prev.versionNo}</p>
                  {d.empty ? <p className="text-neutral-600">Без промени в съдържанието.</p> : null}
                  {d.header.map((h) => (
                    <p key={h.field} className="break-words"><span className="text-neutral-500">{h.label}:</span> {h.old || '—'} → {h.new || '—'}</p>
                  ))}
                  {d.lines.map((l) => (
                    <div key={`${l.type}-${l.key}`} className="break-words">
                      {l.type === 'added' ? <p className="text-green-700">+ {l.label}</p> : null}
                      {l.type === 'removed' ? <p className="text-red-600">− {l.label}</p> : null}
                      {l.type === 'changed' ? (
                        <>
                          <p className="text-neutral-900">~ {l.label}</p>
                          {l.changes.map((c) => (
                            <p key={c.field} className="pl-4 text-xs text-neutral-600">{c.label}: {c.old} → {c.new}</p>
                          ))}
                        </>
                      ) : null}
                    </div>
                  ))}
                </div>
              );
            })() : null}
          </li>
        );
      })}
    </ul>
  );
}

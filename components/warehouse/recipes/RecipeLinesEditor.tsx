'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Badge, INPUT, Label } from '@/components/warehouse/ui';
import {
  allowedChildRecipes, COMPONENT_KINDS, cycleMessage, findCyclePath, formatQty6, isNonStock, KIND_LABELS, lineUnit,
  QTY_MODE_LABELS, QTY_MODES,
  type ComponentKind, type DeliveryPrice, type NonStockKind, type QtyMode, type RecipeGraph, type RecipeLine, type WasteNorm,
} from '@/lib/warehouse/recipes';
import type { Article } from '@/lib/warehouse/types';
import LineLossesEditor from './LineLossesEditor';
import { DecimalInput, parseDecimal } from './RecipeHeaderFields';

const KIND_TONE: Record<ComponentKind, 'violet' | 'green' | 'amber' | 'neutral'> = {
  article: 'violet', recipe: 'green', service: 'amber', labour: 'amber', machine: 'amber', extra: 'neutral',
};

type Props = {
  recipeId: string;
  /** The graph as saved, with THIS recipe's lines replaced by `lines`. */
  graph: RecipeGraph;
  lines: RecipeLine[];
  onChange: (lines: RecipeLine[]) => void;
  articles: Article[];
  articleById: (id: string) => Article | undefined;
  readOnly: boolean;
  onError: (message: string | null) => void;
  /** Stage 2: the firm's waste / yield norms, its „Обществено хранене“ profile and last delivery prices. */
  norms: WasteNorm[];
  foodService: boolean;
  prices: Record<string, DeliveryPrice>;
};

/** The ordered components of one structure: edit, reorder, remove, add by type. */
export default function RecipeLinesEditor({
  recipeId, graph, lines, onChange, articles, articleById, readOnly, onError, norms, foodService, prices,
}: Props) {
  const unitOf = (id: string) => articleById(id)?.unit;

  /** Every change passes the cycle check before it is accepted (the server and the DB check again). */
  function commit(next: RecipeLine[]): boolean {
    const path = findCyclePath(graph, recipeId, next);
    if (path) {
      onError(cycleMessage(path, graph));
      return false;
    }
    onError(null);
    onChange(next);
    return true;
  }
  const update = (i: number, patch: Partial<RecipeLine>) =>
    commit(lines.map((l, j) => (j === i ? ({ ...l, ...patch } as RecipeLine) : l)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...lines];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    commit(next);
  };
  const remove = (i: number) => commit(lines.filter((_, j) => j !== i));

  return (
    <div className="space-y-4">
      {lines.length === 0 ? <p className="text-sm text-neutral-500">Още няма компоненти. Добавете първия по-долу.</p> : null}
      <ol className="space-y-3">
        {lines.map((line, i) => {
          const child = line.kind === 'recipe' ? graph.recipes[line.childRecipeId] : undefined;
          const art = line.kind === 'article' ? articleById(line.articleId) : undefined;
          return (
            <li key={i} className="rounded-xl p-3 ring-1 ring-neutral-300/60 sm:p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                    <span className="font-mono">№ {i + 1}</span>
                    <Badge tone={KIND_TONE[line.kind]}>{KIND_LABELS[line.kind]}</Badge>
                  </p>
                  {line.kind === 'article' ? (
                    <p className="mt-1 font-semibold text-neutral-900">
                      {art ? art.name : 'Непознат артикул'} {art ? <span className="font-mono text-xs text-accent">{art.code}</span> : null}
                    </p>
                  ) : line.kind === 'recipe' ? (
                    <p className="mt-1 font-semibold text-neutral-900">
                      {child ? (
                        <Link href={`/warehouse/recipes/${child.id}`} className="hover:underline">
                          {child.name} <span className="font-mono text-xs text-accent">{child.code}</span>
                        </Link>
                      ) : 'Непозната структура'}
                    </p>
                  ) : null}
                </div>
                {readOnly ? null : (
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Нагоре" className="h-10 w-10 rounded-lg ring-1 ring-neutral-300/60 disabled:opacity-30">▲</button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === lines.length - 1} aria-label="Надолу" className="h-10 w-10 rounded-lg ring-1 ring-neutral-300/60 disabled:opacity-30">▼</button>
                    <button type="button" onClick={() => remove(i)} className="h-10 rounded-lg px-3 text-sm font-semibold text-red-600 ring-1 ring-red-200">Премахни</button>
                  </div>
                )}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {isNonStock(line) ? (
                  <div className="col-span-2">
                    <Label htmlFor={`ln-${i}-name`}>Наименование</Label>
                    <input id={`ln-${i}-name`} value={line.name} readOnly={readOnly} maxLength={200}
                      onChange={(e) => update(i, { name: e.target.value })} className={INPUT} />
                  </div>
                ) : null}
                <div>
                  <Label htmlFor={`ln-${i}-qty`}>
                    {line.kind === 'article' && ((line.losses ?? []).length > 0 || foodService)
                      ? `Количество (${QTY_MODE_LABELS[line.qtyMode ?? 'gross']})` : 'Количество'}
                  </Label>
                  {readOnly ? <p className="text-sm">{formatQty6(line.quantity)}</p> : (
                    <DecimalInput id={`ln-${i}-qty`} label="Количество" value={line.quantity} onCommit={(n) => update(i, { quantity: n })} />
                  )}
                </div>
                <div>
                  <Label htmlFor={`ln-${i}-unit`}>Мярка</Label>
                  {isNonStock(line) ? (
                    <input id={`ln-${i}-unit`} value={line.unit} readOnly={readOnly} maxLength={20}
                      onChange={(e) => update(i, { unit: e.target.value })} className={INPUT} />
                  ) : (
                    <p id={`ln-${i}-unit`} className="py-2.5 text-sm text-neutral-700">{lineUnit(line, graph.recipes, unitOf) || '—'}</p>
                  )}
                </div>
                {isNonStock(line) ? (
                  <div>
                    <Label htmlFor={`ln-${i}-rate`}>€ / ед. (без ДДС)</Label>
                    {readOnly ? <p className="text-sm">{line.rate}</p> : (
                      <DecimalInput id={`ln-${i}-rate`} label="Ставка" min="zero" value={line.rate} onCommit={(n) => update(i, { rate: n })} />
                    )}
                  </div>
                ) : null}
                {line.kind === 'article' ? (
                  <LineLossesEditor
                    index={i}
                    line={line}
                    art={art}
                    norms={norms}
                    foodService={foodService}
                    price={prices[line.articleId]}
                    readOnly={readOnly}
                    onChange={(patch) => update(i, patch)}
                    onError={onError}
                  />
                ) : null}
                <div className="col-span-2 sm:col-span-4">
                  <Label htmlFor={`ln-${i}-note`}>Бележка</Label>
                  <input id={`ln-${i}-note`} value={line.note} readOnly={readOnly} maxLength={500}
                    onChange={(e) => update(i, { note: e.target.value })} className={INPUT} />
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {readOnly ? null : (
        <AddComponent recipeId={recipeId} graph={graph} articles={articles} foodService={foodService} onAdd={(l) => commit([...lines, l])} />
      )}
    </div>
  );
}

function AddComponent({ recipeId, graph, articles, foodService, onAdd }: {
  recipeId: string; graph: RecipeGraph; articles: Article[]; foodService: boolean; onAdd: (l: RecipeLine) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ComponentKind | null>(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string>('');
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('ч');
  const [rate, setRate] = useState('');
  // Starts EMPTY and is required: a pre-filled 1 was too easy to save by mistake.
  const [qty, setQty] = useState('');
  const [qtyMode, setQtyMode] = useState<QtyMode>(foodService ? 'net' : 'gross');
  const [err, setErr] = useState<string | null>(null);

  const allowed = useMemo(() => allowedChildRecipes(graph, recipeId), [graph, recipeId]);
  const query = q.trim().toLowerCase();
  const articleHits = articles
    .filter((a) => a.active && (!query || a.name.toLowerCase().includes(query) || a.code.toLowerCase().includes(query) || a.barcode.includes(query)))
    .slice(0, 40);
  const recipeHits = allowed
    .map((id) => graph.recipes[id])
    .filter((r) => r && (!query || r.name.toLowerCase().includes(query) || r.code.toLowerCase().includes(query)));

  const reset = () => { setKind(null); setQ(''); setPicked(''); setName(''); setUnit('ч'); setRate(''); setQty(''); setQtyMode(foodService ? 'net' : 'gross'); setErr(null); };

  function add() {
    const quantity = parseDecimal(qty);
    if (!Number.isFinite(quantity) || quantity <= 0) return setErr('Количеството трябва да е положително число.');
    let line: RecipeLine;
    if (kind === 'article') {
      if (!picked) return setErr('Изберете артикул.');
      line = { kind, articleId: picked, quantity, note: '', qtyMode, losses: [] };
    } else if (kind === 'recipe') {
      if (!picked) return setErr('Изберете структура.');
      line = { kind, childRecipeId: picked, quantity, note: '' };
    } else if (kind) {
      const r = parseDecimal(rate);
      if (!name.trim()) return setErr('Наименованието е задължително.');
      if (!unit.trim()) return setErr('Мярката е задължителна.');
      if (!Number.isFinite(r) || r < 0) return setErr('Ставката трябва да е число ≥ 0.');
      line = { kind: kind as NonStockKind, name: name.trim(), unit: unit.trim(), rate: r, quantity, note: '' };
    } else return;
    if (onAdd(line)) { reset(); setOpen(false); }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn-primary inline-flex min-h-10 items-center gap-2 px-5 py-2.5 text-sm">
        <span aria-hidden="true" className="text-base leading-none">+</span> Добави компонент
      </button>
    );
  }

  return (
    <div className="space-y-4 rounded-xl p-4 ring-1 ring-accent/40">
      <p className="text-sm font-semibold text-neutral-900">Вид на компонента</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {COMPONENT_KINDS.map((k) => (
          <button key={k} type="button" onClick={() => { setKind(k); setPicked(''); setQ(''); setErr(null); }}
            className={`min-h-10 rounded-lg px-3 py-2 text-sm ring-1 ${kind === k ? 'bg-accent/15 font-semibold text-accent ring-accent' : 'ring-neutral-300/60'}`}>
            {KIND_LABELS[k]}
          </button>
        ))}
      </div>

      {kind === 'article' || kind === 'recipe' ? (
        <div className="space-y-2">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Търсене"
            placeholder={kind === 'article' ? 'Търсене по име, код или баркод…' : 'Търсене по име или код…'} className={INPUT} />
          {kind === 'recipe' ? <p className="text-xs text-neutral-500">Скрити са структурите, които биха създали циклично влагане.</p> : null}
          <ul className="max-h-64 divide-y divide-neutral-300/40 overflow-y-auto rounded-lg ring-1 ring-neutral-300/60">
            {kind === 'article'
              ? articleHits.map((a) => (
                <li key={a.id}>
                  <button type="button" onClick={() => setPicked(a.id)}
                    className={`flex min-h-10 w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm ${picked === a.id ? 'bg-accent/10 font-semibold' : ''}`}>
                    <span className="min-w-0 break-words">{a.name} <span className="font-mono text-xs text-accent">{a.code}</span></span>
                    <span className="text-xs text-neutral-500">{a.unit}</span>
                  </button>
                </li>
              ))
              : recipeHits.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => setPicked(r.id)}
                    className={`flex min-h-10 w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm ${picked === r.id ? 'bg-accent/10 font-semibold' : ''}`}>
                    <span className="min-w-0 break-words">{r.name} <span className="font-mono text-xs text-accent">{r.code}</span></span>
                    <span className="text-xs text-neutral-500">{r.unit}</span>
                  </button>
                </li>
              ))}
            {(kind === 'article' ? articleHits.length : recipeHits.length) === 0 ? (
              <li className="px-3 py-3 text-sm text-neutral-500">Няма намерени.</li>
            ) : null}
          </ul>
        </div>
      ) : kind ? (
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <Label htmlFor="add-name" required>Наименование</Label>
            <input id="add-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={INPUT}
              placeholder={kind === 'labour' ? 'напр. Сладкар' : kind === 'machine' ? 'напр. Фурна' : kind === 'service' ? 'напр. Доставка' : 'напр. Опаковка'} />
          </div>
          <div>
            <Label htmlFor="add-unit" required>Мярка</Label>
            <input id="add-unit" value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={20} className={INPUT} />
          </div>
          <div>
            <Label htmlFor="add-rate" required>€ / ед. (без ДДС)</Label>
            <input id="add-rate" value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" className={INPUT} />
          </div>
        </div>
      ) : null}

      {kind ? (
        <div className="max-w-48">
          <Label htmlFor="add-qty" required>Количество</Label>
          <input id="add-qty" value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" placeholder="напр. 0,250" required className={INPUT} />
        </div>
      ) : null}

      {kind === 'article' ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-600">
          <span>Количеството е:</span>
          <div className="inline-flex overflow-hidden rounded-lg ring-1 ring-neutral-300/60" role="group" aria-label="Режим на количеството">
            {QTY_MODES.map((m) => (
              <button key={m} type="button" aria-pressed={qtyMode === m} onClick={() => setQtyMode(m)}
                className={`min-h-10 px-4 text-sm ${qtyMode === m ? 'bg-accent/15 font-semibold text-accent' : ''}`}>
                {QTY_MODE_LABELS[m]}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {err ? <p role="alert" className="text-sm text-red-600">{err}</p> : null}

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={add} disabled={!kind} className="btn-primary min-h-10 px-5 py-2.5 text-sm disabled:opacity-40">Добави</button>
        <button type="button" onClick={() => { reset(); setOpen(false); }} className="min-h-10 rounded-full px-5 py-2.5 text-sm ring-1 ring-neutral-300/60">Отказ</button>
      </div>
    </div>
  );
}

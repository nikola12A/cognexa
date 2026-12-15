'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { Badge, INPUT, PageHeader } from '@/components/warehouse/ui';
import {
  emptyHeader, headerToRecipe, RecipeHeaderFields, STATUS_TONE, type HeaderDraft,
} from '@/components/warehouse/recipes/RecipeHeaderFields';
import { childRecipeIds, formatQty6, RECIPE_STATUSES, type RecipeGraph } from '@/lib/warehouse/recipes';
import { formatMoney as fmt2, formatPct, type RecipeImpact } from '@/lib/warehouse/recipes/price-impact';

type PriceChanges = { byRecipe: Record<string, RecipeImpact>; changes: { articleId: string }[]; days: number };

/** The recipe book: every composite structure of the firm. Admin only (the middleware closes it to staff). */
export default function RecipesPage() {
  const router = useRouter();
  const { readOnly } = useWarehouseStore();
  const [graph, setGraph] = useState<RecipeGraph | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<HeaderDraft>(emptyHeader);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/warehouse/recipes', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Неуспешно зареждане.');
      setGraph(body.graph);
      setLoadError(null);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Cost moves from receipts entered in the last 14 days. A failure here only means no badges.
  const [priceChanges, setPriceChanges] = useState<PriceChanges | null>(null);
  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/warehouse/recipes/price-changes', { cache: 'no-store' });
        if (res.ok) setPriceChanges(await res.json());
      } catch {
        /* silently no badges */
      }
    })();
  }, []);
  const affected = priceChanges ? Object.keys(priceChanges.byRecipe).length : 0;

  /** How many structures use each one. */
  const usedBy = useMemo(() => {
    const m = new Map<string, number>();
    if (!graph) return m;
    for (const lines of Object.values(graph.lines)) for (const c of childRecipeIds(lines)) m.set(c, (m.get(c) ?? 0) + 1);
    return m;
  }, [graph]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const { recipe, errors: errs } = headerToRecipe(draft);
    setErrors(errs);
    if (!recipe) return;
    setBusy(true);
    try {
      const res = await fetch('/api/warehouse/recipes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recipe, lines: [] }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Неуспешен запис.');
      router.push(`/warehouse/recipes/${body.id}`);
    } catch (err) {
      setErrors([(err as Error).message]);
      setBusy(false);
    }
  }

  const query = q.trim().toLowerCase();
  const shown = graph
    ? Object.values(graph.recipes)
      .filter((r) => (!status || r.status === status) && (!query || [r.code, r.name, r.category].some((x) => x.toLowerCase().includes(query))))
      .sort((a, b) => a.code.localeCompare(b.code, 'bg'))
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Склад / Рецептурник"
        title="Рецептурник"
        description="Рецепти, комплекти и съставни структури върху артикулите от склада. Създаването на рецепта не променя наличностите."
        action={creating || readOnly ? null : (
          <button type="button" onClick={() => { setDraft(emptyHeader()); setErrors([]); setCreating(true); }} className="btn-primary inline-flex min-h-10 items-center gap-2 px-5 py-2.5 text-sm">
            <span aria-hidden="true" className="text-base leading-none">+</span> Нова структура
          </button>
        )}
      />

      {creating && !readOnly ? (
        <form onSubmit={create} className="surface space-y-5 p-5 sm:p-6" noValidate>
          <h2 className="font-display text-lg font-semibold text-neutral-900">Нова структура</h2>
          {errors.length ? (
            <ul role="alert" className="space-y-1 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
              {errors.map((x) => <li key={x}>• {x}</li>)}
            </ul>
          ) : null}
          <RecipeHeaderFields value={draft} onChange={setDraft} idPrefix="new" />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="btn-primary min-h-10 px-5 py-2.5 text-sm disabled:opacity-50">
              {busy ? 'Записване…' : 'Създай и добави компоненти'}
            </button>
            <button type="button" onClick={() => setCreating(false)} className="min-h-10 rounded-full px-5 py-2.5 text-sm ring-1 ring-neutral-300/60">Отказ</button>
          </div>
        </form>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Търсене по код, име или категория…" aria-label="Търсене на структура" className={`${INPUT} sm:flex-1`} />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Статус" className={`${INPUT} sm:w-56`}>
          <option value="">Всички статуси</option>
          {RECIPE_STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>

      {priceChanges && priceChanges.changes.length && affected ? (
        <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-800/30">
          През последните {priceChanges.days} дни се смени цената на {priceChanges.changes.length}{' '}
          {priceChanges.changes.length === 1 ? 'артикул' : 'артикула'} — засегнати {affected} {affected === 1 ? 'рецепта' : 'рецепти'}.
        </p>
      ) : null}

      {loadError ? <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">{loadError}</p> : null}

      {!graph && !loadError ? <p className="text-sm text-neutral-500">Зареждане…</p> : null}

      {graph ? (
        <ul className="surface divide-y divide-white/[0.06] overflow-hidden">
          {shown.map((r) => {
            const n = graph.lines[r.id]?.length ?? 0;
            const m = usedBy.get(r.id) ?? 0;
            return (
              <li key={r.id}>
                <Link href={`/warehouse/recipes/${r.id}`} className="block px-5 py-4 hover:bg-white/[0.03] sm:px-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold text-accent">{r.code}</p>
                      <p className="mt-0.5 font-semibold break-words text-neutral-900">{r.name}</p>
                      {r.category ? <p className="mt-1 text-xs text-neutral-500">{r.category}</p> : null}
                    </div>
                    <span className="flex flex-wrap items-center gap-2">
                      <PriceBadge impact={priceChanges?.byRecipe[r.id]} />
                      <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge>
                    </span>
                  </div>
                  <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
                    <span>Добив: {formatQty6(r.outputQty)} {r.unit}</span>
                    <span>{n} {n === 1 ? 'компонент' : 'компонента'}</span>
                    {m > 0 ? <span>Вложена в {m} {m === 1 ? 'структура' : 'структури'}</span> : null}
                  </p>
                </Link>
              </li>
            );
          })}
          {shown.length === 0 ? (
            <li className="px-5 py-8 text-center text-sm text-neutral-500">
              {Object.keys(graph.recipes).length === 0 ? 'Още няма структури. Създайте първата с „+ Нова структура“.' : 'Няма намерени структури.'}
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

/** „Поскъпна +3,5 %“ / „Поевтиня −2,1 %“ — red at ≥ 5 %, amber otherwise; the title shows before → after. */
function PriceBadge({ impact }: { impact?: RecipeImpact }) {
  if (!impact) return null;
  const up = impact.delta > 0;
  const label = `${up ? 'Поскъпна' : 'Поевтиня'}${impact.pct !== null ? ` ${formatPct(impact.pct)}` : ' (нова цена)'}`;
  const tone = impact.significant
    ? 'bg-red-50 text-red-700 ring-red-200'
    : 'bg-amber-50 text-amber-800 ring-amber-800/30';
  return (
    <span
      title={`Себестойност за 1 ${impact.unit}: ${fmt2(impact.before)} → ${fmt2(impact.after)} €`}
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${tone}`}
    >
      {label}
    </span>
  );
}

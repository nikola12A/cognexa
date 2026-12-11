'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { INPUT, PageHeader, Section } from '@/components/warehouse/ui';
import CostingView from '@/components/warehouse/recipes/CostingView';
import ExplosionView from '@/components/warehouse/recipes/ExplosionView';
import LossReportView from '@/components/warehouse/recipes/LossReportView';
import RecipeLinesEditor from '@/components/warehouse/recipes/RecipeLinesEditor';
import {
  headerFrom, headerToRecipe, parseDecimal, RecipeHeaderFields, type HeaderDraft,
} from '@/components/warehouse/recipes/RecipeHeaderFields';
import {
  formatQty6, round6, scaleFactor, type DeliveryPrice, type RecipeGraph, type RecipeLine, type WasteNorm,
} from '@/lib/warehouse/recipes';

/** One structure: header, components, scaling, live costing and explosion. Nothing here moves stock. */
export default function RecipeEditorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { articles, articleById, readOnly } = useWarehouseStore();

  const [saved, setSaved] = useState<{
    graph: RecipeGraph; prices: Record<string, DeliveryPrice>; norms: WasteNorm[]; foodService: boolean;
  } | null>(null);
  const [notFound, setNotFound] = useState<string | null>(null);
  const [header, setHeader] = useState<HeaderDraft | null>(null);
  const [lines, setLines] = useState<RecipeLine[]>([]);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [desired, setDesired] = useState('');
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/warehouse/recipes/${id}`, { cache: 'no-store' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setNotFound(body.error ?? 'Неуспешно зареждане.');
      return;
    }
    const graph = body.graph as RecipeGraph;
    setSaved({ graph, prices: body.prices, norms: body.norms ?? [], foodService: Boolean(body.foodService) });
    setHeader(headerFrom(graph.recipes[id]));
    setLines(graph.lines[id] ?? []);
    setDesired(String(graph.recipes[id].outputQty).replace('.', ','));
    setDirty(false);
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  /** The saved graph with THIS structure's header and lines replaced by what is on screen — costing is live before saving. */
  const editedGraph = useMemo<RecipeGraph | null>(() => {
    if (!saved || !header) return null;
    const base = saved.graph.recipes[id];
    const out = parseDecimal(header.outputQty);
    return {
      recipes: {
        ...saved.graph.recipes,
        [id]: { ...base, code: header.code, name: header.name, unit: header.unit, outputQty: Number.isFinite(out) && out > 0 ? out : base.outputQty },
      },
      lines: { ...saved.graph.lines, [id]: lines },
    };
  }, [saved, header, lines, id]);

  if (notFound) {
    return (
      <div className="surface p-8 text-center text-sm text-neutral-500">
        {notFound} <Link href="/warehouse/recipes" className="text-accent">Към рецептурника</Link>
      </div>
    );
  }
  if (!saved || !header || !editedGraph) return <p className="text-sm text-neutral-500">Зареждане…</p>;

  const recipe = editedGraph.recipes[id];
  const desiredQty = parseDecimal(desired);
  let factor: number | null = null;
  let scaleError: string | null = null;
  try {
    factor = scaleFactor(recipe.outputQty, desiredQty);
  } catch (e) {
    scaleError = (e as Error).message;
  }

  async function save() {
    if (busy || !header) return;
    const { recipe: r, errors } = headerToRecipe(header);
    if (!r) return setError(errors.join(' '));
    setBusy(true);
    setError(null);
    setOkMsg(null);
    try {
      const res = await fetch(`/api/warehouse/recipes/${id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recipe: r, lines }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Неуспешен запис.');
      await load();
      setOkMsg('Записано.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (busy || !confirm(`Да изтрия ли структурата „${recipe.name}“? Това не засяга склада.`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/warehouse/recipes/${id}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Неуспешно изтриване.');
      router.push('/warehouse/recipes');
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 pb-24">
      <PageHeader
        back={{ href: '/warehouse/recipes', label: 'Рецептурник' }}
        eyebrow={`Структура · ${recipe.code}`}
        title={recipe.name || '—'}
        description="Себестойността се смята по последната доставна цена на всеки артикул. Записът не променя наличностите."
      />

      {error ? (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm break-words text-red-700 ring-1 ring-red-200">{error}</p>
      ) : null}

      <Section title="01 / Данни">
        {readOnly ? <p className="text-sm">{recipe.name}</p> : (
          <RecipeHeaderFields value={header} onChange={(h) => { setHeader(h); setDirty(true); setOkMsg(null); }} idPrefix="edit" />
        )}
      </Section>

      <Section title="02 / Компоненти">
        <RecipeLinesEditor
          recipeId={id}
          graph={editedGraph}
          lines={lines}
          onChange={(l) => { setLines(l); setDirty(true); setOkMsg(null); }}
          articles={articles}
          articleById={articleById}
          readOnly={readOnly}
          onError={setError}
          norms={saved.norms}
          foodService={saved.foodService}
          prices={saved.prices}
        />
      </Section>

      <Section title="03 / Мащабиране">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-40">
            <label htmlFor="desired" className="mb-1.5 block text-xs font-medium text-neutral-600">Желано количество</label>
            <input id="desired" value={desired} onChange={(e) => setDesired(e.target.value)} inputMode="decimal" className={INPUT} />
          </div>
          <p className="pb-3 text-sm text-neutral-700">{recipe.unit}</p>
          {factor !== null ? <p className="pb-3 text-sm font-semibold text-neutral-900">Коефициент ×{formatQty6(round6(factor))}</p> : null}
        </div>
        {scaleError ? <p role="alert" className="mt-2 text-sm text-red-600">{scaleError}</p> : null}
      </Section>

      {factor !== null ? (
        <>
          <Section title="04 / Калкулация">
            <CostingView graph={editedGraph} recipeId={id} desiredQty={desiredQty} prices={saved.prices} articleById={articleById} />
          </Section>
          <Section title="05 / Разгъване до складови материали">
            <ExplosionView graph={editedGraph} recipeId={id} desiredQty={desiredQty} articleById={articleById} />
          </Section>
          <Section title="06 / Фири и добиви — справка">
            <LossReportView graph={editedGraph} recipeId={id} desiredQty={desiredQty} prices={saved.prices} articleById={articleById} />
          </Section>
        </>
      ) : null}

      {readOnly ? null : (
        // The delete button lives INSIDE the sticky bar, so the bar can never cover it.
        <div className="surface sticky bottom-2 z-10 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <button type="button" onClick={remove} disabled={busy} className="min-h-10 rounded-full px-4 py-2 text-sm font-semibold text-red-600 ring-1 ring-red-200 disabled:opacity-50">
            Изтрий структурата
          </button>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {dirty ? <span className="text-sm font-medium text-amber-700">Има незаписани промени</span> : null}
            {okMsg && !dirty ? <span className="text-sm text-green-700">{okMsg}</span> : null}
            <button type="button" onClick={save} disabled={busy || !dirty} className="btn-primary min-h-10 px-6 py-2.5 text-sm disabled:opacity-50">
              {busy ? 'Записване…' : 'Запази'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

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
import RecipeNotices from '@/components/warehouse/recipes/RecipeNotices';
import ReportsPanel from '@/components/warehouse/recipes/ReportsPanel';
import SavedCalculations from '@/components/warehouse/recipes/SavedCalculations';
import VersionHistory from '@/components/warehouse/recipes/VersionHistory';
import {
  headerFrom, headerToRecipe, parseDecimal, RecipeHeaderFields, type HeaderDraft,
} from '@/components/warehouse/recipes/RecipeHeaderFields';
import {
  formatQty6, round6, scaleFactor, type ArticleLabel, type DeliveryPrice, type NormHistoryRow, type RecipeGraph,
  type RecipeLine, type RecipeVersion, type SavedCalculation, type VersionRef, type WasteNorm,
} from '@/lib/warehouse/recipes';

type History = { versions: RecipeVersion[]; calculations: SavedCalculation[]; normHistory: NormHistoryRow[] };

/**
 * One structure: header, components, scaling, live costing and explosion; and (stage 3)
 * change notices, versions, saved calculations and reports with print / CSV.
 * Nothing here moves stock.
 */
export default function RecipeEditorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { articles, articleById, readOnly } = useWarehouseStore();

  const [saved, setSaved] = useState<{
    graph: RecipeGraph; prices: Record<string, DeliveryPrice>; norms: WasteNorm[]; foodService: boolean;
    articles: Record<string, ArticleLabel>; latestVersions: Record<string, VersionRef>; latestCalculation: SavedCalculation | null;
  } | null>(null);
  const [history, setHistory] = useState<History>({ versions: [], calculations: [], normHistory: [] });
  const [changeNote, setChangeNote] = useState('');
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
    setSaved({
      graph, prices: body.prices, norms: body.norms ?? [], foodService: Boolean(body.foodService),
      articles: body.articles ?? {}, latestVersions: body.latestVersions ?? {}, latestCalculation: body.latestCalculation ?? null,
    });
    // History is secondary: if it fails, the editor still works.
    const h = await fetch(`/api/warehouse/recipes/${id}/history`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (h) setHistory({ versions: h.versions ?? [], calculations: h.calculations ?? [], normHistory: h.normHistory ?? [] });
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
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recipe: r, lines, changeNote: changeNote.trim() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Неуспешен запис.');
      await load();
      setChangeNote('');
      setOkMsg(body.versionNo ? `Записано като версия ${body.versionNo}.` : 'Записано.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (busy || !confirm(`Да изтрия ли структурата „${recipe.name}“? Това не засяга склада. Историята на версиите и записаните калкулации се изтриват заедно с нея.`)) return;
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

  /** „Запиши калкулация“ — the server computes and freezes it; we send only the quantity and a note. */
  async function saveCalculation(qty: number, note: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError(null);
    setOkMsg(null);
    try {
      const res = await fetch(`/api/warehouse/recipes/${id}/calculations`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targetQty: qty, note: note.trim() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Неуспешен запис на калкулацията.');
      await load();
      setOkMsg('Калкулацията е записана.');
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const savedRecipe = saved.graph.recipes[id];
  const reportCtx = {
    recipeId: id, graph: saved.graph, prices: saved.prices, norms: saved.norms, articles: saved.articles,
    latestVersions: saved.latestVersions, ...history,
  };
  const validQty = factor !== null ? desiredQty : null;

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

      <RecipeNotices
        recipeId={id}
        draftLines={lines}
        norms={saved.norms}
        articleById={articleById}
        savedGraph={saved.graph}
        prices={saved.prices}
        latestCalculation={saved.latestCalculation}
        latestVersions={saved.latestVersions}
        dirty={dirty}
        readOnly={readOnly}
        busy={busy}
        onApplyNorms={(next, note) => { setLines(next); setDirty(true); setOkMsg(null); setChangeNote(note.slice(0, 500)); }}
        onSaveCalculation={(qty) => { void saveCalculation(qty, ''); }}
      />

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

      <Section title="07 / Версии">
        <VersionHistory versions={history.versions} graph={saved.graph} articleById={articleById} />
      </Section>

      <Section title="08 / Записани калкулации">
        <SavedCalculations
          recipeId={id}
          recipeCode={savedRecipe.code}
          recipeName={savedRecipe.name}
          unit={savedRecipe.unit}
          calculations={history.calculations}
          savedGraph={saved.graph}
          prices={saved.prices}
          articles={saved.articles}
          latestVersions={saved.latestVersions}
          desiredQty={validQty}
          dirty={dirty}
          readOnly={readOnly}
          busy={busy}
          onSave={saveCalculation}
        />
      </Section>

      <Section title="09 / Справки и печат">
        <ReportsPanel ctx={reportCtx} desiredQty={validQty} dirty={dirty} />
      </Section>

      {readOnly ? null : (
        // Save bar only — the delete action lives in its own section BELOW it, at the very
        // end of the page, so it is never next to „Запази“ and the sticky bar can't cover it.
        <div className="surface sticky bottom-2 z-10 flex flex-wrap items-center justify-end gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center justify-end gap-3">
            {dirty ? (
              <input
                aria-label="Бележка към промяната"
                placeholder="Бележка към промяната (по желание)"
                value={changeNote}
                onChange={(e) => setChangeNote(e.target.value)}
                maxLength={500}
                className="field min-w-0 flex-1 px-3 py-2 text-base sm:w-64 sm:flex-none sm:text-sm"
              />
            ) : null}
            {dirty ? <span className="text-sm font-medium text-amber-700">Има незаписани промени</span> : null}
            {okMsg && !dirty ? <span className="text-sm text-green-700">{okMsg}</span> : null}
            <button type="button" onClick={save} disabled={busy || !dirty} className="btn-primary min-h-10 px-6 py-2.5 text-sm disabled:opacity-50">
              {busy ? 'Записване…' : 'Запази'}
            </button>
          </div>
        </div>
      )}

      {readOnly ? null : (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 ring-1 ring-red-200/40">
          <p className="text-sm text-neutral-500">Изтриването маха структурата заедно с версиите и записаните калкулации.</p>
          <button type="button" onClick={remove} disabled={busy} className="min-h-9 rounded-full px-3 py-1.5 text-xs font-semibold text-red-600 ring-1 ring-red-200 disabled:opacity-50">
            Изтрий структурата
          </button>
        </div>
      )}
    </div>
  );
}

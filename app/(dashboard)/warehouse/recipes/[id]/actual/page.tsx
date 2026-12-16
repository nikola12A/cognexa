'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { INPUT, PageHeader, Section } from '@/components/warehouse/ui';
import ReportTableView from '@/components/warehouse/recipes/ReportTableView';
import { parseDecimal } from '@/components/warehouse/recipes/RecipeHeaderFields';
import {
  bgDate, formatQty6, PVA_NOTE, plannedActualReport,
  type ArticleLabel, type PvaResult, type Recipe, type RecipeVersion,
} from '@/lib/warehouse/recipes';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

type Answer = {
  result: PvaResult; versionLabel: string; recipe: { code: string; name: string; unit: string };
  /** Stage 2: sold through the Входяща кутия in the period (null when it could not be read). */
  soldFromInbox?: { quantity: number; sales: number } | null;
};

/**
 * „Нормативно срещу действително“ (stage 3): the structure's normative (gross) consumption
 * for a produced / sold amount vs what was actually issued from stock in a period.
 * READ ONLY — it compares, it never issues anything.
 */
export default function PlannedVsActualPage() {
  const { id } = useParams<{ id: string }>();
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [articles, setArticles] = useState<Record<string, ArticleLabel>>({});
  const [versions, setVersions] = useState<RecipeVersion[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [portions, setPortions] = useState('');
  const [version, setVersion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ data: Answer; params: string; portions: number; from: string; to: string } | null>(null);

  useEffect(() => {
    const now = new Date();
    setFrom(iso(new Date(now.getFullYear(), now.getMonth(), 1)));
    setTo(iso(now));
    void (async () => {
      const res = await fetch(`/api/warehouse/recipes/${id}`, { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return setLoadError(body.error ?? 'Неуспешно зареждане.');
      const r = body.graph.recipes[id] as Recipe;
      setRecipe(r);
      setArticles(body.articles ?? {});
      setPortions(String(r.outputQty).replace('.', ','));
      const h = await fetch(`/api/warehouse/recipes/${id}/history`, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (h) setVersions(h.versions ?? []);
    })();
  }, [id]);

  async function compare(override?: number) {
    const qty = override ?? parseDecimal(portions);
    if (!Number.isFinite(qty) || qty <= 0) return setError('Количеството трябва да е положително число.');
    setBusy(true);
    setError(null);
    const params = new URLSearchParams({ from, to, portions: String(qty) });
    if (version) params.set('version', version);
    try {
      const res = await fetch(`/api/warehouse/recipes/${id}/planned-actual?${params}`, { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Неуспешно сравнение.');
      setAnswer({ data: body as Answer, params: params.toString(), portions: qty, from, to });
    } catch (e) {
      setError((e as Error).message);
      setAnswer(null);
    } finally {
      setBusy(false);
    }
  }

  if (loadError) {
    return (
      <div className="surface p-8 text-center text-sm text-neutral-500">
        {loadError} <Link href="/warehouse/recipes" className="text-accent">Към рецептурника</Link>
      </div>
    );
  }
  if (!recipe) return <p className="text-sm text-neutral-500">Зареждане…</p>;

  const table = answer ? plannedActualReport(answer.data.result, articles, {
    recipeCode: answer.data.recipe.code, recipeName: answer.data.recipe.name, from: answer.from, to: answer.to,
    portions: answer.portions, unit: answer.data.recipe.unit, versionLabel: answer.data.versionLabel,
  }) : null;
  const sold = answer?.data.soldFromInbox ?? null;
  const withReasons = answer ? answer.data.result.rows.filter((r) => Object.keys(r.reasons).length > 0) : [];

  return (
    <div className="space-y-5">
      <PageHeader
        back={{ href: `/warehouse/recipes/${id}`, label: recipe.name }}
        eyebrow={`Структура · ${recipe.code}`}
        title="Нормативно срещу действително"
        description="Колко е трябвало да се вложи по рецептата за произведеното/продаденото количество и колко реално е изписано от склада за същия период."
      />

      <Section title="Период и количество">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="pva-from" className="mb-1.5 block text-xs font-medium text-neutral-600">От</label>
            <input id="pva-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={INPUT} />
          </div>
          <div>
            <label htmlFor="pva-to" className="mb-1.5 block text-xs font-medium text-neutral-600">До</label>
            <input id="pva-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className={INPUT} />
          </div>
          <div>
            <label htmlFor="pva-qty" className="mb-1.5 block text-xs font-medium text-neutral-600">Произведено / продадено количество ({recipe.unit})</label>
            <input id="pva-qty" value={portions} onChange={(e) => setPortions(e.target.value)} inputMode="decimal" className={INPUT} />
            {sold && sold.quantity > 0 ? (
              <p className="mt-1.5 text-xs text-neutral-600">
                По продажби от Входяща кутия в периода: {formatQty6(sold.quantity)} {recipe.unit} ({sold.sales} {sold.sales === 1 ? 'продажба' : 'продажби'}){' '}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => { setPortions(String(sold.quantity).replace('.', ',')); void compare(sold.quantity); }}
                  className="font-semibold text-accent hover:underline disabled:opacity-50"
                >
                  — Използвай
                </button>
              </p>
            ) : null}
          </div>
          <div>
            <label htmlFor="pva-version" className="mb-1.5 block text-xs font-medium text-neutral-600">Рецепта</label>
            <select id="pva-version" value={version} onChange={(e) => setVersion(e.target.value)} className={INPUT}>
              <option value="">Текуща</option>
              {[...versions].sort((a, b) => b.versionNo - a.versionNo).map((v) => (
                <option key={v.id} value={v.id}>в.{v.versionNo} · {bgDate(v.createdAt)}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => void compare()} disabled={busy} className="btn-primary min-h-10 px-6 py-2.5 text-sm disabled:opacity-50">
            {busy ? 'Сравняване…' : 'Сравни'}
          </button>
          {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
        </div>
        <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-800/30">{PVA_NOTE}</p>
      </Section>

      {table && answer ? (
        <Section title="Резултат">
          <ReportTableView
            table={table}
            recipeCode={recipe.code}
            printHref={`/warehouse/recipes/${id}/print?r=actual&${answer.params}`}
          />
          {withReasons.length ? (
            <div className="mt-4">
              <p className="mb-1 text-sm font-semibold text-neutral-900">Изписано по основание</p>
              <ul className="space-y-1 text-sm text-neutral-700">
                {withReasons.map((r) => {
                  const a = articles[r.articleId];
                  return (
                    <li key={r.articleId} className="break-words">
                      • {a ? `${a.name} (${a.code})` : 'Непознат артикул'}: {Object.entries(r.reasons).map(([k, v]) => `${k} ${formatQty6(v)}`).join(' · ')}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </Section>
      ) : null}
    </div>
  );
}

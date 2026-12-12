'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import ReportTableView from '@/components/warehouse/recipes/ReportTableView';
import { buildRecipeReport, type ReportChoice, type ReportContext } from '@/components/warehouse/recipes/ReportsPanel';
import {
  bgDate, calcCardReport, plannedActualReport, type ReportTable, type SavedCalculation,
} from '@/lib/warehouse/recipes';

const CHOICES = ['tech', 'calc', 'losses', 'norms', 'journal', 'actual'] as const;
type PrintChoice = (typeof CHOICES)[number];

/**
 * A4 print view of any of the six reports (stage 3). Built with the SAME pure builders
 * as the screen and CSV. ?r=tech|calc|losses|norms|journal|actual (+ qty, calc, from, to, portions, version).
 * The report creates no stock movement.
 */
export default function RecipePrintPage() {
  const { id } = useParams<{ id: string }>();
  const [state, setState] = useState<{ company: string; table: ReportTable } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const q = new URLSearchParams(window.location.search);
        const r = (CHOICES as readonly string[]).includes(q.get('r') ?? '') ? (q.get('r') as PrintChoice) : 'tech';
        const res = await fetch(`/api/warehouse/recipes/${id}`, { cache: 'no-store' });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? 'Неуспешно зареждане.');
        const company = String(body.company ?? '');
        const recipe = body.graph.recipes[id];
        let table: ReportTable;
        if (r === 'actual') {
          const params = new URLSearchParams();
          for (const k of ['from', 'to', 'portions', 'version']) { const v = q.get(k); if (v) params.set(k, v); }
          const a = await fetch(`/api/warehouse/recipes/${id}/planned-actual?${params}`, { cache: 'no-store' });
          const ab = await a.json().catch(() => ({}));
          if (!a.ok) throw new Error(ab.error ?? 'Неуспешно сравнение.');
          table = plannedActualReport(ab.result, body.articles ?? {}, {
            recipeCode: ab.recipe.code, recipeName: ab.recipe.name, from: params.get('from') ?? '', to: params.get('to') ?? '',
            portions: Number(params.get('portions')), unit: ab.recipe.unit, versionLabel: ab.versionLabel,
          });
        } else {
          const needsHistory = r === 'calc' || r === 'journal';
          const h = needsHistory
            ? await fetch(`/api/warehouse/recipes/${id}/history`, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null))
            : null;
          if (needsHistory && !h) throw new Error('Неуспешно зареждане на историята.');
          const calcId = q.get('calc');
          if (r === 'calc' && calcId) {
            const c = (h.calculations as SavedCalculation[]).find((x) => x.id === calcId);
            if (!c) throw new Error('Записаната калкулация не е намерена.');
            table = calcCardReport(c.snapshot, { recipeCode: recipe.code, recipeName: recipe.name, savedAt: c.createdAt, savedBy: c.createdByName });
          } else {
            const ctx: ReportContext = {
              recipeId: id, graph: body.graph, prices: body.prices ?? {}, norms: body.norms ?? [], articles: body.articles ?? {},
              latestVersions: body.latestVersions ?? {}, versions: h?.versions ?? [], calculations: h?.calculations ?? [],
              normHistory: h?.normHistory ?? [],
            };
            const qty = Number((q.get('qty') ?? '').replace(',', '.'));
            table = buildRecipeReport(r as ReportChoice, Number.isFinite(qty) && qty > 0 ? qty : recipe.outputQty, ctx);
          }
        }
        setState({ company, table });
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [id]);

  const now = new Date();
  const printed = bgDate(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`);

  return (
    <div>
      <div className="print-toolbar no-print mb-4 flex flex-wrap gap-2">
        <button type="button" onClick={() => window.print()} disabled={!state}>Печат / Запази като PDF</button>
        <button type="button" onClick={() => window.history.back()}>Назад</button>
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {!state && !error ? <p className="muted">Зареждане…</p> : null}
      {state ? (
        <>
          <p className="muted">{state.company}</p>
          <h1>{state.table.title}</h1>
          {state.table.subtitle ? <p>{state.table.subtitle}</p> : null}
          <p className="muted">Отпечатано: {printed}</p>
          <ReportTableView table={state.table} variant="print" />
          {state.table.notes.length ? (
            <ul style={{ marginTop: '3mm' }}>
              {state.table.notes.map((n, i) => <li key={i}>{n}</li>)}
            </ul>
          ) : null}
          <p className="muted" style={{ marginTop: '4mm' }}>Справката не създава складово движение.</p>
        </>
      ) : null}
    </div>
  );
}

'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { INPUT, Section, batchLabel } from '@/components/warehouse/ui';
import { parseDecimal } from '@/components/warehouse/recipes/RecipeHeaderFields';
import { formatQty6 } from '@/lib/warehouse/recipes';
import type { SaleResult, SalesContext, SalesPreview } from '@/lib/warehouse/server/sales';

type LineDraft = { key: number; writtenName: string; recipeId: string; qty: string; how: string | null };

const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const bgDay = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return d && m && y ? `${d}.${m}.${y}` : iso;
};
const HOW_LABEL: Record<string, string> = { ai: 'AI', code: 'по код', name: 'по име', fuzzy: 'по име' };
const STATUS_SUFFIX: Record<string, string> = { 'Чернова': ' · чернова', 'Неактивна': ' · неактивна' };

/**
 * Review a sale before anything leaves stock: per sold line a recipe (prefilled, changeable) and a
 * quantity; a date and a warehouse; below it the server's proposed issue — recipes exploded to stock
 * articles at gross quantities, FEFO batches, shortages in red. Only „Потвърди и изпиши“ writes, and the
 * server re-computes the proposal itself (it never takes quantities from here).
 */
export default function SalesConfirm({
  itemId, context, onConfirmed, onReload,
}: {
  itemId: string;
  context: SalesContext;
  onConfirmed: (r: { result: SaleResult; filed: number }) => void;
  onReload: () => void;
}) {
  const nextKey = useRef(0);
  const [date, setDate] = useState(context.date ?? todayLocal());
  const [warehouseId, setWarehouseId] = useState(context.warehouses[0]?.id ?? '');
  const [lines, setLines] = useState<LineDraft[]>(() => {
    const init = context.suggestions.map((s) => ({
      key: nextKey.current++, writtenName: s.writtenName, recipeId: s.recipeId ?? '',
      qty: s.quantity !== null ? String(s.quantity).replace('.', ',') : '', how: s.how,
    }));
    return init.length ? init : [{ key: nextKey.current++, writtenName: '', recipeId: '', qty: '', how: null }];
  });
  const [preview, setPreview] = useState<SalesPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const recipesById = useMemo(() => new Map(context.recipes.map((r) => [r.id, r])), [context.recipes]);

  const draft = useMemo(() => {
    const out: { recipeId: string; quantity: number; writtenName: string }[] = [];
    for (const l of lines) {
      const q = parseDecimal(l.qty);
      if (!l.recipeId || !Number.isFinite(q) || q <= 0) return null;
      out.push({ recipeId: l.recipeId, quantity: q, writtenName: l.writtenName.trim().slice(0, 200) });
    }
    if (!out.length || !warehouseId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    return { date, warehouseId, lines: out };
  }, [lines, warehouseId, date]);
  const draftJson = draft ? JSON.stringify(draft) : '';

  // Debounced preview on every valid change; the server computes, nothing is written.
  useEffect(() => {
    if (!draftJson) { setPreview(null); setPreviewError(null); setLoading(false); return; }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/warehouse/inbox/${itemId}/sales/preview`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: draftJson, signal: ctrl.signal,
        });
        const body = (await res.json().catch(() => null)) as { preview?: SalesPreview; error?: string } | null;
        if (!res.ok || !body?.preview) throw new Error(body?.error ?? 'Неуспешно изчисление.');
        setPreview(body.preview);
        setPreviewError(null);
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        setPreview(null);
        setPreviewError((e as Error).message);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 400);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [draftJson, itemId]);

  const update = (key: number, patch: Partial<LineDraft>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const shortage = preview?.perArticle.some((p) => p.level === 'shortage') ?? false;
  const missing = lines.some((l) => !l.recipeId || !(parseDecimal(l.qty) > 0));
  const disabled = saving || loading || !draft || !preview || preview.blocking || !warehouseId;

  async function confirm() {
    if (disabled || !draft) return;
    if (shortage && !window.confirm('Някои артикули ще останат с отрицателна наличност. Продължавам?')) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch(`/api/warehouse/inbox/${itemId}/sales`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft),
      });
      const body = (await res.json().catch(() => null)) as { result?: SaleResult; filed?: number; error?: string } | null;
      if (res.status === 409) {
        setSaveError(body?.error ?? 'Тази продажба вече е изписана или отхвърлена.');
        setTimeout(onReload, 1500);
        return;
      }
      if (!res.ok || !body?.result) throw new Error(body?.error ?? 'Неуспешно изписване.');
      onConfirmed({ result: body.result, filed: body.filed ?? 0 });
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <Section title="Дата и склад">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="sale-date" className="mb-1.5 block text-xs font-medium text-neutral-600">Дата на продажбата</label>
            <input id="sale-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={INPUT} />
          </div>
          <div>
            <label htmlFor="sale-wh" className="mb-1.5 block text-xs font-medium text-neutral-600">Склад, от който се изписва</label>
            {context.warehouses.length ? (
              <select id="sale-wh" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={INPUT}>
                {context.warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
              </select>
            ) : (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">Няма склад, в който е разрешено изписване.</p>
            )}
          </div>
        </div>
      </Section>

      <Section title="Продадени позиции">
        {context.recipes.length === 0 ? (
          <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-800/30">
            Още нямате рецепти — въведете ги в Рецептурник, за да може продажбата да се изпише.
          </p>
        ) : null}
        <div className="space-y-3">
          {lines.map((l, i) => {
            const r = recipesById.get(l.recipeId);
            return (
              <div key={l.key} className="grid gap-2 rounded-xl bg-white/[0.03] p-3 ring-1 ring-white/[0.06] sm:grid-cols-[1fr_1.6fr_8rem_auto] sm:items-end">
                <div>
                  <label htmlFor={`w-${l.key}`} className="mb-1 block text-xs text-neutral-500">Както е написано</label>
                  <input id={`w-${l.key}`} value={l.writtenName} onChange={(e) => update(l.key, { writtenName: e.target.value })} className={INPUT} maxLength={200} />
                </div>
                <div>
                  <label htmlFor={`r-${l.key}`} className="mb-1 block text-xs text-neutral-500">
                    Рецепта{l.how && l.recipeId ? <span className="ml-2 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] text-neutral-800 ring-1 ring-indigo-200">{HOW_LABEL[l.how]}</span> : null}
                  </label>
                  <select
                    id={`r-${l.key}`}
                    value={l.recipeId}
                    onChange={(e) => update(l.key, { recipeId: e.target.value, how: null })}
                    className={`${INPUT} ${l.recipeId ? '' : 'ring-1 ring-amber-800/40'}`}
                  >
                    <option value="">— изберете —</option>
                    {context.recipes.map((x) => (
                      <option key={x.id} value={x.id}>{x.code} — {x.name} ({x.unit}){STATUS_SUFFIX[x.status] ?? ''}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor={`q-${l.key}`} className="mb-1 block text-xs text-neutral-500">Количество{r ? ` (${r.unit})` : ''}</label>
                  <input id={`q-${l.key}`} value={l.qty} onChange={(e) => update(l.key, { qty: e.target.value })} inputMode="decimal" className={INPUT} />
                </div>
                <button
                  type="button"
                  disabled={lines.length === 1}
                  onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                  className="justify-self-start rounded-full px-3 py-2 text-xs font-semibold text-neutral-500 ring-1 ring-white/10 hover:text-red-700 disabled:opacity-40"
                  aria-label={`Премахни ред ${i + 1}`}
                >
                  Премахни
                </button>
              </div>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setLines((ls) => [...ls, { key: nextKey.current++, writtenName: '', recipeId: '', qty: '', how: null }])}
          className="mt-3 rounded-full px-4 py-2 text-sm font-semibold text-accent ring-1 ring-accent/40 hover:bg-accent/10"
        >
          + Добави ред
        </button>
      </Section>

      <Section title="Предложено изписване">
        {!draft ? (
          <p className="text-sm text-neutral-600">
            {missing ? 'Изберете рецепта и количество за всеки ред, за да видите какво ще се изпише.' : 'Изберете дата и склад.'}
          </p>
        ) : null}
        {loading ? <p className="text-sm text-neutral-500" aria-live="polite">Изчислявам…</p> : null}
        {previewError ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{previewError}</p> : null}
        {preview && draft ? (
          <div className="space-y-4">
            {preview.errors.length ? (
              <ul role="alert" className="space-y-0.5 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
                {preview.errors.map((e) => <li key={e}>• {e}</li>)}
              </ul>
            ) : null}
            {preview.warnings.length ? (
              <ul className="space-y-0.5 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-800/30">
                {preview.warnings.map((w) => <li key={w}>• {w}</li>)}
              </ul>
            ) : null}
            {preview.perArticle.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="text-xs text-neutral-500">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Артикул</th>
                      <th className="py-2 pr-3 text-right font-medium">Нужно (бруто)</th>
                      <th className="py-2 pr-3 text-right font-medium">Налично в склада</th>
                      <th className="py-2 pr-3 text-right font-medium">Ще остане</th>
                      <th className="py-2 font-medium">Партиди (FEFO)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {preview.perArticle.map((p) => (
                      <tr key={p.articleId} className={p.level === 'shortage' ? 'bg-red-50 text-red-700' : 'text-neutral-800'}>
                        <td className="py-2 pr-3 align-top">
                          <span className="font-medium">{p.name}</span> <span className="text-xs opacity-70">{p.code}</span>
                          {p.level === 'shortage' ? (
                            <p className="text-xs font-semibold">Недостиг {formatQty6(p.shortfall)} {p.unit} — ще остане отрицателна наличност</p>
                          ) : null}
                          {p.expiredSkipped > 0 ? (
                            <p className="text-xs text-amber-800">С изтекъл срок (не се изписва): {formatQty6(p.expiredSkipped)} {p.unit}</p>
                          ) : null}
                        </td>
                        <td className="py-2 pr-3 text-right align-top whitespace-nowrap">{formatQty6(p.required)} {p.unit}</td>
                        <td className="py-2 pr-3 text-right align-top whitespace-nowrap">{formatQty6(p.available)} {p.unit}</td>
                        <td className="py-2 pr-3 text-right align-top font-semibold whitespace-nowrap">{formatQty6(p.remaining)} {p.unit}</td>
                        <td className="py-2 align-top text-xs">
                          {p.allocations.map((a) => (
                            <span key={a.batch} className="block">{batchLabel(a.batch)}{a.expiryDate ? ` · ${bgDay(a.expiryDate)}` : ''} · {formatQty6(a.quantity)}</span>
                          ))}
                          {p.shortfall > 0 ? <span className="block">без партида · {formatQty6(p.shortfall)}</span> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {preview.resources.length ? (
              <div>
                <p className="mb-1 text-xs font-medium text-neutral-500">Не се изписва (нескладови компоненти)</p>
                <ul className="space-y-0.5 text-sm text-neutral-600">
                  {preview.resources.map((r) => (
                    <li key={`${r.kind}-${r.name}-${r.unit}`}>• {r.kindLabel}: {r.name} — {formatQty6(r.quantity)} {r.unit}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </Section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void confirm()} disabled={disabled} className="btn-primary min-h-10 px-6 py-2.5 text-sm disabled:opacity-50">
          {saving ? 'Изписвам…' : 'Потвърди и изпиши'}
        </button>
        <p className="text-xs text-neutral-500">Нищо не излиза от склада преди това потвърждение.</p>
      </div>
      {saveError ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{saveError}</p> : null}
    </div>
  );
}

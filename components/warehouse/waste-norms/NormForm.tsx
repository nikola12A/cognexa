'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { INPUT, Label } from '@/components/warehouse/ui';
import { parseDecimal } from '@/components/warehouse/recipes/RecipeHeaderFields';
import { ARTICLE_CATEGORIES } from '@/lib/warehouse/types';
import {
  BASIS_LABELS, formatQty6, LOSS_BASES, LOSS_TYPE_LABELS, LOSS_TYPES, NORM_SOURCE_LABELS, NORM_SOURCE_TYPES, NORM_STATUSES,
  PROCESS_STAGES, STAGE_DEFAULT_LOSS_TYPE, STAGE_LABELS, stageFactor,
  type LossBasis, type LossType, type NormSourceType, type NormStatus, type ProcessStage, type WasteNorm,
} from '@/lib/warehouse/recipes';

/**
 * Add / edit one waste or yield norm. No value is ever pre-filled or suggested:
 * the directory ships empty and every percentage is the firm's own, with its source.
 */
export const NORM_STATUS_TONE: Record<NormStatus, 'green' | 'violet' | 'amber' | 'neutral'> = {
  'Одобрена': 'green', 'Проверена': 'violet', 'Проект': 'amber', 'Неактивна': 'neutral',
};

type Draft = {
  target: 'article' | 'group';
  articleId: string; productGroup: string;
  stage: ProcessStage; lossType: LossType; basis: LossBasis; percent: string;
  startState: string; endState: string; unitBasis: string;
  sourceType: NormSourceType; docName: string; publisher: string; docVersion: string;
  introducedOn: string; validFrom: string; validTo: string;
  status: NormStatus; note: string;
};

const fromNorm = (n: WasteNorm): Draft => ({
  target: n.articleId ? 'article' : 'group', articleId: n.articleId ?? '', productGroup: n.productGroup,
  stage: n.stage, lossType: n.lossType, basis: n.basis, percent: String(n.percent).replace('.', ','),
  startState: n.startState, endState: n.endState, unitBasis: n.unitBasis,
  sourceType: n.sourceType, docName: n.docName, publisher: n.publisher, docVersion: n.docVersion,
  introducedOn: n.introducedOn ?? '', validFrom: n.validFrom ?? '', validTo: n.validTo ?? '',
  status: n.status, note: n.note,
});

export const emptyNormDraft = (prefill?: { articleId?: string; stage?: ProcessStage }): Draft => {
  const stage = prefill?.stage ?? 'cleaning';
  return {
    target: prefill?.articleId ? 'article' : 'group', articleId: prefill?.articleId ?? '', productGroup: '',
    stage, lossType: STAGE_DEFAULT_LOSS_TYPE[stage], basis: 'waste', percent: '',
    startState: '', endState: '', unitBasis: '', sourceType: 'internal', docName: '', publisher: '', docVersion: '',
    introducedOn: '', validFrom: '', validTo: '', status: 'Проект', note: '',
  };
};

export function NormForm({
  norm, prefill, onSaved, onCancel,
}: {
  norm: WasteNorm | null;
  prefill?: { articleId?: string; stage?: ProcessStage };
  onSaved: () => void;
  onCancel: () => void;
}) {
  const { articles, articleById } = useWarehouseStore();
  const [d, setD] = useState<Draft>(() => (norm ? fromNorm(norm) : emptyNormDraft(prefill)));
  const [artQuery, setArtQuery] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const id = norm?.id ?? 'new';

  const shownArticles = useMemo(() => {
    const q = artQuery.trim().toLowerCase();
    return articles
      .filter((a) => a.id === d.articleId || !q || a.name.toLowerCase().includes(q) || a.code.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'bg'))
      .slice(0, 200);
  }, [articles, artQuery, d.articleId]);

  const pct = parseDecimal(d.percent);
  const pctOk = Number.isFinite(pct) && (d.basis === 'waste' ? pct >= 0 && pct < 100 : pct > 0 && pct <= 1000);
  const hint = pctOk
    ? d.basis === 'waste'
      ? `фира ${d.percent} % → от 1 кг брутно остават ${formatQty6(stageFactor({ basis: 'waste', percent: pct }))} кг нетно`
      : `добив ${d.percent} % → от 1 кг входно се получават ${formatQty6(stageFactor({ basis: 'yield', percent: pct }))} кг`
    : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const errs: string[] = [];
    if (d.target === 'article' && !d.articleId) errs.push('Изберете артикул.');
    if (d.target === 'group' && !d.productGroup.trim()) errs.push('Въведете продуктова група.');
    if (!pctOk) errs.push(d.basis === 'waste' ? 'Фирата трябва да е между 0 и 99,99 %.' : 'Добивът трябва да е между 0,01 и 1000 %.');
    if (d.validFrom && d.validTo && d.validTo < d.validFrom) errs.push('„Валидна до“ е преди „Валидна от“.');
    if (d.sourceType !== 'manual' && d.sourceType !== 'internal' && !d.docName.trim()) errs.push('Посочете документа (източника) на нормата.');
    setErrors(errs);
    if (errs.length) return;
    const body = {
      articleId: d.target === 'article' ? d.articleId : null,
      productGroup: d.target === 'group' ? d.productGroup.trim() : '',
      stage: d.stage, lossType: d.lossType, basis: d.basis, percent: pct,
      startState: d.startState, endState: d.endState, unitBasis: d.unitBasis,
      sourceType: d.sourceType, docName: d.docName, publisher: d.publisher, docVersion: d.docVersion,
      introducedOn: d.introducedOn || null, validFrom: d.validFrom || null, validTo: d.validTo || null,
      status: d.status, note: d.note,
    };
    setBusy(true);
    try {
      const res = await fetch(norm ? `/api/warehouse/waste-norms/${norm.id}` : '/api/warehouse/waste-norms', {
        method: norm ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error ?? 'Неуспешен запис.');
      onSaved();
    } catch (err) {
      setErrors([(err as Error).message]);
    } finally {
      setBusy(false);
    }
  }

  const art = d.articleId ? articleById(d.articleId) : undefined;

  return (
    <form onSubmit={submit} className="surface space-y-5 p-5 sm:p-6" noValidate>
      <h2 className="font-display text-lg font-semibold text-neutral-900">{norm ? 'Промяна на норма' : 'Нова норма'}</h2>
      {errors.length ? (
        <ul role="alert" className="space-y-1 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          {errors.map((x) => <li key={x}>• {x}</li>)}
        </ul>
      ) : null}

      <fieldset className="space-y-3">
        <legend className="mb-1.5 text-xs font-medium text-neutral-600">За какво се отнася <span className="text-accent">*</span></legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="inline-flex min-h-10 items-center gap-2"><input type="radio" name={`${id}-target`} checked={d.target === 'article'} onChange={() => set({ target: 'article' })} /> Артикул</label>
          <label className="inline-flex min-h-10 items-center gap-2"><input type="radio" name={`${id}-target`} checked={d.target === 'group'} onChange={() => set({ target: 'group' })} /> Продуктова група</label>
        </div>
        {d.target === 'article' ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <input type="search" value={artQuery} onChange={(e) => setArtQuery(e.target.value)} placeholder="Търсене по име или код…" aria-label="Търсене на артикул" className={INPUT} />
            <select value={d.articleId} onChange={(e) => set({ articleId: e.target.value })} aria-label="Артикул" className={INPUT}>
              <option value="">— изберете артикул —</option>
              {shownArticles.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.code})</option>)}
            </select>
            {art ? <p className="text-xs text-neutral-500 sm:col-span-2">Група на артикула: {art.category}</p> : null}
          </div>
        ) : (
          <div>
            <input list={`${id}-groups`} value={d.productGroup} onChange={(e) => set({ productGroup: e.target.value })} placeholder="напр. категорията на артикулите" aria-label="Продуктова група" className={INPUT} />
            <datalist id={`${id}-groups`}>{ARTICLE_CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
            <p className="mt-1 text-xs text-neutral-500">Сравнява се с категорията на артикула. Норма за конкретен артикул има предимство пред групова.</p>
          </div>
        )}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${id}-stage`} required>Етап на обработка</Label>
          <select id={`${id}-stage`} value={d.stage} onChange={(e) => { const stage = e.target.value as ProcessStage; set({ stage, lossType: STAGE_DEFAULT_LOSS_TYPE[stage] }); }} className={INPUT}>
            {PROCESS_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor={`${id}-type`} required>Вид загуба / добив</Label>
          <select id={`${id}-type`} value={d.lossType} onChange={(e) => set({ lossType: e.target.value as LossType })} className={INPUT}>
            {LOSS_TYPES.map((t) => <option key={t} value={t}>{LOSS_TYPE_LABELS[t]}</option>)}
          </select>
        </div>
      </div>

      <fieldset>
        <legend className="mb-1.5 text-xs font-medium text-neutral-600">Основа <span className="text-accent">*</span></legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {LOSS_BASES.map((b) => (
            <label key={b} className="inline-flex min-h-10 items-center gap-2">
              <input type="radio" name={`${id}-basis`} checked={d.basis === b} onChange={() => set({ basis: b })} />
              {b === 'waste' ? 'Фира спрямо брутното' : 'Добив спрямо входното'}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${id}-pct`} required>Процент ({BASIS_LABELS[d.basis]})</Label>
          <input id={`${id}-pct`} inputMode="decimal" value={d.percent} onChange={(e) => set({ percent: e.target.value })} placeholder="въведете стойността от източника" className={INPUT} />
          {hint ? <p className="mt-1 text-xs text-neutral-500">{hint}</p> : null}
        </div>
        <div>
          <Label htmlFor={`${id}-unit`}>Мярка / база</Label>
          <input id={`${id}-unit`} value={d.unitBasis} onChange={(e) => set({ unitBasis: e.target.value })} placeholder="напр. кг" className={INPUT} />
        </div>
        <div>
          <Label htmlFor={`${id}-start`}>Начално състояние</Label>
          <input id={`${id}-start`} value={d.startState} onChange={(e) => set({ startState: e.target.value })} placeholder="напр. замразено, непочистено" className={INPUT} />
        </div>
        <div>
          <Label htmlFor={`${id}-end`}>Крайно състояние</Label>
          <input id={`${id}-end`} value={d.endState} onChange={(e) => set({ endState: e.target.value })} placeholder="напр. почистено, сварено" className={INPUT} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${id}-src`} required>Вид източник</Label>
          <select id={`${id}-src`} value={d.sourceType} onChange={(e) => set({ sourceType: e.target.value as NormSourceType })} className={INPUT}>
            {NORM_SOURCE_TYPES.map((s) => <option key={s} value={s}>{NORM_SOURCE_LABELS[s]}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor={`${id}-doc`}>Документ</Label>
          <input id={`${id}-doc`} value={d.docName} onChange={(e) => set({ docName: e.target.value })} placeholder="наименование на сборника / стандарта / заповедта" className={INPUT} />
        </div>
        <div>
          <Label htmlFor={`${id}-pub`}>Издател</Label>
          <input id={`${id}-pub`} value={d.publisher} onChange={(e) => set({ publisher: e.target.value })} className={INPUT} />
        </div>
        <div>
          <Label htmlFor={`${id}-ver`}>Година / версия</Label>
          <input id={`${id}-ver`} value={d.docVersion} onChange={(e) => set({ docVersion: e.target.value })} className={INPUT} />
        </div>
        <div>
          <Label htmlFor={`${id}-intro`}>Въведена на</Label>
          <input id={`${id}-intro`} type="date" value={d.introducedOn} onChange={(e) => set({ introducedOn: e.target.value })} className={INPUT} />
        </div>
        <div>
          <Label htmlFor={`${id}-status`} required>Статус</Label>
          <select id={`${id}-status`} value={d.status} onChange={(e) => set({ status: e.target.value as NormStatus })} className={INPUT}>
            {NORM_STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
          <p className="mt-1 text-xs text-neutral-500">Автоматично се предлага само „Одобрена“ и валидна към днес норма.</p>
        </div>
        <div>
          <Label htmlFor={`${id}-from`}>Валидна от</Label>
          <input id={`${id}-from`} type="date" value={d.validFrom} onChange={(e) => set({ validFrom: e.target.value })} className={INPUT} />
        </div>
        <div>
          <Label htmlFor={`${id}-to`}>Валидна до</Label>
          <input id={`${id}-to`} type="date" value={d.validTo} onChange={(e) => set({ validTo: e.target.value })} className={INPUT} />
        </div>
      </div>

      <div>
        <Label htmlFor={`${id}-note`}>Бележка</Label>
        <textarea id={`${id}-note`} rows={2} value={d.note} onChange={(e) => set({ note: e.target.value })} className={INPUT} />
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="btn-primary min-h-10 px-5 py-2.5 text-sm disabled:opacity-50">
          {busy ? 'Записване…' : norm ? 'Запази промените' : 'Добави нормата'}
        </button>
        <button type="button" onClick={onCancel} className="min-h-10 rounded-full px-5 py-2.5 text-sm ring-1 ring-neutral-300/60">Отказ</button>
      </div>
    </form>
  );
}

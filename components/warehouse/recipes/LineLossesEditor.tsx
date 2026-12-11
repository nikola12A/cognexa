'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, INPUT } from '@/components/warehouse/ui';
import { NORM_STATUS_TONE } from '@/components/warehouse/waste-norms/NormForm';
import {
  BASIS_LABELS, formatQty6, LOSS_TYPE_LABELS, lineQuantities, lossText, lossValues, normToLoss, PROCESS_STAGES,
  QTY_MODE_LABELS, QTY_MODES, selectNorm, STAGE_DEFAULT_LOSS_TYPE, STAGE_LABELS, validateLosses,
  type DeliveryPrice, type LineLoss, type LossBasis, type ProcessStage, type QtyMode, type RecipeLine, type WasteNorm,
} from '@/lib/warehouse/recipes';
import { formatMoney, type Article } from '@/lib/warehouse/types';
import { parseDecimal } from './RecipeHeaderFields';

type ArticleLine = Extract<RecipeLine, { kind: 'article' }>;
type Patch = { qtyMode?: QtyMode; losses?: LineLoss[] };

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const bgDateTime = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('bg-BG');
};

/**
 * „Фири и добиви“ on one stock-article line. Profile ON: ordered stages from the
 * firm's norms (only „Одобрена“ + valid today is auto-suggested). Profile OFF: one
 * generic manual loss %. Every change is validated first; the server checks again.
 * Values here never move stock.
 */
export default function LineLossesEditor({
  index, line, art, norms, foodService, price, readOnly, onChange, onError,
}: {
  index: number;
  line: ArticleLine;
  art: Article | undefined;
  norms: WasteNorm[];
  foodService: boolean;
  price: DeliveryPrice | undefined;
  readOnly: boolean;
  onChange: (patch: Patch) => boolean;
  onError: (message: string | null) => void;
}) {
  const losses = line.losses ?? [];
  const mode = line.qtyMode ?? 'gross';
  const unit = art?.unit ?? '';
  const [notice, setNotice] = useState<{ stage: ProcessStage; text: string; tone: 'green' | 'amber' } | null>(null);
  const [manualFor, setManualFor] = useState<number | 'new' | null>(null);
  const [manualStage, setManualStage] = useState<ProcessStage | null>(null);
  const [mBasis, setMBasis] = useState<LossBasis>('waste');
  const [mPct, setMPct] = useState('');

  function apply(next: LineLoss[], patch: Patch = {}): boolean {
    const msg = validateLosses(next);
    if (msg) {
      onError(msg);
      return false;
    }
    return onChange({ ...patch, losses: next });
  }

  let q: ReturnType<typeof lineQuantities> | null = null;
  let qErr: string | null = null;
  try {
    q = lineQuantities(line);
  } catch (e) {
    qErr = (e as Error).message;
  }

  const result = losses.length > 0 && q ? (
    <div className="rounded-lg bg-neutral-100 px-3 py-2 text-xs text-neutral-700 ring-1 ring-neutral-300/60">
      <p>
        Брутно <strong>{formatQty6(q.gross)} {unit}</strong> · Нетно <strong>{formatQty6(q.net)} {unit}</strong> ·{' '}
        {q.waste < 0 ? <>Привес <strong>{formatQty6(-q.waste)} {unit}</strong></> : <>Фира <strong>{formatQty6(q.waste)} {unit}</strong></>}
      </p>
      {price ? (() => {
        const v = lossValues(q.gross, q.net, price.unitPrice);
        return (
          <p className="mt-1">
            Стойност преди обработка {formatMoney(v.grossValue)} · Фира {formatMoney(v.wasteValue)}
            {v.netUnitCost !== null ? <> · Себестойност на 1 {unit} нетно {formatMoney(v.netUnitCost)}</> : null}
          </p>
        );
      })() : <p className="mt-1 text-red-600">липсва цена</p>}
    </div>
  ) : null;

  const modeToggle = (losses.length > 0 || foodService) ? (
    <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-600">
      <span>Въведеното количество е:</span>
      <div className="inline-flex overflow-hidden rounded-lg ring-1 ring-neutral-300/60" role="group" aria-label="Режим на количеството">
        {QTY_MODES.map((m) => (
          <button key={m} type="button" disabled={readOnly} aria-pressed={mode === m}
            onClick={() => { if (m !== mode) onChange({ qtyMode: m }); }}
            className={`min-h-10 px-4 text-sm ${mode === m ? 'bg-accent/15 font-semibold text-accent' : ''}`}>
            {QTY_MODE_LABELS[m]}
          </button>
        ))}
      </div>
    </div>
  ) : null;

  /* ---------------------------------------------------------------- profile OFF */
  if (!foodService) {
    const generic = losses.length === 1 && losses[0].stage === 'other' && losses[0].source === 'manual' && losses[0].basis === 'waste';
    const foodStages = losses.length > 0 && !generic;
    return (
      <div className="col-span-2 space-y-2 sm:col-span-4">
        {foodStages ? (
          <div className="space-y-1 rounded-lg px-3 py-2 text-xs text-neutral-600 ring-1 ring-neutral-300/60">
            <p className="font-medium">Записани етапи по норми — профилът е изключен</p>
            {losses.map((l) => <p key={l.stage}>{STAGE_LABELS[l.stage]} · {lossText(l)} · {l.normLabel}</p>)}
          </div>
        ) : (
          <GenericLoss
            id={`ln-${index}-loss`}
            percent={generic ? losses[0].percent : null}
            readOnly={readOnly}
            onCommit={(p) => apply(p === null ? [] : [{
              stage: 'other', lossType: 'other', basis: 'waste', percent: p, normId: null, source: 'manual', normLabel: 'Ръчно въведена',
            }])}
          />
        )}
        {modeToggle}
        {qErr ? <p className="text-xs text-red-600">{qErr}</p> : result}
      </div>
    );
  }

  /* ---------------------------------------------------------------- profile ON */
  const articleCategory = art?.category ?? '';
  const sel = (stage: ProcessStage) => selectNorm(norms, { articleId: line.articleId, articleCategory, stage, onDate: today() });
  const used = new Set(losses.map((l) => l.stage));

  function addStage(stage: ProcessStage) {
    const s = sel(stage);
    setNotice(null);
    if (!s.suggested) {
      setManualStage(stage);
      setManualFor('new');
      setMBasis('waste');
      setMPct('');
      setNotice({ stage, tone: 'amber', text: `Нормата липсва за ${art?.name ?? 'артикула'} · ${STAGE_LABELS[stage]}.` });
      return;
    }
    // Insert at the default technological position; the user may reorder.
    const pos = losses.findIndex((l) => PROCESS_STAGES.indexOf(l.stage) > PROCESS_STAGES.indexOf(stage));
    const next = [...losses];
    next.splice(pos === -1 ? next.length : pos, 0, normToLoss(s.suggested));
    if (apply(next, losses.length === 0 && !line.qtyMode ? { qtyMode: 'net' } : {})) {
      setNotice({ stage, tone: 'green', text: 'Автоматично предложена норма' });
    }
  }

  function move(i: number, d: -1 | 1) {
    const next = [...losses];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    apply(next);
  }

  function saveManual() {
    const p = parseDecimal(mPct);
    const stage = manualFor === 'new' ? manualStage : manualFor === null ? null : losses[manualFor].stage;
    if (stage === null) return;
    const prev = typeof manualFor === 'number' ? losses[manualFor] : undefined;
    const loss: LineLoss = {
      stage, lossType: prev?.lossType ?? STAGE_DEFAULT_LOSS_TYPE[stage], basis: mBasis, percent: p,
      normId: null, source: 'manual', normLabel: 'Ръчно въведена',
      replacedNormId: prev ? (prev.source === 'norm' ? prev.normId : prev.replacedNormId ?? null) : null,
    };
    if (!Number.isFinite(p)) return onError('Въведете процент.');
    let next: LineLoss[];
    if (typeof manualFor === 'number') next = losses.map((l, j) => (j === manualFor ? loss : l));
    else {
      const pos = losses.findIndex((l) => PROCESS_STAGES.indexOf(l.stage) > PROCESS_STAGES.indexOf(stage));
      next = [...losses];
      next.splice(pos === -1 ? next.length : pos, 0, loss);
    }
    if (apply(next, losses.length === 0 && !line.qtyMode ? { qtyMode: 'net' } : {})) {
      setManualFor(null);
      setManualStage(null);
      setNotice(null);
    }
  }

  const manualForm = (
    <div className="space-y-2 rounded-lg p-3 ring-1 ring-accent/40">
      <p className="text-xs font-medium text-neutral-700">Фирмена стойност{manualStage && manualFor === 'new' ? ` · ${STAGE_LABELS[manualStage]}` : ''}</p>
      <div className="flex flex-wrap gap-3 text-sm">
        {(['waste', 'yield'] as const).map((b) => (
          <label key={b} className="inline-flex min-h-10 items-center gap-2">
            <input type="radio" name={`ln-${index}-mbasis`} checked={mBasis === b} onChange={() => setMBasis(b)} /> {BASIS_LABELS[b]}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input inputMode="decimal" value={mPct} onChange={(e) => setMPct(e.target.value)} aria-label="Процент" placeholder="%" className={`${INPUT} w-28`} />
        <button type="button" onClick={saveManual} className="btn-primary min-h-10 px-4 py-2 text-sm">Приложи</button>
        <button type="button" onClick={() => { setManualFor(null); setManualStage(null); }} className="min-h-10 rounded-full px-4 py-2 text-sm ring-1 ring-neutral-300/60">Отказ</button>
      </div>
      <p className="text-xs text-neutral-500">Записва се кой и кога я е въвел; промяната остава в историята.</p>
    </div>
  );

  const missingCandidates = notice && notice.tone === 'amber' ? sel(notice.stage).candidates : [];

  return (
    <div className="col-span-2 space-y-3 rounded-xl p-3 ring-1 ring-neutral-300/60 sm:col-span-4">
      <p className="text-sm font-semibold text-neutral-900">Фири и добиви</p>
      {modeToggle}

      {losses.length === 0 ? <p className="text-xs text-neutral-500">Няма етапи — количеството се използва както е въведено.</p> : null}
      <ol className="space-y-2">
        {losses.map((l, i) => {
          const s = sel(l.stage);
          const chosen = l.normId ? norms.find((n) => n.id === l.normId) : undefined;
          return (
            <li key={l.stage} className="space-y-1 rounded-lg px-3 py-2 ring-1 ring-neutral-300/40">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-neutral-900">{i + 1}. {STAGE_LABELS[l.stage]} <span className="text-xs font-normal text-neutral-500">· {LOSS_TYPE_LABELS[l.lossType]}</span></p>
                  <p className="text-neutral-800">{lossText(l)}</p>
                  <p className="text-xs break-words text-neutral-500">
                    {l.source === 'manual'
                      ? `Ръчно въведена${l.manualBy ? ` · ${l.manualBy}` : ''}${l.manualAt ? ` · ${bgDateTime(l.manualAt)}` : ' · ще се запише при „Запази“'}`
                      : l.normLabel}
                  </p>
                  {chosen && chosen.status !== 'Одобрена' ? <Badge tone={NORM_STATUS_TONE[chosen.status]}>{chosen.status}</Badge> : null}
                  {l.normId && !chosen ? <Badge tone="neutral">нормата вече не е в справочника</Badge> : null}
                </div>
                {readOnly ? null : (
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Етап нагоре" className="h-10 w-10 rounded-lg ring-1 ring-neutral-300/60 disabled:opacity-30">▲</button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === losses.length - 1} aria-label="Етап надолу" className="h-10 w-10 rounded-lg ring-1 ring-neutral-300/60 disabled:opacity-30">▼</button>
                    <button type="button" onClick={() => apply(losses.filter((_, j) => j !== i))} className="h-10 rounded-lg px-3 text-sm font-semibold text-red-600 ring-1 ring-red-200">Премахни</button>
                  </div>
                )}
              </div>
              {readOnly ? null : (
                <div className="flex flex-wrap items-center gap-2">
                  {s.candidates.length > 0 ? (
                    <select value="" aria-label="Друга норма" className="field min-h-10 max-w-full px-3 py-2 text-sm"
                      onChange={(e) => {
                        const n = s.candidates.find((c) => c.id === e.target.value);
                        if (n) apply(losses.map((x, j) => (j === i ? normToLoss(n) : x)));
                      }}>
                      <option value="">Друга норма…</option>
                      {s.candidates.map((n) => (
                        <option key={n.id} value={n.id} disabled={n.id === l.normId}>
                          {lossText(n)} · {n.articleId ? 'за артикула' : `група ${n.productGroup}`} · {n.status}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <button type="button" className="min-h-10 rounded-full px-4 py-2 text-sm ring-1 ring-neutral-300/60"
                    onClick={() => { setManualFor(i); setManualStage(null); setMBasis(l.basis); setMPct(String(l.percent).replace('.', ',')); }}>
                    Въведи фирмена стойност
                  </button>
                </div>
              )}
              {manualFor === i ? manualForm : null}
            </li>
          );
        })}
      </ol>

      {readOnly ? null : (
        <div className="space-y-2">
          <select value="" aria-label="Добави етап" className="field min-h-10 px-3 py-2 text-sm"
            onChange={(e) => { if (e.target.value) addStage(e.target.value as ProcessStage); }}>
            <option value="">+ Етап…</option>
            {PROCESS_STAGES.map((s) => (
              <option key={s} value={s} disabled={used.has(s)}>{STAGE_LABELS[s]}{used.has(s) ? ' (вече е приложен)' : ''}</option>
            ))}
          </select>
          {notice ? (
            <p className={`text-xs ${notice.tone === 'green' ? 'text-green-700' : 'rounded-lg bg-amber-50 px-3 py-2 text-amber-800 ring-1 ring-amber-800/30'}`}>
              {notice.text}
              {notice.tone === 'amber' ? (
                <> <Link href={`/warehouse/waste-norms?article=${line.articleId}&stage=${notice.stage}`} className="font-semibold underline">Добави норма в справочника</Link></>
              ) : null}
            </p>
          ) : null}
          {notice?.tone === 'amber' && missingCandidates.length > 0 ? (
            <select value="" aria-label="Неодобрени норми" className="field min-h-10 max-w-full px-3 py-2 text-sm"
              onChange={(e) => {
                const n = missingCandidates.find((c) => c.id === e.target.value);
                if (!n) return;
                const pos = losses.findIndex((x) => PROCESS_STAGES.indexOf(x.stage) > PROCESS_STAGES.indexOf(n.stage));
                const next = [...losses];
                next.splice(pos === -1 ? next.length : pos, 0, normToLoss(n));
                if (apply(next, losses.length === 0 && !line.qtyMode ? { qtyMode: 'net' } : {})) { setNotice(null); setManualFor(null); }
              }}>
              <option value="">Избери неодобрена норма…</option>
              {missingCandidates.map((n) => <option key={n.id} value={n.id}>{lossText(n)} · {n.status}</option>)}
            </select>
          ) : null}
          {manualFor === 'new' ? manualForm : null}
        </div>
      )}

      {qErr ? <p className="text-xs text-red-600">{qErr}</p> : result}
    </div>
  );
}

/** Profile OFF: one optional „Технологична загуба, %“ (спрямо брутното). Empty = no loss. */
function GenericLoss({ id, percent, readOnly, onCommit }: {
  id: string; percent: number | null; readOnly: boolean; onCommit: (p: number | null) => boolean;
}) {
  const [text, setText] = useState(percent === null ? '' : String(percent).replace('.', ','));
  const n = parseDecimal(text);
  const ok = text.trim() === '' || (Number.isFinite(n) && n >= 0 && n < 100);
  return (
    <div className="max-w-xs">
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-neutral-600">Технологична загуба, % (спрямо брутното)</label>
      {readOnly ? <p className="text-sm">{percent === null ? '—' : `${percent} %`}</p> : (
        <input id={id} inputMode="decimal" value={text} placeholder="по избор"
          onChange={(e) => {
            setText(e.target.value);
            const v = parseDecimal(e.target.value);
            if (e.target.value.trim() === '') onCommit(null);
            else if (Number.isFinite(v) && v >= 0 && v < 100) onCommit(v);
          }}
          className={`${INPUT} ${ok ? '' : 'ring-2 ring-red-400'}`} />
      )}
    </div>
  );
}

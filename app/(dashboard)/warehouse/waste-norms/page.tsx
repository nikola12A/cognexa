'use client';

import { useCallback, useEffect, useState } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { Badge, INPUT, PageHeader } from '@/components/warehouse/ui';
import { NORM_STATUS_TONE, NormForm } from '@/components/warehouse/waste-norms/NormForm';
import {
  BASIS_LABELS, LOSS_TYPE_LABELS, lossText, NORM_FIELD_LABELS, NORM_SOURCE_LABELS, NORM_STATUSES, normLabel, PROCESS_STAGES,
  STAGE_LABELS, type LossBasis, type LossType, type NormSourceType, type NormStatus, type ProcessStage, type WasteNorm,
} from '@/lib/warehouse/recipes';

/**
 * „Фири и добиви“ — the firm's own waste / yield norm directory, and the
 * „Обществено хранене“ profile switch. Admin only. Ships EMPTY: no built-in norms.
 * Norms never move stock and are never deleted (status „Неактивна“ keeps the history).
 */
const bgDate = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '');
const bgDateTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('bg-BG', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** A journal value in words (DB keys → Bulgarian labels). */
function valueLabel(field: string, v: string, articleName: (id: string) => string | undefined): string {
  if (!v) return '—';
  if (field === 'stage') return STAGE_LABELS[v as ProcessStage] ?? v;
  if (field === 'loss_type') return LOSS_TYPE_LABELS[v as LossType] ?? v;
  if (field === 'basis') return BASIS_LABELS[v as LossBasis] ?? v;
  if (field === 'source_type') return NORM_SOURCE_LABELS[v as NormSourceType] ?? v;
  if (field === 'article_id') return articleName(v) ?? v;
  if (field === 'percent') return `${v.replace('.', ',')} %`;
  return v;
}

/** The 'create' row stores „{percent} {basis}“. */
function createdLabel(v: string): string {
  const [pct, basis] = v.split(' ');
  return basis ? `${(pct ?? '').replace('.', ',')} % ${BASIS_LABELS[basis as LossBasis] ?? basis}` : v;
}

type HistoryEntry = { action: string; field: string; oldValue: string; newValue: string; changedByName: string; changedAt: string };

export default function WasteNormsPage() {
  const { articleById, readOnly } = useWarehouseStore();
  const [norms, setNorms] = useState<WasteNorm[] | null>(null);
  const [foodService, setFoodService] = useState<boolean | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [stage, setStage] = useState('');
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState<WasteNorm | 'new' | null>(null);
  const [prefill, setPrefill] = useState<{ articleId?: string; stage?: ProcessStage } | undefined>();
  const [history, setHistory] = useState<Record<string, HistoryEntry[] | 'loading' | string>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/warehouse/waste-norms', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Неуспешно зареждане.');
      setNorms(body.norms);
      setFoodService(body.foodService);
      setLoadError(null);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // ?article={id}&stage={stage} — opened from a recipe line („Добави норма в справочника“).
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const articleId = p.get('article') ?? undefined;
    const st = p.get('stage');
    const s = st && (PROCESS_STAGES as readonly string[]).includes(st) ? (st as ProcessStage) : undefined;
    if (articleId || s) {
      setPrefill({ articleId, stage: s });
      setEditing('new');
    }
  }, []);

  async function toggleProfile() {
    if (foodService === null || readOnly) return;
    const next = !foodService;
    setProfileError(null);
    try {
      const res = await fetch('/api/warehouse/profile', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ foodService: next }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Неуспешен запис.');
      setFoodService(next);
    } catch (e) {
      setProfileError((e as Error).message);
    }
  }

  async function loadHistory(id: string) {
    setHistory((h) => ({ ...h, [id]: 'loading' }));
    try {
      const res = await fetch(`/api/warehouse/waste-norms/${id}`, { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Неуспешно зареждане.');
      setHistory((h) => ({ ...h, [id]: body.history }));
    } catch (e) {
      setHistory((h) => ({ ...h, [id]: (e as Error).message }));
    }
  }

  async function changeStatus(n: WasteNorm, next: NormStatus) {
    if (next === n.status) return;
    setRowError(null);
    const { id, createdByName: _c, updatedByName: _u, createdAt: _ca, updatedAt: _ua, ...rest } = n;
    try {
      const res = await fetch(`/api/warehouse/waste-norms/${id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...rest, status: next }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Неуспешен запис.');
      await load();
      if (history[id] && history[id] !== 'loading') void loadHistory(id);
    } catch (e) {
      setRowError((e as Error).message);
    }
  }

  const artName = (id: string) => { const a = articleById(id); return a ? `${a.name} (${a.code})` : undefined; };
  const target = (n: WasteNorm) => {
    if (!n.articleId) return `Група: ${n.productGroup}`;
    const a = articleById(n.articleId);
    return a ? `${a.name} (${a.code})` : 'Артикул';
  };

  const query = q.trim().toLowerCase();
  const shown = (norms ?? [])
    .filter((n) => (!stage || n.stage === stage) && (!status || n.status === status)
      && (!query || target(n).toLowerCase().includes(query) || n.productGroup.toLowerCase().includes(query)))
    .sort((a, b) => target(a).localeCompare(target(b), 'bg') || PROCESS_STAGES.indexOf(a.stage) - PROCESS_STAGES.indexOf(b.stage));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Склад / Фири и добиви"
        title="Фири и добиви"
        description="Справочник с норми за фира и технологичен добив. Нормите не променят наличностите."
        action={editing || readOnly ? null : (
          <button type="button" onClick={() => { setPrefill(undefined); setEditing('new'); }} className="btn-primary inline-flex min-h-10 items-center gap-2 px-5 py-2.5 text-sm">
            <span aria-hidden="true" className="text-base leading-none">+</span> Нова норма
          </button>
        )}
      />

      <section className="surface space-y-2 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-neutral-900">Отраслов профил „Обществено хранене“</h2>
          <button
            type="button"
            role="switch"
            aria-checked={foodService === true}
            disabled={foodService === null || readOnly}
            onClick={toggleProfile}
            className={`inline-flex min-h-10 items-center gap-2 rounded-full px-4 py-2 text-sm font-medium ring-1 disabled:opacity-50 ${foodService ? 'bg-green-100 text-green-800 ring-green-300' : 'bg-neutral-100 text-neutral-700 ring-neutral-300'}`}
          >
            <span aria-hidden="true" className={`h-3 w-3 rounded-full ${foodService ? 'bg-green-600' : 'bg-neutral-400'}`} />
            {foodService === null ? '…' : foodService ? 'Включен' : 'Изключен'}
          </button>
        </div>
        <p className="text-sm text-neutral-600">
          {foodService
            ? 'Секцията „Фири и добиви“ се показва в рецептите за складови артикули.'
            : 'Специализираните полета са скрити; в рецептите остава обща ръчна технологична загуба %.'}
        </p>
        {profileError ? <p role="alert" className="text-sm text-red-700">{profileError}</p> : null}
      </section>

      {editing ? (
        <NormForm
          key={editing === 'new' ? `new-${prefill?.articleId ?? ''}-${prefill?.stage ?? ''}` : editing.id}
          norm={editing === 'new' ? null : editing}
          prefill={editing === 'new' ? prefill : undefined}
          onSaved={() => { setEditing(null); void load(); }}
          onCancel={() => setEditing(null)}
        />
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Търсене по артикул, код или група…" aria-label="Търсене на норма" className={`${INPUT} sm:flex-1`} />
        <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Етап" className={`${INPUT} sm:w-48`}>
          <option value="">Всички етапи</option>
          {PROCESS_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Статус" className={`${INPUT} sm:w-48`}>
          <option value="">Всички статуси</option>
          {NORM_STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>

      {loadError ? <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">{loadError}</p> : null}
      {rowError ? <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">{rowError}</p> : null}
      {!norms && !loadError ? <p className="text-sm text-neutral-500">Зареждане…</p> : null}

      {norms && norms.length === 0 ? (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-800/30">
          Справочникът е празен. Системата не съдържа вградени норми — въведете нормите на фирмата с посочен източник.
        </p>
      ) : null}

      {norms && norms.length > 0 ? (
        <ul className="surface divide-y divide-white/[0.06] overflow-hidden">
          {shown.map((n) => {
            const h = history[n.id];
            return (
              <li key={n.id} className="space-y-2 px-5 py-4 sm:px-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold break-words text-neutral-900">{target(n)}</p>
                    <p className="mt-0.5 text-sm text-neutral-600">{STAGE_LABELS[n.stage]} · {LOSS_TYPE_LABELS[n.lossType]}</p>
                  </div>
                  <Badge tone={NORM_STATUS_TONE[n.status]}>{n.status}</Badge>
                </div>
                <p className="text-sm font-medium text-neutral-900">{lossText(n)}</p>
                {n.startState || n.endState ? (
                  <p className="text-xs text-neutral-500">{n.startState || '—'} → {n.endState || '—'}{n.unitBasis ? ` · ${n.unitBasis}` : ''}</p>
                ) : null}
                <p className="text-xs break-words text-neutral-500">Източник: {normLabel(n)}</p>
                {n.validFrom || n.validTo ? (
                  <p className="text-xs text-neutral-500">Валидна{n.validFrom ? ` от ${bgDate(n.validFrom)}` : ''}{n.validTo ? ` до ${bgDate(n.validTo)}` : ''}</p>
                ) : null}
                {!readOnly ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button type="button" onClick={() => setEditing(n)} className="min-h-10 rounded-full px-4 py-2 text-sm ring-1 ring-neutral-300/60">Промени</button>
                    <select value={n.status} onChange={(e) => void changeStatus(n, e.target.value as NormStatus)} aria-label="Смяна на статуса" className="field min-h-10 px-3 py-2 text-sm">
                      {NORM_STATUSES.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </div>
                ) : null}
                <details onToggle={(e) => { if ((e.target as HTMLDetailsElement).open && !h) void loadHistory(n.id); }}>
                  <summary className="cursor-pointer text-sm text-accent">История</summary>
                  {h === 'loading' || h === undefined ? <p className="mt-2 text-xs text-neutral-500">Зареждане…</p>
                    : typeof h === 'string' ? <p className="mt-2 text-xs text-red-700">{h}</p>
                      : h.length === 0 ? <p className="mt-2 text-xs text-neutral-500">Няма записи.</p>
                        : (
                          <ul className="mt-2 space-y-1 text-xs text-neutral-600">
                            {h.map((e, i) => (
                              <li key={i} className="break-words">
                                {bgDateTime(e.changedAt)} · {e.changedByName || '—'} · {e.action === 'create'
                                  ? `създадена: ${createdLabel(e.newValue)}`
                                  : e.action === 'line_override'
                                    ? `ръчна стойност в рецепта (${e.field}): ${e.oldValue} → ${e.newValue}`
                                    : `${NORM_FIELD_LABELS[e.field] ?? e.field}: ${valueLabel(e.field, e.oldValue, artName)} → ${valueLabel(e.field, e.newValue, artName)}`}
                              </li>
                            ))}
                          </ul>
                        )}
                </details>
              </li>
            );
          })}
          {shown.length === 0 ? <li className="px-5 py-8 text-center text-sm text-neutral-500">Няма намерени норми.</li> : null}
        </ul>
      ) : null}
    </div>
  );
}

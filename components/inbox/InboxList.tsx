'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Badge, INPUT } from '@/components/warehouse/ui';
import {
  canReject, canSetKind, INBOX_KINDS, isConfirmableSales, isConfirmableEvent, KIND_LABELS, NEXT_STAGE_MESSAGES, STATUS_LABELS,
  type InboxKind, type InboxStatus,
} from '@/lib/warehouse/inbox';

/** The item as the inbox API returns it (lib/warehouse/server/inbox.ts → InboxItem). */
export type InboxItemView = {
  id: string;
  kind: InboxKind;
  aiKind: InboxKind | null;
  aiConfidence: 'high' | 'medium' | 'low' | null;
  status: InboxStatus;
  source: 'text' | 'file';
  originalText: string | null;
  hasFile: boolean;
  fileName: string;
  title: string;
  aiReason: string;
  extracted: { lines: unknown[]; warnings: string[] } | null;
  /** Stage 2: what the AI read as sold (kind 'sales' only). */
  sales?: { date: string | null; lines: { name: string; ourRecipe: string | null; quantity: number | null; unit: string | null }[] } | null;
  warnings: string[];
  receiptId: string | null;
  /** Stage 2: the sale a confirmed sales item became. */
  saleId?: string | null;
  createdByName: string;
  decidedByName: string;
  createdAt: string;
  fileUrl?: string;
};

const STATUS_TONE: Record<InboxStatus, 'green' | 'red' | 'violet' | 'amber' | 'neutral'> = {
  new: 'neutral',
  awaiting_confirmation: 'amber',
  confirmed: 'green',
  rejected: 'red',
  awaiting_stage: 'violet',
};

export function StatusBadge({ status }: { status: InboxStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{STATUS_LABELS[status]}</Badge>;
}

export function KindBadge({ kind }: { kind: InboxKind }) {
  return <Badge tone={kind === 'invoice' ? 'violet' : kind === 'unclear' ? 'amber' : 'neutral'}>{KIND_LABELS[kind]}</Badge>;
}

async function patch(id: string, body: object): Promise<InboxItemView> {
  const res = await fetch(`/api/warehouse/inbox/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as { item?: InboxItemView; error?: string } | null;
  if (!res.ok || !data?.item) throw new Error(data?.error ?? 'Неуспешна промяна.');
  return data.item;
}

/** „Изберете вид“ — a human labels the item. Re-labelling to Фактура may read it (10–30 s). */
export function KindPicker({ item, onChange }: { item: InboxItemView; onChange: (i: InboxItemView) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!canSetKind(item.status)) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <label htmlFor={`kind-${item.id}`} className="text-neutral-500">Вид:</label>
      <select
        id={`kind-${item.id}`}
        className={`${INPUT} w-auto py-1.5`}
        value={item.kind}
        disabled={busy}
        onChange={async (e) => {
          const kind = e.target.value as InboxKind;
          setBusy(true);
          setError(null);
          try {
            onChange(await patch(item.id, { action: 'set_kind', kind }));
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {INBOX_KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
      </select>
      {busy ? <span className="text-xs text-neutral-500" aria-live="polite">Записвам… (ако е фактура, AI я чете)</span> : null}
      {error ? <span role="alert" className="text-xs text-red-700">{error}</span> : null}
    </div>
  );
}

/** What to do next with an item — honest about what this stage can and cannot do. */
export function ItemActions({ item, onChange }: { item: InboxItemView; onChange: (i: InboxItemView) => void }) {
  const [error, setError] = useState<string | null>(null);
  const next = NEXT_STAGE_MESSAGES[item.kind];
  const salesOpen = isConfirmableSales(item.kind, item.status);
  const eventOpen = isConfirmableEvent(item.kind, item.status);
  return (
    <div className="space-y-2">
      {eventOpen || (item.kind === 'event_order' && item.status === 'confirmed') ? (
        <Link href={`/inbox/${item.id}/event`} className={eventOpen ? 'btn-primary inline-flex px-5 py-2 text-sm' : 'text-sm font-semibold text-accent hover:underline'}>
          {eventOpen ? 'Прегледай събитието' : 'Виж събитието и заявките →'}
        </Link>
      ) : null}
      {salesOpen ? (
        <Link href={`/inbox/${item.id}/sales`} className="btn-primary inline-flex items-center gap-2 px-5 py-2 text-sm">
          Прегледай и изпиши
        </Link>
      ) : null}
      {item.kind === 'sales' && item.status === 'confirmed' && item.saleId ? (
        <Link href={`/inbox/${item.id}/sales`} className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:underline">
          Виж изписването →
        </Link>
      ) : null}
      {item.status === 'awaiting_confirmation' && item.kind === 'invoice' ? (
        <Link href={`/warehouse/invoices/new?inbox=${item.id}`} className="btn-primary inline-flex items-center gap-2 px-5 py-2 text-sm">
          Прегледай и потвърди
        </Link>
      ) : null}
      {item.receiptId ? (
        <Link href={`/warehouse/invoices/${item.receiptId}`} className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:underline">
          Виж фактурата →
        </Link>
      ) : null}
      {(item.status === 'awaiting_stage' || item.status === 'new') && !salesOpen && !eventOpen ? (
        <p className="text-sm text-neutral-600">
          {next.text}{' '}
          {next.href ? <Link href={next.href} className="font-semibold text-accent hover:underline">{next.linkLabel ?? 'Отвори'} →</Link> : null}
        </p>
      ) : null}
      {item.status === 'new' || item.status === 'awaiting_stage' || salesOpen || eventOpen ? <KindPicker item={item} onChange={onChange} /> : null}
      {canReject(item.status) ? (
        <button
          type="button"
          onClick={async () => {
            if (!window.confirm('Да отхвърля ли този запис? Нищо в склада не се променя.')) return;
            setError(null);
            try {
              onChange(await patch(item.id, { action: 'reject' }));
            } catch (err) {
              setError((err as Error).message);
            }
          }}
          className="text-sm font-medium text-neutral-500 hover:text-red-700"
        >
          Отхвърли
        </button>
      ) : null}
      {error ? <p role="alert" className="text-xs text-red-700">{error}</p> : null}
    </div>
  );
}

const FILTERS: { label: string; status: InboxStatus | '' }[] = [
  { label: 'Всички', status: '' },
  { label: 'Чака потвърждение', status: 'awaiting_confirmation' },
  { label: 'Очаква следващ етап', status: 'awaiting_stage' },
  { label: 'Нови', status: 'new' },
  { label: 'Потвърдени', status: 'confirmed' },
  { label: 'Отхвърлени', status: 'rejected' },
];

/** The inbox list: filter by status and kind, expand for the original text and warnings. */
export default function InboxList({ refreshKey }: { refreshKey: number }) {
  const [status, setStatus] = useState<InboxStatus | ''>('');
  const [kind, setKind] = useState<InboxKind | ''>('');
  const [items, setItems] = useState<InboxItemView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const qs = new URLSearchParams();
    if (status) qs.set('status', status);
    if (kind) qs.set('kind', kind);
    try {
      const res = await fetch(`/api/warehouse/inbox?${qs}`, { cache: 'no-store' });
      const data = (await res.json().catch(() => null)) as { items?: InboxItemView[]; error?: string } | null;
      if (!res.ok || !data?.items) throw new Error(data?.error ?? 'Неуспешно зареждане.');
      setItems(data.items);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [status, kind]);
  useEffect(() => { void load(); }, [load, refreshKey]);

  const replace = (i: InboxItemView) => setItems((p) => (p ? p.map((x) => (x.id === i.id ? i : x)) : p));

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Филтър по статус">
          {FILTERS.map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={status === f.status}
              onClick={() => setStatus(f.status)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition-colors ${
                status === f.status ? 'bg-white/10 text-neutral-900 ring-white/20' : 'text-neutral-600 ring-white/10 hover:text-neutral-900'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <select aria-label="Вид" value={kind} onChange={(e) => setKind(e.target.value as InboxKind | '')} className={`${INPUT} sm:w-56`}>
          <option value="">Всички видове</option>
          {INBOX_KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
        </select>
      </div>

      {error ? <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">{error}</p> : null}
      {!items && !error ? <p className="text-sm text-neutral-500">Зареждане…</p> : null}

      {items ? (
        <ul className="surface divide-y divide-white/[0.06] overflow-hidden">
          {items.map((i) => {
            const warnings = [...i.warnings, ...(i.extracted?.warnings ?? [])];
            return (
              <li key={i.id} className="space-y-3 px-5 py-4 sm:px-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-neutral-500">
                      {new Date(i.createdAt).toLocaleString('bg-BG')}
                      {i.createdByName ? ` · ${i.createdByName}` : ''}
                      {' · '}
                      {i.hasFile && i.fileUrl ? (
                        <a href={i.fileUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">{i.fileName || 'файл'}</a>
                      ) : i.fileName ? i.fileName : 'текст'}
                    </p>
                    <p className="mt-1 font-semibold break-words text-neutral-900">{i.title || '—'}</p>
                    {i.aiReason ? <p className="mt-0.5 text-sm text-neutral-500">{i.aiReason}</p> : null}
                  </div>
                  <span className="flex flex-wrap items-center gap-2">
                    <KindBadge kind={i.kind} />
                    <StatusBadge status={i.status} />
                  </span>
                </div>
                {i.originalText || warnings.length ? (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-xs font-medium text-neutral-500 hover:text-neutral-900">Подробности</summary>
                    {i.originalText ? (
                      <pre className="mt-2 max-h-60 overflow-auto rounded-xl bg-white/[0.03] p-3 text-xs whitespace-pre-wrap text-neutral-700 ring-1 ring-white/[0.06]">{i.originalText}</pre>
                    ) : null}
                    {warnings.length ? (
                      <ul className="mt-2 space-y-0.5 text-xs text-amber-800">{warnings.map((w) => <li key={w}>• {w}</li>)}</ul>
                    ) : null}
                    {i.aiKind && i.aiKind !== i.kind ? (
                      <p className="mt-2 text-xs text-neutral-500">AI предложи: {KIND_LABELS[i.aiKind]}</p>
                    ) : null}
                  </details>
                ) : null}
                <ItemActions item={i} onChange={replace} />
              </li>
            );
          })}
          {items.length === 0 ? <li className="px-5 py-8 text-center text-sm text-neutral-500">Входящата кутия е празна.</li> : null}
        </ul>
      ) : null}
    </section>
  );
}

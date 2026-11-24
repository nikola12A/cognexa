'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { ExpiryBadge, PageHeader } from '@/components/warehouse/ui';
import { computeBatches, daysUntil, expiryState, type ExpiryState } from '@/lib/warehouse/stock';
import { formatQty } from '@/lib/warehouse/supplies';
import { formatMoney } from '@/lib/warehouse/types';

const FILTERS: { id: 'all' | ExpiryState; label: string }[] = [
  { id: 'all', label: 'Всички' },
  { id: 'expired', label: 'С изтекъл срок' },
  { id: 'week', label: 'До 7 дни' },
  { id: 'month', label: 'До 30 дни' },
  { id: 'ok', label: 'Над 30 дни' },
];

/** Партиди — every batch still in stock, soonest expiry first, with traceability to the supplier and invoice. */
export default function BatchesPage() {
  const { invoices, issues, articleById, counterparties, warehouses } = useWarehouseStore();
  const [filter, setFilter] = useState<'all' | ExpiryState>('all');

  const live = useMemo(() => computeBatches(invoices, issues).filter((b) => b.available > 0), [invoices, issues]);
  const counts = live.reduce<Record<string, number>>((acc, b) => {
    const s = expiryState(b.expiryDate);
    acc[s] = (acc[s] ?? 0) + 1;
    return acc;
  }, {});
  const shown = filter === 'all' ? live : live.filter((b) => expiryState(b.expiryDate) === filter);
  const supplier = (id: string) => counterparties.find((c) => c.id === id);
  const invoiceFor = (supplierId: string, articleId: string, batch: string) =>
    invoices.find((i) => i.supplierId === supplierId && i.lines.some((l) => l.articleId === articleId && l.batch === batch));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Склад / Партиди"
        title="Партиди и срок на годност"
        description="Всяка партида в склада — първо тези с най-близък срок. Проследимост до доставчика и фактурата."
      />

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {FILTERS.map((f) => {
          const n = f.id === 'all' ? live.length : counts[f.id] ?? 0;
          const on = filter === f.id;
          const alert = (f.id === 'expired' || f.id === 'week') && n > 0;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              aria-pressed={on}
              className={`rounded-full px-4 py-2 text-sm font-semibold whitespace-nowrap ring-1 transition-colors ${
                on ? 'bg-accent text-white ring-accent' : alert ? 'text-amber-800 ring-amber-800/40 hover:bg-amber-50' : 'text-neutral-600 ring-white/10 hover:text-neutral-900'
              }`}
            >
              {f.label} · {n}
            </button>
          );
        })}
      </div>

      <ul className="grid gap-3">
        {shown.map((b) => {
          const a = articleById(b.articleId);
          const state = expiryState(b.expiryDate);
          const inv = invoiceFor(b.supplierId, b.articleId, b.batch);
          const wh = warehouses.find((w) => w.id === b.warehouseId);
          return (
            <li key={b.warehouseId + b.articleId + b.batch} className={`surface p-4 sm:p-5 ${state === 'expired' ? 'outline-red-300' : state === 'week' ? 'outline-amber-800/40' : ''}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold text-accent">партида {b.batch}</p>
                  <p className="font-semibold text-neutral-900">{a?.name ?? '—'}</p>
                  <p className="mt-1 text-xs text-neutral-500">
                    {supplier(b.supplierId)?.name ?? '—'} · получена {new Date(b.receivedDate).toLocaleDateString('bg-BG')}
                    {inv ? <> · <Link href={`/sklad/fakturi/${inv.id}`} className="text-accent hover:underline">фактура № {inv.number}</Link></> : null}
                    {wh ? ` · ${wh.code}` : ''}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-display text-lg font-bold text-neutral-900">{formatQty(b.available)} <span className="text-sm font-normal text-neutral-500">{a?.unit}</span></p>
                  <p className="text-xs text-neutral-500">от {formatQty(b.received)} получени · {formatMoney(b.available * b.unitPrice)}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <ExpiryBadge expiryDate={b.expiryDate} days={daysUntil(b.expiryDate)} state={state} />
                {state === 'expired' ? (
                  <Link href={`/sklad/nalichnosti/izpisvane?article=${b.articleId}&reason=Брак`} className="text-sm font-semibold text-red-700 hover:underline">
                    Бракувай →
                  </Link>
                ) : state === 'week' ? (
                  <span className="text-xs text-amber-800">Изпиши с предимство (FEFO)</span>
                ) : null}
              </div>
            </li>
          );
        })}
        {shown.length === 0 ? <li className="surface p-8 text-center text-sm text-neutral-500">Няма партиди в този филтър.</li> : null}
      </ul>
    </div>
  );
}

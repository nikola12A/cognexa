'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { ExpiryBadge, INPUT, PageHeader, PrimaryLink, StockLevelBadge } from '@/components/warehouse/ui';
import { computeBatches, daysUntil, expiryState, stockByArticle, stockLevel } from '@/lib/warehouse/stock';
import { formatQty } from '@/lib/warehouse/supplies';
import { formatMoney } from '@/lib/warehouse/types';

export default function StockPage() {
  const { articles, invoices, issues, warehouses, counterparties } = useWarehouseStore();
  const [warehouseId, setWarehouseId] = useState('');
  const [onlyAlerts, setOnlyAlerts] = useState(false);

  const batches = useMemo(() => computeBatches(invoices, issues, warehouseId || undefined), [invoices, issues, warehouseId]);
  const stock = useMemo(() => stockByArticle(batches), [batches]);
  const supplierName = (id: string) => counterparties.find((c) => c.id === id)?.name ?? '—';

  const rows = articles.map((a) => {
    const s = stock.get(a.id);
    const sellable = s ? s.available - s.expired : 0;
    const level = stockLevel(sellable, a.minStock);
    const soon = (s?.batches ?? []).some((b) => b.available > 0 && expiryState(b.expiryDate) === 'week');
    return { a, s, sellable, level, alert: level !== 'ok' || (s?.expired ?? 0) > 0 || soon };
  });

  const value = [...stock.values()].reduce((t, s) => t + s.value, 0);
  const low = rows.filter((r) => r.level !== 'ok').length;
  const expiredQty = batches.filter((b) => b.available > 0 && expiryState(b.expiryDate) === 'expired').length;
  const weekQty = batches.filter((b) => b.available > 0 && expiryState(b.expiryDate) === 'week').length;
  const shown = onlyAlerts ? rows.filter((r) => r.alert) : rows;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Склад / Наличности"
        title="Наличности"
        description="Колко има от всеки артикул — доставеното по фактури минус изписаното. Стоката с изтекъл срок не се брои за продаваема."
        action={<PrimaryLink href="/sklad/nalichnosti/izpisvane">Изписване</PrimaryLink>}
      />

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-white/[0.06] ring-1 ring-white/[0.07] sm:grid-cols-4">
        {[
          ['Стойност на склада', formatMoney(value), 'text-[#4ade80]'],
          ['Под минимума', String(low), low ? 'text-[#fbbf24]' : 'text-neutral-900'],
          ['Партиди с изтекъл срок', String(expiredQty), expiredQty ? 'text-[#f87171]' : 'text-neutral-900'],
          ['Изтичат до 7 дни', String(weekQty), weekQty ? 'text-[#fbbf24]' : 'text-neutral-900'],
        ].map(([label, v, color]) => (
          <div key={label} className="min-w-0 bg-surface px-4 py-4 sm:px-5">
            <p className={`font-display text-base font-bold break-words sm:text-xl ${color}`}>{v}</p>
            <p className="mt-1 text-xs text-neutral-500">{label}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} aria-label="Склад" className={`${INPUT} sm:w-80`}>
          <option value="">Всички складове</option>
          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-neutral-700">
          <input type="checkbox" checked={onlyAlerts} onChange={(e) => setOnlyAlerts(e.target.checked)} className="h-4 w-4" />
          Само с предупреждения
        </label>
      </div>

      <div className="grid gap-4">
        {shown.map(({ a, s, sellable, level }) => {
          const live = (s?.batches ?? []).filter((b) => b.available > 0);
          return (
            <article key={a.id} id={a.id} className="surface scroll-mt-24 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold text-accent">{a.code}</p>
                  <h2 className="font-semibold text-neutral-900">{a.name}</h2>
                  <p className="text-xs text-neutral-500">{a.storage}</p>
                </div>
                <div className="flex items-center gap-3">
                  <StockLevelBadge level={level} />
                  <div className="text-right">
                    <p className="font-display text-xl font-bold text-neutral-900">
                      {formatQty(sellable)} <span className="text-sm font-normal text-neutral-500">{a.unit}</span>
                    </p>
                    <p className="text-xs text-neutral-500">мин. {formatQty(a.minStock)} · {formatMoney(s?.value ?? 0)}</p>
                  </div>
                </div>
              </div>

              {live.length ? (
                <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                  {live.map((b) => {
                    const state = expiryState(b.expiryDate);
                    return (
                      <li key={b.warehouseId + b.batch} className={`flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm sm:px-6 ${state === 'expired' ? 'bg-red-50' : ''}`}>
                        <span className="min-w-0">
                          <span className="font-mono text-xs text-neutral-900">партида {b.batch}</span>
                          <span className="ml-2 text-xs text-neutral-500">от {supplierName(b.supplierId)} · {new Date(b.receivedDate).toLocaleDateString('bg-BG')}</span>
                        </span>
                        <span className="flex items-center gap-3">
                          <ExpiryBadge expiryDate={b.expiryDate} days={daysUntil(b.expiryDate)} state={state} />
                          <span className="w-24 text-right font-medium whitespace-nowrap text-neutral-900">{formatQty(b.available)} {a.unit}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="border-t border-white/[0.06] px-5 py-3 text-sm text-neutral-500 sm:px-6">Няма наличност.</p>
              )}
            </article>
          );
        })}
        {shown.length === 0 ? <p className="surface p-8 text-center text-sm text-neutral-500">Няма артикули с предупреждения.</p> : null}
      </div>

      <p className="text-xs text-neutral-500">
        Наличностите се изчисляват от <Link href="/sklad/fakturi" className="text-accent hover:underline">фактурите</Link> на доставчиците и от изписванията — не се въвеждат на ръка.
      </p>
    </div>
  );
}

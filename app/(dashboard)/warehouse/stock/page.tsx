'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import RequestButton from '@/components/warehouse/RequestButton';
import { ExpiryBadge, INPUT, PageHeader, PrimaryLink, StockLevelBadge, batchLabel } from '@/components/warehouse/ui';
import { computeBatches, daysUntil, expiryState, stockByArticle, stockLevel, type Batch } from '@/lib/warehouse/stock';
import { formatQty } from '@/lib/warehouse/supplies';
import { ARTICLE_CATEGORIES, formatMoney } from '@/lib/warehouse/types';

const STATUSES = [
  { id: '', label: 'Всички статуси' },
  { id: 'negative', label: 'Отрицателна наличност' },
  { id: 'out', label: 'Изчерпани' },
  { id: 'low', label: 'Под минимума' },
  { id: 'ok', label: 'Наличен' },
  { id: 'expired', label: 'С изтекъл срок' },
  { id: 'week', label: 'Изтичат до 7 дни' },
] as const;

/** Lower-case, and dates searchable both as 24.11.2026 and 2026-11-24. */
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const bgDate = (iso: string) => (iso ? new Date(iso).toLocaleDateString('bg-BG') : '');

export default function StockPage() {
  const { articles, invoices, issues, warehouses, counterparties, readOnly } = useWarehouseStore();
  const [query, setQuery] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState<(typeof STATUSES)[number]['id']>('');

  const batches = useMemo(() => computeBatches(invoices, issues, warehouseId || undefined), [invoices, issues, warehouseId]);
  const stock = useMemo(() => stockByArticle(batches), [batches]);
  const supplierName = (id: string) => counterparties.find((c) => c.id === id)?.name ?? '';
  const warehouseOf = (id: string) => warehouses.find((w) => w.id === id);

  /** Every searchable string of a batch: number, supplier, warehouse, dates, invoice numbers. */
  const batchText = (b: Batch) => {
    const w = warehouseOf(b.warehouseId);
    const docs = invoices
      .filter((i) => i.warehouseId === b.warehouseId && i.lines.some((l) => l.articleId === b.articleId && l.batch === b.batch))
      .map((i) => i.number);
    return norm([b.batch || 'без партида', supplierName(b.supplierId), w?.code, w?.name, b.expiryDate, bgDate(b.expiryDate), b.receivedDate, bgDate(b.receivedDate), ...docs].join(' '));
  };

  const terms = norm(query).split(' ').filter(Boolean);
  const matches = (text: string) => terms.every((t) => text.includes(t));

  const rows = articles
    .filter((a) => !category || a.category === category)
    .map((a) => {
      const s = stock.get(a.id);
      const sellable = s ? s.available - s.expired : 0;
      const level = stockLevel(sellable, a.minStock);
      const nonZero = (s?.batches ?? []).filter((b) => b.available !== 0);
      const hasExpired = nonZero.some((b) => b.available > 0 && expiryState(b.expiryDate) === 'expired');
      const hasWeek = nonZero.some((b) => b.available > 0 && expiryState(b.expiryDate) === 'week');

      // Article-level match shows all its batches; otherwise only the batches that match.
      const articleText = norm([a.name, a.code, a.barcode, a.category, a.storage, a.unit].join(' '));
      const visibleBatches = !terms.length || matches(articleText) ? nonZero : nonZero.filter((b) => matches(`${articleText} ${batchText(b)}`));
      const searchHit = !terms.length || matches(articleText) || visibleBatches.length > 0;

      const statusHit =
        !status ||
        (status === 'expired' ? hasExpired : status === 'week' ? hasWeek : level === status);
      return { a, s, sellable, level, visibleBatches, show: searchHit && statusHit };
    })
    .filter((r) => r.show);

  const value = [...stock.values()].reduce((t, s) => t + s.value, 0);
  const allRows = articles.map((a) => {
    const s = stock.get(a.id);
    return stockLevel(s ? s.available - s.expired : 0, a.minStock);
  });
  const lowCount = allRows.filter((l) => l === 'low' || l === 'out').length;
  const negCount = allRows.filter((l) => l === 'negative').length;
  const expiredCount = batches.filter((b) => b.available > 0 && expiryState(b.expiryDate) === 'expired').length;
  const weekCount = batches.filter((b) => b.available > 0 && expiryState(b.expiryDate) === 'week').length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Склад / Наличности"
        title="Наличности"
        description="Колко има от всеки артикул — доставеното минус изписаното. Стоката с изтекъл срок не се брои за продаваема; изписаното над наличността остава като отрицателна наличност."
        action={
          readOnly ? null : (
            <div className="flex flex-wrap gap-2">
              <Link href="/warehouse/invoices/new" className="rounded-full px-5 py-2.5 text-sm font-semibold text-neutral-900 ring-1 ring-white/15 hover:bg-white/5">
                Заскладяване от снимка/файл
              </Link>
              <PrimaryLink href="/warehouse/stock/issue">Изписване</PrimaryLink>
            </div>
          )
        }
      />

      <div className={`grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-white/[0.06] ring-1 ring-white/[0.07] ${readOnly ? 'sm:grid-cols-4' : 'sm:grid-cols-5'}`}>
        {[
          // Staff receive no prices (lib/warehouse/redact.ts), so no value either.
          ...(readOnly ? [] : [['Стойност на склада', formatMoney(value), 'text-[#4ade80]']]),
          ['Под минимума', String(lowCount), lowCount ? 'text-[#fbbf24]' : 'text-neutral-900'],
          ['Отрицателни', String(negCount), negCount ? 'text-[#f87171]' : 'text-neutral-900'],
          ['Изтекъл срок', String(expiredCount), expiredCount ? 'text-[#f87171]' : 'text-neutral-900'],
          ['Изтичат до 7 дни', String(weekCount), weekCount ? 'text-[#fbbf24]' : 'text-neutral-900'],
        ].map(([label, v, color], i) => (
          <div key={label} className={`min-w-0 bg-surface px-4 py-4 sm:px-5 ${i === 0 && !readOnly ? 'col-span-2 sm:col-span-1' : ''}`}>
            <p className={`font-display text-base font-bold break-words sm:text-xl ${color}`}>{v}</p>
            <p className="mt-1 text-xs text-neutral-500">{label}</p>
          </div>
        ))}
      </div>

      <div className="space-y-3">
        <div className="relative">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-neutral-500">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Търсене в наличностите"
            placeholder="Търсене: име, код, баркод, категория, партида, доставчик, склад, дата, № фактура…"
            className={`${INPUT} pl-10`}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} aria-label="Склад" className={INPUT}>
            <option value="">Всички складове</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
          </select>
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Категория" className={INPUT}>
            <option value="">Всички категории</option>
            {ARTICLE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Статус" className={INPUT}>
            {STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </div>
        <p className="text-xs text-neutral-500">
          Намерени {rows.length} от {articles.length} артикула
          {query || warehouseId || category || status ? (
            <button type="button" onClick={() => { setQuery(''); setWarehouseId(''); setCategory(''); setStatus(''); }} className="ml-2 text-accent hover:underline">
              Изчисти филтрите
            </button>
          ) : null}
        </p>
      </div>

      <div className="grid gap-4">
        {rows.map(({ a, s, sellable, level, visibleBatches }) => (
          <article key={a.id} id={a.id} className="surface scroll-mt-24 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
              <div className="min-w-0">
                <p className="font-mono text-xs font-semibold text-accent">{a.code} · {a.barcode || 'без баркод'}</p>
                <h2 className="font-semibold text-neutral-900">{a.name}</h2>
                <p className="text-xs text-neutral-500">{a.category} · {a.storage}</p>
              </div>
              <div className="ml-auto flex items-center gap-3">
                <StockLevelBadge level={level} />
                <div className="text-right">
                  <p className={`font-display text-xl font-bold ${sellable < 0 ? 'text-red-700' : 'text-neutral-900'}`}>
                    {formatQty(sellable)} <span className="text-sm font-normal text-neutral-500">{a.unit}</span>
                  </p>
                  <p className="text-xs text-neutral-500">мин. {formatQty(a.minStock)}{readOnly ? '' : ` · ${formatMoney(s?.value ?? 0)}`}</p>
                </div>
              </div>
            </div>

            {visibleBatches.length ? (
              <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                {visibleBatches.map((b) => {
                  const state = expiryState(b.expiryDate);
                  const negative = b.available < 0;
                  const w = warehouseOf(b.warehouseId);
                  return (
                    <li key={b.warehouseId + b.batch} className={`flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm sm:px-6 ${state === 'expired' || negative ? 'bg-red-50' : ''}`}>
                      <span className="min-w-0">
                        <span className="font-mono text-xs text-neutral-900">{batchLabel(b.batch)}</span>
                        <span className="ml-2 text-xs text-neutral-500">
                          {[b.supplierId && `от ${supplierName(b.supplierId)}`, b.receivedDate && bgDate(b.receivedDate), w?.code].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      <span className="flex items-center gap-3">
                        {negative ? <span className="text-xs text-red-700">изписано над наличността</span> : <ExpiryBadge expiryDate={b.expiryDate} days={daysUntil(b.expiryDate)} state={state} />}
                        <span className={`w-24 text-right font-medium whitespace-nowrap ${negative ? 'text-red-700' : 'text-neutral-900'}`}>{formatQty(b.available)} {a.unit}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="border-t border-white/[0.06] px-5 py-3 text-sm text-neutral-500 sm:px-6">Няма наличност.</p>
            )}
            <RequestButton article={a} sellable={sellable} defaultWarehouseId={warehouseId || s?.batches[0]?.warehouseId || ''} />
          </article>
        ))}
        {rows.length === 0 ? <p className="surface p-8 text-center text-sm text-neutral-500">Нищо не отговаря на търсенето.</p> : null}
      </div>

      {readOnly ? null : (
      <p className="text-xs text-neutral-500">
        Наличностите се изчисляват от <Link href="/warehouse/invoices" className="text-accent hover:underline">фактурите</Link> и от изписванията — не се въвеждат на ръка.
      </p>
      )}
    </div>
  );
}

'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { Badge, PageHeader, PrimaryLink } from '@/components/warehouse/ui';
import ItemsTable from '@/components/warehouse/ItemsTable';
import { formatQty } from '@/lib/warehouse/supplies';
import { formatMoney, invoiceTotals } from '@/lib/warehouse/types';

import { suppliedItems } from '@/lib/warehouse/supplies';

/**
 * Доставки — what has been delivered to our warehouses: chronologically (each
 * delivery with its lines) or per supplier (items, quantities, cost). Built from
 * the receiving documents. Company data lives under Фирми.
 */
export default function DeliveriesPage() {
  const { counterparties, invoices, warehouses, articleById, readOnly } = useWarehouseStore();
  const [view, setView] = useState<'date' | 'supplier'>('date');
  const byDate = [...invoices].sort((a, b) => b.date.localeCompare(a.date));
  const supplierOf = (id: string) => counterparties.find((c) => c.id === id);
  const suppliers = counterparties.filter((c) => invoices.some((i) => i.supplierId === c.id) || /доставчик/i.test(c.role));
  const grand = invoices.reduce((s, i) => s + i.lines.reduce((t, l) => t + l.quantity * l.unitPrice, 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Склад / Доставки"
        title="Доставки"
        description="Какво ни е доставено — кога, от кого, какви артикули и на каква цена. Изчислено от приемателните документи."
        action={readOnly ? null : <PrimaryLink href="/warehouse/invoices/new">Нова доставка</PrimaryLink>}
      />

      <div className="grid grid-cols-3 gap-px overflow-hidden rounded-2xl bg-white/[0.06] ring-1 ring-white/[0.07]">
        {[
          ['Доставки', String(invoices.length), 'text-[#a78bfa]'],
          ['Доставчици', String(suppliers.length), 'text-neutral-900'],
          ['Доставено общо (без ДДС)', formatMoney(grand), 'text-[#4ade80]'],
        ].map(([label, value, color]) => (
          <div key={label} className="min-w-0 bg-surface px-4 py-4 sm:px-6">
            <p className={`font-display text-lg font-bold break-words sm:text-2xl ${color}`}>{value}</p>
            <p className="mt-1 text-xs text-neutral-500">{label}</p>
          </div>
        ))}
      </div>

      <div role="tablist" aria-label="Изглед" className="inline-flex rounded-full p-1 ring-1 ring-white/10">
        {([['date', 'По дата'], ['supplier', 'По доставчик']] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={view === id}
            onClick={() => setView(id)}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold transition-colors ${view === id ? 'bg-accent text-white' : 'text-neutral-600 hover:text-neutral-900'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {view === 'date' ? (
        <ol className="grid gap-3">
          {byDate.map((inv) => {
            const sup = supplierOf(inv.supplierId);
            const wh = warehouses.find((w) => w.id === inv.warehouseId);
            const t = invoiceTotals(inv);
            return (
              <li key={inv.id} className="surface p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-accent">{new Date(inv.date).toLocaleDateString('bg-BG')}</p>
                    <p className="font-semibold text-neutral-900">
                      {sup ? <Link href={`/warehouse/deliveries/${sup.id}`} className="hover:text-accent">{sup.name}</Link> : '—'}
                    </p>
                    <p className="mt-0.5 text-xs text-neutral-500">
                      <Link href={`/warehouse/invoices/${inv.id}`} className="text-accent hover:underline">{inv.docType ?? 'Фактура'} № {inv.number}</Link>
                      {wh ? ` · ${wh.code} ${wh.name}` : ''}
                    </p>
                  </div>
                  <div className="ml-auto text-right">
                    <p className="font-display text-lg font-bold text-neutral-900">{formatMoney(t.net)}</p>
                    <p className="text-xs text-neutral-500">без ДДС · {formatMoney(t.gross)} с ДДС</p>
                  </div>
                </div>
                <ul className="mt-3 space-y-1 border-t border-white/[0.06] pt-3 text-sm">
                  {inv.lines.map((l, n) => {
                    const a = articleById(l.articleId);
                    return (
                      <li key={n} className="flex flex-wrap justify-between gap-x-3">
                        <span className="text-neutral-800">
                          {a?.name ?? '—'}
                          {l.batch ? <span className="ml-2 font-mono text-xs text-neutral-500">{l.batch}</span> : null}
                        </span>
                        <span className="whitespace-nowrap text-neutral-500">{formatQty(l.quantity)} {a?.unit} × {formatMoney(l.unitPrice)}</span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ol>
      ) : null}

      {view === 'supplier' ? (
      <div className="grid gap-5">
        {suppliers.map((c) => {
          const items = suppliedItems(invoices, c.id);
          const total = items.reduce((s, x) => s + x.netValue, 0);
          const deliveries = invoices.filter((i) => i.supplierId === c.id).length;
          return (
            <article key={c.id} className="surface overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4 sm:px-6">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-indigo-50 font-display text-sm font-bold text-accent ring-1 ring-indigo-100">
                    {c.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-lg font-semibold text-neutral-900">{c.name}</h2>
                    <p className="text-xs text-neutral-500">{deliveries} доставки · {items.length} артикула · плащане {c.paymentTermDays} дни</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="font-display text-xl font-bold text-neutral-900">{formatMoney(total)}</p>
                  <p className="text-xs text-neutral-500">общо без ДДС</p>
                </div>
              </div>

              {items.length === 0 ? (
                <p className="px-6 py-6 text-sm text-neutral-500">Още няма доставки от тази фирма.</p>
              ) : (
                <ItemsTable items={items} />
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-5 py-3 sm:px-6">
                <Badge tone="violet">{c.role}</Badge>
                <Link href={`/warehouse/deliveries/${c.id}`} className="text-sm font-semibold text-accent hover:underline">
                  Всички доставки →
                </Link>
              </div>
            </article>
          );
        })}
      </div>
      ) : null}
    </div>
  );
}

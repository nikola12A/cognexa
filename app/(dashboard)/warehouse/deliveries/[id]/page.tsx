'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import ItemsTable from '@/components/warehouse/ItemsTable';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { Badge, PageHeader, Section } from '@/components/warehouse/ui';
import { formatQty, suppliedItems } from '@/lib/warehouse/supplies';
import { formatMoney, invoiceTotals } from '@/lib/warehouse/types';

/** One supplier: everything it has delivered to our warehouses, and each delivery. */
export default function SupplierDeliveriesPage() {
  const { id } = useParams<{ id: string }>();
  const { counterparties, invoices, warehouses, articleById } = useWarehouseStore();
  const c = counterparties.find((x) => x.id === id);
  if (!c) {
    return (
      <div className="surface p-8 text-center text-sm text-neutral-500">
        Няма доставки от тази фирма. <Link href="/warehouse/deliveries" className="text-accent">Към списъка</Link>
      </div>
    );
  }
  const items = suppliedItems(invoices, c.id);
  const deliveries = invoices.filter((i) => i.supplierId === c.id).sort((a, b) => b.date.localeCompare(a.date));
  const net = items.reduce((s, x) => s + x.netValue, 0);
  const gross = deliveries.reduce((s, i) => s + invoiceTotals(i).gross, 0);
  const unpaid = deliveries.filter((i) => i.status !== 'Платена').reduce((s, i) => s + invoiceTotals(i).gross, 0);
  const whName = (wid: string) => warehouses.find((w) => w.id === wid)?.name ?? '—';

  return (
    <div className="space-y-5">
      <PageHeader
        back={{ href: '/warehouse/deliveries', label: 'Доставки' }}
        eyebrow={`Доставчик · ЕИК ${c.eik}`}
        title={c.name}
        action={
          <Link href={`/warehouse/suppliers/${c.id}`} className="rounded-full px-4 py-2 text-sm font-semibold text-neutral-900 ring-1 ring-white/10 hover:bg-white/5">
            Фирмени данни
          </Link>
        }
      />

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-white/[0.06] ring-1 ring-white/[0.07] sm:grid-cols-4">
        {[
          ['Доставки', String(deliveries.length), 'text-[#a78bfa]'],
          ['Без ДДС', formatMoney(net), 'text-neutral-900'],
          ['С ДДС', formatMoney(gross), 'text-[#4ade80]'],
          ['Неплатено', formatMoney(unpaid), 'text-[#fbbf24]'],
        ].map(([label, value, color]) => (
          <div key={label} className="min-w-0 bg-surface px-4 py-4 sm:px-5">
            <p className={`font-display text-base font-bold break-words sm:text-xl ${color}`}>{value}</p>
            <p className="mt-1 text-xs text-neutral-500">{label}</p>
          </div>
        ))}
      </div>

      <section className="surface overflow-hidden">
        <h2 className="eyebrow px-5 pt-5 pb-2 sm:px-6">01 / Какво ни доставя</h2>
        {items.length ? <ItemsTable items={items} /> : <p className="px-6 pb-6 text-sm text-neutral-500">Още няма доставки.</p>}
      </section>

      <Section title={`02 / Доставки (${deliveries.length})`}>
        <ol className="space-y-3">
          {deliveries.map((inv) => (
            <li key={inv.id} className="rounded-xl bg-white/[0.02] p-4 ring-1 ring-white/[0.06]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/warehouse/invoices/${inv.id}`} className="font-medium text-neutral-900 hover:text-accent">
                  {new Date(inv.date).toLocaleDateString('bg-BG')} · <span className="font-mono">фактура № {inv.number}</span>
                </Link>
                <span className="flex items-center gap-2">
                  <Badge tone={inv.status === 'Платена' ? 'green' : inv.status === 'Чернова' ? 'amber' : 'violet'}>{inv.status}</Badge>
                  <span className="font-semibold text-neutral-900">{formatMoney(invoiceTotals(inv).gross)}</span>
                </span>
              </div>
              <p className="mt-1 text-xs text-neutral-500">Склад: {whName(inv.warehouseId)}</p>
              <ul className="mt-2 space-y-1 text-sm text-neutral-700">
                {inv.lines.map((l, n) => (
                  <li key={n} className="flex justify-between gap-3">
                    <span>
                      {articleById(l.articleId)?.name ?? '—'}
                      {l.batch || l.expiryDate ? (
                        <span className="ml-2 font-mono text-xs text-neutral-500">
                          {[l.batch && `партида ${l.batch}`, l.expiryDate && `до ${new Date(l.expiryDate).toLocaleDateString('bg-BG')}`].filter(Boolean).join(' · ')}
                        </span>
                      ) : null}
                    </span>
                    <span className="whitespace-nowrap text-neutral-500">{formatQty(l.quantity)} {articleById(l.articleId)?.unit} × {formatMoney(l.unitPrice)}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}

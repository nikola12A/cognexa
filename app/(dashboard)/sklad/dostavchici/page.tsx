'use client';

import Link from 'next/link';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { Badge, PageHeader, PrimaryLink } from '@/components/warehouse/ui';
import ItemsTable from '@/components/warehouse/ItemsTable';
import { suppliedItems } from '@/lib/warehouse/supplies';
import { formatMoney } from '@/lib/warehouse/types';

/**
 * Доставчици — what each supplier delivers to our warehouse: the items, how much,
 * and what it has cost. Built from the invoice lines. Company data lives under Фирми.
 */
export default function SuppliersPage() {
  const { counterparties, invoices } = useWarehouseStore();
  const suppliers = counterparties.filter((c) => invoices.some((i) => i.supplierId === c.id) || /доставчик/i.test(c.role));
  const grand = invoices.reduce((s, i) => s + i.lines.reduce((t, l) => t + l.quantity * l.unitPrice, 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Склад / Доставчици"
        title="Доставчици"
        description="Какво ни доставя всеки доставчик — артикули, количества и колко ни струва. Изчислено от фактурите."
        action={<PrimaryLink href="/sklad/fakturi/nova">Нова доставка</PrimaryLink>}
      />

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-white/[0.06] ring-1 ring-white/[0.07]">
        {[
          ['Доставчици', String(suppliers.length), 'text-[#a78bfa]'],
          ['Доставено общо (без ДДС)', formatMoney(grand), 'text-[#4ade80]'],
        ].map(([label, value, color]) => (
          <div key={label} className="min-w-0 bg-surface px-4 py-4 sm:px-6">
            <p className={`font-display text-lg font-bold break-words sm:text-2xl ${color}`}>{value}</p>
            <p className="mt-1 text-xs text-neutral-500">{label}</p>
          </div>
        ))}
      </div>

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
                <Link href={`/sklad/dostavchici/${c.id}`} className="text-sm font-semibold text-accent hover:underline">
                  Всички доставки →
                </Link>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

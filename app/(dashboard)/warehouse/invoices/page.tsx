'use client';

import Link from 'next/link';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { Badge, PageHeader, PrimaryLink, SourceIcon } from '@/components/warehouse/ui';
import { formatMoney, invoiceTotals, type InvoiceStatus } from '@/lib/warehouse/types';

const STATUS_TONE: Record<InvoiceStatus, 'amber' | 'violet' | 'green'> = {
  Чернова: 'amber',
  Осчетоводена: 'violet',
  Платена: 'green',
};

export default function InvoicesPage() {
  const { invoices, counterparties, readOnly } = useWarehouseStore();
  const name = (id: string) => counterparties.find((c) => c.id === id)?.name ?? '—';
  const total = invoices.reduce((s, i) => s + invoiceTotals(i).gross, 0);
  const unpaid = invoices.filter((i) => i.status !== 'Платена').reduce((s, i) => s + invoiceTotals(i).gross, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Склад / Фактури"
        title="Фактури"
        description="Входящи фактури от доставчици — снимани с телефона, качени като файл или въведени ръчно."
        action={readOnly ? null : <PrimaryLink href="/warehouse/invoices/new">Добави фактура</PrimaryLink>}
      />

      {readOnly ? null : (
        <Link
          href="/inbox"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-indigo-50 px-4 py-3 text-sm text-neutral-800 ring-1 ring-indigo-200 hover:ring-indigo-300"
        >
          <span>Снимка, PDF или текст — пуснете го във Входящата кутия и AI ще разпознае фактурата.</span>
          <span className="font-semibold text-accent">Входяща кутия →</span>
        </Link>
      )}

      <div className="grid grid-cols-3 gap-px overflow-hidden rounded-2xl bg-white/[0.06] ring-1 ring-white/[0.07]">
        {[
          ['Фактури', String(invoices.length), 'text-[#a78bfa]'],
          ['Обща сума', formatMoney(total), 'text-[#4ade80]'],
          ['Неплатени', formatMoney(unpaid), 'text-[#fbbf24]'],
        ].map(([label, value, color]) => (
          <div key={label} className="min-w-0 bg-surface px-3 py-4 sm:px-6">
            <p className={`font-display text-[15px] font-bold break-words sm:text-2xl ${color}`}>{value}</p>
            <p className="mt-1 text-xs text-neutral-500">{label}</p>
          </div>
        ))}
      </div>

      <ul className="surface divide-y divide-white/[0.06] overflow-hidden">
        {invoices.map((i) => (
          <li key={i.id}>
            <Link href={`/warehouse/invoices/${i.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 transition-colors hover:bg-white/[0.03] sm:flex-nowrap">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-indigo-50 text-accent ring-1 ring-indigo-100">
                <SourceIcon source={i.source} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-neutral-900">
                  {i.docType === 'Стокова разписка' ? 'Стокова разписка ' : ''}<span className="font-mono">№ {i.number}</span> · {name(i.supplierId)}
                </span>
                <span className="block truncate text-xs text-neutral-500">
                  {new Date(i.date).toLocaleDateString('bg-BG')} · падеж {new Date(i.dueDate).toLocaleDateString('bg-BG')} · {i.source}
                </span>
              </span>
              <span className="flex w-full flex-wrap items-center pl-[3.75rem] sm:w-auto sm:pl-0 gap-3">
                <Badge tone={STATUS_TONE[i.status]}>{i.status}</Badge>
                <span className="font-display font-semibold text-neutral-900">{formatMoney(invoiceTotals(i).gross)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

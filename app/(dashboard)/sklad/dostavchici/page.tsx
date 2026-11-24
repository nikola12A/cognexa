'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { Badge, PageHeader, PrimaryLink, INPUT } from '@/components/warehouse/ui';
import { formatMoney } from '@/lib/warehouse/types';

export default function SuppliersPage() {
  const { counterparties, invoices } = useWarehouseStore();
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const shown = counterparties.filter(
    (c) => !query || c.name.toLowerCase().includes(query) || c.eik.includes(query) || c.city.toLowerCase().includes(query),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Склад / Доставчици"
        title="Доставчици"
        description="Контрагенти — доставчици, клиенти, производители и други. Неограничен брой."
        action={<PrimaryLink href="/sklad/dostavchici/nov">Нов контрагент</PrimaryLink>}
      />

      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Търсене по име, ЕИК или град…"
        aria-label="Търсене на контрагент"
        className={INPUT}
      />

      <ul className="surface divide-y divide-white/[0.06] overflow-hidden">
        {shown.map((c) => {
          const count = invoices.filter((i) => i.supplierId === c.id).length;
          return (
            <li key={c.id}>
              <Link href={`/sklad/dostavchici/${c.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 transition-colors hover:bg-white/[0.03] sm:flex-nowrap">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-indigo-50 font-display text-sm font-bold text-accent ring-1 ring-indigo-100">
                  {c.name.slice(0, 2).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-neutral-900">{c.name}</span>
                  <span className="block truncate text-xs text-neutral-500">
                    ЕИК {c.eik} · {c.city} · {c.paymentTermDays} дни · лимит {formatMoney(c.creditLimit, c.currency)}
                  </span>
                </span>
                <span className="flex w-full flex-wrap items-center pl-[3.75rem] sm:w-auto sm:pl-0 gap-2">
                  <Badge tone="violet">{c.role}</Badge>
                  <Badge>{count} факт.</Badge>
                  {c.active ? <Badge tone="green">Активен</Badge> : <Badge tone="red">Неактивен</Badge>}
                </span>
              </Link>
            </li>
          );
        })}
        {shown.length === 0 ? <li className="px-5 py-8 text-center text-sm text-neutral-500">Няма намерени контрагенти.</li> : null}
      </ul>
    </div>
  );
}

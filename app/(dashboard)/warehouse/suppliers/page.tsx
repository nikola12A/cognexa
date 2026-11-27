'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { Badge, Field, FieldGrid, INPUT, PageHeader, PrimaryLink } from '@/components/warehouse/ui';

/**
 * Фирми — the companies we buy from: their legal and registration data (ЕИК /
 * БУЛСТАТ, ДДС номер, адрес, представляващ, банка). What each one delivers lives
 * under Доставчици.
 */
export default function CompaniesPage() {
  const { counterparties, readOnly } = useWarehouseStore();
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const shown = counterparties.filter(
    (c) => !query || c.name.toLowerCase().includes(query) || c.eik.includes(query) || c.vatNumber.toLowerCase().includes(query) || c.city.toLowerCase().includes(query),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Склад / Фирми"
        title="Фирми"
        description="Фирмите, от които купуваме — фирмени данни, регистрация и банкова сметка."
        action={readOnly ? null : <PrimaryLink href="/warehouse/suppliers/new">Нова фирма</PrimaryLink>}
      />

      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Търсене по име, ЕИК, ДДС номер или град…"
        aria-label="Търсене на фирма"
        className={INPUT}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        {shown.map((c) => (
          <article key={c.id} className="surface flex flex-col p-5 sm:p-6">
            <div className="mb-5 flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-indigo-50 font-display text-sm font-bold text-accent ring-1 ring-indigo-100">
                  {c.name.slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <h2 className="truncate font-display text-lg font-semibold text-neutral-900">{c.name}</h2>
                  <p className="text-xs text-neutral-500">{c.personType} · {c.city}, {c.country}</p>
                </div>
              </div>
              {c.active ? <Badge tone="green">Активна</Badge> : <Badge tone="red">Неактивна</Badge>}
            </div>

            <FieldGrid>
              <Field label="ЕИК / БУЛСТАТ"><span className="font-mono">{c.eik}</span></Field>
              <Field label="ДДС номер"><span className="font-mono">{c.vatNumber}</span></Field>
              <Field label="Представляващ">{c.representative}</Field>
              <Field label="Телефон">{c.phone}</Field>
              <Field label="Адрес на регистрация" wide>{c.address}, {c.city}</Field>
              <Field label="Банка">{c.bank}</Field>
              <Field label="IBAN"><span className="font-mono text-xs">{c.iban}</span></Field>
            </FieldGrid>

            <div className="mt-5 flex flex-wrap gap-2 border-t border-white/[0.06] pt-4">
              <Link href={`/warehouse/suppliers/${c.id}`} className="rounded-full px-4 py-2 text-sm font-semibold text-neutral-900 ring-1 ring-white/10 hover:bg-white/5">
                Всички данни
              </Link>
              <Link href={`/warehouse/deliveries/${c.id}`} className="rounded-full px-4 py-2 text-sm font-semibold text-accent ring-1 ring-indigo-200 hover:bg-indigo-50">
                Какво доставя →
              </Link>
            </div>
          </article>
        ))}
        {shown.length === 0 ? <p className="surface p-8 text-center text-sm text-neutral-500 lg:col-span-2">Няма намерени фирми.</p> : null}
      </div>
    </div>
  );
}

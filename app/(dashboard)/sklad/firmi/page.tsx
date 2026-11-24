'use client';

import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { Badge, Field, FieldGrid, PageHeader } from '@/components/warehouse/ui';

export default function CompaniesPage() {
  const { companies, warehouses } = useWarehouseStore();
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Склад / Фирми"
        title="Фирми"
        description="Нашите предприятия — юридическите лица, към които принадлежат складовете."
      />
      <div className="grid gap-4">
        {companies.map((c) => {
          const own = warehouses.filter((w) => w.companyId === c.id);
          return (
            <article key={c.id} className="surface p-5 sm:p-6">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-mono text-xs font-semibold text-accent">ЕИК {c.eik}</p>
                  <h2 className="font-display text-lg font-semibold text-neutral-900">{c.name}</h2>
                </div>
                <Badge tone="violet">{own.length} {own.length === 1 ? 'склад' : 'склада'}</Badge>
              </div>
              <FieldGrid>
                <Field label="ДДС номер">{c.vatNumber}</Field>
                <Field label="Представляващ">{c.representative}</Field>
                <Field label="Град">{c.city}</Field>
                <Field label="Адрес">{c.address}</Field>
                <Field label="Телефон">{c.phone}</Field>
                <Field label="Имейл">{c.email}</Field>
                <Field label="Складове" wide>
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {own.map((w) => <Badge key={w.id}>{w.code} · {w.name}</Badge>)}
                  </span>
                </Field>
              </FieldGrid>
            </article>
          );
        })}
      </div>
    </div>
  );
}

'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { Badge, Field, FieldGrid, PageHeader, Section } from '@/components/warehouse/ui';
import { formatMoney, invoiceTotals } from '@/lib/warehouse/types';

export default function CompanyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { counterparties, invoices } = useWarehouseStore();
  const c = counterparties.find((x) => x.id === id);
  if (!c) {
    return (
      <div className="surface p-8 text-center text-sm text-neutral-500">
        Фирмата не е намерена. <Link href="/warehouse/suppliers" className="text-accent">Към списъка</Link>
      </div>
    );
  }
  const own = invoices.filter((i) => i.supplierId === c.id);
  const site = c.website ? (c.website.startsWith('http') ? c.website : `https://${c.website}`) : '';

  return (
    <div className="space-y-5">
      <PageHeader
        back={{ href: '/warehouse/suppliers', label: 'Фирми' }}
        eyebrow={`ЕИК ${c.eik}`}
        title={c.name}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/warehouse/suppliers/${c.id}/edit`} className="rounded-full px-4 py-2 text-sm font-semibold text-accent ring-1 ring-accent/40 hover:bg-accent/10">Редактирай</Link>
            <Link href={`/warehouse/deliveries/${c.id}`} className="rounded-full px-4 py-2 text-sm font-semibold text-accent ring-1 ring-indigo-200 hover:bg-indigo-50">Какво доставя →</Link>
            <Badge tone="violet">{c.role}</Badge>
            <Badge>{c.personType}</Badge>
            {c.active ? <Badge tone="green">Активен</Badge> : <Badge tone="red">Неактивен</Badge>}
          </div>
        }
      />

      <Section title="01 / Основни данни">
        <FieldGrid>
          <Field label="Тип контрагент">{c.personType}</Field>
          <Field label="Вид взаимоотношение">{c.role}</Field>
          <Field label="Наименование">{c.name}</Field>
          <Field label="ЕИК / БУЛСТАТ">{c.eik}</Field>
          <Field label="ДДС номер">{c.vatNumber}</Field>
          <Field label="Представляващ">{c.representative}</Field>
        </FieldGrid>
      </Section>

      <Section title="02 / Адрес и контакти">
        <FieldGrid>
          <Field label="Държава">{c.country}</Field>
          <Field label="Град">{c.city}</Field>
          <Field label="Адрес на регистрация">{c.address}</Field>
          <Field label="Адрес за кореспонденция">{c.correspondenceAddress}</Field>
          <Field label="Лице за контакт">{c.contactPerson}</Field>
          <Field label="Телефон"><a href={`tel:${c.phone.replace(/\s/g, '')}`} className="hover:text-accent">{c.phone}</a></Field>
          <Field label="Имейл"><a href={`mailto:${c.email}`} className="hover:text-accent">{c.email}</a></Field>
          <Field label="Уебсайт">{site ? <a href={site} target="_blank" rel="noreferrer" className="hover:text-accent">{c.website}</a> : ''}</Field>
        </FieldGrid>
      </Section>

      <Section title="03 / Банкови данни">
        <FieldGrid>
          <Field label="Банка">{c.bank}</Field>
          <Field label="BIC"><span className="font-mono">{c.bic}</span></Field>
          <Field label="IBAN" wide><span className="font-mono">{c.iban}</span></Field>
        </FieldGrid>
      </Section>

      <Section title="04 / Търговски условия">
        <FieldGrid>
          <Field label="Валута">{c.currency}</Field>
          <Field label="Начин на плащане">{c.paymentMethod}</Field>
          <Field label="Срок на плащане">{c.paymentTermDays} дни</Field>
          <Field label="Ценова листа">{c.priceList}</Field>
          <Field label="Отстъпка">{c.discountPercent}%</Field>
          <Field label="Кредитен лимит">{formatMoney(c.creditLimit, c.currency)}</Field>
          <Field label="Бележки" wide>{c.notes}</Field>
        </FieldGrid>
      </Section>

      <Section title={`05 / Фактури (${own.length})`}>
        {own.length === 0 ? (
          <p className="text-sm text-neutral-500">Няма фактури от този контрагент.</p>
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {own.map((i) => (
              <li key={i.id}>
                <Link href={`/warehouse/invoices/${i.id}`} className="flex items-center justify-between gap-3 py-3 text-sm hover:text-accent">
                  <span className="font-mono">№ {i.number}</span>
                  <span className="text-neutral-500">{new Date(i.date).toLocaleDateString('bg-BG')}</span>
                  <span className="font-semibold">{formatMoney(invoiceTotals(i).gross)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

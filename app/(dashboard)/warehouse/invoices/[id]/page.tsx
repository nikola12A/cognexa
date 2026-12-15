'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import PriceImpactPanel from '@/components/warehouse/PriceImpactPanel';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { Badge, Field, FieldGrid, PageHeader, Section } from '@/components/warehouse/ui';
import { formatMoney, invoiceTotals } from '@/lib/warehouse/types';
import { formatQty } from '@/lib/warehouse/supplies';

export default function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { invoices, counterparties, warehouses, articleById } = useWarehouseStore();
  const inv = invoices.find((x) => x.id === id);
  const [inbox, setInbox] = useState<{ id: string; createdAt: string } | null>(null);
  // ?from=inbox — just confirmed from the „Входяща кутия“. Read once on the client (no Suspense needed).
  const [fromInbox, setFromInbox] = useState(false);
  useEffect(() => { setFromInbox(new URLSearchParams(window.location.search).get('from') === 'inbox'); }, []);
  if (!inv) {
    return (
      <div className="surface p-8 text-center text-sm text-neutral-500">
        Фактурата не е намерена. <Link href="/warehouse/invoices" className="text-accent">Към списъка</Link>
      </div>
    );
  }
  const supplier = counterparties.find((c) => c.id === inv.supplierId);
  const wh = warehouses.find((w) => w.id === inv.warehouseId);
  const t = invoiceTotals(inv);

  return (
    <div className="space-y-5">
      <PageHeader
        back={{ href: '/warehouse/invoices', label: 'Фактури' }}
        eyebrow={`${inv.source}${inv.fileName ? ` · ${inv.fileName}` : ''}`}
        title={`${inv.docType ?? 'Фактура'} № ${inv.number}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={inv.status === 'Платена' ? 'green' : inv.status === 'Чернова' ? 'amber' : 'violet'}>{inv.status}</Badge>
            <Link href={`/warehouse/invoices/${inv.id}/edit`} className="rounded-full px-4 py-2 text-sm font-semibold text-accent ring-1 ring-accent/40 hover:bg-accent/10">Редактирай</Link>
          </div>
        }
      />

      {inbox ? (
        <p className="flex flex-wrap items-center gap-2 text-sm text-neutral-600">
          <Badge tone="violet">Дошла от Входяща кутия</Badge>
          <span>{new Date(inbox.createdAt).toLocaleString('bg-BG')}</span>
          <Link href="/inbox" className="font-semibold text-accent hover:underline">Към Входяща кутия →</Link>
        </p>
      ) : null}

      {inv.previewUrl ? (
        <Section title="Оригинал">
          {/\.pdf$/i.test(inv.fileName ?? '') ? (
            <a href={inv.previewUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-accent ring-1 ring-indigo-200 hover:bg-indigo-50">
              Отвори PDF · {inv.fileName}
            </a>
          ) : (
            <a href={inv.previewUrl} target="_blank" rel="noreferrer" className="block">
              {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL via redirect */}
              <img src={inv.previewUrl} alt={`Фактура ${inv.number}`} className="max-h-[28rem] rounded-xl object-contain ring-1 ring-white/10" />
            </a>
          )}
        </Section>
      ) : null}

      <Section title="01 / Данни">
        <FieldGrid>
          <Field label="Доставчик">
            {supplier ? <Link href={`/warehouse/deliveries/${supplier.id}`} className="hover:text-accent">{supplier.name}</Link> : '—'}
          </Field>
          <Field label="ЕИК доставчик">{supplier?.eik}</Field>
          <Field label="Дата">{new Date(inv.date).toLocaleDateString('bg-BG')}</Field>
          <Field label="Падеж">{new Date(inv.dueDate).toLocaleDateString('bg-BG')}</Field>
          <Field label="Склад получател">{wh ? `${wh.code} · ${wh.name}` : '—'}</Field>
          <Field label="Начин на плащане">{supplier?.paymentMethod}</Field>
          <Field label="Забележка" wide>{inv.notes}</Field>
        </FieldGrid>
      </Section>

      <Section title="02 / Артикули">
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="text-left text-xs text-neutral-500">
              <tr>
                <th className="px-2 py-2 font-medium">Артикул</th>
                <th className="px-2 py-2 font-medium">Партида</th>
                <th className="px-2 py-2 font-medium">Годен до</th>
                <th className="px-2 py-2 text-right font-medium">К-во</th>
                <th className="px-2 py-2 text-right font-medium">Ед. цена без ДДС</th>
                <th className="px-2 py-2 text-right font-medium">Стойност</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {inv.lines.map((l, n) => (
                <tr key={n}>
                  <td className="px-2 py-2.5 text-neutral-900">
                    <Link href={`/warehouse/products#${l.articleId}`} className="hover:text-accent">{articleById(l.articleId)?.name ?? '—'}</Link>
                  </td>
                  <td className="px-2 py-2.5 font-mono text-xs">{l.batch || '—'}</td>
                  <td className="px-2 py-2.5 text-neutral-500">{l.expiryDate ? new Date(l.expiryDate).toLocaleDateString('bg-BG') : '—'}</td>
                  <td className="px-2 py-2.5 text-right whitespace-nowrap">{formatQty(l.quantity)} <span className="text-neutral-500">{articleById(l.articleId)?.unit}</span></td>
                  <td className="px-2 py-2.5 text-right">{formatMoney(l.unitPrice)}</td>
                  <td className="px-2 py-2.5 text-right font-medium text-neutral-900">{formatMoney(l.quantity * l.unitPrice)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="mt-4 ml-auto w-full max-w-xs space-y-1.5 border-t border-white/[0.06] pt-4 text-sm">
          <div className="flex justify-between"><dt className="text-neutral-500">Данъчна основа</dt><dd>{formatMoney(t.net)}</dd></div>
          <div className="flex justify-between"><dt className="text-neutral-500">ДДС {inv.vatRate}%</dt><dd>{formatMoney(t.vat)}</dd></div>
          <div className="flex justify-between font-display text-base font-bold text-neutral-900"><dt>Общо</dt><dd>{formatMoney(t.gross)}</dd></div>
        </dl>
      </Section>

      {fromInbox ? (
        <p role="status" className="rounded-2xl bg-green-100 px-4 py-3 text-sm font-semibold text-green-700 ring-1 ring-green-200">
          Фактурата е записана. Ето как се промениха цените:
        </p>
      ) : null}
      <PriceImpactPanel receiptId={inv.id} onInbox={setInbox} />
    </div>
  );
}

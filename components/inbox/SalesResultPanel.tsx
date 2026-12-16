'use client';

import Link from 'next/link';
import { Section, batchLabel } from '@/components/warehouse/ui';
import { formatQty6 } from '@/lib/warehouse/recipes';
import type { SaleResult } from '@/lib/warehouse/server/sales';

const bgDay = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return d && m && y ? `${d}.${m}.${y}` : iso;
};

/**
 * What a confirmed sale did: what was issued (per article and batch), what is now below its minimum and
 * whether the existing low-stock mechanism filed a purchase request. Rebuilt from the stored rows, so
 * re-opening the page later shows the same panel.
 */
export default function SalesResultPanel({ result, filed }: { result: SaleResult; filed?: number }) {
  const { sale, lines, issued, belowMinimum } = result;
  return (
    <div className="space-y-5">
      <p className="rounded-2xl bg-green-100 px-4 py-3 text-sm font-semibold text-green-700 ring-1 ring-green-200" role="status">
        Изписано по продажба — {issued.length} {issued.length === 1 ? 'ред' : 'реда'}, дата {bgDay(sale.date)}, склад {sale.warehouseName}
        {sale.createdByName ? ` · ${sale.createdByName}` : ''}
      </p>

      <Section title="Продадено">
        <ul className="divide-y divide-white/[0.06] text-sm">
          {lines.map((l) => (
            <li key={l.lineNo} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <span className="min-w-0 break-words text-neutral-900">
                {l.recipeCode ? `${l.recipeCode} — ` : ''}{l.recipeName || '—'}
                {l.writtenName && l.writtenName !== l.recipeName ? <span className="ml-2 text-xs text-neutral-500">(„{l.writtenName}“)</span> : null}
              </span>
              <span className="whitespace-nowrap text-neutral-700">{formatQty6(l.quantity)} {l.unit}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Изписано от склада">
        <ul className="divide-y divide-white/[0.06] text-sm">
          {issued.map((r, i) => (
            <li key={`${r.articleId}-${r.batch}-${i}`} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <span className="min-w-0 break-words text-neutral-900">
                {r.name}
                <span className="ml-2 text-xs text-neutral-500">{r.code} · {batchLabel(r.batch)}{r.expiryDate ? ` · срок ${bgDay(r.expiryDate)}` : ''}</span>
              </span>
              <span className="whitespace-nowrap text-neutral-700">{formatQty6(r.quantity)} {r.unit}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Под минимума след изписването">
        {belowMinimum.length === 0 ? (
          <p className="text-sm text-neutral-600">Няма засегнати артикули под минимума.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {belowMinimum.map((b) => (
              <li key={b.articleId} className="rounded-xl bg-amber-50 px-3 py-2 text-amber-800 ring-1 ring-amber-800/30">
                <span className="font-semibold">{b.name}</span>: налично {formatQty6(b.sellable)} {b.unit} при минимум {formatQty6(b.minStock)} {b.unit} —{' '}
                {b.request
                  ? b.request.automatic
                    ? `Създадена автоматична заявка (${b.request.status})`
                    : `Вече има отворена заявка (${b.request.status})`
                  : 'Няма заявка'}
              </li>
            ))}
          </ul>
        )}
        {filed && filed > 0 ? (
          <p className="mt-3 text-sm text-neutral-700">
            Автоматично подадени заявки за доставка след това изписване: {filed}.
          </p>
        ) : null}
        <Link href="/warehouse/requests" className="mt-3 inline-flex text-sm font-semibold text-accent hover:underline">Заявки →</Link>
      </Section>

      <div className="flex flex-wrap gap-4 text-sm">
        <Link href="/warehouse/stock/issue" className="font-semibold text-accent hover:underline">Към изписванията →</Link>
        <Link href="/inbox" className="font-semibold text-accent hover:underline">Към Входящата кутия</Link>
      </div>
    </div>
  );
}

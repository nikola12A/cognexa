'use client';

import { useWarehouseStore } from './WarehouseStore';
import { formatQty, type SuppliedItem } from '@/lib/warehouse/supplies';
import { formatMoney } from '@/lib/warehouse/types';

/** What a supplier has delivered: cards on phones, a table on wider screens. */
export default function ItemsTable({ items }: { items: SuppliedItem[] }) {
  const { articleById } = useWarehouseStore();
  const name = (id: string) => articleById(id)?.name ?? '—';
  const unit = (id: string) => articleById(id)?.unit ?? '';
  return (
    <>
      {/* Phones: one card per item. */}
      <ul className="divide-y divide-white/[0.06] sm:hidden">
        {items.map((x) => (
          <li key={x.articleId} className="px-5 py-3">
            <p className="text-sm font-medium text-neutral-900">{name(x.articleId)}</p>
            <div className="mt-1 flex items-baseline justify-between gap-3 text-xs text-neutral-500">
              <span>{formatQty(x.quantity)} {unit(x.articleId)} × {formatMoney(x.avgUnitPrice)}</span>
              <span className="text-sm font-semibold text-neutral-900">{formatMoney(x.netValue)}</span>
            </div>
          </li>
        ))}
      </ul>
      {/* Wider screens: a table. */}
      <table className="hidden w-full text-sm sm:table">
        <thead className="text-left text-xs text-neutral-500">
          <tr>
            <th className="px-6 py-3 font-medium">Артикул</th>
            <th className="px-3 py-3 text-right font-medium">Количество</th>
            <th className="px-3 py-3 text-right font-medium">Ср. цена без ДДС</th>
            <th className="px-3 py-3 text-right font-medium">Последна цена</th>
            <th className="px-3 py-3 font-medium">Последна доставка</th>
            <th className="px-6 py-3 text-right font-medium">Струва ни</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.06]">
          {items.map((x) => (
            <tr key={x.articleId}>
              <td className="px-6 py-3 text-neutral-900">{name(x.articleId)}</td>
              <td className="px-3 py-3 text-right whitespace-nowrap">{formatQty(x.quantity)} <span className="text-neutral-500">{unit(x.articleId)}</span></td>
              <td className="px-3 py-3 text-right">{formatMoney(x.avgUnitPrice)}</td>
              <td className={`px-3 py-3 text-right ${x.lastUnitPrice > x.avgUnitPrice + 1e-9 ? 'text-amber-800' : ''}`}>{formatMoney(x.lastUnitPrice)}</td>
              <td className="px-3 py-3 text-neutral-500">{new Date(x.lastDate).toLocaleDateString('bg-BG')}</td>
              <td className="px-6 py-3 text-right font-semibold text-neutral-900">{formatMoney(x.netValue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

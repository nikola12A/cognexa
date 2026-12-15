'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Badge, Section } from '@/components/warehouse/ui';
import { formatMoney as fmt2, formatPct, type PriceChange, type RecipeImpact } from '@/lib/warehouse/recipes/price-impact';

type Impact = {
  inbox: { id: string; createdAt: string } | null;
  changes: PriceChange[];
  impacts: RecipeImpact[];
  summary: string;
  articles: Record<string, { name: string; unit: string }>;
};

/**
 * What this receipt did to prices — article changes and every affected recipe (nested too), computed
 * deterministically on the server. ≥ 5 % is highlighted. `onInbox` reports where the receipt came from.
 */
export default function PriceImpactPanel({ receiptId, onInbox }: { receiptId: string; onInbox?: (inbox: Impact['inbox']) => void }) {
  const [data, setData] = useState<Impact | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch(`/api/warehouse/receipts/${receiptId}/impact`, { cache: 'no-store' });
        const body = (await res.json().catch(() => null)) as (Impact & { error?: string }) | null;
        if (!alive) return;
        if (!res.ok || !body) { setError(body?.error ?? 'Промените в цените не можаха да бъдат изчислени.'); return; }
        setData(body);
        onInbox?.(body.inbox);
      } catch {
        if (alive) setError('Няма връзка със сървъра.');
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receiptId]);

  if (error) {
    return (
      <Section title="03 / Промени в цените">
        <p className="text-sm text-neutral-500">{error}</p>
      </Section>
    );
  }
  if (!data) {
    return (
      <Section title="03 / Промени в цените">
        <p className="text-sm text-neutral-500" aria-live="polite">Изчислявам промените в цените…</p>
      </Section>
    );
  }

  const name = (id: string) => data.articles[id]?.name ?? '—';
  return (
    <Section title="03 / Промени в цените">
      <p className="text-sm font-medium text-neutral-900">{data.summary}</p>

      {data.changes.length ? (
        <div className="-mx-2 mt-4 overflow-x-auto">
          <table className="w-full min-w-[32rem] text-sm">
            <thead className="text-left text-xs text-neutral-500">
              <tr>
                <th className="px-2 py-2 font-medium">Артикул</th>
                <th className="px-2 py-2 text-right font-medium">Стара → нова цена (без ДДС)</th>
                <th className="px-2 py-2 text-right font-medium">Промяна</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {data.changes.map((c) => {
                const big = c.pct !== null && Math.abs(c.pct) >= 5;
                return (
                  <tr key={c.articleId} className={big ? 'bg-red-50/40' : ''}>
                    <td className="px-2 py-2.5 text-neutral-900">{name(c.articleId)}</td>
                    <td className="px-2 py-2.5 text-right whitespace-nowrap">
                      {c.kind === 'new' ? (
                        <span className="text-neutral-500">нова цена — преди нямаше доставка · {fmt2(c.after)} €</span>
                      ) : (
                        <>{fmt2(c.before ?? 0)} → {fmt2(c.after)} €</>
                      )}
                    </td>
                    <td className={`px-2 py-2.5 text-right font-medium whitespace-nowrap ${c.kind === 'up' ? 'text-red-700' : c.kind === 'down' ? 'text-green-700' : 'text-neutral-500'}`}>
                      {c.pct !== null ? formatPct(c.pct) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-2 text-sm text-neutral-500">Цените на артикулите в тази фактура не са се променили спрямо предишните доставки.</p>
      )}

      {data.impacts.length ? (
        <div className="mt-5">
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-neutral-500 uppercase">Засегнати рецепти (себестойност за 1 единица)</h3>
          <ul className="space-y-2">
            {data.impacts.map((i) => (
              <li
                key={i.recipeId}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm ring-1 ${
                  i.significant ? 'bg-red-50 ring-2 ring-red-200' : 'bg-white/[0.02] ring-white/[0.06]'
                }`}
              >
                <Link href={`/warehouse/recipes/${i.recipeId}`} className="min-w-0 font-medium text-neutral-900 hover:text-accent">
                  {i.name} <span className="text-xs text-neutral-500">{i.code}</span>
                </Link>
                <span className="flex flex-wrap items-center gap-2 whitespace-nowrap">
                  <span>{fmt2(i.before)} → {fmt2(i.after)} € / {i.unit}</span>
                  {i.pct !== null ? (
                    <span className={i.delta > 0 ? 'font-semibold text-red-700' : 'font-semibold text-green-700'}>{formatPct(i.pct)}</span>
                  ) : (
                    <span className="text-xs text-neutral-500">нова цена</span>
                  )}
                  {i.significant ? <Badge tone="red">≥ 5 %</Badge> : null}
                  {i.incompleteAfter ? <Badge tone="amber">непълна калкулация</Badge> : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Section>
  );
}

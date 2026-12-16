'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import SalesConfirm from '@/components/inbox/SalesConfirm';
import SalesResultPanel from '@/components/inbox/SalesResultPanel';
import { PageHeader } from '@/components/warehouse/ui';
import type { InboxItem } from '@/lib/warehouse/server/inbox';
import type { SaleResult, SalesContext } from '@/lib/warehouse/server/sales';

type Loaded =
  | { kind: 'confirmed'; item: InboxItem; result: SaleResult; filed?: number }
  | { kind: 'open'; status: string; confirmable: boolean; context: SalesContext };

/**
 * „Продажби — преглед и изписване“ (automation stage 2). Admin only: the middleware closes /inbox/* and
 * every /api/warehouse/inbox* route to staff. The AI only proposes; nothing leaves stock before
 * „Потвърди и изпиши“, and a confirmed sale shows the same result panel every time it is opened.
 */
export default function SalesReviewPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/warehouse/inbox/${id}/sales`, { cache: 'no-store' });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body) throw new Error(body?.error ?? 'Неуспешно зареждане.');
      if (body.status === 'confirmed') setData({ kind: 'confirmed', item: body.item, result: body.result });
      else setData({ kind: 'open', status: body.status, confirmable: !!body.confirmable, context: body.context });
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const item = data?.kind === 'confirmed' ? data.item : data?.context.item;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <PageHeader
          back={{ href: '/inbox', label: 'Входяща кутия' }}
          eyebrow="AI само предлага — нищо не излиза от склада без „Потвърди и изпиши“"
          title="Продажби — преглед и изписване"
          description="Продадените ястия се разлагат по рецептите до складови артикули (бруто, с фирите и вложените рецепти) и се изписват по партиди — първо тези с най-близък срок."
        />

        {error ? (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
            {error} <Link href="/inbox" className="font-semibold text-accent hover:underline">Към Входящата кутия</Link>
          </p>
        ) : null}
        {!data && !error ? <p className="text-sm text-neutral-500">Зареждане…</p> : null}

        {item ? (
          <details className="surface p-4 text-sm sm:p-5">
            <summary className="cursor-pointer text-xs font-medium text-neutral-500 hover:text-neutral-900">
              Оригинал: {item.title || (item.hasFile ? item.fileName : 'текст')}
            </summary>
            {item.originalText ? (
              <pre className="mt-2 max-h-60 overflow-auto rounded-xl bg-white/[0.03] p-3 text-xs whitespace-pre-wrap text-neutral-700 ring-1 ring-white/[0.06]">{item.originalText}</pre>
            ) : null}
            {item.hasFile && item.fileUrl ? (
              <a href={item.fileUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex font-semibold text-accent hover:underline">Отвори файла ({item.fileName || 'файл'}) →</a>
            ) : null}
          </details>
        ) : null}

        {item && data?.kind === 'open' && item.warnings.length ? (
          <ul className="space-y-0.5 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-800/30">
            {item.warnings.map((w) => <li key={w}>• {w}</li>)}
          </ul>
        ) : null}

        {data?.kind === 'confirmed' ? <SalesResultPanel result={data.result} filed={data.filed} /> : null}

        {data?.kind === 'open' && data.status === 'rejected' ? (
          <p className="surface p-5 text-sm text-neutral-700">
            Този запис е отхвърлен — нищо не е изписано. <Link href="/inbox" className="font-semibold text-accent hover:underline">Към Входящата кутия</Link>
          </p>
        ) : null}
        {data?.kind === 'open' && data.status !== 'rejected' && !data.confirmable ? (
          <p className="surface p-5 text-sm text-neutral-700">
            Този запис не може да се изпише в момента. <Link href="/inbox" className="font-semibold text-accent hover:underline">Към Входящата кутия</Link>
          </p>
        ) : null}
        {data?.kind === 'open' && data.confirmable ? (
          <SalesConfirm
            itemId={id}
            context={data.context}
            onReload={() => void load()}
            onConfirmed={({ result, filed }) => setData({ kind: 'confirmed', item: { ...data.context.item, status: 'confirmed' }, result, filed })}
          />
        ) : null}
      </div>
    </div>
  );
}

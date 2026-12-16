'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, PageHeader, Section } from '@/components/warehouse/ui';
import EventConfirm from '@/components/inbox/EventConfirm';
import EventMaterials from '@/components/inbox/EventMaterials';
import { formatQty } from '@/lib/warehouse/supplies';
import type { EventView } from '@/lib/warehouse/server/events';

export default function EventPage() {
  const { id } = useParams<{ id: string }>();
  const top = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<EventView | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async (signal?: AbortSignal) => {
    setError('');
    try {
      const res = await fetch(`/api/warehouse/inbox/${id}/event`, { cache: 'no-store', signal });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      if (!signal?.aborted) setView(body);
    } catch (e) {
      if (!signal?.aborted) setError((e as Error).message || 'Неуспешно зареждане.');
    }
  }, [id]);
  useEffect(() => {
    const ctrl = new AbortController();
    void load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);
  const data = view?.item.id === id ? view : null;
  const item = data?.item;
  const done = data?.status === 'confirmed';

  return (
    <div ref={top} className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
        <PageHeader back={{ href: '/inbox', label: 'Входяща кутия' }}
          eyebrow="Събития и банкети" title={done ? 'Потвърдено събитие' : 'Преглед на събитие'}
          description={done ? 'Събитието е записано без изписване на продукти.' : 'Проверете менюто и недостига. Заявките ще чакат одобрение. Стока не се изписва или запазва.'} />
        {error && <p role="alert" className="text-sm text-red-700">{error}{' '}
          <button type="button" className="text-accent" onClick={() => void load()}>Опитай отново</button></p>}
        {!data && !error && <p role="status">Зареждане…</p>}
        {item && <details className="surface p-4 text-sm">
          <summary className="cursor-pointer break-words text-neutral-700">Оригинал · {item.title || item.fileName || 'Текст'}</summary>
          {item.originalText && <p className="mt-3 max-h-56 overflow-auto break-words whitespace-pre-wrap">{item.originalText}</p>}
          {item.fileUrl && <a className="mt-2 inline-block text-accent" href={item.fileUrl} target="_blank" rel="noreferrer">Отвори оригинала →</a>}
        </details>}
        {data?.status === 'closed' && <p className="surface p-5">Записът е отхвърлен.</p>}
        {done && <EventResult result={data.result} />}
        {data?.status === 'open' && <EventConfirm key={id} context={data} onSaved={() => {
          window.dispatchEvent(new Event('cognexa:requests-changed'));
          top.current?.scrollTo(0, 0);
          setView(null);
          void load();
        }} />}
      </div>
    </div>
  );
}

function EventResult({ result: r }: { result: Extract<EventView, { status: 'confirmed' }>['result'] }) {
  return (
    <>
      <Section title="Меню и дата">
        <div className="flex flex-wrap items-center gap-3">
          <strong className="font-display text-xl">{r.event_date.split('-').reverse().join('.')}</strong>
          {r.guests && <Badge>{r.guests} гости</Badge>}
          <Badge tone="violet">{r.warehouse.name}</Badge>
        </div>
        <ul className="mt-3 divide-y divide-white/10 text-sm">
          {r.lines.map((l,i) => <li key={i} className="flex justify-between gap-3 py-2">
            {l.recipe_code} · {l.recipe_name}<strong>{formatQty(l.quantity)} {l.unit}</strong>
          </li>)}
        </ul>
        {r.note && <p className="mt-3 break-words whitespace-pre-wrap text-sm text-neutral-600">{r.note}</p>}
      </Section>
      <Section title={`Заявки за събитието (${r.requests.length})`}>
        {!r.requests.length && <p>При потвърждението всички продукти бяха осигурени или вече заявени.</p>}
        {r.requests.map(req => {
          const m = r.materials.find(x => x.article_id === req.article_id);
          return <Link key={req.id} href={`/warehouse/requests#${req.id}`}
            className="flex flex-wrap items-center gap-3 border-t border-white/10 py-3 text-sm hover:text-accent">
            <strong className="mr-auto">{m?.name}</strong>
            <span>{formatQty(req.ordered_quantity ?? req.quantity)} {m?.unit}</span>
            <Badge tone={req.status === 'Отхвърлена' ? 'red' : req.status === 'Чакаща' ? 'amber' : 'green'}>{req.status}</Badge>
            <span aria-hidden="true">→</span>
          </Link>;
        })}
        <Link href="/warehouse/requests" className="mt-3 inline-block text-sm font-semibold text-accent">Всички заявки →</Link>
      </Section>
      <EventMaterials rows={r.materials} reserve={r.reserve_pct} confirmed />
    </>
  );
}

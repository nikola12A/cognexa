'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

/**
 * „Заявки" beside „Склад" — admins only (the header renders it for them alone, and
 * the count API is closed to guests by the middleware). The badge is the number of
 * requests waiting for a decision; it refreshes on navigation, when a request is sent
 * or decided in this tab, and every minute.
 */
export default function RequestsButton() {
  const pathname = usePathname();
  const [pending, setPending] = useState<number | null>(null);
  const active = pathname.startsWith('/warehouse/requests');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/warehouse/requests', { cache: 'no-store' });
      if (res.ok) setPending(((await res.json()) as { pending: number }).pending);
    } catch {
      /* the badge is a convenience; the page itself is the source of truth */
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, pathname]);
  useEffect(() => {
    const on = () => void load();
    window.addEventListener('cognexa:requests-changed', on);
    const t = window.setInterval(on, 60_000);
    return () => {
      window.removeEventListener('cognexa:requests-changed', on);
      window.clearInterval(t);
    };
  }, [load]);

  return (
    <Link
      href="/warehouse/requests"
      aria-label={pending ? `Заявки, ${pending} чакащи` : 'Заявки'}
      className={`relative inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none sm:px-4 ${
        active ? 'bg-white/10 text-neutral-900 ring-1 ring-white/15' : 'text-neutral-600 hover:bg-white/5 hover:text-neutral-900'
      }`}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden="true">
        <path d="M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1z" strokeLinejoin="round" />
        <path d="M8 6H6a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-2M9 12h6M9 16h4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="hidden sm:inline">Заявки</span>
      {pending ? (
        <span className="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-[#f59e0b] px-1 text-[11px] font-bold text-black sm:static sm:h-5">
          {pending > 99 ? '99+' : pending}
        </span>
      ) : null}
    </Link>
  );
}

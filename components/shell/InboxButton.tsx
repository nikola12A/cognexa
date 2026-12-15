'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/**
 * „Входяща кутия“ — the one entry door (admins only: the header renders it for them alone, and the
 * page and its APIs are closed to staff by the middleware). Unlike „Рецептурник“ it is VISIBLE ON
 * EVERY SCREEN SIZE — this is how a phone reaches the inbox; the label shows only from xl.
 */
export default function InboxButton() {
  const pathname = usePathname();
  const active = pathname === '/inbox' || pathname.startsWith('/inbox/');
  return (
    <Link
      href="/inbox"
      aria-label="Входяща кутия"
      title="Входяща кутия"
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-2 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none sm:px-3 xl:px-4 ${
        active ? 'bg-white/10 text-neutral-900 ring-1 ring-white/15' : 'text-neutral-600 hover:bg-white/5 hover:text-neutral-900'
      }`}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden="true">
        <path d="M4 13h4l1.5 2.5h5L16 13h4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M5.5 5h13l1.5 8v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-5l1.5-8z" strokeLinejoin="round" />
      </svg>
      <span className="hidden xl:inline">Входяща кутия</span>
    </Link>
  );
}

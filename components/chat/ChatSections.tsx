'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/**
 * The two sections of the „Чат" screen: questions to the documents and the
 * „Входяща кутия" (the one entry door). The inbox lives here rather than as its own
 * header button — the header pill has no room left, and this keeps it reachable on
 * phones through „Чат". Admins only: the chat page renders it for them alone, and
 * the middleware closes /inbox to staff.
 */
const SECTIONS = [
  { href: '/chat', label: 'Въпроси към документите' },
  { href: '/inbox', label: 'Входяща кутия' },
] as const;

export default function ChatSections() {
  const pathname = usePathname();
  return (
    <nav aria-label="Раздели на чата" className="flex shrink-0 justify-center px-3 pt-3 sm:pt-4">
      <div className="inline-flex rounded-full border border-white/10 bg-surface/70 p-1">
        {SECTIONS.map((s) => {
          const active = pathname === s.href || pathname.startsWith(`${s.href}/`);
          return (
            <Link
              key={s.href}
              href={s.href}
              aria-current={active ? 'page' : undefined}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none sm:px-4 sm:text-sm ${
                active ? 'bg-accent text-white' : 'text-neutral-600 hover:bg-white/5 hover:text-neutral-900'
              }`}
            >
              {s.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

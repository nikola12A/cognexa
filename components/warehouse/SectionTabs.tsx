'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { sectionsFor } from './sections';

/** Tabs across the warehouse module, so switching sections is one tap on a phone. */
export default function SectionTabs({ role }: { role: 'admin' | 'guest' }) {
  const pathname = usePathname();
  return (
    <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {sectionsFor(role).map((s) => {
        const active = pathname.startsWith(s.href);
        return (
          <Link
            key={s.href}
            href={s.href}
            aria-current={active ? 'page' : undefined}
            className={`rounded-full px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${
              active ? 'bg-white/10 text-neutral-900 ring-1 ring-white/15' : 'text-neutral-500 hover:bg-white/5 hover:text-neutral-900'
            }`}
          >
            {s.label}
          </Link>
        );
      })}
    </nav>
  );
}

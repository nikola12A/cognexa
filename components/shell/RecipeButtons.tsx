'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Pages reached from these buttons — „Склад" stays unlit on them. */
export const RECIPE_PATHS = ['/warehouse/recipes', '/warehouse/waste-norms'] as const;

const pill = (active: boolean) =>
  `hidden items-center gap-1.5 rounded-full px-3 py-2 sm:inline-flex text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none sm:px-4 ${
    active ? 'bg-white/10 text-neutral-900 ring-1 ring-white/15' : 'text-neutral-600 hover:bg-white/5 hover:text-neutral-900'
  }`;

/**
 * „Рецептурник" and „Фири и добиви" beside „Заявки" — admins only (the header renders
 * them for admins alone; the pages and APIs are closed to staff by the middleware).
 * The header pill is narrow, so the labels show only on wide screens (xl, where the
 * pill widens); below that only the icons, and on phones the buttons hide — there the
 * „Рецепти ▾" tab inside the warehouse pages reaches both pages.
 */
export default function RecipeButtons() {
  const pathname = usePathname();
  return (
    <>
      <Link href="/warehouse/recipes" aria-label="Рецептурник" className={pill(pathname.startsWith('/warehouse/recipes'))}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden="true">
          <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4z" strokeLinejoin="round" />
          <path d="M5 17a3 3 0 0 1 3-3h11M9 8h6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="hidden xl:inline">Рецептурник</span>
      </Link>
      <Link href="/warehouse/waste-norms" aria-label="Фири и добиви" className={pill(pathname.startsWith('/warehouse/waste-norms'))}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden="true">
          <path d="M12 3v18M5 7h14M7 7l-3 7a3 3 0 0 0 6 0L7 7zM17 7l-3 7a3 3 0 0 0 6 0l-3-7z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="hidden xl:inline">Фири и добиви</span>
      </Link>
    </>
  );
}

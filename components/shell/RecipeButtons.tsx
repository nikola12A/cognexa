'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

/** Pages reached from this menu — „Склад" stays unlit on them. */
export const RECIPE_PATHS = ['/warehouse/recipes', '/warehouse/waste-norms'] as const;

const ITEMS = [
  { href: '/warehouse/recipes', label: 'Рецептурник', hint: 'Рецепти и съставни структури, себестойност' },
  { href: '/warehouse/waste-norms', label: 'Фири и добиви', hint: 'Норми за фира и добив: източник, статус, история' },
] as const;

/**
 * „Рецептурник ▾" beside „Заявки" — admins only (the header renders it for admins
 * alone; the pages and APIs are closed to staff by the middleware). A dropdown like
 * „Склад": opens on click/tap, closes on outside click, Escape, or navigation.
 * The header pill is narrow, so the label shows only on wide screens (xl); below
 * that only the icon, and on phones the button hides — there the „Рецепти ▾" tab
 * inside the warehouse pages reaches both pages.
 */
export default function RecipeButtons() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const root = useRef<HTMLDivElement>(null);
  const active = RECIPE_PATHS.some((p) => pathname.startsWith(p));

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div ref={root} className="relative hidden sm:block">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Рецептурник"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none sm:px-4 ${
          active || open ? 'bg-white/10 text-neutral-900 ring-1 ring-white/15' : 'text-neutral-600 hover:bg-white/5 hover:text-neutral-900'
        }`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden="true">
          <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4z" strokeLinejoin="round" />
          <path d="M5 17a3 3 0 0 1 3-3h11M9 8h6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="hidden xl:inline">Рецептурник</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true">
          <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open ? (
        <div role="menu" className="absolute top-full left-0 z-30 mt-3 w-72 overflow-hidden rounded-2xl border border-white/10 bg-surface/95 p-1.5 shadow-[0_20px_60px_-15px_rgb(0_0_0/0.9)] backdrop-blur-xl">
          <p className="eyebrow px-3 pt-2 pb-1.5">Рецептурник</p>
          {ITEMS.map((s, i) => (
            <Link
              key={s.href}
              href={s.href}
              role="menuitem"
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-white/5 ${pathname.startsWith(s.href) ? 'bg-white/5' : ''}`}
            >
              <span className="font-mono text-xs font-semibold text-accent">{String(i + 1).padStart(2, '0')}</span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-neutral-900">{s.label}</span>
                <span className="block truncate text-xs text-neutral-500">{s.hint}</span>
              </span>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { sectionsFor } from '@/components/warehouse/sections';
import { RECIPE_PATHS } from './RecipeButtons';

/**
 * The „Склад" dropdown in the header, next to the logo. Opens on click/tap, closes
 * on outside click, Escape, or navigation.
 */
export default function WarehouseMenu({ role }: { role: 'admin' | 'guest' }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const root = useRef<HTMLDivElement>(null);
  // Recipes and waste norms have their own header buttons, so they neither appear
  // here nor light up „Склад".
  const sections = sectionsFor(role).filter((s) => !s.group);
  const active = pathname.startsWith('/warehouse') && !RECIPE_PATHS.some((p) => pathname.startsWith(p));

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
    <div ref={root} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none sm:px-4 ${
          active || open ? 'bg-white/10 text-neutral-900 ring-1 ring-white/15' : 'text-neutral-600 hover:bg-white/5 hover:text-neutral-900'
        }`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden="true">
          <path d="M3 9l9-5 9 5v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9z" strokeLinejoin="round" />
          <path d="M7 20v-7h10v7M7 16h10" strokeLinejoin="round" />
        </svg>
        <span className="hidden sm:inline">Склад</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true">
          <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open ? (
        <div role="menu" className="fixed inset-x-3 top-[4.75rem] z-30 sm:absolute sm:inset-x-auto sm:top-full sm:left-0 sm:mt-3 sm:w-72 overflow-hidden rounded-2xl border border-white/10 bg-surface/95 p-1.5 shadow-[0_20px_60px_-15px_rgb(0_0_0/0.9)] backdrop-blur-xl">
          <p className="eyebrow px-3 pt-2 pb-1.5">Склад</p>
          {sections.map((s, i) => (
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

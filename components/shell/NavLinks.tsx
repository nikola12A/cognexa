'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import type { Role } from '@/lib/auth/roles';

/**
 * The header nav as a segmented pill control. A client component only because the
 * active-page highlight needs the current path; the links themselves are static.
 */
type NavIcon = keyof typeof NAV_ICONS;
type NavItem = { readonly href: string; readonly label: string; readonly icon: NavIcon };

const ICON = 'h-4 w-4 shrink-0';

// Keyed by name, not passed as elements: the header is a server component and a
// client module's non-default exports are not importable values there.
const NAV_ICONS = {
  chat: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={ICON} aria-hidden="true">
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" strokeLinejoin="round" />
    </svg>
  ),
  documents: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={ICON} aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z" strokeLinejoin="round" />
      <path d="M14 3v5h5M9 13h6M9 17h4" strokeLinecap="round" />
    </svg>
  ),
  clients: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={ICON} aria-hidden="true">
      <path d="M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1" strokeLinecap="round" />
      <circle cx="9.5" cy="8" r="3.5" />
      <path d="M21 20v-1a4 4 0 0 0-3-3.9M15.5 4.6a3.5 3.5 0 0 1 0 6.8" strokeLinecap="round" />
    </svg>
  ),
  logout: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={ICON} aria-hidden="true">
      <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" strokeLinecap="round" />
      <path d="M10 16l-4-4 4-4M6 12h10" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  search: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={ICON} aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
    </svg>
  ),
};

export default function NavLinks({ items, role }: { items: readonly NavItem[]; role: Role }) {
  const pathname = usePathname();
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      // A full navigation, so no client cache of an admin-only page survives.
      window.location.href = '/login';
    }
  }

  return (
    <nav className="flex items-center gap-1">
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-sm font-semibold sm:px-4 transition-all focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none ${
              active
                ? 'bg-accent text-white shadow-[0_8px_24px_-8px_rgb(124_92_255/0.9),inset_0_1px_0_rgb(255_255_255/0.25)]'
                : 'text-neutral-600 hover:bg-white/5 hover:text-neutral-900'
            }`}
          >
            {NAV_ICONS[item.icon]}
            <span className="hidden sm:inline">{item.label}</span>
          </Link>
        );
      })}
      {role === 'guest' ? (
        <span className="ml-1 hidden rounded-full bg-amber-50 px-2.5 py-1 font-mono text-[10px] font-semibold tracking-widest text-amber-800 uppercase ring-1 ring-amber-800/30 sm:inline">
          Гост
        </span>
      ) : null}
      <button
        type="button"
        onClick={signOut}
        disabled={signingOut}
        aria-label="Изход"
        title="Изход"
        className="ml-1 inline-flex h-9 w-9 items-center justify-center rounded-full text-neutral-500 transition-colors hover:bg-white/5 hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:opacity-50"
      >
        {NAV_ICONS.logout}
      </button>
    </nav>
  );
}

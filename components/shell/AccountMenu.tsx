'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

export type AccountMenuProps = { name: string; tenantName: string; role: 'admin' | 'guest'; owner: boolean };

/**
 * Who is signed in, to which firm — and the account pages: „Екип" for admins (their
 * firm's people and access codes), „Платформа" for the platform owner (firms), and
 * sign-out. One round button keeps the header from growing on a phone.
 */
export default function AccountMenu({ name, tenantName, role, owner }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const pathname = usePathname();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  async function signOut() {
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      // A full navigation, so no client cache of another person's pages survives.
      window.location.href = '/login';
    }
  }

  const initial = (name.trim()[0] ?? '?').toUpperCase();
  const roleLabel = owner ? 'Собственик' : role === 'admin' ? 'Администратор' : 'Служител';
  const item = 'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-neutral-800 transition-colors hover:bg-white/5';

  return (
    <div ref={root} className="relative ml-1">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Профил: ${name}`}
        onClick={() => setOpen((v) => !v)}
        className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-accent to-[#22c55e] text-sm font-bold text-white ring-1 ring-white/20 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
      >
        {initial}
      </button>
      {open ? (
        <div role="menu" className="fixed inset-x-3 top-[4.75rem] z-30 overflow-hidden rounded-2xl border border-white/10 bg-surface/95 p-1.5 shadow-[0_20px_60px_-15px_rgb(0_0_0/0.9)] backdrop-blur-xl sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-3 sm:w-72">
          <div className="px-3 pt-2 pb-3">
            <p className="truncate font-semibold text-neutral-900">{name}</p>
            <p className="truncate text-xs text-neutral-500">{tenantName}</p>
            <span className="mt-2 inline-block rounded-full bg-white/5 px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-widest text-neutral-600 uppercase ring-1 ring-white/10">{roleLabel}</span>
          </div>
          <div className="border-t border-white/[0.06] pt-1.5">
            {role === 'admin' ? (
              <Link href="/ekip" role="menuitem" className={item}>
                <span aria-hidden="true">👥</span> Екип и кодове за достъп
              </Link>
            ) : null}
            {role === 'admin' ? (
              <Link href="/abonament" role="menuitem" className={item}>
                <span aria-hidden="true">💳</span> Абонамент и лимити
              </Link>
            ) : null}
            {owner ? (
              <Link href="/platforma" role="menuitem" className={item}>
                <span aria-hidden="true">🏢</span> Платформа — фирми
              </Link>
            ) : null}
            <button type="button" role="menuitem" onClick={signOut} disabled={signingOut} className={`${item} w-full text-left disabled:opacity-50`}>
              <span aria-hidden="true">↩</span> {signingOut ? 'Излизане…' : 'Изход'}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

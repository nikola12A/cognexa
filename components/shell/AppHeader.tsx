import Link from 'next/link';
import Logo from './Logo';
import NavLinks from './NavLinks';
// Direct from the copy module, not the `@/lib/rag` barrel: the barrel re-exports
// `server-only` code and this header is imported by the layout every client page
// renders under. Every nav label is a `MESSAGES` key, never an inline string.
import { MESSAGES } from '@/lib/rag/messages';

/**
 * The signed-in shell's header, extracted from app/(dashboard)/layout.tsx so the
 * layout itself can become a `flex h-[100dvh] flex-col` container. /chat needs a
 * bottom-pinned composer, which cannot live inside a centred, padded, height-
 * unconstrained <main>. Extracting rather than duplicating keeps the nav in ONE
 * file — the documented fallback (a sibling route group with its own header and a
 * magic h-[calc(100dvh-Npx)]) requires keeping two navs in sync and breaks the
 * moment this header's padding changes.
 *
 * A server component; only the nav pills (NavLinks) hydrate, for the active state.
 */
export default function AppHeader({ className }: { className?: string }) {
  // „Чат" is first because /chat is the landing screen (D-18). „Клиенти" (Phase 6,
  // D-02) sits beside „Документи" because those two are the management screens.
  // The header's height must stay fixed: /chat's dvh-sized layout depends on it.
  return (
    <header
      className={`relative z-20 border-b border-neutral-900/5 bg-white/70 backdrop-blur-xl ${className ?? ''}`}
    >
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/chat" aria-label="Cognexa — чат" className="rounded-lg focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none">
          <Logo />
        </Link>
        <NavLinks
          items={[
            { href: '/chat', label: 'Чат', icon: 'chat' },
            { href: '/documents', label: 'Документи', icon: 'documents' },
            { href: '/clients', label: MESSAGES.clientsNavLink, icon: 'clients' },
            { href: '/search', label: 'Търсене', icon: 'search' },
          ]}
        />
      </div>
    </header>
  );
}

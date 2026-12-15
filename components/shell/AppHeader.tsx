import Link from 'next/link';
import Logo from './Logo';
import NavLinks from './NavLinks';
import WarehouseMenu from './WarehouseMenu';
import RequestsButton from './RequestsButton';
import RecipeButtons from './RecipeButtons';
import InboxButton from './InboxButton';
// Direct from the copy module, not the `@/lib/rag` barrel: the barrel re-exports
// `server-only` code and this header is imported by the layout every client page
// renders under. Every nav label is a `MESSAGES` key, never an inline string.
import { MESSAGES } from '@/lib/rag/messages';
import { currentIdentity } from '@/lib/auth/session';

/**
 * The signed-in shell's header, extracted from app/(dashboard)/layout.tsx so the
 * layout itself can become a `flex h-[100dvh] flex-col` container. /chat needs a
 * bottom-pinned composer, which cannot live inside a centred, padded, height-
 * unconstrained <main>. Extracting rather than duplicating keeps the nav in ONE
 * file — the documented fallback (a sibling route group with its own header and a
 * magic h-[calc(100dvh-Npx)]) requires keeping two navs in sync and breaks the
 * moment this header's padding changes.
 *
 * A server component; only the nav pills (NavLinks) hydrate, for the active state
 * and the sign-out button. The role comes from the middleware-verified header.
 */
export default async function AppHeader({ className }: { className?: string }) {
  const me = await currentIdentity();
  const role = me?.role ?? 'guest';
  // „Чат" is first because /chat is the landing screen (D-18). „Клиенти" (Phase 6,
  // D-02) sits beside „Документи" because those two are the management screens.
  // The header's height must stay fixed: /chat's dvh-sized layout depends on it.
  return (
    <header className={`relative z-20 px-3 pt-3 sm:px-6 sm:pt-4 ${className ?? ''}`}>
      {/* A floating glass pill rather than a full-width bar. Fixed height: /chat's
          dvh-sized layout depends on the header never changing size. */}
      <div className="mx-auto flex h-14 max-w-5xl xl:max-w-6xl items-center justify-between gap-3 rounded-full border border-white/10 bg-surface/70 py-2 pr-2 pl-4 shadow-[0_10px_40px_-12px_rgb(0_0_0/0.8),inset_0_1px_0_rgb(255_255_255/0.06)] backdrop-blur-xl sm:pl-5">
        <div className="flex min-w-0 items-center gap-1 sm:gap-2">
          <Link href="/chat" aria-label="Cognexa — чат" className="rounded-lg focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none">
            <Logo compact />
          </Link>
          {/* Warehouse module. Guests get it read-only (middleware + readOnly store flag). */}
          <WarehouseMenu role={role} />
          {/* Purchase requests waiting for a decision — the admin's inbox. */}
          {role === 'admin' ? <RequestsButton /> : null}
          {/* Module 2 — recipes and waste norms, its own dropdown rather than „Склад" entries. */}
          {role === 'admin' ? <RecipeButtons /> : null}
          {/* Automation stage 1 — „Входяща кутия“: one door for photos, PDFs, files and text. All sizes. */}
          {role === 'admin' ? <InboxButton /> : null}
        </div>
        {/* Guests see only what they can open; the middleware enforces the same
            rule, so hiding links here is presentation, not protection. */}
        <NavLinks
          account={{ name: me?.name ?? '', tenantName: me?.tenantName ?? '', role, owner: me?.owner ?? false }}
          items={[
            { href: '/chat', label: 'Чат', icon: 'chat' },
            ...(role === 'admin'
              ? ([
                  { href: '/documents', label: 'Документи', icon: 'documents' },
                  { href: '/clients', label: MESSAGES.clientsNavLink, icon: 'clients' },
                ] as const)
              : []),
            { href: '/search', label: 'Търсене', icon: 'search' },
          ]}
        />
      </div>
    </header>
  );
}

import Link from 'next/link';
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
 * A SERVER component on purpose: it renders four static links and holds no state,
 * so there is nothing to hydrate.
 */
export default function AppHeader({ className }: { className?: string }) {
  return (
    <header className={`border-b border-neutral-200 bg-white ${className ?? ''}`}>
      <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
        <span className="text-base font-semibold tracking-tight">Cognexa</span>
        {/* /chat and /search are standalone routes, so each needs a way in that is
            not a document row. All four links sit behind the same middleware gate.
            „Чат" is first because /chat is the landing screen (D-18). „Клиенти"
            (Phase 6, D-02) sits beside „Документи" because those two are the
            management screens, and it carries the same geometry as its neighbours —
            there is no active-link treatment in this header to match, so none is
            invented for it. Nothing about the header's height, padding or gutter
            changes: a height change here ripples straight into /chat's dvh-sized
            layout, which is the class of bug the single-header decision avoids. */}
        <nav className="flex items-center gap-4">
          <Link href="/chat" className="text-xs text-neutral-600 hover:underline">
            Чат
          </Link>
          <Link href="/documents" className="text-xs text-neutral-600 hover:underline">
            Документи
          </Link>
          <Link href="/clients" className="text-xs text-neutral-600 hover:underline">
            {MESSAGES.clientsNavLink}
          </Link>
          <Link href="/search" className="text-xs text-neutral-600 hover:underline">
            Търсене
          </Link>
        </nav>
      </div>
    </header>
  );
}

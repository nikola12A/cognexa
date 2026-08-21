import Link from 'next/link';

/**
 * The signed-in shell's header, extracted from app/(dashboard)/layout.tsx so the
 * layout itself can become a `flex h-[100dvh] flex-col` container. /chat needs a
 * bottom-pinned composer, which cannot live inside a centred, padded, height-
 * unconstrained <main>. Extracting rather than duplicating keeps the nav in ONE
 * file — the documented fallback (a sibling route group with its own header and a
 * magic h-[calc(100dvh-Npx)]) requires keeping two navs in sync and breaks the
 * moment this header's padding changes.
 *
 * A SERVER component on purpose: it renders three static links and holds no state,
 * so there is nothing to hydrate.
 */
export default function AppHeader({ className }: { className?: string }) {
  return (
    <header className={`border-b border-neutral-200 bg-white ${className ?? ''}`}>
      <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
        <span className="text-base font-semibold tracking-tight">Cognexa</span>
        {/* /chat and /search are standalone routes, so each needs a way in that is
            not a document row. All three links sit behind the same middleware gate.
            „Чат" is first because /chat becomes the landing screen (D-18); the route
            itself arrives later in this phase, so this link 404s until then. */}
        <nav className="flex items-center gap-4">
          <Link href="/chat" className="text-xs text-neutral-600 hover:underline">
            Чат
          </Link>
          <Link href="/documents" className="text-xs text-neutral-600 hover:underline">
            Документи
          </Link>
          <Link href="/search" className="text-xs text-neutral-600 hover:underline">
            Търсене
          </Link>
        </nav>
      </div>
    </header>
  );
}

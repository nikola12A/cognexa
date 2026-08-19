/**
 * The signed-in shell. A route group, so `(dashboard)` adds no path segment —
 * `/documents` stays `/documents`.
 *
 * No auth check here: `middleware.ts` gates every page and API route before
 * routing happens (FOUND-06), so a layout-level check would be a second,
 * drift-prone copy of the same rule.
 */
import Link from 'next/link';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-neutral-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <span className="text-base font-semibold tracking-tight">Cognexa</span>
          {/* /search is a standalone route, so it needs a way in that is not a
              document row. Both links sit behind the same middleware gate. */}
          <nav className="flex items-center gap-4">
            <Link href="/documents" className="text-xs text-neutral-600 hover:underline">
              Документи
            </Link>
            <Link href="/search" className="text-xs text-neutral-600 hover:underline">
              Търсене
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-6 py-8">{children}</main>
    </div>
  );
}

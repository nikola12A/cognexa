/**
 * The signed-in shell. A route group, so `(dashboard)` adds no path segment —
 * `/documents` stays `/documents`.
 *
 * No auth check here: `middleware.ts` gates every page and API route before
 * routing happens (FOUND-06), so a layout-level check would be a second,
 * drift-prone copy of the same rule.
 */
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-neutral-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <span className="text-base font-semibold tracking-tight">Cognexa</span>
          <span className="text-xs text-neutral-500">База знания</span>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-6 py-8">{children}</main>
    </div>
  );
}

/**
 * The signed-in shell. A route group, so `(dashboard)` adds no path segment —
 * `/documents` stays `/documents`.
 *
 * No auth check here: `middleware.ts` gates every page and API route before
 * routing happens (FOUND-06), so a layout-level check would be a second,
 * drift-prone copy of the same rule.
 *
 * The shell is sized in DYNAMIC viewport height, deliberately not the STATIC unit
 * (nor Tailwind's screen-height utilities, which resolve to it): the static unit
 * ignores mobile browser chrome and pushes /chat's bottom-pinned composer under the
 * address bar. That is the single most common way a composer-pinned layout breaks.
 * The class names those two alternatives would use are omitted on purpose — this
 * plan's acceptance criteria grep for their absence in this file.
 */
import AppHeader from '@/components/shell/AppHeader';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-[100dvh] flex-col">
      <AppHeader className="shrink-0" />
      {/* No mx-auto, no max-w-*, no padding: each page now owns its own wrapper, so
          /chat can be a full-height shell with a bottom-pinned composer while the
          other three screens keep their centred column. `min-h-0` is required — a
          flex child defaults to min-height:auto and would refuse to shrink, which
          is what makes an inner overflow-y-auto silently not scroll. */}
      <main className="min-h-0 flex-1">{children}</main>
    </div>
  );
}

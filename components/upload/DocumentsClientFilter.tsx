'use client';

import { useRouter } from 'next/navigation';

/**
 * SCOPE-09. The navigation mechanism for `/documents`'s client filter, and NOTHING else.
 *
 * Every decision worth reading — the option order, the copy, which clients appear and
 * which are suffixed — lives in `app/(dashboard)/documents/page.tsx`, which is where a
 * reader will look for it. This file exists only because a `<select>` that navigates on
 * `change` needs an event handler, and the page is a server component that renders the
 * list. It holds no copy and makes no policy.
 *
 * Navigating (rather than filtering client-side) is what makes the filter survive a
 * reload and a `router.refresh()`, and it keeps the server the only thing that decides
 * which documents a response contains.
 */
export default function DocumentsClientFilter({
  id,
  value,
  options,
}: {
  id: string;
  /** The empty string is the unfiltered default — see the page's option list. */
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
}) {
  const router = useRouter();

  return (
    <select
      id={id}
      value={value}
      onChange={(e) => {
        const next = e.target.value;
        router.push(next ? `/documents?client=${encodeURIComponent(next)}` : '/documents');
      }}
      className="mt-1 block rounded-lg border border-neutral-300 px-2 py-1 text-xs text-neutral-900 outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

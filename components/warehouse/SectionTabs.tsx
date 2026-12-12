'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { SECTION_GROUPS, sectionsFor, type SectionGroup, WAREHOUSE_SECTIONS } from './sections';

type Section = (typeof WAREHOUSE_SECTIONS)[number];
type Item = { type: 'link'; section: Section } | { type: 'group'; group: SectionGroup; sections: Section[] };

const TAB = 'rounded-full px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors sm:px-4 sm:py-2';
const tone = (active: boolean) =>
  active ? 'bg-white/10 text-neutral-900 ring-1 ring-white/15' : 'text-neutral-500 hover:bg-white/5 hover:text-neutral-900';

/** Consecutive entries of one group collapse into a single dropdown item. */
function itemsFor(role: 'admin' | 'guest'): Item[] {
  const out: Item[] = [];
  for (const s of sectionsFor(role)) {
    const last = out[out.length - 1];
    if (s.group && last?.type === 'group' && last.group === s.group) last.sections.push(s);
    else if (s.group) out.push({ type: 'group', group: s.group, sections: [s] });
    else out.push({ type: 'link', section: s });
  }
  return out;
}

function GroupMenu({ group, sections, pathname }: { group: SectionGroup; sections: Section[]; pathname: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = sections.some((s) => pathname.startsWith(s.href));

  // Close on route change.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`${TAB} ${tone(active)}`}
      >
        {SECTION_GROUPS[group].label} <span aria-hidden="true">▾</span>
      </button>
      {open ? (
        <div className="surface absolute left-0 z-20 mt-1 w-64 max-w-[80vw] p-1.5 shadow-lg">
          {sections.map((s) => {
            const on = pathname.startsWith(s.href);
            return (
              <Link
                key={s.href}
                href={s.href}
                onClick={() => setOpen(false)}
                aria-current={on ? 'page' : undefined}
                className={`block rounded-lg px-3 py-2 ${on ? 'bg-white/10' : 'hover:bg-white/5'}`}
              >
                <span className="block text-sm font-semibold text-neutral-900">{s.label}</span>
                <span className="block text-xs text-neutral-500">{s.hint}</span>
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/** Tabs across the warehouse module. They wrap (no horizontal scrollbar); Module-2 pages sit under one „Рецепти ▾“. */
export default function SectionTabs({ role }: { role: 'admin' | 'guest' }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-wrap gap-1 pb-1">
      {itemsFor(role).map((it) => (it.type === 'group' ? (
        <GroupMenu key={it.group} group={it.group} sections={it.sections} pathname={pathname} />
      ) : (
        <Link
          key={it.section.href}
          href={it.section.href}
          aria-current={pathname.startsWith(it.section.href) ? 'page' : undefined}
          className={`${TAB} ${tone(pathname.startsWith(it.section.href))}`}
        >
          {it.section.label}
        </Link>
      )))}
    </nav>
  );
}

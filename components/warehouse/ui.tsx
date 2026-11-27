import Link from 'next/link';
import type { ReactNode } from 'react';

/** Small presentational pieces shared by the warehouse-module screens. */

export function PageHeader({
  eyebrow,
  title,
  description,
  action,
  back,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  action?: ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back ? (
          <Link href={back.href} className="mb-4 inline-flex items-center gap-1 text-sm text-neutral-500 hover:text-neutral-900">
            <span aria-hidden="true">←</span> {back.label}
          </Link>
        ) : null}
        <p className="eyebrow mb-3">
          <span className="text-accent">◆</span> {eyebrow}
        </p>
        <h1 className="text-2xl font-bold tracking-tight break-words text-neutral-900 sm:text-3xl">{title}</h1>
        {description ? <p className="mt-2 max-w-2xl text-sm text-neutral-500">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="surface p-5 sm:p-6">
      <h2 className="eyebrow mb-4">{title}</h2>
      {children}
    </section>
  );
}

export function FieldGrid({ children }: { children: ReactNode }) {
  return <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">{children}</dl>;
}

export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2' : ''}>
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="mt-0.5 text-sm break-words text-neutral-900">{children || <span className="text-neutral-400">—</span>}</dd>
    </div>
  );
}

const TONES = {
  green: 'bg-green-100 text-green-700 ring-green-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
  violet: 'bg-indigo-50 text-neutral-800 ring-indigo-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-800/30',
  neutral: 'bg-neutral-100 text-neutral-700 ring-neutral-300',
} as const;

export function Badge({ tone = 'neutral', children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${TONES[tone]}`}>
      {children}
    </span>
  );
}

export function PrimaryLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm whitespace-nowrap">
      <span aria-hidden="true" className="text-base leading-none">+</span>
      {children}
    </Link>
  );
}

/* ---------- form controls ---------- */

export function Label({ htmlFor, children, required }: { htmlFor: string; children: ReactNode; required?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-medium text-neutral-600">
      {children}
      {required ? <span className="text-accent"> *</span> : null}
    </label>
  );
}

export const INPUT = 'field w-full px-3.5 py-2.5 text-base sm:text-sm';

/** Icon for how an invoice entered the system. */
export function SourceIcon({ source, className = 'h-5 w-5' }: { source: string; className?: string }) {
  const p = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, className, 'aria-hidden': true } as const;
  if (source === 'Снимка')
    return (
      <svg {...p}>
        <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" strokeLinejoin="round" />
        <circle cx="12" cy="13" r="3.5" />
      </svg>
    );
  if (source === 'Качен файл')
    return (
      <svg {...p}>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z" strokeLinejoin="round" />
        <path d="M14 3v5h5M12 18v-6M9 15l3-3 3 3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  return (
    <svg {...p}>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10" strokeLinecap="round" />
    </svg>
  );
}

/* ---------- stock & expiry ---------- */

export function ExpiryBadge({ expiryDate, days, state }: { expiryDate: string; days: number; state: 'expired' | 'week' | 'month' | 'ok' | 'none' }) {
  if (state === 'none' || !expiryDate) return <Badge>Без срок</Badge>;
  const date = new Date(expiryDate).toLocaleDateString('bg-BG');
  if (state === 'expired') return <Badge tone="red">Изтекъл · {date}</Badge>;
  if (state === 'week') return <Badge tone="amber">{days === 0 ? 'Изтича днес' : `Изтича след ${days} ${days === 1 ? 'ден' : 'дни'}`}</Badge>;
  if (state === 'month') return <Badge tone="violet">{date} · {days} дни</Badge>;
  return <Badge>{date}</Badge>;
}

export function StockLevelBadge({ level }: { level: 'negative' | 'out' | 'low' | 'ok' }) {
  if (level === 'negative') return <Badge tone="red">Отрицателна наличност</Badge>;
  if (level === 'out') return <Badge tone="red">Изчерпан</Badge>;
  if (level === 'low') return <Badge tone="amber">Под минимума</Badge>;
  return <Badge tone="green">Наличен</Badge>;
}

/** How a batch is shown: its number, or „без партида" for the unbatched pool. */
export function batchLabel(batch: string): string {
  return batch ? `партида ${batch}` : 'без партида';
}

/** The one „Редактирай" control, so corrections look the same on every screen. */
export function EditButton({ onClick, label = 'Редактирай' }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-accent ring-1 ring-accent/40 transition-colors hover:bg-accent/10"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3.5 w-3.5" aria-hidden="true">
        <path d="M4 20h4L19 9l-4-4L4 16v4z" strokeLinejoin="round" />
        <path d="M13.5 6.5l4 4" />
      </svg>
      {label}
    </button>
  );
}

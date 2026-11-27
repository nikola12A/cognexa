'use client';

import { useEffect, useState } from 'react';
import { PLANS, type Plan, type PlanStatus } from '@/lib/billing/plans';

/**
 * Абонамент — an admin's view of their firm's plan: trial or paid, days left, and this
 * month's AI usage against the limits. Online payment is not wired yet; until then a
 * plan is changed by the platform owner.
 */

type Summary = { status: PlanStatus; period: string; chat: number; extract: number; users: number; trialEndsAt: string; paidUntil: string | null };

function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const tone = limit && used >= limit ? 'bg-[#f87171]' : pct >= 80 ? 'bg-[#fbbf24]' : 'bg-accent';
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-neutral-700">{label}</span>
        <span className="font-semibold text-neutral-900">{used}{limit === null ? '' : ` / ${limit}`}</span>
      </div>
      {limit === null ? <p className="mt-1 text-xs text-neutral-500">без ограничение</p> : (
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/[0.06]" role="meter" aria-valuenow={used} aria-valuemin={0} aria-valuemax={limit} aria-label={label}>
          <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

const date = (iso: string) => new Date(iso).toLocaleDateString('bg-BG');

export default function BillingPage() {
  const [s, setS] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch('/api/billing', { cache: 'no-store' })
      .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d?.error ?? 'Грешка.'); setS(d); })
      .catch((e: Error) => setError(e.message));
  }, []);

  const plan = s?.status.plan;
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <div>
          <p className="eyebrow">Профил / Абонамент</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-neutral-900">Абонамент и лимити</h1>
        </div>
        {error ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p> : null}
        {!s || !plan ? (!error ? <p className="text-sm text-neutral-500">Зареждане…</p> : null) : (
          <>
            <section className={`surface space-y-4 p-5 sm:p-6 ${s.status.active ? '' : 'ring-1 ring-red-200'}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-neutral-500">Текущ план</p>
                  <p className="font-display text-2xl font-bold text-neutral-900">{plan.label}</p>
                </div>
                {s.status.active ? (
                  <span className="rounded-full bg-[#22c55e]/10 px-3 py-1 text-xs font-semibold text-[#4ade80] ring-1 ring-[#22c55e]/30">Активен</span>
                ) : (
                  <span className="rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 ring-1 ring-red-200">Неактивен</span>
                )}
              </div>
              {plan.id === 'trial' ? (
                <p className="text-sm text-neutral-600">
                  {s.status.active ? <>Пробният период е до <strong className="text-neutral-900">{date(s.trialEndsAt)}</strong> — остават <strong className="text-neutral-900">{s.status.daysLeft} дни</strong>.</> : s.status.reason}
                </p>
              ) : plan.id !== 'internal' ? (
                <p className="text-sm text-neutral-600">
                  {s.status.active ? <>Платен до <strong className="text-neutral-900">{s.paidUntil ? date(s.paidUntil) : '—'}</strong>.</> : s.status.reason}
                </p>
              ) : null}
              <div className="grid gap-4 border-t border-white/[0.06] pt-4">
                <p className="text-xs text-neutral-500">Използвано този месец ({s.period})</p>
                <Meter label="AI въпроси в чата" used={s.chat} limit={plan.chat} />
                <Meter label="Разчетени фактури" used={s.extract} limit={plan.extract} />
                <Meter label="Активни хора" used={s.users} limit={plan.users} />
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="font-display text-lg font-semibold text-neutral-900">Планове</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                {([PLANS.start, PLANS.pro, PLANS.max] as Plan[]).map((p) => (
                  <div key={p.id} className={`surface space-y-2 p-5 ${plan.id === p.id ? 'ring-1 ring-accent' : ''} ${p.id === 'max' ? 'bg-[linear-gradient(160deg,rgb(124_92_255/0.18),transparent_60%)]' : ''}`}>
                    <p className="flex items-center gap-2 font-semibold text-neutral-900">{p.label}{p.id === 'max' ? <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-accent uppercase ring-1 ring-accent/30">за големи фирми</span> : null}</p>
                    <p className="font-display text-2xl font-bold text-neutral-900">{p.priceEur} € <span className="text-sm font-normal text-neutral-500">/ месец без ДДС</span></p>
                    <ul className="space-y-1 text-sm text-neutral-600">
                      <li>• {p.chat} AI въпроса на месец</li>
                      <li>• {p.extract} разчетени фактури на месец</li>
                      <li>• до {p.users} души</li>
                      <li>• документи, склад и заявки без ограничение</li>
                    </ul>
                  </div>
                ))}
              </div>
              <p className="rounded-xl bg-white/[0.03] px-4 py-3 text-sm text-neutral-600 ring-1 ring-white/[0.06]">
                Онлайн плащането предстои. Дотогава за избор или смяна на план се свържете с екипа на Cognexa.
              </p>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

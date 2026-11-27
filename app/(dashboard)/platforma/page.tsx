'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import CodeReveal from '@/components/accounts/CodeReveal';
import { INPUT, Label } from '@/components/warehouse/ui';
import { PLANS, planStatus, type PlanId } from '@/lib/billing/plans';

/**
 * Платформа — the platform owner's console. Every firm on Cognexa, and a new one:
 * its own documents, warehouse and people, starting empty, with a first admin whose
 * code is shown once. Firms never see each other.
 */

type FirmAdmin = { id: string; name: string; codeHint: string; lastLoginAt: string | null };
type Firm = {
  id: string; name: string; createdAt: string; active: boolean; source: 'owner' | 'self' | 'system';
  businessType: string; contactName: string; contactEmail: string; contactPhone: string; people: number; admins: FirmAdmin[];
  plan: PlanId; trialEndsAt: string; paidUntil: string | null; chatUsed: number; extractUsed: number;
};

export default function PlatformPage() {
  const [firms, setFirms] = useState<Firm[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [firmName, setFirmName] = useState('');
  const [adminName, setAdminName] = useState('');
  const [busy, setBusy] = useState(false);
  const [reveal, setReveal] = useState<{ who: string; code: string } | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [own, setOwn] = useState('');

  async function act(f: Firm, body: Record<string, string | number>, confirmText: string, who?: string) {
    if (acting || (confirmText && !window.confirm(confirmText))) return;
    setActing(f.id);
    setError(null);
    try {
      const res = await fetch(`/api/platform/firms/${f.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.error ?? 'Неуспешна промяна.');
      if (d?.code) setReveal({ who: `${who ?? d.name} — администратор на „${f.name}"`, code: d.code });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setActing(null);
    }
  }

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/platform/firms', { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok) throw new Error(d?.error ?? 'Грешка при зареждане.');
      setFirms(d.firms);
      setOwn(d.ownTenantId ?? '');
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!firmName.trim() || !adminName.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/platform/firms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ firmName: firmName.trim(), adminName: adminName.trim() }) });
      const d = await res.json();
      if (!res.ok) throw new Error(d?.error ?? 'Неуспешно създаване.');
      setReveal({ who: `${adminName.trim()} — администратор на „${firmName.trim()}"`, code: d.code });
      setFirmName('');
      setAdminName('');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <div>
          <p className="eyebrow">Платформа / Фирми</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-neutral-900">Фирми в Cognexa</h1>
          <p className="mt-2 text-sm text-neutral-600">
            Всяка фирма — ресторант, аптека, магазин — има свои документи, склад, заявки и хора и не вижда нищо от другите. Фирмите се регистрират сами на /registracia или ги създавате тук; администраторът сам добавя служителите си.
          </p>
        </div>

        {reveal ? <CodeReveal who={reveal.who} code={reveal.code} onClose={() => setReveal(null)} /> : null}

        <form onSubmit={create} className="surface grid gap-3 p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end sm:p-6" noValidate>
          <div>
            <Label htmlFor="f-name" required>Име на фирмата</Label>
            <input id="f-name" className={INPUT} value={firmName} onChange={(e) => setFirmName(e.target.value)} maxLength={120} placeholder="напр. Ресторант „Морско“" />
          </div>
          <div>
            <Label htmlFor="f-admin" required>Администратор</Label>
            <input id="f-admin" className={INPUT} value={adminName} onChange={(e) => setAdminName(e.target.value)} maxLength={80} placeholder="напр. Георги Иванов" />
          </div>
          <button type="submit" disabled={busy || !firmName.trim() || !adminName.trim()} className="btn-primary px-5 py-2.5 text-sm disabled:opacity-50">
            {busy ? 'Създаване…' : '+ Създай фирма'}
          </button>
        </form>

        {error ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p> : null}

        <ul className="surface divide-y divide-white/[0.06] overflow-hidden">
          {firms === null ? <li className="px-5 py-6 text-sm text-neutral-500">Зареждане…</li> : null}
          {(firms ?? []).map((f) => (
            <li key={f.id} className={`space-y-2 px-5 py-4 sm:px-6 ${f.active ? '' : 'opacity-60'}`}>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-neutral-900">{f.name}</p>
                {f.source === 'self' ? <span className="rounded-full bg-[#22c55e]/10 px-2 py-0.5 text-[11px] font-semibold text-[#4ade80] ring-1 ring-[#22c55e]/30">саморегистрация</span> : null}
                {f.businessType ? <span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-neutral-600 ring-1 ring-white/10">{f.businessType}</span> : null}
                {f.active ? null : <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 ring-1 ring-red-200">спряна</span>}
              </div>
              <p className="text-xs text-neutral-500">
                {f.people} {f.people === 1 ? 'човек' : 'души'} · създадена {new Date(f.createdAt).toLocaleDateString('bg-BG')}
                {f.contactEmail || f.contactPhone ? <> · контакт: {[f.contactName, f.contactPhone, f.contactEmail].filter(Boolean).join(', ')}</> : null}
              </p>
              <FirmPlan f={f} busy={acting === f.id} onAct={(body, confirmText) => act(f, body, confirmText)} />
              <div className="flex flex-wrap items-center gap-2">
                {f.admins.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    disabled={acting === f.id}
                    onClick={() => act(f, { action: 'reset-admin', userId: a.id }, `Нов код за ${a.name}? Старият спира да работи веднага.`, a.name)}
                    className="rounded-full px-3 py-1 text-xs font-semibold text-accent ring-1 ring-accent/40 hover:bg-accent/10 disabled:opacity-50"
                  >
                    Нов код: {a.name}
                  </button>
                ))}
                {f.id === own ? null : f.active ? (
                  <button type="button" disabled={acting === f.id} onClick={() => act(f, { action: 'deactivate' }, `Да спра ли „${f.name}“? Всички хора от фирмата ще бъдат изписани и няма да могат да влизат.`)} className="rounded-full px-3 py-1 text-xs font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-50 disabled:opacity-50">Спри фирмата</button>
                ) : (
                  <button type="button" disabled={acting === f.id} onClick={() => act(f, { action: 'activate' }, `Да възстановя ли „${f.name}“?`)} className="rounded-full px-3 py-1 text-xs font-semibold text-neutral-700 ring-1 ring-white/10 hover:text-neutral-900 disabled:opacity-50">Възстанови фирмата</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** The owner's plan controls for one firm: status, this month's usage, and the manual levers until online payment exists. */
function FirmPlan({ f, busy, onAct }: { f: Firm; busy: boolean; onAct: (body: Record<string, string | number>, confirmText: string) => void }) {
  const st = planStatus({ plan: f.plan, trialEndsAt: f.trialEndsAt, paidUntil: f.paidUntil });
  const p = PLANS[f.plan];
  const btn = 'rounded-full px-3 py-1 text-xs font-semibold text-neutral-700 ring-1 ring-white/10 hover:text-neutral-900 disabled:opacity-50';
  return (
    <div className="space-y-2 rounded-xl bg-white/[0.03] px-3 py-2.5 ring-1 ring-white/[0.06]">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-neutral-900">{p.label}</span>
        <span className={st.active ? 'text-[#4ade80]' : 'text-red-700'}>{st.active ? 'активен' : 'неактивен'}</span>
        {f.plan === 'trial' ? <span className="text-neutral-500">до {new Date(f.trialEndsAt).toLocaleDateString('bg-BG')}{st.active ? ` (${st.daysLeft} дни)` : ''}</span> : null}
        {f.plan === 'start' || f.plan === 'pro' || f.plan === 'max' ? <span className="text-neutral-500">платен до {f.paidUntil ? new Date(f.paidUntil).toLocaleDateString('bg-BG') : '—'}</span> : null}
        <span className="text-neutral-500">· AI {f.chatUsed}{p.chat === null ? '' : `/${p.chat}`} · фактури {f.extractUsed}{p.extract === null ? '' : `/${p.extract}`}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="План" disabled={busy} value={f.plan} onChange={(e) => onAct({ action: 'set-plan', plan: e.target.value }, `Смяна на плана на „${f.name}“ на „${PLANS[e.target.value as PlanId].label}“?`)} className="rounded-full bg-transparent px-3 py-1 text-xs text-neutral-800 ring-1 ring-white/10">
          {(Object.keys(PLANS) as PlanId[]).map((id) => <option key={id} value={id}>{PLANS[id].label}</option>)}
        </select>
        {f.plan === 'trial' ? <button type="button" disabled={busy} onClick={() => onAct({ action: 'extend-trial', days: 14 }, '')} className={btn}>+14 дни пробен</button> : null}
        {f.plan === 'start' || f.plan === 'pro' || f.plan === 'max' ? <button type="button" disabled={busy} onClick={() => onAct({ action: 'mark-paid', months: 1 }, `Отбелязваш ли 1 платен месец за „${f.name}“?`)} className={btn}>+1 месец платен</button> : null}
      </div>
    </div>
  );
}

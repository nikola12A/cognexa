'use client';

import { useState, type FormEvent } from 'react';
import Logo from '@/components/shell/Logo';
import { BUSINESS_TYPES } from '@/lib/auth/business';

/**
 * Self-registration: a business creates its own Cognexa. It gets an empty firm of its
 * own and an admin code shown once; it is signed in straight away. Payments come later.
 */

const FIELD = 'field w-full px-4 py-3 text-base sm:text-sm';
const LABEL = 'block text-sm font-medium text-neutral-700';

export default function RegisterPage() {
  const [firmName, setFirmName] = useState('');
  const [businessType, setBusinessType] = useState<string>(BUSINESS_TYPES[0]);
  const [adminName, setAdminName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState(''); // honeypot
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    setError(null);
    // The same rules as the server, checked here first so the message names the field.
    if (firmName.trim().length < 2) return setError('Въведете името на фирмата (поне 2 знака).');
    if (adminName.trim().length < 2) return setError('Въведете вашето име (поне 2 знака).');
    if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email.trim())) return setError('Имейлът не е валиден. Използвайте латински букви, напр. ivan@firma.bg.');
    if (!/^[+\d\s()/-]{6,40}$/.test(phone.trim())) return setError('Телефонът не е валиден — само цифри, интервали и +, напр. +359 88 123 4567.');
    if (!consent) return setError('Моля, потвърдете съгласието.');
    setPending(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ firmName, businessType, adminName, email, phone, consent, website }),
      });
      const d = (await res.json().catch(() => null)) as { code?: string; error?: string } | null;
      if (!res.ok || !d?.code) throw new Error(d?.error ?? 'Регистрацията не успя. Опитайте отново.');
      setCode(d.code);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  if (code) {
    return (
      <Shell>
        <p className="eyebrow">Готово</p>
        <h1 className="mt-3 text-2xl font-semibold text-neutral-900">„{firmName}“ е в Cognexa</h1>
        <p className="mt-2 text-sm text-neutral-600">Това е вашият код за достъп като администратор. С него влизате от всяко устройство.</p>
        <p className="mt-5 rounded-2xl bg-white/[0.04] px-4 py-4 text-center font-mono text-2xl font-bold tracking-[0.15em] text-neutral-900 ring-1 ring-white/10 select-all">{code}</p>
        <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-800/30">
          Запишете го сега — показва се само веднъж. Ако се загуби, свържете се с нас и ще получите нов.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(code);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
            className="rounded-full px-5 py-2.5 text-sm font-semibold text-neutral-900 ring-1 ring-white/15 hover:bg-white/5"
          >
            {copied ? '✓ Копирано' : 'Копирай кода'}
          </button>
        </div>
        <label className="mt-5 flex items-start gap-2 text-sm text-neutral-700">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-0.5 h-4 w-4" />
          Записах кода си
        </label>
        <button
          type="button"
          disabled={!saved}
          onClick={() => { window.location.href = '/chat'; }}
          className="btn-primary mt-4 w-full px-4 py-3 text-sm disabled:cursor-not-allowed disabled:opacity-50"
        >
          Към моята Cognexa →
        </button>
        <p className="mt-3 text-xs text-neutral-500">След това добавете служителите си от кръгчето горе вдясно → „Екип“.</p>
      </Shell>
    );
  }

  return (
    <Shell>
      <p className="eyebrow">Регистрация</p>
      <h1 className="mt-3 text-2xl font-semibold text-neutral-900">Регистрирайте фирмата си</h1>
      <p className="mt-1.5 text-sm text-neutral-500">Получавате собствена Cognexa — документи, AI чат и склад, само за вашата фирма.</p>
      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        <div className="space-y-1.5">
          <label htmlFor="r-firm" className={LABEL}>Име на фирмата</label>
          <input id="r-firm" className={FIELD} value={firmName} onChange={(e) => setFirmName(e.target.value)} maxLength={120} autoComplete="organization" placeholder="напр. Аптека „Здраве“ ЕООД" />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="r-type" className={LABEL}>Вид дейност</label>
          <select id="r-type" className={FIELD} value={businessType} onChange={(e) => setBusinessType(e.target.value)}>
            {BUSINESS_TYPES.map((t) => <option key={t}>{t}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="r-name" className={LABEL}>Вашето име (администратор)</label>
          <input id="r-name" className={FIELD} value={adminName} onChange={(e) => setAdminName(e.target.value)} maxLength={80} autoComplete="name" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="r-email" className={LABEL}>Имейл</label>
            <input id="r-email" type="email" inputMode="email" className={FIELD} value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} autoComplete="email" />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="r-phone" className={LABEL}>Телефон</label>
            <input id="r-phone" type="tel" inputMode="tel" className={FIELD} value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} autoComplete="tel" placeholder="+359 …" />
          </div>
        </div>
        {/* Honeypot: hidden from people and screen readers; bots fill it in. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label htmlFor="r-website">Уебсайт</label>
          <input id="r-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
        </div>
        <label className="flex items-start gap-2 text-sm text-neutral-700">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4" />
          Съгласен съм данните ми да се използват, за да се свържем с мен относно ползването на Cognexa.
        </label>
        {error ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p> : null}
        <button type="submit" disabled={pending} className="btn-primary w-full px-4 py-3 text-sm disabled:opacity-50">
          {pending ? 'Създаване…' : 'Създай моята Cognexa'}
        </button>
      </form>
      <p className="mt-6 text-center text-sm text-neutral-600">
        Вече имате код? <a href="/login" className="font-semibold text-accent hover:underline">Вход</a>
      </p>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative flex min-h-screen items-center overflow-hidden px-5 py-10 sm:px-8">
      <div aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 h-[40rem] w-[40rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#7c5cff]/20 blur-[120px]" />
      <div className="relative mx-auto w-full max-w-md">
        <Logo />
        <div className="surface mt-8 p-7 sm:p-8">{children}</div>
      </div>
    </main>
  );
}

'use client';

import { useState, type FormEvent } from 'react';
import { safeNextPath } from '@/lib/auth/redirect';
import Logo from '@/components/shell/Logo';

export default function LoginPage() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        const requested = new URLSearchParams(window.location.search).get('next');
        window.location.href = safeNextPath(requested);
        return;
      }
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? 'Грешен код за достъп / Wrong access code');
    } catch {
      setError('Възникна грешка. Опитайте отново.');
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center overflow-hidden px-5 py-10 sm:px-8">
      <div aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 h-[40rem] w-[40rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#7c5cff]/20 blur-[120px]" />

      <div className="relative mx-auto grid w-full max-w-5xl items-center gap-10 lg:grid-cols-[1.15fr_1fr] lg:gap-16">
        {/* Pitch — what the product does, in one glance. */}
        <section>
          <Logo />
          <p className="eyebrow mt-10 flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-green shadow-[0_0_12px_rgb(34_197_94/0.9)]" />
            AI база знания за вашия бизнес
          </p>
          <h1 className="mt-5 text-4xl leading-[1.08] font-bold text-neutral-900 sm:text-5xl">
            Вашите документи,
            <br />
            отговори <span className="headline-mark">за секунди.</span>
          </h1>
          <p className="mt-6 max-w-md text-base text-neutral-600">
            Качете договори, указания и вътрешни правила — Cognexa отговаря на въпроси от тях,
            на български и английски, и винаги посочва източника.
          </p>
          <ul className="mt-8 hidden space-y-3 text-sm text-neutral-700 sm:block">
            {[
              ['01', 'Отговори само от вашите файлове — без измислици'],
              ['02', 'Всеки отговор с цитат и страница от документа'],
              ['03', 'Документи, подредени по клиенти'],
            ].map(([n, t]) => (
              <li key={n} className="flex items-center gap-3">
                <span className="font-mono text-xs font-semibold text-accent">{n}</span>
                <span className="h-px w-5 bg-neutral-300" />
                {t}
              </li>
            ))}
          </ul>
        </section>

        <div className="surface w-full p-7 sm:p-8 lg:justify-self-end lg:max-w-sm">
          <p className="eyebrow">Вход</p>
          <h2 className="mt-3 text-xl font-semibold text-neutral-900">Добре дошли</h2>
          <p className="mt-1.5 text-sm text-neutral-500">Въведете вашия код за достъп.</p>

          <form onSubmit={onSubmit} className="mt-6 space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="password" className="block text-sm font-medium text-neutral-700">
                Код за достъп
              </label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                autoFocus
                autoCapitalize="characters"
                placeholder="XXXX-XXXX-XXXX"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="field w-full px-4 py-3 text-base sm:text-sm"
              />
            </div>

            {error ? (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={pending || password.length === 0}
              className="btn-primary inline-flex w-full items-center justify-center gap-2 px-4 py-3 text-sm disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pending ? 'Проверка…' : 'Вход'}
              {pending ? null : (
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
                  <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
          </form>
          <p className="mt-6 text-center text-sm text-neutral-600">
            Нямате акаунт?{' '}
            <a href="/registracia" className="font-semibold text-accent hover:underline">Регистрирайте фирмата си</a>
          </p>
        </div>
      </div>
    </main>
  );
}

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
      setError(data?.error ?? 'Грешна парола / Wrong password');
    } catch {
      setError('Възникна грешка. Опитайте отново.');
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden p-6">
      {/* Decorative brand glows behind the card. */}
      <div aria-hidden="true" className="pointer-events-none absolute -top-40 left-1/2 h-[36rem] w-[36rem] -translate-x-1/2 rounded-full bg-gradient-to-br from-indigo-400/30 via-violet-400/20 to-fuchsia-300/20 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgb(15_23_42/0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgb(15_23_42/0.035)_1px,transparent_1px)] bg-[size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]" />

      <div className="relative w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo size="lg" />
          <p className="mt-4 text-sm text-neutral-500">
            AI асистент, който отговаря от вашите документи — с цитати.
          </p>
        </div>

        <div className="surface p-8">
          <h1 className="text-lg font-semibold tracking-tight text-neutral-900">Добре дошли</h1>
          <p className="mt-1 text-sm text-neutral-500">Въведете паролата за достъп.</p>

          <form onSubmit={onSubmit} className="mt-6 space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="password" className="block text-sm font-medium text-neutral-700">
                Парола
              </label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="field w-full px-3.5 py-2.5 text-base sm:text-sm"
              />
            </div>

            {error ? (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-100">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={pending || password.length === 0}
              className="btn-primary w-full px-3 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pending ? 'Проверка…' : 'Вход'}
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-neutral-400">Български · English</p>
      </div>
    </main>
  );
}

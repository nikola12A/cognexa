'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import CodeReveal from '@/components/accounts/CodeReveal';
import { INPUT, Label } from '@/components/warehouse/ui';

/**
 * Платформа — the platform owner's console. Every firm on Cognexa, and a new one:
 * its own documents, warehouse and people, starting empty, with a first admin whose
 * code is shown once. Firms never see each other.
 */

type Firm = { id: string; name: string; createdAt: string; people: number; admins: string[] };

export default function PlatformPage() {
  const [firms, setFirms] = useState<Firm[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [firmName, setFirmName] = useState('');
  const [adminName, setAdminName] = useState('');
  const [busy, setBusy] = useState(false);
  const [reveal, setReveal] = useState<{ who: string; code: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/platform/firms', { cache: 'no-store' });
      const d = await res.json();
      if (!res.ok) throw new Error(d?.error ?? 'Грешка при зареждане.');
      setFirms(d.firms);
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
            Всяка фирма — ресторант, аптека, магазин — има свои документи, склад, заявки и хора и не вижда нищо от другите. Създайте фирма и дайте кода на нейния администратор; той сам добавя служителите си.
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
            <li key={f.id} className="px-5 py-4 sm:px-6">
              <p className="font-semibold text-neutral-900">{f.name}</p>
              <p className="mt-0.5 text-xs text-neutral-500">
                {f.people} {f.people === 1 ? 'човек' : 'души'} · администратори: {f.admins.join(', ') || '—'} · създадена {new Date(f.createdAt).toLocaleDateString('bg-BG')}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

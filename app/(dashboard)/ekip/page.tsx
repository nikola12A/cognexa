'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import CodeReveal from '@/components/accounts/CodeReveal';
import { INPUT, Label } from '@/components/warehouse/ui';

/**
 * Екип — an admin's firm's people. Add a person (the system issues their access code),
 * give someone a new code, stop or restore access. Everything here is limited to the
 * admin's own firm by the server; this page cannot name another firm's person.
 */

type Person = { id: string; name: string; role: 'owner' | 'admin' | 'staff'; active: boolean; codeHint: string; lastLoginAt: string | null; createdAt: string };
const ROLE: Record<Person['role'], string> = { owner: 'Собственик', admin: 'Администратор', staff: 'Служител' };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('bg-BG', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'още не е влизал');

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(data?.error ?? 'Неуспешна заявка. Опитайте отново.');
  return data as T;
}

export default function TeamPage() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [me, setMe] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ who: string; code: string } | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState<'staff' | 'admin'>('staff');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await api<{ people: Person[]; me: string }>('/api/team');
      setPeople(d.people);
      setMe(d.me);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy('add');
    setError(null);
    try {
      const d = await api<{ person: Person; code: string }>('/api/team', { method: 'POST', body: JSON.stringify({ name: name.trim(), role }) });
      setReveal({ who: d.person.name, code: d.code });
      setName('');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function act(p: Person, action: 'reset' | 'deactivate' | 'activate') {
    if (busy) return;
    if (action === 'reset' && !window.confirm(`Нов код за ${p.name}? Старият спира да работи веднага.`)) return;
    if (action === 'deactivate' && !window.confirm(`Да спра ли достъпа на ${p.name}? Ще бъде изписан веднага.`)) return;
    setBusy(p.id);
    setError(null);
    try {
      const d = await api<{ code?: string }>(`/api/team/${p.id}`, { method: 'PATCH', body: JSON.stringify({ action }) });
      if (d.code) setReveal({ who: p.name, code: d.code });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <div>
          <p className="eyebrow">Профил / Екип</p>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-neutral-900">Екип и кодове за достъп</h1>
          <p className="mt-2 text-sm text-neutral-600">
            Всеки човек влиза със свой код. Добавете човек, изберете роля и му дайте кода. Служителите питат чата, разглеждат склада и пускат заявки; администраторите управляват всичко.
          </p>
        </div>

        {reveal ? <CodeReveal who={reveal.who} code={reveal.code} onClose={() => setReveal(null)} /> : null}

        <form onSubmit={add} className="surface grid gap-3 p-5 sm:grid-cols-[1fr_auto_auto] sm:items-end sm:p-6" noValidate>
          <div>
            <Label htmlFor="t-name" required>Име</Label>
            <input id="t-name" className={INPUT} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="напр. Иван Петров (склад)" />
          </div>
          <div>
            <Label htmlFor="t-role">Роля</Label>
            <select id="t-role" className={INPUT} value={role} onChange={(e) => setRole(e.target.value as 'staff' | 'admin')}>
              <option value="staff">Служител</option>
              <option value="admin">Администратор</option>
            </select>
          </div>
          <button type="submit" disabled={!name.trim() || busy === 'add'} className="btn-primary px-5 py-2.5 text-sm disabled:opacity-50">
            {busy === 'add' ? 'Създаване…' : '+ Добави и създай код'}
          </button>
        </form>

        {error ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p> : null}

        <ul className="surface divide-y divide-white/[0.06] overflow-hidden">
          {people === null ? <li className="px-5 py-6 text-sm text-neutral-500">Зареждане…</li> : null}
          {(people ?? []).map((p) => (
            <li key={p.id} className={`flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6 ${p.active ? '' : 'opacity-60'}`}>
              <div className="min-w-0">
                <p className="font-semibold text-neutral-900">
                  {p.name} {p.id === me ? <span className="text-xs font-normal text-neutral-500">(вие)</span> : null}
                </p>
                <p className="mt-0.5 text-xs text-neutral-500">
                  {ROLE[p.role]} · код …{p.codeHint} · последен вход: {when(p.lastLoginAt)}
                  {p.active ? '' : ' · ДОСТЪПЪТ Е СПРЯН'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {p.role !== 'owner' || p.id === me ? (
                  <button type="button" disabled={busy === p.id} onClick={() => act(p, 'reset')} className="rounded-full px-4 py-1.5 text-xs font-semibold text-accent ring-1 ring-accent/40 hover:bg-accent/10 disabled:opacity-50">Нов код</button>
                ) : null}
                {p.id !== me && p.role !== 'owner' ? (
                  p.active ? (
                    <button type="button" disabled={busy === p.id} onClick={() => act(p, 'deactivate')} className="rounded-full px-4 py-1.5 text-xs font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-50 disabled:opacity-50">Спри достъпа</button>
                  ) : (
                    <button type="button" disabled={busy === p.id} onClick={() => act(p, 'activate')} className="rounded-full px-4 py-1.5 text-xs font-semibold text-neutral-700 ring-1 ring-white/10 hover:text-neutral-900 disabled:opacity-50">Възстанови достъпа</button>
                  )
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

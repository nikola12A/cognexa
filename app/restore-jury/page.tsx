'use client';

import { useState, type FormEvent } from 'react';
import { INPUT, Label } from '@/components/warehouse/ui';

/** TEMPORARY (to be reverted): restore the jury accounts; optionally a fresh owner code. Preview only. */
export default function RestoreJuryPage() {
  const [adminCode, setAdminCode] = useState('');
  const [staffCode, setStaffCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [ownerCode, setOwnerCode] = useState<string | null>(null);

  async function post(body: object) {
    const res = await fetch('/api/restore-jury', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { ok: res.ok, body: await res.json().catch(() => ({})) };
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const { ok, body } = await post({ action: 'jury', adminCode, staffCode });
      if (ok) {
        setMsg({ ok: true, text: `Готово. Иван Тестов (администратор, …${body.admin}) и Пенчо Тестов (служител, …${body.staff}) са в демо фирмата.` });
        setAdminCode('');
        setStaffCode('');
      } else setMsg({ ok: false, text: body.error ?? 'Грешка.' });
    } finally {
      setBusy(false);
    }
  }

  async function newOwnerCode() {
    if (!confirm('Нов код на собственика? Старият спира да работи.')) return;
    setBusy(true);
    try {
      const { ok, body } = await post({ action: 'owner' });
      if (ok) setOwnerCode(body.code);
      else setMsg({ ok: false, text: body.error ?? 'Грешка.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-6 p-4">
      <h1 className="text-xl font-semibold">Възстановяване на акаунтите на журито</h1>
      <p className="text-sm opacity-70">Временна страница (само тестовата версия).</p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <Label htmlFor="admin" required>Код на администратора (Иван Тестов)</Label>
          <input id="admin" className={INPUT} value={adminCode} onChange={(e) => setAdminCode(e.target.value)} autoComplete="off" autoCapitalize="characters" />
        </div>
        <div>
          <Label htmlFor="staff" required>Код на служителя (Пенчо Тестов)</Label>
          <input id="staff" className={INPUT} value={staffCode} onChange={(e) => setStaffCode(e.target.value)} autoComplete="off" autoCapitalize="characters" />
        </div>
        <button type="submit" disabled={busy || !adminCode || !staffCode} className="btn-primary w-full rounded-lg px-4 py-2.5 font-medium disabled:opacity-50">
          {busy ? 'Записване…' : 'Възстанови журито'}
        </button>
      </form>
      {msg && <p className={msg.ok ? 'text-green-600' : 'text-red-600'}>{msg.text}</p>}

      <hr className="opacity-20" />
      <div className="space-y-3">
        <p className="text-sm">Забравен код на собственика (Никола Георгиев)?</p>
        <button type="button" onClick={newOwnerCode} disabled={busy} className="w-full rounded-lg border px-4 py-2.5 font-medium disabled:opacity-50">
          Нов код на собственика
        </button>
        {ownerCode && (
          <p className="rounded-lg border p-3 text-center">
            Запишете го сега, показва се само веднъж:<br />
            <span className="font-mono text-2xl tracking-wider">{ownerCode}</span>
          </p>
        )}
      </div>
    </div>
  );
}

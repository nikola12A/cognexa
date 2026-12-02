'use client';

import { useState, type FormEvent } from 'react';
import { INPUT, Label } from '@/components/warehouse/ui';

/** TEMPORARY (to be reverted): restore the two jury accounts with the owner's chosen codes. */
export default function RestoreJuryPage() {
  const [adminCode, setAdminCode] = useState('');
  const [staffCode, setStaffCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/platform/restore-jury', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ adminCode, staffCode }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setMsg({ ok: true, text: `Готово. Иван Тестов (администратор, …${body.admin}) и Пенчо Тестов (служител, …${body.staff}) са в демо фирмата.` });
        setAdminCode('');
        setStaffCode('');
      } else setMsg({ ok: false, text: body.error ?? 'Грешка.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md space-y-5 p-4">
      <h1 className="text-xl font-semibold">Възстановяване на акаунтите на журито</h1>
      <p className="text-sm opacity-70">Временна страница. Въведете двата кода и натиснете бутона веднъж.</p>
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
          {busy ? 'Записване…' : 'Възстанови'}
        </button>
      </form>
      {msg && <p className={msg.ok ? 'text-green-600' : 'text-red-600'}>{msg.text}</p>}
    </div>
  );
}

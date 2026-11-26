'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { useWarehouseStore } from './WarehouseStore';
import { Badge, INPUT, Label } from './ui';
import { formatQty } from '@/lib/warehouse/supplies';
import type { Article } from '@/lib/warehouse/types';

const NAME_KEY = 'cognexa:requester-name';

/**
 * „Заявка" on an article: the storekeeper sees something running out and asks the
 * admin to order it. Open to guests too — it is the one write they may make, and it
 * moves no stock. A request already waiting is shown instead of inviting a duplicate.
 */
export default function RequestButton({ article, sellable, defaultWarehouseId }: { article: Article; sellable: number; defaultWarehouseId: string }) {
  const { warehouses, requests, addRequest } = useWarehouseStore();
  const open = requests.filter((r) => r.articleId === article.id && (r.status === 'Чакаща' || r.status === 'Поръчана'));
  const [editing, setEditing] = useState(false);
  const [done, setDone] = useState(false);

  // Suggest topping up to twice the minimum; at least one unit.
  const suggested = Math.max(1, Math.ceil(Math.max(article.minStock * 2 - Math.max(sellable, 0), article.minStock - sellable)));
  const [quantity, setQuantity] = useState(String(suggested));
  const [warehouseId, setWarehouseId] = useState(defaultWarehouseId || warehouses.find((w) => w.active)?.id || '');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      setName(localStorage.getItem(NAME_KEY) ?? '');
    } catch {
      /* private mode: the field just starts empty */
    }
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const q = Number(quantity);
    if (!(q > 0)) return setError('Въведете количество, по-голямо от 0.');
    if (!name.trim()) return setError('Въведете вашето име — админът трябва да знае кой заявява.');
    if (!warehouseId) return setError('Изберете склад.');
    setBusy(true);
    setError(null);
    try {
      await addRequest({ articleId: article.id, warehouseId, quantity: q, requestedBy: name.trim(), note: note.trim() });
      try {
        localStorage.setItem(NAME_KEY, name.trim());
      } catch {
        /* ignore */
      }
      setEditing(false);
      setDone(true);
      setNote('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border-t border-white/[0.06] px-5 py-3 sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        {open.map((r) => (
          <Link key={r.id} href={`/sklad/zayavki#${r.id}`} className="rounded-full">
            <Badge tone={r.status === 'Чакаща' ? 'amber' : 'violet'}>
              Заявено {formatQty(r.status === 'Поръчана' && r.orderedQuantity !== null ? r.orderedQuantity : r.quantity)} {article.unit} · {r.status === 'Чакаща' ? 'чака одобрение' : 'поръчано'}
            </Badge>
          </Link>
        ))}
        {done && !editing ? <span className="text-xs text-[#4ade80]">✓ Заявката е изпратена до администратора.</span> : null}
        {!editing ? (
          <button
            type="button"
            onClick={() => { setEditing(true); setDone(false); }}
            className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold text-accent ring-1 ring-accent/40 transition-colors hover:bg-accent/10"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
              <path d="M12 5v14M5 12h14" strokeLinecap="round" />
            </svg>
            Заявка
          </button>
        ) : null}
      </div>

      {editing ? (
        <form onSubmit={submit} className="mt-3 space-y-3" noValidate>
          <p className="text-sm font-semibold text-neutral-900">Заявка за поръчка: {article.name}</p>
          {open.length ? (
            <p className="text-xs text-amber-800">Вече има отворена заявка за този артикул — изпратете нова само ако е нужно още.</p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor={`rq-q-${article.id}`} required>Количество ({article.unit})</Label>
              <input id={`rq-q-${article.id}`} type="number" min="0" step="any" inputMode="decimal" className={INPUT} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              <p className="mt-1 text-xs text-neutral-500">Налични {formatQty(sellable)} · минимум {formatQty(article.minStock)}</p>
            </div>
            <div>
              <Label htmlFor={`rq-w-${article.id}`}>За склад</Label>
              <select id={`rq-w-${article.id}`} className={INPUT} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                {warehouses.filter((w) => w.active).map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor={`rq-n-${article.id}`} required>Вашето име</Label>
              <input id={`rq-n-${article.id}`} className={INPUT} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="напр. Иван (склад)" autoComplete="name" />
            </div>
            <div>
              <Label htmlFor={`rq-note-${article.id}`}>Бележка</Label>
              <input id={`rq-note-${article.id}`} className={INPUT} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="по избор, напр. спешно до петък" />
            </div>
          </div>
          {error ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p> : null}
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={busy} className="btn-primary px-5 py-2.5 text-sm disabled:opacity-50">{busy ? 'Изпращане…' : 'Изпрати заявката'}</button>
            <button type="button" onClick={() => { setEditing(false); setError(null); }} className="rounded-full px-5 py-2.5 text-sm font-medium text-neutral-600 ring-1 ring-white/10 hover:text-neutral-900">Отказ</button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

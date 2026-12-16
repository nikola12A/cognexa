'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Badge, INPUT, Label, Section } from '@/components/warehouse/ui';
import { parseDecimal } from '@/components/warehouse/recipes/RecipeHeaderFields';
import type { EventPreview, EventView } from '@/lib/warehouse/server/events';
import EventMaterials from './EventMaterials';

type Context = Extract<EventView, { status: 'open' }>;
type MenuLine = { key: number; recipeId: string; name: string; qty: string; how: string | null };
const blank = (key: number): MenuLine => ({ key, recipeId: '', name: '', qty: '', how: null });
const jsonHeaders = { 'Content-Type': 'application/json' };

export default function EventConfirm({ context, onSaved }: { context: Context; onSaved: () => void }) {
  const { item, recipes, warehouses, today } = context;
  const url = `/api/warehouse/inbox/${item.id}/event`;
  const [date, setDate] = useState(item.event?.date ?? '');
  const [warehouseId, setWarehouse] = useState(warehouses[0]?.id ?? '');
  const [guests, setGuests] = useState(String(item.event?.guests ?? ''));
  const [reserve, setReserve] = useState('0');
  const [note, setNote] = useState(item.event?.note ?? '');
  const [lines, setLines] = useState<MenuLine[]>(() => context.suggestions.length
    ? context.suggestions.map((s, key) => ({ key, recipeId: s.recipeId ?? '', name: s.name,
      qty: String(s.quantity ?? '').replace('.', ','), how: s.how }))
    : [blank(0)]);
  const next = useRef(lines.length);
  const [calculation, setCalculation] = useState<{ key: string; preview?: EventPreview; error?: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const update = (key: number, patch: Partial<MenuLine>) =>
    setLines(ls => ls.map(l => l.key === key ? { ...l, ...patch } : l));

  const pct = parseDecimal(reserve);
  const draft = { date, warehouseId, reserve: pct, guests: guests ? Number(guests) : null, note,
    lines: lines.map(l => ({ recipeId: l.recipeId, quantity: parseDecimal(l.qty) })) };
  const problem = !warehouses.length ? 'Нужен е активен склад с разрешено приемане.'
    : !recipes.length ? 'Добавете рецепта в Рецептурника, за да планирате менюто.'
    : !date || date < today ? 'Изберете днешна или бъдеща дата.'
    : guests && (!/^\d+$/.test(guests) || Number(guests) < 1 || Number(guests) > 1e6) ? 'Въведете цял брой гости или оставете полето празно.'
    : !/^\d+([.,]\d{1,2})?$/.test(reserve) || pct > 100 ? 'Въведете резерв между 0 и 100% с до два десетични знака.'
    : lines.some(l => !l.recipeId || !/^\d+([.,]\d{1,3})?$/.test(l.qty) || !(parseDecimal(l.qty) > 0) || parseDecimal(l.qty) > 1e6)
      ? 'За всеки ред изберете рецепта и количество над 0 с до три десетични знака.' : '';
  const payload = problem ? '' : JSON.stringify(draft);
  // A change invalidates the displayed proposal immediately, even during debounce.
  const key = revision + ':' + payload;
  const current = payload && calculation?.key === key ? calculation : null;
  const preview = current?.preview;
  useEffect(() => {
    if (!payload) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(url + '/preview', { method: 'POST', headers: jsonHeaders, body: payload, signal: ctrl.signal });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error);
        if (!ctrl.signal.aborted) setCalculation({ key, preview: body });
      } catch (e) {
        if (!ctrl.signal.aborted) setCalculation({ key, error: (e as Error).message || 'Неуспешно изчисление.' });
      }
    }, 350);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [payload, key, url]);

  async function save() {
    if (!preview || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const res = await fetch(url, { method: 'POST', headers: jsonHeaders,
        body: JSON.stringify({ ...draft, fingerprint: preview.fingerprint }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      onSaved();
    } catch (e) {
      setSaveError((e as Error).message || 'Проверете дали събитието е записано.');
      setRevision(n => n + 1);
      setSaving(false);
    }
  }

  const count = preview?.materials.filter(m => m.proposed > 0).length ?? 0;
  const warnings = [...new Set([...item.warnings, ...(preview?.warnings ?? [])])];
  return (
    <>
      <fieldset disabled={saving} className="min-w-0 space-y-5" onChange={() => setSaveError('')}>
        <Section title="Данни за събитието">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1.6fr_1fr_1fr]">
            <div className="min-w-0">
              <Label htmlFor="event-date" required>Дата на събитието</Label>
              <input id="event-date" type="date" min={today} value={date} onChange={e => setDate(e.target.value)} className={INPUT} />
            </div>
            <div>
              <Label htmlFor="event-warehouse" required>Склад за получаване</Label>
              <select id="event-warehouse" value={warehouseId} className={INPUT} onChange={e => setWarehouse(e.target.value)}>
                {warehouses.map(w => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor="event-guests">Брой гости</Label>
              <input id="event-guests" inputMode="numeric" placeholder="По желание" className={INPUT} value={guests} onChange={e => setGuests(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="event-reserve">Резерв върху недостига (%)</Label>
              <input id="event-reserve" inputMode="decimal" className={INPUT} value={reserve} onChange={e => setReserve(e.target.value)} />
            </div>
          </div>
          <div className="mt-4">
            <Label htmlFor="event-note">Бележка</Label>
            <textarea id="event-note" rows={2} className={INPUT} value={note} maxLength={500} onChange={e => setNote(e.target.value)} />
          </div>
        </Section>
        <Section title="Меню">
          <div className="divide-y divide-white/10">
            {lines.map((l,i) => {
              const recipe = recipes.find(r => r.id === l.recipeId);
              return <div key={l.key} className="grid gap-3 py-4 first:pt-0 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-end">
                <div className="min-w-0">
                  <Label htmlFor={`recipe-${l.key}`}>Ястие {i + 1} {l.name && `· „${l.name}“`}{' '}
                    {l.how && <Badge tone="violet">{l.how === 'ai' ? 'AI' : l.how === 'code' ? 'по код' : 'по име'}</Badge>}
                  </Label>
                  <select id={`recipe-${l.key}`} className={INPUT} value={l.recipeId}
                    onChange={e => update(l.key, { recipeId: e.target.value, how: null })}>
                    <option value="">Изберете рецепта</option>
                    {recipes.map(r => <option key={r.id} value={r.id}>{r.code} · {r.name} ({r.unit}){r.status === 'Чернова' ? ' · чернова' : ''}</option>)}
                  </select>
                </div>
                <div>
                  <Label htmlFor={`quantity-${l.key}`}>Количество {recipe && `· ${recipe.unit}`}</Label>
                  <input id={`quantity-${l.key}`} className={INPUT} inputMode="decimal" value={l.qty}
                    onChange={e => update(l.key, { qty: e.target.value })} />
                </div>
                <button type="button" className="min-h-10 text-sm text-neutral-500 hover:text-red-700 disabled:invisible"
                  disabled={lines.length === 1} onClick={() => setLines(ls => ls.filter(line => line.key !== l.key))}>
                  Махни ред
                </button>
              </div>;
            })}
          </div>
          <button type="button" className="py-2 text-sm font-semibold text-accent disabled:opacity-40"
            disabled={lines.length >= 200} onClick={() => setLines([...lines, blank(next.current++)])}>+ Добави ястие</button>
        </Section>
      </fieldset>
      {warnings.length > 0 && <ul className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800 ring-1 ring-amber-800/30">
        {warnings.map(w => <li key={w}>{w}</li>)}
      </ul>}
      {saveError && <p role="alert" className="text-sm text-red-700">{saveError}</p>}
      {problem ? <p className="surface p-5 text-sm" role="status">{problem}</p>
        : current?.error ? <div role="alert" className="surface p-5 text-sm">
          {current.error}{' '}
          <button type="button" className="text-accent" onClick={() => setRevision(n => n + 1)}>Пресметни отново</button>
          {' · '}<Link href="/inbox" className="text-accent">Входяща кутия</Link>
        </div>
        : preview ? <>
          <EventMaterials rows={preview.materials} reserve={pct} />
          <div className="surface flex flex-wrap items-center justify-between gap-4 p-5">
            <p className="text-sm text-neutral-600">{count ? 'Доставчик се избира при поръчване. Нищо не се изпраща сега.' : 'Можете да запишете събитието без нови заявки.'}</p>
            <button type="button" onClick={save} disabled={saving} className="btn-primary w-full px-6 py-3 text-sm disabled:opacity-50 sm:w-auto">
              {saving ? 'Записване…' : count ? `Създай заявки (${count})` : 'Потвърди без заявки'}
            </button>
          </div>
        </> : <p role="status" className="surface p-5 text-sm">Пресмятам нужните продукти…</p>}
    </>
  );
}

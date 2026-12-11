'use client';

import { useEffect, useState } from 'react';
import { INPUT, Label } from '@/components/warehouse/ui';
import { RECIPE_STATUSES, type Recipe, type RecipeStatus } from '@/lib/warehouse/recipes';
import { UNITS } from '@/lib/warehouse/types';

/** Header of a structure as typed (numbers kept as text until saved). */
export type HeaderDraft = {
  code: string; name: string; category: string; description: string; unit: string; outputQty: string; status: RecipeStatus;
};

export const emptyHeader = (): HeaderDraft => ({
  code: '', name: '', category: '', description: '', unit: 'бр.', outputQty: '1', status: 'Чернова',
});

export const headerFrom = (r: Recipe): HeaderDraft => ({
  code: r.code, name: r.name, category: r.category, description: r.description, unit: r.unit,
  outputQty: String(r.outputQty).replace('.', ','), status: r.status,
});

/** Accepts a decimal comma (phones in bg-BG type one). NaN if not a number. */
export function parseDecimal(s: string): number {
  const t = s.trim().replace(/\s/g, '').replace(',', '.');
  return t === '' ? Number.NaN : Number(t);
}

/** The header as the API expects it, or the list of problems. */
export function headerToRecipe(h: HeaderDraft): { recipe?: Omit<Recipe, 'id'>; errors: string[] } {
  const errors: string[] = [];
  const outputQty = parseDecimal(h.outputQty);
  if (!h.code.trim()) errors.push('Кодът е задължителен.');
  if (!h.name.trim()) errors.push('Наименованието е задължително.');
  if (!h.unit.trim()) errors.push('Мярката е задължителна.');
  if (!Number.isFinite(outputQty) || outputQty <= 0) errors.push('Добивът трябва да е положително число.');
  if (errors.length) return { errors };
  return {
    errors,
    recipe: {
      code: h.code.trim(), name: h.name.trim(), category: h.category.trim(), description: h.description.trim(),
      unit: h.unit.trim(), outputQty, status: h.status,
    },
  };
}

export const STATUS_TONE: Record<RecipeStatus, 'green' | 'amber' | 'neutral'> = {
  'Активна': 'green',
  'Чернова': 'amber',
  'Неактивна': 'neutral',
};

const UNIT_CHOICES = [...UNITS, 'порция'];

export function RecipeHeaderFields({ value, onChange, idPrefix }: { value: HeaderDraft; onChange: (h: HeaderDraft) => void; idPrefix: string }) {
  const set = <K extends keyof HeaderDraft>(k: K, v: HeaderDraft[K]) => onChange({ ...value, [k]: v });
  const id = (s: string) => `${idPrefix}-${s}`;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <Label htmlFor={id('code')} required>Код</Label>
        <input id={id('code')} value={value.code} onChange={(e) => set('code', e.target.value)} maxLength={40} className={INPUT} placeholder="напр. R-01" />
      </div>
      <div>
        <Label htmlFor={id('name')} required>Наименование</Label>
        <input id={id('name')} value={value.name} onChange={(e) => set('name', e.target.value)} maxLength={200} className={INPUT} placeholder="напр. Торта „Гараш“" />
      </div>
      <div>
        <Label htmlFor={id('category')}>Категория</Label>
        <input id={id('category')} value={value.category} onChange={(e) => set('category', e.target.value)} maxLength={80} className={INPUT} placeholder="напр. Сладкарски изделия" />
      </div>
      <div>
        <Label htmlFor={id('status')}>Статус</Label>
        <select id={id('status')} value={value.status} onChange={(e) => set('status', e.target.value as RecipeStatus)} className={INPUT}>
          {RECIPE_STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <div>
        <Label htmlFor={id('qty')} required>Добив (количество на изхода)</Label>
        <input id={id('qty')} value={value.outputQty} onChange={(e) => set('outputQty', e.target.value)} inputMode="decimal" className={INPUT} />
      </div>
      <div>
        <Label htmlFor={id('unit')} required>Мярка на изхода</Label>
        <input id={id('unit')} value={value.unit} onChange={(e) => set('unit', e.target.value)} list={id('units')} maxLength={20} className={INPUT} />
        <datalist id={id('units')}>
          {UNIT_CHOICES.map((u) => <option key={u} value={u} />)}
        </datalist>
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor={id('description')}>Описание</Label>
        <textarea id={id('description')} value={value.description} onChange={(e) => set('description', e.target.value)} maxLength={2000} rows={2} className={INPUT} />
      </div>
    </div>
  );
}

/** A number field that accepts a decimal comma and only reports valid values upward. */
export function DecimalInput({
  value, onCommit, min = 'positive', id, label, className = INPUT,
}: { value: number; onCommit: (n: number) => void; min?: 'positive' | 'zero'; id?: string; label: string; className?: string }) {
  const [text, setText] = useState(() => String(value).replace('.', ','));
  useEffect(() => {
    // Follow outside changes (e.g. a reload) without fighting the user's typing.
    if (parseDecimal(text) !== value) setText(String(value).replace('.', ','));
  }, [value]);
  const ok = (n: number) => Number.isFinite(n) && (min === 'positive' ? n > 0 : n >= 0) && n <= 1e9;
  const n = parseDecimal(text);
  return (
    <input
      id={id}
      aria-label={label}
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const v = parseDecimal(e.target.value);
        if (ok(v)) onCommit(v);
      }}
      onBlur={() => { if (!ok(n)) setText(String(value).replace('.', ',')); }}
      className={`${className} ${ok(n) ? '' : 'ring-2 ring-red-400'}`}
    />
  );
}

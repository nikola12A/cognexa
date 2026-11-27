'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { Badge, EditButton, INPUT, Label, PageHeader, StockLevelBadge } from '@/components/warehouse/ui';
import { computeBatches, stockByArticle, stockLevel } from '@/lib/warehouse/stock';
import { formatQty } from '@/lib/warehouse/supplies';
import { ARTICLE_CATEGORIES, STORAGE_CLASSES, UNITS, type Article, type ArticleCategory, type StorageClass } from '@/lib/warehouse/types';

/** EAN-8 / EAN-13 check digit. */
function validEan(code: string): boolean {
  if (!/^(\d{8}|\d{13})$/.test(code)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop() as number;
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

export default function ArticlesPage() {
  const { articles, invoices, issues, counterparties, addArticle, updateArticle, readOnly } = useWarehouseStore();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<string>('');

  // „Нов артикул" from the invoice form lands here with ?new=1.
  useEffect(() => {
    if (!readOnly && new URLSearchParams(window.location.search).get('new') === '1') setCreating(true);
  }, [readOnly]);

  const stock = useMemo(() => stockByArticle(computeBatches(invoices, issues)), [invoices, issues]);
  const suppliersOf = (articleId: string) => {
    const ids = new Set(invoices.filter((i) => i.lines.some((l) => l.articleId === articleId)).map((i) => i.supplierId));
    return counterparties.filter((c) => ids.has(c.id));
  };

  const query = q.trim().toLowerCase();
  const shown = articles.filter(
    (a) =>
      (!category || a.category === category) &&
      (!query || a.name.toLowerCase().includes(query) || a.code.toLowerCase().includes(query) || a.barcode.includes(query)),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Склад / Артикули"
        title="Артикули"
        description="Номенклатурата на склада — всеки артикул веднъж, с код, баркод, мярка и минимална наличност. Фактурите и изписването избират от този списък."
        action={
          creating || readOnly ? null : (
            <button type="button" onClick={() => setCreating(true)} className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm">
              <span aria-hidden="true" className="text-base leading-none">+</span> Нов артикул
            </button>
          )
        }
      />

      {creating && !readOnly ? (
        <NewArticleForm
          existing={articles.map((a) => ({ code: a.code.toLowerCase(), barcode: a.barcode }))}
          onCancel={() => setCreating(false)}
          onSave={async (a) => {
            await addArticle(a);
            setCreating(false);
          }}
        />
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Търсене по име, код или баркод…" aria-label="Търсене на артикул" className={`${INPUT} sm:flex-1`} />
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Категория" className={`${INPUT} sm:w-64`}>
          <option value="">Всички категории</option>
          {ARTICLE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>

      <ul className="surface divide-y divide-white/[0.06] overflow-hidden">
        {shown.map((a) => {
          const s = stock.get(a.id);
          const sellable = s ? s.available - s.expired : 0;
          const level = stockLevel(sellable, a.minStock);
          const sups = suppliersOf(a.id);
          return (
            editing === a.id ? (
              <li key={a.id} id={a.id} className="scroll-mt-24 p-3">
                <NewArticleForm
                  initial={a}
                  existing={articles.filter((x) => x.id !== a.id).map((x) => ({ code: x.code.toLowerCase(), barcode: x.barcode }))}
                  onCancel={() => setEditing(null)}
                  onSave={async (next) => {
                    await updateArticle(a.id, next);
                    setEditing(null);
                  }}
                />
              </li>
            ) : (
            <li key={a.id} id={a.id} className="scroll-mt-24 px-5 py-4 sm:px-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold text-accent">{a.code} · {a.barcode}</p>
                  <p className="mt-0.5 font-semibold text-neutral-900">{a.name}</p>
                  <p className="mt-1 text-xs text-neutral-500">
                    {a.category} · {a.storage} · мярка {a.unit} · ДДС {a.vatRate}%
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-display text-lg font-bold text-neutral-900">
                    {formatQty(sellable)} <span className="text-sm font-normal text-neutral-500">{a.unit}</span>
                  </p>
                  <p className="text-xs text-neutral-500">мин. {formatQty(a.minStock)} {a.unit}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <StockLevelBadge level={level} />
                {s && s.expired > 0 ? <Badge tone="red">{formatQty(s.expired)} {a.unit} с изтекъл срок</Badge> : null}
                {sups.length ? (
                  sups.map((c) => (
                    readOnly ? (
                      <Badge key={c.id} tone="violet">Доставчик: {c.name}</Badge>
                    ) : (
                      <Link key={c.id} href={`/warehouse/deliveries/${c.id}`} className="rounded-full">
                        <Badge tone="violet">Доставчик: {c.name}</Badge>
                      </Link>
                    )
                  ))
                ) : (
                  <Badge>Още не е доставян</Badge>
                )}
                {readOnly ? null : <span className="ml-auto"><EditButton onClick={() => setEditing(a.id)} /></span>}
                <Link href={`/warehouse/stock#${a.id}`} className={`${readOnly ? 'ml-auto ' : ''}text-sm font-semibold text-accent hover:underline`}>Партиди →</Link>
              </div>
            </li>
            )
          );
        })}
        {shown.length === 0 ? <li className="px-5 py-8 text-center text-sm text-neutral-500">Няма намерени артикули.</li> : null}
      </ul>
    </div>
  );
}

function NewArticleForm({
  initial,
  existing,
  onSave,
  onCancel,
}: {
  /** Set when correcting an existing article. */
  initial?: Omit<Article, 'id'>;
  existing: { code: string; barcode: string }[];
  onSave: (a: Omit<Article, 'id'>) => Promise<void>;
  onCancel: () => void;
}) {
  const [code, setCode] = useState(initial?.code ?? '');
  const [barcode, setBarcode] = useState(initial?.barcode ?? '');
  const [name, setName] = useState(initial?.name ?? '');
  const [category, setCategory] = useState<ArticleCategory>(initial?.category ?? 'Млечни продукти');
  const [unit, setUnit] = useState<string>(initial?.unit ?? 'бр.');
  const [vatRate, setVatRate] = useState(String(initial?.vatRate ?? 20));
  const [minStock, setMinStock] = useState(String(initial?.minStock ?? 0));
  const [storage, setStorage] = useState<StorageClass>(initial?.storage ?? 'Хладилно 2–6 °C');
  const [active, setActive] = useState(initial?.active ?? true);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const errs: string[] = [];
    const c = code.trim();
    const b = barcode.trim();
    if (!c) errs.push('Кодът е задължителен.');
    else if (existing.some((x) => x.code === c.toLowerCase())) errs.push(`Код „${c}" вече съществува.`);
    if (!name.trim()) errs.push('Наименованието е задължително.');
    if (b && !validEan(b)) errs.push('Баркодът трябва да е валиден EAN-8 или EAN-13.');
    if (b && existing.some((x) => x.barcode === b)) errs.push('Този баркод вече е на друг артикул.');
    const min = Number(minStock);
    if (!Number.isFinite(min) || min < 0) errs.push('Минималната наличност трябва да е неотрицателно число.');
    setErrors(errs);
    if (errs.length) return;
    setBusy(true);
    try {
      await onSave({ code: c, barcode: b, name: name.trim(), category, unit, vatRate: Number(vatRate), minStock: min, storage, active });
    } catch (err) {
      setErrors([(err as Error).message]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="surface space-y-5 p-5 sm:p-6" noValidate>
      <h2 className="font-display text-lg font-semibold text-neutral-900">{initial ? `Редактиране: ${initial.code}` : 'Нов артикул'}</h2>
      {errors.length ? (
        <ul role="alert" className="space-y-1 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          {errors.map((x) => <li key={x}>• {x}</li>)}
        </ul>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div><Label htmlFor="a-code" required>Код</Label><input id="a-code" className={`${INPUT} font-mono`} value={code} onChange={(e) => setCode(e.target.value)} placeholder="напр. МЛК-005" /></div>
        <div><Label htmlFor="a-bar">Баркод (EAN)</Label><input id="a-bar" inputMode="numeric" className={`${INPUT} font-mono`} value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="13 цифри" /></div>
        <div className="sm:col-span-2"><Label htmlFor="a-name" required>Наименование</Label><input id="a-name" className={INPUT} value={name} onChange={(e) => setName(e.target.value)} placeholder="напр. Масло краве 82%, 125 г" /></div>
        <div>
          <Label htmlFor="a-cat">Категория</Label>
          <select id="a-cat" className={INPUT} value={category} onChange={(e) => setCategory(e.target.value as ArticleCategory)}>
            {ARTICLE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor="a-storage">Съхранение</Label>
          <select id="a-storage" className={INPUT} value={storage} onChange={(e) => setStorage(e.target.value as StorageClass)}>
            {STORAGE_CLASSES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor="a-unit">Мерна единица</Label>
          <select id="a-unit" className={INPUT} value={unit} onChange={(e) => setUnit(e.target.value)}>
            {UNITS.map((u) => <option key={u}>{u}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor="a-vat">ДДС</Label>
          <select id="a-vat" className={INPUT} value={vatRate} onChange={(e) => setVatRate(e.target.value)}>
            <option value="20">20%</option><option value="9">9%</option><option value="0">0%</option>
          </select>
        </div>
        {initial ? (
          <label className="flex items-center gap-2 self-end pb-3 text-sm text-neutral-700"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4" /> Активен (неактивните не се предлагат в нови документи)</label>
        ) : null}
        <div><Label htmlFor="a-min">Минимална наличност</Label><input id="a-min" type="number" min="0" step="any" className={INPUT} value={minStock} onChange={(e) => setMinStock(e.target.value)} /></div>
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className="btn-primary px-6 py-2.5 text-sm disabled:opacity-50">{busy ? 'Записване…' : initial ? 'Запази промените' : 'Запази артикула'}</button>
        <button type="button" onClick={onCancel} className="rounded-full px-5 py-2.5 text-sm font-medium text-neutral-600 ring-1 ring-white/10 hover:text-neutral-900">Отказ</button>
      </div>
    </form>
  );
}

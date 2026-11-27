'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { INPUT, Label, PageHeader, Section } from '@/components/warehouse/ui';
import { formatMoney, invoiceTotals, RECEIPT_DOC_TYPES, type Invoice, type InvoiceLine, type InvoiceStatus, type ReceiptDocType } from '@/lib/warehouse/types';

/**
 * Correcting a receiving document: every field a person typed (or the AI read), and its
 * lines. Stock is derived from the lines, so it follows the correction. Saved
 * atomically on the server. Admin only — `edit` is closed to staff.
 */

type LineDraft = { articleId: string; quantity: string; unitPrice: string; batch: string; expiryDate: string };
const STATUSES: InvoiceStatus[] = ['Чернова', 'Осчетоводена', 'Платена'];

export default function EditInvoicePage() {
  const { id } = useParams<{ id: string }>();
  const { invoices } = useWarehouseStore();
  const inv = invoices.find((x) => x.id === id);
  if (!inv) {
    return (
      <div className="surface p-8 text-center text-sm text-neutral-500">
        Документът не е намерен. <Link href="/warehouse/invoices" className="text-accent">Към списъка</Link>
      </div>
    );
  }
  return <EditForm key={inv.id} inv={inv} />;
}

function EditForm({ inv }: { inv: Invoice }) {
  const router = useRouter();
  const { counterparties, warehouses, articles, articleById, updateInvoice, deleteInvoice } = useWarehouseStore();
  const [docType, setDocType] = useState<ReceiptDocType>(inv.docType ?? 'Фактура');
  const [number, setNumber] = useState(inv.number);
  const [date, setDate] = useState(inv.date);
  const [dueDate, setDueDate] = useState(inv.dueDate);
  const [supplierId, setSupplierId] = useState(inv.supplierId);
  const [warehouseId, setWarehouseId] = useState(inv.warehouseId);
  const [vatRate, setVatRate] = useState(String(inv.vatRate));
  const [status, setStatus] = useState<InvoiceStatus>(inv.status);
  const [notes, setNotes] = useState(inv.notes);
  const [lines, setLines] = useState<LineDraft[]>(inv.lines.map((l) => ({ articleId: l.articleId, quantity: String(l.quantity), unitPrice: String(l.unitPrice), batch: l.batch, expiryDate: l.expiryDate })));
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const setLine = (i: number, k: keyof LineDraft, v: string) => setLines((ls) => ls.map((l, n) => (n === i ? { ...l, [k]: v } : l)));
  const parsed: InvoiceLine[] = lines.map((l) => ({ articleId: l.articleId, quantity: Number(l.quantity), unitPrice: Number(l.unitPrice), batch: l.batch.trim(), expiryDate: l.expiryDate }));
  const totals = invoiceTotals({ lines: parsed.filter((l) => l.quantity > 0 && l.unitPrice >= 0), vatRate: Number(vatRate) });

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const errs: string[] = [];
    if (!number.trim()) errs.push('Номерът на документа е задължителен.');
    if (!date) errs.push('Въведете дата.');
    if (dueDate && dueDate < date) errs.push('Падежът е преди датата на документа.');
    if (!supplierId) errs.push('Изберете доставчик.');
    if (!warehouseId) errs.push('Изберете склад.');
    if (!lines.length) errs.push('Документът трябва да има поне един ред.');
    lines.forEach((l, i) => {
      if (!l.articleId) errs.push(`Ред ${i + 1}: изберете артикул.`);
      if (!(Number(l.quantity) > 0)) errs.push(`Ред ${i + 1}: количеството трябва да е по-голямо от 0.`);
      if (l.unitPrice === '' || !(Number(l.unitPrice) >= 0)) errs.push(`Ред ${i + 1}: въведете единична цена.`);
      if (l.expiryDate && l.expiryDate < date) errs.push(`Ред ${i + 1}: срокът на годност е преди датата на документа.`);
    });
    setErrors(errs);
    if (errs.length) return window.scrollTo({ top: 0, behavior: 'smooth' });
    setBusy(true);
    try {
      await updateInvoice(inv.id, {
        number: number.trim(), date, dueDate, supplierId, warehouseId, vatRate: Number(vatRate), status, notes: notes.trim(), docType, lines: parsed,
      });
      router.push(`/warehouse/invoices/${inv.id}`);
    } catch (err) {
      setErrors([(err as Error).message]);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setBusy(false);
    }
  }

  async function remove() {
    if (busy || !window.confirm(`Да изтрия ли ${docType.toLowerCase()} № ${inv.number}? Стоката по нея ще излезе от наличностите. Това не може да се върне.`)) return;
    setBusy(true);
    try {
      await deleteInvoice(inv.id);
      router.push('/warehouse/invoices');
    } catch (err) {
      setErrors([(err as Error).message]);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-5" noValidate>
      <PageHeader back={{ href: `/warehouse/invoices/${inv.id}`, label: `№ ${inv.number}` }} eyebrow="Редактиране" title={`${docType} № ${inv.number}`} />
      <p className="rounded-xl bg-white/[0.03] px-4 py-3 text-sm text-neutral-600 ring-1 ring-white/[0.06]">
        Наличностите се преизчисляват от редовете — промяна в количество, партида или склад се отразява веднага.
      </p>
      {errors.length ? (
        <ul role="alert" className="space-y-1 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          {errors.map((x) => <li key={x}>• {x}</li>)}
        </ul>
      ) : null}

      <Section title="01 / Данни">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="e-type">Документ</Label>
            <select id="e-type" className={INPUT} value={docType} onChange={(e) => setDocType(e.target.value as ReceiptDocType)}>
              {RECEIPT_DOC_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div><Label htmlFor="e-num" required>Номер</Label><input id="e-num" className={`${INPUT} font-mono`} value={number} onChange={(e) => setNumber(e.target.value)} /></div>
          <div><Label htmlFor="e-date" required>Дата</Label><input id="e-date" type="date" className={INPUT} value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div><Label htmlFor="e-due">Падеж</Label><input id="e-due" type="date" className={INPUT} value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></div>
          <div>
            <Label htmlFor="e-sup" required>Доставчик</Label>
            <select id="e-sup" className={INPUT} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              {counterparties.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <Label htmlFor="e-wh" required>Склад</Label>
            <select id="e-wh" className={INPUT} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
            </select>
          </div>
          <div>
            <Label htmlFor="e-vat">ДДС</Label>
            <select id="e-vat" className={INPUT} value={vatRate} onChange={(e) => setVatRate(e.target.value)}>
              <option value="20">20%</option><option value="9">9%</option><option value="0">0%</option>
            </select>
          </div>
          <div>
            <Label htmlFor="e-status">Статус</Label>
            <select id="e-status" className={INPUT} value={status} onChange={(e) => setStatus(e.target.value as InvoiceStatus)}>
              {STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2"><Label htmlFor="e-notes">Забележка</Label><input id="e-notes" className={INPUT} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        </div>
      </Section>

      <Section title="02 / Редове">
        <ul className="space-y-3">
          {lines.map((l, i) => (
            <li key={i} className="space-y-3 rounded-xl bg-white/[0.03] p-3 ring-1 ring-white/[0.06]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-neutral-500">Ред {i + 1}</span>
                <button type="button" onClick={() => setLines((ls) => ls.filter((_, n) => n !== i))} className="text-xs font-semibold text-red-700 hover:underline">Премахни реда</button>
              </div>
              <select aria-label={`Ред ${i + 1}: артикул`} className={INPUT} value={l.articleId} onChange={(e) => setLine(i, 'articleId', e.target.value)}>
                <option value="">— изберете артикул —</option>
                {articles.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
              </select>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div><Label htmlFor={`l-q-${i}`}>К-во{articleById(l.articleId) ? ` (${articleById(l.articleId)?.unit})` : ''}</Label><input id={`l-q-${i}`} type="number" min="0" step="any" inputMode="decimal" className={INPUT} value={l.quantity} onChange={(e) => setLine(i, 'quantity', e.target.value)} /></div>
                <div><Label htmlFor={`l-p-${i}`}>Ед. цена без ДДС</Label><input id={`l-p-${i}`} type="number" min="0" step="0.01" inputMode="decimal" className={INPUT} value={l.unitPrice} onChange={(e) => setLine(i, 'unitPrice', e.target.value)} /></div>
                <div><Label htmlFor={`l-b-${i}`}>Партида</Label><input id={`l-b-${i}`} className={`${INPUT} font-mono`} value={l.batch} onChange={(e) => setLine(i, 'batch', e.target.value)} placeholder="по избор" /></div>
                <div><Label htmlFor={`l-x-${i}`}>Годен до</Label><input id={`l-x-${i}`} type="date" className={INPUT} value={l.expiryDate} onChange={(e) => setLine(i, 'expiryDate', e.target.value)} /></div>
              </div>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setLines((ls) => [...ls, { articleId: '', quantity: '', unitPrice: '', batch: '', expiryDate: '' }])} className="mt-3 rounded-full px-4 py-2 text-sm font-semibold text-accent ring-1 ring-accent/40 hover:bg-accent/10">+ Добави ред</button>
        <dl className="mt-4 ml-auto w-full max-w-xs space-y-1.5 border-t border-white/[0.06] pt-4 text-sm">
          <div className="flex justify-between"><dt className="text-neutral-500">Данъчна основа</dt><dd>{formatMoney(totals.net)}</dd></div>
          <div className="flex justify-between"><dt className="text-neutral-500">ДДС {vatRate}%</dt><dd>{formatMoney(totals.vat)}</dd></div>
          <div className="flex justify-between font-display text-base font-bold text-neutral-900"><dt>Общо</dt><dd>{formatMoney(totals.gross)}</dd></div>
        </dl>
      </Section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className="btn-primary px-6 py-3 text-sm disabled:opacity-50">{busy ? 'Записване…' : 'Запази промените'}</button>
        <button type="button" onClick={() => router.push(`/warehouse/invoices/${inv.id}`)} className="rounded-full px-5 py-3 text-sm font-medium text-neutral-600 ring-1 ring-white/10 hover:text-neutral-900">Отказ</button>
        <button type="button" disabled={busy} onClick={remove} className="ml-auto rounded-full px-5 py-3 text-sm font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-50 disabled:opacity-50">Изтрий документа</button>
      </div>
    </form>
  );
}

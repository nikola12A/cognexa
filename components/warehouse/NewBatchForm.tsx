'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useWarehouseStore } from './WarehouseStore';
import { ExpiryBadge, INPUT, Label } from './ui';
import { computeBatches, daysUntil, expiryState, suggestNextBatch } from '@/lib/warehouse/stock';
import { formatMoney, RECEIPT_DOC_TYPES, type ReceiptDocType } from '@/lib/warehouse/types';

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Receive a new batch. Saved as a receiving document (invoice or delivery note),
 * so stock, supplier deliveries and batches keep a single source of truth.
 * Choosing an article pre-fills the form from its previous batch.
 */
export default function NewBatchForm({
  initialArticleId,
  onSaved,
  onCancel,
}: {
  initialArticleId?: string;
  onSaved: (key: string) => void;
  onCancel: () => void;
}) {
  const { articles, counterparties, warehouses, invoices, issues, articleById, addInvoice } = useWarehouseStore();
  const receiving = warehouses.filter((w) => w.active && w.operations.includes('Приемане'));

  const [articleId, setArticleId] = useState(initialArticleId ?? '');
  const [receivedDate, setReceivedDate] = useState(today());
  const [supplierId, setSupplierId] = useState('');
  const [warehouseId, setWarehouseId] = useState(receiving[0]?.id ?? '');
  const [batch, setBatch] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [docType, setDocType] = useState<ReceiptDocType>('Фактура');
  const [docNumber, setDocNumber] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [prefilled, setPrefilled] = useState(false);

  // Pre-fill from the article's previous batch whenever the article (or the date) changes.
  useEffect(() => {
    if (!articleId) return;
    const s = suggestNextBatch(invoices, articleId, receivedDate);
    setSupplierId(s.supplierId ?? counterparties[0]?.id ?? '');
    setUnitPrice(s.unitPrice !== undefined ? String(s.unitPrice) : '');
    setExpiryDate(s.expiryDate ?? '');
    setBatch(s.batch ?? '');
    setPrefilled(Boolean(s.supplierId));
    // invoices intentionally omitted: saving this form must not re-trigger the prefill
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [articleId, receivedDate]);

  const article = articleById(articleId);
  const qty = Number(quantity);
  const price = Number(unitPrice);

  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const errs: string[] = [];
    const b = batch.trim();
    if (!article) errs.push('Изберете артикул.');
    if (!supplierId) errs.push('Изберете доставчик.');
    if (!warehouseId) errs.push('Няма склад, в който е разрешено приемане.');
    if (b && computeBatches(invoices, issues, warehouseId).some((x) => x.articleId === articleId && x.batch.toLowerCase() === b.toLowerCase()))
      errs.push(`Партида „${b}" от този артикул вече съществува в склада.`);
    if (expiryDate && expiryDate < receivedDate) errs.push('Срокът на годност е преди датата на приемане.');
    if (!(qty > 0)) errs.push('Количеството трябва да е по-голямо от 0.');
    if (unitPrice === '' || !(price >= 0)) errs.push('Въведете единична цена без ДДС.');
    setErrors(errs);
    if (errs.length || !article) return;

    const supplier = counterparties.find((c) => c.id === supplierId);
    const due = new Date(receivedDate);
    due.setDate(due.getDate() + (supplier?.paymentTermDays ?? 0));
    setBusy(true);
    try {
      await addInvoice({
      number: docNumber.trim() || `ПР-${receivedDate.replace(/-/g, '')}${b ? `-${b}` : ''}`,
      date: receivedDate,
      dueDate: due.toISOString().slice(0, 10),
      supplierId,
      warehouseId,
      vatRate: article.vatRate,
      lines: [{ articleId, quantity: qty, unitPrice: price, batch: b, expiryDate }],
      source: 'Ръчно въвеждане',
      status: 'Чернова',
      notes: 'Приемане на партида',
      docType,
      });
      onSaved(`${warehouseId}${articleId}${b}`);
    } catch (err) {
      setErrors([(err as Error).message]);
      setBusy(false);
    }
  }

  const state = expiryDate ? expiryState(expiryDate) : null;

  return (
    <form onSubmit={submit} className="surface space-y-5 p-5 sm:p-6" noValidate>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-semibold text-neutral-900">{initialArticleId ? 'Следваща партида' : 'Нова партида'}</h2>
        {prefilled ? <span className="text-xs text-neutral-500">Попълнено от предишната партида — проверете и коригирайте</span> : null}
      </div>

      {errors.length ? (
        <ul role="alert" className="space-y-1 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          {errors.map((x) => <li key={x}>• {x}</li>)}
        </ul>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Label htmlFor="nb-art" required>Артикул</Label>
          <select id="nb-art" className={INPUT} value={articleId} onChange={(e) => setArticleId(e.target.value)}>
            <option value="">— изберете артикул —</option>
            {articles.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor="nb-batch">Номер на партида (по избор)</Label>
          <input id="nb-batch" className={`${INPUT} font-mono`} value={batch} onChange={(e) => setBatch(e.target.value)} placeholder="напр. М-1125" />
        </div>
        <div>
          <Label htmlFor="nb-exp">Годен до (по избор)</Label>
          <input id="nb-exp" type="date" className={INPUT} value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
          {state && expiryDate ? <div className="mt-1.5"><ExpiryBadge expiryDate={expiryDate} days={daysUntil(expiryDate)} state={state} /></div> : null}
        </div>
        <div>
          <Label htmlFor="nb-qty" required>Количество{article ? ` (${article.unit})` : ''}</Label>
          <input id="nb-qty" type="number" min="0" step="any" className={INPUT} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="nb-price" required>Единична цена без ДДС</Label>
          <input id="nb-price" type="number" min="0" step="0.01" className={INPUT} value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} />
          {qty > 0 && price >= 0 && unitPrice !== '' ? <p className="mt-1.5 text-xs text-neutral-500">Стойност: {formatMoney(qty * price)} без ДДС</p> : null}
        </div>
        <div>
          <Label htmlFor="nb-sup" required>Доставчик</Label>
          <select id="nb-sup" className={INPUT} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">— изберете —</option>
            {counterparties.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor="nb-date">Дата на приемане</Label>
          <input id="nb-date" type="date" className={INPUT} value={receivedDate} onChange={(e) => setReceivedDate(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="nb-wh">Склад</Label>
          <select id="nb-wh" className={INPUT} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
            {receiving.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-[auto_1fr] gap-2">
          <div>
            <Label htmlFor="nb-doctype">Документ</Label>
            <select id="nb-doctype" className={INPUT} value={docType} onChange={(e) => setDocType(e.target.value as ReceiptDocType)}>
              {RECEIPT_DOC_TYPES.map((d) => <option key={d}>{d}</option>)}
            </select>
          </div>
          <div>
            <Label htmlFor="nb-doc">Номер на документа</Label>
            <input id="nb-doc" className={`${INPUT} font-mono`} value={docNumber} onChange={(e) => setDocNumber(e.target.value)} placeholder="по избор" />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className="btn-primary px-6 py-2.5 text-sm disabled:opacity-50">{busy ? 'Записване…' : 'Приеми партидата'}</button>
        <button type="button" onClick={onCancel} className="rounded-full px-5 py-2.5 text-sm font-medium text-neutral-600 ring-1 ring-white/10 hover:text-neutral-900">Отказ</button>
      </div>
    </form>
  );
}

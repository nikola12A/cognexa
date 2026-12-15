'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { INPUT, Label, PageHeader, Section, SourceIcon } from '@/components/warehouse/ui';
import Link from 'next/link';
import { formatMoney, invoiceTotals, type InvoiceLine, type InvoiceSource } from '@/lib/warehouse/types';
import type { ExtractedDocument } from '@/lib/warehouse/extract/schema';
import { matchArticle, matchSupplier, normaliseUnit } from '@/lib/warehouse/match';
import { shrinkImage } from '@/lib/warehouse/image';

const MODES: { source: InvoiceSource; title: string; hint: string }[] = [
  { source: 'Снимка', title: 'Снимай фактурата', hint: 'Отваря камерата на телефона' },
  { source: 'Качен файл', title: 'Качи файл', hint: 'PDF или снимка от устройството' },
  { source: 'Ръчно въвеждане', title: 'Въведи ръчно', hint: 'Попълваш полетата сам' },
];

const MAX_BYTES = 20 * 1024 * 1024;
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (iso: string, days: number) => {
  const d = new Date(iso);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

type LineDraft = {
  articleId: string; quantity: string; unitPrice: string; batch: string; expiryDate: string;
  /** What the AI read for this line — kept so an unknown article can be created from it. */
  ai?: { name: string; unit: string; barcode: string; matchedBy?: 'barcode' | 'name' };
};

/** The inbox item this invoice is being confirmed from (?inbox=<id>). */
type InboxRef = { id: string; hasFile: boolean; fileUrl?: string; isImage: boolean; fileName: string };
type InboxItemDto = {
  id: string; status: string; source: 'text' | 'file'; hasFile: boolean; fileUrl?: string; fileName: string;
  mimeType: string | null; receiptId: string | null; extracted: ExtractedDocument | null; warnings: string[];
};
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ReadState = { status: 'idle' } | { status: 'reading' } | { status: 'done'; warnings: string[]; gross: number | null } | { status: 'error'; message: string };
const EMPTY_LINE: LineDraft = { articleId: '', quantity: '1', unitPrice: '', batch: '', expiryDate: '' };

export default function NewInvoicePage() {
  const router = useRouter();
  const { counterparties, warehouses, articles, articleById, addInvoice, addArticle, addCounterparty } = useWarehouseStore();
  const activeArticles = articles.filter((a) => a.active);
  const suppliers = counterparties.filter((c) => c.active);

  const [mode, setMode] = useState<InvoiceSource | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [number, setNumber] = useState('');
  const [date, setDate] = useState(today());
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? '');
  const [dueDate, setDueDate] = useState(addDays(today(), suppliers[0]?.paymentTermDays ?? 30));
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? '');
  const [vatRate, setVatRate] = useState('20');
  const [lines, setLines] = useState<LineDraft[]>([{ ...EMPTY_LINE }]);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [read, setRead] = useState<ReadState>({ status: 'idle' });
  /** A supplier the AI read that is not in our list yet. */
  const [newSupplier, setNewSupplier] = useState<ExtractedDocument['supplier'] | null>(null);
  const [inbox, setInbox] = useState<InboxRef | null>(null);
  const [inboxNotice, setInboxNotice] = useState<{ text: string; receiptId?: string | null } | null>(null);

  // The due date follows the supplier's payment term until the user edits it.
  const [dueTouched, setDueTouched] = useState(false);
  useEffect(() => {
    if (dueTouched) return;
    const term = counterparties.find((c) => c.id === supplierId)?.paymentTermDays ?? 30;
    setDueDate(addDays(date, term));
  }, [supplierId, date, dueTouched, counterparties]);

  // The preview's object URL is revoked when it is replaced or the page is left.
  const ownedUrl = useRef<string | null>(null);
  useEffect(() => () => { if (ownedUrl.current) URL.revokeObjectURL(ownedUrl.current); }, []);

  function pick(f: File | undefined) {
    setFileError(null);
    if (!f) return;
    if (f.size > MAX_BYTES) return setFileError('Файлът е над 20 MB.');
    if (!f.type.startsWith('image/') && f.type !== 'application/pdf') return setFileError('Позволени са снимки и PDF.');
    if (ownedUrl.current) URL.revokeObjectURL(ownedUrl.current);
    const url = f.type.startsWith('image/') ? URL.createObjectURL(f) : null;
    ownedUrl.current = url;
    setFile(f);
    setPreview(url);
    void readDocument(f);
  }

  /** Send the photo / PDF to the AI reader and fill the form from its answer. */
  async function readDocument(f: File) {
    setRead({ status: 'reading' });
    try {
      const upload = await shrinkImage(f);
      if (upload.size > 4 * 1024 * 1024) {
        setRead({ status: 'error', message: 'Файлът е над 4 MB и не може да бъде прочетен автоматично. Попълнете ръчно или качете по-малък файл.' });
        return;
      }
      const body = new FormData();
      body.append('file', upload);
      const res = await fetch('/api/warehouse/extract', { method: 'POST', body });
      const data = (await res.json().catch(() => null)) as { document?: ExtractedDocument; error?: string } | null;
      if (!res.ok || !data?.document) {
        setRead({ status: 'error', message: data?.error ?? 'Документът не можа да бъде прочетен.' });
        return;
      }
      apply(data.document);
    } catch {
      setRead({ status: 'error', message: 'Няма връзка със сървъра. Опитайте пак или попълнете ръчно.' });
    }
  }

  function apply(doc: ExtractedDocument) {
    if (doc.number) setNumber(doc.number);
    if (doc.date) setDate(doc.date);
    if (doc.dueDate) { setDueDate(doc.dueDate); setDueTouched(true); }
    if (doc.vatRate !== null) setVatRate(String(doc.vatRate));
    const sup = matchSupplier(doc.supplier, counterparties);
    if (sup) { setSupplierId(sup.id); setNewSupplier(null); }
    else {
      // Never leave a default supplier selected for an unknown one: the user must decide.
      setSupplierId('');
      if (doc.supplier.name || doc.supplier.eik) setNewSupplier(doc.supplier);
    }
    if (doc.lines.length) {
      setLines(doc.lines.map((l) => {
        const active = articles.filter((a) => a.active);
        // The AI's pick from OUR list (exact name) wins over the deterministic name match; still a proposal.
        const ours = l.ourArticle ? active.find((a) => a.name.trim().toLowerCase() === l.ourArticle!.trim().toLowerCase()) : undefined;
        const m = ours ? { article: ours, score: 1, by: 'name' as const } : matchArticle({ name: l.name, barcode: l.barcode }, active);
        return {
          articleId: m?.article.id ?? '',
          quantity: l.quantity !== null ? String(l.quantity) : '',
          unitPrice: l.unitPriceNet !== null ? String(l.unitPriceNet) : '',
          batch: l.batch ?? '',
          expiryDate: l.expiryDate ?? '',
          ai: { name: l.name, unit: normaliseUnit(l.unit), barcode: l.barcode ?? '', matchedBy: m?.by },
        };
      }));
    }
    setRead({ status: 'done', warnings: doc.warnings, gross: doc.totals.gross });
  }

  // From the „Входяща кутия“ (?inbox=<id>): load the item and fill the form with the EXISTING apply().
  // Read from window.location rather than useSearchParams, so the page needs no Suspense boundary.
  const inboxLoaded = useRef(false);
  useEffect(() => {
    if (inboxLoaded.current) return;
    inboxLoaded.current = true;
    const id = new URLSearchParams(window.location.search).get('inbox');
    if (!id) return;
    if (!UUID_RE.test(id)) { setInboxNotice({ text: 'Невалидна връзка към Входящата кутия.' }); return; }
    void (async () => {
      try {
        const res = await fetch(`/api/warehouse/inbox/${id}`, { cache: 'no-store' });
        const data = (await res.json().catch(() => null)) as { item?: InboxItemDto; error?: string } | null;
        if (!res.ok || !data?.item) { setInboxNotice({ text: data?.error ?? 'Записът от Входящата кутия не е намерен.' }); return; }
        const item = data.item;
        if (item.status !== 'awaiting_confirmation') {
          setInboxNotice({
            text: item.status === 'confirmed'
              ? 'Този запис от Входящата кутия вече е потвърден като фактура.'
              : 'Този запис от Входящата кутия не чака потвърждение (отхвърлен или с друг вид).',
            receiptId: item.receiptId,
          });
          return;
        }
        const isImage = (item.mimeType ?? '').startsWith('image/');
        setInbox({ id: item.id, hasFile: item.hasFile, fileUrl: item.fileUrl, isImage, fileName: item.fileName });
        setMode(item.source === 'text' && !item.fileName ? 'Ръчно въвеждане' : isImage ? 'Снимка' : 'Качен файл');
        if (item.extracted) apply(item.extracted);
        else setRead({ status: 'done', warnings: item.warnings.length ? item.warnings : ['Няма разпознати данни — попълнете ръчно.'], gross: null });
      } catch {
        setInboxNotice({ text: 'Няма връзка със сървъра. Опитайте пак.' });
      }
    })();
    // apply() reads the store's lists, which are loaded before this page renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Disables the inline „create" buttons while one is being written. */
  const [creating, setCreating] = useState(false);

  async function createSupplierFromDocument() {
    if (!newSupplier || creating) return;
    setCreating(true);
    try {
    const id = await addCounterparty({
      personType: 'Юридическо лице', role: 'Доставчик', name: newSupplier.name ?? 'Нов доставчик',
      eik: newSupplier.eik ?? '', vatNumber: newSupplier.vatNumber ?? '', country: 'България',
      city: newSupplier.city ?? '', address: newSupplier.address ?? '', correspondenceAddress: '',
      representative: '', phone: '', email: '', website: '', contactPerson: '', bank: '',
      iban: newSupplier.iban ?? '', bic: '', currency: 'EUR', paymentMethod: 'Банков превод',
      paymentTermDays: 30, priceList: 'Стандартна', discountPercent: 0, creditLimit: 0,
      notes: 'Създадена от разпозната фактура — допълнете данните.', active: true,
    });
    setSupplierId(id);
    setNewSupplier(null);
    } catch (err) {
      setErrors([(err as Error).message]);
    } finally {
      setCreating(false);
    }
  }

  /** Create catalogue articles for the given lines, with unique НОВ-### codes. */
  async function createArticlesForLines(indexes: number[]) {
    if (creating) return;
    setCreating(true);
    const taken = new Set(articles.map((a) => a.code));
    const usedBarcodes = new Set(articles.map((a) => a.barcode).filter(Boolean));
    let k = articles.length + 1;
    const created = new Map<number, string>();
    for (const n of indexes) {
      const ai = lines[n]?.ai;
      if (!ai || lines[n].articleId) continue;
      while (taken.has(`НОВ-${String(k).padStart(3, '0')}`)) k++;
      const code = `НОВ-${String(k).padStart(3, '0')}`;
      taken.add(code);
      // Only a well-formed EAN (8 or 13 digits) that no other article has; otherwise none.
      const barcode = /^(\d{8}|\d{13})$/.test(ai.barcode) && !usedBarcodes.has(ai.barcode) ? ai.barcode : '';
      if (barcode) usedBarcodes.add(barcode);
      try {
        // One at a time: each write refreshes the shared state.
        created.set(n, await addArticle({
          code, barcode, name: ai.name.slice(0, 200), category: 'Други храни', unit: ai.unit,
          vatRate: vatRate === '' ? 20 : Number(vatRate), minStock: 0, storage: 'Сухо, стайна температура', active: true,
        }));
      } catch (err) {
        setErrors([`„${ai.name}": ${(err as Error).message}`]);
        break;
      }
    }
    setLines((p) => p.map((x, j) => (created.has(j) ? { ...x, articleId: created.get(j)! } : x)));
    setCreating(false);
  }

  function createArticleForLine(n: number) {
    void createArticlesForLines([n]);
  }

  function createAllMissingArticles() {
    void createArticlesForLines(lines.map((_, n) => n));
  }

  function choose(source: InvoiceSource) {
    setMode(source);
    if (source === 'Снимка') cameraRef.current?.click();
    if (source === 'Качен файл') fileRef.current?.click();
  }

  const parsedLines: InvoiceLine[] = lines.map((l) => ({
    articleId: l.articleId,
    quantity: Number(l.quantity),
    unitPrice: Number(l.unitPrice),
    batch: l.batch.trim(),
    expiryDate: l.expiryDate,
  }));
  const totals = invoiceTotals({ lines: parsedLines.filter((l) => Number.isFinite(l.quantity * l.unitPrice)), vatRate: Number(vatRate) || 0 });

  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const errs: string[] = [];
    if (!number.trim()) errs.push('Въведете номер на фактурата.');
    if (!supplierId) errs.push('Изберете доставчик.');
    if (mode !== 'Ръчно въвеждане' && !file && !inbox) errs.push('Прикачете снимка или файл на фактурата.');
    parsedLines.forEach((l, n) => {
      if (!l.articleId) errs.push(`Ред ${n + 1}: изберете артикул.`);
      if (l.expiryDate && l.expiryDate < date) errs.push(`Ред ${n + 1}: срокът на годност е преди датата на доставката.`);
      if (!(l.quantity > 0)) errs.push(`Ред ${n + 1}: количеството трябва да е по-голямо от 0.`);
      if (!(l.unitPrice >= 0) || lines[n].unitPrice === '') errs.push(`Ред ${n + 1}: въведете единична цена.`);
    });
    setErrors(errs);
    if (errs.length) return;
    setSaving(true);
    if (inbox) {
      try {
        // From the inbox: no file in the form — the server copies the inbox original and the
        // database refuses a second confirmation of the same item (the 409 message is shown).
        const { id, fileWarning } = await addInvoice(
          {
            number: number.trim(), date, dueDate, supplierId, warehouseId, vatRate: Number(vatRate) || 0,
            lines: parsedLines, source: mode ?? 'Ръчно въвеждане', status: 'Чернова', notes: notes.trim(), docType: 'Фактура',
          },
          null,
          { inboxItemId: inbox.id },
        );
        if (fileWarning) window.alert(fileWarning);
        router.push(`/warehouse/invoices/${id}?from=inbox`);
      } catch (err) {
        setErrors([(err as Error).message]);
        setSaving(false);
      }
      return;
    }
    try {
      // The original is archived: photos as the shrunk JPEG (sharp enough to read,
      // under the 4.5 MB request limit), PDFs as they are if they fit.
      let upload: File | null = file ? await shrinkImage(file) : null;
      let skipped = false;
      if (upload && upload.size > 4 * 1024 * 1024) {
        upload = null;
        skipped = true;
      }
      const { id, fileWarning } = await addInvoice(
        {
          number: number.trim(), date, dueDate, supplierId, warehouseId, vatRate: Number(vatRate) || 0,
          lines: parsedLines, source: mode ?? 'Ръчно въвеждане', status: 'Чернова', notes: notes.trim(), docType: 'Фактура',
        },
        upload,
      );
      const warning = fileWarning ?? (skipped ? 'Фактурата е записана, но файлът е над 4 MB и не е запазен.' : null);
      if (warning) window.alert(warning);
      router.push(`/warehouse/invoices/${id}`);
    } catch (err) {
      setErrors([(err as Error).message]);
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        back={inbox || inboxNotice ? { href: '/inbox', label: 'Входяща кутия' } : { href: '/warehouse/invoices', label: 'Фактури' }}
        eyebrow="Нова фактура"
        title={inbox ? 'Потвърди фактура' : 'Добави фактура'}
        description={inbox ? 'Данните са разпознати от Входящата кутия.' : 'Изберете как да въведете фактурата.'}
      />

      {inbox ? (
        <p role="status" className="rounded-2xl bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 ring-1 ring-amber-800/30">
          От Входяща кутия — проверете всяко поле преди „Запази“. Нищо не влиза в склада, докато не натиснете бутона.
        </p>
      ) : null}
      {inboxNotice ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-800/30">
          <span>{inboxNotice.text}</span>
          {inboxNotice.receiptId ? <Link href={`/warehouse/invoices/${inboxNotice.receiptId}`} className="font-semibold underline">Виж фактурата</Link> : null}
          <Link href="/inbox" className="font-semibold underline">Към Входяща кутия</Link>
        </div>
      ) : null}

      {/* Hidden pickers. `capture` opens the rear camera on phones; on a desktop it falls back to a file dialog. */}
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />

      <div className={`grid gap-3 sm:grid-cols-3 ${inbox || inboxNotice ? 'hidden' : ''}`}>
        {MODES.map((m, i) => {
          const on = mode === m.source;
          return (
            <button
              key={m.source}
              type="button"
              onClick={() => choose(m.source)}
              aria-pressed={on}
              className={`group relative flex items-center gap-4 overflow-hidden rounded-2xl border p-4 text-left transition-all sm:flex-col sm:items-start ${
                on ? 'border-accent bg-indigo-50 shadow-[0_0_0_4px_rgb(124_92_255/0.15)]' : 'border-white/[0.07] bg-surface/70 hover:border-white/15'
              }`}
            >
              <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-0.5 ${['bg-[#7c5cff]', 'bg-[#f59e0b]', 'bg-[#22c55e]'][i]}`} />
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/5 text-neutral-900 ring-1 ring-white/10">
                <SourceIcon source={m.source} className="h-6 w-6" />
              </span>
              <span>
                <span className="block font-semibold text-neutral-900">{m.title}</span>
                <span className="block text-xs text-neutral-500">{m.hint}</span>
              </span>
            </button>
          );
        })}
      </div>

      {fileError ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{fileError}</p> : null}

      {mode ? (
        <form onSubmit={submit} className="space-y-5" noValidate>
          {inbox && mode !== 'Ръчно въвеждане' ? (
            <Section title="Прикачен документ (от Входящата кутия)">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                {inbox.hasFile && inbox.isImage && inbox.fileUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL behind an admin-only redirect
                  <img src={inbox.fileUrl} alt="Преглед на фактурата" className="max-h-80 rounded-xl object-contain ring-1 ring-white/10" />
                ) : (
                  <span className="grid h-24 w-20 place-items-center rounded-xl bg-white/5 font-mono text-xs text-neutral-500 ring-1 ring-white/10">
                    {inbox.hasFile ? 'PDF' : 'ТЕКСТ'}
                  </span>
                )}
                <div className="space-y-2 text-sm">
                  <p className="font-medium break-all text-neutral-900">{inbox.fileName || 'Текст от Входящата кутия'}</p>
                  {inbox.hasFile && inbox.fileUrl ? (
                    <a href={inbox.fileUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">Отвори оригинала</a>
                  ) : null}
                  <ReadStatus read={read} onRetry={() => undefined} hideRetry />
                </div>
              </div>
            </Section>
          ) : inbox ? (
            <ReadStatus read={read} onRetry={() => undefined} hideRetry />
          ) : mode !== 'Ръчно въвеждане' ? (
            <Section title="Прикачен документ">
              {file ? (
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                  {preview ? (
                    // eslint-disable-next-line @next/next/no-img-element -- object URL of a local upload
                    <img src={preview} alt="Преглед на фактурата" className="max-h-80 rounded-xl object-contain ring-1 ring-white/10" />
                  ) : (
                    <span className="grid h-24 w-20 place-items-center rounded-xl bg-white/5 font-mono text-xs text-neutral-500 ring-1 ring-white/10">PDF</span>
                  )}
                  <div className="space-y-2 text-sm">
                    <p className="font-medium break-all text-neutral-900">{file.name}</p>
                    <p className="text-neutral-500">{(file.size / 1024).toFixed(0)} KB</p>
                    <button type="button" onClick={() => choose(mode)} className="text-accent hover:underline">Смени</button>
                    <ReadStatus read={read} onRetry={() => file && readDocument(file)} />
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => choose(mode)} className="w-full rounded-2xl border-2 border-dashed border-indigo-200 px-6 py-10 text-sm text-neutral-600 hover:border-indigo-300">
                  {mode === 'Снимка' ? 'Натиснете, за да снимате фактурата' : 'Натиснете, за да изберете файл'}
                </button>
              )}
            </Section>
          ) : null}

          {newSupplier ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-800/30">
              <p className="min-w-0">
                Доставчикът от документа не е в списъка: <strong>{newSupplier.name ?? '—'}</strong>
                {newSupplier.eik ? <> · ЕИК <span className="font-mono">{newSupplier.eik}</span></> : null}
              </p>
              <button type="button" onClick={() => void createSupplierFromDocument()} disabled={creating} className="disabled:opacity-50 rounded-full bg-amber-800/20 px-4 py-1.5 font-semibold hover:bg-amber-800/30">
                Добави като нова фирма
              </button>
            </div>
          ) : null}

          {errors.length ? (
            <ul role="alert" className="space-y-1 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
              {errors.map((x) => <li key={x}>• {x}</li>)}
            </ul>
          ) : null}

          <Section title="01 / Данни за фактурата">
            <div className="grid gap-4 sm:grid-cols-2">
              <div><Label htmlFor="i-num" required>Номер на фактура</Label><input id="i-num" inputMode="numeric" className={`${INPUT} font-mono`} value={number} onChange={(e) => setNumber(e.target.value)} placeholder="0000000000" /></div>
              <div><Label htmlFor="i-date">Дата</Label><input id="i-date" type="date" className={INPUT} value={date} onChange={(e) => setDate(e.target.value)} /></div>
              <div>
                <Label htmlFor="i-sup" required>Доставчик</Label>
                <select id="i-sup" className={INPUT} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">— изберете доставчик —</option>
                  {suppliers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.eik})</option>)}
                </select>
              </div>
              <div><Label htmlFor="i-due">Падеж</Label><input id="i-due" type="date" className={INPUT} value={dueDate} onChange={(e) => { setDueTouched(true); setDueDate(e.target.value); }} /></div>
              <div>
                <Label htmlFor="i-wh">Склад получател</Label>
                <select id="i-wh" className={INPUT} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                  {warehouses.filter((w) => w.active).map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
                </select>
              </div>
              <div>
                <Label htmlFor="i-vat">ДДС ставка</Label>
                <select id="i-vat" className={INPUT} value={vatRate} onChange={(e) => setVatRate(e.target.value)}>
                  <option value="20">20%</option><option value="9">9%</option><option value="0">0%</option>
                </select>
              </div>
            </div>
          </Section>

          <Section title="02 / Артикули">
            <div className="space-y-3">
              {lines.map((l, n) => {
                const upd = (k: keyof LineDraft) => (v: string) => setLines((p) => p.map((x, j) => (j === n ? { ...x, [k]: v } : x)));
                return (
                  <div key={n} className="grid grid-cols-6 gap-2 rounded-xl bg-white/[0.02] p-3 ring-1 ring-white/[0.06] sm:grid-cols-12">
                    <select aria-label={`Артикул, ред ${n + 1}`} className={`${INPUT} col-span-6 sm:col-span-5`} value={l.articleId} onChange={(e) => upd('articleId')(e.target.value)}>
                      <option value="">— изберете артикул —</option>
                      {activeArticles.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                    </select>
                    <div className="relative col-span-3 sm:col-span-2">
                      <input aria-label={`Количество, ред ${n + 1}`} placeholder="К-во" type="number" min="0" step="any" className={`${INPUT} pr-12`} value={l.quantity} onChange={(e) => upd('quantity')(e.target.value)} />
                      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-neutral-500">{articleById(l.articleId)?.unit ?? ''}</span>
                    </div>
                    <input aria-label={`Цена без ДДС, ред ${n + 1}`} placeholder="Цена без ДДС" type="number" min="0" step="0.01" className={`${INPUT} col-span-3 sm:col-span-2`} value={l.unitPrice} onChange={(e) => upd('unitPrice')(e.target.value)} />
                    <div className="col-span-6 flex items-center justify-between gap-2 sm:col-span-3 sm:justify-end">
                      <span className="text-sm font-medium text-neutral-900">{formatMoney((Number(l.quantity) || 0) * (Number(l.unitPrice) || 0))}</span>
                      {lines.length > 1 ? (
                        <button type="button" aria-label={`Премахни ред ${n + 1}`} onClick={() => setLines((p) => p.filter((_, j) => j !== n))} className="grid h-8 w-8 place-items-center rounded-full text-neutral-500 hover:bg-red-50 hover:text-red-700">×</button>
                      ) : null}
                    </div>
                    <input aria-label={`Партида, ред ${n + 1}`} placeholder="Партида (по избор)" className={`${INPUT} col-span-3 font-mono sm:col-span-5`} value={l.batch} onChange={(e) => upd('batch')(e.target.value)} />
                    <label className="col-span-3 sm:col-span-4">
                      <span className="sr-only">Годен до, ред {n + 1}</span>
                      <input aria-label={`Годен до, ред ${n + 1}`} type="date" className={INPUT} value={l.expiryDate} onChange={(e) => upd('expiryDate')(e.target.value)} />
                    </label>
                    <span className="col-span-6 self-center text-xs text-neutral-500 sm:col-span-3">Партида и срок — по избор</span>
                    {l.ai ? (
                      <div className="col-span-6 flex flex-wrap items-center gap-2 text-xs sm:col-span-12">
                        <span className="text-neutral-500">Разпознато: „{l.ai.name}"</span>
                        {l.articleId ? (
                          <span className="text-green-700">✓ {l.ai.matchedBy === 'barcode' ? 'по баркод' : l.ai.matchedBy === 'name' ? 'по име — проверете' : 'избран'}</span>
                        ) : (
                          <button type="button" onClick={() => createArticleForLine(n)} disabled={creating} className="disabled:opacity-50 rounded-full px-3 py-1 font-semibold text-accent ring-1 ring-indigo-200 hover:bg-indigo-50">
                            + Създай като нов артикул
                          </button>
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}
              <div className="flex flex-wrap gap-4">
                <button type="button" onClick={() => setLines((p) => [...p, { ...EMPTY_LINE }])} className="text-sm font-medium text-accent hover:underline">+ Добави ред</button>
                {lines.filter((l) => !l.articleId && l.ai).length > 1 ? (
                  <button type="button" onClick={createAllMissingArticles} className="text-sm font-medium text-accent hover:underline">
                    + Създай всички нови артикули ({lines.filter((l) => !l.articleId && l.ai).length})
                  </button>
                ) : null}
                <Link href="/warehouse/products?new=1" className="text-sm text-neutral-500 hover:text-neutral-900">Няма го в списъка? Нов артикул →</Link>
              </div>
            </div>
            <dl className="mt-5 ml-auto w-full max-w-xs space-y-1.5 border-t border-white/[0.06] pt-4 text-sm">
              <div className="flex justify-between"><dt className="text-neutral-500">Данъчна основа</dt><dd>{formatMoney(totals.net)}</dd></div>
              <div className="flex justify-between"><dt className="text-neutral-500">ДДС {vatRate}%</dt><dd>{formatMoney(totals.vat)}</dd></div>
              <div className="flex justify-between font-display text-base font-bold text-neutral-900"><dt>Общо</dt><dd>{formatMoney(totals.gross)}</dd></div>
              {read.status === 'done' && read.gross !== null ? (
                <div className={`flex justify-between text-xs ${Math.abs(read.gross - totals.gross) > 0.05 ? 'text-amber-800' : 'text-green-700'}`}>
                  <dt>Общо във фактурата</dt>
                  <dd>{formatMoney(read.gross)} {Math.abs(read.gross - totals.gross) > 0.05 ? '— разлика, проверете' : '✓'}</dd>
                </div>
              ) : null}
            </dl>
          </Section>

          <Section title="03 / Забележка">
            <textarea aria-label="Забележка" rows={2} className={INPUT} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Партида, срок на годност, друго…" />
          </Section>

          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={read.status === 'reading' || saving || creating} className="btn-primary px-6 py-3 text-sm disabled:opacity-50">{saving ? 'Записване…' : 'Запази и заскладай'}</button>
            <button type="button" onClick={() => router.push('/warehouse/invoices')} className="rounded-full px-5 py-3 text-sm font-medium text-neutral-600 ring-1 ring-white/10 hover:text-neutral-900">Отказ</button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

function ReadStatus({ read, onRetry, hideRetry }: { read: ReadState; onRetry: () => void; hideRetry?: boolean }) {
  if (read.status === 'reading')
    return (
      <p className="flex items-center gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-xs text-neutral-800 ring-1 ring-indigo-100" aria-live="polite">
        <span className="h-2 w-2 animate-pulse rounded-full bg-accent" /> AI чете документа… (10–30 секунди)
      </p>
    );
  if (read.status === 'error')
    return (
      <div className="space-y-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 ring-1 ring-red-200" role="alert">
        <p>{read.message}</p>
        <button type="button" onClick={onRetry} className="font-semibold underline">Опитай пак</button>
      </div>
    );
  if (read.status === 'done')
    return (
      <div className="space-y-1 rounded-xl bg-green-100 px-3 py-2 text-xs text-green-700 ring-1 ring-green-200" aria-live="polite">
        <p className="font-semibold">✓ Документът е прочетен — проверете полетата по-долу, преди да запазите.</p>
        {read.warnings.length ? (
          <ul className="space-y-0.5 text-amber-800">
            {read.warnings.map((w) => <li key={w}>• {w}</li>)}
          </ul>
        ) : null}
        {hideRetry ? null : <button type="button" onClick={onRetry} className="text-neutral-600 underline">Прочети отново</button>}
      </div>
    );
  return null;
}

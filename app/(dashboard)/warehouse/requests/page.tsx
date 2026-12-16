'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { Badge, EditButton, INPUT, Label, PageHeader } from '@/components/warehouse/ui';
import { computeBatches, stockByArticle, suggestNextBatch } from '@/lib/warehouse/stock';
import { formatQty } from '@/lib/warehouse/supplies';
import { formatMoney, REQUEST_STATUSES, type Article, type Counterparty, type PurchaseRequest, type RequestStatus } from '@/lib/warehouse/types';

/**
 * Заявки. A storekeeper (usually on the guest login) asks for an article to be
 * ordered; the admin orders it from a supplier or rejects it, and later marks it
 * received. Guests see the list and where each request stands, without the actions.
 */

const TONE: Record<RequestStatus, 'amber' | 'violet' | 'red' | 'green'> = {
  'Чакаща': 'amber', 'Поръчана': 'violet', 'Отхвърлена': 'red', 'Получена': 'green',
};
const PLURAL: Record<RequestStatus, string> = { 'Чакаща': 'Чакащи', 'Поръчана': 'Поръчани', 'Отхвърлена': 'Отхвърлени', 'Получена': 'Получени' };

const bgDateTime = (iso: string) =>
  new Date(iso).toLocaleString('bg-BG', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const bgDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('bg-BG');
const orderNumber = (r: PurchaseRequest) => `З-${r.createdAt.slice(0, 10).replace(/-/g, '')}-${r.id.slice(0, 4).toUpperCase()}`;

export default function RequestsPage() {
  const { requests, articles, warehouses, counterparties, invoices, issues, readOnly } = useWarehouseStore();
  const [filter, setFilter] = useState<RequestStatus | ''>('Чакаща');
  const stock = useMemo(() => stockByArticle(computeBatches(invoices, issues)), [invoices, issues]);

  // A link to one request (#id from an article's badge) shows it whatever the filter.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    const r = id && requests.find((x) => x.id === id);
    if (r) {
      setFilter(r.status);
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'center' }));
    }
    // only on arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const count = (s: RequestStatus) => requests.filter((r) => r.status === s).length;
  const shown = requests.filter((r) => !filter || r.status === filter);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Склад / Заявки"
        title="Заявки за поръчка"
        description={
          readOnly
            ? 'Тук виждате докъде е стигнала всяка заявка. Нова заявка се прави от бутона „Заявка" на артикула в Наличности.'
            : 'Склададжиите заявяват какво свършва, а артикулите под минимума се заявяват сами (⚡ Автоматична). Одобрете заявката и изберете доставчик, за да се поръча, или я отхвърлете с причина.'
        }
        action={
          <Link href="/warehouse/stock" className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm">
            <span aria-hidden="true" className="text-base leading-none">+</span> Нова заявка
          </Link>
        }
      />

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Статус">
        {[...REQUEST_STATUSES, ''].map((s) => {
          const on = filter === s;
          const label = s ? `${PLURAL[s as RequestStatus]} (${count(s as RequestStatus)})` : `Всички (${requests.length})`;
          return (
            <button
              key={s || 'all'}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setFilter(s as RequestStatus | '')}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition-colors ${on ? 'bg-accent text-white ring-accent' : 'text-neutral-600 ring-white/10 hover:ring-white/20'}`}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className="grid gap-4">
        {shown.map((r) => {
          const a = articles.find((x) => x.id === r.articleId);
          if (!a) return null;
          const st = stock.get(a.id);
          const sellable = st ? st.available - st.expired : 0;
          return (
            <RequestCard
              key={r.id}
              r={r}
              article={a}
              sellable={sellable}
              warehouse={warehouses.find((w) => w.id === r.warehouseId)}
              supplier={counterparties.find((c) => c.id === r.supplierId)}
              readOnly={readOnly}
              suggestion={suggestNextBatch(invoices, a.id, new Date().toISOString().slice(0, 10))}
              counterparties={counterparties.filter((c) => c.active)}
            />
          );
        })}
        {shown.length === 0 ? (
          <p className="surface p-8 text-center text-sm text-neutral-500">
            {filter === 'Чакаща' ? 'Няма заявки, които чакат одобрение.' : 'Няма заявки тук.'}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function RequestCard({
  r, article, sellable, warehouse, supplier, readOnly, suggestion, counterparties,
}: {
  r: PurchaseRequest;
  article: Article;
  sellable: number;
  warehouse?: { code: string; name: string };
  supplier?: Counterparty;
  readOnly: boolean;
  suggestion: { supplierId?: string; unitPrice?: number };
  counterparties: Counterparty[];
}) {
  const { decideRequest, withdrawRequest } = useWarehouseStore();
  const [mode, setMode] = useState<'' | 'order' | 'reject' | 'edit'>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(d: Parameters<typeof decideRequest>[1]) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await decideRequest(r.id, d);
      setMode('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const qty = r.orderedQuantity ?? r.quantity;

  return (
    <article id={r.id} className="surface scroll-mt-24 overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <p className="font-mono text-xs font-semibold text-accent">{orderNumber(r)} · {article.code}</p>
          <h2 className="font-semibold text-neutral-900">{article.name}</h2>
          {!readOnly && r.eventId ? (
            <Link href={`/inbox/${r.eventId}/event`} className="text-sm font-semibold text-accent hover:underline">Виж събитието →</Link>
          ) : null}
          <p className="mt-1 text-xs text-neutral-500">
            Заявил: <strong className="text-neutral-700">{r.requestedBy}</strong>
            {r.requestedRole === 'guest' ? ' (склад)' : r.requestedRole === 'admin' ? ' (админ)' : ''} · {bgDateTime(r.createdAt)} · {warehouse ? `${warehouse.code} ${warehouse.name}` : '—'}
          </p>
        </div>
        <div className="ml-auto text-right">
          <span className="flex flex-wrap justify-end gap-1.5">
            {r.requestedRole === 'system' ? <Badge tone="amber">⚡ Автоматична</Badge> : null}
            <Badge tone={TONE[r.status]}>{r.status}</Badge>
          </span>
          <p className="mt-1.5 font-display text-xl font-bold text-neutral-900">
            {formatQty(qty)} <span className="text-sm font-normal text-neutral-500">{article.unit}</span>
          </p>
          {r.orderedQuantity !== null && r.orderedQuantity !== r.quantity ? (
            <p className="text-xs text-neutral-500">заявени {formatQty(r.quantity)}</p>
          ) : null}
        </div>
      </div>

      <div className="space-y-2 border-t border-white/[0.06] px-5 py-3 text-sm sm:px-6">
        <p className="text-neutral-600">
          Наличност сега: <strong className={sellable < article.minStock ? 'text-[#fbbf24]' : 'text-neutral-900'}>{formatQty(sellable)} {article.unit}</strong>
          {' '}· минимум {formatQty(article.minStock)} {article.unit}
        </p>
        {r.note ? <p className="text-neutral-600">Бележка: <span className="text-neutral-900">{r.note}</span></p> : null}
        {r.status === 'Отхвърлена' ? (
          <p className="text-red-700">Отхвърлена{r.decidedAt ? ` на ${bgDateTime(r.decidedAt)}` : ''}: {r.decisionNote}</p>
        ) : null}
        {(r.status === 'Поръчана' || r.status === 'Получена') && supplier ? (
          <OrderSummary r={r} article={article} supplier={supplier} unitPrice={supplier.id === suggestion.supplierId ? suggestion.unitPrice : undefined} readOnly={readOnly} />
        ) : null}
        {r.status === 'Получена' && r.receivedAt ? <p className="text-[#4ade80]">✓ Получена на {bgDateTime(r.receivedAt)}</p> : null}
      </div>

      {/* Correcting a request still waiting — the person who sent it (staff) or the admin. */}
      {r.status === 'Чакаща' && !r.forEvent && mode !== 'order' && mode !== 'reject' ? (
        <div className="border-t border-white/[0.06] px-5 py-3 sm:px-6">
          {mode === 'edit' ? (
            <RequestEditForm r={r} unit={article.unit} onDone={() => setMode('')} />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <EditButton onClick={() => setMode('edit')} label="Поправи заявката" />
              {r.requestedRole !== 'system' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    if (!window.confirm('Да оттегля ли заявката?')) return;
                    setBusy(true);
                    setError(null);
                    try {
                      await withdrawRequest(r.id);
                    } catch (err) {
                      setError((err as Error).message);
                      setBusy(false);
                    }
                  }}
                  className="rounded-full px-3 py-1 text-xs font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-50 disabled:opacity-50"
                >
                  Оттегли
                </button>
              ) : null}
              {readOnly && error ? <p role="alert" className="w-full rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p> : null}
            </div>
          )}
        </div>
      ) : null}

      {!readOnly && mode !== 'edit' && (r.status === 'Чакаща' || r.status === 'Поръчана') ? (
        <div className="border-t border-white/[0.06] px-5 py-3 sm:px-6">
          {error ? <p role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p> : null}
          {r.status === 'Чакаща' && mode === '' ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setMode('order')} className="btn-primary px-5 py-2 text-sm">Одобри и поръчай</button>
              <button type="button" onClick={() => setMode('reject')} className="rounded-full px-5 py-2 text-sm font-medium text-red-700 ring-1 ring-red-200 hover:bg-red-50">Отхвърли</button>
            </div>
          ) : null}
          {r.status === 'Чакаща' && mode === 'order' ? (
            <OrderForm r={r} article={article} counterparties={counterparties} suggestion={suggestion} busy={busy} onCancel={() => setMode('')} onSubmit={act} />
          ) : null}
          {r.status === 'Чакаща' && mode === 'reject' ? (
            <RejectForm busy={busy} onCancel={() => setMode('')} onSubmit={(decisionNote) => act({ status: 'Отхвърлена', decisionNote })} />
          ) : null}
          {r.status === 'Поръчана' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={busy} onClick={() => act({ status: 'Получена' })} className="btn-primary px-5 py-2 text-sm disabled:opacity-50">
                {busy ? 'Записване…' : 'Стоката пристигна'}
              </button>
              <Link href="/warehouse/invoices/new" className="rounded-full px-5 py-2 text-sm font-medium text-neutral-700 ring-1 ring-white/10 hover:text-neutral-900">
                Заприходи фактурата →
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function OrderForm({
  r, article, counterparties, suggestion, busy, onCancel, onSubmit,
}: {
  r: PurchaseRequest;
  article: Article;
  counterparties: Counterparty[];
  suggestion: { supplierId?: string; unitPrice?: number };
  busy: boolean;
  onCancel: () => void;
  onSubmit: (d: { status: 'Поръчана'; supplierId: string; orderedQuantity: number; expectedDate: string; decisionNote: string }) => void;
}) {
  const [supplierId, setSupplierId] = useState(suggestion.supplierId ?? '');
  const [qty, setQty] = useState(String(r.quantity));
  const [expected, setExpected] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const q = Number(qty);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!supplierId) return setError('Изберете доставчик.');
    if (!(q > 0)) return setError('Количеството трябва да е по-голямо от 0.');
    setError(null);
    onSubmit({ status: 'Поръчана', supplierId, orderedQuantity: q, expectedDate: expected, decisionNote: note.trim() });
  }

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor={`o-s-${r.id}`} required>Доставчик</Label>
          <select id={`o-s-${r.id}`} className={INPUT} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">— изберете —</option>
            {counterparties.map((c) => <option key={c.id} value={c.id}>{c.name}{c.id === suggestion.supplierId ? ' (последна доставка)' : ''}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor={`o-q-${r.id}`} required>Количество за поръчка ({article.unit})</Label>
          <input id={`o-q-${r.id}`} type="number" min="0" step="any" inputMode="decimal" className={INPUT} value={qty} onChange={(e) => setQty(e.target.value)} />
          {suggestion.unitPrice !== undefined && q > 0 && supplierId === suggestion.supplierId ? (
            <p className="mt-1 text-xs text-neutral-500">≈ {formatMoney(q * suggestion.unitPrice)} без ДДС по последната цена ({formatMoney(suggestion.unitPrice)}/{article.unit})</p>
          ) : null}
        </div>
        <div>
          <Label htmlFor={`o-d-${r.id}`}>Очаквана доставка</Label>
          <input id={`o-d-${r.id}`} type="date" className={INPUT} value={expected} onChange={(e) => setExpected(e.target.value)} />
        </div>
        <div>
          <Label htmlFor={`o-n-${r.id}`}>Бележка</Label>
          <input id={`o-n-${r.id}`} className={INPUT} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="по избор" />
        </div>
      </div>
      {error ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p> : null}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className="btn-primary px-5 py-2.5 text-sm disabled:opacity-50">{busy ? 'Записване…' : 'Одобри и поръчай'}</button>
        <button type="button" onClick={onCancel} className="rounded-full px-5 py-2.5 text-sm font-medium text-neutral-600 ring-1 ring-white/10 hover:text-neutral-900">Отказ</button>
      </div>
    </form>
  );
}

function RejectForm({ busy, onCancel, onSubmit }: { busy: boolean; onCancel: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!reason.trim()) return setError('Напишете причина — склададжията ще я види.');
        setError(null);
        onSubmit(reason.trim());
      }}
      className="space-y-3"
      noValidate
    >
      <div>
        <Label htmlFor="rej" required>Причина за отказа</Label>
        <input id="rej" className={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="напр. има достатъчно в СК-002" />
      </div>
      {error ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p> : null}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className="rounded-full bg-red-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Записване…' : 'Отхвърли заявката'}</button>
        <button type="button" onClick={onCancel} className="rounded-full px-5 py-2.5 text-sm font-medium text-neutral-600 ring-1 ring-white/10 hover:text-neutral-900">Отказ</button>
      </div>
    </form>
  );
}

/** The order as sent to the supplier: who, what, how much — with a ready e-mail. */
function OrderSummary({ r, article, supplier, unitPrice, readOnly }: { r: PurchaseRequest; article: Article; supplier: Counterparty; unitPrice?: number; readOnly: boolean }) {
  const qty = r.orderedQuantity ?? r.quantity;
  const subject = `Поръчка ${orderNumber(r)} — ${article.name}`;
  const body = [
    `Здравейте,`,
    ``,
    `Моля, доставете:`,
    `${article.name} (код ${article.code}${article.barcode ? `, баркод ${article.barcode}` : ''}) — ${formatQty(qty)} ${article.unit}`,
    r.expectedDate ? `Желана дата на доставка: ${bgDate(r.expectedDate)}` : '',
    r.decisionNote ? `Бележка: ${r.decisionNote}` : '',
    ``,
    `Поръчка № ${orderNumber(r)}`,
    ``,
    `Благодарим!`,
  ].filter((l, i, all) => l !== '' || all[i - 1] !== '').join('\n');
  const mailto = supplier.email ? `mailto:${supplier.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : '';

  return (
    <div className="rounded-xl bg-white/[0.03] px-4 py-3 ring-1 ring-white/[0.06]">
      <p className="text-neutral-600">
        Поръчано от {readOnly ? <strong className="text-neutral-900">{supplier.name}</strong> : <Link href={`/warehouse/suppliers/${supplier.id}`} className="font-semibold text-accent hover:underline">{supplier.name}</Link>}
        {r.decidedAt ? ` на ${bgDateTime(r.decidedAt)}` : ''}
        {r.expectedDate ? ` · очаква се ${bgDate(r.expectedDate)}` : ''}
      </p>
      {unitPrice !== undefined && !readOnly ? <p className="mt-1 text-xs text-neutral-500">≈ {formatMoney(qty * unitPrice)} без ДДС по последната доставна цена</p> : null}
      {r.decisionNote ? <p className="mt-1 text-xs text-neutral-500">Бележка: {r.decisionNote}</p> : null}
      {!readOnly && r.status === 'Поръчана' ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {mailto ? (
            <a href={mailto} className="rounded-full px-4 py-1.5 text-xs font-semibold text-accent ring-1 ring-accent/40 hover:bg-accent/10">Изпрати имейл с поръчката</a>
          ) : null}
          {supplier.phone ? (
            <a href={`tel:${supplier.phone.replace(/\s/g, '')}`} className="rounded-full px-4 py-1.5 text-xs font-semibold text-neutral-700 ring-1 ring-white/10 hover:text-neutral-900">Обади се: {supplier.phone}</a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Correct quantity, warehouse or note of a request that is still waiting. */
function RequestEditForm({ r, unit, onDone }: { r: PurchaseRequest; unit: string; onDone: () => void }) {
  const { warehouses, editRequest } = useWarehouseStore();
  const [qty, setQty] = useState(String(r.quantity));
  const [warehouseId, setWarehouseId] = useState(r.warehouseId);
  const [note, setNote] = useState(r.note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!(Number(qty) > 0)) return setError('Количеството трябва да е по-голямо от 0.');
    setBusy(true);
    setError(null);
    try {
      await editRequest(r.id, { quantity: Number(qty), warehouseId, note: note.trim() });
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="space-y-3" noValidate>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><Label htmlFor={`re-q-${r.id}`} required>Количество ({unit})</Label><input id={`re-q-${r.id}`} type="number" min="0" step="any" inputMode="decimal" className={INPUT} value={qty} onChange={(e) => setQty(e.target.value)} /></div>
        <div>
          <Label htmlFor={`re-w-${r.id}`}>Склад</Label>
          <select id={`re-w-${r.id}`} className={INPUT} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
            {warehouses.filter((w) => w.active || w.id === r.warehouseId).map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
          </select>
        </div>
        <div><Label htmlFor={`re-n-${r.id}`}>Бележка</Label><input id={`re-n-${r.id}`} className={INPUT} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></div>
      </div>
      {error ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="btn-primary px-5 py-2 text-sm disabled:opacity-50">{busy ? 'Записване…' : 'Запази промените'}</button>
        <button type="button" onClick={onDone} className="rounded-full px-5 py-2 text-sm font-medium text-neutral-600 ring-1 ring-white/10 hover:text-neutral-900">Отказ</button>
      </div>
    </form>
  );
}

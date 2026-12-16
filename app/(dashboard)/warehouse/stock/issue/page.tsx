'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { ExpiryBadge, INPUT, Label, PageHeader, Section, batchLabel } from '@/components/warehouse/ui';
import { allocateFefo, computeBatches, daysUntil, expiryState } from '@/lib/warehouse/stock';
import { formatQty } from '@/lib/warehouse/supplies';
import { ISSUE_REASONS, type Article, type IssueReason, type StockIssue, type Warehouse } from '@/lib/warehouse/types';

/**
 * Изписване — goods leaving the warehouse. The user picks the article and the
 * quantity; the batches are chosen automatically, first-expiring first (FEFO).
 * Expired batches are only touched for a write-off („Брак"). Issuing more than
 * is in stock is allowed: the remainder is booked to the article's unbatched pool,
 * which goes negative until a delivery covers it — with a warning before saving.
 */
export default function IssuePage() {
  const router = useRouter();
  const { articles, invoices, issues, warehouses, addIssues, deleteIssue } = useWarehouseStore();
  const opWarehouses = warehouses.filter((w) => w.active && w.operations.includes('Изписване'));

  const [warehouseId, setWarehouseId] = useState(opWarehouses[0]?.id ?? '');
  const [articleId, setArticleId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState<IssueReason>('Продажба');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Deep links from Партиди: ?article=…&reason=Брак
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const a = p.get('article');
    const r = p.get('reason');
    if (a) setArticleId(a);
    if (r && (ISSUE_REASONS as readonly string[]).includes(r)) setReason(r as IssueReason);
  }, []);

  const article = articles.find((a) => a.id === articleId);
  const batches = useMemo(
    () => computeBatches(invoices, issues, warehouseId).filter((b) => b.articleId === articleId && b.available > 0),
    [invoices, issues, warehouseId, articleId],
  );
  const includeExpired = reason === 'Брак';
  const available = batches
    .filter((b) => includeExpired || expiryState(b.expiryDate) !== 'expired')
    .reduce((s, b) => s + b.available, 0);
  const qty = Number(quantity);
  const plan = qty > 0 ? allocateFefo(batches, qty, { includeExpired }) : null;

  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!warehouseId) return setError('Няма склад, в който е разрешено изписване.');
    if (!article) return setError('Изберете артикул.');
    if (!(qty > 0)) return setError('Въведете количество, по-голямо от 0.');
    if (!plan) return;
    const rows = plan.allocations.map((a) => ({ date, warehouseId, articleId, batch: a.batch, quantity: a.quantity, reason, note: note.trim() }));
    // The shortfall goes to the unbatched pool, which may go negative.
    if (plan.shortfall > 0) rows.push({ date, warehouseId, articleId, batch: '', quantity: plan.shortfall, reason, note: note.trim() || 'Изписано над наличността' });
    setBusy(true);
    try {
      await addIssues(rows);
      router.push(`/warehouse/stock#${articleId}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <PageHeader
        back={{ href: '/warehouse/stock', label: 'Наличности' }}
        eyebrow="Изписване"
        title="Изписване на стока"
        description="Партидите се избират автоматично — първо тези с най-близък срок на годност."
      />

      <Section title="01 / Какво се изписва">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="is-wh">Склад</Label>
            <select id="is-wh" className={INPUT} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
              {opWarehouses.map((w) => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}
            </select>
          </div>
          <div>
            <Label htmlFor="is-reason">Основание</Label>
            <select id="is-reason" className={INPUT} value={reason} onChange={(e) => setReason(e.target.value as IssueReason)}>
              {ISSUE_REASONS.map((r) => <option key={r}>{r}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="is-art" required>Артикул</Label>
            <select id="is-art" className={INPUT} value={articleId} onChange={(e) => setArticleId(e.target.value)}>
              <option value="">— изберете артикул —</option>
              {articles.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
            </select>
          </div>
          <div>
            <Label htmlFor="is-qty" required>Количество{article ? ` (${article.unit})` : ''}</Label>
            <input id="is-qty" type="number" min="0" step="any" className={INPUT} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            {article ? (
              <p className="mt-1.5 text-xs text-neutral-500">
                Налични{includeExpired ? ' (вкл. с изтекъл срок)' : ''}: <strong className="text-neutral-900">{formatQty(available)} {article.unit}</strong>
              </p>
            ) : null}
          </div>
          <div>
            <Label htmlFor="is-date">Дата</Label>
            <input id="is-date" type="date" className={INPUT} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="is-note">Забележка</Label>
            <input id="is-note" className={INPUT} value={note} onChange={(e) => setNote(e.target.value)} placeholder="напр. поръчка № / клиент" />
          </div>
        </div>
      </Section>

      {article ? (
        <Section title="02 / От кои партиди (FEFO)">
          {batches.length === 0 ? (
            <p className="text-sm text-neutral-500">Няма наличност от този артикул в избрания склад.</p>
          ) : (
            <ul className="divide-y divide-white/[0.06]">
              {batches.map((b) => {
                const state = expiryState(b.expiryDate);
                const take = plan?.allocations.find((x) => x.batch === b.batch)?.quantity ?? 0;
                const blocked = state === 'expired' && !includeExpired;
                return (
                  <li key={b.batch} className={`flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm ${blocked ? 'opacity-50' : ''}`}>
                    <span className="flex items-center gap-2">
                      <span className="font-mono text-xs">{batchLabel(b.batch)}</span>
                      <ExpiryBadge expiryDate={b.expiryDate} days={daysUntil(b.expiryDate)} state={state} />
                    </span>
                    <span className="flex items-center gap-4">
                      <span className="text-neutral-500">налични {formatQty(b.available)}</span>
                      <span className={`w-28 text-right font-semibold ${take > 0 ? 'text-accent' : 'text-neutral-400'}`}>
                        {blocked ? 'не се продава' : take > 0 ? `− ${formatQty(take)} ${article.unit}` : '—'}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {plan && plan.shortfall > 0 ? (
            <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-800/30">
              Не достигат {formatQty(plan.shortfall)} {article.unit}. Ако продължите, наличността на артикула ще стане
              <strong> отрицателна (−{formatQty(plan.shortfall)} {article.unit})</strong>, докато не пристигне доставка.
            </p>
          ) : null}
        </Section>
      ) : null}

      {error ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p> : null}

      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className="btn-primary px-6 py-3 text-sm disabled:opacity-50">{busy ? 'Записване…' : plan && plan.shortfall > 0 ? 'Изпиши въпреки това' : 'Изпиши'}</button>
        <button type="button" onClick={() => router.push('/warehouse/stock')} className="rounded-full px-5 py-3 text-sm font-medium text-neutral-600 ring-1 ring-white/10 hover:text-neutral-900">Отказ</button>
      </div>

      <RecentIssues issues={issues} articles={articles} warehouses={warehouses} onCancel={deleteIssue} />
    </form>
  );
}

/**
 * The latest issues, each with „Отмени" — the correction for an issue made by mistake.
 * Cancelling removes it, and its quantity returns to the batch it came from.
 */
function RecentIssues({
  issues, articles, warehouses, onCancel,
}: {
  issues: StockIssue[];
  articles: Article[];
  warehouses: Warehouse[];
  onCancel: (id: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = [...issues].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 15);
  if (!latest.length) return null;
  async function cancel(x: StockIssue, label: string) {
    if (busy || !window.confirm(`Да отменя ли изписването на ${label}? Количеството се връща в склада.`)) return;
    setBusy(x.id);
    setError(null);
    try {
      await onCancel(x.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }
  return (
    <Section title="Последни изписвания">
      {error ? <p role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p> : null}
      <ul className="divide-y divide-white/[0.06]">
        {latest.map((x) => {
          const a = articles.find((y) => y.id === x.articleId);
          const w = warehouses.find((y) => y.id === x.warehouseId);
          const label = `${formatQty(x.quantity)} ${a?.unit ?? ''} ${a?.name ?? ''}`.trim();
          return (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <span className="min-w-0">
                <span className="text-neutral-900">{label}</span>
                <span className="ml-2 text-xs text-neutral-500">{new Date(x.date).toLocaleDateString('bg-BG')} · {x.reason} · {w?.code ?? ''} · {batchLabel(x.batch)}{x.note ? ` · ${x.note}` : ''}</span>
                {x.saleInboxItemId ? (
                  <Link href={`/inbox/${x.saleInboxItemId}/sales`} className="ml-2 text-xs font-semibold text-accent hover:underline">Изписано по продажба от Входяща кутия →</Link>
                ) : x.saleId ? (
                  <span className="ml-2 text-xs text-neutral-500">Изписано по продажба</span>
                ) : null}
              </span>
              <button type="button" disabled={busy === x.id} onClick={() => cancel(x, label)} className="rounded-full px-3 py-1 text-xs font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-50 disabled:opacity-50">{busy === x.id ? 'Отменяне…' : 'Отмени'}</button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

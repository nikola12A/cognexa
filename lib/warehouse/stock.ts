import type { Invoice, StockIssue } from './types';

/**
 * Stock, derived — never stored. Every batch's quantity is what its supplier
 * invoices delivered minus what has been issued from it, so the stock can never
 * disagree with the deliveries.
 */

export type Batch = {
  warehouseId: string;
  articleId: string;
  batch: string;
  expiryDate: string;
  supplierId: string;
  receivedDate: string;
  /** Unit cost without VAT, from the invoice line. */
  unitPrice: number;
  received: number;
  issued: number;
  available: number;
};

const key = (warehouseId: string, articleId: string, batch: string) => `${warehouseId}\u0000${articleId}\u0000${batch}`;

/** All batches, with received / issued / available. Optionally for one warehouse. */
export function computeBatches(invoices: Invoice[], issues: StockIssue[], warehouseId?: string): Batch[] {
  const map = new Map<string, Batch>();
  for (const inv of invoices) {
    if (warehouseId && inv.warehouseId !== warehouseId) continue;
    for (const l of inv.lines) {
      const k = key(inv.warehouseId, l.articleId, l.batch);
      const cur = map.get(k);
      if (cur) {
        // The same batch delivered twice: quantities add, cost is weighted.
        const total = cur.received + l.quantity;
        cur.unitPrice = total ? (cur.unitPrice * cur.received + l.unitPrice * l.quantity) / total : l.unitPrice;
        cur.received = total;
      } else {
        map.set(k, {
          warehouseId: inv.warehouseId, articleId: l.articleId, batch: l.batch, expiryDate: l.expiryDate,
          supplierId: inv.supplierId, receivedDate: inv.date, unitPrice: l.unitPrice,
          received: l.quantity, issued: 0, available: 0,
        });
      }
    }
  }
  for (const iss of issues) {
    if (warehouseId && iss.warehouseId !== warehouseId) continue;
    const k = key(iss.warehouseId, iss.articleId, iss.batch);
    let b = map.get(k);
    if (!b) {
      // Issued from a batch nothing was received into (typically the unbatched pool
      // when selling ahead of the delivery): stock goes negative, and is kept visible.
      b = {
        warehouseId: iss.warehouseId, articleId: iss.articleId, batch: iss.batch, expiryDate: '',
        supplierId: '', receivedDate: '', unitPrice: 0, received: 0, issued: 0, available: 0,
      };
      map.set(k, b);
    }
    b.issued += iss.quantity;
  }
  for (const b of map.values()) b.available = round(b.received - b.issued);
  return [...map.values()].sort(byExpiry);
}

/** Dated batches first, soonest expiry first; undated ('') last. */
function byExpiry(a: { expiryDate: string }, b: { expiryDate: string }): number {
  if (!a.expiryDate || !b.expiryDate) return (a.expiryDate ? 0 : 1) - (b.expiryDate ? 0 : 1);
  return a.expiryDate.localeCompare(b.expiryDate);
}

export type ExpiryState = 'expired' | 'week' | 'month' | 'ok' | 'none';

/** Whole days from `today` to the expiry date (negative once expired). */
export function daysUntil(expiryDate: string, today: Date = new Date()): number {
  if (!expiryDate) return Number.POSITIVE_INFINITY;
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const [y, m, d] = expiryDate.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - start) / 86_400_000);
}

/** Expired on the expiry day itself? No — usable through the expiry date. */
export function expiryState(expiryDate: string, today: Date = new Date()): ExpiryState {
  if (!expiryDate) return 'none';
  const days = daysUntil(expiryDate, today);
  if (days < 0) return 'expired';
  if (days <= 7) return 'week';
  if (days <= 30) return 'month';
  return 'ok';
}

export type ArticleStock = {
  articleId: string;
  available: number;
  /** Of `available`, how much is past its expiry date (cannot be sold). */
  expired: number;
  value: number;
  batches: Batch[];
  nearestExpiry: string | null;
};

export function stockByArticle(batches: Batch[], today: Date = new Date()): Map<string, ArticleStock> {
  const out = new Map<string, ArticleStock>();
  for (const b of batches) {
    const s = out.get(b.articleId) ?? { articleId: b.articleId, available: 0, expired: 0, value: 0, batches: [], nearestExpiry: null };
    s.batches.push(b);
    // Negative pools count too: the article's total is what it really is.
    s.available = round(s.available + b.available);
    if (b.available > 0) {
      s.value += b.available * b.unitPrice;
      const st = expiryState(b.expiryDate, today);
      if (st === 'expired') s.expired = round(s.expired + b.available);
      else if (st !== 'none' && (!s.nearestExpiry || b.expiryDate < s.nearestExpiry)) s.nearestExpiry = b.expiryDate;
    }
    out.set(b.articleId, s);
  }
  return out;
}

export type StockLevel = 'negative' | 'out' | 'low' | 'ok';

/** Sellable stock (expired excluded) against the article's minimum. */
export function stockLevel(sellable: number, minStock: number): StockLevel {
  if (sellable < 0) return 'negative';
  if (sellable === 0) return 'out';
  if (sellable < minStock) return 'low';
  return 'ok';
}

export type Allocation = { batch: string; expiryDate: string; quantity: number };

/**
 * FEFO — first expired, first out. Takes `quantity` from the batches of one
 * article in one warehouse, earliest expiry first. Expired batches are skipped
 * unless `includeExpired` (write-offs), in which case they go first.
 * Returns the allocation and any shortfall; never allocates more than available.
 */
export function allocateFefo(
  batches: Batch[],
  quantity: number,
  opts: { includeExpired?: boolean; today?: Date } = {},
): { allocations: Allocation[]; shortfall: number } {
  const today = opts.today ?? new Date();
  const usable = batches
    .filter((b) => b.available > 0)
    .filter((b) => opts.includeExpired || expiryState(b.expiryDate, today) !== 'expired')
    .sort(byExpiry);
  const allocations: Allocation[] = [];
  let left = quantity;
  for (const b of usable) {
    if (left <= 0) break;
    const take = Math.min(b.available, left);
    allocations.push({ batch: b.batch, expiryDate: b.expiryDate, quantity: round(take) });
    left = round(left - take);
  }
  return { allocations, shortfall: Math.max(0, round(left)) };
}

/** Quantities are kg / l as well as pieces: keep float noise out of the UI. */
function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Suggest the next batch of an article from its most recent one: same supplier,
 * same price, the same shelf life counted from the new receiving date, and a
 * batch number with the same prefix and the receiving date (e.g. М-1120 → М-1125).
 */
export function suggestNextBatch(
  invoices: Invoice[],
  articleId: string,
  receivedDate: string,
): { supplierId?: string; unitPrice?: number; expiryDate?: string; batch?: string } {
  const last = invoices
    .flatMap((inv) => inv.lines.filter((l) => l.articleId === articleId).map((l) => ({ inv, l })))
    .sort((a, b) => a.inv.date.localeCompare(b.inv.date))
    .pop();
  if (!last) return {};
  const shelfDays = daysBetween(last.inv.date, last.l.expiryDate);
  const prefix = last.l.batch.match(/^(.*?)(\d+)$/)?.[1] ?? `${last.l.batch}-`;
  const [, m, d] = receivedDate.split('-');
  return {
    supplierId: last.inv.supplierId,
    unitPrice: last.l.unitPrice,
    expiryDate: shelfDays > 0 ? addDaysIso(receivedDate, shelfDays) : undefined,
    batch: `${prefix}${m}${d}`,
  };
}

function daysBetween(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

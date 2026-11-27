import { computeBatches, stockByArticle } from './stock';
import type { Article, Invoice, PurchaseRequest, StockIssue, Warehouse } from './types';

/**
 * Automatic requests for articles below their minimum. Pure — the server decides what
 * to file from this, and the tests check the rules without a database.
 *
 * An article gets an automatic request when ALL of these hold:
 *  - it is active and has a minimum above 0;
 *  - its sellable stock (all warehouses, expired batches excluded) is below the minimum;
 *  - no request for it is open (Чакаща or Поръчана), from anyone;
 *  - the last automatic request for it was not filed at this same stock level — so a
 *    rejected (or received) one is not re-filed on every check, only after the stock
 *    has moved again.
 */

export const AUTO_REQUESTER = 'Автоматично (под минимума)';

export type AutoRequestCandidate = {
  articleId: string;
  warehouseId: string;
  quantity: number;
  sellable: number;
  minStock: number;
};

/** Top up to twice the minimum, at least what is missing to the minimum, at least 1 — the same rule as the manual button. */
export function suggestedQuantity(minStock: number, sellable: number): number {
  return Math.max(1, Math.ceil(Math.max(minStock * 2 - Math.max(sellable, 0), minStock - sellable)));
}

const round = (n: number) => Math.round(n * 1000) / 1000;

export function lowStockCandidates(
  s: { articles: Article[]; warehouses: Warehouse[]; invoices: Invoice[]; issues: StockIssue[]; requests: PurchaseRequest[] },
  today: Date = new Date(),
): AutoRequestCandidate[] {
  const stock = stockByArticle(computeBatches(s.invoices, s.issues), today);
  const receiving = s.warehouses.filter((w) => w.active && w.operations.includes('Приемане'));
  const out: AutoRequestCandidate[] = [];
  for (const a of s.articles) {
    if (!a.active || !(a.minStock > 0)) continue;
    const st = stock.get(a.id);
    const sellable = round(st ? st.available - st.expired : 0);
    if (sellable >= a.minStock) continue;
    const mine = s.requests.filter((r) => r.articleId === a.id);
    if (mine.some((r) => r.status === 'Чакаща' || r.status === 'Поръчана')) continue;
    const lastAuto = mine.filter((r) => r.requestedRole === 'system').sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0];
    if (lastAuto && lastAuto.triggerStock !== null && round(lastAuto.triggerStock) === sellable) continue;
    // Order into the warehouse it was last received in; otherwise the first that receives goods.
    const last = s.invoices
      .filter((i) => i.lines.some((l) => l.articleId === a.id))
      .sort((x, y) => y.date.localeCompare(x.date))[0];
    const warehouseId =
      (last && s.warehouses.some((w) => w.id === last.warehouseId && w.active) ? last.warehouseId : '') ||
      receiving[0]?.id || s.warehouses.find((w) => w.active)?.id || '';
    if (!warehouseId) continue;
    out.push({ articleId: a.id, warehouseId, quantity: suggestedQuantity(a.minStock, sellable), sellable, minStock: a.minStock });
  }
  return out;
}

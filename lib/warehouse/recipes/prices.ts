/**
 * Last delivery price per article. Pure.
 * The latest receipt line wins by (document date, receipt creation time, line number).
 * Never an average, never an estimate: an article with no delivery is simply absent.
 * unit_price in wh_receipt_lines is WITHOUT VAT, so vatIncluded is always false.
 */
import type { DeliveryPrice, DeliveryRow } from './types';

const later = (a: DeliveryRow, b: DeliveryRow): boolean =>
  a.docDate !== b.docDate ? a.docDate > b.docDate
    : a.receiptCreatedAt !== b.receiptCreatedAt ? a.receiptCreatedAt > b.receiptCreatedAt
      : a.lineNo > b.lineNo;

export function lastDeliveryPrices(rows: readonly DeliveryRow[]): Record<string, DeliveryPrice> {
  const best = new Map<string, DeliveryRow>();
  for (const r of rows) {
    const cur = best.get(r.articleId);
    if (!cur || later(r, cur)) best.set(r.articleId, r);
  }
  const out: Record<string, DeliveryPrice> = {};
  for (const [id, r] of best) {
    out[id] = {
      articleId: id, unitPrice: r.unitPrice, quantity: r.quantity, docDate: r.docDate, docNumber: r.docNumber,
      supplierName: r.supplierName, vatIncluded: false,
      ...(r.receiptId ? { receiptId: r.receiptId } : {}),
    };
  }
  return out;
}

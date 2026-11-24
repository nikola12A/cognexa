import type { Invoice } from './types';

/**
 * What a supplier has delivered, derived from its invoice lines — one source of
 * truth, so the delivery figures can never disagree with the invoices.
 */
export type SuppliedItem = {
  description: string;
  unit: string;
  quantity: number;
  /** Net value (without VAT) across all deliveries. */
  netValue: number;
  /** Weighted average unit price without VAT. */
  avgUnitPrice: number;
  /** Unit price on the most recent delivery. */
  lastUnitPrice: number;
  lastDate: string;
  deliveries: number;
  warehouseIds: string[];
};

export function suppliedItems(invoices: Invoice[], supplierId: string): SuppliedItem[] {
  const byKey = new Map<string, SuppliedItem>();
  const own = invoices
    .filter((i) => i.supplierId === supplierId)
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const inv of own) {
    for (const l of inv.lines) {
      const key = `${l.description}\u0000${l.unit}`;
      const cur = byKey.get(key) ?? {
        description: l.description, unit: l.unit, quantity: 0, netValue: 0,
        avgUnitPrice: 0, lastUnitPrice: 0, lastDate: '', deliveries: 0, warehouseIds: [],
      };
      cur.quantity += l.quantity;
      cur.netValue += l.quantity * l.unitPrice;
      cur.lastUnitPrice = l.unitPrice;
      cur.lastDate = inv.date;
      cur.deliveries += 1;
      if (!cur.warehouseIds.includes(inv.warehouseId)) cur.warehouseIds.push(inv.warehouseId);
      byKey.set(key, cur);
    }
  }
  return [...byKey.values()]
    .map((x) => ({ ...x, avgUnitPrice: x.quantity ? x.netValue / x.quantity : 0 }))
    .sort((a, b) => b.netValue - a.netValue);
}

export function formatQty(n: number): string {
  return new Intl.NumberFormat('bg-BG', { maximumFractionDigits: 3 }).format(n);
}

import type { Company, Counterparty, Invoice } from './types';

/**
 * What staff receive of the warehouse. Purchasing is the admin's (owner's decision,
 * 2026-11-27): staff see goods, quantities, batches and expiry — never prices,
 * invoice numbers, payment status, or a supplier's firm data. Done on the SERVER,
 * before the data leaves, because hiding a page does not hide its data: the browser
 * would still hold every price.
 *
 * Kept: a supplier's NAME (a batch reads "от Балкан Фреш" — operational, not
 * commercial), each line's article, quantity, batch and expiry, and the receipt date
 * (it dates the batch). Stock stays exactly what the admin sees; only its value is gone.
 */
export function redactForStaff<T extends { companies: Company[]; counterparties: Counterparty[]; invoices: Invoice[] }>(s: T): T {
  return {
    ...s,
    companies: s.companies.map((c) => ({ ...c, eik: '', vatNumber: '', address: '', representative: '', phone: '', email: '' })),
    counterparties: s.counterparties.map((c) => ({
      ...c,
      eik: '', vatNumber: '', country: '', city: '', address: '', correspondenceAddress: '', representative: '', phone: '',
      email: '', website: '', contactPerson: '', bank: '', iban: '', bic: '', currency: '', paymentTermDays: 0, priceList: '',
      discountPercent: 0, creditLimit: 0, notes: '',
    })),
    invoices: s.invoices.map((i) => ({
      ...i,
      number: '', dueDate: '', vatRate: 0, notes: '', fileName: undefined, previewUrl: undefined,
      status: 'Чернова' as const, source: 'Ръчно въвеждане' as const,
      lines: i.lines.map((l) => ({ ...l, unitPrice: 0 })),
    })),
  };
}

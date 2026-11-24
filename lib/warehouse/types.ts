/**
 * Warehouse module — PROTOTYPE types.
 *
 * Shapes follow the client's specification: §3 (warehouses), §4.1–4.2
 * (counterparties). Nothing here touches the database yet: the prototype runs on
 * demo data held in the browser until the design is approved.
 */

export const WAREHOUSE_KINDS = [
  'Основен',
  'Склад за хранителни стоки',
  'Хладилен склад',
  'Производствен',
  'Търговски',
  'Склад за суровини',
  'Склад за готова продукция',
  'Друг',
] as const;
export type WarehouseKind = (typeof WAREHOUSE_KINDS)[number];

export const WAREHOUSE_OPERATIONS = [
  'Приемане',
  'Изписване',
  'Трансфер',
  'Инвентаризация',
  'Връщане',
] as const;
export type WarehouseOperation = (typeof WAREHOUSE_OPERATIONS)[number];

export type Warehouse = {
  id: string;
  code: string;
  name: string;
  kind: WarehouseKind;
  companyId: string;
  address: string;
  responsiblePerson: string;
  phone: string;
  active: boolean;
  operations: WarehouseOperation[];
};

/** Our own legal entity — the „Предприятие" a warehouse belongs to. */
export type Company = {
  id: string;
  name: string;
  eik: string;
  vatNumber: string;
  city: string;
  address: string;
  representative: string;
  phone: string;
  email: string;
};

/** §4.1 */
export const COUNTERPARTY_ROLES = [
  'Доставчик',
  'Клиент',
  'Клиент и доставчик',
  'Производител',
  'Посредник',
  'Транспортна фирма',
  'Други',
] as const;
export type CounterpartyRole = (typeof COUNTERPARTY_ROLES)[number];

export const PERSON_TYPES = ['Юридическо лице', 'Физическо лице'] as const;
export type PersonType = (typeof PERSON_TYPES)[number];

export const PAYMENT_METHODS = ['Банков превод', 'В брой', 'С карта', 'Наложен платеж'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** §4.2 — every field the specification lists. */
export type Counterparty = {
  id: string;
  personType: PersonType;
  role: CounterpartyRole;
  name: string;
  eik: string;
  vatNumber: string;
  country: string;
  city: string;
  address: string;
  correspondenceAddress: string;
  representative: string;
  phone: string;
  email: string;
  website: string;
  contactPerson: string;
  bank: string;
  iban: string;
  bic: string;
  currency: string;
  paymentMethod: PaymentMethod;
  paymentTermDays: number;
  priceList: string;
  discountPercent: number;
  creditLimit: number;
  notes: string;
  active: boolean;
};

export const INVOICE_SOURCES = ['Снимка', 'Качен файл', 'Ръчно въвеждане'] as const;
export type InvoiceSource = (typeof INVOICE_SOURCES)[number];

export type InvoiceStatus = 'Чернова' | 'Осчетоводена' | 'Платена';

export type InvoiceLine = {
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number; // without VAT
};

export type Invoice = {
  id: string;
  number: string;
  date: string; // ISO yyyy-mm-dd
  dueDate: string;
  supplierId: string;
  warehouseId: string;
  vatRate: number; // percent
  lines: InvoiceLine[];
  source: InvoiceSource;
  fileName?: string;
  /** Object URL of an uploaded image, prototype only (lives for the session). */
  previewUrl?: string;
  status: InvoiceStatus;
  notes: string;
};

export function invoiceTotals(inv: Pick<Invoice, 'lines' | 'vatRate'>) {
  const net = inv.lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);
  const vat = (net * inv.vatRate) / 100;
  return { net, vat, gross: net + vat };
}

export function formatMoney(value: number, currency = 'EUR'): string {
  return new Intl.NumberFormat('bg-BG', { style: 'currency', currency }).format(value);
}

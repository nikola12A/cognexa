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

/** The receiving document (spec 6.1: „Фактура, стокова разписка и др."). */
export const RECEIPT_DOC_TYPES = ['Фактура', 'Стокова разписка'] as const;
export type ReceiptDocType = (typeof RECEIPT_DOC_TYPES)[number];

/**
 * A received line: one article, optionally one batch. Batch and expiry are
 * optional — '' when not tracked; stock without a batch is pooled per article.
 */
export type InvoiceLine = {
  articleId: string;
  quantity: number;
  unitPrice: number; // without VAT
  batch: string; // '' = no batch
  expiryDate: string; // ISO yyyy-mm-dd, '' = no expiry
};

/* ---------- Articles (номенклатура) ---------- */

export const ARTICLE_CATEGORIES = [
  'Млечни продукти',
  'Брашно и тестени',
  'Захар и подсладители',
  'Масла и мазнини',
  'Консерви',
  'Напитки',
  'Риба и морски дарове',
  'Други храни',
  // Not only food: pharmacies, shops and other firms use the same warehouse.
  'Лекарства',
  'Хранителни добавки',
  'Козметика и хигиена',
  'Медицински консумативи',
  'Други стоки',
] as const;
export type ArticleCategory = (typeof ARTICLE_CATEGORIES)[number];

export const STORAGE_CLASSES = ['Хладилно 2–6 °C', 'Замразено −18 °C', 'Сухо, стайна температура'] as const;
export type StorageClass = (typeof STORAGE_CLASSES)[number];

export const UNITS = ['бр.', 'кг', 'л', 'чувал', 'туба', 'кашон', 'палет'] as const;

export type Article = {
  id: string;
  code: string;
  barcode: string;
  name: string;
  category: ArticleCategory;
  unit: string;
  vatRate: number;
  /** Below this, the article is flagged for re-order. */
  minStock: number;
  storage: StorageClass;
  active: boolean;
};

/* ---------- Stock issues (изписване) ---------- */

export const ISSUE_REASONS = ['Продажба', 'Вътрешна употреба', 'Брак', 'Трансфер'] as const;
export type IssueReason = (typeof ISSUE_REASONS)[number];

/** Goods leaving a warehouse, from a batch ('' = the article's unbatched pool, which may go negative). */
export type StockIssue = {
  id: string;
  date: string;
  warehouseId: string;
  articleId: string;
  batch: string;
  quantity: number;
  reason: IssueReason;
  note: string;
  /** Stage 2: the sale this issue was made by (wh_sales), when it came from „Продажби“. */
  saleId?: string | null;
  /** …and the inbox item that sale came from, for the „Изписано по продажба“ link. */
  saleInboxItemId?: string | null;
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
  /** Absent on older records = Фактура. */
  docType?: ReceiptDocType;
};

export function invoiceTotals(inv: Pick<Invoice, 'lines' | 'vatRate'>) {
  const net = inv.lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0);
  const vat = (net * inv.vatRate) / 100;
  return { net, vat, gross: net + vat };
}

export function formatMoney(value: number, currency = 'EUR'): string {
  return new Intl.NumberFormat('bg-BG', { style: 'currency', currency }).format(value);
}

/* ---------- Purchase requests (заявки) ---------- */

/** Чакаща → Поръчана → Получена, or Чакаща → Отхвърлена. */
export const REQUEST_STATUSES = ['Чакаща', 'Поръчана', 'Отхвърлена', 'Получена'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/** A storekeeper's request to re-order an article; an admin orders it or rejects it. */
export type PurchaseRequest = {
  id: string;
  /** Event and inbox item share an ID. The link is only returned to administrators. */
  eventId?: string;
  forEvent?: boolean;
  articleId: string;
  warehouseId: string;
  quantity: number;
  note: string;
  requestedBy: string;
  /** 'system' = filed automatically because the article fell below its minimum. */
  requestedRole: 'admin' | 'guest' | 'system';
  /** For automatic requests: the sellable stock that triggered it. */
  triggerStock: number | null;
  status: RequestStatus;
  supplierId: string; // '' until ordered
  orderedQuantity: number | null;
  expectedDate: string; // '' = not given
  decisionNote: string;
  createdAt: string; // ISO timestamp
  decidedAt: string; // '' until decided
  receivedAt: string; // '' until received
};

/** Which decisions are allowed from which status. The server enforces the same table. */
export const REQUEST_TRANSITIONS: Record<RequestStatus, RequestStatus[]> = {
  'Чакаща': ['Поръчана', 'Отхвърлена'],
  'Поръчана': ['Получена'],
  'Отхвърлена': [],
  'Получена': [],
};

import type { Article, Company, Counterparty, Invoice, StockIssue, Warehouse } from './types';

/**
 * DEMO DATA — every company, person, number and account below is invented for the
 * prototype. Not real entities; not stored anywhere. Barcodes use the 200–299
 * in-store prefix range, so none of them can collide with a real product.
 */

export const DEMO_COMPANIES: Company[] = [
  {
    id: 'co-1',
    name: 'Когнекса Демо ЕООД',
    eik: '206000001',
    vatNumber: 'BG206000001',
    city: 'София',
    address: 'ул. „Примерна" 12, ет. 3',
    representative: 'Николай Демов',
    phone: '+359 2 900 0001',
    email: 'office@demo-cognexa.bg',
  },
];

export const DEMO_WAREHOUSES: Warehouse[] = [
  {
    id: 'wh-1',
    code: 'СК-001',
    name: 'Централен склад за хранителни стоки София',
    kind: 'Склад за хранителни стоки',
    companyId: 'co-1',
    address: 'гр. София, кв. Враждебна, ул. „Складова" 7',
    responsiblePerson: 'Иван Петров',
    phone: '+359 888 100 200',
    active: true,
    operations: ['Приемане', 'Изписване', 'Трансфер', 'Инвентаризация'],
  },
  {
    id: 'wh-2',
    code: 'СК-002',
    name: 'Хладилен склад Пловдив',
    kind: 'Хладилен склад',
    companyId: 'co-1',
    address: 'гр. Пловдив, Северна индустриална зона, ул. „Студена" 3',
    responsiblePerson: 'Мария Георгиева',
    phone: '+359 888 300 400',
    active: true,
    operations: ['Приемане', 'Изписване', 'Трансфер'],
  },
];

export const DEMO_COUNTERPARTIES: Counterparty[] = [
  {
    id: 'cp-1',
    personType: 'Юридическо лице',
    role: 'Доставчик',
    name: 'Балкан Фреш ООД',
    eik: '115000002',
    vatNumber: 'BG115000002',
    country: 'България',
    city: 'Пловдив',
    address: 'бул. „Хранително-вкусов" 45',
    correspondenceAddress: 'п.к. 4000, Пловдив, ПК 118',
    representative: 'Георги Стоянов',
    phone: '+359 32 600 100',
    email: 'orders@balkanfresh-demo.bg',
    website: 'balkanfresh-demo.bg',
    contactPerson: 'Мария Колева',
    bank: 'Демо Банк АД',
    iban: 'BG80 BNBG 9661 1020 3456 78',
    bic: 'DEMOBGSF',
    currency: 'EUR',
    paymentMethod: 'Банков превод',
    paymentTermDays: 30,
    priceList: 'Едро храни 2026',
    discountPercent: 5,
    creditLimit: 20000,
    notes: 'Млечни продукти. Хладилен транспорт 2–6 °C, доставка до 2 работни дни. Изисква партида и срок на годност при приемане.',
    active: true,
  },
  {
    id: 'cp-2',
    personType: 'Юридическо лице',
    role: 'Клиент и доставчик',
    name: 'Тракия Агро Трейд ЕООД',
    eik: '204000003',
    vatNumber: 'BG204000003',
    country: 'България',
    city: 'Стара Загора',
    address: 'ул. „Житница" 3',
    correspondenceAddress: 'същият',
    representative: 'Стефан Тодоров',
    phone: '+359 42 700 300',
    email: 'sales@trakia-agro-demo.bg',
    website: 'trakia-agro-demo.bg',
    contactPerson: 'Петя Иванова',
    bank: 'Примерна Търговска Банка АД',
    iban: 'BG18 DEMO 9300 1500 0000 01',
    bic: 'DEMOBGS2',
    currency: 'EUR',
    paymentMethod: 'Банков превод',
    paymentTermDays: 14,
    priceList: 'Стандартна',
    discountPercent: 0,
    creditLimit: 8000,
    notes: 'Суровини — брашно и захар. Изисква партида и срок на годност при приемане.',
    active: true,
  },
];

export const DEMO_ARTICLES: Article[] = [
  { id: 'art-1', code: 'МЛК-001', barcode: '2000000000015', name: 'Мляко прясно 3%, 1 л', category: 'Млечни продукти', unit: 'бр.', vatRate: 20, minStock: 200, storage: 'Хладилно 2–6 °C', active: true },
  { id: 'art-2', code: 'МЛК-002', barcode: '2000000000022', name: 'Сирене краве, 1 кг', category: 'Млечни продукти', unit: 'кг', vatRate: 20, minStock: 20, storage: 'Хладилно 2–6 °C', active: true },
  { id: 'art-3', code: 'МЛК-003', barcode: '2000000000039', name: 'Кашкавал от краве мляко, 1 кг', category: 'Млечни продукти', unit: 'кг', vatRate: 20, minStock: 5, storage: 'Хладилно 2–6 °C', active: true },
  { id: 'art-4', code: 'МЛК-004', barcode: '2000000000046', name: 'Кисело мляко 2%, 400 г', category: 'Млечни продукти', unit: 'бр.', vatRate: 20, minStock: 100, storage: 'Хладилно 2–6 °C', active: true },
  { id: 'art-5', code: 'БРШ-001', barcode: '2000000000053', name: 'Брашно тип 500, 25 кг', category: 'Брашно и тестени', unit: 'чувал', vatRate: 20, minStock: 30, storage: 'Сухо, стайна температура', active: true },
  { id: 'art-6', code: 'ЗХР-001', barcode: '2000000000060', name: 'Захар кристална, 50 кг', category: 'Захар и подсладители', unit: 'чувал', vatRate: 20, minStock: 5, storage: 'Сухо, стайна температура', active: true },
  { id: 'art-7', code: 'ОЛО-001', barcode: '2000000000077', name: 'Олио слънчогледово, 10 л', category: 'Масла и мазнини', unit: 'туба', vatRate: 20, minStock: 10, storage: 'Сухо, стайна температура', active: true },
];

/**
 * Dates are chosen around late November 2026 so the expiry alerts have something
 * to show: one milk batch already expired, one expiring within a week.
 */
export const DEMO_INVOICES: Invoice[] = [
  {
    id: 'inv-4', number: '0000004401', date: '2026-10-14', dueDate: '2026-11-13',
    supplierId: 'cp-1', warehouseId: 'wh-1', vatRate: 20,
    lines: [
      { articleId: 'art-1', quantity: 300, unitPrice: 1.1, batch: 'М-1014', expiryDate: '2026-10-24' },
      { articleId: 'art-4', quantity: 144, unitPrice: 0.95, batch: 'К-1014', expiryDate: '2026-11-04' },
    ],
    source: 'Качен файл', fileName: 'balkan-fresh-4401.pdf', status: 'Платена', notes: '',
  },
  {
    id: 'inv-5', number: '0000001150', date: '2026-10-21', dueDate: '2026-11-04',
    supplierId: 'cp-2', warehouseId: 'wh-1', vatRate: 20,
    lines: [
      { articleId: 'art-5', quantity: 60, unitPrice: 13.9, batch: 'Б-2610', expiryDate: '2027-04-21' },
      { articleId: 'art-7', quantity: 24, unitPrice: 19.4, batch: 'О-2610', expiryDate: '2027-10-01' },
    ],
    source: 'Снимка', fileName: 'IMG_20261021_1102.jpg', status: 'Платена', notes: '',
  },
  {
    id: 'inv-2', number: '0000001207', date: '2026-11-12', dueDate: '2026-11-26',
    supplierId: 'cp-2', warehouseId: 'wh-1', vatRate: 20,
    lines: [
      { articleId: 'art-5', quantity: 80, unitPrice: 14.2, batch: 'Б-1112', expiryDate: '2027-05-12' },
      { articleId: 'art-6', quantity: 20, unitPrice: 41.5, batch: 'З-1112', expiryDate: '2028-11-01' },
    ],
    source: 'Снимка', fileName: 'IMG_20261112_0931.jpg', status: 'Чернова', notes: '',
  },
  {
    id: 'inv-1', number: '0000004512', date: '2026-11-20', dueDate: '2026-12-20',
    supplierId: 'cp-1', warehouseId: 'wh-1', vatRate: 20,
    lines: [
      { articleId: 'art-1', quantity: 400, unitPrice: 1.15, batch: 'М-1120', expiryDate: '2026-11-30' },
      { articleId: 'art-2', quantity: 36, unitPrice: 6.8, batch: 'С-1120', expiryDate: '2027-02-20' },
    ],
    source: 'Качен файл', fileName: 'balkan-fresh-4512.pdf', status: 'Осчетоводена', notes: 'Хладилен транспорт, 4 °C при приемане',
  },
  {
    id: 'inv-3', number: '0000004588', date: '2026-11-22', dueDate: '2026-12-22',
    supplierId: 'cp-1', warehouseId: 'wh-1', vatRate: 20,
    lines: [{ articleId: 'art-3', quantity: 10, unitPrice: 18.9, batch: 'КШ-1122', expiryDate: '2027-01-15' }],
    source: 'Ръчно въвеждане', status: 'Платена', notes: '',
  },
  {
    id: 'inv-6', number: '0000004601', date: '2026-11-24', dueDate: '2026-12-24',
    supplierId: 'cp-1', warehouseId: 'wh-2', vatRate: 20,
    lines: [
      { articleId: 'art-2', quantity: 20, unitPrice: 6.9, batch: 'С-1124', expiryDate: '2027-02-24' },
      { articleId: 'art-4', quantity: 60, unitPrice: 0.95, batch: '', expiryDate: '' },
    ],
    source: 'Снимка', fileName: 'IMG_20261124_0815.jpg', status: 'Чернова', notes: 'Без партида за киселото мляко — по избор',
  },
];

/** Goods that have left the warehouse, per batch. */
export const DEMO_ISSUES: StockIssue[] = [
  { id: 'iss-1', date: '2026-10-22', warehouseId: 'wh-1', articleId: 'art-1', batch: 'М-1014', quantity: 288, reason: 'Продажба', note: '' },
  { id: 'iss-2', date: '2026-11-02', warehouseId: 'wh-1', articleId: 'art-4', batch: 'К-1014', quantity: 144, reason: 'Продажба', note: '' },
  { id: 'iss-3', date: '2026-11-10', warehouseId: 'wh-1', articleId: 'art-5', batch: 'Б-2610', quantity: 60, reason: 'Продажба', note: '' },
  { id: 'iss-4', date: '2026-11-18', warehouseId: 'wh-1', articleId: 'art-5', batch: 'Б-1112', quantity: 25, reason: 'Продажба', note: '' },
  { id: 'iss-5', date: '2026-11-19', warehouseId: 'wh-1', articleId: 'art-6', batch: 'З-1112', quantity: 16, reason: 'Продажба', note: '' },
  { id: 'iss-6', date: '2026-11-20', warehouseId: 'wh-1', articleId: 'art-7', batch: 'О-2610', quantity: 6, reason: 'Вътрешна употреба', note: '' },
  { id: 'iss-7', date: '2026-11-22', warehouseId: 'wh-1', articleId: 'art-1', batch: 'М-1120', quantity: 150, reason: 'Продажба', note: '' },
  { id: 'iss-8', date: '2026-11-23', warehouseId: 'wh-1', articleId: 'art-2', batch: 'С-1120', quantity: 10, reason: 'Продажба', note: '' },
  { id: 'iss-9', date: '2026-11-24', warehouseId: 'wh-1', articleId: 'art-3', batch: 'КШ-1122', quantity: 7, reason: 'Продажба', note: '' },
];

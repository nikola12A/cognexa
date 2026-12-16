import 'server-only';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { getTenantId } from '@/lib/rag/tenant';
import type {
  Article, ArticleCategory, Company, Counterparty, CounterpartyRole, Invoice, InvoiceSource, InvoiceStatus,
  IssueReason, PaymentMethod, PersonType, PurchaseRequest, ReceiptDocType, RequestStatus, StockIssue, StorageClass,
  Warehouse, WarehouseKind, WarehouseOperation,
} from '../types';
import { REQUEST_TRANSITIONS } from '../types';
import { AUTO_REQUESTER, lowStockCandidates } from '../requests';

/**
 * The warehouse module's only door to the database. Service role, server only —
 * so EVERY query here filters tenant_id explicitly (CLAUDE.md: there is no RLS
 * safety net for the service role). Rows are mapped to the same camelCase types
 * the screens already use, so the UI did not have to change when the prototype's
 * in-browser data was replaced by this.
 */
export function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new WarehouseError('CONFIG', 'Supabase environment variables are not set');
  return createClient<Database>(url, key, { auth: { persistSession: false } });
}

export const INVOICE_BUCKET = 'invoices';

export class WarehouseError extends Error {
  constructor(public code: 'CONFIG' | 'DATABASE' | 'CONFLICT' | 'NOT_FOUND' | 'INVALID', message: string) {
    super(message);
  }
}

/** Postgres errors → messages a person can act on. Never leak SQL. */
export function fail(context: string, error: { code?: string; message?: string; details?: string }): never {
  console.error(`[SKLAD] ${context}`, error);
  if (error.code === '23505') {
    const what = /code/.test(error.message ?? '') ? 'Този код вече съществува.'
      : /barcode/.test(error.message ?? '') ? 'Този баркод вече е на друг артикул.'
      : /eik/.test(error.message ?? '') ? 'Фирма с този ЕИК вече съществува.'
      : 'Такъв запис вече съществува.';
    throw new WarehouseError('CONFLICT', what);
  }
  if (error.code === '23514' || error.code === '22023' || error.code === '22P02') throw new WarehouseError('INVALID', 'Невалидни данни — проверете полетата.');
  if (error.code === '23503') throw new WarehouseError('INVALID', 'Свързан запис (склад, фирма или артикул) не е намерен.');
  throw new WarehouseError('DATABASE', 'Грешка при запис в базата. Опитайте отново.');
}

const num = (v: number | string | null) => (v === null ? 0 : Number(v));

/* ------------------------------------------------------------------ reads */

export type WarehouseState = {
  companies: Company[];
  warehouses: Warehouse[];
  counterparties: Counterparty[];
  articles: Article[];
  invoices: Invoice[];
  issues: StockIssue[];
  requests: PurchaseRequest[];
};

export async function loadState(): Promise<WarehouseState> {
  const t = await getTenantId();
  const c = db();
  const [co, wh, cp, ar, rc, ln, is, rq, sl] = await Promise.all([
    c.from('wh_companies').select('*').eq('tenant_id', t).order('name'),
    c.from('wh_warehouses').select('*').eq('tenant_id', t).order('code'),
    c.from('wh_counterparties').select('*').eq('tenant_id', t).order('name'),
    c.from('wh_articles').select('*').eq('tenant_id', t).order('code'),
    c.from('wh_receipts').select('*').eq('tenant_id', t).order('doc_date', { ascending: false }),
    c.from('wh_receipt_lines').select('*').eq('tenant_id', t).order('line_no'),
    c.from('wh_stock_issues').select('*').eq('tenant_id', t).order('issue_date'),
    c.from('wh_purchase_requests').select('*').eq('tenant_id', t).order('created_at', { ascending: false }),
    // Stage 2: which inbox item a sale came from, for the „Изписано по продажба“ link on its issues.
    c.from('wh_sales').select('id, inbox_item_id').eq('tenant_id', t),
  ]);
  for (const [name, r] of [['companies', co], ['warehouses', wh], ['counterparties', cp], ['articles', ar], ['receipts', rc], ['lines', ln], ['issues', is], ['requests', rq], ['sales', sl]] as const) {
    if (r.error) fail(`load ${name}`, r.error);
  }
  const saleInbox = new Map((sl.data ?? []).map((r) => [r.id, r.inbox_item_id] as const));

  const linesByReceipt = new Map<string, Invoice['lines']>();
  for (const l of ln.data ?? []) {
    const list = linesByReceipt.get(l.receipt_id) ?? [];
    list.push({ articleId: l.article_id, quantity: num(l.quantity), unitPrice: num(l.unit_price), batch: l.batch, expiryDate: l.expiry_date ?? '' });
    linesByReceipt.set(l.receipt_id, list);
  }

  return {
    companies: (co.data ?? []).map((r) => ({
      id: r.id, name: r.name, eik: r.eik, vatNumber: r.vat_number, city: r.city, address: r.address,
      representative: r.representative, phone: r.phone, email: r.email,
    })),
    warehouses: (wh.data ?? []).map((r) => ({
      id: r.id, code: r.code, name: r.name, kind: r.kind as WarehouseKind, companyId: r.company_id ?? '',
      address: r.address, responsiblePerson: r.responsible_person, phone: r.phone, active: r.active,
      operations: r.operations as WarehouseOperation[],
    })),
    counterparties: (cp.data ?? []).map((r) => ({
      id: r.id, personType: r.person_type as PersonType, role: r.role as CounterpartyRole, name: r.name, eik: r.eik,
      vatNumber: r.vat_number, country: r.country, city: r.city, address: r.address,
      correspondenceAddress: r.correspondence_address, representative: r.representative, phone: r.phone,
      email: r.email, website: r.website, contactPerson: r.contact_person, bank: r.bank, iban: r.iban, bic: r.bic,
      currency: r.currency, paymentMethod: r.payment_method as PaymentMethod, paymentTermDays: r.payment_term_days,
      priceList: r.price_list, discountPercent: num(r.discount_percent), creditLimit: num(r.credit_limit),
      notes: r.notes, active: r.active,
    })),
    articles: (ar.data ?? []).map((r) => ({
      id: r.id, code: r.code, barcode: r.barcode, name: r.name, category: r.category as ArticleCategory, unit: r.unit,
      vatRate: num(r.vat_rate), minStock: num(r.min_stock), storage: r.storage as StorageClass, active: r.active,
    })),
    invoices: (rc.data ?? []).map((r) => ({
      id: r.id, number: r.number, date: r.doc_date, dueDate: r.due_date ?? r.doc_date, supplierId: r.supplier_id,
      warehouseId: r.warehouse_id, vatRate: num(r.vat_rate), lines: linesByReceipt.get(r.id) ?? [],
      source: r.source as InvoiceSource, fileName: r.file_name ?? undefined,
      // The original is served by the server through a short-lived signed URL.
      previewUrl: r.file_path ? `/api/warehouse/receipts/${r.id}/file` : undefined,
      status: r.status as InvoiceStatus, notes: r.notes, docType: r.doc_type as ReceiptDocType,
    })),
    issues: (is.data ?? []).map((r) => ({
      id: r.id, date: r.issue_date, warehouseId: r.warehouse_id, articleId: r.article_id, batch: r.batch,
      quantity: num(r.quantity), reason: r.reason as IssueReason, note: r.note,
      saleId: r.sale_id ?? null, saleInboxItemId: r.sale_id ? saleInbox.get(r.sale_id) ?? null : null,
    })),
    requests: (rq.data ?? []).map((r) => ({
      ...(r.event_id ? { eventId: r.event_id, forEvent: true } : {}),
      id: r.id, articleId: r.article_id, warehouseId: r.warehouse_id, quantity: num(r.quantity), note: r.note,
      requestedBy: r.requested_by, requestedRole: r.requested_role as PurchaseRequest['requestedRole'], status: r.status as RequestStatus,
      triggerStock: r.trigger_stock === null ? null : num(r.trigger_stock),
      supplierId: r.supplier_id ?? '', orderedQuantity: r.ordered_quantity === null ? null : num(r.ordered_quantity),
      expectedDate: r.expected_date ?? '', decisionNote: r.decision_note, createdAt: r.created_at,
      decidedAt: r.decided_at ?? '', receivedAt: r.received_at ?? '',
    })),
  };
}

/* ------------------------------------------------------------------ writes */

export async function createWarehouse(w: Omit<Warehouse, 'id'>): Promise<string> {
  const t = await getTenantId();
  const { data, error } = await db().from('wh_warehouses').insert({
    tenant_id: t, code: w.code, name: w.name, kind: w.kind, company_id: w.companyId || null, address: w.address,
    responsible_person: w.responsiblePerson, phone: w.phone, active: w.active, operations: w.operations,
  }).select('id').single();
  if (error) fail('create warehouse', error);
  return data.id;
}

export async function createCounterparty(c: Omit<Counterparty, 'id'>): Promise<string> {
  const t = await getTenantId();
  const { data, error } = await db().from('wh_counterparties').insert({
    tenant_id: t, person_type: c.personType, role: c.role, name: c.name, eik: c.eik, vat_number: c.vatNumber,
    country: c.country, city: c.city, address: c.address, correspondence_address: c.correspondenceAddress,
    representative: c.representative, phone: c.phone, email: c.email, website: c.website,
    contact_person: c.contactPerson, bank: c.bank, iban: c.iban, bic: c.bic, currency: c.currency,
    payment_method: c.paymentMethod, payment_term_days: c.paymentTermDays, price_list: c.priceList,
    discount_percent: c.discountPercent, credit_limit: c.creditLimit, notes: c.notes, active: c.active,
  }).select('id').single();
  if (error) fail('create counterparty', error);
  return data.id;
}

export async function createArticle(a: Omit<Article, 'id'>): Promise<string> {
  const t = await getTenantId();
  const { data, error } = await db().from('wh_articles').insert({
    tenant_id: t, code: a.code, barcode: a.barcode, name: a.name, category: a.category, unit: a.unit,
    vat_rate: a.vatRate, min_stock: a.minStock, storage: a.storage, active: a.active,
  }).select('id').single();
  if (error) fail('create article', error);
  return data.id;
}

export async function createIssues(rows: Omit<StockIssue, 'id'>[]): Promise<void> {
  const t = await getTenantId();
  const c = db();
  // Every referenced warehouse / article must be this tenant's (FKs alone accept any tenant's row).
  const whIds = [...new Set(rows.map((r) => r.warehouseId))];
  const arIds = [...new Set(rows.map((r) => r.articleId))];
  const [w, a] = await Promise.all([
    c.from('wh_warehouses').select('id').eq('tenant_id', t).in('id', whIds),
    c.from('wh_articles').select('id').eq('tenant_id', t).in('id', arIds),
  ]);
  if (w.error) fail('check warehouses', w.error);
  if (a.error) fail('check articles', a.error);
  if ((w.data ?? []).length !== whIds.length || (a.data ?? []).length !== arIds.length) {
    throw new WarehouseError('INVALID', 'Свързан запис (склад или артикул) не е намерен.');
  }
  // One statement — all rows land or none.
  const { error } = await c.from('wh_stock_issues').insert(rows.map((r) => ({
    tenant_id: t, issue_date: r.date, warehouse_id: r.warehouseId, article_id: r.articleId, batch: r.batch,
    quantity: r.quantity, reason: r.reason, note: r.note,
  })));
  if (error) fail('create issues', error);
}

const safeObjectName = (name: string) => name.normalize('NFKD').replace(/[^\w.-]+/g, '_').slice(-80) || 'document';

/**
 * Header + lines atomically (wh_create_receipt), then the original file, if any.
 * From the inbox (opts.inboxItemId): wh_create_receipt_from_inbox instead — it locks the inbox row
 * and refuses a second confirmation — and the inbox original is COPIED to the receipt's own path
 * (so deleting the receipt never deletes the inbox original). No form file is taken in that case.
 */
export async function createReceipt(
  inv: Omit<Invoice, 'id' | 'previewUrl'>,
  file?: { bytes: Uint8Array; type: string; name: string },
  opts?: { inboxItemId?: string; identity?: { userId: string; name: string } | null },
): Promise<{ id: string; fileWarning?: string }> {
  const t = await getTenantId();
  const c = db();
  const inboxItemId = opts?.inboxItemId;
  if (inboxItemId) file = undefined;
  const p_receipt = {
    doc_type: inv.docType ?? 'Фактура', number: inv.number, doc_date: inv.date, due_date: inv.dueDate || '',
    supplier_id: inv.supplierId, warehouse_id: inv.warehouseId, vat_rate: inv.vatRate, source: inv.source,
    status: inv.status, file_name: file?.name ?? inv.fileName ?? '', notes: inv.notes,
  };
  const p_lines = inv.lines.map((l) => ({
    article_id: l.articleId, quantity: l.quantity, unit_price: l.unitPrice, batch: l.batch, expiry_date: l.expiryDate,
  }));
  let receiptId: string;
  if (inboxItemId) {
    const uid = opts?.identity?.userId;
    const { data: id, error } = await c.rpc('wh_create_receipt_from_inbox', {
      p_tenant_id: t, p_item_id: inboxItemId, p_receipt, p_lines,
      p_user_id: (uid && /^[0-9a-f-]{36}$/i.test(uid) ? uid : null) as string,
      p_user_name: opts?.identity?.name ?? '',
    });
    if (error) {
      if (/wh_inbox_state/.test(error.message ?? '')) {
        throw new WarehouseError('CONFLICT', 'Този запис от Входящата кутия вече е потвърден или отхвърлен.');
      }
      if (/wh_inbox_not_found/.test(error.message ?? '')) throw new WarehouseError('NOT_FOUND', 'Записът от Входящата кутия не е намерен.');
      fail('create receipt from inbox', error);
    }
    receiptId = id as string;
    const { data: item, error: e1 } = await c.from('wh_inbox_items').select('file_path, file_name')
      .eq('tenant_id', t).eq('id', inboxItemId).maybeSingle();
    if (e1) console.error('[SKLAD] read inbox file', e1);
    if (item?.file_path) {
      const name = item.file_name || item.file_path.split('/').pop() || 'document';
      const path = `${t}/${receiptId}/${safeObjectName(name)}`;
      const cp = await c.storage.from(INVOICE_BUCKET).copy(item.file_path, path);
      if (cp.error) {
        console.error('[SKLAD] copy inbox file', cp.error);
        return { id: receiptId, fileWarning: 'Фактурата е записана, но снимката/файлът не се запази.' };
      }
      const { error: e2 } = await c.from('wh_receipts').update({ file_path: path, file_name: name }).eq('tenant_id', t).eq('id', receiptId);
      if (e2) {
        console.error('[SKLAD] link inbox file', e2);
        return { id: receiptId, fileWarning: 'Фактурата е записана, но снимката/файлът не се свърза с нея.' };
      }
    }
    return { id: receiptId };
  }

  const { data: id, error } = await c.rpc('wh_create_receipt', { p_tenant_id: t, p_receipt, p_lines });
  if (error) fail('create receipt', error);
  receiptId = id as string;

  if (file) {
    const safe = safeObjectName(file.name);
    const path = `${t}/${receiptId}/${safe}`;
    const up = await c.storage.from(INVOICE_BUCKET).upload(path, file.bytes, { contentType: file.type, upsert: false });
    // The stock movement is already recorded atomically. If only the attachment
    // fails, report success WITH a warning: an error here would invite a second
    // „save" and a duplicate invoice.
    if (up.error) {
      console.error('[SKLAD] upload invoice file', up.error);
      return { id: receiptId, fileWarning: 'Фактурата е записана, но снимката/файлът не се запази.' };
    }
    const { error: e2 } = await c.from('wh_receipts').update({ file_path: path }).eq('tenant_id', t).eq('id', receiptId);
    if (e2) {
      console.error('[SKLAD] link invoice file', e2);
      return { id: receiptId, fileWarning: 'Фактурата е записана, но снимката/файлът не се свърза с нея.' };
    }
  }
  return { id: receiptId };
}

/** A 60-second signed URL for the original photo / PDF of one of this tenant's receipts. */
export async function receiptFileUrl(receiptId: string): Promise<string> {
  const t = await getTenantId();
  const c = db();
  const { data, error } = await c.from('wh_receipts').select('file_path').eq('tenant_id', t).eq('id', receiptId).maybeSingle();
  if (error) fail('find receipt file', error);
  if (!data?.file_path) throw new WarehouseError('NOT_FOUND', 'Няма прикачен файл.');
  const signed = await c.storage.from(INVOICE_BUCKET).createSignedUrl(data.file_path, 60);
  if (signed.error || !signed.data) fail('sign receipt file', signed.error ?? {});
  return signed.data.signedUrl;
}

/* ------------------------------------------------------------------ requests */

/** A new request. The role comes from the middleware-verified header, never the body. */
export async function createRequest(
  r: { articleId: string; warehouseId: string; quantity: number; requestedBy?: string; note: string },
  role: 'admin' | 'guest',
): Promise<string> {
  const t = await getTenantId();
  const c = db();
  const [w, a] = await Promise.all([
    c.from('wh_warehouses').select('id').eq('tenant_id', t).eq('id', r.warehouseId).maybeSingle(),
    c.from('wh_articles').select('id').eq('tenant_id', t).eq('id', r.articleId).maybeSingle(),
  ]);
  if (w.error) fail('check warehouse', w.error);
  if (a.error) fail('check article', a.error);
  if (!w.data || !a.data) throw new WarehouseError('INVALID', 'Свързан запис (склад или артикул) не е намерен.');
  const { data, error } = await c.from('wh_purchase_requests').insert({
    tenant_id: t, article_id: r.articleId, warehouse_id: r.warehouseId, quantity: r.quantity,
    requested_by: (r.requestedBy ?? '').trim() || 'Неизвестен', requested_role: role, note: r.note,
  }).select('id').single();
  if (error) fail('create request', error);
  return data.id;
}

export type RequestDecision =
  | { status: 'Поръчана'; supplierId: string; orderedQuantity: number; expectedDate: string; decisionNote: string }
  | { status: 'Отхвърлена'; decisionNote: string }
  | { status: 'Получена' };

/**
 * Move a request along its procedure. The update is conditional on the status the
 * transition starts from, so two admins deciding at once cannot both win, and a
 * decided request cannot be decided again.
 */
export async function decideRequest(id: string, d: RequestDecision): Promise<void> {
  const t = await getTenantId();
  const c = db();
  const from = (Object.keys(REQUEST_TRANSITIONS) as RequestStatus[]).filter((s) => REQUEST_TRANSITIONS[s].includes(d.status));
  const now = new Date().toISOString();
  let patch: Database['public']['Tables']['wh_purchase_requests']['Update'];
  if (d.status === 'Поръчана') {
    const sup = await c.from('wh_counterparties').select('id').eq('tenant_id', t).eq('id', d.supplierId).maybeSingle();
    if (sup.error) fail('check supplier', sup.error);
    if (!sup.data) throw new WarehouseError('INVALID', 'Доставчикът не е намерен.');
    patch = { status: d.status, supplier_id: d.supplierId, ordered_quantity: d.orderedQuantity, expected_date: d.expectedDate || null, decision_note: d.decisionNote, decided_at: now };
  } else if (d.status === 'Отхвърлена') {
    patch = { status: d.status, decision_note: d.decisionNote, decided_at: now };
  } else {
    patch = { status: d.status, received_at: now };
  }
  const { data, error } = await c.from('wh_purchase_requests').update(patch).eq('tenant_id', t).eq('id', id).in('status', from).select('id');
  if (error) fail('decide request', error);
  if (!data?.length) throw new WarehouseError('CONFLICT', 'Заявката вече е обработена или не съществува — обновете страницата.');
}

/** How many requests wait for a decision — the admin header badge. */
export async function countPendingRequests(): Promise<number> {
  const t = await getTenantId();
  const { count, error } = await db().from('wh_purchase_requests').select('id', { count: 'exact', head: true }).eq('tenant_id', t).eq('status', 'Чакаща');
  if (error) fail('count requests', error);
  return count ?? 0;
}

/**
 * File automatic requests for every article below its minimum (rules: ../requests.ts).
 * Idempotent — safe to run on every admin visit and after every stock movement; the
 * partial unique index turns a race between two runs into a skipped duplicate.
 * Returns how many were filed. Never throws: a failure here must not fail the write or
 * the page that triggered it.
 */
export async function syncLowStockRequests(state?: WarehouseState): Promise<number> {
  try {
    const s = state ?? (await loadState());
    const candidates = lowStockCandidates(s);
    if (!candidates.length) return 0;
    const t = await getTenantId();
    const c = db();
    let filed = 0;
    for (const x of candidates) {
      const { error } = await c.from('wh_purchase_requests').insert({
        tenant_id: t, article_id: x.articleId, warehouse_id: x.warehouseId, quantity: x.quantity,
        requested_by: AUTO_REQUESTER, requested_role: 'system', trigger_stock: x.sellable,
        note: `Наличност ${x.sellable} при минимум ${x.minStock}.`,
      });
      if (!error) filed += 1;
      else if (error.code !== '23505') console.error('[SKLAD] auto request', error);
    }
    if (filed) console.info('[SKLAD] auto requests filed=%d', filed);
    return filed;
  } catch (err) {
    console.error('[SKLAD] auto request sync failed', err);
    return 0;
  }
}

/* ------------------------------------------------------------------ corrections */

/** Updates one of this tenant's rows; NOT_FOUND when the id is not theirs. */
async function updateOwn(
  table: 'wh_warehouses' | 'wh_counterparties' | 'wh_articles',
  id: string,
  patch: Record<string, unknown>,
  context: string,
): Promise<void> {
  const t = await getTenantId();
  const { data, error } = await db().from(table).update(patch as never).eq('tenant_id', t).eq('id', id).select('id');
  if (error) fail(context, error);
  if (!data?.length) throw new WarehouseError('NOT_FOUND', 'Записът не е намерен.');
}

export async function updateWarehouse(id: string, w: Omit<Warehouse, 'id'>): Promise<void> {
  await updateOwn('wh_warehouses', id, {
    code: w.code, name: w.name, kind: w.kind, company_id: w.companyId || null, address: w.address,
    responsible_person: w.responsiblePerson, phone: w.phone, active: w.active, operations: w.operations,
  }, 'update warehouse');
}

export async function updateCounterparty(id: string, c: Omit<Counterparty, 'id'>): Promise<void> {
  await updateOwn('wh_counterparties', id, {
    person_type: c.personType, role: c.role, name: c.name, eik: c.eik, vat_number: c.vatNumber,
    country: c.country, city: c.city, address: c.address, correspondence_address: c.correspondenceAddress,
    representative: c.representative, phone: c.phone, email: c.email, website: c.website,
    contact_person: c.contactPerson, bank: c.bank, iban: c.iban, bic: c.bic, currency: c.currency,
    payment_method: c.paymentMethod, payment_term_days: c.paymentTermDays, price_list: c.priceList,
    discount_percent: c.discountPercent, credit_limit: c.creditLimit, notes: c.notes, active: c.active,
  }, 'update counterparty');
}

export async function updateArticle(id: string, a: Omit<Article, 'id'>): Promise<void> {
  await updateOwn('wh_articles', id, {
    code: a.code, barcode: a.barcode, name: a.name, category: a.category, unit: a.unit,
    vat_rate: a.vatRate, min_stock: a.minStock, storage: a.storage, active: a.active,
  }, 'update article');
}

/** Header and lines in one transaction (wh_update_receipt). The original file stays attached. */
export async function updateReceipt(id: string, inv: Omit<Invoice, 'id' | 'previewUrl' | 'source' | 'fileName'>): Promise<void> {
  const t = await getTenantId();
  const { error } = await db().rpc('wh_update_receipt', {
    p_tenant_id: t,
    p_receipt_id: id,
    p_receipt: {
      doc_type: inv.docType ?? 'Фактура', number: inv.number, doc_date: inv.date, due_date: inv.dueDate || '',
      supplier_id: inv.supplierId, warehouse_id: inv.warehouseId, vat_rate: inv.vatRate, status: inv.status, notes: inv.notes,
    },
    p_lines: inv.lines.map((l) => ({
      article_id: l.articleId, quantity: l.quantity, unit_price: l.unitPrice, batch: l.batch, expiry_date: l.expiryDate,
    })),
  });
  if (error) {
    if (error.code === 'P0002') throw new WarehouseError('NOT_FOUND', 'Документът не е намерен.');
    fail('update receipt', error);
  }
}

/** A receiving document entered by mistake: its lines go with it (cascade), and so does its original file. */
export async function deleteReceipt(id: string): Promise<void> {
  const t = await getTenantId();
  const c = db();
  const { data, error } = await c.from('wh_receipts').delete().eq('tenant_id', t).eq('id', id).select('file_path');
  if (error) fail('delete receipt', error);
  if (!data?.length) throw new WarehouseError('NOT_FOUND', 'Документът не е намерен.');
  const path = data[0].file_path;
  if (path) {
    const rm = await c.storage.from(INVOICE_BUCKET).remove([path]);
    if (rm.error) console.error('[SKLAD] remove invoice file', rm.error);
  }
}

/** A stock issue made by mistake: removing it puts the quantity back into its batch. */
export async function deleteIssue(id: string): Promise<void> {
  const t = await getTenantId();
  const { data, error } = await db().from('wh_stock_issues').delete().eq('tenant_id', t).eq('id', id).select('id');
  if (error) fail('delete issue', error);
  if (!data?.length) throw new WarehouseError('NOT_FOUND', 'Изписването не е намерено.');
}

/** A request still waiting for a decision may be corrected or withdrawn — by staff or admin. */
export async function editPendingRequest(id: string, r: { quantity: number; warehouseId: string; note: string }): Promise<void> {
  const t = await getTenantId();
  const c = db();
  const w = await c.from('wh_warehouses').select('id').eq('tenant_id', t).eq('id', r.warehouseId).maybeSingle();
  if (w.error) fail('check warehouse', w.error);
  if (!w.data) throw new WarehouseError('INVALID', 'Складът не е намерен.');
  const { data, error } = await c.from('wh_purchase_requests').update({ quantity: r.quantity, warehouse_id: r.warehouseId, note: r.note })
    .eq('tenant_id', t).eq('id', id).is('event_id', null).eq('status', 'Чакаща').select('id');
  if (error) fail('edit request', error);
  if (!data?.length) throw new WarehouseError('CONFLICT', 'Заявката вече е обработена и не може да се променя.');
}

export async function withdrawPendingRequest(id: string): Promise<void> {
  const t = await getTenantId();
  // Automatic requests are rejected, not withdrawn: rejecting records the stock level, so it is not re-filed at once.
  const { data, error } = await db().from('wh_purchase_requests').delete().eq('tenant_id', t).eq('id', id).is('event_id', null).eq('status', 'Чакаща').neq('requested_role', 'system').select('id');
  if (error) fail('withdraw request', error);
  if (!data?.length) throw new WarehouseError('CONFLICT', 'Заявката вече е обработена и не може да се оттегли.');
}

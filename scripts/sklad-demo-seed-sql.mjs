/**
 * Prints SQL that loads the warehouse DEMO data (lib/warehouse/demo-data.ts) into
 * the wh_* tables for one tenant. Deterministic ids (md5 of the demo id), every
 * insert `on conflict do nothing` — running it twice changes nothing.
 *
 *   node --import ./tests/ts-resolve.mjs --experimental-strip-types \
 *        scripts/sklad-demo-seed-sql.mjs <tenant-uuid> > seed.sql
 *
 * Remove the demo data later with --remove (deletes exactly these ids).
 */
import { createHash } from 'node:crypto';
import { DEMO_ARTICLES, DEMO_COMPANIES, DEMO_COUNTERPARTIES, DEMO_INVOICES, DEMO_ISSUES, DEMO_WAREHOUSES } from '../lib/warehouse/demo-data.ts';

const tenant = process.argv[2];
const remove = process.argv.includes('--remove');
if (!/^[0-9a-f-]{36}$/.test(tenant ?? '')) {
  console.error('usage: sklad-demo-seed-sql.mjs <tenant-uuid> [--remove]');
  process.exit(1);
}
const uid = (demoId) => {
  const h = createHash('md5').update(`cognexa-sklad-demo:${demoId}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const q = (v) => (v === null || v === undefined || v === '' ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const s = (v) => `'${String(v ?? '').replace(/'/g, "''")}'`; // NOT NULL text, '' allowed
const arr = (a) => `array[${a.map(s).join(',')}]::text[]`;
const T = s(tenant);
const out = ['begin;'];

if (remove) {
  const ids = (xs) => xs.map((x) => s(uid(x.id))).join(',') || "''";
  out.push(`delete from public.wh_stock_issues where tenant_id = ${T} and id in (${ids(DEMO_ISSUES)});`);
  out.push(`delete from public.wh_receipts where tenant_id = ${T} and id in (${ids(DEMO_INVOICES)});`);
  out.push(`delete from public.wh_articles where tenant_id = ${T} and id in (${ids(DEMO_ARTICLES)});`);
  out.push(`delete from public.wh_counterparties where tenant_id = ${T} and id in (${ids(DEMO_COUNTERPARTIES)});`);
  out.push(`delete from public.wh_warehouses where tenant_id = ${T} and id in (${ids(DEMO_WAREHOUSES)});`);
  out.push(`delete from public.wh_companies where tenant_id = ${T} and id in (${ids(DEMO_COMPANIES)});`);
} else {
  for (const c of DEMO_COMPANIES)
    out.push(`insert into public.wh_companies (id, tenant_id, name, eik, vat_number, city, address, representative, phone, email) values (${s(uid(c.id))}, ${T}, ${s(c.name)}, ${s(c.eik)}, ${s(c.vatNumber)}, ${s(c.city)}, ${s(c.address)}, ${s(c.representative)}, ${s(c.phone)}, ${s(c.email)}) on conflict (id) do nothing;`);
  for (const w of DEMO_WAREHOUSES)
    out.push(`insert into public.wh_warehouses (id, tenant_id, code, name, kind, company_id, address, responsible_person, phone, active, operations) values (${s(uid(w.id))}, ${T}, ${s(w.code)}, ${s(w.name)}, ${s(w.kind)}, ${s(uid(w.companyId))}, ${s(w.address)}, ${s(w.responsiblePerson)}, ${s(w.phone)}, ${w.active}, ${arr(w.operations)}) on conflict (id) do nothing;`);
  for (const c of DEMO_COUNTERPARTIES)
    out.push(`insert into public.wh_counterparties (id, tenant_id, person_type, role, name, eik, vat_number, country, city, address, correspondence_address, representative, phone, email, website, contact_person, bank, iban, bic, currency, payment_method, payment_term_days, price_list, discount_percent, credit_limit, notes, active) values (${s(uid(c.id))}, ${T}, ${s(c.personType)}, ${s(c.role)}, ${s(c.name)}, ${s(c.eik)}, ${s(c.vatNumber)}, ${s(c.country)}, ${s(c.city)}, ${s(c.address)}, ${s(c.correspondenceAddress)}, ${s(c.representative)}, ${s(c.phone)}, ${s(c.email)}, ${s(c.website)}, ${s(c.contactPerson)}, ${s(c.bank)}, ${s(c.iban)}, ${s(c.bic)}, ${s(c.currency)}, ${s(c.paymentMethod)}, ${c.paymentTermDays}, ${s(c.priceList)}, ${c.discountPercent}, ${c.creditLimit}, ${s(c.notes)}, ${c.active}) on conflict (id) do nothing;`);
  for (const a of DEMO_ARTICLES)
    out.push(`insert into public.wh_articles (id, tenant_id, code, barcode, name, category, unit, vat_rate, min_stock, storage, active) values (${s(uid(a.id))}, ${T}, ${s(a.code)}, ${s(a.barcode)}, ${s(a.name)}, ${s(a.category)}, ${s(a.unit)}, ${a.vatRate}, ${a.minStock}, ${s(a.storage)}, ${a.active}) on conflict (id) do nothing;`);
  for (const i of DEMO_INVOICES) {
    out.push(`insert into public.wh_receipts (id, tenant_id, doc_type, number, doc_date, due_date, supplier_id, warehouse_id, vat_rate, source, status, file_name, notes) values (${s(uid(i.id))}, ${T}, ${s(i.docType ?? 'Фактура')}, ${s(i.number)}, ${s(i.date)}, ${q(i.dueDate)}, ${s(uid(i.supplierId))}, ${s(uid(i.warehouseId))}, ${i.vatRate}, ${s(i.source)}, ${s(i.status)}, ${q(i.fileName)}, ${s(i.notes)}) on conflict (id) do nothing;`);
    i.lines.forEach((l, n) =>
      out.push(`insert into public.wh_receipt_lines (id, tenant_id, receipt_id, line_no, article_id, quantity, unit_price, batch, expiry_date) values (${s(uid(`${i.id}:${n + 1}`))}, ${T}, ${s(uid(i.id))}, ${n + 1}, ${s(uid(l.articleId))}, ${l.quantity}, ${l.unitPrice}, ${s(l.batch)}, ${q(l.expiryDate)}) on conflict (id) do nothing;`));
  }
  for (const x of DEMO_ISSUES)
    out.push(`insert into public.wh_stock_issues (id, tenant_id, issue_date, warehouse_id, article_id, batch, quantity, reason, note) values (${s(uid(x.id))}, ${T}, ${s(x.date)}, ${s(uid(x.warehouseId))}, ${s(uid(x.articleId))}, ${s(x.batch)}, ${x.quantity}, ${s(x.reason)}, ${s(x.note)}) on conflict (id) do nothing;`);
}
out.push('commit;');
console.log(out.join('\n'));

import test from 'node:test';
import assert from 'node:assert/strict';
import { redactForStaff } from '../lib/warehouse/redact.ts';
import { computeBatches, stockByArticle } from '../lib/warehouse/stock.ts';
import { guestMayAccess } from '../lib/auth/roles.ts';
import { sectionsFor } from '../components/warehouse/sections.ts';
import * as D from '../lib/warehouse/demo-data.ts';

const S = { companies: D.DEMO_COMPANIES, warehouses: D.DEMO_WAREHOUSES, counterparties: D.DEMO_COUNTERPARTIES, articles: D.DEMO_ARTICLES, invoices: D.DEMO_INVOICES, issues: D.DEMO_ISSUES };
const TODAY = new Date(2026, 10, 25);

test('staff receive no price, invoice number, payment status or supplier firm data', () => {
  const r = redactForStaff(S);
  const json = JSON.stringify(r);
  for (const c of D.DEMO_COUNTERPARTIES) {
    for (const secret of [c.iban, c.eik, c.vatNumber, c.phone, c.email].filter(Boolean)) assert.ok(!json.includes(secret), secret);
  }
  for (const i of D.DEMO_INVOICES) assert.ok(!json.includes(i.number), i.number);
  assert.ok(r.invoices.every((i) => i.lines.every((l) => l.unitPrice === 0)));
  assert.ok(r.invoices.every((i) => i.status === 'Чернова' && !i.previewUrl && !i.fileName));
});

test('…but the stock they see is exactly the admin’s: same quantities, batches and expiry', () => {
  const full = stockByArticle(computeBatches(S.invoices, S.issues), TODAY);
  const staff = stockByArticle(computeBatches(redactForStaff(S).invoices, S.issues), TODAY);
  for (const [id, s] of full) {
    const t = staff.get(id);
    assert.equal(t.available, s.available, id);
    assert.equal(t.expired, s.expired, id);
    assert.deepEqual(t.batches.map((b) => [b.batch, b.expiryDate, b.available]), s.batches.map((b) => [b.batch, b.expiryDate, b.available]));
    assert.equal(t.value, 0);
  }
  assert.deepEqual(redactForStaff(S).counterparties.map((c) => c.name), S.counterparties.map((c) => c.name));
});

test('staff cannot open Фирми, Доставки or Фактури — not the lists, not one record, not an invoice file', () => {
  for (const p of ['/warehouse/suppliers', '/warehouse/suppliers/abc', '/warehouse/deliveries', '/warehouse/deliveries/abc', '/warehouse/suppliers', '/warehouse/invoices', '/warehouse/invoices/abc'])
    assert.equal(guestMayAccess(p, 'GET'), false, p);
  assert.equal(guestMayAccess('/api/warehouse/receipts/0f8fad5b-d9cb-469f-a165-70867728950e/file', 'GET'), false);
  for (const p of ['/warehouse/stock', '/warehouse/batches', '/warehouse/products', '/warehouse/locations', '/warehouse/requests', '/api/warehouse/state'])
    assert.equal(guestMayAccess(p, 'GET'), true, p);
});

test('the menu shows staff only their sections', () => {
  const staff = sectionsFor('guest').map((s) => s.href);
  assert.ok(!staff.some((h) => /firmi|dostavki|fakturi|recipes|waste-norms/.test(h)));
  assert.equal(sectionsFor('admin').length, staff.length + 5);
});

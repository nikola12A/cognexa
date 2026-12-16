import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { eventMaterial, relativeEventDate, sofiaDate } from '../lib/warehouse/events.ts';
import { normaliseClassification, InboxClassificationSchema } from '../lib/warehouse/extract/inbox-schema.ts';
import { isConfirmableEvent } from '../lib/warehouse/inbox.ts';
import { salesRequirements } from '../lib/warehouse/sales.ts';
import { EventDraftBody, EventConfirmBody } from '../lib/warehouse/server/schemas.ts';

const supply = { article_id: 'milk', name: 'Мляко', unit: 'л', code: 'M', available: 30, minimum: 10, pending: 3, ordered: 7, late: 10, expired: 18 };
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('events: reserve only on uncovered demand including the minimum, no double deduction for excluded supply', () => {
  const x = eventMaterial(supply, 50, 10);
  assert.deepEqual([x.requested, x.missing, x.proposed], [10, 20, 22]);
  assert.equal(eventMaterial(supply, 50, 0).proposed, 20);
  assert.equal(eventMaterial(supply, 35, 0).proposed, 5);
});

test('events: exact cover, surplus, negative balances and thousandths', () => {
  assert.equal(eventMaterial(supply, 30, 20).proposed, 0);
  assert.equal(eventMaterial(supply, 10, 100).missing, 0);
  assert.equal(eventMaterial({ ...supply, available: -1 }, 5, 0).proposed, 6);
  assert.equal(eventMaterial(supply, 30.000001, 10).proposed, 0.002);
  assert.equal(eventMaterial(supply, 30.1, 10).proposed, 0.11);
  assert.equal(eventMaterial(supply, 30.5, 0.25).proposed, 0.502);
});

test('events: banquet example keeps the milk shortage and rounds the final request after reserve', () => {
  const milk = { ...supply, unit: 'бр.', available: 83.333, minimum: 100, pending: 140, ordered: 0 };
  const plain = eventMaterial(milk, 266.666667, 0);
  const extra = eventMaterial(milk, 266.666667, 10);
  for (const row of [plain, extra]) {
    assert.deepEqual([row.required, row.available, row.requested, row.missing], [266.667, 83.333, 140, 143.334]);
  }
  assert.deepEqual([plain.beforeRounding, plain.proposed], [143.334, 144]);
  assert.deepEqual([extra.beforeRounding, extra.proposed], [157.668, 158]);
});

test('events: every countable warehouse unit rounds up, including a one-thousandth shortage', () => {
  for (const unit of ['бр.', 'чувал', 'туба', 'кашон', 'палет']) {
    const pack = { ...supply, unit };
    const row = eventMaterial(pack, 32.3, 0);
    assert.deepEqual([row.missing, row.beforeRounding, row.proposed], [2.3, 2.3, 3], unit);
    assert.equal(eventMaterial(pack, 30.001, 0).proposed, 1, unit);
  }
});

test('events: no extra pack or rounding label for exact totals and sufficient stock', () => {
  const pack = { ...supply, unit: 'туба' };
  for (const [gross, reserve, expected] of [[32.5, 20, 3], [32, 0, 2], [30, 100, 0], [20, 10, 0]]) {
    const row = eventMaterial(pack, gross, reserve);
    assert.equal(row.proposed, expected);
    assert.equal(row.beforeRounding, undefined);
  }
});

test('events: weight, volume and unrecognised units retain fractional quantities with and without reserve', () => {
  for (const unit of ['кг', 'г', 'л', 'мл', 'custom']) {
    const bulk = { ...supply, unit };
    assert.equal(eventMaterial(bulk, 45.45, 0).proposed, 15.45, unit);
    const row = eventMaterial(bulk, 45.45, 10);
    assert.equal(row.proposed, 16.995, unit);
    assert.equal(row.beforeRounding, undefined, unit);
  }
});

test('events: nested recipe with waste and shared product uses one company minimum', () => {
  const graph = {
    recipes: { menu: { outputQty: 1 }, soup: { outputQty: 1 } },
    lines: {
      menu: [{ kind: 'recipe', childRecipeId: 'soup', quantity: 1 }],
      soup: [{ kind: 'article', articleId: 'milk', qtyMode: 'net', quantity: 0.75,
        losses: [{ stage: 'cleaning', lossType: 'prep', basis: 'waste', percent: 25, source: 'manual' }] }],
    },
  };
  const req = salesRequirements(graph, [{ recipeId: 'menu', quantity: 10 }, { recipeId: 'soup', quantity: 40 }]);
  assert.deepEqual(req.materials, [{ articleId: 'milk', quantity: 50 }]);
  assert.equal(eventMaterial(supply, req.materials[0].quantity, 0).missing, 20);
});

test('events: Bulgarian dates use Sofia, including midnight, weekends and year changes', () => {
  assert.equal(sofiaDate(new Date('2026-12-16T22:15:00Z')), '2026-12-17');
  assert.equal(relativeEventDate('в събота', '2026-12-16'), '2026-12-19');
  assert.equal(relativeEventDate('ВЪВ ВТОРНИК', '2026-12-16'), '2026-12-22');
  assert.equal(relativeEventDate('утре', '2026-12-31'), '2027-01-01');
  assert.equal(relativeEventDate('някога', '2026-12-16'), null);
});

const raw = { kind: 'event_order', confidence: 'high', title: 'Банкет', reason: '', invoice: null, sales: null,
  event: { date: null, relativeDay: 'в събота', guests: 120, note: ' обяд ', warnings: [],
    lines: [{ name: 'таратор', ourRecipe: 'T1', quantity: 200 }, { name: 'десерт', ourRecipe: null, quantity: null }] } };

test('events: one strict extraction with date, menu, note and no inference from guest count', () => {
  assert.ok(InboxClassificationSchema.safeParse(raw).success);
  const x = normaliseClassification(raw, '2026-12-16');
  assert.equal(x.event.date, '2026-12-19');
  assert.equal(x.event.note, 'обяд');
  assert.equal(x.event.lines[0].quantity, 200);
  assert.equal(x.event.lines[1].quantity, null);
  assert.equal(x.event.guests, 120);
  assert.ok(x.warnings.length >= 2);
  assert.equal(x.sales, null);
});

test('events: unclear/other classification, invalid dates and empty menus', () => {
  assert.equal(normaliseClassification({ ...raw, confidence: 'low' }).event, null);
  assert.equal(normaliseClassification({ ...raw, kind: 'sales' }).event, null);
  const e = normaliseClassification({ ...raw, event: { ...raw.event, date: '2027-02-29', guests: -2, lines: [] } });
  assert.equal(e.event.date, null);
  assert.equal(e.event.guests, null);
  assert.ok(e.warnings.length);
  assert.deepEqual(normaliseClassification({ ...raw, event: null }).event.lines, []);
});

test('events: old open items are supported, other or closed items refused', () => {
  for (const s of ['awaiting_confirmation', 'awaiting_stage']) assert.ok(isConfirmableEvent('event_order', s));
  for (const s of ['new', 'confirmed', 'rejected']) assert.ok(!isConfirmableEvent('event_order', s));
  assert.ok(!isConfirmableEvent('sales', 'awaiting_confirmation'));
});

test('events: strict server inputs reject fake totals, bad dates, invalid precision and missing preview', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const d = { date: '2026-12-19', warehouseId: id, reserve: 0, note: '', guests: null, lines: [{recipeId: id, quantity: 2.125}] };
  assert.ok(EventDraftBody.safeParse(d).success);
  assert.ok(!EventConfirmBody.safeParse(d).success);
  assert.ok(EventConfirmBody.safeParse({ ...d, fingerprint: 'a'.repeat(64) }).success);
  for (const patch of [{date:'2026-02-30'}, {reserve:101}, {reserve:-1}, {guests:1.2}, {lines:[]}, {proposed:9},
    {lines:[{recipeId:id, quantity:0.0001}]}, {lines:[{recipeId:id, quantity:0}]}]) {
    assert.ok(!EventDraftBody.safeParse({ ...d, ...patch }).success);
  }
});

test('events: additive tables, caller permissions, single confirmation and no stock writes', () => {
  const sql = read('supabase/migrations/0021_warehouse_events.sql');
  assert.doesNotMatch(sql, /\bdrop\b|\brename\b|alter column|delete from|wh_stock_issues|wh_create_sale|security definer/i);
  for (const name of ['wh_events','wh_event_lines']) assert.ok(sql.includes('alter table public.' + name + ' enable row level security'));
  assert.match(sql, /for update/);
  assert.match(sql, /wh_inbox_state/);
  assert.match(sql, /wh_event_changed/);
  assert.match(sql, /b.expiry_date < p_date/);
  assert.match(sql, /r.expected_date <= p_date/);
  assert.match(sql, /foreign key \(tenant_id, event_id\)/);
  assert.equal((sql.match(/from public, anon, authenticated/g) ?? []).length, 3);
});

test('events: tenant filters, preview is read only and every API handler checks admin', () => {
  const server = read('lib/warehouse/server/events.ts');
  for (const stmt of server.match(/\.from\('wh_[^;]+;/g)) assert.match(stmt, /\.eq\('tenant_id'/);
  for (const stmt of server.match(/\.rpc\('wh_[^;]+;/g)) assert.match(stmt, /p_tenant_id: t/);
  const preview = read('app/api/warehouse/inbox/[id]/event/preview/route.ts');
  assert.doesNotMatch(preview, /confirmEvent|syncLowStockRequests|\.rpc\(|\.insert\(/);
  const routes = preview + read('app/api/warehouse/inbox/[id]/event/route.ts');
  assert.equal((routes.match(/if \(\(await currentRole\(\)\) !== 'admin'\) return forbidden\(\)/g) ?? []).length, 3);
  assert.match(server, /preview.fingerprint !== fingerprint/);
});

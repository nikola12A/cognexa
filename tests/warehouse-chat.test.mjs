import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deliveriesQuery, directoryQuery, expiryQuery, isEmptyResult, isWarehouseQuestion, issuesQuery, matchesAll, stockQuery, wordsMatch,
} from '../lib/warehouse/chat/query.ts';
import { buildRagPrompt } from '../lib/rag/prompt/index.ts';
import { CHAT_ABSTENTION_MARKER } from '../lib/rag/config.ts';
import * as D from '../lib/warehouse/demo-data.ts';

/**
 * What the chat is told about the warehouse — the evaluation set of warehouse
 * questions with known answers. Every expected number below is the one the „Склад"
 * screens show for the demo data on the same day, so the chat and the screens cannot
 * drift apart without this file failing.
 */
const S = {
  companies: D.DEMO_COMPANIES, warehouses: D.DEMO_WAREHOUSES, counterparties: D.DEMO_COUNTERPARTIES,
  articles: D.DEMO_ARTICLES, invoices: D.DEMO_INVOICES, issues: D.DEMO_ISSUES,
};
const TODAY = new Date(2026, 10, 25); // 25 Nov 2026, local

test('Bulgarian word forms match without a stemmer', () => {
  assert.ok(wordsMatch('мляко', 'млякото'));
  assert.ok(wordsMatch('доставчик', 'доставки'));
  assert.ok(wordsMatch('яйца', 'яйцата'));
  assert.ok(!wordsMatch('мляко', 'масло'));
  assert.ok(!wordsMatch('001', '0010'), 'short numbers must not prefix-match');
  assert.ok(matchesAll('прясно мляко', 'Мляко прясно 3%, 1 л'));
});

test('Q: колко прясно мляко имаме? → 250 бр. продаваеми, 12 бр. с изтекъл срок, над минимума 200', () => {
  const r = stockQuery(S, { search: 'прясно мляко' }, TODAY);
  assert.equal(r.rows.length, 1);
  const [m] = r.rows;
  assert.equal(m.code, 'МЛК-001');
  assert.deepEqual([m.sellable, m.expired, m.minimum, m.level], [250, 12, 200, 'достатъчна']);
  assert.deepEqual(m.batches.map((b) => [b.batch, b.available, b.expiryStatus]), [['М-1014', 12, 'изтекъл'], ['М-1120', 250, 'до 7 дни']]);
});

test('Q: an article not in the catalogue returns nothing (the chat must then abstain)', () => {
  const r = stockQuery(S, { search: 'шоколад' }, TODAY);
  assert.equal(r.rows.length, 0);
  assert.ok(isEmptyResult(r));
});

test('Q: кое изтича до 7 дни? → expired and ≤7-day batches only, nearest first', () => {
  const r = expiryQuery(S, { withinDays: 7 }, TODAY);
  assert.ok(r.rows.length > 0);
  for (const row of r.rows) assert.ok(row.daysToExpiry <= 7);
  const dates = r.rows.map((x) => x.expiryDate);
  assert.deepEqual(dates, [...dates].sort());
  assert.ok(r.rows.some((x) => x.batch === 'М-1120' && x.available === 250));
});

test('Q: какво сме получили от Балкан Фреш и за колко? → 4 documents, 1 866,72 € with VAT', () => {
  const r = deliveriesQuery(S, { search: 'Балкан Фреш' }, TODAY);
  assert.equal(r.totals.documents, 4);
  assert.equal(r.totals.grossEUR, 1866.72);
  assert.ok(r.rows.every((x) => x.supplier === 'Балкан Фреш ООД'));
});

test('Q: кои фактури са неплатени (чернови)? → 2, 2 593,20 €', () => {
  const r = deliveriesQuery(S, { status: 'Чернова' }, TODAY);
  assert.equal(r.totals.documents, 2);
  assert.equal(r.totals.grossEUR, 2593.2);
});

test('Q: overdue is computed from the due date, never for paid documents', () => {
  const late = new Date(2027, 0, 31);
  const r = deliveriesQuery(S, {}, late);
  for (const row of r.rows) assert.equal(row.overdue, row.status !== 'Платена');
});

test('Q: IBAN на доставчика с ЕИК 115000002 → Балкан Фреш', () => {
  const r = directoryQuery(S, { search: '115000002' });
  assert.equal(r.suppliers.length, 1);
  assert.equal(r.suppliers[0].name, 'Балкан Фреш ООД');
  assert.match(r.suppliers[0].iban, /^BG/);
});

test('no internal id ever reaches the model', () => {
  const all = JSON.stringify([
    stockQuery(S, {}, TODAY), expiryQuery(S, { withinDays: 3650 }, TODAY), deliveriesQuery(S, {}, TODAY), issuesQuery(S, {}), directoryQuery(S, {}),
  ]);
  for (const id of ['art-1', 'inv-1', 'cp-1', 'wh-1', 'co-1', 'iss-1']) assert.ok(!all.includes(`"${id}"`), id);
});

test('issues: quantities are totalled per unit, never across units', () => {
  const r = issuesQuery(S, {});
  assert.ok(Object.keys(r.totalQuantityByUnit).length > 1);
});

test('router: warehouse questions go to the tools, plainly unrelated ones never reach the model', () => {
  for (const q of ['Колко мляко имаме?', 'Кое изтича тази седмица?', 'Какво ни доставя Тракия Агро?', 'How much yoghurt is in stock?', 'Брашно', 'МЛК-001', 'Кои фактури са неплатени?'])
    assert.equal(isWarehouseQuestion(q, S), true, q);
  for (const q of ['Каква е столицата на Франция?', 'Какви са условията за отпуск?', 'Какъв е срокът на договора?', 'Кой е управител?'])
    assert.equal(isWarehouseQuestion(q, S), false, q);
});

test('prompt without tools is byte-identical to the document-only prompt (no regression)', () => {
  const a = buildRagPrompt('Въпрос?', []).render();
  const b = buildRagPrompt('Въпрос?', [], {}).render();
  assert.equal(a, b);
  assert.ok(!a.includes('warehouse'));
});

test('prompt with tools: tools segment sits between the excerpts and the rules; the marker is named once', () => {
  const env = buildRagPrompt('Колко мляко?', [], { tools: '<warehouse_tools>x</warehouse_tools>' });
  assert.deepEqual(env.segments.map((s) => s.id), ['system', 'company', 'rag-context', 'tools', 'output']);
  const r = env.render();
  assert.ok(r.indexOf('</document_excerpts>') < r.indexOf('<warehouse_tools>'));
  assert.ok(r.indexOf('<warehouse_tools>') < r.indexOf('<answer_rules>'));
  assert.equal(r.split(CHAT_ABSTENTION_MARKER).length - 1, 1);
  assert.ok(r.includes('warehouse tool'));
});

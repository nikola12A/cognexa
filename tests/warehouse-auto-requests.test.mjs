import test from 'node:test';
import assert from 'node:assert/strict';
import { lowStockCandidates, suggestedQuantity } from '../lib/warehouse/requests.ts';
import { computeBatches, stockByArticle } from '../lib/warehouse/stock.ts';
import * as D from '../lib/warehouse/demo-data.ts';

const TODAY = new Date(2026, 10, 25);
const base = { articles: D.DEMO_ARTICLES, warehouses: D.DEMO_WAREHOUSES, invoices: D.DEMO_INVOICES, issues: D.DEMO_ISSUES, requests: [] };
const sellableOf = (s, id) => { const st = stockByArticle(computeBatches(s.invoices, s.issues), TODAY).get(id); return st ? Math.round((st.available - st.expired) * 1000) / 1000 : 0; };
const req = (o) => ({ id: 'r', articleId: 'art-1', warehouseId: 'wh-1', quantity: 1, note: '', requestedBy: 'x', requestedRole: 'guest', status: 'Чакаща', supplierId: '', orderedQuantity: null, expectedDate: '', decisionNote: '', createdAt: '2026-11-20T10:00:00Z', decidedAt: '', receivedAt: '', triggerStock: null, ...o });
// Force art-1 (fresh milk, min 200) below its minimum by issuing 100 more.
const low = { ...base, issues: [...D.DEMO_ISSUES, { id: 'x', date: '2026-11-25', warehouseId: 'wh-1', articleId: 'art-1', batch: 'М-1120', quantity: 100, reason: 'Продажба', note: '' }] };

test('every candidate is really below its minimum, and nothing at or above it is filed', () => {
  for (const c of lowStockCandidates(base, TODAY)) assert.ok(c.sellable < c.minStock);
  const ids = new Set(lowStockCandidates(base, TODAY).map((c) => c.articleId));
  for (const a of D.DEMO_ARTICLES) if (a.minStock > 0 && sellableOf(base, a.id) >= a.minStock) assert.ok(!ids.has(a.id), a.code);
});

test('an article that falls below its minimum gets a request, into the warehouse it was last received in', () => {
  const c = lowStockCandidates(low, TODAY).find((x) => x.articleId === 'art-1');
  assert.ok(c, 'art-1 at 150 < 200 must be filed');
  assert.equal(c.sellable, 150);
  assert.equal(c.warehouseId, 'wh-1');
  assert.equal(c.quantity, suggestedQuantity(200, 150)); // 2×200 − 150 = 250
  assert.equal(c.quantity, 250);
});

test('no automatic request while any request for the article is open', () => {
  for (const status of ['Чакаща', 'Поръчана']) {
    const s = { ...low, requests: [req({ status })] };
    assert.ok(!lowStockCandidates(s, TODAY).some((x) => x.articleId === 'art-1'), status);
  }
});

test('a rejected automatic request is not re-filed at the same stock — only after the stock moves again', () => {
  const rejected = req({ requestedRole: 'system', status: 'Отхвърлена', triggerStock: 150 });
  assert.ok(!lowStockCandidates({ ...low, requests: [rejected] }, TODAY).some((x) => x.articleId === 'art-1'));
  const moved = { ...low, requests: [rejected], issues: [...low.issues, { id: 'y', date: '2026-11-25', warehouseId: 'wh-1', articleId: 'art-1', batch: 'М-1120', quantity: 10, reason: 'Продажба', note: '' }] };
  assert.ok(lowStockCandidates(moved, TODAY).some((x) => x.articleId === 'art-1'));
});

test('a rejected MANUAL request does not suppress the automatic one', () => {
  const s = { ...low, requests: [req({ status: 'Отхвърлена', requestedRole: 'guest' })] };
  assert.ok(lowStockCandidates(s, TODAY).some((x) => x.articleId === 'art-1'));
});

test('inactive articles and articles without a minimum are never filed', () => {
  const s = { ...low, articles: D.DEMO_ARTICLES.map((a) => (a.id === 'art-1' ? { ...a, active: false } : a.id === 'art-2' ? { ...a, minStock: 0 } : a)) };
  const ids = lowStockCandidates(s, TODAY).map((x) => x.articleId);
  assert.ok(!ids.includes('art-1') && !ids.includes('art-2'));
});

test('suggested quantity: at least what is missing, at least 1', () => {
  assert.equal(suggestedQuantity(30, 55), 5);
  assert.equal(suggestedQuantity(10, -4), 20);
  assert.equal(suggestedQuantity(1, 0.5), 2);
  assert.ok(suggestedQuantity(0, 0) >= 1);
});

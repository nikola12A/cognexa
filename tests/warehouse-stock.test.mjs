import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateFefo, computeBatches, daysUntil, expiryState, stockByArticle, stockLevel } from '../lib/warehouse/stock.ts';
import { suppliedItems } from '../lib/warehouse/supplies.ts';
import { DEMO_ARTICLES, DEMO_INVOICES, DEMO_ISSUES } from '../lib/warehouse/demo-data.ts';

const TODAY = new Date(2026, 10, 25); // 25 Nov 2026, local

test('stock = delivered − issued, per batch', () => {
  const b = computeBatches(DEMO_INVOICES, DEMO_ISSUES);
  const milkOld = b.find((x) => x.batch === 'М-1014');
  const milkNew = b.find((x) => x.batch === 'М-1120');
  assert.deepEqual([milkOld.received, milkOld.issued, milkOld.available], [300, 288, 12]);
  assert.deepEqual([milkNew.received, milkNew.issued, milkNew.available], [400, 150, 250]);
});

test('every article in stock was delivered by a supplier, and every delivered article is in the catalogue', () => {
  const delivered = new Set(DEMO_INVOICES.flatMap((i) => i.lines.map((l) => l.articleId)));
  const catalogue = new Set(DEMO_ARTICLES.map((a) => a.id));
  for (const id of delivered) assert.ok(catalogue.has(id), `${id} delivered but not in catalogue`);
  const stocked = new Set(computeBatches(DEMO_INVOICES, DEMO_ISSUES).map((b) => b.articleId));
  for (const id of stocked) assert.ok(delivered.has(id));
});

test('no batch is ever issued below zero in the demo data', () => {
  for (const b of computeBatches(DEMO_INVOICES, DEMO_ISSUES)) assert.ok(b.available >= 0, `${b.batch} = ${b.available}`);
});

test('stock per article separates expired quantity and finds the nearest sellable expiry', () => {
  const s = stockByArticle(computeBatches(DEMO_INVOICES, DEMO_ISSUES), TODAY).get('art-1');
  assert.equal(s.available, 262);
  assert.equal(s.expired, 12);
  assert.equal(s.nearestExpiry, '2026-11-30');
});

test('expiry states and day counts', () => {
  assert.equal(daysUntil('2026-11-25', TODAY), 0);
  assert.equal(expiryState('2026-11-25', TODAY), 'week'); // usable through its expiry day
  assert.equal(expiryState('2026-11-24', TODAY), 'expired');
  assert.equal(expiryState('2026-12-02', TODAY), 'week');
  assert.equal(expiryState('2026-12-03', TODAY), 'month');
  assert.equal(expiryState('2027-02-01', TODAY), 'ok');
});

test('stock levels against the minimum', () => {
  assert.equal(stockLevel(0, 5), 'out');
  assert.equal(stockLevel(3, 5), 'low');
  assert.equal(stockLevel(5, 5), 'ok');
});

test('FEFO takes the earliest-expiring sellable batch first and skips expired ones', () => {
  const batches = [
    { batch: 'A', expiryDate: '2026-11-20', available: 50 }, // expired
    { batch: 'B', expiryDate: '2026-12-10', available: 30 },
    { batch: 'C', expiryDate: '2026-11-28', available: 10 },
  ];
  const r = allocateFefo(batches, 25, { today: TODAY });
  assert.deepEqual(r.allocations.map((a) => [a.batch, a.quantity]), [['C', 10], ['B', 15]]);
  assert.equal(r.shortfall, 0);
});

test('FEFO reports a shortfall instead of over-issuing', () => {
  const r = allocateFefo([{ batch: 'B', expiryDate: '2026-12-10', available: 30 }], 40, { today: TODAY });
  assert.equal(r.allocations[0].quantity, 30);
  assert.equal(r.shortfall, 10);
});

test('write-offs may take expired batches, oldest first', () => {
  const r = allocateFefo(
    [{ batch: 'A', expiryDate: '2026-11-20', available: 12 }, { batch: 'B', expiryDate: '2026-12-10', available: 30 }],
    12,
    { includeExpired: true, today: TODAY },
  );
  assert.deepEqual(r.allocations.map((a) => a.batch), ['A']);
});

test('supplier deliveries group by catalogue article', () => {
  const milk = suppliedItems(DEMO_INVOICES, 'cp-1').find((x) => x.articleId === 'art-1');
  assert.equal(milk.quantity, 700);
  assert.equal(milk.deliveries, 2);
});

test('next batch is suggested from the previous one: supplier, price, shelf life, batch number', async () => {
  const { suggestNextBatch } = await import('../lib/warehouse/stock.ts');
  // Last milk: М-1120 received 2026-11-20, expires 2026-11-30 (10 days), 1.15 €, from cp-1.
  const s = suggestNextBatch(DEMO_INVOICES, 'art-1', '2026-11-25');
  assert.deepEqual(s, { supplierId: 'cp-1', unitPrice: 1.15, expiryDate: '2026-12-05', batch: 'М-1125' });
  assert.deepEqual(suggestNextBatch(DEMO_INVOICES, 'no-such-article', '2026-11-25'), {});
});

test('a newly received batch is tracked by expiry like the others', () => {
  const extra = { ...DEMO_INVOICES[0], id: 'x', date: '2026-11-25', lines: [{ articleId: 'art-1', quantity: 100, unitPrice: 1.15, batch: 'М-1125', expiryDate: '2026-12-01' }] };
  const b = computeBatches([...DEMO_INVOICES, extra], DEMO_ISSUES).find((x) => x.batch === 'М-1125');
  assert.equal(b.available, 100);
  assert.equal(expiryState(b.expiryDate, TODAY), 'week');
});

test('batch and expiry are optional: an unbatched receipt is stock with no expiry state', () => {
  const inv = { ...DEMO_INVOICES[0], id: 'u', lines: [{ articleId: 'art-7', quantity: 5, unitPrice: 19, batch: '', expiryDate: '' }] };
  const b = computeBatches([inv], []).find((x) => x.batch === '');
  assert.equal(b.available, 5);
  assert.equal(expiryState('', TODAY), 'none');
});

test('FEFO serves dated batches before undated ones', () => {
  const r = allocateFefo(
    [{ batch: '', expiryDate: '', available: 50 }, { batch: 'D', expiryDate: '2027-01-01', available: 5 }],
    8,
    { today: TODAY },
  );
  assert.deepEqual(r.allocations.map((a) => [a.batch, a.quantity]), [['D', 5], ['', 3]]);
});

test('negative stock: issuing more than received is kept as a negative pool and counts in the total', () => {
  const issue = { id: 'n', date: '2026-11-25', warehouseId: 'wh-1', articleId: 'art-4', batch: '', quantity: 30, reason: 'Продажба', note: '' };
  const batches = computeBatches(DEMO_INVOICES, [...DEMO_ISSUES, issue], 'wh-1');
  const pool = batches.find((x) => x.articleId === 'art-4' && x.batch === '');
  assert.equal(pool.available, -30);
  const s = stockByArticle(batches, TODAY).get('art-4');
  assert.equal(s.available, -30);
  assert.equal(stockLevel(s.available - s.expired, 100), 'negative');
});

test('a later unbatched receipt offsets the negative pool', () => {
  const issue = { id: 'n', date: '2026-11-25', warehouseId: 'wh-1', articleId: 'art-4', batch: '', quantity: 30, reason: 'Продажба', note: '' };
  const receipt = { ...DEMO_INVOICES[0], id: 'r', warehouseId: 'wh-1', lines: [{ articleId: 'art-4', quantity: 50, unitPrice: 0.9, batch: '', expiryDate: '' }] };
  const pool = computeBatches([...DEMO_INVOICES, receipt], [...DEMO_ISSUES, issue], 'wh-1').find((x) => x.articleId === 'art-4' && x.batch === '');
  assert.equal(pool.available, 20);
});

test('two warehouses keep separate stock of the same article', () => {
  const all = stockByArticle(computeBatches(DEMO_INVOICES, DEMO_ISSUES), TODAY).get('art-2').available;
  const sofia = stockByArticle(computeBatches(DEMO_INVOICES, DEMO_ISSUES, 'wh-1'), TODAY).get('art-2').available;
  const plovdiv = stockByArticle(computeBatches(DEMO_INVOICES, DEMO_ISSUES, 'wh-2'), TODAY).get('art-2').available;
  assert.equal(sofia, 26);
  assert.equal(plovdiv, 20);
  assert.equal(all, sofia + plovdiv);
});

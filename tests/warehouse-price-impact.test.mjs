import test from 'node:test';
import assert from 'node:assert/strict';
import {
  receiptPriceShift, recentPriceShift, recipesUsingArticles, recipeImpacts, impactSummary, formatPct,
} from '../lib/warehouse/recipes/price-impact.ts';
import { lastDeliveryPrices } from '../lib/warehouse/recipes/prices.ts';

const row = (articleId, unitPrice, receiptId, docDate, createdAt, lineNo = 1) => ({
  articleId, quantity: 10, unitPrice, lineNo, docDate, docNumber: `№${receiptId}`,
  receiptCreatedAt: createdAt, supplierName: 'Балкан Фреш', receiptId,
});

const recipe = (id, name, outputQty = 1) => ({
  id, code: id, name, category: '', description: '', unit: 'бр.', outputQty, status: 'Активна',
});
const art = (articleId, quantity) => ({ kind: 'article', articleId, quantity, note: '' });
const sub = (childRecipeId, quantity) => ({ kind: 'recipe', childRecipeId, quantity, note: '' });

test('receiptPriceShift: up, new and unchanged', () => {
  const rows = [
    row('A', 0.9, 'R1', '2026-12-01', '2026-12-01T08:00:00Z'),
    row('C', 2, 'R1', '2026-12-01', '2026-12-01T08:00:00Z', 2),
    row('A', 0.95, 'R2', '2026-12-10', '2026-12-10T08:00:00Z'),
    row('B', 3, 'R2', '2026-12-10', '2026-12-10T08:00:00Z', 2),
    row('C', 2, 'R2', '2026-12-10', '2026-12-10T08:00:00Z', 3),
  ];
  const { changes, before, after } = receiptPriceShift(rows, 'R2');
  assert.equal(changes.length, 2);
  const a = changes.find((c) => c.articleId === 'A');
  assert.equal(a.before, 0.9);
  assert.equal(a.after, 0.95);
  assert.equal(a.kind, 'up');
  assert.ok(Math.abs(a.pct - 5.5556) < 0.001);
  const b = changes.find((c) => c.articleId === 'B');
  assert.equal(b.kind, 'new');
  assert.equal(b.before, null);
  assert.equal(b.pct, null);
  assert.equal(changes.find((c) => c.articleId === 'C'), undefined);
  assert.equal(before.A.unitPrice, 0.9);
  assert.equal(after.A.unitPrice, 0.95);
});

test('receiptPriceShift: an OLD receipt is compared with what came before it, not with today', () => {
  const rows = [
    row('A', 0.8, 'R0', '2026-11-01', '2026-11-01T08:00:00Z'),
    row('A', 0.9, 'R1', '2026-12-01', '2026-12-01T08:00:00Z'),
    row('A', 1.2, 'R2', '2026-12-10', '2026-12-10T08:00:00Z'),
  ];
  const { changes } = receiptPriceShift(rows, 'R1');
  assert.equal(changes.length, 1);
  assert.equal(changes[0].before, 0.8);
  assert.equal(changes[0].after, 0.9);
  assert.equal(receiptPriceShift(rows, 'nope').changes.length, 0);
});

test('recipesUsingArticles: nested structures, absent unrelated, cycle-safe', () => {
  const graph = {
    recipes: { T: recipe('T', 'Торта'), K: recipe('K', 'Крем'), X: recipe('X', 'Хляб'), L1: recipe('L1', 'Цикъл1'), L2: recipe('L2', 'Цикъл2') },
    lines: {
      T: [sub('K', 1)], K: [art('A', 1)], X: [art('Z', 1)],
      L1: [sub('L2', 1), art('A', 1)], L2: [sub('L1', 1)],
    },
  };
  const ids = recipesUsingArticles(graph, ['A']);
  assert.ok(ids.includes('K'));
  assert.ok(ids.includes('T'));
  assert.ok(!ids.includes('X'));
  assert.ok(ids.includes('L1') && ids.includes('L2'));
});

test('recipeImpacts: per unit via costRecipe, significance, tiny changes dropped, new price flagged, sorted', () => {
  const graph = {
    recipes: {
      TAR: recipe('TAR', 'Таратор', 2),
      CAKE: recipe('CAKE', 'Торта'),
      CREAM: recipe('CREAM', 'Крем'),
      SALT: recipe('SALT', 'Солено'),
      NEWR: recipe('NEWR', 'Нова'),
    },
    lines: {
      TAR: [art('MILK', 2), art('CUC', 1)],
      CREAM: [art('MILK', 1)],
      CAKE: [sub('CREAM', 1), art('FLOUR', 1)],
      SALT: [art('SALT_A', 1)],
      NEWR: [art('B', 1), art('MILK', 1)],
    },
  };
  const before = lastDeliveryPrices([
    row('MILK', 0.9, 'R1', '2026-12-01', 'x'), row('CUC', 5, 'R1', '2026-12-01', 'x', 2),
    row('FLOUR', 1, 'R1', '2026-12-01', 'x', 3), row('SALT_A', 1, 'R1', '2026-12-01', 'x', 4),
  ]);
  const after = lastDeliveryPrices([
    row('MILK', 0.95, 'R2', '2026-12-10', 'y'), row('CUC', 5, 'R1', '2026-12-01', 'x', 2),
    row('FLOUR', 1, 'R1', '2026-12-01', 'x', 3), row('SALT_A', 1.004, 'R2', '2026-12-10', 'y', 2),
    row('B', 2, 'R2', '2026-12-10', 'y', 3),
  ]);
  const impacts = recipeImpacts(graph, before, after, ['MILK', 'SALT_A', 'B']);
  const tar = impacts.find((i) => i.recipeId === 'TAR');
  // Таратор makes 2 units from 2 × milk + 1 cucumber: (1.8 + 5) / 2 = 3.40 → (1.9 + 5) / 2 = 3.45
  assert.ok(Math.abs(tar.before - 3.4) < 1e-9);
  assert.ok(Math.abs(tar.after - 3.45) < 1e-9);
  assert.ok(Math.abs(tar.pct - 1.4706) < 0.001);
  assert.equal(tar.significant, false);
  const cream = impacts.find((i) => i.recipeId === 'CREAM');
  assert.equal(cream.significant, true); // 0.90 → 0.95 = +5.6 %
  assert.ok(impacts.find((i) => i.recipeId === 'CAKE'), 'nested parent is listed');
  assert.equal(impacts.find((i) => i.recipeId === 'SALT'), undefined, '< half a cent is dropped');
  const nr = impacts.find((i) => i.recipeId === 'NEWR');
  assert.equal(nr.pct, null);
  assert.equal(nr.newPrice, true);
  // sorted by |pct| desc, unknown last
  assert.equal(impacts[impacts.length - 1].recipeId, 'NEWR');
  for (let i = 1; i < impacts.length - 1; i++) assert.ok(Math.abs(impacts[i - 1].pct) >= Math.abs(impacts[i].pct));
});

const imp = (name, before, after, pct) => ({
  recipeId: name, code: name, name, unit: 'бр.', before, after, delta: after - before, pct,
  significant: pct !== null && Math.abs(pct) >= 5, newPrice: pct === null, incompleteAfter: false,
});

test('impactSummary: exact Bulgarian sentences', () => {
  assert.equal(impactSummary([]), 'Няма промени в себестойността на рецептите.');
  assert.equal(
    impactSummary([imp('Таратор', 6.29, 6.51, 3.4976), imp('Торта', 10, 10.5, 5)]),
    'Поскъпнаха 2 рецепти: Таратор 6,29 → 6,51 €, +3,5 %; Торта 10,00 → 10,50 €, +5,0 %',
  );
  assert.equal(impactSummary([imp('Таратор', 6.29, 6.51, 3.4976)]), 'Поскъпна 1 рецепта: Таратор 6,29 → 6,51 €, +3,5 %');
  assert.equal(impactSummary([imp('Крем', 2, 1.958, -2.1)]), 'Поевтиня 1 рецепта: Крем 2,00 → 1,96 €, −2,1 %');
  assert.equal(
    impactSummary([imp('А', 2, 1.9, -5), imp('Б', 3, 2.94, -2)]),
    'Поевтиняха 2 рецепти: А 2,00 → 1,90 €, −5,0 %; Б 3,00 → 2,94 €, −2,0 %',
  );
  assert.equal(
    impactSummary([imp('Нова', 1, 3, null), imp('Крем', 2, 1.958, -2.1)]),
    'Поскъпна 1 рецепта: Нова 1,00 → 3,00 € (нова цена). Поевтиня 1 рецепта: Крем 2,00 → 1,96 €, −2,1 %',
  );
  assert.equal(formatPct(3.4976), '+3,5 %');
});

test('recentPriceShift: only articles whose latest receipt is recent; usable by recipeImpacts', () => {
  const rows = [
    row('A', 0.9, 'R1', '2026-11-01', '2026-11-01T08:00:00Z'),
    row('A', 0.95, 'R2', '2026-12-10', '2026-12-10T08:00:00Z'),
    row('B', 3, 'R1', '2026-11-01', '2026-11-01T08:00:00Z', 2),
    row('N', 4, 'R2', '2026-12-10', '2026-12-10T08:00:00Z', 2),
  ];
  const { before, after, changes } = recentPriceShift(rows, '2026-12-01T00:00:00Z');
  assert.deepEqual(changes.map((c) => c.articleId).sort(), ['A', 'N']);
  assert.equal(before.A.unitPrice, 0.9);
  assert.equal(after.A.unitPrice, 0.95);
  assert.equal(before.B.unitPrice, 3);
  assert.equal(before.N, undefined);
  assert.equal(changes.find((c) => c.articleId === 'N').kind, 'new');
  const graph = { recipes: { T: recipe('T', 'Таратор') }, lines: { T: [art('A', 1), art('B', 1)] } };
  const impacts = recipeImpacts(graph, before, after, changes.map((c) => c.articleId));
  assert.equal(impacts.length, 1);
  assert.ok(Math.abs(impacts[0].delta - 0.05) < 1e-9);
  assert.equal(recentPriceShift(rows, '2026-12-11T00:00:00Z').changes.length, 0);
});

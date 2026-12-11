import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allowedChildRecipes, costRecipe, cycleMessage, explode, findCyclePath, formatQty6, lastDeliveryPrices,
  RecipeCycleError, round6, scaleFactor,
} from '../lib/warehouse/recipes/index.ts';

/* ------------------------------------------------------------------ helpers */

const recipe = (id, extra = {}) => ({
  id, code: extra.code ?? id, name: extra.name ?? id, category: '', description: '',
  unit: extra.unit ?? 'бр.', outputQty: extra.outputQty ?? 1, status: 'Активна',
});
const art = (articleId, quantity) => ({ kind: 'article', articleId, quantity, note: '' });
const sub = (childRecipeId, quantity = 1) => ({ kind: 'recipe', childRecipeId, quantity, note: '' });
const res = (kind, name, unit, rate, quantity) => ({ kind, name, unit, rate, quantity, note: '' });

/** graph({ A: { lines: [...], outputQty, name, code } }) */
function graph(spec) {
  const g = { recipes: {}, lines: {} };
  for (const [id, s] of Object.entries(spec)) {
    g.recipes[id] = recipe(id, s);
    g.lines[id] = s.lines ?? [];
  }
  return g;
}

const price = (articleId, unitPrice, extra = {}) => ({
  articleId, unitPrice, quantity: 10, docDate: '2026-11-20', docNumber: 'F-1', supplierName: 'Доставчик', vatIncluded: false, ...extra,
});

/* ------------------------------------------------------------------ cycles */

test('cycle: A→B, proposing B→A returns the path and a readable Bulgarian message', () => {
  const g = graph({
    A: { lines: [sub('B')], name: 'Торта', code: 'R-01' },
    B: { lines: [], name: 'Крем', code: 'R-02' },
  });
  const path = findCyclePath(g, 'B', [sub('A')]);
  assert.deepEqual(path, ['B', 'A', 'B']);
  const fromA = findCyclePath(g, 'A', [sub('B')]);
  assert.equal(fromA, null);
  // The same cycle described from A's side (A edited to contain B while B already contains A).
  const g2 = graph({
    A: { lines: [], name: 'Торта', code: 'R-01' },
    B: { lines: [sub('A')], name: 'Крем', code: 'R-02' },
  });
  const p2 = findCyclePath(g2, 'A', [sub('B')]);
  assert.deepEqual(p2, ['A', 'B', 'A']);
  assert.equal(
    cycleMessage(p2, g2),
    'Циклично влагане: Торта (R-01) → Крем (R-02) → Торта (R-01). Структура не може да съдържа себе си — нито пряко, нито чрез друга структура.',
  );
});

test('cycle: self reference and a deep chain', () => {
  const g = graph({ A: { lines: [] } });
  assert.deepEqual(findCyclePath(g, 'A', [sub('A')]), ['A', 'A']);
  const deep = graph({ A: { lines: [sub('B')] }, B: { lines: [sub('C')] }, C: { lines: [] } });
  assert.deepEqual(findCyclePath(deep, 'C', [sub('A')]), ['C', 'A', 'B', 'C']);
  assert.match(cycleMessage(['X', 'X'], deep), /X → X/, 'unknown id is shown as the id');
});

test('cycle: no false positive on a diamond or on a sub-structure reused by many parents', () => {
  const diamond = graph({ A: { lines: [sub('B'), sub('C')] }, B: { lines: [sub('D')] }, C: { lines: [sub('D')] }, D: { lines: [art('a1', 1)] } });
  assert.equal(findCyclePath(diamond, 'A', diamond.lines.A), null);
  const reuse = graph({ P1: { lines: [] }, P2: { lines: [sub('D')] }, P3: { lines: [sub('D')] }, D: { lines: [] } });
  assert.equal(findCyclePath(reuse, 'P1', [sub('D'), art('a1', 2)]), null);
});

test('allowedChildRecipes excludes the recipe and everything that contains it', () => {
  const g = graph({ A: { lines: [sub('B')] }, B: { lines: [sub('C')] }, C: { lines: [] }, D: { lines: [] } });
  const allowed = allowedChildRecipes(g, 'C');
  assert.deepEqual(allowed, ['D']);
  // Nothing contains A, so A may hold any other structure (sorted by code).
  assert.deepEqual(allowedChildRecipes(g, 'A'), ['B', 'C', 'D']);
  assert.deepEqual(allowedChildRecipes(g, 'B'), ['C', 'D']);
});

/* ------------------------------------------------------------------ scale */

test('scale: factor, validation, rounding and Bulgarian formatting', () => {
  assert.equal(scaleFactor(10, 25), 2.5);
  assert.throws(() => scaleFactor(0, 5));
  assert.throws(() => scaleFactor(10, 0));
  assert.throws(() => scaleFactor(10, Number.NaN));
  assert.equal(round6(0.1 + 0.2), 0.3);
  assert.equal(formatQty6(1.5), '1,5');
  assert.equal(formatQty6(0.0000004), '0');
});

/* ------------------------------------------------------------------ explode */

test('explode: aggregates stock materials across levels and keeps resources apart', () => {
  const g = graph({
    A: { outputQty: 2, unit: 'кг', lines: [art('art-1', 1), sub('B', 1)] },
    B: { outputQty: 1, lines: [art('art-1', 0.5), art('art-2', 0.25), res('labour', 'Сладкар', 'ч', 15, 2)] },
  });
  const e = explode(g, 'A', 4);
  assert.deepEqual(e.materials, [{ articleId: 'art-1', quantity: 3 }, { articleId: 'art-2', quantity: 0.5 }]);
  assert.deepEqual(e.resources, [{ kind: 'labour', name: 'Сладкар', unit: 'ч', rate: 15, quantity: 4 }]);
});

test('explode: 50 nested levels, no depth limit', () => {
  const spec = {};
  for (let i = 0; i < 50; i++) spec[`R${i}`] = { lines: [sub(`R${i + 1}`, 1)] };
  spec.R50 = { lines: [art('art-1', 1)] };
  const g = graph(spec);
  assert.deepEqual(explode(g, 'R0', 1).materials, [{ articleId: 'art-1', quantity: 1 }]);
  assert.equal(costRecipe(g, 'R0', 1, { 'art-1': price('art-1', 2) }).total, 2);
});

test('explode and cost refuse a hand-built cyclic graph instead of looping', () => {
  const g = graph({ A: { lines: [sub('B')] }, B: { lines: [sub('A')] } });
  assert.throws(() => explode(g, 'A', 1), RecipeCycleError);
  assert.throws(() => costRecipe(g, 'A', 1, {}), RecipeCycleError);
});

/* ------------------------------------------------------------------ last price */

test('lastDeliveryPrices: latest date wins, then latest receipt, then highest line', () => {
  const row = (o) => ({ articleId: 'art-1', quantity: 5, unitPrice: 1, lineNo: 1, docDate: '2026-11-01', docNumber: 'N', receiptCreatedAt: '2026-11-01T10:00:00Z', supplierName: 'S', ...o });
  const p = lastDeliveryPrices([
    row({ unitPrice: 2.0, docDate: '2026-11-01', docNumber: 'F-1', supplierName: 'Старо' }),
    row({ unitPrice: 2.4, docDate: '2026-11-20', docNumber: 'F-2', supplierName: 'Ново' }),
  ]);
  assert.equal(p['art-1'].unitPrice, 2.4);
  assert.equal(p['art-1'].docNumber, 'F-2');
  assert.equal(p['art-1'].supplierName, 'Ново');
  assert.equal(p['art-1'].vatIncluded, false);

  const sameDay = lastDeliveryPrices([
    row({ unitPrice: 3, receiptCreatedAt: '2026-11-20T12:00:00Z', docDate: '2026-11-20' }),
    row({ unitPrice: 1, receiptCreatedAt: '2026-11-20T08:00:00Z', docDate: '2026-11-20' }),
  ]);
  assert.equal(sameDay['art-1'].unitPrice, 3);

  const sameReceipt = lastDeliveryPrices([row({ unitPrice: 7, lineNo: 4 }), row({ unitPrice: 6, lineNo: 2 })]);
  assert.equal(sameReceipt['art-1'].unitPrice, 7);
  assert.equal(sameReceipt['art-2'], undefined);
});

/* ------------------------------------------------------------------ cost */

const costGraph = () => graph({
  A: { outputQty: 2, lines: [art('art-1', 1), sub('B', 1), res('service', 'Доставка', 'бр.', 5, 1)] },
  B: { outputQty: 1, lines: [art('art-1', 0.5)] },
});

test('cost: per line, sub-structure subtotal, total and per unit', () => {
  const n = costRecipe(costGraph(), 'A', 2, { 'art-1': price('art-1', 2.4) });
  assert.ok(Math.abs(n.lines[0].total - 2.4) < 1e-9);
  assert.equal(n.lines[0].price.docNumber, 'F-1');
  assert.ok(Math.abs(n.lines[1].child.total - 1.2) < 1e-9);
  assert.ok(Math.abs(n.lines[1].total - 1.2) < 1e-9);
  assert.equal(n.lines[2].total, 5);
  assert.ok(Math.abs(n.total - 8.6) < 1e-9);
  assert.ok(Math.abs(n.perUnit - 4.3) < 1e-9);
  assert.equal(n.complete, true);
  assert.deepEqual(n.missingArticleIds, []);
});

test('cost: a missing price is shown as missing, never estimated', () => {
  const g = graph({ A: { lines: [art('art-1', 1), art('art-2', 3), res('labour', 'Труд', 'ч', 10, 1)] } });
  const n = costRecipe(g, 'A', 1, { 'art-1': price('art-1', 2) });
  const miss = n.lines[1];
  assert.equal(miss.unitCost, null);
  assert.equal(miss.total, null);
  assert.equal(miss.missingPrice, true);
  assert.equal(n.complete, false);
  assert.deepEqual(n.missingArticleIds, ['art-2']);
  assert.equal(n.total, 12);

  // Deep in a sub-structure.
  const deep = graph({ A: { lines: [sub('B', 1)] }, B: { lines: [sub('C', 1)] }, C: { lines: [art('art-9', 1)] } });
  const d = costRecipe(deep, 'A', 1, {});
  assert.equal(d.lines[0].missingPrice, true);
  assert.equal(d.lines[0].child.lines[0].missingPrice, true);
  assert.equal(d.complete, false);
  assert.deepEqual(d.missingArticleIds, ['art-9']);
});

test('cost: scaling doubles the total', () => {
  const prices = { 'art-1': price('art-1', 2.4) };
  const a = costRecipe(costGraph(), 'A', 2, prices).total;
  const b = costRecipe(costGraph(), 'A', 4, prices).total;
  assert.ok(Math.abs(b - 2 * a) < 1e-9);
});

test('cost: non-stock lines are valued only by their own rate', () => {
  const g = graph({ A: { lines: [res('labour', 'art-1', 'ч', 15, 2), res('machine', 'Фурна', 'ч', 4, 0.5), res('extra', 'Опаковка', 'бр.', 0.3, 1)] } });
  const n = costRecipe(g, 'A', 1, { 'art-1': price('art-1', 999) });
  assert.equal(n.lines[0].total, 30);
  assert.equal(n.lines[0].unitCost, 15);
  assert.equal(n.lines[0].price, undefined);
  assert.equal(n.total, 30 + 2 + 0.3);
  assert.equal(n.complete, true);
});

test('cost: an empty sub-structure is empty, zero and complete', () => {
  const g = graph({ A: { lines: [sub('B', 2)] }, B: { lines: [] } });
  const n = costRecipe(g, 'A', 1, {});
  assert.equal(n.lines[0].child.empty, true);
  assert.equal(n.lines[0].child.total, 0);
  assert.equal(n.lines[0].child.complete, true);
  assert.equal(n.complete, true);
  assert.equal(n.total, 0);
});

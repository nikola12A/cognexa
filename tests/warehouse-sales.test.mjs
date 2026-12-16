import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchRecipe, salesRequirements, planSalesIssue, salesWarnings, belowMinimum, saleNote,
} from '../lib/warehouse/sales.ts';

/** Automation stage 2 — sales → issue by recipe. Pure: no database, no AI. */

const recipe = (id, code, name, outputQty = 1, status = 'Активна', unit = 'порция') =>
  ({ id, code, name, category: '', description: '', unit, outputQty, status });

const cleaning20 = { stage: 'cleaning', lossType: 'prep', basis: 'waste', percent: 20, normId: null, source: 'manual', normLabel: '' };

// Таратор: 10 порции = 1 kg кисело мляко (gross) + краставици 0.6 net with 20 % cleaning waste (gross 0.75) + labour.
// Обяд: 1 порция = 0.5 Таратор (nested) + 0.1 хляб.
const graph = {
  recipes: {
    tar: recipe('tar', 'R-001', 'Таратор', 10),
    lunch: recipe('lunch', 'R-002', 'Обедно меню', 1),
    draft: recipe('draft', 'R-003', 'Нова салата', 1, 'Чернова'),
    off: recipe('off', 'R-004', 'Стара супа', 1, 'Неактивна'),
  },
  lines: {
    tar: [
      { kind: 'article', articleId: 'milk', quantity: 1, note: '' },
      { kind: 'article', articleId: 'cuc', quantity: 0.6, qtyMode: 'net', losses: [cleaning20], note: '' },
      { kind: 'labour', name: 'Готвач', unit: 'ч', rate: 10, quantity: 0.5, note: '' },
    ],
    lunch: [
      { kind: 'recipe', childRecipeId: 'tar', quantity: 0.5, note: '' },
      { kind: 'article', articleId: 'bread', quantity: 0.1, note: '' },
    ],
    draft: [{ kind: 'article', articleId: 'milk', quantity: 0.2, note: '' }],
    off: [{ kind: 'article', articleId: 'milk', quantity: 0.3, note: '' }],
  },
};
const recipes = Object.values(graph.recipes);
const qty = (materials, id) => materials.find((m) => m.articleId === id)?.quantity;

test('matchRecipe: AI pick by code or name, falls back when it points at nothing', () => {
  assert.deepEqual(matchRecipe('таратора', 'r-001', recipes), { recipeId: 'tar', how: 'ai' });
  assert.deepEqual(matchRecipe('обяда', 'Обедно  меню', recipes), { recipeId: 'lunch', how: 'ai' });
  assert.deepEqual(matchRecipe('обяда', 'R-002 — Обедно меню (порция)', recipes), { recipeId: 'lunch', how: 'ai' });
  // ourRecipe names nothing we have → the written text is used instead.
  assert.deepEqual(matchRecipe('Таратор', 'Мусака', recipes), { recipeId: 'tar', how: 'name' });
});

test('matchRecipe: written code, plural fuzzy, ambiguity → null', () => {
  const withCode = [...recipes, recipe('x12', 'R-012', 'Шопска салата')];
  assert.deepEqual(matchRecipe('R-012', null, withCode), { recipeId: 'x12', how: 'code' });
  assert.deepEqual(matchRecipe('таратори', null, [recipe('t', 'A1', 'Таратор')]), { recipeId: 't', how: 'fuzzy' });
  // Two equally good (both active) → conservative null.
  const two = [recipe('a', 'A1', 'Пиле с ориз'), recipe('b', 'B1', 'Пиле с картофи')];
  assert.deepEqual(matchRecipe('пиле', null, two), { recipeId: null, how: null });
  // On a tie the single active one wins.
  const tie = [recipe('a', 'A1', 'Таратор', 1, 'Неактивна'), recipe('b', 'B1', 'Таратор')];
  assert.deepEqual(matchRecipe('Таратор', null, tie), { recipeId: 'b', how: 'name' });
  assert.deepEqual(matchRecipe('кафе', null, recipes), { recipeId: null, how: null });
});

test('salesRequirements: gross with losses, nested summed into the same articles, resources apart', () => {
  const r = salesRequirements(graph, [{ recipeId: 'tar', quantity: 40, writtenName: 'таратора' }]);
  assert.equal(qty(r.materials, 'milk'), 4);
  assert.equal(qty(r.materials, 'cuc'), 3);
  assert.equal(r.materials.some((m) => m.articleId === 'Готвач'), false);
  assert.equal(r.resources.length, 1);
  assert.equal(r.resources[0].kind, 'labour');
  assert.equal(r.resources[0].quantity, 2);
  assert.deepEqual(r.errors, []);

  const both = salesRequirements(graph, [
    { recipeId: 'tar', quantity: 40, writtenName: 'таратора' },
    { recipeId: 'lunch', quantity: 25, writtenName: 'обяда' },
  ]);
  assert.equal(qty(both.materials, 'milk'), 5.25); // 4 + 25 × 0.5 / 10
  assert.equal(qty(both.materials, 'cuc'), 3.9375); // 3 + 1.25 × 0.75
  assert.equal(qty(both.materials, 'bread'), 2.5);

  const twice = salesRequirements(graph, [
    { recipeId: 'tar', quantity: 10, writtenName: 'a' }, { recipeId: 'tar', quantity: 30, writtenName: 'b' },
  ]);
  assert.equal(qty(twice.materials, 'milk'), 4);
});

test('salesRequirements: cycle and unknown recipe are errors for that line only', () => {
  const cyc = {
    recipes: { ...graph.recipes, a: recipe('a', 'C1', 'A'), b: recipe('b', 'C2', 'B') },
    lines: {
      ...graph.lines,
      a: [{ kind: 'recipe', childRecipeId: 'b', quantity: 1, note: '' }],
      b: [{ kind: 'recipe', childRecipeId: 'a', quantity: 1, note: '' }],
    },
  };
  const r = salesRequirements(cyc, [
    { recipeId: 'a', quantity: 1, writtenName: 'A' },
    { recipeId: 'tar', quantity: 10, writtenName: 'таратор' },
    { recipeId: 'nope', quantity: 1, writtenName: 'x' },
    { recipeId: null, quantity: 1, writtenName: 'без рецепта' },
  ]);
  assert.equal(r.errors.length, 2);
  assert.equal(r.errors[0].index, 0);
  assert.match(r.errors[0].message, /Циклично/);
  assert.deepEqual(r.errors[1], { index: 2, message: 'Рецептата не е намерена' });
  assert.equal(qty(r.materials, 'milk'), 1);
});

const W = 'w1';
const today = new Date(2026, 11, 16);
const invoices = [{
  id: 'i1', number: '1', date: '2026-12-01', dueDate: '2026-12-01', supplierId: 's', warehouseId: W, vatRate: 20,
  source: 'Ръчно въвеждане', status: 'Чернова', notes: '',
  lines: [
    { articleId: 'milk', quantity: 3, unitPrice: 1, batch: 'A', expiryDate: '2026-12-20' },
    { articleId: 'milk', quantity: 5, unitPrice: 1, batch: 'B', expiryDate: '2026-12-30' },
    { articleId: 'milk', quantity: 2, unitPrice: 1, batch: 'E', expiryDate: '2026-12-01' },
    { articleId: 'other', quantity: 9, unitPrice: 1, batch: 'Z', expiryDate: '' },
  ],
}, {
  id: 'i2', number: '2', date: '2026-12-01', dueDate: '2026-12-01', supplierId: 's', warehouseId: 'w2', vatRate: 20,
  source: 'Ръчно въвеждане', status: 'Чернова', notes: '',
  lines: [{ articleId: 'milk', quantity: 100, unitPrice: 1, batch: 'W2', expiryDate: '2026-12-25' }],
}];
const plan = (quantity) => planSalesIssue({
  materials: [{ articleId: 'milk', quantity }], invoices, issues: [], warehouseId: W,
  date: '2026-12-16', note: saleNote('2026-12-16'), today,
});

test('planSalesIssue: FEFO in the chosen warehouse, expired skipped', () => {
  const p = plan(4);
  assert.deepEqual(p.rows.map((r) => [r.batch, r.quantity]), [['A', 3], ['B', 1]]);
  const a = p.perArticle[0];
  assert.equal(a.required, 4);
  assert.equal(a.available, 8); // 3 + 5; expired E and the other warehouse do not count
  assert.equal(a.remaining, 4);
  assert.equal(a.shortfall, 0);
  assert.equal(a.expiredSkipped, 2);
  assert.equal(a.level, 'ok');
  for (const r of p.rows) {
    assert.equal(r.reason, 'Продажба');
    assert.equal(r.date, '2026-12-16');
    assert.equal(r.warehouseId, W);
    assert.equal(r.note, 'Продажба от Входяща кутия — 16.12.2026');
  }
});

test('planSalesIssue: shortage → one unbatched row, negative remaining', () => {
  const p = plan(10);
  assert.deepEqual(p.rows.map((r) => [r.batch, r.quantity]), [['A', 3], ['B', 5], ['', 2]]);
  assert.equal(p.perArticle[0].shortfall, 2);
  assert.equal(p.perArticle[0].remaining, -2);
  assert.equal(p.perArticle[0].level, 'shortage');
});

test('planSalesIssue: ≤ 3 decimals, > 0, totals rounding to 0 dropped with info', () => {
  const p = planSalesIssue({
    materials: [{ articleId: 'milk', quantity: 1.23456 }, { articleId: 'other', quantity: 0.0004 }],
    invoices, issues: [], warehouseId: W, date: '2026-12-16', note: 'n', today, names: { other: 'Сол' },
  });
  assert.deepEqual(p.rows.map((r) => r.quantity), [1.235]);
  for (const r of p.rows) {
    assert.ok(r.quantity > 0);
    assert.equal(Math.round(r.quantity * 1000) / 1000, r.quantity);
  }
  assert.equal(p.perArticle.length, 1);
  assert.equal(p.info.length, 1);
  assert.match(p.info[0], /Сол/);
});

test('planSalesIssue: earlier issues reduce the batches', () => {
  const issues = [{ id: 'x', date: '2026-12-10', warehouseId: W, articleId: 'milk', batch: 'A', quantity: 3, reason: 'Продажба', note: '' }];
  const p = planSalesIssue({ materials: [{ articleId: 'milk', quantity: 2 }], invoices, issues, warehouseId: W, date: '2026-12-16', note: '', today });
  assert.deepEqual(p.rows.map((r) => [r.batch, r.quantity]), [['B', 2]]);
});

test('salesWarnings: draft / inactive (nested too), missing recipe, missing quantity', () => {
  const g = {
    recipes: { ...graph.recipes, combo: recipe('combo', 'R-9', 'Комбо') },
    lines: { ...graph.lines, combo: [{ kind: 'recipe', childRecipeId: 'draft', quantity: 1, note: '' }] },
  };
  const w = salesWarnings(g, [
    { recipeId: 'draft', quantity: 1, writtenName: 'салата' },
    { recipeId: 'off', quantity: 1, writtenName: 'супа' },
    { recipeId: null, quantity: 2, writtenName: 'кафе' },
    { recipeId: 'tar', quantity: null, writtenName: 'таратор' },
    { recipeId: 'tar', quantity: 0, writtenName: 'таратор 2' },
    { recipeId: 'combo', quantity: 1, writtenName: 'комбо' },
  ]);
  assert.ok(w.includes('Рецептата „Нова салата“ е чернова — проверете я преди изписване.'));
  assert.ok(w.includes('Рецептата „Стара супа“ е неактивна.'));
  assert.ok(w.includes('Ред „кафе“: изберете рецепта.'));
  assert.ok(w.includes('Ред „таратор“: липсва количество.'));
  assert.ok(w.includes('Ред „таратор 2“: липсва количество.'));
  assert.equal(w.filter((x) => x.includes('Нова салата')).length, 1); // once, even when also nested
});

test('belowMinimum: only affected articles under their minimum, expired excluded, all warehouses', () => {
  const articles = [
    { id: 'milk', code: '1', barcode: '', name: 'Мляко', category: 'Млечни продукти', unit: 'кг', vatRate: 20, minStock: 120, storage: 'Хладилно 2–6 °C', active: true },
    { id: 'other', code: '2', barcode: '', name: 'Сол', category: 'Други храни', unit: 'кг', vatRate: 20, minStock: 100, storage: 'Сухо, стайна температура', active: true },
  ];
  // milk: 3 + 5 + 100 sellable (2 expired excluded) = 108 < 120.
  const r = belowMinimum({ articles, invoices, issues: [] }, ['milk'], today);
  assert.deepEqual(r, [{ articleId: 'milk', sellable: 108, minStock: 120 }]);
  assert.deepEqual(belowMinimum({ articles, invoices, issues: [] }, ['nope'], today), []);
  assert.equal(belowMinimum({ articles: [{ ...articles[0], minStock: 100 }], invoices, issues: [] }, ['milk'], today).length, 0);
});

test('saleNote', () => {
  assert.equal(saleNote('2026-01-05'), 'Продажба от Входяща кутия — 05.01.2026');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyNormUpdates, buildCalculationSnapshot, compareWithLive, costDrift, costRecipe, csvCell, csvFileName, csvNumber,
  diffVersions, driftMessage, flattenSnapshot, graphWithVersion, lastDeliveryPrices, nestedDrift, normDrift, normLabel,
  parseSnapshot, plannedVsActual, reachableRecipes, rowToLine, sameRecipeContent, snapshotFromGraph, toCsv, validatePeriod,
} from '../lib/warehouse/recipes/index.ts';

/**
 * Module 2, stage 3 — versions, saved calculations, change notices, planned vs actual, CSV.
 * All numbers below are TEST inputs, not norms: the product ships no norm values.
 */

/* ------------------------------------------------------------------ helpers */

const recipe = (id, extra = {}) => ({
  id, code: extra.code ?? id, name: extra.name ?? id, category: '', description: '',
  unit: extra.unit ?? 'бр.', outputQty: extra.outputQty ?? 1, status: 'Активна',
});
const art = (articleId, quantity, extra = {}) => ({ kind: 'article', articleId, quantity, note: '', ...extra });
const sub = (childRecipeId, quantity) => ({ kind: 'recipe', childRecipeId, quantity, note: '' });
const labour = (quantity, rate = 10) => ({ kind: 'labour', name: 'Готвач', unit: 'ч', rate, quantity, note: '' });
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
const loss = (stage, basis, percent, extra = {}) => ({
  stage, lossType: extra.lossType ?? 'other', basis, percent, normId: extra.normId ?? null,
  source: extra.source ?? 'manual', normLabel: extra.normLabel ?? 'Ръчно въведена', ...extra,
});
const norm = (id, extra = {}) => ({
  id, articleId: null, productGroup: 'Тест', stage: 'cleaning', lossType: 'primary', basis: 'waste', percent: 20,
  startState: '', endState: '', unitBasis: '', sourceType: 'internal', docName: 'Норми', publisher: 'Фирмата',
  docVersion: '2026', introducedOn: null, validFrom: null, validTo: null, status: 'Одобрена', note: '',
  createdByName: '', updatedByName: '', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
  ...extra,
});
const clone = (x) => JSON.parse(JSON.stringify(x));
const labelOf = (l) => (l.kind === 'article' ? `A:${l.articleId}` : l.kind === 'recipe' ? `R:${l.childRecipeId}` : l.name);
const articles = { m1: { code: 'M1', name: 'Мляко', unit: 'л' }, m2: { code: 'M2', name: 'Краставици', unit: 'кг' } };

function sample() {
  return graph({
    A: { lines: [art('m1', 1, { qtyMode: 'net', losses: [loss('cleaning', 'waste', 20, { normId: 'N', source: 'norm', normLabel: 'Вътрешна' })] }), sub('B', 2), labour(0.5)] },
    B: { lines: [art('m2', 0.5)] },
  });
}

/* ------------------------------------------------------------------ snapshots */

test('snapshot round-trip keeps header and lines (net + losses, sub-structure, labour)', () => {
  const g = sample();
  const s = snapshotFromGraph(g, 'A');
  const p = parseSnapshot(clone(s));
  assert.deepEqual(p.recipe, g.recipes.A);
  assert.deepEqual(p.lines, g.lines.A);
});

test('numeric strings from the database parse to numbers', () => {
  const row = { position: 1, kind: 'labour', article_id: null, child_recipe_id: null, name: 'X', unit: 'ч', quantity: '1.000000', rate: '12.5000', note: '', qty_mode: 'gross', losses: [] };
  assert.deepEqual(rowToLine(row), { kind: 'labour', name: 'X', unit: 'ч', rate: 12.5, quantity: 1, note: '' });
  const s = { recipe: { id: 'A', code: 'A', name: 'A', category: '', description: '', unit: 'бр.', output_qty: '2.000000', status: 'Активна' }, lines: [row] };
  assert.equal(parseSnapshot(s).recipe.outputQty, 2);
  assert.equal(rowToLine({ ...row, kind: 'article', article_id: 'm1', qty_mode: 'net', losses: null }).losses.length, 0);
});

test('sameRecipeContent: identical → true; quantity / loss percent / name change → false; key order and numeric strings ignored', () => {
  const g = sample();
  const a = snapshotFromGraph(g, 'A');
  const b = clone(a);
  b.recipe = { status: b.recipe.status, name: b.recipe.name, id: 'other', code: b.recipe.code, category: '', description: '', unit: 'бр.', output_qty: '1.000000' };
  b.lines[2].quantity = '0.500000';
  b.lines[2].rate = '10.0000';
  assert.equal(sameRecipeContent(a, b), true);
  const q = clone(a); q.lines[2].quantity = 0.6;
  assert.equal(sameRecipeContent(a, q), false);
  const l = clone(a); l.lines[0].losses[0].percent = 25;
  assert.equal(sameRecipeContent(a, l), false);
  const n = clone(a); n.recipe.name = 'Ново';
  assert.equal(sameRecipeContent(a, n), false);
});

/* ------------------------------------------------------------------ diff */

test('diffVersions: first version → every line added', () => {
  const s = snapshotFromGraph(sample(), 'A');
  const d = diffVersions(null, s, labelOf);
  assert.equal(d.lines.length, 3);
  assert.ok(d.lines.every((x) => x.type === 'added'));
  assert.equal(d.empty, false);
});

test('diffVersions: quantity change, removed sub-structure, added stage, header name, identical', () => {
  const g = sample();
  const prev = snapshotFromGraph(g, 'A');
  const g1 = clone(g); g1.lines.A[2].quantity = 1;
  const base = snapshotFromGraph(g1, 'A');
  const g3 = clone(g1); g3.lines.A[2].quantity = 2;
  const d1 = diffVersions(base, snapshotFromGraph(g3, 'A'), labelOf);
  assert.equal(d1.lines.length, 1);
  assert.equal(d1.lines[0].type, 'changed');
  assert.deepEqual(d1.lines[0].changes.map((c) => [c.field, `${c.old} → ${c.new}`]), [['quantity', '1 → 2']]);

  const g4 = clone(g); g4.lines.A.splice(1, 1);
  const d2 = diffVersions(prev, snapshotFromGraph(g4, 'A'), labelOf);
  assert.deepEqual(d2.lines.map((x) => [x.type, x.label]), [['removed', 'R:B']]);

  const g5 = clone(g); g5.lines.A[0].losses.push(loss('boiling', 'waste', 10));
  const d3 = diffVersions(prev, snapshotFromGraph(g5, 'A'), labelOf);
  assert.equal(d3.lines[0].type, 'changed');
  assert.deepEqual(d3.lines[0].changes.map((c) => c.field), ['losses']);

  const g6 = clone(g); g6.recipes.A.name = 'Таратор 2';
  const d4 = diffVersions(prev, snapshotFromGraph(g6, 'A'), labelOf);
  assert.deepEqual(d4.header.map((h) => [h.label, h.old, h.new]), [['Име', 'A', 'Таратор 2']]);
  assert.equal(d4.lines.length, 0);

  assert.equal(diffVersions(prev, clone(prev), labelOf).empty, true);
});

test('diffVersions: duplicate article lines are matched by occurrence order', () => {
  const g = graph({ A: { lines: [art('m1', 1), art('m1', 2)] } });
  const prev = snapshotFromGraph(g, 'A');
  const g2 = clone(g); g2.lines.A[1].quantity = 3;
  const d = diffVersions(prev, snapshotFromGraph(g2, 'A'), labelOf);
  assert.equal(d.lines.length, 1);
  assert.equal(d.lines[0].key, 'article:m1#2');
  assert.equal(d.lines[0].changes[0].new, '3');
});

/* ------------------------------------------------------------------ graph helpers */

test('reachableRecipes is cycle-safe and skips unknown ids', () => {
  const g = graph({ A: { lines: [sub('B', 1)] }, B: { lines: [sub('A', 1), sub('X', 1)] } });
  assert.deepEqual(reachableRecipes(g, 'A'), ['A', 'B']);
  assert.deepEqual(reachableRecipes(g, 'nope'), []);
});

test('costing an old version: graphWithVersion + costRecipe use the historical quantities', () => {
  const g = graph({ A: { lines: [labour(2)] } });
  const old = snapshotFromGraph(graph({ A: { lines: [labour(1)] } }), 'A');
  assert.equal(costRecipe(g, 'A', 1, {}).total, 20);
  assert.equal(costRecipe(graphWithVersion(g, 'A', old), 'A', 1, {}).total, 10);
});

test('reachableRecipes lists each nested structure once; graphWithVersion replaces only one structure', () => {
  const g = graph({ A: { lines: [sub('B', 1), sub('C', 1)] }, B: { lines: [sub('C', 1)] }, C: { lines: [labour(1)] }, D: {} });
  assert.deepEqual(reachableRecipes(g, 'A'), ['A', 'B', 'C']);
  const before = clone(g);
  const old = snapshotFromGraph(graph({ A: { name: 'Стара', lines: [labour(5)] } }), 'A');
  const h = graphWithVersion(g, 'A', old);
  assert.equal(h.recipes.A.name, 'Стара');
  assert.deepEqual(h.lines.A, [labour(5)]);
  assert.deepEqual(h.recipes.B, g.recipes.B);
  assert.deepEqual(h.lines.C, g.lines.C);
  assert.deepEqual(g, before);
});

/* ------------------------------------------------------------------ calculation snapshot */

function calcFixture() {
  const g = sample();
  const prices = { m1: price('m1', 2, { receiptId: 'rc-1' }) };
  const node = costRecipe(g, 'A', 1, prices);
  const versions = { A: { versionId: 'va3', versionNo: 3 }, B: { versionId: 'vb1', versionNo: 1 } };
  return { g, prices, node, versions };
}

test('buildCalculationSnapshot copies price sources, norms, nested versions and missing prices', () => {
  const { g, node, versions } = calcFixture();
  const s = buildCalculationSnapshot({ node, graph: g, articles, versions });
  assert.equal(s.schema, 1);
  assert.equal(s.root.versionNo, 3);
  assert.equal(s.root.versionId, 'va3');
  const m1 = s.root.lines[0];
  assert.deepEqual(m1.price, { receiptId: 'rc-1', docNumber: 'F-1', docDate: '2026-11-20', supplierName: 'Доставчик', unitPrice: 2, quantity: 10, vatIncluded: false });
  assert.equal(m1.quantity, 1.25);
  assert.equal(m1.net, 1);
  assert.equal(m1.label, 'Мляко');
  assert.deepEqual(m1.norms.map((x) => [x.normId, x.percent, x.basis, x.source]), [['N', 20, 'waste', 'norm']]);
  const child = s.root.lines[1].child;
  assert.equal(child.versionNo, 1);
  assert.equal(child.lines[0].price, null);
  assert.equal(child.lines[0].total, null);
  assert.equal(child.lines[0].missingPrice, true);
  assert.deepEqual(s.missingArticles, [{ articleId: 'm2', code: 'M2', name: 'Краставици' }]);
  assert.deepEqual(s.nestedVersions, [{ recipeId: 'B', code: 'B', name: 'B', versionId: 'vb1', versionNo: 1 }]);
  assert.equal(s.complete, false);
  assert.equal(s.total, 1.25 * 2 + 5);
});

test('buildCalculationSnapshot without a version entry (live mode) → null version fields', () => {
  const { g, node } = calcFixture();
  const s = buildCalculationSnapshot({ node, graph: g, articles, versions: {} });
  assert.equal(s.root.versionId, null);
  assert.equal(s.root.versionNo, null);
  assert.equal(s.nestedVersions[0].versionNo, null);
});

test('AC4: a saved snapshot is plain data and later changes to graph / prices / norms / node never alter it', () => {
  const { g, prices, node, versions } = calcFixture();
  const s = buildCalculationSnapshot({ node, graph: g, articles, versions });
  const frozen = clone(s);
  assert.deepEqual(clone(s), s);
  g.lines.A[0].losses[0].percent = 50;
  g.lines.A[0].quantity = 9;
  g.recipes.B.name = 'Променена';
  prices.m1.unitPrice = 99;
  prices.m1.docNumber = 'X';
  node.lines[0].price.unitPrice = 77;
  node.lines[0].line.losses[0].normLabel = 'друго';
  node.lines[1].child.lines.push({});
  node.total = 0;
  versions.B.versionNo = 9;
  assert.deepEqual(s, frozen);
});

test('flattenSnapshot walks depth-first with depth', () => {
  const { g, node, versions } = calcFixture();
  const f = flattenSnapshot(buildCalculationSnapshot({ node, graph: g, articles, versions }));
  assert.deepEqual(f.map((x) => [x.label, x.depth]), [['Мляко', 0], ['B', 0], ['Краставици', 1], ['Готвач', 0]]);
});

/* ------------------------------------------------------------------ drift */

test('costDrift: 10 → 12,50 is +25 %; equal is unchanged; old 0 → pct null; sub-cent noise ignored', () => {
  const saved = { total: 10, complete: true };
  assert.deepEqual(costDrift(saved, { total: 12.5, complete: true }), { oldTotal: 10, newTotal: 12.5, diff: 2.5, pct: 25, changed: true });
  assert.equal(costDrift(saved, { total: 10, complete: true }).changed, false);
  assert.equal(costDrift({ total: 0, complete: true }, { total: 3, complete: true }).pct, null);
  assert.equal(costDrift(saved, { total: 10.004, complete: true }).changed, false);
  assert.equal(costDrift(saved, { total: 10.004, complete: false }).changed, true);
});

test('nestedDrift reports structures with a newer version than the saved calculation', () => {
  const { g, node, versions } = calcFixture();
  const s = buildCalculationSnapshot({ node, graph: g, articles, versions });
  assert.deepEqual(nestedDrift(s, { A: { versionId: 'va3', versionNo: 3 }, B: { versionId: 'vb2', versionNo: 2 } }),
    [{ recipeId: 'B', code: 'B', name: 'B', savedNo: 1, latestNo: 2, isRoot: false }]);
  assert.deepEqual(nestedDrift(s, { A: { versionId: 'va3', versionNo: 3 }, B: { versionId: 'vb1', versionNo: 1 } }), []);
  const root = nestedDrift(s, { A: { versionId: 'va4', versionNo: 4 }, B: { versionId: 'vb1', versionNo: 1 } });
  assert.equal(root.length, 1);
  assert.equal(root[0].isRoot, true);
});

test('compareWithLive: changed unit price and a line only in the live state', () => {
  const g = graph({ A: { lines: [art('m1', 1)] } });
  const saved = buildCalculationSnapshot({ node: costRecipe(g, 'A', 1, { m1: price('m1', 2) }), graph: g, articles, versions: {} });
  const g2 = clone(g); g2.lines.A.push(labour(1));
  const live = buildCalculationSnapshot({ node: costRecipe(g2, 'A', 1, { m1: price('m1', 3) }), graph: g2, articles, versions: {} });
  const rows = compareWithLive(saved, live);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].oldUnitCost, 2);
  assert.equal(rows[0].newUnitCost, 3);
  assert.equal(rows[0].diff, 1);
  assert.equal(rows[1].oldQty, null);
  assert.equal(rows[1].newQty, 1);
  assert.equal(rows[1].label, 'Готвач');
});

/* ------------------------------------------------------------------ norm drift */

const normLine = (percent, extra = {}) => art('m1', 1, { qtyMode: 'net', losses: [loss('cleaning', 'waste', percent, { normId: 'N', source: 'norm', normLabel: 'стар', ...extra })] });

test('normDrift: changed / inactive / missing; manual never reported; unchanged → []', () => {
  assert.deepEqual(normDrift([normLine(20)], [norm('N', { percent: 25 })]).map((d) => [d.kind, d.oldPercent, d.newPercent, d.lineIndex]), [['changed', 20, 25, 0]]);
  assert.equal(normDrift([normLine(20)], [norm('N', { status: 'Неактивна' })])[0].kind, 'inactive');
  assert.equal(normDrift([normLine(20)], [])[0].kind, 'missing');
  assert.deepEqual(normDrift([art('m1', 1, { losses: [loss('cleaning', 'waste', 20)] })], [norm('N', { percent: 25 })]), []);
  assert.deepEqual(normDrift([normLine(20)], [norm('N')]), []);
  assert.deepEqual(normDrift([labour(1), normLine(20)], [norm('N', { percent: 25 })]).map((d) => d.lineIndex), [1]);
});

test('applyNormUpdates applies only changed norms (and only the chosen subset) without mutating input', () => {
  const lines = [normLine(20), art('m2', 1, { losses: [loss('boiling', 'waste', 5, { normId: 'GONE', source: 'norm' })] })];
  const before = clone(lines);
  const n = norm('N', { percent: 25, basis: 'waste' });
  const out = applyNormUpdates(lines, [n]);
  assert.deepEqual(lines, before);
  assert.notEqual(out, lines);
  assert.notEqual(out[0].losses, lines[0].losses);
  assert.equal(out[0].losses[0].percent, 25);
  assert.equal(out[0].losses[0].normLabel, normLabel(n));
  assert.deepEqual(out[1], before[1]);
  const none = applyNormUpdates(lines, [n], [{ lineIndex: 0, stage: 'boiling' }]);
  assert.equal(none[0].losses[0].percent, 20);
  const some = applyNormUpdates(lines, [n], [{ lineIndex: 0, stage: 'cleaning' }]);
  assert.equal(some[0].losses[0].percent, 25);
  const inactive = applyNormUpdates(lines, [norm('N', { percent: 25, status: 'Неактивна' })]);
  assert.equal(inactive[0].losses[0].percent, 20);
});

test('driftMessage is Bulgarian with decimal comma', () => {
  const [d] = normDrift([normLine(20)], [norm('N', { percent: 25 })]);
  assert.match(driftMessage(d, 'Мляко'), /Нормата е променена от 20% на 25%/);
  assert.match(driftMessage(d, 'Мляко'), /^Мляко · Почистване: /);
  const [d2] = normDrift([normLine(10)], [norm('N', { percent: 12.5 })]);
  assert.match(driftMessage(d2, 'X'), /на 12,5%/);
  const [d3] = normDrift([normLine(20)], [norm('N', { percent: 80, basis: 'yield' })]);
  assert.match(driftMessage(d3, 'X'), /\(база: добив спрямо входното\)/);
  assert.match(driftMessage({ ...d, kind: 'inactive' }, 'X'), /неактивна/);
  assert.match(driftMessage({ ...d, kind: 'missing' }, 'X'), /вече не съществува/);
});

/* ------------------------------------------------------------------ planned vs actual */

test('validatePeriod', () => {
  assert.equal(validatePeriod('2026-12-01', '2026-12-11'), null);
  assert.equal(validatePeriod('2026-12-01', '2026-12-01'), null);
  assert.match(validatePeriod('2026-12-11', '2026-12-01'), /след/);
  assert.match(validatePeriod('01.12.2026', '2026-12-11'), /Невалидна дата/);
  assert.match(validatePeriod('2026-02-30', '2026-03-01'), /Невалидна дата/);
});

test('plannedVsActual: inclusive period, per-article sums, differences, values and reasons', () => {
  const issues = [
    { articleId: 'm1', issueDate: '2026-12-01', quantity: 2, reason: 'Продажба' },
    { articleId: 'm1', issueDate: '2026-12-11', quantity: 0.5, reason: 'Брак' },
    { articleId: 'm1', issueDate: '2026-12-12', quantity: 100, reason: 'Продажба' },
    { articleId: 'm1', issueDate: '2026-11-30', quantity: 100, reason: 'Продажба' },
    { articleId: 'zz', issueDate: '2026-12-05', quantity: 7, reason: 'Продажба' },
    { articleId: 'm1', issueDate: '2026-12-05', quantity: 0.1, reason: 'Продажба' },
  ];
  const r = plannedVsActual({
    materials: [{ articleId: 'm1', quantity: 2 }, { articleId: 'm2', quantity: 1.5 }],
    issues, from: '2026-12-01', to: '2026-12-11',
    prices: { m1: price('m1', 2) },
  });
  assert.deepEqual(r.rows.map((x) => x.articleId), ['m1', 'm2']);
  const [a, b] = r.rows;
  assert.equal(a.actual, 2.6);
  assert.equal(a.diff, 0.6);
  assert.equal(a.diffPct, 30);
  assert.equal(a.normativeValue, 4);
  assert.equal(a.actualValue, 5.2);
  assert.equal(a.diffValue, 1.2);
  assert.deepEqual(a.reasons, { 'Продажба': 2.1, 'Брак': 0.5 });
  assert.equal(b.actual, 0);
  assert.equal(b.diffPct, -100);
  assert.equal(b.normativeValue, null);
  assert.equal(b.unitPrice, null);
  assert.deepEqual(r.missingPriceArticleIds, ['m2']);
  assert.deepEqual(r.totals, { normativeValue: 4, actualValue: 5.2, diffValue: 1.2 });
});

/* ------------------------------------------------------------------ CSV */

test('csv: toCsv has a BOM, semicolons and CRLF line ends', () => {
  const s = toCsv(['Артикул', 'Кол.'], [['Мляко', 1234.5], ['a;b', null]]);
  assert.ok(s.startsWith('\uFEFF'));
  assert.equal(s, '\uFEFFАртикул;Кол.\r\nМляко;1234,5\r\n"a;b";\r\n');
});

test('csv: numbers use a decimal comma and no thousands grouping', () => {
  assert.equal(csvNumber(1234.5), '1234,5');
  assert.equal(csvNumber(-0), '0');
  assert.equal(csvNumber(null), '');
  assert.equal(csvNumber(1 / 3, 6), '0,333333');
  assert.equal(csvNumber(2.5, 2), '2,5');
  assert.equal(csvNumber(1234567.891, 2), '1234567,89');
});

test('csv: cells are quoted when needed and formula-like text is guarded', () => {
  assert.equal(csvCell('a;b'), '"a;b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('x\ny'), '"x\ny"');
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell('+1'), "'+1");
  assert.equal(csvCell('@x'), "'@x");
  assert.equal(csvCell('-x'), "'-x");
  assert.equal(csvCell(-2.5), '-2,5');
  assert.equal(csvCell(' x'), '" x"');
});

test('csv: file names have no spaces or slashes', () => {
  const f = csvFileName('tech-card', 'T 1/x', '2026-12-11');
  assert.doesNotMatch(f, /[ /\\]/);
  assert.ok(f.endsWith('-2026-12-11.csv'));
  assert.equal(f, 'tech-card-T-1-x-2026-12-11.csv');
});

test('lastDeliveryPrices carries the receipt id when present', () => {
  const p = lastDeliveryPrices([{ articleId: 'm1', quantity: 1, unitPrice: 2, lineNo: 1, docDate: '2026-12-01', docNumber: 'F', receiptCreatedAt: 'x', supplierName: 'S', receiptId: 'r1' }]);
  assert.equal(p.m1.receiptId, 'r1');
  const q = lastDeliveryPrices([{ articleId: 'm1', quantity: 1, unitPrice: 2, lineNo: 1, docDate: '2026-12-01', docNumber: 'F', receiptCreatedAt: 'x', supplierName: 'S' }]);
  assert.equal('receiptId' in q.m1, false);
});

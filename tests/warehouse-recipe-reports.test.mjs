import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalculationSnapshot, buildJournal, calcCardReport, costRecipe, journalReport, lossReport, normsUsedReport,
  plannedActualReport, plannedVsActual, reportToCsv, snapshotFromGraph, techCardReport, toCsv, bgDate,
} from '../lib/warehouse/recipes/index.ts';

/**
 * Module 2, stage 3 — the six reports. One ReportTable feeds the screen, print and CSV.
 * All numbers below are TEST inputs, not norms.
 */

const recipe = (id, extra = {}) => ({
  id, code: extra.code ?? id, name: extra.name ?? id, category: '', description: extra.description ?? '',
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
const price = (articleId, unitPrice) => ({
  articleId, unitPrice, quantity: 10, docDate: '2026-11-20', docNumber: 'F-1', supplierName: 'Доставчик', vatIncluded: false,
});
const loss = (stage, basis, percent, extra = {}) => ({
  stage, lossType: 'primary', basis, percent, normId: extra.normId ?? null,
  source: extra.source ?? 'manual', normLabel: extra.normLabel ?? 'Ръчно въведена', ...extra,
});
const norm = (id, extra = {}) => ({
  id, articleId: null, productGroup: 'Тест', stage: 'cleaning', lossType: 'primary', basis: 'waste', percent: 20,
  startState: '', endState: '', unitBasis: '', sourceType: 'internal', docName: 'Норми 2026', publisher: 'Фирмата',
  docVersion: '1', introducedOn: null, validFrom: null, validTo: null, status: 'Одобрена', note: '',
  createdByName: '', updatedByName: '', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', ...extra,
});
const articles = { m1: { code: 'M1', name: 'Мляко', unit: 'л' }, m2: { code: 'M2', name: 'Краставици', unit: 'кг' } };
const labelOf = (l) => (l.kind === 'article' ? articles[l.articleId]?.name ?? l.articleId : l.kind === 'recipe' ? l.childRecipeId : l.name);

function sample() {
  return graph({
    A: {
      code: 'T1', name: 'Таратор', outputQty: 2, description: 'Студена супа',
      lines: [art('m1', 1, { qtyMode: 'net', losses: [loss('cleaning', 'waste', 20, { normId: 'N', source: 'norm', normLabel: 'Вътрешна' })] }), sub('B', 2), labour(0.5)],
    },
    B: { name: 'Основа', lines: [art('m2', 0.5)] },
  });
}

test('techCardReport: one row per line, gross + net (blank for non-stock), stages, scaled, yield note', () => {
  const t = techCardReport(sample(), 'A', 4, articles, { versionId: 'v', versionNo: 3 });
  assert.equal(t.key, 'tech-card');
  assert.equal(t.rows.length, 3);
  const [m1, b, lab] = t.rows;
  assert.equal(m1[2], 'Мляко (M1)');
  assert.equal(m1[4], 2.5); // net 1 at 20 % waste = gross 1,25; ×2 for 4 of a yield of 2
  assert.equal(m1[5], 2);
  assert.match(m1[7], /Почистване 20 % фира спрямо брутното/);
  assert.equal(b[5], null);
  assert.equal(lab[2], 'Готвач');
  assert.equal(lab[4], 1);
  assert.equal(lab[5], null);
  assert.ok(t.notes.some((n) => n.startsWith('Добив: 2 бр.')));
  assert.match(t.subtitle, /за 4 бр\. · в\.3$/);
});

function snap() {
  const g = sample();
  const node = costRecipe(g, 'A', 2, { m1: price('m1', 2) });
  return buildCalculationSnapshot({ node, graph: g, articles, versions: { A: { versionId: 'va', versionNo: 3 }, B: { versionId: 'vb', versionNo: 1 } } });
}

test('calcCardReport: flattened rows with depth indent, price source, missing price, totals, incomplete note, version', () => {
  const s = snap();
  const t = calcCardReport(s, { recipeCode: 'T1', recipeName: 'Таратор', savedAt: '2026-12-11T10:00:00Z', savedBy: 'Иван' });
  assert.deepEqual(t.rows.map((r) => r[0]), ['Мляко (M1)', 'Основа', '  Краставици (M2)', 'Готвач']);
  assert.equal(t.rows[0][6], '№ F-1 · 20.11.2026 · Доставчик · без ДДС');
  assert.equal(t.rows[2][6], 'липсва цена');
  assert.equal(t.rows[2][5], null);
  assert.equal(t.footer[0][5], s.total);
  assert.equal(t.footer[1][5], s.perUnit);
  assert.ok(t.notes.some((n) => n.startsWith('Непълна калкулация') && n.includes('Краставици (M2)')));
  assert.match(t.subtitle, /в\.3/);
  assert.match(t.subtitle, /Иван/);
  assert.match(t.rows[0][7], /Почистване 20 % фира спрямо брутното · Вътрешна/);
});

test('lossReport: gross / net / waste per stock line with values', () => {
  const t = lossReport(sample(), 'A', 2, { m1: price('m1', 2) }, articles);
  assert.equal(t.rows.length, 1);
  const [name, unit, mode, gross, net, waste, stages, value, wasteValue] = t.rows[0];
  assert.deepEqual([name, unit, mode, gross, net, waste], ['Мляко (M1)', 'л', 'Нетно', 1.25, 1, 0.25]);
  assert.match(stages, /Почистване/);
  assert.equal(value, 2.5);
  assert.equal(wasteValue, 0.5);
  assert.equal(t.footer[0][8], 0.5);
});

test('normsUsedReport: each norm once, with source, %, basis, current status; manual values named', () => {
  const lines = [
    art('m1', 1, { losses: [loss('cleaning', 'waste', 20, { normId: 'N', source: 'norm', normLabel: 'Вътрешна' })] }),
    art('m2', 1, { losses: [loss('cleaning', 'waste', 20, { normId: 'N', source: 'norm', normLabel: 'Вътрешна' }), loss('boiling', 'yield', 80, { manualBy: 'Иван', manualAt: '2026-12-10T08:00:00Z' })] }),
  ];
  const t = normsUsedReport(lines, [norm('N', { percent: 25, status: 'Проверена' })], articles);
  assert.equal(t.rows.length, 2);
  assert.deepEqual(t.rows[0].slice(0, 5), ['Почистване', 'Мляко (M1), Краставици (M2)', 20, 'фира спрямо брутното', 'Вътрешна фирмена норма']);
  assert.equal(t.rows[0][5], 'Норми 2026');
  assert.equal(t.rows[0][8], 'Проверена');
  assert.equal(t.rows[1][4], 'Ръчно въведена');
  assert.equal(t.rows[1][8], 'ръчно въведена · Иван · 10.12.2026');
  assert.equal(normsUsedReport(lines, [], articles).rows[0][8], 'няма я вече в справочника');
});

test('plannedActualReport: columns, rows, totals and the other-uses note', () => {
  const result = plannedVsActual({
    materials: [{ articleId: 'm1', quantity: 2 }, { articleId: 'm2', quantity: 1 }],
    issues: [{ articleId: 'm1', issueDate: '2026-12-05', quantity: 3, reason: 'Продажба' }],
    from: '2026-12-01', to: '2026-12-11', prices: { m1: price('m1', 2) },
  });
  const t = plannedActualReport(result, articles, { from: '2026-12-01', to: '2026-12-11', portions: 10, unit: 'бр.', versionLabel: 'Текуща рецепта' });
  assert.deepEqual(t.columns.map((c) => c.label), [
    'Артикул', 'Мярка', 'Нормативно', 'Действително', 'Разлика', 'Разлика %',
    'Стойност (норм.), €', 'Стойност (дейст.), €', 'Разлика (стойност), €',
  ]);
  assert.deepEqual(t.rows[0], ['Мляко (M1)', 'л', 2, 3, 1, 50, 4, 6, 2]);
  assert.deepEqual(t.rows[1].slice(2, 7), [1, 0, -1, -100, null]);
  assert.deepEqual(t.footer[0].slice(6), [4, 6, 2]);
  assert.ok(t.notes.some((n) => n.includes('други употреби')));
  assert.ok(t.notes.some((n) => n.includes('Липсва цена за: Краставици (M2)')));
  assert.match(t.subtitle, /01\.12\.2026 – 11\.12\.2026/);
});

test('buildJournal merges versions, norm history, overrides and calculations, newest first', () => {
  const g = sample();
  const s1 = snapshotFromGraph(g, 'A');
  const g2 = JSON.parse(JSON.stringify(g));
  g2.lines.A[2].quantity = 1;
  g2.lines.A.push(art('m2', 1));
  const s2 = snapshotFromGraph(g2, 'A');
  const versions = [
    { id: 'v2', recipeId: 'A', versionNo: 2, snapshot: s2, changeNote: 'повече труд', createdByName: 'Иван', createdAt: '2026-12-11T10:00:00Z' },
    { id: 'v1', recipeId: 'A', versionNo: 1, snapshot: s1, changeNote: '', createdByName: 'Система', createdAt: '2026-12-10T10:00:00Z' },
  ];
  const normHistory = [
    { normId: 'N', action: 'update', field: 'percent', oldValue: '20', newValue: '25', changedByName: 'Мария', changedAt: '2026-12-11T09:00:00Z', normLabel: 'Вътрешна' },
    { normId: null, action: 'line_override', field: 'T1 · Мляко · Почистване', oldValue: '—', newValue: '15 % · ръчно', changedByName: 'Иван', changedAt: '2026-12-09T09:00:00Z' },
  ];
  const calc = { id: 'c', recipeId: 'A', recipeVersionId: 'v2', versionNo: 2, targetQty: 10, total: 12.5, perUnit: 1.25, complete: true, snapshot: { root: { unit: 'бр.' } }, note: '', createdByName: 'Иван', createdAt: '2026-12-11T11:00:00Z' };
  const j = buildJournal({ versions, normHistory, calculations: [calc], labelOf });
  assert.deepEqual(j.map((e) => e.kind), ['calculation', 'version', 'norm', 'version', 'override']);
  assert.equal(j[0].details, 'Записана калкулация: 12,50 € за 10 бр.');
  assert.equal(j[1].what, 'Версия 2 — повече труд');
  assert.equal(j[1].details, '+1 / −0 / ~1 реда');
  assert.equal(j[2].details, 'Процент: 20 → 25');
  assert.equal(j[2].what, 'Норма: Вътрешна');
  assert.equal(j[3].details, 'Първа версия');
  assert.match(j[4].details, /ръчно/);
  const t = journalReport(j);
  assert.equal(t.rows.length, 5);
  assert.match(t.rows[0][0], /^11\.12\.2026 13:00$/);
});

test('reportToCsv is toCsv of the column labels, rows and footer, with a BOM', () => {
  const t = calcCardReport(snap(), { recipeCode: 'T1', recipeName: 'Таратор' });
  const csv = reportToCsv(t);
  assert.equal(csv, toCsv(t.columns.map((c) => c.label), [...t.rows, ...t.footer]));
  assert.ok(csv.startsWith('﻿'));
  assert.match(csv, /;1,25;/);
  assert.equal(bgDate('2026-12-01'), '01.12.2026');
});

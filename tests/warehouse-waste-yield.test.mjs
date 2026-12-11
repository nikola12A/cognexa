import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  costRecipe, explode, formatQty6, grossQuantity, lineQuantities, lossValues, normToLoss, normValidOn,
  selectNorm, usedNorms, validateLosses,
} from '../lib/warehouse/recipes/index.ts';

/**
 * Module 2, stage 2 — waste and technological-yield maths and norm selection.
 * All numbers below are TEST inputs, not norms: the product ships no norm values.
 */

/* ------------------------------------------------------------------ helpers */

const recipe = (id, extra = {}) => ({
  id, code: extra.code ?? id, name: extra.name ?? id, category: '', description: '',
  unit: extra.unit ?? 'бр.', outputQty: extra.outputQty ?? 1, status: 'Активна',
});
const art = (articleId, quantity, extra = {}) => ({ kind: 'article', articleId, quantity, note: '', ...extra });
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
  stage, lossType: extra.lossType ?? 'other', basis, percent, normId: extra.normId ?? null,
  source: extra.source ?? 'manual', normLabel: extra.normLabel ?? 'Ръчно въведена', ...extra,
});
const norm = (id, extra = {}) => ({
  id, articleId: null, productGroup: '', stage: 'boiling', lossType: 'thermal', basis: 'waste', percent: 10,
  startState: '', endState: '', unitBasis: '', sourceType: 'internal', docName: 'Норми', publisher: 'Фирмата',
  docVersion: '2026', introducedOn: null, validFrom: null, validTo: null, status: 'Одобрена', note: '',
  createdByName: '', updatedByName: '', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
  ...extra,
});

/* ------------------------------------------------------------------ maths */

test('spec example: 1 kg net with 20 % фира спрямо брутното → 1,25 gross, 0,25 waste', () => {
  const q = lineQuantities({ quantity: 1, qtyMode: 'net', losses: [loss('cleaning', 'waste', 20)] });
  assert.equal(q.gross, 1.25);
  assert.equal(q.net, 1);
  assert.equal(q.waste, 0.25);
  assert.equal(formatQty6(q.gross), '1,25');
  assert.equal(formatQty6(q.waste), '0,25');
});

test('gross mode: 1,25 gross at 20 % waste → 1 net, 0,25 waste', () => {
  const q = lineQuantities({ quantity: 1.25, qtyMode: 'gross', losses: [loss('cleaning', 'waste', 20)] });
  assert.equal(q.gross, 1.25);
  assert.equal(q.net, 1);
  assert.equal(q.waste, 0.25);
});

test('yield basis: gross 2 at 75 % → net 1,5; net 1,5 at 75 % → gross 2', () => {
  assert.equal(lineQuantities({ quantity: 2, qtyMode: 'gross', losses: [loss('boiling', 'yield', 75)] }).net, 1.5);
  assert.equal(lineQuantities({ quantity: 1.5, qtyMode: 'net', losses: [loss('boiling', 'yield', 75)] }).gross, 2);
});

test('stages chain sequentially in the given order', () => {
  const q = lineQuantities({
    quantity: 1, qtyMode: 'net', losses: [loss('thawing', 'waste', 10), loss('boiling', 'yield', 80)],
  });
  assert.equal(q.factor, 0.72);
  assert.equal(q.gross, 1.388889);
  assert.equal(q.net, 1);
  assert.equal(q.waste, 0.388889);
  assert.deepEqual(q.stages.map((s) => s.stage), ['thawing', 'boiling']);
  assert.equal(q.stages[0].input, 1.388889);
  assert.equal(q.stages[0].output, 1.25);
  assert.equal(q.stages[1].input, 1.25);
  assert.equal(q.stages[1].output, 1);
});

test('yield above 100 % is a gain (привес): net 2,5 at 250 % → gross 1, waste −1,5', () => {
  const q = lineQuantities({ quantity: 2.5, qtyMode: 'net', losses: [loss('boiling', 'yield', 250)] });
  assert.equal(q.gross, 1);
  assert.equal(q.waste, -1.5);
});

test('validateLosses: duplicates and out-of-range values are refused in Bulgarian', () => {
  assert.match(validateLosses([loss('boiling', 'waste', 10), loss('boiling', 'waste', 5)]), /вече е приложен/);
  assert.match(
    validateLosses([loss('boiling', 'waste', 10, { normId: 'n1' }), loss('frying', 'waste', 5, { normId: 'n1' })]),
    /Тази норма вече е приложена/,
  );
  assert.match(validateLosses([loss('boiling', 'waste', 100)]), /Фирата/);
  assert.match(validateLosses([loss('boiling', 'waste', -1)]), /Фирата/);
  assert.match(validateLosses([loss('boiling', 'yield', 0)]), /Добивът/);
  assert.match(validateLosses([loss('boiling', 'yield', 1001)]), /Добивът/);
  assert.equal(validateLosses([loss('thawing', 'waste', 10), loss('boiling', 'yield', 80)]), null);
  assert.equal(validateLosses([]), null);
  assert.throws(() => lineQuantities({ quantity: 1, losses: [loss('boiling', 'waste', 10), loss('boiling', 'waste', 5)] }), /вече е приложен/);
});

test('no losses: gross = net = quantity, waste 0; stage-1 lines cost and explode unchanged', () => {
  const q = lineQuantities({ quantity: 3 });
  assert.equal(q.gross, 3);
  assert.equal(q.net, 3);
  assert.equal(q.waste, 0);
  assert.equal(grossQuantity(art('m', 3)), 3);
  const g = graph({ A: { lines: [art('m', 0.3)], outputQty: 2 } });
  const c = costRecipe(g, 'A', 4, { m: price('m', 2) });
  assert.equal(c.lines[0].quantity, 0.6);
  assert.equal(c.lines[0].total, 1.2);
  assert.deepEqual(explode(g, 'A', 4).materials, [{ articleId: 'm', quantity: 0.6 }]);
});

test('costRecipe values the GROSS quantity at the last delivery price; scaling is linear', () => {
  const line = art('m', 1, { qtyMode: 'net', losses: [loss('cleaning', 'waste', 20)] });
  const g = graph({ A: { lines: [line] } });
  const c = costRecipe(g, 'A', 1, { m: price('m', 2) });
  assert.equal(c.lines[0].quantity, 1.25);
  assert.equal(c.lines[0].total, 2.5);
  assert.equal(c.lines[0].net, 1);
  assert.equal(c.lines[0].waste, 0.25);
  const c2 = costRecipe(g, 'A', 2, { m: price('m', 2) });
  assert.equal(c2.lines[0].quantity, 2.5);
  assert.equal(c2.lines[0].total, 5);
  // Missing price stays honest: gross quantity, no total.
  const c3 = costRecipe(g, 'A', 1, {});
  assert.equal(c3.lines[0].quantity, 1.25);
  assert.equal(c3.lines[0].total, null);
  assert.equal(c3.complete, false);
});

test('explode lists the GROSS quantity', () => {
  const g = graph({ A: { lines: [art('m', 1, { qtyMode: 'net', losses: [loss('cleaning', 'waste', 20)] })] } });
  assert.deepEqual(explode(g, 'A', 1).materials, [{ articleId: 'm', quantity: 1.25 }]);
});

test('lossValues: value before processing, value of the waste, cost of 1 net unit', () => {
  const v = lossValues(1.25, 1, 2);
  assert.equal(v.grossValue, 2.5);
  assert.equal(v.wasteValue, 0.5);
  assert.equal(v.netUnitCost, 2.5);
  assert.equal(lossValues(0, 0, 2).netUnitCost, null);
});

test('usedNorms: unique, first-appearance order, manual entries keyed by stage and percent', () => {
  const lines = [
    art('a', 1, { losses: [loss('boiling', 'waste', 10, { normId: 'n1', source: 'norm', normLabel: 'Н1' })] }),
    art('b', 1, { losses: [loss('boiling', 'waste', 10, { normId: 'n1', source: 'norm', normLabel: 'Н1' }), loss('frying', 'waste', 7, { manualBy: 'Иван', manualAt: '2026-12-11T10:00:00Z' })] }),
    { kind: 'labour', name: 'Готвач', unit: 'ч', rate: 10, quantity: 1, note: '' },
  ];
  const u = usedNorms(lines);
  assert.equal(u.length, 2);
  assert.equal(u[0].normId, 'n1');
  assert.equal(u[1].source, 'manual');
  assert.equal(u[1].manualBy, 'Иван');
});

/* ------------------------------------------------------------------ norm selection */

const TODAY = '2026-12-11';

test('selectNorm: approved article-level beats approved group-level', () => {
  const ns = [
    norm('g', { productGroup: 'Месо' }),
    norm('a', { articleId: 'art1' }),
  ];
  const s = selectNorm(ns, { articleId: 'art1', articleCategory: 'Месо', stage: 'boiling', onDate: TODAY });
  assert.equal(s.suggested.id, 'a');
  assert.equal(s.missing, false);
  assert.deepEqual(s.candidates.map((n) => n.id), ['a', 'g']);
});

test('selectNorm: a draft article norm is not suggested but stays pickable with its status', () => {
  const ns = [norm('a', { articleId: 'art1', status: 'Проект' }), norm('g', { productGroup: 'Месо' })];
  const s = selectNorm(ns, { articleId: 'art1', articleCategory: 'Месо', stage: 'boiling', onDate: TODAY });
  assert.equal(s.suggested.id, 'g');
  const draft = s.candidates.find((n) => n.id === 'a');
  assert.equal(draft.status, 'Проект');
});

test('selectNorm: expired approved norm is not suggested; inactive is never a candidate', () => {
  const ns = [
    norm('old', { articleId: 'art1', validTo: '2026-12-10' }),
    norm('off', { articleId: 'art1', status: 'Неактивна' }),
  ];
  const s = selectNorm(ns, { articleId: 'art1', articleCategory: '', stage: 'boiling', onDate: TODAY });
  assert.equal(s.suggested, null);
  assert.equal(s.missing, true);
  assert.deepEqual(s.candidates.map((n) => n.id), ['old']);
  assert.equal(normValidOn(ns[0], '2026-12-10'), true);
  assert.equal(normValidOn(ns[0], TODAY), false);
});

test('selectNorm: group match is case-insensitive and trimmed; other stage or group does not match', () => {
  const ns = [norm('g', { productGroup: '  месо ' }), norm('x', { productGroup: 'Риба' }), norm('y', { productGroup: 'Месо', stage: 'frying' })];
  const s = selectNorm(ns, { articleId: 'art1', articleCategory: 'Месо', stage: 'boiling', onDate: TODAY });
  assert.equal(s.suggested.id, 'g');
  assert.deepEqual(s.candidates.map((n) => n.id), ['g']);
  const none = selectNorm([], { articleId: 'art1', articleCategory: 'Месо', stage: 'boiling', onDate: TODAY });
  assert.deepEqual(none, { suggested: null, candidates: [], missing: true });
});

test('selectNorm: tie → later validFrom, then later updatedAt', () => {
  const ns = [
    norm('n1', { articleId: 'art1', validFrom: '2026-01-01' }),
    norm('n2', { articleId: 'art1', validFrom: '2026-06-01' }),
    norm('n3', { articleId: 'art1', validFrom: null }),
  ];
  assert.equal(selectNorm(ns, { articleId: 'art1', articleCategory: '', stage: 'boiling', onDate: TODAY }).suggested.id, 'n2');
  const ts = [
    norm('u1', { articleId: 'art1', updatedAt: '2026-12-01T00:00:00Z' }),
    norm('u2', { articleId: 'art1', updatedAt: '2026-12-05T00:00:00Z' }),
  ];
  assert.equal(selectNorm(ts, { articleId: 'art1', articleCategory: '', stage: 'boiling', onDate: TODAY }).suggested.id, 'u2');
});

test('normToLoss copies the norm and carries its source label', () => {
  const l = normToLoss(norm('n1', { percent: 12.5, basis: 'waste', stage: 'cleaning', lossType: 'primary' }));
  assert.equal(l.normId, 'n1');
  assert.equal(l.source, 'norm');
  assert.equal(l.percent, 12.5);
  assert.equal(l.stage, 'cleaning');
  assert.match(l.normLabel, /Вътрешна фирмена норма/);
  assert.match(l.normLabel, /Одобрена/);
});

test('LD-1: the code ships no norm values (no percent literals in norms.ts / losses.ts)', () => {
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  for (const f of ['lib/warehouse/recipes/norms.ts', 'lib/warehouse/recipes/losses.ts']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.doesNotMatch(src, /percent\s*:\s*-?\d/, f);
  }
});

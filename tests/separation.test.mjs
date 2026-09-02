import assert from 'node:assert/strict';
import { test } from 'node:test';

import { auc, bootstrapAucCi, describe, operatingCurve } from '../scripts/lib/separation.mjs';

/**
 * `scripts/lib/separation.mjs` is the arithmetic REFUSE-04's verdict is rendered on, and
 * its sibling `scripts/lib/stats.mjs` has had `tests/stats.test.mjs` pinning it since
 * 05-03. This file closes that asymmetry.
 *
 * Three properties are load-bearing and each one is asserted directly rather than
 * inferred from an end-to-end number:
 *
 *   1. AUC BELOW 0.5 MEANS INVERTED, NOT BROKEN. v1.0 measured exactly that for
 *      Bulgarian top-1 similarity, and a library that clamped, flipped or absolute-valued
 *      the statistic would erase the phase's single most important prior finding while
 *      looking healthier.
 *   2. MISSING VALUES ARE NOT DROPPED. A signal that could not be computed is the WEAKEST
 *      evidence of answerability, not an absent observation. Dropping those rows would
 *      quietly delete the population a refusal gate exists to catch.
 *   3. D-15 IS A HARD CEILING, ENFORCED AS CODE. `operatingCurve` must never return a
 *      `best` with a non-zero false-refusal count, however much coverage that would buy.
 *
 * Plus an ANTI-VACUITY case: a perfectly separated pair must produce AUC 1.0 and full
 * coverage, so none of the above can be passing because everything degenerated to a
 * constant.
 */

test('auc — perfect separation is 1.0, perfect inversion is 0.0, identical populations are 0.5', () => {
  assert.equal(auc([3, 4, 5], [0, 1, 2]), 1);
  assert.equal(auc([0, 1, 2], [3, 4, 5]), 0);
  assert.equal(auc([1, 2, 3], [1, 2, 3]), 0.5);
});

test('auc — ties count as half, which is what makes it the probability of superiority', () => {
  // One positive, one negative, equal: P(pos > neg) = 0, P(tie) = 1 -> 0 + 0.5*1.
  assert.equal(auc([5], [5]), 0.5);
  // 2x2: (1>0)=T, (1>2)=F, (3>0)=T, (3>2)=T -> 3/4.
  assert.equal(auc([1, 3], [0, 2]), 0.75);
});

test('auc — BELOW 0.5 is a measured inversion and is returned as such, not clamped or flipped', () => {
  // The v1.0 Bulgarian finding in miniature: the unanswerable population sits ABOVE the
  // answerable one. The number must come back below 0.5 and stay there.
  const answerable = [0.38, 0.39, 0.37];
  const unanswerable = [0.4, 0.41, 0.42];
  const value = auc(answerable, unanswerable);
  assert.ok(value < 0.5, `expected an inverted AUC below 0.5, got ${value}`);
  assert.equal(value, 0);
  // And the symmetry that proves nothing is being absolute-valued along the way.
  assert.equal(auc(unanswerable, answerable), 1);
});

test('auc — an empty population is null, never a fabricated 0.5', () => {
  assert.equal(auc([], [1, 2]), null);
  assert.equal(auc([1, 2], []), null);
  assert.equal(auc(null, null), null);
});

test('auc — a missing value is the WEAKEST evidence, not a dropped row', () => {
  // Three answerable, one of which could not be measured. If nulls were dropped the
  // answerable side would be [5, 6] against [1, 2] and the AUC would be a clean 1.0.
  // Treated as -Infinity — weaker than every real value — it must come back below that.
  const withMissing = auc([5, 6, null], [1, 2]);
  assert.equal(auc([5, 6], [1, 2]), 1);
  assert.ok(withMissing < 1, `a missing value must cost something, got ${withMissing}`);
  assert.equal(withMissing, 2 / 3);
  // undefined and NaN travel the same path as null: all three are "not measured".
  assert.equal(auc([5, 6, undefined], [1, 2]), 2 / 3);
  assert.equal(auc([5, 6, Number.NaN], [1, 2]), 2 / 3);
  // Two missing values tie with each other rather than one out-ranking the other.
  assert.equal(auc([null], [null]), 0.5);
});

test('describe — reports n and nMissing separately and never folds one into the other', () => {
  const d = describe([3, 1, null, 2, undefined]);
  assert.equal(d.n, 5, 'n counts every observation, including the unmeasurable ones');
  assert.equal(d.nMissing, 2, '"the arm returned nothing" is a different statement from "weak"');
  assert.equal(d.min, 1);
  assert.equal(d.max, 3);
  assert.equal(d.median, 2);
});

test('describe — an all-missing population is all-null quantiles rather than a crash or a zero', () => {
  const d = describe([null, undefined]);
  assert.deepEqual(
    { n: d.n, nMissing: d.nMissing, min: d.min, median: d.median, max: d.max },
    { n: 2, nMissing: 2, min: null, median: null, max: null },
  );
});

test('bootstrapAucCi — the same seed gives byte-identical bounds, a different seed does not', () => {
  // DELIBERATELY OVERLAPPING. A perfectly separated pair resamples to AUC 1.0 on every
  // draw, so its interval is [1, 1] for every seed and the seed assertion below would
  // pass vacuously — which is the shape this project's own measurement actually has.
  const pos = [0.40, 0.45, 0.50, 0.55, 0.60, 0.42, 0.48, 0.52];
  const neg = [0.38, 0.44, 0.51, 0.41, 0.47];
  const a = bootstrapAucCi(pos, neg, 500, 12345);
  const b = bootstrapAucCi(pos, neg, 500, 12345);
  assert.deepEqual(a, b, 'a committed baseline must not diff for no reason between runs');
  const c = bootstrapAucCi(pos, neg, 500, 999);
  assert.notDeepEqual(a, c, 'the seed must actually reach the resampler');
  // Anti-vacuity: it must be an interval, ordered, inside [0, 1], and bracket the point.
  assert.ok(a[0] <= a[1] && a[0] >= 0 && a[1] <= 1, `not a valid interval: ${JSON.stringify(a)}`);
  const point = auc(pos, neg);
  assert.ok(a[0] <= point && point <= a[1], `the CI ${JSON.stringify(a)} misses the point ${point}`);
});

test('bootstrapAucCi — an empty population is null, matching auc', () => {
  assert.equal(bootstrapAucCi([], [1], 50, 1), null);
  assert.equal(bootstrapAucCi([1], [], 50, 1), null);
});

test('operatingCurve — D-15 is a HARD ceiling: best never carries a false refusal', () => {
  // Heavily overlapping, so any threshold buying coverage also refuses an answerable
  // question. The rule must decline the trade entirely.
  const answerable = [0.30, 0.31, 0.32, 0.33];
  const unanswerable = [0.31, 0.34, 0.35, 0.36];
  const { best, curve } = operatingCurve(answerable, unanswerable);
  assert.equal(best.falseRefusals, 0);
  assert.equal(best.coverage, 0, 'no coverage is reachable here without a false refusal');
  assert.equal(best.threshold, null, 'declining the trade is reported as "no threshold"');
  // The curve itself must still SHOW the trade that was declined, or the refusal is
  // unauditable: somewhere on it, coverage is bought at a false-refusal cost.
  assert.ok(
    curve.some((p) => p.coverage > 0 && p.falseRefusals > 0),
    'the curve must expose the thresholds the rule rejected',
  );
});

test('operatingCurve — with real separation it finds the coverage (anti-vacuity)', () => {
  const answerable = [0.5, 0.6, 0.7];
  const unanswerable = [0.1, 0.2, 0.3];
  const { best } = operatingCurve(answerable, unanswerable);
  assert.equal(best.coverage, 3, 'all three unanswerable are below every answerable value');
  assert.equal(best.falseRefusals, 0);
  assert.equal(best.coverageRate, 1);
  // The refusal rule is `value < threshold`, so the smallest answerable value is exactly
  // the threshold that refuses everything below it and nothing at or above it.
  assert.equal(best.threshold, 0.5);
});

test('operatingCurve — a missing ANSWERABLE value refuses at every threshold and kills the region', () => {
  // -Infinity is below every candidate, so this answerable question is refused wherever
  // the threshold sits. The feasible region is then empty and the rule must fall back to
  // "refuse nobody" rather than pick a threshold with a false refusal on it.
  const { best } = operatingCurve([0.5, null], [0.1, 0.2]);
  assert.equal(best.falseRefusals, 0);
  assert.equal(best.coverage, 0);
  assert.equal(best.threshold, null);
});

test('operatingCurve — a missing UNANSWERABLE value is caught by every threshold', () => {
  const { best } = operatingCurve([0.5, 0.6], [null, 0.1]);
  assert.equal(best.coverage, 2, 'the unmeasurable one counts as refused, not as absent');
  assert.equal(best.falseRefusals, 0);
});

test('operatingCurve — the curve sweeps every observed value plus one point above the max', () => {
  const { curve } = operatingCurve([2, 4], [1, 3]);
  const thresholds = curve.map((p) => p.threshold);
  for (const v of [1, 2, 3, 4]) {
    assert.ok(thresholds.includes(v), `the observed value ${v} is not a swept candidate`);
  }
  assert.ok(
    thresholds.at(-1) > 4,
    'one candidate above the maximum, so "refuse everything measurable" is on the curve with its cost visible',
  );
  assert.equal(curve.at(-1).coverage, 2);
  assert.equal(curve.at(-1).falseRefusals, 2);
});

test('operatingCurve — both populations empty degrades to a single no-op point', () => {
  const { curve, best } = operatingCurve([], []);
  assert.equal(curve.length, 1);
  assert.equal(best.coverage, 0);
  assert.equal(best.falseRefusals, 0);
});

/**
 * FUSE-04 — the arm-attribution rule.
 *
 * `attributeArm` is read by TWO consumers that must never disagree: the `/search`
 * drill-down badge a human reads while tuning, and the per-arm counts plan 05-13 reports.
 * A disagreement between those two would surface in the middle of a tuning run and would
 * be indistinguishable from the tuning having changed something, so the rule is pinned
 * here, offline, on every `npm test`.
 *
 * Everything below is pure — no network, no database, no key.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { attributeArm, ATTRIBUTION_K } from '../lib/rag/retrieve/attribution.ts';

/** Only the two fields the rule reads. Deliberately not a whole RetrievedChunk: if the
 *  function ever starts reading a third field, these fixtures stop compiling the intent. */
const row = (lexicalRank, semanticRank) => ({ lexicalRank, semanticRank });

test('both — each arm ranks the row inside its own top k', () => {
  assert.equal(attributeArm(row(1, 1), 5), 'both');
  assert.equal(attributeArm(row(5, 5), 5), 'both');
  assert.equal(attributeArm(row(2, 4), 5), 'both');
});

test('vector-only — the vector arm has it in its top k and the lexical arm does not', () => {
  // The lexical arm returned it, but too deep to count.
  assert.equal(attributeArm(row(6, 2), 5), 'vector-only');
  // The lexical arm did not return it at all. This is the em-dash case on the page.
  assert.equal(attributeArm(row(null, 2), 5), 'vector-only');
  assert.equal(attributeArm(row(null, 5), 5), 'vector-only');
});

test('lexical-only — the lexical arm has it in its top k and the vector arm does not', () => {
  assert.equal(attributeArm(row(3, 40), 5), 'lexical-only');
  // The vector arm did not return it at all — 05-09's n18 is a real instance of this
  // shape, and it is the only population the lexical arm uniquely contributes.
  assert.equal(attributeArm(row(1, null), 5), 'lexical-only');
});

test('fusion-only — the row is in the fused list but in NEITHER arm’s own top k', () => {
  // This is the count that answers "did fusion do anything". 05-10 measured it as the
  // dominant outcome and lexical-only as exactly zero across all forty questions.
  assert.equal(attributeArm(row(6, 6), 5), 'fusion-only');
  assert.equal(attributeArm(row(60, 60), 5), 'fusion-only');
  // Unreachable through the deployed SQL — the full outer join guarantees at least one
  // arm has every row — but a hand-built object must still get a defined answer rather
  // than undefined, because an undefined branch is how a count silently loses rows.
  assert.equal(attributeArm(row(null, null), 5), 'fusion-only');
});

test('the boundary is inclusive: rank k counts, rank k+1 does not', () => {
  assert.equal(attributeArm(row(5, null), 5), 'lexical-only');
  assert.equal(attributeArm(row(6, null), 5), 'fusion-only');
  assert.equal(attributeArm(row(null, 5), 5), 'vector-only');
  assert.equal(attributeArm(row(null, 6), 5), 'fusion-only');
});

test('k defaults to the phase metric depth, and the default is 5', () => {
  // The page and the evaluation must agree, and they agree by BOTH taking this default
  // rather than by both happening to pass the same literal.
  assert.equal(ATTRIBUTION_K, 5);
  assert.equal(attributeArm(row(5, null)), 'lexical-only');
  assert.equal(attributeArm(row(6, null)), 'fusion-only');
});

test('k is honoured rather than ignored — the same row attributes differently at k = 1', () => {
  // Anti-vacuity. Every assertion above uses k = 5; if the parameter were ignored they
  // would all still pass. This one cannot pass unless k is actually read.
  assert.equal(attributeArm(row(3, 3), 5), 'both');
  assert.equal(attributeArm(row(3, 3), 1), 'fusion-only');
  assert.equal(attributeArm(row(1, 3), 1), 'lexical-only');
});

test('a k that would make every row fusion-only throws instead of reporting a zero', () => {
  // A silent 0 here reads as "fusion contributed nothing", which is a FINDING in this
  // phase. It must not be producible by a bad argument.
  for (const bad of [0, -1, 2.5, Number.NaN]) {
    assert.throws(() => attributeArm(row(1, 1), bad), RangeError);
  }
});

/**
 * EVAL-01 — the arithmetic the gate will be reported with, pinned to the committed table.
 *
 * WHY THIS EXISTS AT ALL. `research/PITFALLS.md` § 0 computed — rather than asserted —
 * that recall@5 on 40 questions is a fragile instrument: one question is worth 2.5
 * points, and `b=9, c=2` and `b=7, c=0` print the same `30/40` headline while only one
 * of them is distinguishable from noise. EVAL-01 therefore forbids a bare `0.750`. The
 * three functions under test are the whole of what makes the richer statement possible,
 * so if their arithmetic drifts, every gate report in this milestone drifts silently
 * with it and still looks like a number.
 *
 * The values below are NOT recomputed here from a formula — that would only prove the
 * implementation agrees with itself. They are the values `PITFALLS.md` § 0.2 and § 0.4
 * committed, transcribed by hand. A change that makes this file fail is a change that
 * makes the phase's planning documents wrong.
 *
 * Two tolerances, deliberately different:
 *   1e-9 for the exact conditional arithmetic, which is exactly representable in
 *        double precision at n <= 40 and has no business being approximate;
 *   1e-3 for the Wilson bounds, because the committed table is quoted to three decimals.
 *
 * Run via `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { mcnemarExact, wilson, hubHistogram } from '../scripts/lib/stats.mjs';

const EXACT = 1e-9;
const THREE_DECIMALS = 1e-3;

// ------------------------------------------------------------------ McNemar

test('mcnemarExact: no discordant pairs is not evidence of anything', () => {
  const r = mcnemarExact(0, 0);
  assert.equal(r.b, 0);
  assert.equal(r.c, 0);
  assert.equal(r.n, 0);
  assert.equal(r.p, 1);
  assert.equal(r.pMid, 1);
});

test('mcnemarExact(6, 0) is 2 * 0.5^6 — the PITFALLS § 0.4 first row', () => {
  const r = mcnemarExact(6, 0);
  assert.equal(r.n, 6);
  assert.ok(
    Math.abs(r.p - 2 * Math.pow(0.5, 6)) < EXACT,
    `expected p = 0.03125, got ${r.p}`,
  );
  assert.ok(Math.abs(r.p - 0.03125) < EXACT, `expected 0.03125, got ${r.p}`);
});

test('mcnemarExact(8, 1) is approximately 0.039 — one regression needs eight gains', () => {
  const r = mcnemarExact(8, 1);
  assert.equal(r.n, 9);
  assert.ok(Math.abs(r.p - 0.0390625) < EXACT, `expected 0.0390625, got ${r.p}`);
  assert.ok(r.p <= 0.05, 'the committed table says b=8, c=1 clears 0.05');
});

test('mcnemarExact(9, 2) is approximately 0.065 — the case that prints 30/40 and means nothing', () => {
  // This is the single most important assertion in the file. b=9, c=2 is a net of +7,
  // reaches exactly 30/40, and reads "gate: pass" on any report that prints only the
  // headline. It is not distinguishable from noise.
  const r = mcnemarExact(9, 2);
  assert.equal(r.n, 11);
  assert.ok(Math.abs(r.p - 0.0654296875) < EXACT, `expected 0.0654296875, got ${r.p}`);
  assert.ok(r.p > 0.05, 'b=9, c=2 must NOT clear 0.05');
});

test('mcnemarExact is symmetric — two-sided cannot care which direction the flips went', () => {
  for (const [b, c] of [
    [9, 2],
    [8, 1],
    [6, 0],
    [3, 7],
    [13, 4],
  ]) {
    const forward = mcnemarExact(b, c);
    const backward = mcnemarExact(c, b);
    assert.ok(
      Math.abs(forward.p - backward.p) < EXACT,
      `p(${b},${c}) = ${forward.p} but p(${c},${b}) = ${backward.p}`,
    );
    assert.ok(
      Math.abs(forward.pMid - backward.pMid) < EXACT,
      `pMid(${b},${c}) = ${forward.pMid} but pMid(${c},${b}) = ${backward.pMid}`,
    );
  }
});

test('the exact p is never below the mid-p — the exact test is the conservative one', () => {
  for (let b = 0; b <= 20; b += 1) {
    for (let c = 0; c <= 20; c += 1) {
      const r = mcnemarExact(b, c);
      assert.ok(
        r.p >= r.pMid - EXACT,
        `p (${r.p}) fell below pMid (${r.pMid}) at b=${b}, c=${c}`,
      );
      assert.ok(r.p <= 1 && r.p >= 0, `p out of range at b=${b}, c=${c}: ${r.p}`);
      assert.ok(r.pMid <= 1 && r.pMid >= 0, `pMid out of range at b=${b}, c=${c}: ${r.pMid}`);
    }
  }
});

test('anti-vacuity: the function separates the two cases the milestone turns on', () => {
  // Without this, a degenerate implementation returning a constant would satisfy every
  // "is a number" check above and quietly bless a result that PITFALLS.md computed as
  // noise. Same discipline as tests/llm-boundary.test.mjs's crossing assertion.
  assert.ok(mcnemarExact(9, 2).p > 0.05, 'b=9, c=2 must read as noise');
  assert.ok(mcnemarExact(7, 0).p < 0.05, 'b=7, c=0 must read as real');
});

// ------------------------------------------------------------------- Wilson

test('wilson(23, 40) is [0.422, 0.715] — the committed baseline interval', () => {
  const [lo, hi] = wilson(23, 40);
  assert.ok(Math.abs(lo - 0.422) < THREE_DECIMALS, `lower bound ${lo}`);
  assert.ok(Math.abs(hi - 0.715) < THREE_DECIMALS, `upper bound ${hi}`);
});

test('wilson(30, 40) is [0.598, 0.858] — the committed gate interval', () => {
  const [lo, hi] = wilson(30, 40);
  assert.ok(Math.abs(lo - 0.598) < THREE_DECIMALS, `lower bound ${lo}`);
  assert.ok(Math.abs(hi - 0.858) < THREE_DECIMALS, `upper bound ${hi}`);
});

test('the baseline and gate intervals OVERLAP — this is why a point estimate misleads', () => {
  // PITFALLS § 0.2: "read as two independent samples, 0.575 and 0.750 are
  // indistinguishable." The overlap is [0.598, 0.715]. Asserted explicitly rather than
  // left as a comment, because it is the fact the whole reporting format exists to
  // carry, and a silent regression here would make the report reassuring and wrong.
  const [baseLo, baseHi] = wilson(23, 40);
  const [gateLo, gateHi] = wilson(30, 40);
  assert.ok(gateLo < baseHi, `no overlap: gate lower ${gateLo} >= baseline upper ${baseHi}`);
  assert.ok(baseLo < gateLo, 'the baseline interval must start below the gate interval');
  assert.ok(baseHi < gateHi, 'the baseline interval must end below the gate interval');
  const overlap = [Math.max(baseLo, gateLo), Math.min(baseHi, gateHi)];
  assert.ok(Math.abs(overlap[0] - 0.598) < THREE_DECIMALS, `overlap start ${overlap[0]}`);
  assert.ok(Math.abs(overlap[1] - 0.715) < THREE_DECIMALS, `overlap end ${overlap[1]}`);
});

test('wilson is clamped to [0, 1] at the degenerate ends', () => {
  const [zeroLo, zeroHi] = wilson(0, 40);
  assert.equal(zeroLo, 0);
  assert.ok(zeroHi > 0 && zeroHi < 1, `0/40 upper bound should be a real interior value, got ${zeroHi}`);
  const [allLo, allHi] = wilson(40, 40);
  assert.equal(allHi, 1);
  assert.ok(allLo > 0 && allLo < 1, `40/40 lower bound should be a real interior value, got ${allLo}`);
});

// -------------------------------------------------------------- hubHistogram

/** Two records over a five-chunk corpus. `aaa` takes a top-2 slot in both. */
const RECORDS = [
  {
    id: 'q1',
    results: [
      { rank: 1, contentSha256: 'aaa', documentTitle: 'doc-a', chunkIndex: 37, excerpt: 'hub' },
      { rank: 2, contentSha256: 'bbb', documentTitle: 'doc-a', chunkIndex: 4, excerpt: 'b' },
      { rank: 3, contentSha256: 'ccc', documentTitle: 'doc-a', chunkIndex: 9, excerpt: 'c' },
    ],
  },
  {
    id: 'q2',
    results: [
      { rank: 1, contentSha256: 'bbb', documentTitle: 'doc-a', chunkIndex: 4, excerpt: 'b' },
      { rank: 2, contentSha256: 'aaa', documentTitle: 'doc-a', chunkIndex: 37, excerpt: 'hub' },
      { rank: 3, contentSha256: 'ddd', documentTitle: 'doc-b', chunkIndex: 1, excerpt: 'd' },
    ],
  },
];

test('hubHistogram counts top-k slots per content hash, most concentrated first', () => {
  const hist = hubHistogram(RECORDS, 2);
  assert.equal(hist[0].count, 2);
  assert.ok(
    hist[0].contentSha256 === 'aaa' || hist[0].contentSha256 === 'bbb',
    'both aaa and bbb take two top-2 slots',
  );
  assert.equal(hist.length, 2, 'ccc and ddd sit at rank 3 and are outside k=2');
  for (const entry of hist) assert.equal(entry.count, 2);
});

test('hubHistogram respects k and carries the human-readable columns', () => {
  const hist = hubHistogram(RECORDS, 3);
  assert.equal(hist.length, 4);
  assert.equal(hist[0].count, 2);
  assert.equal(hist[hist.length - 1].count, 1);
  const hub = hist.find((e) => e.contentSha256 === 'aaa');
  assert.equal(hub.documentTitle, 'doc-a');
  assert.equal(hub.chunkIndex, 37);
  assert.equal(hub.excerpt, 'hub');
});

test('hubHistogram is truncated to five entries and sorted descending', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({
    id: `q${i}`,
    // Every question keeps hash "h0" at rank 1 and gets a unique second slot, so the
    // truncation has something to cut and the ordering has something to prove.
    results: [
      { rank: 1, contentSha256: 'h0', documentTitle: 'd', chunkIndex: 0, excerpt: 'x' },
      { rank: 2, contentSha256: `h${i + 1}`, documentTitle: 'd', chunkIndex: i + 1, excerpt: 'y' },
    ],
  }));
  const hist = hubHistogram(many, 5);
  assert.equal(hist.length, 5);
  assert.equal(hist[0].contentSha256, 'h0');
  assert.equal(hist[0].count, 12);
  for (let i = 1; i < hist.length; i += 1) {
    assert.ok(hist[i - 1].count >= hist[i].count, 'counts must be non-increasing');
  }
});

test('hubHistogram over no records is an empty array, not a crash', () => {
  assert.deepEqual(hubHistogram([], 5), []);
  assert.deepEqual(hubHistogram([{ id: 'q', results: [] }], 5), []);
});

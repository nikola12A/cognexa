import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import {
  RESERVED_RELEVANCE_REASONS,
  SHIPPED_RELEVANCE_REASONS,
  judgeRelevance,
} from '../lib/rag/retrieve/relevance.ts';

/**
 * REFUSE-02 — the refusal decision as one pure function.
 *
 * WHY THIS FILE CAN RUN UNDER PLAIN `node --test` WITH NO LOADER, AND WHY THAT IS THE
 * POINT. `lib/rag/retrieve/relevance.ts` has exactly one import and it is an `import
 * type`, which type-stripping erases, so the module has ZERO runtime dependencies. That
 * is not a convenience — it is the property REFUSE-02 asks for stated as something a
 * machine can check: a refusal decision that cannot be exercised without a database, a
 * credential or a bundler is a refusal decision nobody will exercise.
 *
 * WHAT IS BEING PROTECTED. Gate 1 is the only branch in this product that can refuse
 * WITHOUT calling the generation model. 05-12 measured that no candidate signal
 * separates the answerable and unanswerable populations at zero false refusals, so the
 * shipped body is deliberately the same judgement gate 1 already made — and the value of
 * this plan is that swapping in a future signal is now a change to ONE function instead
 * of a change to the route. These tests pin the seam, not a threshold.
 *
 * THE RESERVED REASONS ARE ASSERTED UNREACHABLE ON PURPOSE. A union member that no code
 * path can return is normally dead code; here it is a declared extension point, and the
 * difference between the two is whether anybody wrote it down. `SHIPPED_*` and
 * `RESERVED_*` make that distinction machine-checkable, so a future signal cannot be
 * added without the lists moving with it.
 */

const CHUNK = {
  chunkId: '11111111-1111-4111-8111-111111111111',
  documentId: '22222222-2222-4222-8222-222222222222',
  documentTitle: 'prilojenie-6.pdf',
  chunkIndex: 3,
  content: 'срокът за рекламация е четиринадесет дни от получаването на стоката',
  headingPath: 'Рекламации',
  pageFrom: 2,
  pageTo: 2,
  similarity: 0.41,
  lexicalRank: 2,
  lexicalScore: 0.087,
  semanticRank: 1,
  fusedScore: 0.0325,
};

/** A row only the lexical arm returned — no vector similarity at all (05-10). */
const LEXICAL_ONLY_CHUNK = {
  ...CHUNK,
  chunkId: '33333333-3333-4333-8333-333333333333',
  similarity: null,
  semanticRank: null,
  lexicalRank: 1,
  fusedScore: 0.0163934,
};

const SOURCE_PATH = resolve(import.meta.dirname, '../lib/rag/retrieve/relevance.ts');
const SOURCE = readFileSync(SOURCE_PATH, 'utf8');

// --------------------------------------------------------------- the behaviour

test('judgeRelevance([], []) refuses with reason "no-rows"', () => {
  assert.deepEqual(judgeRelevance([], []), { answerable: false, reason: 'no-rows' });
});

test('a non-empty result set is answerable — no shipped signal refuses it', () => {
  assert.deepEqual(judgeRelevance([CHUNK], ['срок', 'реклам']), { answerable: true });
  // Including the cases a signal-based gate would be most tempted to refuse: a
  // lexical-only row with no similarity at all, and a question whose terms appear
  // nowhere in the retrieved text. 05-12 measured that refusing either costs a false
  // refusal on the answerable population, so neither is refused.
  assert.deepEqual(judgeRelevance([LEXICAL_ONLY_CHUNK], ['данък']), { answerable: true });
  assert.deepEqual(judgeRelevance([CHUNK], []), { answerable: true });
});

test('every SHIPPED reason is reachable by a constructed input, asserted one by one', () => {
  assert.ok(SHIPPED_RELEVANCE_REASONS.length > 0, 'the shipped list must not be empty');
  const reached = new Map([['no-rows', judgeRelevance([], [])]]);
  for (const reason of SHIPPED_RELEVANCE_REASONS) {
    const verdict = reached.get(reason);
    assert.ok(verdict, `no constructed input in this file reaches the shipped reason "${reason}"`);
    assert.equal(verdict.answerable, false);
    assert.equal(verdict.reason, reason);
  }
});

test('every RESERVED reason is documented as reserved and returned by nothing', () => {
  assert.ok(RESERVED_RELEVANCE_REASONS.length > 0, 'the reserved list must not be empty');
  const shipped = new Set(SHIPPED_RELEVANCE_REASONS);
  const inputs = [
    [[], []],
    [[], ['срок']],
    [[CHUNK], []],
    [[CHUNK], ['срок', 'реклам']],
    [[LEXICAL_ONLY_CHUNK], ['данък']],
    [[CHUNK, LEXICAL_ONLY_CHUNK], ['нещо', 'друго', 'трето']],
  ];
  for (const reason of RESERVED_RELEVANCE_REASONS) {
    assert.ok(!shipped.has(reason), `"${reason}" cannot be both shipped and reserved`);
    for (const [results, terms] of inputs) {
      const verdict = judgeRelevance(results, terms);
      assert.notEqual(
        verdict.answerable === false ? verdict.reason : null,
        reason,
        `"${reason}" is listed as RESERVED but an input returned it`,
      );
    }
    // Reserved is a promise about documentation, not only about behaviour: a union
    // member nobody explained is dead code wearing an extension point's clothes.
    assert.ok(
      SOURCE.includes(reason),
      `"${reason}" is reserved but is not named anywhere in ${SOURCE_PATH}`,
    );
  }
});

test('the function is pure — same input, deeply equal output, every time', () => {
  const results = [CHUNK, LEXICAL_ONLY_CHUNK];
  const terms = ['срок', 'реклам'];
  const a = judgeRelevance(results, terms);
  const b = judgeRelevance(results, terms);
  assert.deepEqual(a, b);
  assert.deepEqual(judgeRelevance([], []), judgeRelevance([], []));
  // It must not mutate what it is handed either: the route passes the same array on to
  // buildRagPrompt immediately afterwards.
  assert.equal(results.length, 2);
  assert.equal(results[0], CHUNK);
  assert.equal(terms.length, 2);
});

// ------------------------------------------------------- the structural promises

test('it performs no I/O and reads no config at call time', () => {
  // A gate that reaches for `process.env` or a config module at call time is a gate that
  // cannot be unit-tested and whose behaviour depends on where it runs. Both are checked
  // against the source, because "it did not do I/O in this test" is much weaker than "it
  // contains nothing that could".
  for (const forbidden of ['process.env', 'require(', 'await import(', 'fetch(', 'node:']) {
    assert.ok(
      !SOURCE.includes(forbidden),
      `relevance.ts must not contain ${forbidden} — it is pure by contract`,
    );
  }
});

test('it imports nothing but local types — no server-only, no runtime dependency', () => {
  assert.ok(!SOURCE.includes('server-only'), 'relevance.ts must not import server-only');
  const imports = SOURCE.split(/\r?\n/).filter((line) => /^\s*import\b/.test(line));
  assert.ok(imports.length > 0, 'the import scan is vacuous — no import lines were found');
  for (const line of imports) {
    assert.match(
      line,
      /^import type .* from '\.\/types';$/,
      `relevance.ts may only import local types; found: ${line.trim()}`,
    );
  }
  // ANTI-VACUITY for the whole file: the export the route depends on is really here.
  assert.equal(typeof judgeRelevance, 'function');
  assert.equal(judgeRelevance.length, 2, 'the (results, queryTerms) seam must keep both parameters');
});

/**
 * HARN-02 — unit tests for the frozen query-embedding cache.
 *
 * WHY THIS EXISTS AT ALL. v1.0 recorded the same question producing a fluent
 * wrong-document answer once and a refusal minutes later, and nobody could say why.
 * One of the candidate causes is that the query is embedded fresh on every call, so
 * two runs of the same fixture are two different measurements. The cache removes
 * that variable — but only if three properties hold, and all three are silent when
 * they break:
 *
 *   1. The key hashes the text that is ACTUALLY embedded (the normalised form), not
 *      the raw question. A curly quote typed in a fixture would otherwise miss an
 *      entry written from the same question with a straight quote.
 *   2. A miss is a hard failure. A cache that quietly falls back to a live embed is
 *      not frozen and reports itself as frozen.
 *   3. A cache written by a different model or at different dimensions is refused
 *      rather than mixed into the current run.
 *
 * The two loaders are imported from `scripts/eval-freeze-queries.mjs`, which is also
 * the writer — one file owns the key formula, so the writer and the reader cannot
 * drift apart.
 *
 * Run via `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  frozenKey,
  loadFrozenVectors,
  resolveFrozenPairs,
  FrozenCacheError,
  FrozenCacheMissError,
} from '../scripts/eval-freeze-queries.mjs';
import { EMBEDDING_DIMS, EMBEDDING_MODEL } from '../lib/rag/config.ts';
import { normalizeExtractedText } from '../lib/rag/text/normalize.ts';

const dir = mkdtempSync(join(tmpdir(), 'cognexa-frozen-'));

function writeCache(name, body) {
  const path = join(dir, name);
  writeFileSync(path, JSON.stringify(body, null, 2), 'utf8');
  return path;
}

function cacheWith(entries, overrides = {}) {
  return {
    version: 1,
    model: EMBEDDING_MODEL,
    dims: EMBEDDING_DIMS,
    entries,
    ...overrides,
  };
}

const vec = (fill) => new Array(EMBEDDING_DIMS).fill(fill);

// --- the key formula --------------------------------------------------------

test('frozenKey hashes the NORMALISED question, then the model and the dimensions', () => {
  const question = 'Какъв е срокът на договора?';
  const expected = `${createHash('sha256')
    .update(normalizeExtractedText(question))
    .digest('hex')}|${EMBEDDING_MODEL}|${EMBEDDING_DIMS}`;
  assert.equal(frozenKey(question), expected);
});

test('two raw spellings that normalise to the same text share one entry', () => {
  // The curly quotes and the soft hyphen are exactly what normalizeExtractedText
  // removes before the text reaches OpenAI, so these are the SAME embedding.
  const straight = 'какво значи "срок" в дого­вора?';
  const curly = 'какво значи „срок“ в договора?';
  assert.equal(normalizeExtractedText(straight), normalizeExtractedText(curly));
  assert.equal(frozenKey(straight), frozenKey(curly));
});

test('a different question produces a different key', () => {
  assert.notEqual(frozenKey('едно'), frozenKey('друго'));
});

// --- the loader -------------------------------------------------------------

test('loadFrozenVectors returns a Map keyed exactly as frozenKey composes', () => {
  const key = frozenKey('въпрос едно');
  const path = writeCache('ok.json', cacheWith({ [key]: { question: 'въпрос едно', vector: vec(0.5) } }));
  const cache = loadFrozenVectors(path);
  assert.ok(cache instanceof Map);
  assert.equal(cache.size, 1);
  assert.equal(cache.get(key).length, EMBEDDING_DIMS);
  assert.equal(cache.get(key)[0], 0.5);
});

test('loadFrozenVectors refuses a cache written by another model', () => {
  const key = frozenKey('въпрос');
  const path = writeCache(
    'wrong-model.json',
    cacheWith({ [key]: { question: 'въпрос', vector: vec(0.1) } }, { model: 'some-other-model' }),
  );
  assert.throws(() => loadFrozenVectors(path), FrozenCacheError);
});

test('loadFrozenVectors refuses a cache written at other dimensions', () => {
  const key = frozenKey('въпрос');
  const path = writeCache(
    'wrong-dims.json',
    cacheWith({ [key]: { question: 'въпрос', vector: vec(0.1) } }, { dims: 8 }),
  );
  assert.throws(() => loadFrozenVectors(path), FrozenCacheError);
});

test('loadFrozenVectors refuses an entry whose vector is the wrong length', () => {
  const key = frozenKey('въпрос');
  const path = writeCache('short.json', cacheWith({ [key]: { question: 'въпрос', vector: [0.1, 0.2] } }));
  assert.throws(() => loadFrozenVectors(path), FrozenCacheError);
});

test('loadFrozenVectors refuses a missing file rather than returning an empty Map', () => {
  // An empty Map would be indistinguishable from "no question is cached", which the
  // runner would then report as 0/20 missing keys — a confusing symptom for a
  // mistyped path.
  assert.throws(() => loadFrozenVectors(join(dir, 'does-not-exist.json')), FrozenCacheError);
});

// --- the miss is a hard failure --------------------------------------------

test('resolveFrozenPairs returns one vector per pair when every key is present', () => {
  const pairs = [
    { id: 'p6-01', question: 'въпрос едно' },
    { id: 'p6-02', question: 'въпрос две' },
  ];
  const cache = new Map(pairs.map((p, i) => [frozenKey(p.question), vec(i / 10)]));
  const resolved = resolveFrozenPairs(cache, pairs);
  assert.equal(resolved.size, 2);
  assert.equal(resolved.get('p6-01')[0], 0);
  assert.equal(resolved.get('p6-02')[0], 0.1);
});

test('resolveFrozenPairs throws and NAMES the missing ids — it never embeds live', () => {
  const pairs = [
    { id: 'p6-01', question: 'въпрос едно' },
    { id: 'p6-02', question: 'въпрос две' },
    { id: 'p6-03', question: 'въпрос три' },
  ];
  const cache = new Map([[frozenKey('въпрос едно'), vec(0.5)]]);
  assert.throws(
    () => resolveFrozenPairs(cache, pairs),
    (err) => {
      assert.ok(err instanceof FrozenCacheMissError);
      assert.match(err.message, /p6-02/);
      assert.match(err.message, /p6-03/);
      assert.doesNotMatch(err.message, /p6-01/);
      return true;
    },
  );
});

// --- the retrieval-path bypass ---------------------------------------------

test('searchChunks takes the frozen vector when it is given one, and embeds otherwise', () => {
  // STRUCTURAL, and deliberately so. Exercising the two branches for real needs a
  // live database and a live embeddings credential, so the property proved here is
  // the one that can be proved offline: there is exactly ONE place the vector can
  // come from, the frozen value is preferred, and the live call is the fallback
  // rather than an unconditional statement standing next to it.
  const source = readFileSync(new URL('../lib/rag/retrieve/index.ts', import.meta.url), 'utf8');
  const embedCalls = source.match(/await embedQuery\(/g) ?? [];
  assert.equal(embedCalls.length, 1, 'embedQuery must be called from exactly one place');
  assert.match(source, /const vector = opts\.queryVector \?\? \(await embedQuery\(opts\.query\)\);/);
  // The branch actually taken is logged, so a run's own output says which of the two
  // measurements it is. An unlogged bypass is how a "frozen" run stops being frozen
  // without anybody noticing.
  assert.match(source, /\[SEARCH\] vector/);
});

/**
 * Unit tests for the two PURE modules of lib/rag/embed/ — `composeEmbedText`
 * (D-05) and `planBatches` (D-08).
 *
 * These are the only pieces of the embedding path that can be tested without
 * spending money, and they are also the two most dangerous: a wrong composition
 * silently changes what every vector in the corpus represents, and a wrong batch
 * plan either hands OpenAI a request it rejects with a bare 400 or — far worse —
 * lets an oversized input be silently truncated at 8192 tokens. Neither failure
 * throws anywhere; a retrieval that reads as "the model is bad at Bulgarian" is
 * the only symptom.
 *
 * NOTHING here may import lib/rag/embed/index.ts, client.ts or query.ts: those
 * pull in `server-only`, which throws under plain Node.
 *
 * Run via `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { composeEmbedText } from '../lib/rag/embed/compose.ts';
import { planBatches } from '../lib/rag/embed/batch.ts';
import {
  EMBED_BATCH_MAX_INPUTS,
  EMBED_BATCH_MAX_TOKENS,
  EMBED_HEADING_SEPARATOR,
} from '../lib/rag/config.ts';
import { MESSAGES } from '../lib/rag/messages.ts';
import { countTokens } from '../lib/rag/text/tokens.ts';

// --- composeEmbedText (D-05) ------------------------------------------------

test('composeEmbedText prefixes the heading path with a blank line between', () => {
  assert.equal(
    composeEmbedText('Раздел I > Рекламации', 'срокът е 14 дни'),
    'Раздел I > Рекламации\n\nсрокът е 14 дни',
  );
  // The separator is the constant, not an inlined literal (D-12).
  assert.equal(EMBED_HEADING_SEPARATOR, '\n\n');
});

test('composeEmbedText returns the content untouched when there is no heading', () => {
  // TXT and MD documents carry no heading path at all.
  assert.equal(composeEmbedText(null, 'plain text'), 'plain text');
});

test('composeEmbedText treats a whitespace-only heading as no heading', () => {
  assert.equal(composeEmbedText('   ', 'plain text'), 'plain text');
  assert.equal(composeEmbedText('\n\t ', 'plain text'), 'plain text');
});

test('composeEmbedText never rewrites the content (D-06)', () => {
  // Phase 4 quotes chunks.content verbatim in citations. Whatever the heading is,
  // the composed string must END with the content exactly as it came in.
  const content = '  Цената е 1250.50 лв. без ДДС.  ';
  for (const heading of [null, '', '   ', 'Раздел II', 'A > B > C']) {
    const out = composeEmbedText(heading, content);
    assert.ok(out.endsWith(content), `content mutated for heading ${JSON.stringify(heading)}`);
  }
});

// --- planBatches (D-08) -----------------------------------------------------

test('planBatches returns INDICES, not strings, and one batch when everything fits', () => {
  assert.deepEqual(planBatches(['a', 'b', 'c']), [[0, 1, 2]]);
});

test('planBatches returns [] for an empty input', () => {
  assert.deepEqual(planBatches([]), []);
});

test('planBatches splits at EMBED_BATCH_MAX_INPUTS', () => {
  const texts = Array.from({ length: EMBED_BATCH_MAX_INPUTS + 1 }, (_, i) => `chunk ${i}`);
  const batches = planBatches(texts);
  assert.equal(batches.length, 2);
  assert.equal(batches[0].length, EMBED_BATCH_MAX_INPUTS);
  assert.equal(batches[1].length, 1);
  // Every index appears exactly once, in order — a dropped or duplicated index is
  // how a chunk ends up carrying someone else's vector.
  assert.deepEqual(
    batches.flat(),
    texts.map((_, i) => i),
  );
});

test('planBatches keeps every batch under EMBED_BATCH_MAX_TOKENS', () => {
  // ~2000 cl100k tokens each; 60 of them is ~120k, over the 100k budget.
  const texts = Array.from({ length: 60 }, () => 'word '.repeat(2000));
  const batches = planBatches(texts);
  assert.ok(batches.length >= 2, `expected the token budget to force a split, got ${batches.length}`);
  for (const batch of batches) {
    const tokens = batch.reduce((sum, i) => sum + countTokens(texts[i]), 0);
    assert.ok(
      tokens <= EMBED_BATCH_MAX_TOKENS,
      `batch of ${batch.length} inputs summed ${tokens} tokens, over ${EMBED_BATCH_MAX_TOKENS}`,
    );
  }
  assert.deepEqual(
    batches.flat(),
    texts.map((_, i) => i),
  );
});

test('planBatches throws EMBEDDING rather than let the API truncate an oversized input', () => {
  // ~9000 tokens: over the 8000 assertion and over the API's own 8192 hard cap.
  const texts = ['fine', 'word '.repeat(9000), 'also fine'];
  assert.throws(
    () => planBatches(texts),
    (err) => err.code === 'EMBEDDING' && err.message === MESSAGES.embeddingChunkTooLarge,
  );
});

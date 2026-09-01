/**
 * LEX-01 — unit tests for lib/rag/text/lexical.ts, the single producer of both lexical
 * streams. Offline, no database, no network.
 *
 * WHY THE INFLECTION TABLE IS THE LOAD-BEARING TEST. The characteristic failure of the
 * whole lexical arm is silence. If the indexed lexemes and the query terms are normalised
 * differently, `@@` is false for every row, the arm contributes nothing, and the fused
 * ranking comes back byte-identical to pure vector search — which reads exactly like
 * "hybrid did not help" rather than like a bug. There is no dictionary on the server to
 * catch it (probe P2) and no Bulgarian stemmer to fall back on, so this table is the only
 * thing pinning the morphology down.
 *
 * WHY THE MINIMUM-LENGTH TEST IS ITS OWN NAMED CASE. The SQL side builds its query with
 * `array_to_string(p_terms, ' or ')` handed to `websearch_to_tsquery`. That construction
 * is safe precisely because no produced term can ever be the two-letter English word that
 * `websearch_to_tsquery` reads as an operator — and the only thing making that true is
 * that this function drops every token shorter than three characters. The guarantee lives
 * here or nowhere.
 *
 * Run via `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import {
  LEXICAL_NORMALIZER_VERSION,
  lexicalContent,
  lexicalSplit,
  lexicalTerms,
  normalizeForLexical,
} from '../lib/rag/text/lexical.ts';
import {
  STOPWORDS_BG,
  STOPWORDS_BG_SHA256,
  STOPWORDS_LEXICAL,
} from '../lib/rag/text/stopwords-bg.ts';
import { LEXICAL_TRUNCATION_N } from '../lib/rag/config.ts';

/**
 * The committed inflection table. Every form of a group must reduce to one token.
 * Group 2 carries a velar alternation (`данък` -> `данъци`, not `данъки`) that truncation
 * can only absorb below the point where the stem itself changes — which is a fact about
 * Bulgarian morphology, measured below rather than asserted here.
 */
const INFLECTION_GROUPS = [
  ['договор', 'договорът', 'договора', 'договори', 'договорите'],
  ['данък', 'данъка', 'данъци', 'данъците'],
  ['фактура', 'фактурата', 'фактури', 'фактурите'],
  ['плащане', 'плащания', 'плащанията'],
];

/** The distinct tokens a group reduces to at truncation length `n`. */
function reduce(group, n) {
  return new Set(
    group.map((form) => {
      const tokens = normalizeForLexical(form, n);
      assert.equal(
        tokens.length,
        1,
        `"${form}" must produce exactly one token at N=${n}, got ${JSON.stringify(tokens)}`,
      );
      return tokens[0];
    }),
  );
}

// --- the inflection table ----------------------------------------------------

test('every form of every inflection group collapses to ONE token at N = 4', () => {
  for (const group of INFLECTION_GROUPS) {
    const distinct = reduce(group, 4);
    assert.equal(
      distinct.size,
      1,
      `${group[0]}: expected one token, got ${JSON.stringify([...distinct])}`,
    );
  }
});

test('at the shipped N three of the four groups collapse, and the fourth splits THREE ways', () => {
  // THE SHIPPED VALUE MOVED 5 -> 6 IN PLAN 05-09, AND THIS TEST MOVED WITH IT RATHER THAN
  // BEING RELAXED. LEX-06's declared rule is that the truncation length is chosen by an MRR
  // sweep over the frozen 40, and that sweep chose 6 (MRR 0.1495 against 0.1113 at 5 and
  // 0.1114 at 4, recall@10 identical at all three). The inflection table below is the
  // measurement that DISAGREES with that choice, and it is asserted rather than deleted:
  // on morphology, 6 is the worst of the three values. Both stand. See
  // `05-LEXICAL-ARM.md` and LEXICAL_TRUNCATION_N's own docblock.
  assert.equal(LEXICAL_TRUNCATION_N, 6, 'this test describes the shipped value');

  assert.deepEqual([...reduce(INFLECTION_GROUPS[0], LEXICAL_TRUNCATION_N)], ['догово']);
  assert.deepEqual([...reduce(INFLECTION_GROUPS[2], LEXICAL_TRUNCATION_N)], ['фактур']);
  assert.deepEqual([...reduce(INFLECTION_GROUPS[3], LEXICAL_TRUNCATION_N)], ['плащан']);

  // PINNED, NOT TOLERATED. `данъци` / `данъците` carry ц where `данък` / `данъка` carry к,
  // so no prefix of length 5 unifies them — and at 6 the definite singular `данъка` splits
  // off as well, so the group goes from a two-way split to a three-way one. Asserted here so
  // the day it changes is a day somebody decided it.
  assert.deepEqual(
    [...reduce(INFLECTION_GROUPS[1], LEXICAL_TRUNCATION_N)].sort(),
    ['данък', 'данъка', 'данъци'].sort(),
  );
});

test('N = 6 is strictly worse than N = 5 on the committed table, and N = 4 is the only value that collapses all four', () => {
  const collapsed = (n) => INFLECTION_GROUPS.filter((g) => reduce(g, n).size === 1).length;
  assert.equal(collapsed(4), 4);
  assert.equal(collapsed(5), 3);
  assert.equal(collapsed(6), 3);
  // At 6 the surviving split is three-way, not two-way — the table degrades, it does not
  // merely fail to improve. This is the assertion the shipped value now sits ON THE WRONG
  // SIDE OF, deliberately: retrieval MRR and morphology point in opposite directions here,
  // and 05-09 followed the rule it declared before seeing either number.
  assert.equal(reduce(INFLECTION_GROUPS[1], 6).size, 3);
});

// --- stop words --------------------------------------------------------------

// THE TESTS BELOW PASS AN EXPLICIT N, AND THAT IS DELIBERATE. Their subject is stop-word
// removal, lowercasing and NFC — not truncation — but they can only state an expectation by
// spelling a truncated token. Written against the DEFAULT they would break every time the
// shipped constant moves, for reasons that have nothing to do with what they assert, and a
// test that cries wolf on an unrelated change is a test people learn to edit rather than
// read. `PINNED_N` is a stated length, not the shipped one; the default path is covered by
// its own case at the end of this block, which needs no literal at all.
const PINNED_N = 5;

test('stop words are removed', () => {
  const tokens = normalizeForLexical('договорът е за възлагане на обществена поръчка', PINNED_N);
  for (const dropped of ['на', 'е', 'за']) {
    assert.ok(
      !tokens.some((t) => dropped.startsWith(t) || t === dropped),
      `a token derived from "${dropped}" survived: ${JSON.stringify(tokens)}`,
    );
  }
  assert.ok(tokens.includes('догов'), JSON.stringify(tokens));
});

test('a stop word of three or more characters is removed BEFORE truncation, not after', () => {
  // `като` and `този` are 4 characters. Truncating first would leave `като` and `този`
  // as tokens, because a truncated prefix of a stop word is not a member of the set.
  const tokens = normalizeForLexical('като този договор', PINNED_N);
  assert.deepEqual(tokens, ['догов']);
});

test('English stop words are removed too, because the corpus is mixed', () => {
  const tokens = normalizeForLexical('the terms of the agreement and the payment', PINNED_N);
  assert.ok(!tokens.includes('the'), JSON.stringify(tokens));
  assert.ok(!tokens.includes('and'), JSON.stringify(tokens));
  assert.deepEqual(tokens, ['terms', 'agree', 'payme']);
});

test('the default truncation length IS the shipped constant, not a coincidence', () => {
  // The one case that covers the default path, and it needs no literal: whatever
  // LEXICAL_TRUNCATION_N is, calling without `n` must be the same call as passing it.
  // Without this, pinning the cases above to an explicit N would leave the default
  // uncovered — which is the hole that makes "pin it to a stated value" a weakening
  // rather than a clarification.
  const samples = [
    'Договорът за възлагане на обществена поръчка се сключва в писмена форма.',
    'The Contractor shall issue an invoice within 14 days of delivery.',
  ];
  for (const s of samples) {
    assert.deepEqual(normalizeForLexical(s), normalizeForLexical(s, LEXICAL_TRUNCATION_N), s);
  }
  assert.equal(lexicalContent(samples[0]), lexicalContent(samples[0], LEXICAL_TRUNCATION_N));
});

// --- the minimum-length guarantee -------------------------------------------

test('no returned token is shorter than three characters, at any N in the declared sweep', () => {
  const samples = [
    'Договорът, за възлагане на обществена поръчка!',
    'ДДС е 20 % от 1250.50 лв. без т.н.',
    'A B C do it or not — 1, 2, 3.',
    'чл. 5, ал. 2, т. 3 от ЗОП',
    'Retention Period of Records',
  ];
  for (const n of [4, 5, 6]) {
    for (const s of samples) {
      for (const token of normalizeForLexical(s, n)) {
        assert.ok(token.length >= 3, `"${token}" from "${s}" at N=${n} is shorter than three`);
      }
    }
  }
});

test('a truncation length below the minimum term length is rejected rather than silently applied', () => {
  assert.throws(() => normalizeForLexical('договорите', 2), RangeError);
});

// --- tokenisation shape ------------------------------------------------------

test('punctuation, quotes and digit separators never appear inside a token', () => {
  const tokens = normalizeForLexical('„Договорът“ — чл. 5, ал. 2; цена: 1250.50 лв. (без ДДС)');
  for (const token of tokens) {
    assert.match(token, /^[\p{L}\p{N}]+$/u, `token "${token}" carries punctuation`);
  }
});

test('an empty or whitespace-only input returns an empty array, never [""]', () => {
  assert.deepEqual(normalizeForLexical(''), []);
  assert.deepEqual(normalizeForLexical('   \n\t  '), []);
  assert.deepEqual(normalizeForLexical('—  ,  ;  «»'), []);
  assert.equal(lexicalContent(''), '');
});

test('Latin text still produces lowercase truncated tokens', () => {
  assert.deepEqual(normalizeForLexical('Retention Period of Records', PINNED_N), [
    'reten',
    'perio',
    'recor',
  ]);
});

test('the function is idempotent on its own output', () => {
  const samples = [
    'Договорът за възлагане на обществена поръчка се сключва в писмена форма.',
    'The Contractor shall issue an invoice within 14 days of delivery.',
    '„Данъците“ и фактурите по чл. 5, ал. 2 — плащанията се извършват месечно.',
  ];
  for (const s of samples) {
    const once = normalizeForLexical(s);
    assert.deepEqual(normalizeForLexical(once.join(' ')), once, s);
  }
});

test('NFC composition happens before anything else', () => {
  // `й` is `и` plus a combining breve, and the breve is a mark — neither a letter nor a
  // digit — so an un-composed input would SPLIT INSIDE THE WORD rather than merely spell
  // it differently. Without step 1, `дейност` normalises to ['деи', 'ност'].
  const decomposed = 'дейност'.normalize('NFD');
  assert.notEqual(decomposed, 'дейност');
  assert.deepEqual(normalizeForLexical(decomposed), normalizeForLexical('дейност'));
  assert.deepEqual(normalizeForLexical('дейност', PINNED_N), ['дейно']);
});

// --- the one-implementation guarantee ---------------------------------------

test('lexicalContent is exactly the space-joined form of normalizeForLexical', () => {
  const s = 'Договорът, за възлагане на обществена поръчка, и фактурите към него.';
  assert.equal(lexicalContent(s), normalizeForLexical(s).join(' '));
  assert.equal(lexicalContent(s, 4), normalizeForLexical(s, 4).join(' '));
});

test('lexicalTerms is the query-side name for the same function, not a second one', () => {
  const s = 'Какъв е срокът на договора и данъците по фактурите?';
  assert.deepEqual(lexicalTerms(s), normalizeForLexical(s));
  assert.deepEqual(lexicalTerms(s, 6), normalizeForLexical(s, 6));
});

test('lexicalSplit applies only NFC, lowercasing and splitting — no filtering, no truncation', () => {
  const tokens = lexicalSplit('Договорът и ДДС — 1250.50 лв.');
  assert.deepEqual(tokens, ['договорът', 'и', 'ддс', '1250', '50', 'лв']);
});

test('LEXICAL_NORMALIZER_VERSION is an integer that enters the config stamp', () => {
  assert.equal(Number.isInteger(LEXICAL_NORMALIZER_VERSION), true);
  assert.ok(LEXICAL_NORMALIZER_VERSION >= 1);
});

// --- the committed stop-list hash -------------------------------------------

test('STOPWORDS_BG_SHA256 matches the union it claims to describe', () => {
  const recomputed = createHash('sha256')
    .update([...STOPWORDS_LEXICAL].sort().join('\n'))
    .digest('hex');
  assert.equal(
    STOPWORDS_BG_SHA256,
    recomputed,
    'the committed hash is stale — re-run `npm run lexical:stopwords`',
  );
  assert.ok(STOPWORDS_LEXICAL.size >= 150, `union too small: ${STOPWORDS_LEXICAL.size}`);
  for (const required of ['и', 'на', 'в', 'за', 'от', 'с', 'да', 'се', 'че']) {
    assert.ok(STOPWORDS_BG.has(required), `missing stop word ${required}`);
  }
});

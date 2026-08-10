/**
 * Unit tests for lib/rag/text/{dewrap,sentences,tokens}.ts — the splitting primitives.
 *
 * The Bulgarian and English samples are the exact strings 02-RESEARCH.md measured
 * `Intl.Segmenter` failing on: bare Segmenter produced 9 fragments for the Bulgarian
 * one ("в гр. " | "София, ул. " | ...) and split the English one at "excl. " and
 * "Prof. ". The merge pass in sentences.ts IS the abbreviation handling, so these
 * tests are the only thing standing between the pipeline and CHUNK-03 failing
 * invisibly (chunks that end mid-sentence read fine and retrieve badly).
 *
 * Run via `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { dewrapLines, dewrapText } from '../lib/rag/text/dewrap.ts';
import { splitSentences } from '../lib/rag/text/sentences.ts';
import { countTokens, encodeTokens, decodeTokens } from '../lib/rag/text/tokens.ts';

const BG_SENTENCES =
  'Договорът е сключен на 12 март 2024 г. в гр. София, ул. Витоша 15. ' +
  'Цената е 1250.50 лв. без ДДС. ' +
  'Срокът за връщане е 14 дни, т.е. до 26 март. ' +
  'Проф. Иванов и доц. Петров подписаха документа.';

const EN_SENTENCES =
  'The price is 1250.50 EUR excl. VAT. Prof. Ivanov and Dr. Petrov signed it.';

// --- dewrapLines / dewrapText ----------------------------------------------

test('dewrapLines rejoins wrapped visual lines and breaks on a list marker', () => {
  const paragraphs = dewrapLines([
    'Договорът е сключен на 12 март',
    '2024 г. в гр. София, ул.',
    'Витоша 15.',
    '',
    'Чл. 2. Цената е 1250.50 лв.',
  ]);

  assert.equal(paragraphs.length, 2, `expected 2 paragraphs, got ${JSON.stringify(paragraphs)}`);
  assert.equal(
    paragraphs[0],
    'Договорът е сключен на 12 март 2024 г. в гр. София, ул. Витоша 15.',
    'the three wrapped lines must rejoin with single spaces — a break after "ул." is the ' +
      'abbreviation failure this whole phase exists to prevent',
  );
  assert.equal(paragraphs[1], 'Чл. 2. Цената е 1250.50 лв.');
});

test('dewrapLines de-hyphenates a word broken across a line break', () => {
  assert.deepEqual(dewrapLines(['дого-', 'ворът']), ['договорът']);
});

test('dewrapLines starts a new paragraph at every numbered list item', () => {
  const paragraphs = dewrapLines([
    'Условия за връщане',
    '1. Стоката се връща в 14 дни',
    '2. Опаковката трябва да е цяла',
  ]);
  assert.equal(paragraphs.length, 3, `expected 3 paragraphs, got ${JSON.stringify(paragraphs)}`);
});

test('dewrapText collapses a PDF page (one \\n per visual line, zero \\n\\n) into fewer paragraphs', () => {
  const page = [
    'ОБЩИ УСЛОВИЯ',
    'Настоящите общи условия уреждат отношенията между',
    'дружеството и неговите клиенти при продажба на',
    'стоки чрез електронния магазин.',
    'Клиентът има право да върне закупената стока в',
    'срок от четиринадесет дни от датата на получаване,',
    'без да дължи обезщетение или неустойка.',
  ].join('\n');

  assert.ok(!page.includes('\n\n'), 'sanity: real PDF page text contains no blank lines');
  const paragraphs = dewrapText(page);
  assert.ok(
    paragraphs.length < page.split('\n').length,
    `expected fewer paragraphs than the 7 visual lines, got ${paragraphs.length}`,
  );
  assert.ok(
    paragraphs.some((p) => p.includes('уреждат отношенията между дружеството')),
    `a wrapped line must rejoin across the break, got ${JSON.stringify(paragraphs)}`,
  );
});

// --- splitSentences ---------------------------------------------------------

test('splitSentences does not split Bulgarian at гр. / ул. / т.е. / Проф. / доц.', () => {
  const sentences = splitSentences(BG_SENTENCES);
  assert.equal(sentences.length, 4, `expected 4 sentences, got ${JSON.stringify(sentences)}`);
  for (const s of sentences) {
    for (const abbr of ['гр.', 'ул.', 'т.е.', 'Проф.', 'доц.', 'г.', 'лв.']) {
      assert.ok(
        !s.endsWith(abbr),
        `sentence must not end at the abbreviation "${abbr}": ${JSON.stringify(s)}`,
      );
    }
  }
});

test('splitSentences does not split English at excl. / Prof. / Dr.', () => {
  const sentences = splitSentences(EN_SENTENCES);
  assert.equal(sentences.length, 2, `expected 2 sentences, got ${JSON.stringify(sentences)}`);
  for (const s of sentences) {
    for (const abbr of ['excl.', 'Prof.', 'Dr.']) {
      assert.ok(
        !s.endsWith(abbr),
        `sentence must not end at the abbreviation "${abbr}": ${JSON.stringify(s)}`,
      );
    }
  }
});

test('splitSentences never terminates on a single-letter initial', () => {
  assert.deepEqual(splitSentences('Г. Иванов пристигна.'), ['Г. Иванов пристигна.']);
});

// --- tokens -----------------------------------------------------------------

test('countTokens proves the Bulgarian/English divergence that forbids a character estimate', () => {
  // Comparable character lengths, deliberately: the point is that equal characters
  // are NOT equal tokens. Measured in research: BG 2.13 chars/token, EN 4.53.
  const bg =
    'Договорът за доставка на стоки се сключва между възложителя и изпълнителя за срок ' +
    'от дванадесет месеца, като цената се заплаща в лева по банков път до тридесет дни ' +
    'след издаване на фактурата.';
  const en =
    'The supply contract is concluded between the contracting authority and the ' +
    'contractor for a term of twelve months, with the price payable in euro by bank ' +
    'transfer within thirty days of invoicing.';

  assert.ok(
    Math.abs(bg.length - en.length) < 30,
    `samples must be of comparable length: bg=${bg.length} en=${en.length}`,
  );

  const bgTokens = countTokens(bg);
  const enTokens = countTokens(en);

  assert.ok(
    bgTokens >= 1.7 * enTokens,
    `Bulgarian must tokenise far denser: bg=${bgTokens} en=${enTokens}`,
  );
  assert.ok(bg.length / bgTokens < 3.0, `bg chars/token was ${bg.length / bgTokens}, expected ~2.1`);
  assert.ok(en.length / enTokens > 3.5, `en chars/token was ${en.length / enTokens}, expected ~4.5`);
});

test('encodeTokens / decodeTokens round-trip a mixed Bulgarian and English string', () => {
  const text = 'Използваме HNSW индекс и text-embedding-3-small за търсене. Chunk 42/75.';
  const tokens = encodeTokens(text);
  assert.ok(Array.isArray(tokens) && tokens.length > 0);
  assert.equal(decodeTokens(tokens), text);
  assert.equal(tokens.length, countTokens(text));
});

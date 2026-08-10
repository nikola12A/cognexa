/**
 * Unit tests for the extraction integrity gates — lib/rag/text/{normalize,integrity,language}.ts
 *
 * These reproduce the measurements recorded in 02-RESEARCH.md § "Mojibake detection":
 * clean Bulgarian, clean English and accented French all score 0.000 on the bigram
 * test, while real UTF-8-read-as-cp1252 scores 0.370 and cp1251-read-as-UTF-8 scores
 * 0.632 on the replacement test. Both gates are required; neither catches the other's case.
 *
 * Run via `npm test`, which loads ./tests/ts-resolve.mjs so the extensionless
 * `../config` imports inside the source resolve the way the bundler resolves them.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeExtractedText } from '../lib/rag/text/normalize.ts';
import { mojibakeReport, checkExtractionIntegrity } from '../lib/rag/text/integrity.ts';
import { detectLanguage } from '../lib/rag/text/language.ts';
import { MESSAGES } from '../lib/rag/messages.ts';
import {
  MIN_CHARS_PER_PAGE,
  MIN_DOCUMENT_CHARS,
  MOJIBAKE_CYRILLIC_MAX_RATIO,
  MOJIBAKE_REPLACEMENT_MAX_RATIO,
} from '../lib/rag/config.ts';

const CLEAN_BG = 'Договорът е сключен на 12 март 2024 г. в гр. София.';
const CLEAN_EN = 'The contract was signed on 12 March 2024 in Sofia, Bulgaria.';
const ACCENTED_LATIN = 'Château, déjà vu, Grüße aus München, naïve café, œuvre, Åsa.';

/** UTF-8 bytes of Bulgarian text read back as windows-1252 — the classic corruption. */
const MOJIBAKE = new TextDecoder('windows-1252').decode(new TextEncoder().encode(CLEAN_BG));
/** cp1251 bytes ("Договор") decoded as non-fatal UTF-8 — a string of U+FFFD. */
const REPLACEMENT_SAMPLE = new TextDecoder('utf-8').decode(
  new Uint8Array([0xc4, 0xee, 0xe3, 0xee, 0xe2, 0xee, 0xf0]),
);

/** Repeats `unit` until the result is at least `minChars` characters long. */
function grow(unit, minChars) {
  let out = unit;
  while (out.length < minChars) out += ' ' + unit;
  return out;
}

// --- normalizeExtractedText -------------------------------------------------

test('normalizeExtractedText strips soft hyphens, zero-width chars and CRLF, and NFC-normalises', () => {
  // Every invisible character is written as an escape on purpose: a literal soft hyphen
  // or ZWSP is indistinguishable from nothing in an editor and does not survive a
  // copy-paste intact, which would silently turn this into a test of nothing.
  const input =
    'Дого\u00ADворът\u200B\tе  сключен\r\n' +
    'на „12 март“ и ‘\u0438\u0306’.\r\n\r\n\r\nКрай.';
  const out = normalizeExtractedText(input);

  assert.equal(out, out.normalize('NFC'), 'output must be NFC');
  assert.ok(out.includes('\u0439'), 'и + U+0306 must compose to the precomposed й (U+0439)');
  assert.ok(!out.includes('\u00AD'), 'soft hyphen must be removed');
  assert.ok(!/[\u200B-\u200D\u2060\uFEFF]/.test(out), 'zero-width chars must be removed');
  assert.ok(!out.includes('\r'), 'CRLF must become LF');
  assert.ok(!out.includes('\t'), 'tabs must collapse into spaces');
  assert.ok(!/ {2,}/.test(out), 'runs of spaces must collapse');
  assert.ok(!/[‘’‛“”‟]/.test(out), 'curly quotes must be straightened');
  assert.ok(out.includes('"12 март"'), `curly double quotes -> ", got: ${out}`);
  assert.ok(out.includes("'\u0439'"), `curly single quotes -> ', got: ${out}`);
  assert.ok(!/\n{3,}/.test(out), 'runs of 3+ newlines must collapse to a blank line');
  assert.ok(out.includes('Договорът'), 'the soft-hyphenated word must read as one word');
});

// --- mojibakeReport ---------------------------------------------------------

test('mojibakeReport scores clean Bulgarian at 0.000 on both gates', () => {
  const r = mojibakeReport(CLEAN_BG);
  assert.equal(r.cyrillicMojibakeRatio, 0);
  assert.equal(r.replacementRatio, 0);
});

test('mojibakeReport scores clean English at 0.000 on both gates', () => {
  const r = mojibakeReport(CLEAN_EN);
  assert.equal(r.cyrillicMojibakeRatio, 0);
  assert.equal(r.replacementRatio, 0);
});

test('mojibakeReport does NOT false-positive on accented Latin (the naive Latin-1 ratio scores 0.118)', () => {
  const r = mojibakeReport(ACCENTED_LATIN);
  assert.equal(r.cyrillicMojibakeRatio, 0);
  assert.equal(r.replacementRatio, 0);
  assert.ok(
    r.cyrillicMojibakeRatio <= MOJIBAKE_CYRILLIC_MAX_RATIO,
    'accented Latin must stay under the configured threshold',
  );
});

test('mojibakeReport scores real UTF-8-read-as-cp1252 above 0.3', () => {
  const r = mojibakeReport(MOJIBAKE);
  assert.ok(r.cyrillicMojibakeRatio > 0.3, `expected > 0.3, got ${r.cyrillicMojibakeRatio}`);
  assert.ok(r.cyrillicMojibakeRatio > MOJIBAKE_CYRILLIC_MAX_RATIO);
  assert.equal(r.replacementRatio, 0, 'the classic corruption produces NO replacement chars');
});

test('mojibakeReport scores cp1251-read-as-UTF-8 above 0.5 on the replacement gate', () => {
  const r = mojibakeReport(REPLACEMENT_SAMPLE);
  assert.ok(r.replacementRatio > 0.5, `expected > 0.5, got ${r.replacementRatio}`);
  assert.ok(r.replacementRatio > MOJIBAKE_REPLACEMENT_MAX_RATIO);
});

// --- checkExtractionIntegrity ----------------------------------------------

test('checkExtractionIntegrity: a 3-page document with 10 characters is no_text, not too_short', () => {
  const verdict = checkExtractionIntegrity({ text: '1234567890', pageCount: 3 });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.reason, 'no_text');
  assert.equal(verdict.message, MESSAGES.noTextLayer);
  assert.match(verdict.message, /сканиран/, 'the D-13 message must name the scanned-PDF cause');
  assert.ok(10 / 3 < MIN_CHARS_PER_PAGE, 'sanity: the sample is under the configured gate');
});

test('checkExtractionIntegrity: a pageless document with 10 characters is too_short', () => {
  const verdict = checkExtractionIntegrity({ text: '1234567890', pageCount: null });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.reason, 'too_short');
  assert.equal(verdict.message, MESSAGES.emptyDocument);
  assert.ok(10 < MIN_DOCUMENT_CHARS, 'sanity: the sample is under the configured gate');
});

test('checkExtractionIntegrity: a long mojibake document is rejected as mojibake', () => {
  const text = grow(MOJIBAKE, 2000);
  const verdict = checkExtractionIntegrity({ text, pageCount: 2 });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.reason, 'mojibake');
  assert.equal(verdict.message, MESSAGES.mojibake);
  assert.match(verdict.detail, /cyrillic=/, 'detail must carry the measured ratios for the log');
});

test('checkExtractionIntegrity: a long clean Bulgarian document passes', () => {
  const verdict = checkExtractionIntegrity({ text: grow(CLEAN_BG, 2000), pageCount: 2 });
  assert.deepEqual(verdict, { ok: true });
});

// --- detectLanguage ---------------------------------------------------------

test('detectLanguage labels clean Bulgarian bg and clean English en', () => {
  assert.equal(detectLanguage(CLEAN_BG), 'bg');
  assert.equal(detectLanguage(CLEAN_EN), 'en');
});

test('detectLanguage still labels Bulgarian containing Latin technical terms as bg', () => {
  const mixed =
    'Използваме HNSW индекс върху pgvector и модела text-embedding-3-small за ' +
    'търсене по сходство в базата от документи на компанията.';
  assert.equal(detectLanguage(mixed), 'bg');
});

test('detectLanguage returns null when there are no letters at all', () => {
  assert.equal(detectLanguage('123 456 !!!'), null);
});

/**
 * Adapter tests for lib/rag/extract/* against REAL documents.
 *
 * The two failure modes this phase exists to kill — a PDF that yields nothing and
 * text that decodes to garbage — are both invisible without assertions on real
 * bytes. Synthetic input cannot reproduce either: a hand-written PDF has no font
 * metrics and a hand-written string is already UTF-8.
 *
 * The three PDFs are public Bulgarian documents downloaded by
 * `npm run fixtures` (they are gitignored, not committed). The DOCX is generated
 * deterministically by scripts/make-docx-fixture.mjs and IS committed.
 *
 * Run via `npm test` or `npm run test:extract`. Run `npm run fixtures` first.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { extractText, getDocumentProxy } from 'unpdf';

import { extractDocument, extractDocx, extractPdf, extractPlainText } from '../lib/rag/extract/index.ts';
import { RagError } from '../lib/rag/errors.ts';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixture = (name) => path.join(FIXTURES, name);

const PRILOJENIE = fixture('prilojenie-6.pdf');
const EXPORTED2 = fixture('exported2.pdf');
const GD_IZVURSHENA = fixture('gd-izvurshena.pdf');
const HEADINGS_DOCX = fixture('headings-bg.docx');

const MISSING_FIXTURES = 'run `npm run fixtures` first';
const needs = (...files) => (files.every(existsSync) ? false : MISSING_FIXTURES);

// Written as an escape on purpose: a literal U+FFFD is indistinguishable from a
// legitimate character in an editor, and an edit that silently deleted it would
// make every assertion below pass vacuously.
const REPLACEMENT_CHAR = '\uFFFD';

const bytesOf = (file) => new Uint8Array(readFileSync(file));
const allText = (doc) => doc.pages.flatMap((page) => page.blocks.map((block) => block.text)).join('\n');

// --- PDF (EXT-05, EXT-06) ---------------------------------------------------

test('extractPdf keeps real page boundaries and 1-based page numbers', { skip: needs(PRILOJENIE) }, async () => {
  const doc = await extractPdf(bytesOf(PRILOJENIE));

  // mergePages:false is the only reason this can be 15 rather than 1 (EXT-05/D-21).
  assert.equal(doc.pageCount, 15);
  assert.equal(doc.pages.length, 15);
  assert.equal(doc.pages[7].pageNumber, 8, 'page numbers must be 1-based, not 0-based');
  assert.ok(
    doc.charCount > 35000 && doc.charCount < 50000,
    `expected 35000..50000 chars, got ${doc.charCount}`,
  );
});

test('extractPdf preserves Bulgarian Cyrillic with no replacement characters', { skip: needs(PRILOJENIE) }, async () => {
  const doc = await extractPdf(bytesOf(PRILOJENIE));
  const text = allText(doc);

  assert.equal(text.includes(REPLACEMENT_CHAR), false, 'U+FFFD in extracted text means the encoding was lost');
  // The actual proof that Cyrillic survived — not just "no replacement chars".
  assert.ok(text.includes('договор'), 'expected the word "договор" somewhere in a 15-page contract');
  assert.ok(text.includes('Чл.'), 'expected the article marker "Чл." in a Bulgarian contract');
});

test('extractPdf yields zero U+FFFD on all three real PDFs', { skip: needs(PRILOJENIE, EXPORTED2, GD_IZVURSHENA) }, async () => {
  for (const file of [PRILOJENIE, EXPORTED2, GD_IZVURSHENA]) {
    const doc = await extractPdf(bytesOf(file));
    assert.equal(
      allText(doc).includes(REPLACEMENT_CHAR),
      false,
      `${path.basename(file)} produced U+FFFD`,
    );
    assert.ok(doc.charCount > 0, `${path.basename(file)} produced no text at all`);
  }
});

test('extractPdf de-wraps: every non-empty page has a block longer than its longest visual line', { skip: needs(PRILOJENIE) }, async () => {
  // Independent measurement of the RAW visual lines, straight from unpdf. Note the
  // two SEPARATE reads: pdf.js transfers the ArrayBuffer to its worker port and
  // detaches the caller's view, so a single Uint8Array cannot be parsed twice.
  // (extractPdf copies internally for exactly this reason; this call does not.)
  const pdf = await getDocumentProxy(bytesOf(PRILOJENIE));
  let rawPages;
  try {
    rawPages = (await extractText(pdf, { mergePages: false })).text;
  } finally {
    await pdf.loadingTask.destroy();
  }

  const doc = await extractPdf(bytesOf(PRILOJENIE));

  for (const page of doc.pages) {
    if (page.blocks.length === 0) continue;
    const rawLines = rawPages[page.pageNumber - 1].split('\n').map((line) => line.trim());
    const longestLine = Math.max(...rawLines.map((line) => line.length));
    const longestBlock = Math.max(...page.blocks.map((block) => block.text.length));
    assert.ok(
      longestBlock > longestLine,
      `page ${page.pageNumber}: longest block ${longestBlock} <= longest raw line ${longestLine} — de-wrapping did not run`,
    );
  }
});

// --- DOCX (D-19 / D-20 / D-25) ----------------------------------------------

test('extractDocx turns Word Heading styles into a two-level headingPath', { skip: needs(HEADINGS_DOCX) }, async () => {
  const doc = await extractDocx(bytesOf(HEADINGS_DOCX));
  const blocks = doc.pages.flatMap((page) => page.blocks);

  assert.ok(blocks.some((block) => block.isHeading), 'no heading block was produced');
  const twoLevel = blocks.filter((block) => !block.isHeading && block.headingPath?.includes(' > '));
  assert.ok(
    twoLevel.length > 0,
    `expected a body block under H1 > H2, got ${JSON.stringify(blocks.map((b) => [b.isHeading, b.headingPath]))}`,
  );

  // D-20: .docx has no page concept. No synthetic numbering, ever.
  assert.equal(doc.pageCount, null);
  assert.equal(doc.pages[0].pageNumber, null);

  const text = blocks.map((block) => block.text).join('\n');
  assert.equal(text.includes(REPLACEMENT_CHAR), false);
  // convertToMarkdown would have produced `14\-дневен` and `1250\.50 лв\.` here.
  assert.ok(text.includes('14-дневен'), 'a backslash escape leaked into the text');
  assert.ok(text.includes('1250.50 лв.'), 'a backslash escape leaked into the text');
});

// --- TXT / Markdown (EXT-03) ------------------------------------------------

test('extractPlainText decodes a cp1251 Bulgarian .txt instead of failing it', () => {
  // 'Договорът е сключен.' encoded in windows-1251 — invalid UTF-8, which is what
  // makes the strict-then-fallback decoder in text.ts necessary.
  const cp1251 = Uint8Array.from([
    0xc4, 0xee, 0xe3, 0xee, 0xe2, 0xee, 0xf0, 0xfa, 0xf2, 0x20, 0xe5, 0x20, 0xf1, 0xea, 0xeb, 0xfe,
    0xf7, 0xe5, 0xed, 0x2e,
  ]);

  const doc = extractPlainText(cp1251, 'text/plain');
  const text = allText(doc);

  assert.ok(text.includes('Договорът'), `expected readable Cyrillic, got ${JSON.stringify(text)}`);
  assert.equal(text.includes(REPLACEMENT_CHAR), false);
  assert.equal(doc.pageCount, null);
  assert.equal(doc.pages[0].pageNumber, null);
});

test('extractPlainText maps Markdown # levels onto headingPath', () => {
  const md = new TextEncoder().encode('# Раздел 1\n\n## Условия\n\nТекст на параграфа.');
  const doc = extractPlainText(md, 'text/markdown');
  const blocks = doc.pages[0].blocks;
  const paragraph = blocks.at(-1);

  assert.equal(paragraph.text, 'Текст на параграфа.');
  assert.equal(paragraph.isHeading, false);
  assert.equal(paragraph.headingPath, 'Раздел 1 > Условия');
});

test('extractPlainText leaves plain text without heading paths', () => {
  const txt = new TextEncoder().encode('# Не е заглавие\n\nВтори параграф.');
  const doc = extractPlainText(txt, 'text/plain');

  assert.equal(doc.pages[0].blocks.length, 2);
  assert.deepEqual(
    doc.pages[0].blocks.map((block) => [block.headingPath, block.isHeading]),
    [
      [null, false],
      [null, false],
    ],
  );
});

// --- Dispatch ---------------------------------------------------------------

test('extractDocument refuses an unsupported mime type with a 422, not a crash', async () => {
  await assert.rejects(
    () => extractDocument(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 'image/png'),
    (err) => {
      assert.ok(err instanceof RagError, `expected a RagError, got ${err?.name}`);
      assert.equal(err.code, 'EXTRACTION');
      assert.equal(err.status, 422);
      assert.match(err.message, /не се поддържа/);
      return true;
    },
  );
});

test('extractDocument dispatches every supported mime type', { skip: needs(PRILOJENIE, HEADINGS_DOCX) }, async () => {
  const utf8 = new TextEncoder().encode('Първи параграф.\n\nВтори параграф.');

  const pdf = await extractDocument(bytesOf(PRILOJENIE), 'application/pdf');
  assert.equal(pdf.pageCount, 15);

  const docx = await extractDocument(
    bytesOf(HEADINGS_DOCX),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  assert.equal(docx.pageCount, null);
  assert.ok(docx.charCount > 0);

  for (const mime of ['text/plain', 'text/markdown']) {
    const doc = await extractDocument(utf8, mime);
    assert.equal(doc.pages[0].blocks.length, 2, `${mime} should split on the blank line`);
  }
});

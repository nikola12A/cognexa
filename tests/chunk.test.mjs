/**
 * Unit tests for lib/rag/chunk/index.ts — the packer that CHUNK-01, CHUNK-03 and
 * EXT-05 all live inside.
 *
 * Every failure this file guards against is SILENT. A character-sized splitter
 * produces chunks that look fine and halve the effective Bulgarian context. A
 * sentence-blind splitter cuts `в гр.` from `София` and reads perfectly in a
 * debug view while retrieving badly. Nothing throws in either case, so the
 * assertions below are the only detector.
 *
 * Fixtures are built inline as ExtractedDocument literals ON PURPOSE: this file
 * must not import lib/rag/extract/, which is being built in the same wave by
 * plan 02-02. The chunker is testable against the frozen contract alone.
 *
 * Run via `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { chunkDocument, chunkStats } from '../lib/rag/chunk/index.ts';
import { countTokens } from '../lib/rag/text/tokens.ts';
import { splitSentences } from '../lib/rag/text/sentences.ts';
import {
  CHUNK_TARGET_TOKENS,
  CHUNK_OVERLAP_TOKENS,
  CHUNK_MIN_TOKENS,
  CHUNK_MAX_TOKENS,
  BG_ABBREVIATIONS,
  EN_ABBREVIATIONS,
} from '../lib/rag/config.ts';

// --- fixture helpers --------------------------------------------------------

const page = (pageNumber, texts) => ({
  pageNumber,
  blocks: texts.map((t) => ({ text: t, headingPath: null, isHeading: false })),
  charCount: texts.join('').length,
});

const doc = (pages, pageCount = null) => ({
  pages,
  pageCount,
  charCount: 0,
  emptyPages: [],
  warnings: [],
});

/** The canonical string chunkDocument measures char_start/char_end against:
 *  every block's text, in document order, joined with a blank line. */
const canonical = (d) => d.pages.flatMap((p) => p.blocks.map((b) => b.text)).join('\n\n');

const WORD = /[\p{L}\p{N}]/u;

/** CHUNK-03's machine-checkable half: no chunk may begin or end mid-word. */
function assertWordBoundaries(chunks, text) {
  for (const c of chunks) {
    assert.ok(
      !/^\s|\s$/.test(c.content),
      `chunk ${c.chunkIndex} is not trimmed: ${JSON.stringify(c.content.slice(0, 24))}`,
    );
    const before = c.charStart > 0 ? text[c.charStart - 1] : '';
    const after = c.charEnd < text.length ? text[c.charEnd] : '';
    assert.ok(
      before === '' || !WORD.test(before),
      `chunk ${c.chunkIndex} begins mid-word — char before charStart=${c.charStart} is ${JSON.stringify(before)}`,
    );
    assert.ok(
      after === '' || !WORD.test(after),
      `chunk ${c.chunkIndex} ends mid-word — char at charEnd=${c.charEnd} is ${JSON.stringify(after)}`,
    );
  }
}

/** One clause of a real Bulgarian services contract, numbered so blocks differ. */
const bgClause = (n) =>
  `Чл. ${n}. (1) ВЪЗЛОЖИТЕЛЯТ възлага, а ИЗПЪЛНИТЕЛЯТ приема да предоставя услугите, ` +
  `описани в техническата спецификация — приложение към настоящия договор. ` +
  `(2) Услугите се извършват в гр. София, ул. Витоша 15, в срок от тридесет дни ` +
  `от датата на подписване. (3) Цената за изпълнение е 1250.50 лв. без данък ` +
  `върху добавената стойност и се заплаща по банков път до тридесет дни след ` +
  `издаване на фактурата. (4) Страните се споразумяват, че всяко изменение на ` +
  `договора се извършва с писмено допълнително споразумение.`;

/** Builds a list of block texts whose combined token count reaches `targetTokens`. */
function blocksOfTokens(makeText, targetTokens) {
  const texts = [];
  let total = 0;
  let n = 0;
  while (total < targetTokens) {
    const text = makeText((n += 1));
    texts.push(text);
    total += countTokens(text);
  }
  return texts;
}

// --- packing ----------------------------------------------------------------

test('a document of short sentences produces exactly one chunk, indexed 0', () => {
  const d = doc([page(1, ['Първо изречение.', 'Второ изречение.', 'Трето изречение.'])], 1);
  const chunks = chunkDocument(d);

  assert.equal(chunks.length, 1, `expected 1 chunk, got ${chunks.length}`);
  assert.equal(chunks[0].chunkIndex, 0);
  for (const word of ['Първо', 'Второ', 'Трето']) {
    assert.ok(chunks[0].content.includes(word), `chunk must contain "${word}"`);
  }
  assert.equal(chunks[0].pageFrom, 1);
  assert.equal(chunks[0].pageTo, 1);
  assert.equal(chunks[0].charStart, 0);
  assert.equal(chunks[0].tokenCount, countTokens(chunks[0].content));
  assert.match(chunks[0].contentHash, /^[0-9a-f]{64}$/);
});

test('a ~40 000-character Bulgarian document packs into on-target chunks with no gaps', () => {
  const texts = [];
  let chars = 0;
  let n = 0;
  while (chars < 40_000) {
    const text = bgClause((n += 1));
    texts.push(text);
    chars += text.length;
  }
  const d = doc([page(1, texts)], 1);
  const chunks = chunkDocument(d);

  assert.ok(chunks.length > 10, `expected many chunks from 40k characters, got ${chunks.length}`);

  const oversize = chunks.filter((c) => c.tokenCount > CHUNK_TARGET_TOKENS + CHUNK_OVERLAP_TOKENS);
  assert.ok(
    oversize.length === 0,
    `no chunk may exceed target+overlap: ${JSON.stringify(oversize.map((c) => [c.chunkIndex, c.tokenCount]))}`,
  );
  for (const c of chunks) {
    assert.ok(
      c.tokenCount >= CHUNK_MIN_TOKENS,
      `chunk ${c.chunkIndex} is a ${c.tokenCount}-token scrap; the trailing merge should have absorbed it`,
    );
    assert.equal(c.tokenCount, countTokens(c.content), `chunk ${c.chunkIndex} token count is stale`);
  }

  chunks.forEach((c, i) => assert.equal(c.chunkIndex, i, 'chunk_index must be 0..n-1 with no gaps'));
  assert.equal(new Set(chunks.map((c) => c.chunkIndex)).size, chunks.length, 'no duplicate indexes');

  assertWordBoundaries(chunks, canonical(d));
});

test('consecutive chunks overlap by whole sentences, not by a character slice', () => {
  const d = doc([page(1, blocksOfTokens(bgClause, 4 * CHUNK_TARGET_TOKENS))], 1);
  const chunks = chunkDocument(d);
  assert.ok(chunks.length >= 2, `need at least 2 chunks to observe overlap, got ${chunks.length}`);

  for (let i = 1; i < chunks.length; i += 1) {
    assert.ok(
      chunks[i].charStart < chunks[i - 1].charEnd,
      `chunk ${i} must start before chunk ${i - 1} ends (charStart=${chunks[i].charStart}, previous charEnd=${chunks[i - 1].charEnd})`,
    );
    const firstSentence = splitSentences(chunks[i].content)[0];
    assert.ok(
      chunks[i - 1].content.includes(firstSentence),
      `chunk ${i} must open with a WHOLE sentence carried from chunk ${i - 1}; got ${JSON.stringify(firstSentence.slice(0, 60))}`,
    );
  }
});

// --- page attribution (EXT-05) ---------------------------------------------

test('a chunk that spans a page break records page_from < page_to', () => {
  const perPage = Math.round(0.9 * CHUNK_TARGET_TOKENS);
  const d = doc(
    [
      page(1, blocksOfTokens((n) => bgClause(n), perPage)),
      page(2, blocksOfTokens((n) => bgClause(100 + n), perPage)),
    ],
    2,
  );
  const chunks = chunkDocument(d);

  assert.ok(
    chunks.some((c) => c.pageFrom === 1 && c.pageTo === 2),
    `EXT-05: at least one chunk must span the page break, got ${JSON.stringify(chunks.map((c) => [c.pageFrom, c.pageTo]))}`,
  );
  for (const c of chunks) {
    assert.ok(c.pageFrom !== null && c.pageTo !== null, 'a PDF chunk always knows its pages');
    assert.ok(c.pageFrom <= c.pageTo, 'page_from may never exceed page_to');
  }
});

test('a paged-less document (DOCX/TXT/MD) reports null pages rather than synthetic ones', () => {
  const d = doc([page(null, blocksOfTokens(bgClause, 2 * CHUNK_TARGET_TOKENS))], null);
  const chunks = chunkDocument(d);
  assert.ok(chunks.length > 0);
  for (const c of chunks) {
    assert.equal(c.pageFrom, null, 'D-20: no synthetic page numbering, ever');
    assert.equal(c.pageTo, null);
  }
});

// --- the hard token window (D-11 last resort) -------------------------------

test('a 3 000-token block with no sentence punctuation still splits, and never inside a word', () => {
  const phrase = 'договор изпълнител възложител спецификация приложение споразумение стойност плащане ';
  const target = 3000;
  // +2 repetitions of headroom: BPE merges across the repetition seam, so the whole
  // is measurably smaller than the sum of its parts (74 x 41 tokens measured 2 960).
  const blob = phrase.repeat(Math.ceil(target / countTokens(phrase)) + 2).trim();
  assert.ok(countTokens(blob) >= target, 'fixture must actually exceed the hard-window ceiling');
  assert.ok(!/[.!?]/.test(blob), 'fixture must contain no sentence punctuation at all');

  const d = doc([page(1, [blob])], 1);
  const chunks = chunkDocument(d);

  assert.ok(chunks.length > 1, `the hard window must fire, got ${chunks.length} chunk(s)`);
  for (const c of chunks) {
    assert.ok(
      c.tokenCount <= CHUNK_MAX_TOKENS,
      `chunk ${c.chunkIndex} is ${c.tokenCount} tokens, above the hard ceiling`,
    );
  }
  assertWordBoundaries(chunks, canonical(d));
  for (const c of chunks) {
    assert.ok(!c.content.includes('�'), 'a token-space cut must never leave a replacement character');
  }
});

// --- headings ---------------------------------------------------------------

test('heading_path travels with the chunk and is never concatenated into content', () => {
  const heading = 'IV. ВРЪЩАНЕ НА СТОКИ';
  const path = 'Общи условия > Връщане на стоки';
  const body = blocksOfTokens(bgClause, CHUNK_TARGET_TOKENS);
  const d = doc(
    [
      {
        pageNumber: 3,
        blocks: [
          { text: heading, headingPath: path, isHeading: true },
          ...body.map((t) => ({ text: t, headingPath: path, isHeading: false })),
        ],
        charCount: heading.length,
      },
    ],
    3,
  );
  const chunks = chunkDocument(d);

  assert.equal(chunks[0].headingPath, path);
  assert.ok(
    !chunks[0].content.startsWith(path),
    'heading_path must NOT be prepended to content — Phase 3 composes it at embed time and it would ' +
      'otherwise land in the citation snippet the user reads',
  );
  assert.ok(chunks[0].content.startsWith(heading), 'the heading LINE is still emitted as content');
});

// --- chunkStats -------------------------------------------------------------

test('chunkStats reports the histogram the debug view header renders', () => {
  assert.deepEqual(chunkStats([{ tokenCount: 100 }, { tokenCount: 200 }, { tokenCount: 501 }]), {
    chunkCount: 3,
    tokenMin: 100,
    tokenMean: 267,
    tokenMax: 501,
  });
  assert.deepEqual(chunkStats([]), {
    chunkCount: 0,
    tokenMin: 0,
    tokenMean: 0,
    tokenMax: 0,
  });
});

test('chunkDocument returns an empty array for a document with no text', () => {
  assert.deepEqual(chunkDocument(doc([page(1, ['', '   '])], 1)), []);
});

// --- Success Criterion 3: comparable Bulgarian and English documents ---------

/** The same content in both languages — a translation pair, not merely two texts
 *  of similar length. Comparability is the whole point of the criterion. */
const BG_PASSAGE =
  'Настоящите общи условия уреждат отношенията между дружеството и неговите клиенти ' +
  'при продажба на стоки чрез електронния магазин. Клиентът има право да върне ' +
  'закупената стока в срок от четиринадесет дни от датата на получаване, без да дължи ' +
  'обезщетение или неустойка. Възстановяването на платената сума се извършва по банков ' +
  'път в срок от тридесет дни. Магазинът се намира в гр. София, ул. Витоша 15, и ' +
  'работи всеки ден. Цената на всяка стока е посочена в лева с включен данък върху ' +
  'добавената стойност.';

const EN_PASSAGE =
  'These general terms and conditions govern the relationship between the company and ' +
  'its customers in the sale of goods through the online store. The customer has the ' +
  'right to return the purchased goods within fourteen days of the date of receipt, ' +
  'without owing any compensation or penalty. The refund of the amount paid is made by ' +
  'bank transfer within thirty days. The store is located at 15 Vitosha St. in Sofia and ' +
  'is open every day. The price of each item is stated in euro incl. value added tax.';

/** Repeats a passage into ~`chars` characters of separate paragraph blocks. */
function passageBlocks(passage, chars) {
  const texts = [];
  let total = 0;
  while (total < chars) {
    texts.push(passage);
    total += passage.length;
  }
  return texts;
}

test('comparable Bulgarian and English documents produce token histograms of the same order', () => {
  const bg = chunkStats(chunkDocument(doc([page(1, passageBlocks(BG_PASSAGE, 6000))], 1)));
  const en = chunkStats(chunkDocument(doc([page(1, passageBlocks(EN_PASSAGE, 6000))], 1)));

  const ratio = Math.abs(bg.tokenMean - en.tokenMean) / Math.max(bg.tokenMean, en.tokenMean);
  assert.ok(
    ratio <= 0.25,
    `Success Criterion 3: mean token counts must agree within 25 % — bg=${bg.tokenMean} en=${en.tokenMean} (${(ratio * 100).toFixed(1)} % apart)`,
  );

  // Bulgarian producing MORE chunks from the same content is the CORRECT result and
  // must not be "fixed". Measured under cl100k_base: Bulgarian 2.13 chars/token
  // against English 4.53, so ~6 000 characters of Bulgarian carry roughly twice the
  // tokens of ~6 000 characters of English. Both are packed to the same token target
  // (D-09, one parameter set for both), so Bulgarian necessarily yields about twice
  // the chunks. A change that equalises the counts has silently reintroduced
  // character-based sizing and halved the effective Bulgarian chunk resolution.
  assert.ok(
    bg.chunkCount > en.chunkCount,
    `Bulgarian must yield more chunks from equal characters: bg=${bg.chunkCount} en=${en.chunkCount}`,
  );
});

test('no chunk in either language ends on an abbreviation (CHUNK-03)', () => {
  // The abbreviation must be a STANDALONE trailing token: `стойност.` merely ends with
  // the letter of the abbreviation `т.` and is a perfectly good chunk ending, whereas
  // `в гр.` is the CHUNK-03 failure. The leading-boundary group is what distinguishes them.
  // No `-` in the escape set: `\-` is an invalid escape under the `u` flag outside a
  // character class, and `д-р` is a real entry in BG_ABBREVIATIONS.
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [...BG_ABBREVIATIONS, ...EN_ABBREVIATIONS].map((abbr) => ({
    abbr,
    re: new RegExp(`(?:^|[\\s(«„"'])${escape(abbr)}\\.$`, 'iu'),
  }));

  for (const [label, passage] of [
    ['bulgarian', BG_PASSAGE],
    ['english', EN_PASSAGE],
  ]) {
    const chunks = chunkDocument(doc([page(1, passageBlocks(passage, 6000))], 1));
    assert.ok(chunks.length > 1, `${label} fixture must produce several chunks`);
    for (const c of chunks) {
      for (const { abbr, re } of patterns) {
        assert.ok(
          !re.test(c.content),
          `${label} chunk ${c.chunkIndex} ends at the abbreviation "${abbr}.": ${JSON.stringify(c.content.slice(-60))}`,
        );
      }
    }
  }

  // Sanity: the predicate above must actually be able to fail, or the test is vacuous.
  assert.ok(
    patterns.some(({ re }) => re.test('Магазинът се намира в гр.')),
    'the abbreviation predicate must detect a real mid-sentence cut',
  );
});

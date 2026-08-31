#!/usr/bin/env node
/**
 * lexical:stopwords — LEX-07's corpus-derived half.
 *
 *   npm run lexical:stopwords                    compute, report, rewrite the generated block
 *   npm run lexical:stopwords -- --dry-run       report only, write nothing
 *   npm run lexical:stopwords -- --report 60     how many candidates to print (default 40)
 *
 * It reads every chunk of the eval tenant through the SAME store helpers
 * `eval-corpus-dump.mjs` reads through — so the tenancy filter is the product's and not a
 * second one written for a script — counts DOCUMENT FREQUENCY (the fraction of chunks a
 * token appears in, never a raw occurrence count, because one long chunk repeating a word
 * forty times is not evidence that the word is a function word) and rewrites the two
 * generated constants in `lib/rag/text/stopwords-bg.ts`.
 *
 * IT WRITES GENERATED DATA INTO A COMMITTED SOURCE FILE, so its output is deterministic by
 * construction:
 *   - the written list is sorted by code point, NEVER by frequency, so a rank swap between
 *     two equally common words produces no diff;
 *   - selection ties are broken by the token itself, so the last slot is not decided by
 *     hash iteration order;
 *   - the hash is taken over the sorted union, one term per line, utf8.
 * Running it twice on an unchanged corpus leaves `git diff` empty. That is a stated
 * verification of plan 05-05, not an aspiration.
 *
 * THE AUTO-ADD BAND IS DECLARED IN `lib/rag/config.ts`, NOT HERE. A candidate is added only
 * if its document frequency falls in `[LEXICAL_STOPWORD_MIN_DF, LEXICAL_STOPWORD_FLAG_DF]`,
 * currently [0.40, 0.50]:
 *
 *   - ABOVE the ceiling: printed and FLAGGED, never added. A term in more than half the
 *     corpus is at least as likely to be the domain as it is to be noise, and a narrow
 *     corpus is a real signal rather than a licence to delete its vocabulary.
 *   - BELOW the floor: printed as a candidate for human attention, never added. Measured
 *     on this corpus, document frequency cannot separate a function word from a domain
 *     term below the floor — `not` (0.222) and `may` (0.201) sit among `сиддо` (0.194) and
 *     `страна` (0.208) — and the cost of getting it wrong is asymmetric: adding a domain
 *     term deletes it from the lexical arm outright, while missing a function word only
 *     broadens an OR-match that the length-normalisation bitmask still ranks.
 *
 * Tokens already in a vendored list are counted and reported but do not consume a slot —
 * the union would dedupe them, so spending slots on them would shrink what this pass
 * actually contributes.
 *
 * TOKENISATION HERE IS DELIBERATELY PARTIAL, and this is the one place in the phase where
 * that is correct. It calls `lexicalSplit`, the exported steps 1-3 of the normaliser — NFC,
 * lowercase, split on non-letter/non-digit — and nothing else. Steps 4-6 are not applied:
 * step 4 is what this script computes an input to, and a truncated token is not what the
 * filter is keyed on. It is the normaliser's own function rather than a copy, because a
 * second tokeniser is exactly the drift LEX-01 exists to prevent.
 *
 * `--import ./tests/ts-resolve.mjs` is REQUIRED and the npm script supplies it.
 *
 * Forcing the process down is avoided here for the reason `eval-retrieval.mjs` records: on
 * Node 24 / Windows an abrupt exit while a keep-alive socket is closing makes the shell see
 * 127 rather than the code that was asked for. Failures throw and main() sets the code.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

// ---------------------------------------------------------------- env + setup
// Copied from scripts/eval-corpus-dump.mjs rather than adding a dotenv dependency for one
// reader. Must run BEFORE the lib/rag imports below resolve their env-dependent singletons.
function loadEnvLocal() {
  let raw;
  try {
    raw = readFileSync(new URL('../.env.local', import.meta.url), 'utf8');
  } catch {
    return;
  }
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    if (process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
    }
  }
}
loadEnvLocal();

import { listDocuments } from '../lib/rag/store/documents.ts';
import { listChunks } from '../lib/rag/store/chunks.ts';
import { lexicalSplit, LEXICAL_MIN_TERM_LENGTH } from '../lib/rag/text/lexical.ts';
import {
  LEXICAL_STOPWORD_FLAG_DF,
  LEXICAL_STOPWORD_MIN_DF,
  LEXICAL_STOPWORD_TOP_N,
} from '../lib/rag/config.ts';
import {
  STOPWORDS_BG_VENDORED,
  STOPWORDS_EN_VENDORED,
} from '../lib/rag/text/stopwords-bg.ts';

const REQUIRED_ENV = ['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'DEFAULT_TENANT_ID'];

const SOURCE_FILE = new URL('../lib/rag/text/stopwords-bg.ts', import.meta.url);

const argv = process.argv.slice(2);
const DRY_RUN = argv.includes('--dry-run');
const REPORT_ROWS = Number(argv[argv.indexOf('--report') + 1]) || 40;

// ------------------------------------------------------------------- helpers

/** sha256 over the sorted union, one term per line, utf8. The single formula; the unit
 *  test recomputes it exactly this way, so a stale constant fails `npm test`. */
function unionSha256(terms) {
  return createHash('sha256')
    .update([...new Set(terms)].sort().join('\n'))
    .digest('hex');
}

/** Fills lines to about 94 columns so the diff is readable and stable. */
function wrapTerms(terms) {
  const lines = [];
  let current = '';
  for (const t of terms) {
    const piece = `'${t}', `;
    if (current !== '' && (current + piece).length > 94) {
      lines.push(`  ${current.trimEnd()}`);
      current = '';
    }
    current += piece;
  }
  if (current.trim() !== '') lines.push(`  ${current.trimEnd()}`);
  return lines;
}

/** Rewrites the two generated constants and nothing else. Anchored on the declarations
 *  themselves rather than on marker comments, which drift. */
function rewriteSource(corpusTerms, sha) {
  const original = readFileSync(SOURCE_FILE, 'utf8');
  const body = corpusTerms.length === 0 ? '' : `${wrapTerms(corpusTerms).join('\n')}\n`;

  let next = original.replace(
    /export const STOPWORDS_BG_CORPUS: readonly string\[\] = \[[\s\S]*?\n\];/,
    `export const STOPWORDS_BG_CORPUS: readonly string[] = [\n${body}];`,
  );
  next = next.replace(
    /export const STOPWORDS_BG_SHA256 = '[^']*';/,
    `export const STOPWORDS_BG_SHA256 = '${sha}';`,
  );

  if (next === original) return { changed: false };
  writeFileSync(SOURCE_FILE, next);
  return { changed: true };
}

function printRows(rows, chunkCount, limit) {
  for (const r of rows.slice(0, limit)) {
    console.log(`    ${r.df.toFixed(3)}  ${String(r.n).padStart(4)}/${chunkCount}  ${r.term}`);
  }
  if (rows.length > limit) console.log(`    … ${rows.length - limit} more`);
}

// ---------------------------------------------------------------------- main

async function main() {
  for (const key of REQUIRED_ENV) {
    if (!process.env[key]) {
      throw new Error(`${key} is not set (checked the environment and .env.local)`);
    }
  }

  console.log(`\nlexical:stopwords — tenant ${process.env.DEFAULT_TENANT_ID}`);
  console.log(
    `  auto-add band [${LEXICAL_STOPWORD_MIN_DF}, ${LEXICAL_STOPWORD_FLAG_DF}], ` +
      `at most ${LEXICAL_STOPWORD_TOP_N} terms, minimum length ${LEXICAL_MIN_TERM_LENGTH}\n`,
  );

  const documents = await listDocuments();
  if (documents.length === 0) {
    throw new Error(
      'the tenant has no documents — a corpus-derived list cannot be computed from nothing. ' +
        'Seed the eval corpus first (npm run eval:seed).',
    );
  }

  /** token -> the number of chunks it appears in */
  const documentFrequency = new Map();
  let chunkCount = 0;

  for (const d of documents) {
    const chunks = await listChunks(d.id);
    console.log(`  ${d.title} — ${chunks.length} chunk(s)`);
    for (const c of chunks) {
      chunkCount += 1;
      // A Set per chunk: this is document frequency, not term frequency.
      for (const token of new Set(lexicalSplit(c.content))) {
        documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
      }
    }
  }

  if (chunkCount === 0) throw new Error('the tenant has documents but no chunks — nothing to count.');

  const vendored = new Set([...STOPWORDS_BG_VENDORED, ...STOPWORDS_EN_VENDORED]);

  const ranked = [...documentFrequency.entries()]
    .map(([term, n]) => ({ term, n, df: n / chunkCount }))
    // Deterministic: frequency descending, then the term. Never hash order.
    .sort((a, b) => b.n - a.n || (a.term < b.term ? -1 : a.term > b.term ? 1 : 0));

  const tooShort = ranked.filter((r) => r.term.length < LEXICAL_MIN_TERM_LENGTH);
  const eligible = ranked.filter(
    (r) => r.term.length >= LEXICAL_MIN_TERM_LENGTH && !vendored.has(r.term),
  );
  const alreadyVendored = ranked.filter(
    (r) => r.term.length >= LEXICAL_MIN_TERM_LENGTH && vendored.has(r.term),
  );

  const flagged = eligible.filter((r) => r.df > LEXICAL_STOPWORD_FLAG_DF);
  const belowFloor = eligible.filter((r) => r.df < LEXICAL_STOPWORD_MIN_DF);
  const selected = eligible
    .filter((r) => r.df >= LEXICAL_STOPWORD_MIN_DF && r.df <= LEXICAL_STOPWORD_FLAG_DF)
    .slice(0, LEXICAL_STOPWORD_TOP_N);

  console.log(`\n  chunks scanned                 ${chunkCount}`);
  console.log(`  distinct tokens                ${ranked.length}`);
  console.log(`  excluded, under ${LEXICAL_MIN_TERM_LENGTH} characters  ${tooShort.length}`);
  console.log(`  already vendored               ${alreadyVendored.length} (no slot spent)`);
  console.log(`  flagged, above the ceiling     ${flagged.length} (NOT added)`);
  console.log(`  below the floor                ${belowFloor.length} (NOT added)`);
  console.log(`  SELECTED                       ${selected.length}\n`);

  if (flagged.length > 0) {
    console.log('  FLAGGED — above the ceiling. A term in more than half the corpus may be the');
    console.log('  domain rather than noise. These were NOT added:');
    printRows(flagged, chunkCount, REPORT_ROWS);
    console.log('');
  }

  console.log('  CANDIDATES BELOW THE FLOOR — printed for human attention, NOT added.');
  console.log('  This table IS the finding: if function words and domain terms interleave');
  console.log('  here, document frequency cannot separate them at this corpus size.');
  printRows(belowFloor, chunkCount, REPORT_ROWS);
  console.log('');

  if (selected.length > 0) {
    console.log('  SELECTED — written to lib/rag/text/stopwords-bg.ts:');
    printRows(selected, chunkCount, LEXICAL_STOPWORD_TOP_N);
    console.log('');
  } else {
    console.log('  SELECTED — nothing. The band is empty on this corpus, which is a RESULT.\n');
  }

  // Sorted by code point before writing — alphabetical, never by frequency, so the file is
  // a function of WHICH terms were selected and not of their ranking.
  const corpusTerms = selected.map((r) => r.term).sort();
  const sha = unionSha256([...STOPWORDS_BG_VENDORED, ...corpusTerms, ...STOPWORDS_EN_VENDORED]);

  console.log(`  union size                     ${new Set([...vendored, ...corpusTerms]).size}`);
  console.log(`  sha256                         ${sha}`);

  if (DRY_RUN) {
    console.log('\n  --dry-run: lib/rag/text/stopwords-bg.ts was not written.\n');
    return;
  }

  const result = rewriteSource(corpusTerms, sha);
  console.log(
    result.changed
      ? '\n  lib/rag/text/stopwords-bg.ts rewritten.\n'
      : '\n  lib/rag/text/stopwords-bg.ts already matched — nothing written.\n',
  );
}

main().catch((err) => {
  console.error('\n  FAIL  lexical:stopwords aborted');
  console.error(`        ${err?.message ?? err}`);
  if (err?.cause) console.error('        cause:', err.cause);
  process.exitCode = 1;
});

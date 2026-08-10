#!/usr/bin/env node
/**
 * chunk-preview — prints the token histogram for a local file.
 *
 *   npm run chunks -- <path-to-file> [--mime <type>] [--json]
 *
 * This is the two-minute local check for Phase 2 Success Criterion 3: run it on a
 * comparable Bulgarian and English document and compare the two `tokens` lines.
 * They must be of the same order, and the Bulgarian file must produce MORE chunks
 * from the same content — Bulgarian measures ~2.1 chars/token against English's
 * ~4.5, and both are packed to the same token target by design (D-09). It is also
 * the rehearsal for the deployed EXIT GATE in plan 02-05, where the same numbers
 * are read out of the debug view header (D-24).
 *
 * `--import ./tests/ts-resolve.mjs` is REQUIRED (the npm script supplies it): this
 * file imports real `.ts` application source, which uses bundler-style
 * extensionless relative imports that Node's ESM resolver will not guess.
 *
 * Written as a Node script rather than a shell pipeline because the project is
 * developed on Windows, where an `npm run` body executes under cmd.exe.
 */
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, resolve } from 'node:path';

import { ALLOWED_MIME_TYPES } from '../lib/rag/config.ts';
import { chunkDocument, chunkStats } from '../lib/rag/chunk/index.ts';

/** Endings that read as a finished thought. A chunk ending outside this set is
 *  either a heading (fine, and the research prototype measured 4 of 75) or a
 *  sentence that was cut — which is the CHUNK-03 failure this line surfaces. */
const SENTENCE_ENDING = /[.!?:;»"'“”]$/u;

const EXTRACT_ENTRY = 'lib/rag/extract/index.ts';

function usage(message) {
  console.error(`\n✖ chunk-preview — ${message}\n`);
  console.error('  npm run chunks -- <path-to-file> [--mime <type>] [--json]\n');
  process.exit(1);
}

function parseArgs(argv) {
  let path = null;
  let mime = null;
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') json = true;
    else if (arg === '--mime') mime = argv[(i += 1)] ?? null;
    else if (arg.startsWith('--')) usage(`unknown flag ${arg}`);
    else if (path === null) path = arg;
    else usage(`unexpected extra argument ${arg}`);
  }
  return { path, mime, json };
}

/** Extension -> mime, derived from ALLOWED_MIME_TYPES so the two can never drift. */
function mimeFromExtension(path) {
  const ext = extname(path).toLowerCase();
  for (const [type, allowedExt] of Object.entries(ALLOWED_MIME_TYPES)) {
    if (allowedExt === ext) return type;
  }
  return null;
}

const { path, mime: mimeFlag, json } = parseArgs(process.argv.slice(2));
if (path === null) usage('no file given');
if (!existsSync(resolve(path))) usage(`file not found: ${path}`);

// The extraction adapters land in plan 02-02, which runs in the same wave as the
// chunker. Until that plan lands there is nothing to feed chunkDocument, so this
// exits cleanly rather than crashing with a module-resolution stack trace.
if (!existsSync(resolve(EXTRACT_ENTRY))) {
  console.log('extract adapters not built yet (plan 02-02) — run this after that plan lands');
  process.exit(0);
}

const mimeType = mimeFlag ?? mimeFromExtension(path);
if (mimeType === null) {
  usage(
    `cannot infer a mime type from "${extname(path) || path}" — pass --mime with one of ` +
      Object.keys(ALLOWED_MIME_TYPES).join(', '),
  );
}

const { extractDocument } = await import('../lib/rag/extract/index.ts');

let doc;
try {
  doc = await extractDocument(new Uint8Array(await readFile(resolve(path))), mimeType);
} catch (error) {
  console.error(`\n✖ chunk-preview — extraction failed: ${error?.message ?? error}\n`);
  process.exit(1);
}

const chunks = chunkDocument(doc);
const stats = chunkStats(chunks);
const pageSpans = chunks.filter((c) => c.pageFrom !== null && c.pageTo !== null && c.pageFrom < c.pageTo);
const openEnded = chunks.filter((c) => !SENTENCE_ENDING.test(c.content));

if (json) {
  console.log(
    JSON.stringify(
      {
        file: path,
        mimeType,
        pageCount: doc.pageCount,
        emptyPages: doc.emptyPages,
        charCount: doc.charCount,
        warnings: doc.warnings,
        ...stats,
        pageSpanCount: pageSpans.length,
        nonSentenceEndingCount: openEnded.length,
        chunks,
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

const dash = '—';
console.log(`file        : ${path}`);
console.log(
  `pages       : ${doc.pageCount ?? dash}   empty: ${doc.emptyPages.join(',') || 'none'}`,
);
console.log(`chars       : ${doc.charCount}`);
console.log(`chunks      : ${stats.chunkCount}`);
console.log(`tokens      : min=${stats.tokenMin}  mean=${stats.tokenMean}  max=${stats.tokenMax}`);
console.log(`page-spans  : ${pageSpans.length} / ${stats.chunkCount}`);
console.log(`non-sentence endings: ${openEnded.length} / ${stats.chunkCount}`);
if (doc.warnings.length > 0) console.log(`warnings    : ${doc.warnings.join(' | ')}`);

for (const chunk of chunks.slice(0, 3)) {
  const pages =
    chunk.pageFrom === null
      ? dash
      : chunk.pageFrom === chunk.pageTo
        ? `${chunk.pageFrom}`
        : `${chunk.pageFrom}-${chunk.pageTo}`;
  console.log(
    `\n--- chunk ${chunk.chunkIndex}  pages=${pages}  tokens=${chunk.tokenCount}  heading=${chunk.headingPath ?? dash}`,
  );
  console.log(chunk.content);
}

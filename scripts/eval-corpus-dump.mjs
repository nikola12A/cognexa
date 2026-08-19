#!/usr/bin/env node
/**
 * eval:dump — prints the corpus the eval fixtures are written against, with the
 * exact `content_hash` each fixture pair must reference.
 *
 *   npm run eval:dump                                   list every document
 *   npm run eval:dump -- --document <id>                dump every chunk of one document
 *   npm run eval:dump -- --document <id> --from 20 --limit 5   read it in slices
 *
 * This script serves twice. The implementation drafts questions from its output, and
 * the user reviews the drafted questions against the same output at the D-18 gate —
 * so the two are looking at literally the same bytes.
 *
 * The hash printed here is computed with the SAME formula the chunker used
 * (`createHash('sha256').update(content)`, utf8 by Node default — which matters for
 * Cyrillic) and the SAME formula `eval-retrieval.mjs` recomputes from what
 * `match_chunks` returns. Copy the `hash:` line straight into a fixture; never
 * re-derive one by hand.
 *
 * `--import ./tests/ts-resolve.mjs` is REQUIRED (the npm script supplies it): this
 * file imports the real `lib/rag` store rather than querying Postgres itself, so the
 * tenancy filter it reads through is the same one the product reads through.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// ---------------------------------------------------------------- env + setup
// Copied verbatim from scripts/embed-backfill.mjs rather than adding a dotenv
// dependency for one reader. Must run BEFORE the lib/rag imports below resolve
// their env-dependent singletons.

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

import { getDocument, listDocuments } from '../lib/rag/store/documents.ts';
import { listChunks } from '../lib/rag/store/chunks.ts';

const REQUIRED_ENV = ['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'DEFAULT_TENANT_ID'];

const argv = process.argv.slice(2);

function flag(name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

const DOCUMENT_ID = flag('--document');
const FROM = Number(flag('--from') ?? 0);
const LIMIT = Number(flag('--limit') ?? Number.POSITIVE_INFINITY);

function fail(reason) {
  console.error(`\n  FAIL  ${reason}\n`);
  process.exit(1);
}

/** The one formula. Identical to lib/rag/chunk/index.ts and to eval-retrieval.mjs. */
function contentHash(content) {
  return createHash('sha256').update(content).digest('hex');
}

// ----------------------------------------------------------------------- main

async function main() {
  for (const key of REQUIRED_ENV) {
    if (!process.env[key]) fail(`${key} is not set (checked the environment and .env.local)`);
  }

  if (!DOCUMENT_ID) {
    const documents = await listDocuments();
    console.log(`\neval:dump — corpus for tenant ${process.env.DEFAULT_TENANT_ID}\n`);
    if (documents.length === 0) {
      console.log('  (no documents)\n');
      return;
    }
    for (const d of documents) {
      // listDocuments' projection has no `language` / `page_count` — read the full row.
      // N+1, but N is the number of documents in a Milestone-1 corpus.
      const row = await getDocument(d.id);
      console.log(`  ${d.id}`);
      console.log(`    title     ${d.title}`);
      console.log(`    filename  ${d.filename}`);
      console.log(`    status    ${d.status}`);
      console.log(`    language  ${row.language ?? '—'}`);
      console.log(`    pages     ${row.page_count ?? '—'}`);
      console.log(`    chars     ${row.char_count ?? '—'}`);
      console.log(`    chunks    ${d.chunkCount}`);
      console.log('');
    }
    console.log(`  ${documents.length} document(s). Dump one with:`);
    console.log(`    npm run eval:dump -- --document ${documents[0].id}\n`);
    return;
  }

  const document = await getDocument(DOCUMENT_ID);
  const chunks = await listChunks(DOCUMENT_ID);
  const slice = chunks.filter((c) => c.chunkIndex >= FROM).slice(0, LIMIT);

  console.log(`\neval:dump — ${document.title}`);
  console.log(`  id        ${document.id}`);
  console.log(`  language  ${document.language ?? '—'}`);
  console.log(`  chunks    ${chunks.length} total, showing ${slice.length}`);
  console.log(`  hash      sha256(content), utf8 — copy these into expected_content_sha256\n`);

  for (const c of slice) {
    console.log('---');
    console.log(`#${c.chunkIndex}`);
    console.log(`hash: ${contentHash(c.content)}`);
    console.log(`pages: ${c.pageFrom ?? '—'}-${c.pageTo ?? '—'}`);
    console.log(`heading: ${c.headingPath ?? '—'}`);
    console.log(`tokens: ${c.tokenCount}`);
    console.log('');
    console.log(c.content);
    console.log('');
  }
  console.log('---\n');
}

main().catch((err) => {
  console.error('\n  FAIL  eval:dump aborted');
  console.error(`        ${err?.message ?? err}`);
  if (err?.cause) console.error('        cause:', err.cause);
  process.exit(1);
});

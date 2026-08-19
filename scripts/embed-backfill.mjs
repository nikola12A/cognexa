#!/usr/bin/env node
/**
 * embed:backfill — fills `chunks.embedding` for every row that has no vector, or
 * whose vector was produced by a model or dimension count other than the one
 * `lib/rag/config.ts` currently declares.
 *
 * THIS SCRIPT IS THE D-21 MODEL-SWAP MIGRATION PATH. If the Phase 3 exit gate fails
 * on Bulgarian recall and the corpus has to be re-embedded with a different model,
 * the entire migration is: change `EMBEDDING_MODEL` (and, if it differs,
 * `EMBEDDING_DIMS`) in `lib/rag/config.ts`, then run this. There is no schema change,
 * no index rebuild and no `npm run db:types` — `chunks.embedding_model` and
 * `chunks.embedding_dims` exist precisely so the staleness predicate below can find
 * every row the old model wrote, and the HNSW index is rebuilt incrementally by the
 * UPDATEs themselves. A dimension change is the one exception: pgvector's column type
 * is fixed at `vector(1536)`, so a swap to a different width WOULD need a migration.
 * Requesting `dimensions: 1536` from a larger model avoids that entirely.
 *
 *   npm run embed:backfill            embed every stale/missing chunk for DEFAULT_TENANT_ID
 *   npm run embed:backfill -- --dry   report what WOULD be embedded, spend nothing
 *
 * `--import ./tests/ts-resolve.mjs` is REQUIRED (the npm script supplies it): this
 * file imports the real `lib/rag` application source rather than reimplementing the
 * store, so the vectors it writes go through exactly the same code path — and the
 * same tenancy filter — as the inline embedding step in `processDocument`.
 */
import { readFileSync } from 'node:fs';

// ---------------------------------------------------------------- env + setup
// Copied verbatim from scripts/smoke-process.mjs rather than adding a dotenv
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

// Both clients (OpenAI and Supabase service role) are LAZY singletons, so importing
// these modules does not read the environment — the assertions below still run first.
import { EMBEDDING_DIMS, EMBEDDING_MODEL, EMBED_BACKFILL_PAGE_SIZE } from '../lib/rag/config.ts';
import { composeEmbedText, embedTexts } from '../lib/rag/embed/index.ts';
import { listChunksNeedingEmbedding, updateChunkEmbeddings } from '../lib/rag/store/chunks.ts';

const DRY = process.argv.includes('--dry');

/** A stale predicate that never clears would otherwise spin forever, burning money
 *  one page at a time. 500 passes x 200 rows is 100,000 chunks — far past any
 *  Milestone 1 corpus, so hitting it means the predicate is broken, not that the
 *  corpus is large. */
const MAX_PASSES = 500;

function fail(reason) {
  console.error(`\n  FAIL  ${reason}\n`);
  process.exit(1);
}

const REQUIRED_ENV = [
  'OPENAI_API_KEY',
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'DEFAULT_TENANT_ID',
];

// ----------------------------------------------------------------------- main

async function main() {
  for (const key of REQUIRED_ENV) {
    if (!process.env[key]) {
      fail(`${key} is not set (checked the environment and .env.local)`);
    }
  }

  // The banner is the run's own record of WHICH model produced the vectors it wrote.
  // Without it, a log from a re-embedding run is indistinguishable from the first one.
  console.log('\nembed:backfill');
  console.log(`  model      ${EMBEDDING_MODEL}`);
  console.log(`  dimensions ${EMBEDDING_DIMS}`);
  console.log(`  tenant     ${process.env.DEFAULT_TENANT_ID}`);
  console.log(`  page size  ${EMBED_BACKFILL_PAGE_SIZE}`);
  console.log(`  mode       ${DRY ? 'DRY RUN — nothing is written, nothing is spent' : 'WRITE'}\n`);

  const startedAt = Date.now();
  /** documentId -> chunks embedded, so the summary can be checked against the
   *  chunk_count the operator already knows for each document. */
  const byDocument = new Map();
  let pass = 0;
  let total = 0;

  for (;;) {
    if (++pass > MAX_PASSES) {
      fail(`still finding work after ${MAX_PASSES} passes — the staleness predicate is not clearing`);
    }

    const rows = await listChunksNeedingEmbedding(EMBED_BACKFILL_PAGE_SIZE);
    if (rows.length === 0) break;

    for (const row of rows) {
      const key = row.documentId ?? '(unknown document)';
      byDocument.set(key, (byDocument.get(key) ?? 0) + 1);
    }

    if (DRY) {
      total += rows.length;
      // A dry run must NOT loop: it writes nothing, so the predicate never clears
      // and page 0 would return the same rows forever.
      const more = rows.length === EMBED_BACKFILL_PAGE_SIZE ? ' (at least — the page is full)' : '';
      console.log(`  [dry] pass ${pass}: ${rows.length} chunks would be embedded${more}`);
      break;
    }

    const vectors = await embedTexts(rows.map((r) => composeEmbedText(r.headingPath, r.content)));
    await updateChunkEmbeddings(rows.map((r, i) => ({ id: r.id, embedding: vectors[i] })));
    total += rows.length;
    console.log(`  pass ${pass}: embedded ${rows.length} chunks (running total ${total})`);
  }

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  const passes = DRY ? pass : pass - 1;

  console.log('');
  if (total === 0) {
    console.log(`  0 chunks need embedding — every chunk already carries a ${EMBEDDING_MODEL} @ ${EMBEDDING_DIMS} vector.`);
  } else if (DRY) {
    console.log(`  ${total} chunks WOULD be embedded with ${EMBEDDING_MODEL} @ ${EMBEDDING_DIMS} dims`);
  } else {
    console.log(`  embedded ${total} chunks in ${passes} pass(es) with ${EMBEDDING_MODEL} @ ${EMBEDDING_DIMS} dims`);
  }
  console.log(`  elapsed ${elapsed}s`);

  if (byDocument.size > 0) {
    console.log('\n  per document:');
    for (const [documentId, count] of [...byDocument].sort((a, b) => b[1] - a[1])) {
      console.log(`    ${documentId}  ${count} chunk(s)`);
    }
  }
  console.log('');
}

main().catch((err) => {
  console.error('\n  FAIL  backfill aborted');
  console.error(`        ${err?.message ?? err}`);
  if (err?.cause) console.error('        cause:', err.cause);
  process.exit(1);
});

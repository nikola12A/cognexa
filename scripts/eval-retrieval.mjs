#!/usr/bin/env node
/**
 * eval:retrieval — THE measuring instrument for the Phase 3 exit gate.
 *
 *   npm run eval:retrieval -- <fixture.json> [--k 5] [--json <out.json>]
 *   npm run eval:retrieval -- <fixture.json> --preflight-only   validate, score nothing
 *
 * It reports recall@k, recall@1, MRR and the top-1 similarity distribution for one
 * fixture. It is a MEASUREMENT, not a test suite: its output is a number that gets
 * written into a committed file, and the phase closes on that number.
 *
 * Three design rules keep the number meaningful.
 *
 * 1. THE KEY IS `content_hash`, NEVER a row uuid. `replaceChunks` deletes and
 *    re-inserts with fresh uuids on every reprocess, and the D-21 model swap triggers
 *    exactly that. A uuid-keyed fixture would read recall 0.0 after a swap and the
 *    phase would look catastrophically failed for a reason with nothing to do with
 *    embeddings. The hash is recomputed here from the `content` that `match_chunks`
 *    returns, with the same formula `lib/rag/chunk/index.ts` used when it was stored.
 *
 * 2. `minSimilarity: 0`, ALWAYS. A threshold inside the eval would conflate two
 *    separate measurements — the threshold is calibrated FROM this output (D-15), so
 *    letting it truncate the candidate list first would be circular.
 *
 * 3. A STALE FIXTURE IS REFUSED, NOT SCORED. If any expected hash no longer exists in
 *    the database, the chunker or the document changed and every number below it is
 *    meaningless. The run stops and names the ids.
 *
 * ---------------------------------------------------------------- fixture schema
 *
 * {
 *   "corpus": "prilojenie-6",          // free text; identifies the document(s) searched
 *   "kind": "recall",                  // "recall" | "unanswerable"
 *   "question_language": "bg",         // bg | en
 *   "document_language": "bg",         // bg | en  -> the pair label, e.g. "BG->EN"
 *   "document_title": "…",             // optional; when set, the search is scoped to it
 *   "_blocked": "…",                   // optional; when present the run REFUSES to score
 *   "pairs": [
 *     {
 *       "id": "p6-01",
 *       "question": "ако клиент върне фактура, до кога трябва да я приемем?",
 *       "expected_content_sha256": "9f2c…",       // == chunks.content_hash. THE stable key.
 *       "expected_excerpt": "…срокът е 14 дни…",  // human-readable, for review/debugging
 *       "note": "chunk 23, section 'Рекламации'"
 *     }
 *   ]
 * }
 *
 * For "kind": "unanswerable", pairs carry only `id`, `question` and `note` — there is
 * nothing to hit, and the run prints only the top-1 similarity distribution, which is
 * the NEGATIVE population the D-15 separator is calibrated against.
 *
 * `--import ./tests/ts-resolve.mjs` is REQUIRED (the npm script supplies it): this
 * file calls the real `searchChunks`, so what is measured is the retrieval path the
 * product actually runs, not a reimplementation of it.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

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

import {
  EMBEDDING_DIMS,
  EMBEDDING_MODEL,
  EVAL_RECALL_AT_5_GATE,
  EVAL_TOP_K,
} from '../lib/rag/config.ts';
import { listDocuments } from '../lib/rag/store/documents.ts';
import { findExistingContentHashes } from '../lib/rag/store/chunks.ts';
import { searchChunks } from '../lib/rag/retrieve/index.ts';
import { loadFrozenVectors, resolveFrozenPairs } from './eval-freeze-queries.mjs';

const REQUIRED_ENV = [
  'OPENAI_API_KEY',
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'DEFAULT_TENANT_ID',
];

const argv = process.argv.slice(2);

function flag(name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

const FIXTURE_PATH = argv.find((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
const K = Number(flag('--k') ?? EVAL_TOP_K);
const JSON_OUT = flag('--json');
/**
 * Validate the fixture and stop before the first embedding call.
 *
 * This exists because D-18 says a gate run before the user has reviewed the
 * questions DOES NOT COUNT. Without this flag the only way to check that a freshly
 * drafted fixture resolves is to score it — which produces a number nobody is
 * allowed to use and tempts whoever sees it to quote it anyway. Making the
 * discipline mechanical is cheaper than making it a matter of self-restraint.
 * It also spends nothing at OpenAI.
 */
const PREFLIGHT_ONLY = argv.includes('--preflight-only');
/**
 * HARN-02. Path to the committed query-vector cache. When set, every question's
 * vector is read from that file and NOTHING in this run reaches the embeddings API,
 * so a repeated run cannot differ because the query side moved. When absent the run
 * behaves exactly as it did before and says so in its own header.
 */
const FROZEN = flag('--frozen');

const USAGE =
  'usage: npm run eval:retrieval -- <fixture.json> [--k 5] [--json <out.json>] [--preflight-only] [--frozen <cache.json>]';

/**
 * Refusals never call process.exit().
 *
 * Node 24 on Windows aborts with `Assertion failed: !(handle->flags &
 * UV_HANDLE_CLOSING)` when process.exit() lands while a keep-alive socket from the
 * Supabase fetch is mid-close — and the shell then sees **127**, not the code we
 * asked for. Plan 03-06 reads that code to decide whether the gate was met, so a
 * refusal that reports 127 is a refusal that reports nothing.
 *
 * Throwing instead lets the event loop drain and Node exit with `process.exitCode`.
 * Measured: the stale-fixture path went 127 -> 1 with this change.
 */
class StopRun extends Error {}

/** Print a FAIL banner and stop the run with exit code 1. Never returns. */
function fail(reason) {
  console.error(`\n  FAIL  ${reason}\n`);
  throw new StopRun(reason);
}

/** Stop the run with exit code 1 after the caller has printed its own explanation. */
function stop(reason) {
  throw new StopRun(reason);
}

/** The one formula. Identical to lib/rag/chunk/index.ts and to eval-corpus-dump.mjs.
 *  No explicit encoding: Node defaults to utf8, which is what was hashed on write and
 *  what makes Cyrillic reproduce. */
function contentHash(content) {
  return createHash('sha256').update(content).digest('hex');
}

/** Nearest-rank percentile over an already-sorted ascending array. */
function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx];
}

function fmt(n) {
  return n === null || n === undefined ? '  —   ' : n.toFixed(4);
}

function truncate(s, n) {
  const flat = s.replace(/\s+/g, ' ').trim();
  return flat.length <= n ? flat : `${flat.slice(0, n - 1)}…`;
}

// ----------------------------------------------------------------------- main

async function main() {
  for (const key of REQUIRED_ENV) {
    if (!process.env[key]) fail(`${key} is not set (checked the environment and .env.local)`);
  }

  if (!FIXTURE_PATH) fail(`no fixture given.\n        ${USAGE}`);
  if (!Number.isInteger(K) || K < 1) fail(`--k must be a positive integer, got ${K}`);

  const absolute = resolvePath(process.cwd(), FIXTURE_PATH);
  let fixture;
  try {
    fixture = JSON.parse(readFileSync(absolute, 'utf8'));
  } catch (err) {
    fail(`could not read or parse ${absolute}\n        ${err?.message ?? err}`);
  }

  const kind = fixture.kind ?? 'recall';
  if (kind !== 'recall' && kind !== 'unanswerable') {
    fail(`unknown kind "${kind}" — expected "recall" or "unanswerable"`);
  }
  const pairs = Array.isArray(fixture.pairs) ? fixture.pairs : [];
  const pairLabel = `${String(fixture.question_language ?? '?').toUpperCase()}->${String(
    fixture.document_language ?? '?',
  ).toUpperCase()}`;

  // The model belongs in the output because a recall number is only meaningful next
  // to the model that produced it. A log without it is unattributable six weeks later.
  console.log(`\neval:retrieval`);
  console.log(`  fixture    ${FIXTURE_PATH}`);
  console.log(`  corpus     ${fixture.corpus ?? '—'}`);
  console.log(`  kind       ${kind}`);
  console.log(`  languages  ${pairLabel}`);
  console.log(`  pairs      ${pairs.length}`);
  console.log(`  k          ${K}`);
  console.log(`  model      ${EMBEDDING_MODEL} @ ${EMBEDDING_DIMS} dims\n`);

  // --- blocked fixtures -----------------------------------------------------
  // A fixture that could not be authored must never be silently scored as 0, and must
  // never be mistaken for a recall failure — the two demand opposite responses.
  if (fixture._blocked) {
    console.error('  ✖ FIXTURE BLOCKED — no number was produced.');
    console.error(`    reason: ${fixture._blocked}`);
    console.error('');
    console.error('    This is NOT a recall failure. Do NOT swap EMBEDDING_MODEL on the');
    console.error('    strength of it. The measurement is OPEN until the input arrives.');
    console.error('');
    stop('fixture blocked');
  }
  if (pairs.length === 0) {
    fail('the fixture has no pairs and no "_blocked" reason — it is neither a measurement nor an honest gap');
  }

  // --- scope to one document, when the fixture names one --------------------
  let documentId = null;
  if (fixture.document_title) {
    const documents = await listDocuments();
    const match = documents.find((d) => d.title === fixture.document_title);
    if (!match) {
      console.error(`\n  FAIL  no document titled "${fixture.document_title}" exists for this tenant.`);
      console.error('        titles that do exist:');
      for (const d of documents) console.error(`          ${d.status.padEnd(10)} ${d.title}`);
      console.error('');
      stop('no such document');
    }
    documentId = match.id;
    console.log(`  scoped to  ${match.title} (${match.id})\n`);
  }

  // --- fixture-integrity preflight ------------------------------------------
  if (kind === 'recall') {
    const expected = pairs.map((p) => p.expected_content_sha256);
    const missingIds = [];
    if (expected.some((h) => typeof h !== 'string' || !/^[0-9a-f]{64}$/.test(h))) {
      fail('every pair must carry a 64-lowercase-hex expected_content_sha256');
    }
    const present = await findExistingContentHashes(expected);
    for (const p of pairs) {
      if (!present.has(p.expected_content_sha256)) missingIds.push(p.id);
    }
    if (missingIds.length > 0) {
      console.error(
        `  ✖ fixture is stale — ${missingIds.length} of ${pairs.length} expected chunks are not in the database.`,
      );
      console.error(`    Missing: ${missingIds.join(', ')}`);
      console.error('    The chunker or the document changed. Re-derive the hashes with `npm run eval:dump`');
      console.error('    and update the fixture. A recall number computed now would be meaningless.');
      console.error('');
      stop('fixture is stale');
    }
    console.log(`  preflight  OK — all ${pairs.length} expected chunks resolve to real rows`);
  }

  // --- the frozen query vectors (HARN-02) -----------------------------------
  // Resolved for EVERY pair before the first search, so a cache that is missing one
  // question stops the run at zero cost instead of at question fifteen. Both loaders
  // throw named errors; neither falls back to a live embed.
  let frozenVectors = null;
  if (FROZEN) {
    const cache = loadFrozenVectors(FROZEN);
    frozenVectors = resolveFrozenPairs(cache, pairs);
    console.log(`  frozen: ${frozenVectors.size}/${pairs.length}  — ${FROZEN}`);
  } else {
    console.log('  frozen: off (live embeddings)');
  }
  console.log('');

  if (PREFLIGHT_ONLY) {
    console.log('  --preflight-only: the fixture is valid. Nothing was scored, nothing was spent.\n');
    return;
  }

  // --- the run --------------------------------------------------------------
  // Sequential on purpose: the output stays readable and ~20 questions stays far
  // inside the OpenAI rate limits. Parallelism would buy seconds and cost legibility.
  const records = [];
  console.log('  id          rank  top1     hitSim   hit?  question');
  console.log('  ' + '-'.repeat(88));

  for (const pair of pairs) {
    const { results, tookMs } = await searchChunks({
      query: pair.question,
      topK: K,
      // ALWAYS 0. See rule 2 in the docblock — the threshold is an OUTPUT of this
      // measurement, so it must not be an input to it.
      minSimilarity: 0,
      documentIds: documentId ? [documentId] : null,
      // Undefined when the run is live, which is the branch searchChunks took before
      // this flag existed. It logs which of the two it took, on every call.
      queryVector: frozenVectors?.get(pair.id),
    });

    const hashes = results.map((r) => contentHash(r.content));
    const zeroBased = kind === 'recall' ? hashes.indexOf(pair.expected_content_sha256) : -1;
    const rank = zeroBased >= 0 ? zeroBased + 1 : null;
    const top1 = results[0]?.similarity ?? null;
    const hitSim = zeroBased >= 0 ? results[zeroBased].similarity : null;

    records.push({
      id: pair.id,
      question: pair.question,
      note: pair.note ?? null,
      expected_content_sha256: pair.expected_content_sha256 ?? null,
      expected_excerpt: pair.expected_excerpt ?? null,
      rank,
      top1,
      hitSim,
      hit: rank !== null,
      tookMs,
      results: results.map((r) => ({
        rank: hashes.indexOf(contentHash(r.content)) + 1,
        similarity: r.similarity,
        chunkIndex: r.chunkIndex,
        documentTitle: r.documentTitle,
        headingPath: r.headingPath,
        contentSha256: contentHash(r.content),
        excerpt: truncate(r.content, 160),
      })),
    });

    const rankCell = rank === null ? ' —' : String(rank).padStart(2);
    const hitCell = kind === 'unanswerable' ? ' n/a' : rank !== null ? '  ✓ ' : '  ✖ ';
    console.log(
      `  ${String(pair.id).padEnd(11)} ${rankCell}   ${fmt(top1)}   ${fmt(hitSim)}  ${hitCell}  ${truncate(pair.question, 60)}`,
    );
  }

  // --- the summary ----------------------------------------------------------
  const top1s = records.map((r) => r.top1).filter((v) => typeof v === 'number').sort((a, b) => a - b);
  const distribution = {
    min: top1s[0] ?? null,
    p25: percentile(top1s, 0.25),
    median: percentile(top1s, 0.5),
    p75: percentile(top1s, 0.75),
    max: top1s[top1s.length - 1] ?? null,
  };

  console.log('');
  let summary;

  if (kind === 'unanswerable') {
    summary = {
      kind,
      pairs: pairs.length,
      k: K,
      model: EMBEDDING_MODEL,
      dims: EMBEDDING_DIMS,
      top1Distribution: distribution,
    };
    console.log('  top-1 similarity distribution');
    console.log(`    min ${fmt(distribution.min)}  p25 ${fmt(distribution.p25)}  median ${fmt(distribution.median)}  p75 ${fmt(distribution.p75)}  max ${fmt(distribution.max)}`);
    console.log('');
    console.log('  this is the NEGATIVE population for the MIN_SIMILARITY separator (D-15)');
    console.log('');
  } else {
    const hits = records.filter((r) => r.rank !== null).length;
    const atOne = records.filter((r) => r.rank === 1).length;
    const recallAtK = hits / records.length;
    const recallAtOne = atOne / records.length;
    const mrr = records.reduce((acc, r) => acc + (r.rank ? 1 / r.rank : 0), 0) / records.length;

    summary = {
      kind,
      pairs: pairs.length,
      k: K,
      model: EMBEDDING_MODEL,
      dims: EMBEDDING_DIMS,
      hits,
      recallAtK,
      recallAtOne,
      mrr,
      gate: EVAL_RECALL_AT_5_GATE,
      passed: recallAtK >= EVAL_RECALL_AT_5_GATE,
      top1Distribution: distribution,
    };

    console.log(`  recall@${K}   ${recallAtK.toFixed(3)}   (${hits}/${records.length})`);
    console.log(`  recall@1   ${recallAtOne.toFixed(3)}   (${atOne}/${records.length})`);
    console.log(`  MRR        ${mrr.toFixed(3)}`);
    console.log('');
    console.log('  top-1 similarity distribution');
    console.log(`    min ${fmt(distribution.min)}  p25 ${fmt(distribution.p25)}  median ${fmt(distribution.median)}  p75 ${fmt(distribution.p75)}  max ${fmt(distribution.max)}`);
    console.log('');
  }

  if (JSON_OUT) {
    const out = {
      fixture: FIXTURE_PATH,
      corpus: fixture.corpus ?? null,
      kind,
      questionLanguage: fixture.question_language ?? null,
      documentLanguage: fixture.document_language ?? null,
      documentTitle: fixture.document_title ?? null,
      documentId,
      ranAt: new Date().toISOString(),
      summary,
      records,
    };
    writeFileSync(resolvePath(process.cwd(), JSON_OUT), `${JSON.stringify(out, null, 2)}\n`, 'utf8');
    console.log(`  wrote ${JSON_OUT}\n`);
  }

  // --- the exit code --------------------------------------------------------
  // There is nothing to pass on an unanswerable population: it produces a
  // distribution, not a verdict.
  if (kind === 'unanswerable') return;

  if (summary.recallAtK < EVAL_RECALL_AT_5_GATE) {
    console.error(
      `  GATE NOT MET — see D-21: swap EMBEDDING_MODEL to text-embedding-3-large (dimensions 1536), run npm run embed:backfill, re-run this.`,
    );
    console.error('');
    stop('gate not met');
  }
}

main().catch((err) => {
  // A StopRun has already printed its own explanation — re-announcing it as an
  // "abort" would read like a crash rather than the deliberate refusal it is.
  if (!(err instanceof StopRun)) {
    console.error('\n  FAIL  eval:retrieval aborted');
    console.error(`        ${err?.message ?? err}`);
    if (err?.cause) console.error('        cause:', err.cause);
  }
  // Never process.exit() here: see the StopRun docblock. Setting the code and
  // letting the loop drain is what makes the shell see 1 instead of 127.
  process.exitCode = 1;
});

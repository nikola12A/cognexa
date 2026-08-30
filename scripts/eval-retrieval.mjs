#!/usr/bin/env node
/**
 * eval:retrieval — THE measuring instrument for the Phase 3 exit gate.
 *
 *   npm run eval:retrieval -- <fixture.json> [--k 5] [--json <out.json>]
 *   npm run eval:retrieval -- <fixture.json> --preflight-only   validate, score nothing
 *   npm run eval:retrieval -- <fixture.json> --frozen eval/cache/query-embeddings.json
 *   npm run eval:retrieval -- <fixture.json> --frozen <cache> --repeat 3 --assert-identical
 *
 * It reports recall@1/@5/@10/@20, the reranker ceiling, MRR, the concrete/conceptual
 * subgroup split, the hub-chunk histogram and the top-1 similarity distribution for one
 * fixture. It is a MEASUREMENT, not a test suite: its output is a number that gets
 * written into a committed file, and the phase closes on that number.
 *
 * Five design rules keep the number meaningful.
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
 *    meaningless. The run stops and names the ids. The corpus fingerprint (HARN-03)
 *    is the same rule applied to the whole corpus rather than to one fixture's targets.
 *
 * 4. THE RUNNER REPORTS; THE PLAN JUDGES. Added in 05-02. This file used to compare
 *    recall against the phase-3 threshold, exit non-zero, and print an instruction to
 *    swap the embedding model — an action this milestone has ruled out on measurement,
 *    having executed and reverted it in v1.0. A tool that recommends a known-wrong fix
 *    at the exact moment somebody is under gate pressure is worse than a silent one.
 *    The threshold constant still lives in config.ts, untouched and unreferenced here.
 *
 * 5. ONE RETRIEVAL PER QUESTION, SLICED. Added in 05-03 (HARN-06). Every scored run
 *    fetches EVAL_REPORT_TOP_K candidates once and every cutoff is a slice of that one
 *    ordered list, so the figures are nested by construction. `--k` chooses the
 *    headline cutoff and nothing else. Two searches at two depths are two retrieval
 *    systems the moment an approximate index or a fusion arm depth is involved, and
 *    "recall@5 = X, recall@20 = Y" would then be describing both of them at once.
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
  EVAL_RECALL_CUTOFFS,
  EVAL_REPORT_TOP_K,
  EVAL_TOP_K,
} from '../lib/rag/config.ts';
import { listDocuments } from '../lib/rag/store/documents.ts';
import { findExistingContentHashes } from '../lib/rag/store/chunks.ts';
import { searchChunks } from '../lib/rag/retrieve/index.ts';
import { resolveTenantId } from '../lib/rag/tenant.ts';
import { loadFrozenVectors, resolveFrozenPairs } from './eval-freeze-queries.mjs';
import { configStamp, corpusFingerprint, diffParts, openDatabase } from './lib/fingerprint.mjs';
import { hubHistogram } from './lib/stats.mjs';

const REQUIRED_ENV = [
  'OPENAI_API_KEY',
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'DEFAULT_TENANT_ID',
  // HARN-03 reads the corpus fingerprint over a direct Postgres connection: the
  // aggregates it needs (string_agg, md5 over every chunk hash) are not expressible
  // through PostgREST without shipping the whole corpus to the client.
  'SUPABASE_DB_URL',
];

const argv = process.argv.slice(2);

function flag(name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

const FIXTURE_PATH = argv.find((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
/**
 * HARN-06. `--k` now chooses only which cutoff is the HEADLINE. It does NOT change
 * what is retrieved: every scored run fetches `EVAL_REPORT_TOP_K` candidates once and
 * the 1/5/10/20 figures are slices of that one ordered list. Before this, `--k 20`
 * and `--k 5` were two different searches, and under an approximate index (and, from
 * 05-10, under a fusion function whose arm depth would otherwise track the requested
 * count) they are two different retrieval systems whose recalls cannot be compared or
 * nested. Defaults to 5, which is the milestone's gate cutoff.
 */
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
/** HARN-03. Overrides the fixture's own declared value from the command line. */
const EXPECT_FINGERPRINT = flag('--expect-fingerprint');
/** HARN-03. Stamps the computed fingerprint into the fixture — the re-baseline action. */
const WRITE_FINGERPRINT = argv.includes('--write-fingerprint');
/** HARN-01. How many times to execute the whole fixture. */
const REPEAT = Number(flag('--repeat') ?? 1);
/** HARN-01. Turns a difference between repeated runs from a printed warning into a
 *  non-zero exit. Separate from --repeat so a diagnostic run can look without failing. */
const ASSERT_IDENTICAL = argv.includes('--assert-identical');

const USAGE =
  'usage: npm run eval:retrieval -- <fixture.json> [--k 5] [--json <out.json>] [--preflight-only]\n' +
  '               [--frozen <cache.json>] [--expect-fingerprint <hex> | --write-fingerprint]\n' +
  '               [--repeat N [--assert-identical]]';

/**
 * The comparison key for HARN-01, and the whole of it.
 *
 * NOT AGGREGATES. Three runs reaching 23/40 by three different routes is a failure
 * that any recall comparison passes.
 *
 * NOT FLOATS. Similarity is a double coming back over the wire; harmless last-bit
 * drift would fail a float comparison, and an assertion that cries wolf is an
 * assertion everyone learns to ignore. Rank order and content identity are what a
 * retrieval change is allowed to move, so they are what is watched.
 */
function identityKeys(records) {
  return new Map(
    records.map((r) => [
      r.id,
      `${r.id}|${r.rank ?? '-'}|${r.results.map((x) => x.contentSha256).join(',')}`,
    ]),
  );
}

/** Printed verbatim on a mismatch, cheapest cause first. Reading it in order is the
 *  difference between diagnosing this in ten minutes and re-deriving it every time. */
const DIAGNOSIS_LADDER = [
  '    DIAGNOSIS LADDER — work down it in order, cheapest cause first:',
  '      1. Does the corpus fingerprint differ between runs? Stop; nothing else is diagnosable',
  '         until the corpus holds still.',
  '      2. Are the query vectors frozen (--frozen)? If not, freeze them and re-run. If the',
  '         divergence disappears, the cause was live query embeddings — closed.',
  '      3. Do the differing positions carry equal or near-equal scores? Then the tiebreak is',
  '         missing, or it is not applied at every ordering site.',
  '      4. Does forcing an exact scan make it identical while the indexed path does not? Then',
  '         record the ANN recall gap. That is a finding, not a harness bug.',
  '      5. Otherwise it is the environment. Diff the stamped config blocks of the two runs.',
].join('\n');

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

/** Rewrites a fixture in place, preserving its line endings. eval-bg-niche.json is
 *  CRLF and eval-bg-prilojenie6.json is LF; normalising either would turn a one-key
 *  stamp into a whole-file diff. */
function writeFixture(absolute, fixture) {
  const original = readFileSync(absolute, 'utf8');
  const crlf = original.includes('\r\n');
  let text = `${JSON.stringify(fixture, null, 2)}\n`;
  if (crlf) text = text.replace(/\n/g, '\r\n');
  writeFileSync(absolute, text, 'utf8');
}

// ----------------------------------------------------------------------- main

/** The direct Postgres connection the two stamps read through. Closed on every exit
 *  path by the runner at the bottom, including the failing ones. */
let db = null;

async function main() {
  for (const key of REQUIRED_ENV) {
    if (!process.env[key]) fail(`${key} is not set (checked the environment and .env.local)`);
  }

  if (!FIXTURE_PATH) fail(`no fixture given.\n        ${USAGE}`);
  if (!Number.isInteger(K) || K < 1) fail(`--k must be a positive integer, got ${K}`);
  if (K > EVAL_REPORT_TOP_K) {
    fail(
      `--k ${K} exceeds the retrieval depth (${EVAL_REPORT_TOP_K}). Raising the depth is a\n` +
        '        change to what is measured, not to how it is reported: raise the constant in\n' +
        '        lib/rag/config.ts, re-run every baseline, and record it as a re-baseline event.',
    );
  }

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

  // --- the two stamps (HARN-03) ---------------------------------------------
  // Taken BEFORE anything is scored, and the corpus one is checked before the
  // --preflight-only exit: a preflight against a drifted corpus is as meaningless as
  // a score against one, and it is the cheaper place to find out.
  const tenantId = await resolveTenantId();
  db = await openDatabase();
  const fingerprint = await corpusFingerprint(db.sql, tenantId);
  const stamp = await configStamp(db.sql, {
    // The depth actually searched, NOT the headline cutoff. The stamp records HOW the
    // run searched; recording 5 while retrieving 20 would make every comparison of two
    // baseline files read as "same configuration" across a real difference.
    topK: EVAL_REPORT_TOP_K,
    // The runner always searches with the floor at 0 — see rule 2 in the docblock.
    minSimilarity: 0,
    evalTopK: EVAL_TOP_K,
    tenantId,
    frozenVectors: Boolean(FROZEN),
  });

  // The model belongs in the output because a recall number is only meaningful next
  // to the model that produced it. A log without it is unattributable six weeks later.
  console.log(`\neval:retrieval`);
  console.log(`  fixture    ${FIXTURE_PATH}`);
  console.log(`  corpus     ${fixture.corpus ?? '—'}`);
  console.log(`  kind       ${kind}`);
  console.log(`  languages  ${pairLabel}`);
  console.log(`  pairs      ${pairs.length}`);
  console.log(`  k          ${K}  (headline cutoff; retrieval depth ${EVAL_REPORT_TOP_K})`);
  console.log(`  model      ${EMBEDDING_MODEL} @ ${EMBEDDING_DIMS} dims`);
  console.log(`  tenant     ${tenantId}`);
  console.log(
    `  corpus fp  ${fingerprint.hex.slice(0, 12)}  (${fingerprint.parts.nChunks} chunks, ` +
      `${fingerprint.parts.nEmbedded} embedded)\n`,
  );

  // --- the corpus fingerprint gate ------------------------------------------
  const expectedHex = EXPECT_FINGERPRINT ?? fixture.expected_corpus_fingerprint ?? null;
  if (WRITE_FINGERPRINT) {
    const previous = fixture.expected_corpus_fingerprint ?? null;
    fixture.expected_corpus_fingerprint = fingerprint.hex;
    fixture.expected_corpus_fingerprint_parts = fingerprint.parts;
    writeFixture(absolute, fixture);
    console.log(`  --write-fingerprint: stamped ${fingerprint.hex}`);
    console.log(`    previous: ${previous ?? '(none — this fixture had no fingerprint)'}\n`);
  } else if (expectedHex && expectedHex !== fingerprint.hex) {
    const changed = diffParts(fixture.expected_corpus_fingerprint_parts, fingerprint.parts);
    console.error('  ✖ CORPUS FINGERPRINT MISMATCH — nothing was scored.');
    console.error(`    expected  ${expectedHex}`);
    console.error(`    actual    ${fingerprint.hex}`);
    if (changed.length > 0) {
      console.error(`    differing fields: ${changed.join(', ')}`);
      for (const field of changed) {
        const was = String(fixture.expected_corpus_fingerprint_parts?.[field] ?? '');
        const now = String(fingerprint.parts[field] ?? '');
        console.error(`      ${field}`);
        console.error(`        was  ${truncate(was, 120) || '(empty)'}`);
        console.error(`        now  ${truncate(now, 120) || '(empty)'}`);
      }
    } else {
      console.error('    no field-level diff is available: the expected side is a hash only.');
      console.error(`    the corpus now reads: ${JSON.stringify(fingerprint.parts, null, 2).replace(/\n/g, '\n    ')}`);
    }
    console.error('');
    console.error('    The corpus this fixture was measured against is not the corpus in the database.');
    console.error('    A rebuild (`npm run eval:seed`) re-extracts and re-embeds, so it produces new');
    console.error('    chunk ids and new vectors: it is a RE-BASELINE EVENT, not a restoration.');
    console.error('    Re-run the baseline, commit a new baseline file, and record the divergence.');
    console.error('    Then stamp the new value with --write-fingerprint.');
    console.error('');
    stop('corpus fingerprint mismatch');
  } else if (expectedHex) {
    console.log(`  corpus fingerprint matches the declared value (${expectedHex.slice(0, 12)}…)\n`);
  } else {
    console.log('  corpus fingerprint: the fixture declares none — nothing to compare against\n');
  }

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
  async function runOnce(quiet) {
    const out = [];
    for (const pair of pairs) {
      const { results, tookMs } = await searchChunks({
        query: pair.question,
        // HARN-06. ONE retrieval, at the declared reporting depth, for every cutoff.
        topK: EVAL_REPORT_TOP_K,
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

      out.push({
        id: pair.id,
        question: pair.question,
        // EVAL-04. Copied onto every record, not left only in the fixture and only as
        // an aggregate in the summary. `eval:compare` is a pure function of two
        // committed results files, so a label that lives anywhere else cannot reach it
        // — and naming which questions flipped WITH their type beside them is the whole
        // point of the discordant block: nine conceptual gains and nine concrete gains
        // are the same `b` and opposite findings.
        questionType: pair.question_type ?? null,
        note: pair.note ?? null,
        expected_content_sha256: pair.expected_content_sha256 ?? null,
        expected_excerpt: pair.expected_excerpt ?? null,
        // The rank within the FULL retrieved list (1..EVAL_REPORT_TOP_K), null if the
        // expected chunk was not retrieved at all. Every cutoff downstream — here and
        // in eval:compare — is derived from this one number, which is what makes the
        // per-question hit/miss table EVAL-01 requires auditable at any cutoff.
        rank,
        top1,
        hitSim,
        // At the HEADLINE cutoff, so this field keeps meaning what it meant before
        // HARN-06 widened the retrieval. `rank` is the field to reason from.
        hit: rank !== null && rank <= K,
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

      if (quiet) continue;
      const rankCell = rank === null ? ' —' : String(rank).padStart(2);
      // Three states, not two. `~` is "retrieved, but below the headline cutoff" — the
      // exact population a reranker could recover, so seeing it per question is what
      // makes the aggregate reranker ceiling below readable rather than merely printed.
      const hitCell =
        kind === 'unanswerable' ? ' n/a' : rank === null ? '  ✖ ' : rank <= K ? '  ✓ ' : '  ~ ';
      console.log(
        `  ${String(pair.id).padEnd(11)} ${rankCell}   ${fmt(top1)}   ${fmt(hitSim)}  ${hitCell}  ${truncate(pair.question, 60)}`,
      );
    }
    return out;
  }

  console.log('  id          rank  top1     hitSim   hit?  question');
  console.log('  ' + '-'.repeat(88));
  const records = await runOnce(false);

  // --- repeat-run identity (HARN-01) ----------------------------------------
  let identical = null;
  if (REPEAT > 1) {
    console.log(`\n  repeating the fixture ${REPEAT - 1} more time(s)…`);
    const firstKeys = identityKeys(records);
    const differing = new Set();
    for (let run = 2; run <= REPEAT; run += 1) {
      const again = identityKeys(await runOnce(true));
      for (const [id, key] of firstKeys) {
        if (again.get(id) !== key) differing.add(id);
      }
    }
    identical = differing.size === 0;
    if (identical) {
      console.log(`  identical: ${REPEAT}/${REPEAT} runs, ${records.length}/${records.length} questions`);
    } else {
      console.error(`\n  ✖ NOT IDENTICAL — ${differing.size} question(s) moved between runs.`);
      console.error(`    differing: ${[...differing].join(', ')}`);
      console.error('');
      console.error(DIAGNOSIS_LADDER);
      if (ASSERT_IDENTICAL) stop('repeat runs are not identical');
    }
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

  // EVAL-05. Computed for EVERY scored run, answerable or not, and at the headline
  // cutoff — the concentration of top-k slots on a handful of chunks caps recall no
  // matter what else improves, and reporting it before and after is how you find out
  // which lever moved it rather than guessing.
  const hubs = hubHistogram(records, K);

  function printHubs() {
    console.log(`  hub chunks (top-${K} slots over ${records.length} questions)`);
    if (hubs.length === 0) {
      console.log('    (none — no result carried a content hash)');
      return;
    }
    hubs.forEach((h, i) => {
      const title = h.documentTitle ?? '—';
      const idx = h.chunkIndex === null ? '—' : `#${h.chunkIndex}`;
      console.log(`    ${i + 1}. ${title} ${idx}  x${h.count}   ${truncate(h.excerpt ?? '', 70)}`);
    });
  }

  console.log('');
  let summary;

  if (kind === 'unanswerable') {
    summary = {
      kind,
      pairs: pairs.length,
      k: K,
      reportTopK: EVAL_REPORT_TOP_K,
      model: EMBEDDING_MODEL,
      dims: EMBEDDING_DIMS,
      top1Distribution: distribution,
      hubHistogram: hubs,
    };
    console.log('  top-1 similarity distribution');
    console.log(`    min ${fmt(distribution.min)}  p25 ${fmt(distribution.p25)}  median ${fmt(distribution.median)}  p75 ${fmt(distribution.p75)}  max ${fmt(distribution.max)}`);
    console.log('');
    console.log('  this is the NEGATIVE population for the MIN_SIMILARITY separator (D-15)');
    console.log('');
    printHubs();
    console.log('');
  } else {
    const n = records.length;
    // HARN-06. Every cutoff is a slice of the SAME ordered list, so the figures are
    // nested by construction: recall@1 <= recall@5 <= recall@10 <= recall@20 cannot be
    // violated by an approximate index, because no second search was ever made.
    const cutoffs = [...new Set([...EVAL_RECALL_CUTOFFS, K])].sort((a, b) => a - b);
    const hitsAt = (cutoff) => records.filter((r) => r.rank !== null && r.rank <= cutoff).length;
    const recallAt = {};
    for (const cutoff of cutoffs) recallAt[String(cutoff)] = hitsAt(cutoff) / n;

    const hits = hitsAt(K);
    const atOne = hitsAt(1);
    const recallAtK = recallAt[String(K)];
    const recallAtOne = recallAt['1'];

    // TWO MRRs, and the distinction is load-bearing. `mrr` truncates at the headline
    // cutoff, which is what every figure recorded before this plan meant (v1.0's 0.337
    // was taken from a depth-5 run) — redefining it at depth 20 would silently make an
    // old number and a new number incomparable while both were called "MRR".
    // `mrrAt20` is the full-depth figure, and it is the one to TUNE on: PITFALLS § 0.6
    // recommends a development signal that is not the gate metric, because MRR moves
    // continuously where recall@5 has a one-question cliff.
    const mrr =
      records.reduce((acc, r) => acc + (r.rank !== null && r.rank <= K ? 1 / r.rank : 0), 0) / n;
    const mrrAt20 = records.reduce((acc, r) => acc + (r.rank ? 1 / r.rank : 0), 0) / n;

    // The reranker's ceiling. HARN-06 exists to produce this one number in advance of
    // FUSE-08: it is every question the retriever already finds and merely ranks too
    // low, so it is the most a reordering of the same candidates could ever recover.
    const rerankerCeiling = recallAt[String(EVAL_REPORT_TOP_K)] - recallAt[String(K)];

    // EVAL-04. Read from the fixture's own labels; never inferred. If a single pair is
    // unlabelled the block is omitted entirely rather than guessed — the unanswerable
    // and cross-lingual fixtures carry no `question_type`, and a subgroup table with a
    // silent "other" bucket is how a non-regression rule stops covering half its rows.
    const typeById = new Map(pairs.map((p) => [p.id, p.question_type ?? null]));
    const unlabelled = records.filter((r) => !typeById.get(r.id)).length;
    let subgroups = null;
    if (unlabelled === 0) {
      subgroups = {};
      for (const label of ['concrete', 'conceptual']) {
        const group = records.filter((r) => typeById.get(r.id) === label);
        const gHits = group.filter((r) => r.rank !== null && r.rank <= 5).length;
        subgroups[label] = {
          n: group.length,
          hits: gHits,
          recallAt5: group.length ? gHits / group.length : 0,
          recallAt10:
            group.length
              ? group.filter((r) => r.rank !== null && r.rank <= 10).length / group.length
              : 0,
          // Truncated at the headline cutoff, exactly like the top-level `mrr`, so the
          // two are the same statistic at two scopes rather than two statistics.
          mrr: group.length
            ? group.reduce((acc, r) => acc + (r.rank !== null && r.rank <= K ? 1 / r.rank : 0), 0) /
              group.length
            : 0,
        };
      }
    }

    summary = {
      kind,
      pairs: pairs.length,
      k: K,
      reportTopK: EVAL_REPORT_TOP_K,
      model: EMBEDDING_MODEL,
      dims: EMBEDDING_DIMS,
      hits,
      recallAtK,
      recallAtOne,
      recallAt,
      rerankerCeiling,
      mrr,
      mrrAt20,
      subgroups,
      hubHistogram: hubs,
      // No `gate` and no `passed`. THE RUNNER REPORTS; THE PLAN JUDGES. See the
      // "no verdict" note in the docblock.
      top1Distribution: distribution,
    };

    for (const cutoff of cutoffs) {
      const label = `recall@${cutoff}`.padEnd(11);
      console.log(
        `  ${label}${recallAt[String(cutoff)].toFixed(3)}   (${hitsAt(cutoff)}/${n})` +
          (cutoff === K ? '   <- headline' : ''),
      );
    }
    console.log(`  reranker ceiling (@${EVAL_REPORT_TOP_K} - @${K})   ${rerankerCeiling.toFixed(3)}   (${hitsAt(EVAL_REPORT_TOP_K) - hits}/${n} questions)`);
    console.log(
      rerankerCeiling === 0
        ? '    a reranker over these candidates can recover NOTHING: every miss is absent from the list, not merely low'
        : `    the most any reordering of these same candidates could add to recall@${K}`,
    );
    console.log(`  MRR        ${mrr.toFixed(3)}   (at @${EVAL_REPORT_TOP_K}: ${mrrAt20.toFixed(3)})`);

    if (subgroups) {
      console.log(
        `  subgroup   concrete  n=${subgroups.concrete.n} recall@5=${subgroups.concrete.recallAt5.toFixed(3)}` +
          `    conceptual  n=${subgroups.conceptual.n} recall@5=${subgroups.conceptual.recallAt5.toFixed(3)}`,
      );
    } else {
      console.log(`  subgroup   omitted — ${unlabelled}/${n} pairs carry no question_type`);
    }
    console.log('');
    printHubs();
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
      // HARN-03. WHAT was searched and HOW, travelling with the number rather than in
      // somebody's memory of which branch was checked out that afternoon.
      corpusFingerprint: fingerprint,
      configStamp: stamp,
      // HARN-01. `identical` is null when the fixture ran once — which is honestly
      // "not measured", and is a different statement from "measured and identical".
      repeat: REPEAT,
      identical,
      summary,
      records,
    };
    writeFileSync(resolvePath(process.cwd(), JSON_OUT), `${JSON.stringify(out, null, 2)}\n`, 'utf8');
    console.log(`  wrote ${JSON_OUT}\n`);
  }

  // --- the exit code --------------------------------------------------------
  // Nothing here renders a verdict. A recall number is compared against the phase's
  // declared threshold by the plan that owns the gate, not by the tool that produced
  // the number — and this runner's only remaining reasons to exit non-zero are that a
  // measurement could not honestly be taken (a stale fixture, a drifted corpus, a
  // missing frozen vector) or that repeated runs disagreed.
}

main()
  .catch((err) => {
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
  })
  .finally(async () => {
    // The pool holds the event loop open, so a run that forgot this would hang after
    // printing a perfectly good result — which reads as a broken measurement.
    if (db) await db.close().catch(() => {});
  });

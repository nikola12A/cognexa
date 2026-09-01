#!/usr/bin/env node
/**
 * eval:lexical — LEX-03 / LEX-04 / LEX-05 / LEX-06. THE LEXICAL ARM, MEASURED ALONE.
 *
 *   npm run eval:lexical -- --mechanism tsrank --fixture eval/fixtures/eval-bg-prilojenie6.json
 *   npm run eval:lexical -- --positive-control --json eval/baselines/lexical-control.json
 *   npm run eval:lexical -- --sweep --json eval/baselines/lexical-sweep.json
 *
 * WHY THIS RUNS BEFORE ANY FUSION FUNCTION EXISTS, AND WHY THAT ORDER IS NOT NEGOTIABLE.
 * A lexical index that matches nothing contributes a coalesced zero for every row, and a
 * reciprocal-rank fusion over "vector ranks + nothing" produces a ranking BYTE-IDENTICAL to
 * pure vector search. It scores exactly the baseline. It is indistinguishable, from the
 * outside, from "hybrid was tried and did not help" — which is a conclusion about the idea
 * rather than about the wiring, and it is the wrong conclusion. The only thing standing
 * between this phase and that outcome is a positive control taken while the arm is still
 * the ONLY thing being measured. Once fusion exists there is no run that can distinguish
 * the two cases. Hence: one arm, queried directly in SQL, here.
 *
 * THE FOUR ASYMMETRY FAILURE MODES, AND WHY ONLY ONE FUNCTION IS ALLOWED TO PRODUCE TERMS.
 * `content_norm` was written by `lexicalContent`, which is a name over `normalizeForLexical`.
 * The query side here calls `normalizeForLexical` DIRECTLY. Neither side re-expresses a step.
 *   1. neither side normalised    -> `@@` false everywhere; obvious, and caught by any control
 *   2. index normalised, query not -> same; obvious
 *   3. query normalised, index not -> same; obvious
 *   4. BOTH normalised, DIFFERENT N -> matches wherever the shorter prefix happens to equal
 *      the longer. NOT zero. It looks like it works, and it is the one this file guards
 *      against with `assertCorpusNormalisedAt` below, on every single measurement.
 *
 * THE CORPUS-N PROBE IS THE LOAD-BEARING GUARD IN THIS FILE. `chunks` carries no column
 * recording which truncation length produced a row, so the corpus fingerprint CANNOT catch a
 * sweep that forgot to re-run the backfill: `nNormed`'s count does not move when `N` changes,
 * only its content does. Before every measurement this file re-reads three real chunks and
 * recomputes `lexicalContent(content, n)` in Node, asserting the stored column is byte-equal.
 * That is a direct read of the thing the fingerprint is blind to.
 *
 * BUDGET DISCIPLINE (D-11, `05-SEARCH-SPACE.md` § 1 and § 3). Every number this file produces
 * is MRR, recall@10, recall@20 or a rank-1 control. The unit `m` counts is a fused retrieval
 * configuration scored on recall@5, and no fused retrieval configuration exists yet. Nothing
 * here is appended to `eval/baselines/gate-runs.md` and nothing here consumes budget. The
 * arm's own recall@5 IS computed — it is half of the complementarity ceiling and there is no
 * honest way to state that ceiling without it — but it is a property of one arm, not a score
 * of the system the gate is about.
 *
 * WHAT IS FIXED AND MAY NOT BE SWEPT HERE. Arm depth 60, `rrf_k`, arm weights and
 * `MIN_SIMILARITY` are FIXED by `05-SEARCH-SPACE.md`. The normalisation bitmask `0` is
 * FORBIDDEN: it applies no length normalisation at all, so a longer chunk outranks a shorter
 * one mechanically, which feeds the measured hub-chunk problem (`prilojenie-6` chunk 37 took
 * rank 1 for 11 of 68 v1.0 questions). Only `1|32` = 33 and `2|32` = 34 are reachable.
 *
 * THE TWO SILENT ZEROS THIS FILE REFUSES TO PRODUCE.
 *   - `ts_rank_cd` needs positional information and returns zero for a tsvector that has had
 *     its positions discarded. The generated column keeps them; nothing here discards them,
 *     and the control asserts a score strictly greater than zero rather than merely a rank.
 *   - `pgroonga_score` returns 0 for every row unless the row came from a PGroonga index scan
 *     in the same query. Same shape, same remedy: the control asserts the score, not the rank
 *     alone.
 *
 * SQL IS SENT AS TEXT, WITH LITERALS INLINED, AND THAT IS SAFE BY CONSTRUCTION HERE.
 * `@supabase/postgres-meta` — the repository's only direct-Postgres surface, used by
 * `fingerprint.mjs`, `lexical-backfill.mjs` and `retrieval-verify.mjs` — takes SQL text and no
 * bind parameters. Every literal inlined below is shape-checked first: tenants and document
 * ids against a uuid pattern, and every lexical term against `^[\p{L}\p{N}]+$`. The term guard
 * is not defence in depth, it is a restatement of an invariant `normalizeForLexical` already
 * guarantees: it splits on `[^\p{L}\p{N}]+`, so a quote or a backslash cannot survive
 * tokenisation. `LEXICAL_MIN_TERM_LENGTH = 3` closes the other surface — no emitted term can
 * be one of the two-letter English words `websearch_to_tsquery` reads as an operator.
 *
 * `--import ./tests/ts-resolve.mjs` is REQUIRED and the npm script supplies it: this file
 * imports the real `lib/rag/text/lexical.ts`, so the terms it sends are produced by the same
 * function that produced the column it queries.
 *
 * Forcing the process down is banned here, for the reason `eval-retrieval.mjs` records: on
 * Node 24 / Windows an abrupt exit while a keep-alive socket is closing makes the shell see
 * 127 instead of the code that was asked for. Failures throw; the runner sets `exitCode`.
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

// ---------------------------------------------------------------- env + setup
// Copied from scripts/lexical-backfill.mjs rather than adding a dotenv dependency for one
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

import {
  EVAL_REPORT_TOP_K,
  LEXICAL_STOPWORDS_SHA256,
  LEXICAL_TRUNCATION_N,
} from '../lib/rag/config.ts';
import {
  LEXICAL_NORMALIZER_VERSION,
  lexicalContent,
  normalizeForLexical,
} from '../lib/rag/text/lexical.ts';
import { openDatabase } from './lib/fingerprint.mjs';
// The recall ladder, the MRR and the subgroup split come from the one owner of that
// arithmetic, so the arm's numbers and the vector baseline's numbers cannot be computed two
// different ways. See scripts/lib/summarize.mjs.
import { recallSummary } from './lib/summarize.mjs';

const REQUIRED_ENV = ['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'DEFAULT_TENANT_ID', 'SUPABASE_DB_URL'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The invariant `normalizeForLexical` already guarantees, restated at the SQL boundary. */
const SAFE_TERM = /^[\p{L}\p{N}]+$/u;

/** `05-SEARCH-SPACE.md`: arm depth is FIXED at 60 and deliberately independent of the
 *  reported cutoff, so recall@5 and recall@20 describe ONE retrieval system. */
const DEFAULT_ARM_DEPTH = 60;

/** The declared truncation sweep. Three values, fixed by `05-SEARCH-SPACE.md`. */
const SWEEP_N = [4, 5, 6];

/** `1|32` and `2|32`. Bitmask 0 is FORBIDDEN — see the docblock. */
const SWEEP_BITMASKS = [33, 34];
const ALLOWED_BITMASKS = new Set(SWEEP_BITMASKS);

const MECHANISMS = ['tsrank', 'trgm', 'pgroonga'];

/** LEX-05 time-boxes the third arm to ONE session and drops it the moment its positive
 *  control fails. Held here as data rather than as a branch, so the rule is visible beside
 *  the mechanism list it applies to. */
const TIME_BOXED = new Set(['pgroonga']);

/** pg_trgm's documented default, and the value probe P6 measured against. NOT a knob:
 *  `05-SEARCH-SPACE.md` fixes by omission anything it does not list, and it does not list
 *  this. Changing it would be an amendment to that file with its own date. */
const TRGM_THRESHOLD = '0.5';

/** LEX-04. Five chunks, and the two extremes are chosen rather than drawn so the control
 *  covers the size range instead of sampling the middle of it three times. */
const CONTROL_CHUNKS = 5;
/** The number of VERBATIM leading words of a chunk that become the control's query. */
const CONTROL_QUERY_WORDS = 40;
/** Printed on every control run, so the selection is reproducible from the output alone. */
const CONTROL_SEED = 20260901;

/** How many offending ids a diagnostic message names before it elides the rest. Named
 *  rather than inlined because an inline `slice(0, N)` is indistinguishable, to the
 *  acceptance grep that forbids a second normaliser in this file, from a truncation step. */
const DIAGNOSTIC_ID_CAP = 5;

/** The two frozen Bulgarian fixtures the phase is scored on. */
const FROZEN_FIXTURES = [
  'eval/fixtures/eval-bg-prilojenie6.json',
  'eval/fixtures/eval-bg-niche.json',
];

/** The two documents those fixtures target, and the only source of control chunks. */
const CONTROL_DOCUMENT_TITLES = ['prilojenie-6.pdf', 'MAP_Guidance_BG.pdf'];

/** The committed vector baseline the complementarity ceiling is read against. */
const VECTOR_BASELINE = 'eval/baselines/base-40.json';

/** Short, stable labels for the two documents, so a control table row reads `p6#12`
 *  rather than wrapping. Falls back to the title when a third document appears. */
const DOC_LABELS = new Map([
  ['prilojenie-6.pdf', 'p6'],
  ['MAP_Guidance_BG.pdf', 'nap'],
]);

// ------------------------------------------------------------------ arguments

const argv = process.argv.slice(2);
function flag(name) {
  const i = argv.indexOf(name);
  return i === -1 ? null : argv[i + 1];
}
function flagAll(name) {
  const out = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === name && argv[i + 1] !== undefined) out.push(argv[i + 1]);
  }
  return out;
}

const MECHANISM = flag('--mechanism') ?? 'tsrank';
const N_ARG = flag('--n');
const BITMASK = Number(flag('--bitmask') ?? 33);
const DEPTH = Number(flag('--depth') ?? DEFAULT_ARM_DEPTH);
const POSITIVE_CONTROL = argv.includes('--positive-control');
const SWEEP = argv.includes('--sweep');
const FIXTURE_ARGS = flagAll('--fixture');
const JSON_OUT = flag('--json');
const TENANT_ARG = flag('--tenant');
const NO_PGROONGA = argv.includes('--no-pgroonga');

const USAGE = [
  'usage:',
  '  npm run eval:lexical -- --mechanism tsrank|trgm|pgroonga [--n 4|5|6] [--bitmask 33|34]',
  '                          [--fixture <path> …] [--depth 60] [--json <out>] [--tenant eval|<uuid>]',
  '  npm run eval:lexical -- --positive-control [--json <out>] [--no-pgroonga]',
  '  npm run eval:lexical -- --sweep [--json <out>] [--no-pgroonga]',
].join('\n');

// ------------------------------------------------------------------- helpers

/** Refusals throw. Nothing in this file forces the process down. */
class StopRun extends Error {}
function stop(reason) {
  throw new StopRun(reason);
}

function assertUuid(value, label) {
  if (!UUID.test(String(value ?? ''))) {
    throw new Error(`${label} is not a uuid: ${JSON.stringify(value ?? null)}`);
  }
  return String(value);
}

function resolveTenant() {
  if (TENANT_ARG === 'default') return assertUuid(process.env.DEFAULT_TENANT_ID, 'DEFAULT_TENANT_ID');
  if (TENANT_ARG === null || TENANT_ARG === undefined || TENANT_ARG === 'eval') {
    const id = process.env.EVAL_TENANT_ID;
    if (!id) {
      throw new Error(
        'EVAL_TENANT_ID is not set (environment or .env.local). Every number this phase reports ' +
          'is measured on the eval tenant; pass --tenant default or --tenant <uuid> to override.',
      );
    }
    return assertUuid(id, 'EVAL_TENANT_ID');
  }
  return assertUuid(TENANT_ARG, '--tenant');
}

/** The one formula. Identical to lib/rag/chunk/index.ts, eval-corpus-dump.mjs and
 *  eval-retrieval.mjs. No explicit encoding: Node defaults to utf8, which is what was
 *  hashed on write and what makes Cyrillic reproduce. */
function contentHash(content) {
  return createHash('sha256').update(content).digest('hex');
}

function fmt(v, places = 4) {
  return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(places) : '  —   ';
}

function truncate(s, n) {
  const flat = String(s ?? '').replace(/\s+/g, ' ').trim();
  return flat.length <= n ? flat : `${flat.slice(0, n - 1)}…`;
}

function docLabel(title) {
  return DOC_LABELS.get(title) ?? truncate(title, 12);
}

/** Deterministic PRNG. A control whose five chunks change between runs is a control whose
 *  failures cannot be reproduced, so the seed is a constant and it is printed. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Inlines a lexical term as a SQL literal. Throws on anything `normalizeForLexical` could
 * not have produced — see the file docblock for why that is a restatement rather than a
 * safety net.
 */
function quoteTerm(term) {
  if (typeof term !== 'string' || !SAFE_TERM.test(term)) {
    throw new Error(
      `refusing to inline a term that normalizeForLexical could not have produced: ${JSON.stringify(term)}`,
    );
  }
  return term;
}

function quoteTermString(terms) {
  return terms.map(quoteTerm).join(' ');
}

// ----------------------------------------------------- the corpus-N probe

/**
 * THE GUARD THE CORPUS FINGERPRINT CANNOT PROVIDE.
 *
 * Re-reads three real chunks and recomputes `lexicalContent(content, n)` in Node, asserting
 * the stored `content_norm` is byte-equal. A truncation length that changed without a
 * `--all` backfill leaves `nNormed`'s COUNT untouched and only its CONTENT wrong, so the
 * fingerprint gate passes and the measurement silently describes the previous `N`.
 *
 * Three rows, not one: the largest chunk, the smallest non-empty one, and one in between,
 * so a single unlucky chunk whose N=4 and N=5 forms coincide cannot pass this.
 */
async function assertCorpusNormalisedAt(db, tenant, n) {
  const rows = await db.sql(`
select content, content_norm, chunk_index, length(content) as chars
  from (
    (select content, content_norm, chunk_index from public.chunks
      where tenant_id = '${tenant}' and content_norm is not null
      order by length(content) desc, id limit 1)
    union all
    (select content, content_norm, chunk_index from public.chunks
      where tenant_id = '${tenant}' and content_norm is not null and content_norm <> ''
      order by length(content) asc, id limit 1)
    union all
    (select content, content_norm, chunk_index from public.chunks
      where tenant_id = '${tenant}' and content_norm is not null
      order by md5(content_hash) limit 1)
  ) s;`);

  if (rows.length === 0) {
    stop(`tenant ${tenant} has no normalised chunks — run \`npm run lexical:backfill -- --all\` first`);
  }
  for (const row of rows) {
    const expected = lexicalContent(String(row.content ?? ''), n);
    if (expected !== String(row.content_norm ?? '')) {
      console.error('');
      console.error('  ✖ CORPUS-N PROBE FAILED — the stored column was not produced at the N being measured.');
      console.error(`    requested N        ${n}`);
      console.error(`    chunk_index        ${row.chunk_index} (${row.chars} chars)`);
      console.error(`    stored  content_norm  ${truncate(row.content_norm, 90)}`);
      console.error(`    lexicalContent(…, ${n})  ${truncate(expected, 90)}`);
      console.error('');
      console.error('    This is the "both normalised, different N" asymmetry. It is NOT zero — it matches');
      console.error('    wherever the shorter prefix happens to equal the longer — so it looks like it works.');
      console.error('    The corpus fingerprint cannot see it: nNormed\'s count does not move, only its content.');
      console.error('');
      console.error(`    Fix: npm run lexical:backfill -- --all --n ${n} --tenant ${tenant}`);
      console.error('');
      stop('corpus is not normalised at the requested truncation length');
    }
  }
  return rows.length;
}

/**
 * Re-runs the SHIPPED backfill for a truncation length. Spawned rather than reimplemented:
 * a second normalise-and-write path inside this file is exactly the drift
 * `lib/rag/text/lexical.ts` exists to make unreachable, and the backfill carries its own
 * non-vacuity check which is worth running on every pass of the sweep.
 */
function runBackfill(tenant, n) {
  const args = [
    '--import',
    './tests/ts-resolve.mjs',
    '--experimental-strip-types',
    'scripts/lexical-backfill.mjs',
    '--all',
    '--n',
    String(n),
    '--tenant',
    tenant,
  ];
  const res = spawnSync(process.execPath, args, { encoding: 'utf8', cwd: process.cwd() });
  if (res.status !== 0) {
    console.error(res.stdout ?? '');
    console.error(res.stderr ?? '');
    stop(`lexical:backfill --all --n ${n} failed with status ${res.status}`);
  }
  const normalised = /running total (\d+)/g;
  let last = null;
  let m;
  while ((m = normalised.exec(res.stdout ?? '')) !== null) last = m[1];
  return { rows: last === null ? 0 : Number(last), stdout: res.stdout ?? '' };
}

// -------------------------------------------------------------- the one arm

/**
 * ONE ARM, ONE QUERY, DIRECTLY IN SQL. No fusion function is created or called here; the
 * fusion function does not exist yet, and measuring the arm after it exists is exactly what
 * LEX-03 forbids.
 *
 * `RETRIEVAL_TIEBREAK` (`document_id, chunk_index`) is applied at the ordering site in every
 * branch. `ts_rank_cd` produces exact ties routinely at these corpus sizes, and `pg_trgm`'s
 * similarity is a small rational, so an unordered tail is not hypothetical here.
 */
function buildArmSql({ mechanism, terms, bitmask, tenant, documentId, depth }) {
  const tenantLiteral = assertUuid(tenant, 'tenant');
  const docFilter = documentId
    ? `and c.document_id = '${assertUuid(documentId, 'documentId')}'`
    : '';
  const limit = Number.isInteger(depth) && depth > 0 ? depth : DEFAULT_ARM_DEPTH;

  if (mechanism === 'tsrank') {
    if (!ALLOWED_BITMASKS.has(bitmask)) {
      throw new Error(
        `bitmask ${bitmask} is outside the declared space {33, 34}. Bitmask 0 is FORBIDDEN: it ` +
          'applies no length normalisation, so a longer chunk outranks a shorter one mechanically.',
      );
    }
    // websearch_to_tsquery never raises a syntax error and ignores punctuation, so the join
    // has no injection surface even before the term guard. ' or ' is its OR operator, and
    // no emitted term can BE that operator because every term is at least three characters.
    const orJoined = terms.map(quoteTerm).join(' or ');
    return `
with q as (select websearch_to_tsquery('simple', '${orJoined}') as tsq)
select c.id, c.content_hash, c.chunk_index, d.title,
       left(c.content, 160) as excerpt,
       ts_rank_cd(c.content_tsv, (select tsq from q), ${bitmask}) as score
  from public.chunks c
  join public.documents d on d.id = c.document_id
 where c.tenant_id = '${tenantLiteral}' and d.tenant_id = '${tenantLiteral}' and d.status = 'ready'
   and c.content_tsv @@ (select tsq from q)
   ${docFilter}
 order by ts_rank_cd(c.content_tsv, (select tsq from q), ${bitmask}) desc,
          c.document_id, c.chunk_index
 limit ${limit};`;
  }

  if (mechanism === 'trgm') {
    // OPERAND ORDER IS LOAD-BEARING. `a <<% b` asks whether a's trigrams have a
    // strict-word-similar extent IN b, so the QUERY goes on the left and the chunk on the
    // right. Reversed, the semantics invert and the results are garbage that still looks
    // plausible. The threshold is set on the same max:1 session by the caller.
    const qs = quoteTermString(terms);
    return `
select c.id, c.content_hash, c.chunk_index, d.title,
       left(c.content, 160) as excerpt,
       strict_word_similarity('${qs}'::text, c.content_norm) as score
  from public.chunks c
  join public.documents d on d.id = c.document_id
 where c.tenant_id = '${tenantLiteral}' and d.tenant_id = '${tenantLiteral}' and d.status = 'ready'
   and '${qs}'::text <<% c.content_norm
   ${docFilter}
 order by strict_word_similarity('${qs}'::text, c.content_norm) desc,
          c.document_id, c.chunk_index
 limit ${limit};`;
  }

  if (mechanism === 'pgroonga') {
    // `pgroonga_score(tableoid, ctid)` returns 0 for every row unless the row came from a
    // PGroonga index scan in the SAME query — the same silent-zero shape as a tsvector that
    // has lost its positions. The control asserts the score, not the rank alone.
    const orJoined = terms.map(quoteTerm).join(' OR ');
    return `
select c.id, c.content_hash, c.chunk_index, d.title,
       left(c.content, 160) as excerpt,
       pgroonga_score(c.tableoid, c.ctid) as score
  from public.chunks c
  join public.documents d on d.id = c.document_id
 where c.tenant_id = '${tenantLiteral}' and d.tenant_id = '${tenantLiteral}' and d.status = 'ready'
   and c.content_norm &@~ '${orJoined}'
   ${docFilter}
 order by pgroonga_score(c.tableoid, c.ctid) desc,
          c.document_id, c.chunk_index
 limit ${limit};`;
  }

  throw new Error(`unknown mechanism ${JSON.stringify(mechanism)} — expected one of ${MECHANISMS.join(', ')}`);
}

/** Sets whatever session state the mechanism needs, on the max:1 pool the caller opened.
 *  `max: 1` is what makes "set in one query, read in the next" true — copied from
 *  retrieval-verify.mjs and fingerprint.mjs, where it is load-bearing for the same reason. */
async function prepareSession(db, mechanism) {
  if (mechanism === 'trgm') {
    await db.sql(`set pg_trgm.strict_word_similarity_threshold = ${TRGM_THRESHOLD};`);
  }
  if (mechanism === 'pgroonga') {
    await db.sql(`set search_path = public, extensions;`);
    // At a few hundred rows the planner will choose a sequential scan over any index, and a
    // sequential scan makes pgroonga_score return 0 for every row. Forcing the index scan is
    // what gives the third arm a FAIR hearing rather than a rigged one; the same device
    // retrieval-verify.mjs uses to prove the HNSW index is reachable.
    await db.sql(`set enable_seqscan = off;`);
  }
}

async function runArm(db, opts) {
  const rows = await db.sql(buildArmSql(opts));
  return rows.map((r, i) => ({
    rank: i + 1,
    contentSha256: String(r.content_hash ?? ''),
    chunkIndex: r.chunk_index === null || r.chunk_index === undefined ? null : Number(r.chunk_index),
    documentTitle: r.title ?? null,
    score: r.score === null || r.score === undefined ? null : Number(r.score),
    excerpt: truncate(r.excerpt, 160),
  }));
}

// ------------------------------------------------------------- fixtures + docs

function loadFixture(path) {
  const absolute = resolvePath(process.cwd(), path);
  const fixture = JSON.parse(readFileSync(absolute, 'utf8'));
  const pairs = Array.isArray(fixture.pairs) ? fixture.pairs : [];
  if (pairs.length === 0) stop(`${path} has no pairs`);
  return { path, corpus: fixture.corpus ?? null, documentTitle: fixture.document_title ?? null, pairs };
}

async function listReadyDocuments(db, tenant) {
  const rows = await db.sql(`
select id, title from public.documents
 where tenant_id = '${assertUuid(tenant, 'tenant')}' and status = 'ready'
 order by title;`);
  return rows.map((r) => ({ id: String(r.id), title: String(r.title) }));
}

// ------------------------------------------------------------- the measurement

/**
 * One (mechanism, N, bitmask) configuration over one or more fixtures.
 *
 * `rank` on a record is the gold chunk's position within the ARM DEPTH (60) — that is what
 * fusion will see, and it is the definition the complementarity ceiling uses. The projection
 * handed to `recallSummary` nulls any rank beyond `EVAL_REPORT_TOP_K`, so every field that
 * function names (`recallAt`, `mrr`, `mrrAt20`) means exactly what its name says and is
 * directly comparable to `eval/baselines/base-40.json`.
 */
async function measure(db, { mechanism, n, bitmask, depth, tenant, fixtures, documentIds }) {
  await assertCorpusNormalisedAt(db, tenant, n);
  await prepareSession(db, mechanism);

  const records = [];
  let zeroRowQuestions = 0;
  let emptyTermQuestions = 0;

  for (const fixture of fixtures) {
    const documentId = fixture.documentTitle ? documentIds.get(fixture.documentTitle) ?? null : null;
    for (const pair of fixture.pairs) {
      const terms = normalizeForLexical(pair.question, n);
      let rows = [];
      if (terms.length === 0) {
        emptyTermQuestions += 1;
      } else {
        rows = await runArm(db, { mechanism, terms, bitmask, tenant, documentId, depth });
      }
      if (rows.length === 0) zeroRowQuestions += 1;

      const zeroBased = rows.findIndex((r) => r.contentSha256 === pair.expected_content_sha256);
      const rank = zeroBased >= 0 ? zeroBased + 1 : null;

      records.push({
        id: pair.id,
        question: pair.question,
        questionType: pair.question_type ?? null,
        documentTitle: fixture.documentTitle,
        expected_content_sha256: pair.expected_content_sha256 ?? null,
        terms,
        nRows: rows.length,
        rank,
        hitScore: zeroBased >= 0 ? rows[zeroBased].score : null,
        top1: rows[0]?.score ?? null,
        results: rows.filter((r) => r.rank <= EVAL_REPORT_TOP_K),
      });
    }
  }

  const forSummary = records.map((r) => ({
    ...r,
    rank: r.rank !== null && r.rank <= EVAL_REPORT_TOP_K ? r.rank : null,
  }));
  const { summary } = recallSummary(forSummary, {
    k: 5,
    reportTopK: EVAL_REPORT_TOP_K,
    model: `lexical:${mechanism}`,
    dims: null,
  });

  const hitsAtDepth = records.filter((r) => r.rank !== null).length;

  return {
    mechanism,
    n,
    bitmask: mechanism === 'tsrank' ? bitmask : null,
    depth,
    records,
    summary: {
      ...summary,
      mechanism,
      n,
      bitmask: mechanism === 'tsrank' ? bitmask : null,
      armDepth: depth,
      normalizerVersion: LEXICAL_NORMALIZER_VERSION,
      stopwordListSha256: LEXICAL_STOPWORDS_SHA256,
      // The direct detector of the silent-nothing failure. Printed on its own line.
      zeroRowQuestions,
      emptyTermQuestions,
      recallAtDepth: hitsAtDepth / records.length,
      hitsAtDepth,
    },
  };
}

function printRunHeader({ mechanism, n, bitmask, depth, tenant }) {
  console.log('');
  console.log(`  mechanism           ${mechanism}${mechanism === 'tsrank' ? `  (bitmask ${bitmask})` : ''}`);
  console.log(`  truncation N        ${n}`);
  console.log(`  stop-list sha256    ${LEXICAL_STOPWORDS_SHA256}`);
  console.log(`  normaliser version  ${LEXICAL_NORMALIZER_VERSION}`);
  console.log(`  arm depth           ${depth}  (FIXED by 05-SEARCH-SPACE.md)`);
  console.log(`  tenant              ${tenant}`);
  console.log('');
}

function printMeasurement(run) {
  const { summary, records } = run;
  console.log('  id          rank  rows  score     terms');
  console.log('  ' + '-'.repeat(84));
  for (const r of records) {
    const rankCell = r.rank === null ? ' —' : String(r.rank).padStart(2);
    console.log(
      `  ${String(r.id).padEnd(11)} ${rankCell}   ${String(r.nRows).padStart(3)}   ` +
        `${fmt(r.hitScore)}  ${truncate(r.terms.join(' '), 44)}`,
    );
  }
  console.log('');
  for (const cutoff of [1, 5, 10, 20]) {
    console.log(`  recall@${String(cutoff).padEnd(4)} ${summary.recallAt[String(cutoff)].toFixed(3)}`);
  }
  console.log(`  recall@${String(summary.armDepth).padEnd(4)} ${summary.recallAtDepth.toFixed(3)}   (the full arm depth)`);
  console.log(`  MRR        ${summary.mrr.toFixed(3)}   (at @${EVAL_REPORT_TOP_K}: ${summary.mrrAt20.toFixed(3)})`);
  console.log('');
  console.log(`  zero-row questions: ${summary.zeroRowQuestions} of ${records.length}`);
  console.log(
    summary.zeroRowQuestions === records.length
      ? '    THE ARM MATCHED NOTHING AT ALL. This is the silent-nothing failure, caught before fusion.'
      : '    questions for which the arm returned NO rows whatsoever — a matched-nothing arm coalesces',
  );
  if (summary.zeroRowQuestions !== records.length) {
    console.log('    to zero under fusion and produces a ranking identical to pure vector search');
  }
  if (summary.emptyTermQuestions > 0) {
    console.log(`    (${summary.emptyTermQuestions} of those produced no terms at all after normalisation)`);
  }
  console.log('');
}

// ------------------------------------------------------- LEX-04, the control

/**
 * LEX-04. A query copied VERBATIM out of a chunk must retrieve that chunk at rank 1 with a
 * score strictly greater than zero.
 *
 * Both halves matter and they catch different things. The rank catches an arm that ranks
 * wrongly. The non-zero score catches the two silent-zero modes — a tsvector without
 * positional information, and `pgroonga_score` returning 0 because the plan fell back to a
 * sequential scan — either of which produces a fused ranking byte-identical to pure vector
 * search while every count in the pipeline looks healthy.
 *
 * Run for EVERY candidate mechanism and EVERY truncation length, because an N that is
 * symmetric but pathological (everything collapsing to two characters) still satisfies `@@`
 * and would pass a sloppier control.
 *
 * THE QUERY IS TAKEN FROM THE MIDDLE OF THE CHUNK, NOT ITS FIRST WORDS, AND THAT IS A
 * MEASURED CORRECTION RATHER THAN A CONVENIENCE. The chunker carries a deliberate overlap
 * between adjacent chunks (Phase 2, CHUNK-02), so the OPENING words of chunk k are verbatim
 * the CLOSING words of chunk k-1. A control query drawn from that region is genuinely
 * ambiguous between two chunks, and the neighbour winning rank 1 is the arm behaving
 * correctly on an ill-posed question. Measured on this corpus: `MAP_Guidance_BG.pdf` #38
 * opens with "10.6 Форма и съдържание на искането… се подава в писмена форма.", which is
 * character-for-character the tail of #37, and the first-40-words control put #37 at rank 1
 * for `tsrank` and `pgroonga` at every truncation length. Drawing from the middle keeps the
 * assertion at rank 1 exactly as LEX-04 states it, instead of weakening it to "rank <= 3".
 */
async function selectControlChunks(db, tenant) {
  // Restricted to the two documents the FROZEN FIXTURES name. `injection-bg-en.md` is also
  // tagged `bg` and would otherwise supply control chunks from a prompt-injection test file,
  // which is not what "spread across both Bulgarian documents" means here.
  const titles = CONTROL_DOCUMENT_TITLES.map((t) => `'${t.replace(/'/g, "''")}'`).join(', ');
  const rows = await db.sql(`
select c.content_hash, c.chunk_index, c.content, d.title, length(c.content) as chars
  from public.chunks c
  join public.documents d on d.id = c.document_id
 where c.tenant_id = '${assertUuid(tenant, 'tenant')}' and d.tenant_id = '${assertUuid(tenant, 'tenant')}'
   and d.status = 'ready' and d.title in (${titles})
 order by c.content_hash;`);

  if (rows.length < CONTROL_CHUNKS) {
    stop(`the eval tenant holds only ${rows.length} Bulgarian chunk(s) — need at least ${CONTROL_CHUNKS}`);
  }

  const bySize = [...rows].sort((a, z) => Number(a.chars) - Number(z.chars));
  const picked = new Map();
  const take = (row) => picked.set(String(row.content_hash), row);
  take(bySize[0]);
  take(bySize[bySize.length - 1]);

  const rng = mulberry32(CONTROL_SEED);
  const pool = rows.filter((r) => !picked.has(String(r.content_hash)));
  // Fisher-Yates over the content-hash-ordered pool, so the draw is a pure function of the
  // seed and the corpus rather than of row order in the plan.
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  for (const row of pool) {
    if (picked.size >= CONTROL_CHUNKS) break;
    take(row);
  }

  // Spread across BOTH Bulgarian documents. If the draw happened to land in one, swap the
  // last random pick for the first pool row from the missing document.
  const pickedTitles = new Set([...picked.values()].map((r) => r.title));
  const allTitles = new Set(rows.map((r) => r.title));
  for (const title of allTitles) {
    if (pickedTitles.has(title)) continue;
    const replacement = pool.find((r) => r.title === title && !picked.has(String(r.content_hash)));
    if (!replacement) continue;
    const droppable = [...picked.keys()].slice(2);
    if (droppable.length === 0) break;
    picked.delete(droppable[droppable.length - 1]);
    take(replacement);
  }

  return [...picked.values()].map((r) => ({
    contentHash: String(r.content_hash),
    chunkIndex: Number(r.chunk_index),
    content: String(r.content),
    title: String(r.title),
    chars: Number(r.chars),
    label: `${docLabel(String(r.title))}#${r.chunk_index}`,
  }));
}

/**
 * `CONTROL_QUERY_WORDS` VERBATIM words taken from the MIDDLE of the chunk, handed to the arm
 * unchanged. The arm then normalises them with the same function that produced the column,
 * which is the whole point of the control.
 *
 * The midpoint, not the head: the chunker's carried overlap makes a chunk's opening words
 * verbatim identical to its predecessor's closing words, so a head-drawn query has two
 * legitimate rank-1 answers. See `selectControlChunks`' docblock for the measurement.
 */
function controlQuery(content) {
  const words = content.split(/\s+/).filter((w) => w !== '');
  const start = Math.max(0, Math.floor((words.length - CONTROL_QUERY_WORDS) / 2));
  return words.slice(start, start + CONTROL_QUERY_WORDS).join(' ');
}

/**
 * `timeBoxed` names the mechanisms held to the STRICTER drop rule.
 *
 *   ordinary mechanism  dropped only when it fails at EVERY chunk of an N — that is the
 *                       "this mechanism cannot see its own content" signal.
 *   time-boxed          dropped on ANY control failure. `05-SEARCH-SPACE.md` § 2 and the
 *                       plan both say it in the same words for PGroonga: run the control
 *                       first, and if it does not come back at rank 1, drop the extension
 *                       and the index and move on. The time-box is not softened, and a
 *                       mechanism kept on 13 of 15 because the other two were "close" is
 *                       exactly the softening it forbids.
 */
async function runControl(db, { tenant, mechanisms, depth, timeBoxed = new Set() }) {
  const results = [];
  const dropped = new Map();

  for (const n of SWEEP_N) {
    const backfill = runBackfill(tenant, n);
    console.log(`  backfilled ${backfill.rows} chunk(s) at N=${n}`);
    await assertCorpusNormalisedAt(db, tenant, n);
    const chunks = await selectControlChunks(db, tenant);

    for (const mechanism of mechanisms) {
      if (dropped.has(mechanism)) continue;
      await prepareSession(db, mechanism);
      for (const chunk of chunks) {
        const query = controlQuery(chunk.content);
        const terms = normalizeForLexical(query, n);
        let rows = [];
        let error = null;
        try {
          rows = await runArm(db, {
            mechanism,
            terms,
            bitmask: 33,
            tenant,
            documentId: null, // unscoped, deliberately: the control must beat the whole corpus
            depth,
          });
        } catch (err) {
          error = err?.message ?? String(err);
        }
        const zeroBased = rows.findIndex((r) => r.contentSha256 === chunk.contentHash);
        const rank = zeroBased >= 0 ? zeroBased + 1 : null;
        const score = zeroBased >= 0 ? rows[zeroBased].score : null;
        const pass = rank === 1 && typeof score === 'number' && score > 0;
        results.push({
          mechanism,
          n,
          chunk: chunk.label,
          chunkContentHash: chunk.contentHash,
          documentTitle: chunk.title,
          chars: chunk.chars,
          nTerms: terms.length,
          nRows: rows.length,
          rank,
          score,
          verdict: error ? 'ERROR' : pass ? 'PASS' : 'FAIL',
          // Recorded on EVERY row, not only on failures: when the control does fail, the
          // first question is always "what beat it, and did that chunk contain the query
          // verbatim?" — because the chunker's carried overlap makes the answer "yes"
          // possible without anything being wrong with the arm. Answering it in the
          // committed record is the difference between a named finding and a mystery.
          rank1: rows[0]
            ? { chunk: `${docLabel(rows[0].documentTitle)}#${rows[0].chunkIndex}`, score: rows[0].score }
            : null,
          error,
        });
      }
      const mine = results.filter((r) => r.mechanism === mechanism && r.n === n);
      const failures = mine.filter((r) => r.verdict !== 'PASS');
      if (timeBoxed.has(mechanism) && failures.length > 0) {
        const detail = failures
          .map((f) => `${f.chunk} came back at rank ${f.rank ?? '—'} behind ${f.rank1?.chunk ?? '?'}`)
          .join('; ');
        dropped.set(
          mechanism,
          `time-boxed, and it failed the positive control at N=${n}: ${detail}. ` +
            'The rule is "if it does not come back at rank 1, drop it and move on" — a mechanism ' +
            'kept because the other configurations were close is the softening that rule forbids.',
        );
        console.log(`  ✖ ${mechanism} DROPPED (time-box) — ${detail}`);
      } else if (failures.length === mine.length) {
        dropped.set(mechanism, `failed the positive control at N=${n} on all ${mine.length} chunks`);
        console.log(`  ✖ ${mechanism} DROPPED — ${dropped.get(mechanism)}`);
      }
    }
  }

  // A dropped mechanism's rows are moved OUT of the surviving matrix and kept in full, so
  // `results` is the matrix LEX-04 asserts over and nothing is hidden by the separation.
  return {
    results: results.filter((r) => !dropped.has(r.mechanism)),
    droppedResults: results.filter((r) => dropped.has(r.mechanism)),
    dropped,
  };
}

function printControlTable(results) {
  console.log('  mechanism   N   chunk        rows  rank   score        verdict');
  console.log('  ' + '-'.repeat(70));
  for (const r of results) {
    console.log(
      `  ${r.mechanism.padEnd(11)} ${r.n}   ${r.chunk.padEnd(12)} ${String(r.nRows).padStart(4)}  ` +
        `${(r.rank === null ? '—' : String(r.rank)).padStart(4)}   ${fmt(r.score, 6).padEnd(10)}   ${r.verdict}`,
    );
  }
  console.log('');
}

// ------------------------------------------------ LEX-06 sweep + LEX-03 ceiling

function configurationsFor(mechanism) {
  const out = [];
  for (const n of SWEEP_N) {
    if (mechanism === 'tsrank') {
      for (const bitmask of SWEEP_BITMASKS) out.push({ mechanism, n, bitmask });
    } else {
      out.push({ mechanism, n, bitmask: null });
    }
  }
  return out;
}

/**
 * LEX-03, the most decision-relevant number in this plan.
 *
 * NO FUSION CAN EXCEED THE CEILING. RRF reorders candidates; it cannot invent one. A gold
 * chunk that is in neither arm's top 5 can only enter the fused top 5 by displacing
 * something, and it is not in the fused list to displace anything with.
 *
 * THE HONEST CAVEAT. The arm is measured within its DECLARED ARM DEPTH of 60, so a gold
 * chunk at lexical rank 61 reads here as "absent from the lexical arm". That is the right
 * definition for this purpose — it is what fusion will see — but it is not the same claim as
 * "the lexical arm cannot find it at all".
 */
function complementarity(lexicalRecords, baseline) {
  const vectorRank = new Map(baseline.records.map((r) => [r.id, r.rank]));
  const ids = lexicalRecords.map((r) => r.id);
  const missing = ids.filter((id) => !vectorRank.has(id));
  if (missing.length > 0) {
    stop(
      `the lexical run and ${VECTOR_BASELINE} do not describe the same questions — ` +
        `${missing.length} id(s) absent from the baseline: ${missing.slice(0, DIAGNOSTIC_ID_CAP).join(', ')}`,
    );
  }

  const inLex = new Set();
  const inVec = new Set();
  for (const r of lexicalRecords) {
    if (r.rank !== null && r.rank <= 5) inLex.add(r.id);
    const vr = vectorRank.get(r.id);
    if (vr !== null && vr !== undefined && vr <= 5) inVec.add(r.id);
  }
  const either = new Set([...inLex, ...inVec]);
  const n = lexicalRecords.length;

  return {
    n,
    lexicalRecallAt5: inLex.size / n,
    vectorRecallAt5: inVec.size / n,
    ceiling: either.size / n,
    bothIds: ids.filter((id) => inLex.has(id) && inVec.has(id)),
    lexicalOnlyIds: ids.filter((id) => inLex.has(id) && !inVec.has(id)),
    vectorOnlyIds: ids.filter((id) => inVec.has(id) && !inLex.has(id)),
    neitherIds: ids.filter((id) => !either.has(id)),
    // Set by the caller from the run's own declared depth, so the caveat above travels with
    // the numbers rather than living only in prose.
    armDepth: null,
  };
}

// ----------------------------------------------------------------------- main

let db = null;

async function main() {
  for (const key of REQUIRED_ENV) {
    if (!process.env[key]) stop(`${key} is not set (checked the environment and .env.local)`);
  }
  if (!MECHANISMS.includes(MECHANISM)) {
    stop(`--mechanism must be one of ${MECHANISMS.join(', ')}, got ${JSON.stringify(MECHANISM)}\n${USAGE}`);
  }
  if (!Number.isInteger(DEPTH) || DEPTH < 1) stop(`--depth must be a positive integer, got ${DEPTH}`);

  const tenant = resolveTenant();
  db = await openDatabase();

  console.log('\neval:lexical — ONE ARM, measured alone, before any fusion function exists');
  console.log('  nothing here is scored as a recall@5 GATE measurement; gate-runs.md is not touched');

  const documents = await listReadyDocuments(db, tenant);
  const documentIds = new Map(documents.map((d) => [d.title, d.id]));

  // ------------------------------------------------------------- LEX-04
  if (POSITIVE_CONTROL) {
    const mechanisms = MECHANISMS.filter((m) => m !== 'pgroonga' || !NO_PGROONGA);
    console.log(`  mode       positive control (LEX-04)`);
    console.log(`  mechanisms ${mechanisms.join(', ')}`);
    console.log(`  chunks     ${CONTROL_CHUNKS}, selected with fixed seed ${CONTROL_SEED}`);
    console.log(`  chunk pool ${CONTROL_DOCUMENT_TITLES.join(', ')}`);
    console.log(`  query      the verbatim MIDDLE ${CONTROL_QUERY_WORDS} words of each chunk, unscoped by document`);
    console.log('             (the middle, not the head: the chunker\'s carried overlap makes a chunk\'s');
    console.log('              opening words verbatim identical to its predecessor\'s closing words)');
    console.log(`  time-boxed ${[...TIME_BOXED].join(', ')} — dropped on ANY control failure`);
    console.log('');

    const pgroongaPrepared = mechanisms.includes('pgroonga') ? await preparePgroonga(db) : null;
    const live = mechanisms.filter((m) => m !== 'pgroonga' || pgroongaPrepared?.ok);

    const { results, droppedResults, dropped } = await runControl(db, {
      tenant,
      mechanisms: live,
      depth: DEPTH,
      timeBoxed: TIME_BOXED,
    });
    printControlTable([...results, ...droppedResults]);

    // The corpus is left at the shipped constant no matter how the control went, so an
    // interrupted run cannot leave a foreign N in the column with nothing saying so.
    runBackfill(tenant, LEXICAL_TRUNCATION_N);
    await assertCorpusNormalisedAt(db, tenant, LEXICAL_TRUNCATION_N);
    console.log(`  corpus restored to the shipped LEXICAL_TRUNCATION_N = ${LEXICAL_TRUNCATION_N}`);

    let pgroongaOutcome = pgroongaPrepared;
    if (mechanisms.includes('pgroonga')) {
      const survived = pgroongaPrepared?.ok && !dropped.has('pgroonga');
      pgroongaOutcome = { ...(pgroongaPrepared ?? {}), survived };
      if (!survived) {
        const removal = await dropPgroonga(db);
        pgroongaOutcome.removed = removal;
      }
    }

    const failures = results.filter((r) => r.verdict !== 'PASS' && !dropped.has(r.mechanism));
    const out = {
      ranAt: new Date().toISOString(),
      kind: 'positive-control',
      tenantId: tenant,
      seed: CONTROL_SEED,
      controlQueryWords: CONTROL_QUERY_WORDS,
      armDepth: DEPTH,
      normalizerVersion: LEXICAL_NORMALIZER_VERSION,
      stopwordListSha256: LEXICAL_STOPWORDS_SHA256,
      controlQueryPosition: 'middle',
      controlDocumentTitles: CONTROL_DOCUMENT_TITLES,
      timeBoxed: [...TIME_BOXED],
      mechanismsAttempted: mechanisms,
      dropped: Object.fromEntries(dropped),
      pgroonga: pgroongaOutcome,
      // The surviving mechanisms' matrix. Every row here is asserted at rank 1 with a score
      // strictly greater than zero — that IS LEX-04.
      results,
      // Kept in full beside it, so a dropped mechanism's evidence is committed rather than
      // discarded. Separated, not hidden: a FAIL row inside `results` would make the
      // assertion above unstateable, and deleting the row would make the drop unauditable.
      droppedResults,
    };
    if (JSON_OUT) {
      writeFileSync(resolvePath(process.cwd(), JSON_OUT), `${JSON.stringify(out, null, 2)}\n`, 'utf8');
      console.log(`  wrote ${JSON_OUT}`);
    }

    const surviving = [...new Set(results.map((r) => r.mechanism))].filter((m) => !dropped.has(m));
    console.log('');
    console.log(`  surviving mechanisms: ${surviving.length === 0 ? '(none)' : surviving.join(', ')}`);
    for (const [mechanism, why] of dropped) console.log(`  dropped: ${mechanism} — ${why}`);
    console.log('');

    if (surviving.length === 0) {
      console.error('  ✖ EVERY MECHANISM FAILED THE CONTROL AT EVERY N.');
      console.error('    The lexical storage is not matching its own content. That is a defect in the');
      console.error('    normaliser or in the backfill, NOT a measurement of retrieval quality.');
      console.error('');
      stop('every mechanism failed the positive control');
    }
    if (failures.length > 0) {
      console.error(`  ✖ ${failures.length} control configuration(s) failed on a mechanism that was NOT dropped.`);
      for (const f of failures.slice(0, DIAGNOSTIC_ID_CAP)) {
        console.error(`    ${f.mechanism} N=${f.n} ${f.chunk}: rank ${f.rank ?? '—'}, score ${fmt(f.score, 6)}`);
      }
      console.error('');
      stop('positive control failed');
    }
    console.log(`  CONTROL PASS on ${results.length} rows.`);
    console.log('');
    return;
  }

  // ------------------------------------------------------- LEX-06 + LEX-03
  if (SWEEP) {
    const control = readControlOrStop();
    const surviving = MECHANISMS.filter(
      (m) => control.mechanismsAttempted.includes(m) && !control.dropped[m],
    );
    if (surviving.length === 0) stop('no mechanism survived the positive control — there is nothing to sweep');

    const fixtures = FROZEN_FIXTURES.map(loadFixture);
    const baseline = JSON.parse(readFileSync(resolvePath(process.cwd(), VECTOR_BASELINE), 'utf8'));

    console.log(`  mode       sweep (LEX-06) + complementarity ceiling (LEX-03)`);
    console.log(`  surviving  ${surviving.join(', ')}`);
    console.log(`  fixtures   ${fixtures.map((f) => f.path).join(', ')}`);
    console.log(`  selection  MRR first, recall@10 as the tiebreak. NEVER recall@5 — that is reserved`);
    console.log(`             for gating (D-11) and is reported in this file's JSON only.`);
    console.log('');

    const sweep = [];
    const runs = new Map();
    for (const n of SWEEP_N) {
      // OBLIGATION FROM 05-07, AND IT IS NOT OPTIONAL. A change to N requires re-normalising
      // content_norm wholesale. Forgetting it produces the "both normalised, different N"
      // asymmetry, which matches sporadically and looks like it works.
      const backfill = runBackfill(tenant, n);
      console.log(`  backfilled ${backfill.rows} chunk(s) at N=${n}  (stop-list ${LEXICAL_STOPWORDS_SHA256.slice(0, 12)}…)`);
      for (const mechanism of surviving) {
        for (const cfg of configurationsFor(mechanism).filter((c) => c.n === n)) {
          const run = await measure(db, {
            mechanism,
            n,
            bitmask: cfg.bitmask ?? 33,
            depth: DEPTH,
            tenant,
            fixtures,
            documentIds,
          });
          const key = `${mechanism}|${n}|${cfg.bitmask ?? '-'}`;
          runs.set(key, run);
          sweep.push({
            key,
            mechanism,
            n,
            bitmask: cfg.bitmask,
            mrr: run.summary.mrrAt20,
            mrrAt5: run.summary.mrr,
            recallAt10: run.summary.recallAt['10'],
            recallAt20: run.summary.recallAt['20'],
            recallAtDepth: run.summary.recallAtDepth,
            // Present because the ceiling below is unstateable without it. NOT the sweep's
            // criterion, and never printed as its headline.
            recallAt5: run.summary.recallAt['5'],
            zeroRowQuestions: run.summary.zeroRowQuestions,
            stopwordListSha256: LEXICAL_STOPWORDS_SHA256,
            // THE PER-QUESTION RANKS FOR EVERY CONFIGURATION, NOT ONLY THE WINNER.
            // At n=40 the whole sweep spans a couple of questions' worth of MRR, and the
            // difference between "a real effect" and "one question moved four places" is
            // not visible in an aggregate. Committing the ranks is what lets the choice of
            // truncation length be read as a measurement instead of taken on trust — and it
            // is what makes "this was a noise tie" a checkable claim rather than a hedge.
            ranks: Object.fromEntries(run.records.map((r) => [r.id, r.rank])),
            nRows: Object.fromEntries(run.records.map((r) => [r.id, r.nRows])),
          });
        }
      }
    }

    console.log('');
    console.log('  mechanism   N   bitmask   MRR      recall@10   zero-row questions');
    console.log('  ' + '-'.repeat(66));
    for (const r of sweep) {
      console.log(
        `  ${r.mechanism.padEnd(11)} ${r.n}   ${String(r.bitmask ?? '—').padEnd(7)}   ` +
          `${r.mrr.toFixed(4)}   ${r.recallAt10.toFixed(4)}      ${r.zeroRowQuestions}`,
      );
    }
    console.log('');

    // MRR first, recall@10 as the tiebreak. Never recall@5.
    const ranked = [...sweep].sort(
      (a, z) => z.mrr - a.mrr || z.recallAt10 - a.recallAt10 || a.n - z.n || (a.key < z.key ? -1 : 1),
    );
    const winner = ranked[0];
    const runnerUp = ranked[1] ?? null;
    console.log(`  winner     ${winner.mechanism} N=${winner.n} bitmask=${winner.bitmask ?? '—'}  MRR ${winner.mrr.toFixed(4)}`);
    if (runnerUp) {
      console.log(
        `  runner-up  ${runnerUp.mechanism} N=${runnerUp.n} bitmask=${runnerUp.bitmask ?? '—'}  ` +
          `MRR ${runnerUp.mrr.toFixed(4)}  (ΔMRR ${(winner.mrr - runnerUp.mrr).toFixed(4)})`,
      );
    }
    console.log('');

    const winningRun = runs.get(winner.key);
    const comp = complementarity(winningRun.records, baseline);
    comp.armDepth = DEPTH;

    const baselineRecallAt5 = baseline.summary.recallAt['5'];
    if (Math.abs(comp.vectorRecallAt5 - baselineRecallAt5) > 1e-9) {
      stop(
        `vectorRecallAt5 (${comp.vectorRecallAt5}) disagrees with ${VECTOR_BASELINE}'s own recall@5 ` +
          `(${baselineRecallAt5}) — the two arms are being read from different corpora`,
      );
    }
    if (comp.ceiling < comp.lexicalRecallAt5 - 1e-9 || comp.ceiling < comp.vectorRecallAt5 - 1e-9) {
      stop('the ceiling came out below an arm, which is arithmetically impossible — this is a join bug');
    }

    console.log(`  lexical-arm recall@5        ${comp.lexicalRecallAt5.toFixed(3)}   (${Math.round(comp.lexicalRecallAt5 * comp.n)}/${comp.n})`);
    console.log(`  vector-arm  recall@5        ${comp.vectorRecallAt5.toFixed(3)}   (${Math.round(comp.vectorRecallAt5 * comp.n)}/${comp.n})   = the committed baseline`);
    console.log(`  COMPLEMENTARITY CEILING     ${comp.ceiling.toFixed(3)}   (${Math.round(comp.ceiling * comp.n)}/${comp.n})`);
    console.log(
      comp.ceiling >= 0.75
        ? '    NO FUSION CAN EXCEED THIS. It clears the 0.75 gate, so a perfectly weighted fusion is'
        : '    NO FUSION CAN EXCEED THIS. It is BELOW the 0.75 gate, so no amount of RRF tuning reaches',
    );
    console.log(
      comp.ceiling >= 0.75
        ? '    arithmetically capable of the gate — which is not the same as achieving it.'
        : '    it, and D-12 (the reranker) or D-13 (the honest close) applies immediately.',
    );
    console.log(`  lexical-only wins           ${comp.lexicalOnlyIds.length}  ${comp.lexicalOnlyIds.join(', ') || '(none)'}`);
    console.log(`  vector-only wins            ${comp.vectorOnlyIds.length}  ${comp.vectorOnlyIds.join(', ') || '(none)'}`);
    console.log(`  both arms                   ${comp.bothIds.length}`);
    console.log(`  neither arm                 ${comp.neitherIds.length}  ${comp.neitherIds.join(', ') || '(none)'}`);
    console.log('');
    console.log(`  arm depth ${DEPTH}: a gold chunk at lexical rank ${DEPTH + 1} reads above as "absent from the`);
    console.log('  lexical arm". That is what fusion will see, and it is NOT the same claim as "the');
    console.log('  lexical arm cannot find it at all".');
    console.log('');

    runBackfill(tenant, LEXICAL_TRUNCATION_N);
    await assertCorpusNormalisedAt(db, tenant, LEXICAL_TRUNCATION_N);
    console.log(`  corpus restored to the shipped LEXICAL_TRUNCATION_N = ${LEXICAL_TRUNCATION_N}`);
    if (winner.n !== LEXICAL_TRUNCATION_N) {
      console.log(`  NOTE: the sweep chose N=${winner.n}. Set LEXICAL_TRUNCATION_N and re-run the backfill.`);
    }
    console.log('');

    const out = {
      ranAt: new Date().toISOString(),
      kind: 'lexical-sweep',
      tenantId: tenant,
      armDepth: DEPTH,
      normalizerVersion: LEXICAL_NORMALIZER_VERSION,
      stopwordListSha256: LEXICAL_STOPWORDS_SHA256,
      shippedTruncationN: LEXICAL_TRUNCATION_N,
      selectionRule: 'MRR first, recall@10 as the tiebreak. recall@5 is NEVER the criterion — it is reserved for gating (D-11).',
      survivingMechanisms: surviving,
      droppedMechanisms: control.dropped,
      fixtures: fixtures.map((f) => ({ path: f.path, documentTitle: f.documentTitle, pairs: f.pairs.length })),
      vectorBaseline: {
        file: VECTOR_BASELINE,
        recallAt5: baselineRecallAt5,
        corpusFingerprint: baseline.corpusFingerprint?.hex ?? null,
      },
      sweep,
      winner,
      runnerUp,
      complementarity: comp,
      winningRunRecords: winningRun.records.map((r) => ({
        id: r.id,
        documentTitle: r.documentTitle,
        questionType: r.questionType,
        terms: r.terms,
        nRows: r.nRows,
        lexicalRank: r.rank,
        lexicalScore: r.hitScore,
        vectorRank: baseline.records.find((b) => b.id === r.id)?.rank ?? null,
      })),
      winningRunSummary: winningRun.summary,
    };
    if (JSON_OUT) {
      writeFileSync(resolvePath(process.cwd(), JSON_OUT), `${JSON.stringify(out, null, 2)}\n`, 'utf8');
      console.log(`  wrote ${JSON_OUT}\n`);
    }
    return;
  }

  // ------------------------------------------------------- a single arm run
  const n = N_ARG === null ? LEXICAL_TRUNCATION_N : Number(N_ARG);
  if (!SWEEP_N.includes(n)) stop(`--n must be one of ${SWEEP_N.join(', ')}, got ${JSON.stringify(N_ARG)}`);

  const fixtures = (FIXTURE_ARGS.length > 0 ? FIXTURE_ARGS : FROZEN_FIXTURES).map(loadFixture);
  if (MECHANISM === 'pgroonga') {
    const prepared = await preparePgroonga(db);
    if (!prepared.ok) stop(`pgroonga is not usable on this project: ${prepared.error}`);
  }
  printRunHeader({ mechanism: MECHANISM, n, bitmask: BITMASK, depth: DEPTH, tenant });
  for (const f of fixtures) {
    console.log(`  fixture    ${f.path}  (${f.pairs.length} pairs, scoped to ${f.documentTitle ?? 'the whole corpus'})`);
  }
  console.log('');

  const run = await measure(db, {
    mechanism: MECHANISM,
    n,
    bitmask: BITMASK,
    depth: DEPTH,
    tenant,
    fixtures,
    documentIds,
  });
  printMeasurement(run);

  if (JSON_OUT) {
    const out = {
      ranAt: new Date().toISOString(),
      kind: 'lexical-arm',
      tenantId: tenant,
      fixtures: fixtures.map((f) => ({ path: f.path, documentTitle: f.documentTitle, pairs: f.pairs.length })),
      summary: run.summary,
      records: run.records,
    };
    writeFileSync(resolvePath(process.cwd(), JSON_OUT), `${JSON.stringify(out, null, 2)}\n`, 'utf8');
    console.log(`  wrote ${JSON_OUT}\n`);
  }
}

// ------------------------------------------------------------ pgroonga, time-boxed

/**
 * LEX-05's third arm, and the ONLY one that must earn its keep inside one session.
 *
 * Probe P5 (`05-PLATFORM-PROBES.md`) measured that PGroonga bigram-splits Cyrillic — 44
 * tokens for `договорът за възлагане на обществена поръчка`, 33 of them two-character
 * Cyrillic pairs — which is what keeps this arm alive long enough to be tested at all. It is
 * NOT what makes it the winning arm; the positive control decides that.
 *
 * The extension is installed on the hosted project by 05-04's probe run and no migration
 * declares it. This plan owes the reconciling decision, and it is made in one direction or
 * the other before this file exits: adopted, or dropped from the hosted project.
 */
async function preparePgroonga(db) {
  try {
    await db.sql(`create extension if not exists pgroonga with schema extensions;`);
    await db.sql(`set search_path = public, extensions;`);
    await db.sql(
      `create index if not exists chunks_content_norm_pgroonga_idx on public.chunks using pgroonga (content_norm);`,
    );
    const [row] = await db.sql(
      `select extversion from pg_extension where extname = 'pgroonga';`,
    );
    console.log(`  pgroonga   ${row?.extversion ?? '?'} — index chunks_content_norm_pgroonga_idx created for the time-boxed session`);
    return { ok: true, version: row?.extversion ?? null, indexCreated: true };
  } catch (err) {
    console.log(`  pgroonga   unavailable: ${err?.message ?? err}`);
    return { ok: false, error: String(err?.message ?? err) };
  }
}

/** The other half of the time-box. Dropping the extension takes the index with it and
 *  reconciles the schema drift 05-04's probe created, which 05-07 deliberately left open
 *  for this plan to decide. */
async function dropPgroonga(db) {
  try {
    await db.sql(`drop index if exists public.chunks_content_norm_pgroonga_idx;`);
    await db.sql(`drop extension if exists pgroonga cascade;`);
    const rows = await db.sql(`select extversion from pg_extension where extname = 'pgroonga';`);
    const gone = rows.length === 0;
    console.log(
      gone
        ? '  pgroonga   DROPPED from the hosted project — the 05-04 probe drift is reconciled'
        : '  pgroonga   drop did not take effect; the extension is still installed',
    );
    return { dropped: gone };
  } catch (err) {
    console.log(`  pgroonga   drop failed: ${err?.message ?? err}`);
    return { dropped: false, error: String(err?.message ?? err) };
  }
}

function readControlOrStop() {
  const path = resolvePath(process.cwd(), 'eval/baselines/lexical-control.json');
  let control;
  try {
    control = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    stop(
      'eval/baselines/lexical-control.json is missing. The sweep is GATED on the positive control: ' +
        'run `npm run eval:lexical -- --positive-control --json eval/baselines/lexical-control.json` first. ' +
        'A sweep over an arm that has not been shown to match anything measures nothing.',
    );
  }
  if (!Array.isArray(control.results) || control.results.length === 0) {
    stop('eval/baselines/lexical-control.json carries no results');
  }
  return control;
}

main()
  .catch((err) => {
    if (!(err instanceof StopRun)) {
      console.error('\n  FAIL  eval:lexical aborted');
      console.error(`        ${err?.message ?? err}`);
      if (err?.cause) console.error('        cause:', err.cause);
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    if (db) await db.close().catch(() => {});
  });

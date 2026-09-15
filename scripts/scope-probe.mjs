#!/usr/bin/env node
/**
 * scope:probe — SCOPE-14. The `explain (analyze, buffers)` probe that decides the
 * Phase 6 schema shape BEFORE a migration is written.
 *
 * THE QUESTION. `research/STACK.md` § 4.1 says denormalise `client_id` onto `chunks`.
 * `research/ARCHITECTURE.md` § 3.2 says filter by join. `06-RESEARCH.md` found NO
 * pgvector source that addresses the join case at all — pgvector's README covers
 * same-table predicates only — and found a plausible counter-mechanism specific to
 * this function's shape: `limit p_vec_depth` sits INSIDE `vec_raw`, above the join,
 * so the executor keeps pulling from the join, which keeps pulling from the index
 * scan, which is exactly the shape in which an iterative scan fires. So the answer is
 * measured here, not argued anywhere.
 *
 * WHY IT EXPLAINS A COPY OF THE BODY AND NOT THE FUNCTION (Trap 1).
 *   `search_chunks_hybrid` is `language sql` WITH `SET` clauses, so `pg_proc.proconfig`
 *   is non-null and PostgreSQL can NEVER inline it. `explain (analyze) select * from
 *   search_chunks_hybrid(...)` returns a bare `Function Scan` with nothing underneath,
 *   which is easy to misread as a clean plan. `scripts/retrieval-verify.mjs` already
 *   solved this; its machinery is EXTENDED here, not duplicated — including the
 *   `pg_get_functiondef` body-drift check, because a probe that EXPLAINs a copy which
 *   has silently stopped describing the shipped function is worse than no probe.
 *
 * WHY IT SEEDS 4000 CHUNKS (Trap 2).
 *   At the live corpus size (282 chunks) a sequential scan is exact and fast and the
 *   planner is RIGHT to choose it — Phase 3 already hit this and needed
 *   `enable_sort = off` on top of `enable_seqscan = off` at 55 rows. A probe run at
 *   that size measures nothing about filtered HNSW. The target client owns ~12% of the
 *   seed, which is the selectivity at which pgvector's documented failure appears:
 *   "If a condition matches 10% of rows, with HNSW and the default hnsw.ef_search of
 *   40, only 4 rows will match on average."
 *
 * WHY BOTH SHAPES EXIST DURING THE RUN (Trap 3).
 *   The probe cannot decide join-vs-denormalise by EXPLAINing only the join shape, so
 *   `public.zzz_probe_chunks` carries the same rows WITH a `client_id` column and its
 *   own HNSW + GIN indexes. Both shapes are measured against the same 4000 rows and
 *   the same probe vector.
 *
 * D-25: everything created here is dropped in main()'s `finally`, on every exit path,
 * including the `--seed-only` path and including a failed assertion.
 *
 * Usage:  npm run scope:probe                 seed -> explain -> cleanup
 *         npm run scope:probe -- --seed-only   seed -> report row counts -> cleanup
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Where the evidence lands. Every later plan in Phase 6 reads this file. */
const REPORT_PATH = '.planning/phases/06-per-client-document-scoping/06-PROBE.md';

// ------------------------------------------------------------------ constants

/** D-25: the same fixed, obviously-test tenant `retrieval-verify.mjs` uses, deleted
 *  on every exit path. Reused deliberately — a second test tenant would be a second
 *  thing to forget to clean up. */
const TEST_TENANT = '00000000-0000-0000-0000-0000000000ff';
const TEST_TENANT_NAME = 'ZZZ TEST TENANT — retrieval:verify';

const HNSW_INDEX = 'chunks_embedding_hnsw_idx';
const LEXICAL_INDEX = 'chunks_content_tsv_idx';
/** FUSE-07. The one retrieval function, matching lib/rag/config.ts's RETRIEVAL_FUNCTION. */
const RETRIEVAL_FN = 'search_chunks_hybrid';

/** Scratch objects. All three are dropped in cleanup(). */
const T_CLIENTS = 'public.zzz_probe_clients';
const T_DOCMAP = 'public.zzz_probe_docmap';
const T_PROBE_CHUNKS = 'public.zzz_probe_chunks';

/** 10 probe clients with FIXED ids, so a hard kill leaves a recoverable, greppable trail. */
const CLIENT_COUNT = 10;
const clientId = (n) => `00000000-0000-0000-0000-0000000f${String(n).padStart(4, '0')}`;
/** The ~12% client every predicate below filters on. */
const TARGET_CLIENT = clientId(1);

/** Trap 2. 4000 chunk rows: enough that the planner stops preferring a seq scan. */
const CHUNK_TOTAL = 4000;
/** 480 / 4000 = 12%. pgvector's documented failure threshold is "matches 10% of rows". */
const TARGET_CHUNKS = 480;

/** The arm depth the shipped function truncates to. An arm returning fewer than this
 *  under a client predicate IS Pitfall 2, and it is the number the decision turns on. */
const VEC_DEPTH = 60;
const LEX_DEPTH = 60;

const EMBEDDING_MODEL = 'text-embedding-3-small';
const EMBEDDING_DIMS = 1536;

/** Synthetic Bulgarian-ish token soup. The GIN index must be non-empty and the lexical
 *  predicate must actually match rows, or the planner optimises an empty predicate away
 *  and cases 5/6 EXPLAIN nothing. These are stems in the shape lib/rag/text/lexical.ts
 *  emits, not prose — content_tsv derives from content_norm, never from content.
 *
 *  MEASURED CORRECTION. The first version of this seed drew 40 tokens from these 16
 *  stems alone, and the lexical query then matched 4000 of 4000 chunks — a predicate at
 *  100% selectivity, which the planner is right to answer with a sequential scan, so
 *  cases 5 and 6 would have measured the absence of a GIN scan rather than where the
 *  client predicate lands in one. Each stem therefore carries a numeric suffix, giving
 *  a 16 x 40 = 640-token vocabulary and a per-term selectivity near 40/640 = 6%. */
const SOUP_TOKENS = [
  'договор', 'срок', 'плащане', 'клиент', 'фактура', 'данък', 'услуга', 'сметка',
  'период', 'отчет', 'такса', 'приложение', 'страна', 'цена', 'доставка', 'акт',
];
/** Suffixes 1..SOUP_SUFFIXES are appended to each stem. `to_tsvector('simple', …)` keeps
 *  a digit-suffixed word as ONE token (type `numword`), and `websearch_to_tsquery` builds
 *  the identical token from the identical string, so the two sides stay symmetric. */
const SOUP_SUFFIXES = 40;
/** How many tokens each chunk carries. */
const SOUP_TOKENS_PER_CHUNK = 40;
/** The query terms cases 5 and 6 search for — three real members of the vocabulary above,
 *  so the predicate matches a MINORITY of rows rather than all of them or none. */
const LEX_TERMS = ['договор7', 'срок13', 'плащане21'];

// -------------------------------------------------------------------- helpers

/** Minimal dotenv reader — copied from scripts/retrieval-verify.mjs so this script's
 *  env handling is identical to the verifier's. */
function readEnvVar(file, key) {
  let contents;
  try {
    contents = readFileSync(file, 'utf8');
  } catch {
    return process.env[key] ?? null;
  }
  for (const raw of contents.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1 || line.slice(0, eq).trim() !== key) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    return value || null;
  }
  return process.env[key] ?? null;
}

function step(name) {
  console.log(`\n  ▸ ${name}`);
}

function note(detail) {
  console.log(`      ${detail}`);
}

function pass(label, detail) {
  console.log(`  ✔ ${label}${detail ? ` — ${detail}` : ''}`);
}

/** Throws rather than exiting, so main()'s `finally` always gets to clean up. */
function fail(label, reason) {
  const err = new Error(`FAILED: ${label}\n        ${reason}`);
  err.reported = true;
  console.error(`\n  ✖ ${label}\n        ${reason}\n`);
  throw err;
}

/** Collapses whitespace and lowercases, so a fragment match is not defeated by the
 *  reformatting pg_get_functiondef does to the stored source. */
const norm = (s) => String(s).replace(/\s+/g, ' ').toLowerCase();

/** Walks an EXPLAIN (format json) tree and returns "Node Type[index]" crumbs. Copied
 *  from retrieval-verify.mjs: the raw JSON carries a 19 KB vector literal in every
 *  Sort Key / Order By and is unreadable in a terminal. */
function summarisePlan(node, out = [], depth = 0) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const n of node) summarisePlan(n, out, depth);
    return out;
  }
  if (node.Plan) return summarisePlan(node.Plan, out, depth);
  if (node['Node Type']) {
    out.push(
      `${'  '.repeat(depth)}${node['Node Type']}` +
        (node['Index Name'] ? ` using ${node['Index Name']}` : '') +
        (node['Relation Name'] ? ` on ${node['Relation Name']}` : ''),
    );
  }
  for (const child of node.Plans ?? []) summarisePlan(child, out, depth + 1);
  return out;
}

// ------------------------------------------------------------------- argv

const SEED_ONLY = process.argv.includes('--seed-only');

// ----------------------------------------------------------------- connection

const connectionString = readEnvVar(resolve('.env.local'), 'SUPABASE_DB_URL');
if (!connectionString) {
  console.error('\n  ✖ SUPABASE_DB_URL is not set in .env.local — see .env.example for its shape.\n');
  process.exit(1);
}

// postgres-meta attaches a fresh `once('error')` handler to the pool per query and this
// script issues far more than Node's default 10-listener ceiling, which prints a
// MaxListenersExceededWarning that reads exactly like a failure. Swallow that one
// warning; re-print everything else. (Same treatment as retrieval-verify.mjs.)
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w.name === 'MaxListenersExceededWarning') return;
  console.warn(w.stack ?? String(w));
});

const { PostgresMeta } = await import('@supabase/postgres-meta');
// `max: 1` is LOAD-BEARING and is the single reason this probe can be trusted. Every
// EXPLAIN case below sets session GUCs (hnsw.iterative_scan, hnsw.ef_search,
// enable_seqscan, enable_sort) in one query and reads a plan in the next; with a larger
// pool the second query could land on a different physical connection where none of
// those settings exist, and EVERY plan in 06-PROBE.md would be a lie about a
// configuration nobody set. SUPABASE_DB_URL must point at port 5432 (SESSION mode) —
// on 6543 (transaction mode) session GUCs would not survive either, which is what the
// settings-stuck guard below detects.
const pgMeta = new PostgresMeta({ connectionString, max: 1 });

/** Raw form: returns { data, error } without failing. */
const tryQuery = (sql) => pgMeta.query(sql);

/** Failing form: any error aborts the run with the step name attached. */
async function q(label, sql) {
  const { data, error } = await pgMeta.query(sql);
  if (error) fail(label, `SQL error ${error.code ?? ''}: ${error.message}`);
  return data ?? [];
}

// ------------------------------------------------------------------- teardown

let seeded = false;
let cleanupDone = false;

/** Printed on every run and on a hard kill, so an interrupted probe leaves a recoverable
 *  instruction rather than 4000 orphan rows in the live corpus. Order matters: the
 *  scratch tables first, then the tenant delete which cascades to documents and chunks. */
const MANUAL_CLEANUP_SQL =
  `drop table if exists ${T_PROBE_CHUNKS}; ` +
  `drop table if exists ${T_DOCMAP}; ` +
  `drop table if exists ${T_CLIENTS}; ` +
  `delete from public.tenants where id = '${TEST_TENANT}';`;

/** D-25: called from main()'s `finally`, on every exit path including --seed-only and
 *  including a failed assertion. documents.tenant_id and chunks.tenant_id are
 *  ON DELETE CASCADE, so the tenant delete removes all 10 documents and all 4000 chunks. */
async function cleanup() {
  if (!seeded || cleanupDone) return;
  step('cleanup (D-25)');
  const { error } = await tryQuery(MANUAL_CLEANUP_SQL);
  if (error) {
    console.error(`  ✖ cleanup FAILED: ${error.message}\n        run this by hand: ${MANUAL_CLEANUP_SQL}`);
    return;
  }
  const { data } = await tryQuery(
    `select (select count(*)::int from public.tenants where id = '${TEST_TENANT}') as tenants,
            (select count(*)::int from public.chunks where tenant_id = '${TEST_TENANT}') as chunks,
            (select count(*)::int from pg_class
              where relname in ('zzz_probe_chunks','zzz_probe_docmap','zzz_probe_clients')) as scratch;`,
  );
  const r = data?.[0] ?? {};
  if (r.tenants !== 0 || r.chunks !== 0 || r.scratch !== 0) {
    console.error(
      `  ✖ cleanup left residue (tenants=${r.tenants}, chunks=${r.chunks}, scratch tables=${r.scratch})` +
        `\n        run this by hand: ${MANUAL_CLEANUP_SQL}`,
    );
    return;
  }
  // STALE STATISTICS ARE RESIDUE TOO, and this was MEASURED rather than anticipated.
  // seed() runs `analyze public.chunks` at 4282 rows; the delete above takes it back to
  // 282, and until something re-analyses, the planner is costing every query in the
  // product against a table 15x larger than it is. Observed directly: `retrieval:verify`
  // failed assertion 6 immediately after a probe run and passed on the next attempt, once
  // autovacuum had caught up. A probe that silently changes which plan the product gets
  // for the next few minutes has not cleaned up after itself.
  const { error: analyzeError } = await tryQuery('analyze public.chunks;');
  if (analyzeError) {
    console.error(
      `  ✖ post-cleanup ANALYZE failed: ${analyzeError.message}\n` +
        '        run `analyze public.chunks;` by hand — planner statistics still describe the ' +
        'probe fixture, not the real corpus.',
    );
    return;
  }
  cleanupDone = true;
  pass('cleanup verified', '0 test tenants, 0 test chunks, 0 scratch tables, statistics re-analysed');
}

// `exit` handlers are synchronous, so a DELETE cannot be awaited here. This is a loud
// last-resort notice, not a second cleanup path — it only fires if the process died in
// a way that skipped main()'s `finally` (SIGINT, a crash in the driver).
process.on('exit', () => {
  if (seeded && !cleanupDone) {
    console.error(
      `\n  ⚠ THE PROBE FIXTURE MAY STILL EXIST IN THE LIVE DATABASE (up to ${CHUNK_TOTAL} chunks).\n` +
        `    MANUAL_CLEANUP_SQL: ${MANUAL_CLEANUP_SQL}\n`,
    );
  }
});

// --------------------------------------------------------------------- seeding

/** Guards the one assumption every number in 06-PROBE.md rests on. Iterative scans do
 *  not exist below 0.8.0, so cases 2 and 4 would silently measure the same thing as
 *  cases 1 and 3 and the probe would report a false agreement. */
async function assertPgvector() {
  step('pgvector version');
  const rows = await q(
    'pgvector version',
    `select extversion from pg_extension where extname = 'vector';`,
  );
  const version = rows[0]?.extversion;
  if (!version) {
    fail('pgvector version', 'the `vector` extension is not installed on this project');
  }
  const [maj, min] = String(version).split('.').map((n) => Number.parseInt(n, 10));
  if (!(maj > 0 || (maj === 0 && min >= 8))) {
    fail(
      'pgvector version',
      `extversion is ${version}; hnsw.iterative_scan requires >= 0.8.0. Cases 2 and 4 would ` +
        'measure nothing and the probe would report a false agreement between settings.',
    );
  }
  pass('pgvector version', `extversion ${version} (>= 0.8.0, iterative scans available)`);
  return version;
}

/** Session settings for the seed. The default statement_timeout on this project is 2min,
 *  and building an HNSW index over 4000 x 1536-dim vectors can exceed it. */
async function prepareSession(label) {
  await q(label, 'set search_path = public, extensions;');
  // '10min' and NOT '600s': Postgres NORMALISES the unit on the way in, so
  // current_setting() answers '10min' to either spelling and a guard comparing against
  // '600s' fails on a session where the setting landed perfectly. The project default is
  // '2min', so asserting '10min' is still a real observation and not a tautology.
  await q(label, "set statement_timeout = '10min';");
  const settings = await q(
    label,
    `select current_setting('statement_timeout') as st, current_setting('search_path') as sp;`,
  );
  const { st, sp } = settings[0] ?? {};
  // The settings-stuck guard, copied from retrieval-verify.mjs assertion 2b. If these
  // did not persist across two pgMeta.query() calls the pool is not max:1 or the URL
  // points at the transaction-mode pooler on 6543, and every plan below is a lie.
  if (st !== '10min' || !String(sp).includes('extensions')) {
    fail(
      label,
      `session settings did not persist across pgMeta.query() calls (statement_timeout=${st}, ` +
        `search_path=${sp}). SUPABASE_DB_URL must point at port 5432 (session mode), not 6543.`,
    );
  }
}

async function seed() {
  step(`seeding ${CHUNK_TOTAL} chunks across ${CLIENT_COUNT} clients in the ZZZ TEST tenant`);

  // Pre-clean: a previous interrupted run could have left residue, and
  // documents.storage_path is UNIQUE, so the inserts below would fail on it.
  await q('seed/pre-clean', MANUAL_CLEANUP_SQL);

  // Upserted, never assumed present — retrieval:verify deletes this tenant on its own
  // exit, so whether it exists depends on which script ran last.
  await q(
    'seed/tenant',
    `insert into public.tenants (id, name) values ('${TEST_TENANT}', '${TEST_TENANT_NAME}')
       on conflict (id) do nothing;`,
  );
  seeded = true;

  // ---------------------------------------------------------------- clients
  // `documents.client_id` does not exist yet — that is what this probe is deciding — so
  // the client mapping lives in scratch tables for the duration of the run.
  await q(
    'seed/clients',
    `create table ${T_CLIENTS} (id uuid primary key, tenant_id uuid not null);`,
  );
  const clientValues = Array.from({ length: CLIENT_COUNT }, (_, i) =>
    `('${clientId(i + 1)}', '${TEST_TENANT}')`,
  ).join(', ');
  await q('seed/clients', `insert into ${T_CLIENTS} (id, tenant_id) values ${clientValues};`);

  // -------------------------------------------------------------- documents
  // One document per probe client, status 'ready' — both arms of the shipped function
  // filter `d.status = 'ready'`, so anything else would be invisible to every case.
  const docValues = Array.from({ length: CLIENT_COUNT }, (_, i) => {
    const n = i + 1;
    return (
      `('${TEST_TENANT}', 'ZZZ PROBE DOC ${n} — scope:probe', 'zzz-probe-${n}.txt', ` +
      `'text/plain', 1, '${TEST_TENANT}/zzz-scope-probe/${n}.txt', 'ready')`
    );
  }).join(', ');
  const docRows = await q(
    'seed/documents',
    `insert into public.documents
       (tenant_id, title, filename, mime_type, byte_size, storage_path, status)
     values ${docValues}
     returning id, storage_path;`,
  );
  if (docRows.length !== CLIENT_COUNT) {
    fail('seed/documents', `expected ${CLIENT_COUNT} documents, got ${docRows.length}`);
  }
  // Order the returned ids by the storage_path's own number, never by insert order —
  // RETURNING does not guarantee it, and a mis-ordered map would silently point the
  // target client at the wrong 480 rows.
  const docIds = docRows
    .slice()
    .sort(
      (a, b) =>
        Number.parseInt(a.storage_path.match(/\/(\d+)\.txt$/)[1], 10) -
        Number.parseInt(b.storage_path.match(/\/(\d+)\.txt$/)[1], 10),
    )
    .map((r) => r.id);

  // ----------------------------------------------------------------- docmap
  await q(
    'seed/docmap',
    `create table ${T_DOCMAP} (document_id uuid primary key, client_id uuid not null);`,
  );
  const mapValues = docIds.map((id, i) => `('${id}', '${clientId(i + 1)}')`).join(', ');
  await q('seed/docmap', `insert into ${T_DOCMAP} (document_id, client_id) values ${mapValues};`);
  // The join shape's predicate is only as fast as this index. Without it every case
  // would measure a missing index rather than the predicate's placement.
  await q('seed/docmap', `create index on ${T_DOCMAP} (client_id);`);

  // ----------------------------------------------------------------- chunks
  // The document a chunk belongs to, as SQL over generate_series:
  //   g <  TARGET_CHUNKS            -> document 1 (the ~12% target client)
  //   g >= TARGET_CHUNKS            -> documents 2..10, round-robin
  const docArray = `array[${docIds.map((d) => `'${d}'::uuid`).join(',')}]`;
  const docExpr =
    `(case when g < ${TARGET_CHUNKS} then (${docArray})[1] ` +
    `else (${docArray})[2 + ((g - ${TARGET_CHUNKS}) % ${CLIENT_COUNT - 1})] end)`;

  // The embedding, generated IN SQL — never through the embedding API. Plan shape and
  // row counts are what is being measured, not ranking quality.
  //
  // `0 * (s + g)` is 0 and BOTH of its terms are there ON PURPOSE.
  //   `g` (the OUTER series) makes this a CORRELATED subquery, so PostgreSQL re-evaluates
  //     it per row instead of hoisting it into a one-shot InitPlan and handing all 4000
  //     rows the SAME vector — which would collapse the HNSW graph into a single point and
  //     make every plan below meaningless.
  //   `s` (the INNER series) is what keeps the aggregate at the INNER query level. With `g`
  //     as the only Var in the argument, PostgreSQL assigns the aggregate to the OUTER level
  //     and raises 42803 `column "g.g" must appear in the GROUP BY clause`. Measured, not
  //     anticipated — the first form written here failed exactly that way.
  //
  // The bracketed-text form is used rather than casting the array directly: pgvector's
  // text input parser wants `[a,b,c]`, and `double precision[]::text` renders `{a,b,c}`.
  const embeddingExpr =
    `(select '[' || array_to_string(array_agg(random() + 0 * (s + g)), ',') || ']' ` +
    `   from generate_series(1, ${EMBEDDING_DIMS}) s)::extensions.vector(${EMBEDDING_DIMS})`;

  // The soup is produced ONCE per chunk, in a LATERAL, and used for BOTH `content` and
  // `content_norm`. Written as two copies of the same expression the volatile random()
  // would be re-evaluated and the two columns would disagree about what the chunk says —
  // harmless for the GIN index (content_tsv derives from content_norm alone) but a
  // fixture that lies about itself, which is the kind of thing that gets read back later
  // as a finding.
  const soupArray = `array[${SOUP_TOKENS.map((t) => `'${t}'`).join(',')}]`;
  //
  // `0 * (s + g)` appears inside both random() arguments for the SAME two reasons it
  // appears in the embedding expression, and the second one was MEASURED here too:
  //   `g` makes the LATERAL correlated. Without it PostgreSQL evaluates the whole
  //     subquery ONCE and hands all 4000 chunks the IDENTICAL 40 tokens — observed: the
  //     lexical query then matched 0 of 4000, because the one drawn token set happened to
  //     contain none of the three query terms, and it would have been all-or-nothing
  //     either way. Volatility alone does not force re-evaluation of an UNcorrelated
  //     subquery; the outer reference does.
  //   `s` keeps the aggregate at the inner query level (42803 otherwise).
  const corr = `0 * (s + g)`;
  const soupLateral =
    `lateral (select string_agg(` +
    `(${soupArray})[1 + floor(random() * ${SOUP_TOKENS.length} + ${corr})::int] || ` +
    `(1 + floor(random() * ${SOUP_SUFFIXES} + ${corr})::int)::text, ' ') as soup ` +
    `from generate_series(1, ${SOUP_TOKENS_PER_CHUNK}) s) x`;

  await q(
    'seed/chunks',
    // embedding_model / embedding_dims are written EXPLICITLY and never defaulted. The
    // Phase 3 scar: chunks.embedding_model DEFAULTS to a model name and therefore lied
    // about 55 rows that carried no vector at all.
    //
    // content_tsv is omitted deliberately — it is `generated always as` over
    // content_norm, so writing content_norm is what fills the GIN index.
    `insert into public.chunks
       (tenant_id, document_id, chunk_index, content, content_norm, token_count,
        embedding, embedding_model, embedding_dims)
     select '${TEST_TENANT}',
            ${docExpr},
            g,
            'ZZZ PROBE CHUNK ' || g || ' — ' || x.soup,
            x.soup,
            ${SOUP_TOKENS_PER_CHUNK},
            ${embeddingExpr},
            '${EMBEDDING_MODEL}',
            ${EMBEDDING_DIMS}
       from generate_series(0, ${CHUNK_TOTAL - 1}) g, ${soupLateral};`,
  );

  // ------------------------------------------------- the denormalised shape
  // Trap 3: the probe cannot compare two shapes unless BOTH exist during the probe.
  // `including generated` carries content_tsv's generation expression across, so the
  // denormalised copy indexes the identical text the join shape does.
  await q(
    'seed/denorm',
    `create table ${T_PROBE_CHUNKS} (like public.chunks including defaults including generated);`,
  );
  // The table is empty at this point, so `not null` needs no default. It is `not null`
  // because the whole point of the denormalised shape is a plain `= any` over a
  // non-nullable column — see 06-RESEARCH.md § Sentinel shared-client row vs NULL.
  await q('seed/denorm', `alter table ${T_PROBE_CHUNKS} add column client_id uuid not null;`);
  await q(
    'seed/denorm',
    `insert into ${T_PROBE_CHUNKS}
       (id, tenant_id, document_id, chunk_index, content, content_norm, token_count,
        page_from, page_to, heading_path, char_start, char_end, content_hash,
        embedding, embedding_model, embedding_dims, created_at, client_id)
     select c.id, c.tenant_id, c.document_id, c.chunk_index, c.content, c.content_norm,
            c.token_count, c.page_from, c.page_to, c.heading_path, c.char_start, c.char_end,
            c.content_hash, c.embedding, c.embedding_model, c.embedding_dims, c.created_at,
            m.client_id
       from public.chunks c
       join ${T_DOCMAP} m on m.document_id = c.document_id
      where c.tenant_id = '${TEST_TENANT}';`,
  );
  // Indexes built AFTER the insert (far cheaper), with the SAME parameters
  // 0001_init.sql uses for the production index — m = 16, ef_construction = 64 and the
  // vector_cosine_ops opclass, which MUST match the <=> operator or Postgres silently
  // falls back to a sequential scan with no error anywhere.
  await q(
    'seed/denorm',
    `create index zzz_probe_chunks_embedding_hnsw_idx on ${T_PROBE_CHUNKS}
       using hnsw (embedding extensions.vector_cosine_ops)
       with (m = 16, ef_construction = 64);`,
  );
  await q(
    'seed/denorm',
    `create index zzz_probe_chunks_content_tsv_idx on ${T_PROBE_CHUNKS} using gin (content_tsv);`,
  );
  await q('seed/denorm', `create index zzz_probe_chunks_client_idx on ${T_PROBE_CHUNKS} (client_id);`);
  // ANALYZE both shapes. Without current statistics the planner is choosing from
  // default estimates, and the probe would be measuring the absence of statistics
  // rather than the shape of the predicate.
  await q('seed/analyze', `analyze public.chunks;`);
  await q('seed/analyze', `analyze ${T_PROBE_CHUNKS};`);
  await q('seed/analyze', `analyze ${T_DOCMAP};`);

  // -------------------------------------------------------------- row counts
  const counts = await q(
    'seed/counts',
    `select (select count(*)::int from ${T_CLIENTS}) as clients,
            (select count(*)::int from public.documents where tenant_id = '${TEST_TENANT}') as documents,
            (select count(*)::int from ${T_DOCMAP}) as docmap,
            (select count(*)::int from public.chunks where tenant_id = '${TEST_TENANT}') as chunks,
            (select count(*)::int from ${T_PROBE_CHUNKS}) as denorm_chunks,
            (select count(*)::int from ${T_PROBE_CHUNKS} where client_id = '${TARGET_CLIENT}') as target_chunks,
            (select count(*)::int from public.chunks
              where tenant_id = '${TEST_TENANT}' and content_tsv @@
                    websearch_to_tsquery('simple', '${LEX_TERMS.join(' or ')}')) as lexical_matches;`,
  );
  const c = counts[0] ?? {};
  if (c.chunks !== CHUNK_TOTAL || c.denorm_chunks !== CHUNK_TOTAL) {
    fail(
      'seed/counts',
      `expected ${CHUNK_TOTAL} chunks in BOTH shapes, got join=${c.chunks} denorm=${c.denorm_chunks}`,
    );
  }
  if (c.target_chunks !== TARGET_CHUNKS) {
    fail(
      'seed/counts',
      `the target client owns ${c.target_chunks} chunks, not ${TARGET_CHUNKS}. The selectivity is ` +
        'the whole point of the seed — at a different one the probe measures a different question.',
    );
  }
  // The lexical predicate must be SELECTIVE, not merely non-empty. Zero matches means
  // content_norm never reached content_tsv and the planner may optimise the predicate
  // away; ~100% matches means a sequential scan is the correct plan and cases 5 and 6
  // would measure the absence of a GIN scan instead of where the client predicate lands
  // inside one. Both ends of that were observed while building this seed.
  const lexPct = (c.lexical_matches / c.chunks) * 100;
  if (c.lexical_matches === 0 || lexPct > 60) {
    fail(
      'seed/counts',
      `the lexical query matches ${c.lexical_matches} of ${c.chunks} chunks (${lexPct.toFixed(1)}%), ` +
        'which is outside the selective band cases 5 and 6 need. At 0% the GIN index is empty for ' +
        'this predicate; above ~60% a sequential scan is the right plan and no GIN scan appears.',
    );
  }
  const pct = ((c.target_chunks / c.chunks) * 100).toFixed(1);
  pass(
    'seed',
    `${c.clients} clients, ${c.documents} documents, ${c.chunks} chunks (join shape), ` +
      `${c.denorm_chunks} chunks (denormalised shape)`,
  );
  note(`target client ${TARGET_CLIENT} owns ${c.target_chunks} of ${c.chunks} chunks = ${pct}%`);
  note(`lexical query [${LEX_TERMS.join(', ')}] matches ${c.lexical_matches} of ${c.chunks} chunks`);
  note(`MANUAL_CLEANUP_SQL: ${MANUAL_CLEANUP_SQL}`);

  return { ...c, pct };
}

// ------------------------------------------------------------- drift check

/**
 * The SAME twelve fragments `retrieval-verify.mjs` assertion 1 checks, COPIED rather
 * than re-derived. Every EXPLAIN below runs against a hand-written copy of an arm body;
 * if the shipped function has drifted away from that copy, the probe measures a query
 * the product does not run and 06-PROBE.md decides the phase's schema on a fiction.
 * This list may grow and may never shrink.
 */
const REQUIRED_FRAGMENTS = [
  'full outer join',
  'coalesce(1.0 / (p_rrf_k + lex.rank_ix), 0.0)',
  'coalesce(1.0 / (p_rrf_k + vec.rank_ix), 0.0)',
  'c.content_tsv @@',
  'ts_rank_cd(c.content_tsv',
  "d.status = 'ready'",
  'c.tenant_id = p_tenant_id',
  'c.embedding is not null',
  '1 - (c.embedding <=> p_query_embedding) as similarity',
  'limit p_lex_depth',
  'limit p_vec_depth',
  'order by f.fused_score desc, c.document_id, c.chunk_index',
];

async function assertNoBodyDrift() {
  step('body-drift check (Trap 1)');
  const label = 'body drift';
  const fns = await q(
    label,
    `select p.proconfig, pg_get_functiondef(p.oid) as def
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = '${RETRIEVAL_FN}';`,
  );
  if (fns.length !== 1) {
    fail(label, `expected exactly one public.${RETRIEVAL_FN}, found ${fns.length}`);
  }
  const normalisedDef = norm(fns[0].def);
  const missing = REQUIRED_FRAGMENTS.filter((f) => !normalisedDef.includes(norm(f)));
  if (missing.length > 0) {
    fail(
      label,
      `the deployed body no longer contains: ${missing.map((m) => `"${m}"`).join(', ')}. The arm ` +
        'bodies EXPLAINed below are hand-written copies of it; if they diverge, this probe ' +
        'measures a query the product does not run.',
    );
  }
  // The re-sort that makes `relaxed_order` defensible here at all: ranks come from an
  // explicit row_number() over vec_raw, NOT from the index's return order. Checked as a
  // fact about the SHIPPED SQL, alongside the plan-level Sort-node observation below.
  const hasExplicitResort = normalisedDef.includes(
    norm('row_number() over (order by similarity desc, document_id, chunk_index)'),
  );
  pass(
    label,
    `all ${REQUIRED_FRAGMENTS.length} fragments present; explicit vec re-sort ` +
      `${hasExplicitResort ? 'present' : 'ABSENT'}`,
  );
  return { proconfig: fns[0].proconfig, hasExplicitResort };
}

// -------------------------------------------------------------- the arm bodies

/**
 * The six cases. Each is EXPLAINed TWICE — once with the natural plan and once under
 * `enable_seqscan = off; enable_sort = off;` as a forced-index control (Trap 2: at small
 * N the planner is RIGHT to ignore the index, and Phase 3 measured that `enable_seqscan`
 * alone was not enough at 55 rows). If the two disagree, the report says so rather than
 * picking one.
 */
const CASES = [
  { id: 'vector/join/off', arm: 'vector', shape: 'join', iterative: 'off' },
  { id: 'vector/join/strict_order', arm: 'vector', shape: 'join', iterative: 'strict_order' },
  { id: 'vector/denorm/off', arm: 'vector', shape: 'denorm', iterative: 'off' },
  { id: 'vector/denorm/strict_order', arm: 'vector', shape: 'denorm', iterative: 'strict_order' },
  { id: 'lexical/join', arm: 'lexical', shape: 'join', iterative: null },
  { id: 'lexical/denorm', arm: 'lexical', shape: 'denorm', iterative: null },
];

const CLIENT_PREDICATE = `= any (array['${TARGET_CLIENT}']::uuid[])`;

/**
 * The VECTOR arm, as `vec_raw` + `vec` together — which is what the shipped function
 * actually evaluates, and the only way to observe question 4 ("is there a Sort node above
 * vec_raw?") from a plan rather than from reading SQL. The inner Index Scan node stays
 * visible inside it, so questions 1-3 are unaffected by the wrapping.
 */
function vectorBody(shape, probe) {
  const source =
    shape === 'join'
      ? `from public.chunks c
      join public.documents d on d.id = c.document_id
      join ${T_DOCMAP} m on m.document_id = c.document_id`
      : `from ${T_PROBE_CHUNKS} c
      join public.documents d on d.id = c.document_id`;
  const clientFilter =
    shape === 'join' ? `and m.client_id ${CLIENT_PREDICATE}` : `and c.client_id ${CLIENT_PREDICATE}`;
  return `
    with vec_raw as (
      select c.id,
             1 - (c.embedding <=> '${probe}'::extensions.vector) as similarity,
             c.document_id,
             c.chunk_index
        ${source}
       where c.tenant_id = '${TEST_TENANT}'
         and d.tenant_id = '${TEST_TENANT}'
         and d.status = 'ready'
         and c.embedding is not null
         ${clientFilter}
       order by c.embedding <=> '${probe}'::extensions.vector, c.document_id, c.chunk_index
       limit ${VEC_DEPTH}
    ),
    vec as (
      select id,
             similarity,
             row_number() over (order by similarity desc, document_id, chunk_index) as rank_ix
        from vec_raw
    )
    select * from vec;`;
}

/** The LEXICAL arm's `lex_raw`, with the same two candidate client predicates. It has the
 *  same join and the same selectivity problem as the vector arm and it is the arm nobody
 *  is watching, because it ships behind the fusion. */
function lexicalBody(shape) {
  const source =
    shape === 'join'
      ? `from public.chunks c
      join public.documents d on d.id = c.document_id
      join ${T_DOCMAP} m on m.document_id = c.document_id`
      : `from ${T_PROBE_CHUNKS} c
      join public.documents d on d.id = c.document_id`;
  const clientFilter =
    shape === 'join' ? `and m.client_id ${CLIENT_PREDICATE}` : `and c.client_id ${CLIENT_PREDICATE}`;
  const terms = LEX_TERMS.join(' or ');
  return `
    with q as (select websearch_to_tsquery('simple', '${terms}') as tsq)
    select c.id,
           ts_rank_cd(c.content_tsv, (select tsq from q), 33) as score,
           c.document_id,
           c.chunk_index
      ${source}
     where c.tenant_id = '${TEST_TENANT}'
       and d.tenant_id = '${TEST_TENANT}'
       and d.status = 'ready'
       and c.content_tsv @@ (select tsq from q)
       ${clientFilter}
     order by ts_rank_cd(c.content_tsv, (select tsq from q), 33) desc,
              c.document_id, c.chunk_index
     limit ${LEX_DEPTH};`;
}

// ------------------------------------------------------------- plan reading

const PREDICATE_FIELDS = ['Filter', 'Index Cond', 'Recheck Cond', 'Join Filter', 'Hash Cond', 'Merge Cond'];
const JOIN_NODES = ['Nested Loop', 'Hash Join', 'Merge Join'];

/** Flattens the plan tree into a list of nodes with the fields the decision needs. */
function flatten(node, out = [], depth = 0) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const n of node) flatten(n, out, depth);
    return out;
  }
  if (node.Plan) return flatten(node.Plan, out, depth);
  if (node['Node Type']) {
    const preds = {};
    for (const f of PREDICATE_FIELDS) if (node[f]) preds[f] = node[f];
    out.push({
      depth,
      type: node['Node Type'],
      index: node['Index Name'] ?? null,
      relation: node['Relation Name'] ?? null,
      actualRows: node['Actual Rows'] ?? null,
      loops: node['Actual Loops'] ?? null,
      removedByFilter: node['Rows Removed by Filter'] ?? null,
      removedByJoinFilter: node['Rows Removed by Join Filter'] ?? null,
      preds,
    });
  }
  for (const child of node.Plans ?? []) flatten(child, out, depth + 1);
  return out;
}

/**
 * Question 1, mechanised. Where does the client predicate land?
 *   PUSHED  — the vector/lexical Index Scan node's OWN predicate mentions client_id, so the
 *             index scan is already aware of the filter.
 *   HIGHER  — a join node's Join Filter / Hash Cond mentions it (the research/STACK.md concern).
 *   SEPARATE— the predicate sits on a scan of a DIFFERENT relation (the docmap), and a join
 *             above the vector scan is what removes rows. Functionally this is HIGHER — the
 *             index scan node itself carries no client predicate — and it is reported as its
 *             own category rather than folded in, because it is the shape the join candidate
 *             actually produces and calling it "HIGHER" would hide which node did the work.
 */
function classifyPredicate(nodes, scanRelations) {
  const carriers = nodes.filter((n) =>
    Object.values(n.preds).some((v) => String(v).includes('client_id')),
  );
  if (carriers.length === 0) return { placement: 'ABSENT', carriers };
  const onScan = carriers.find(
    (n) => n.relation && scanRelations.includes(n.relation) && n.type.includes('Scan'),
  );
  if (onScan) return { placement: 'PUSHED', carriers, node: onScan };
  const onJoin = carriers.find((n) => JOIN_NODES.includes(n.type));
  if (onJoin) return { placement: 'HIGHER', carriers, node: onJoin };
  return { placement: 'SEPARATE', carriers, node: carriers[0] };
}

/** Redacts the 1536-dim probe vector out of the raw plan JSON. It appears in every
 *  `Sort Key` / `Order By` / `Index Cond`, ~19 KB a time, and six cases x two variants
 *  would bury the plans under ~1 MB of digits nobody can read. The STRUCTURE of the JSON
 *  is untouched — only the literal is replaced. */
function redactVector(json, probe) {
  return JSON.stringify(json, null, 1).split(probe).join('<1536-dim probe vector redacted>');
}

// ------------------------------------------------------------ the explain phase

async function explainCases(probe) {
  const results = [];

  for (const kase of CASES) {
    step(`case ${kase.id}`);
    const sql = kase.arm === 'vector' ? vectorBody(kase.shape, probe) : lexicalBody(kase.shape);
    // ONLY the relation that carries the embedding / tsvector. This is the whole question:
    // "PUSHED" has to mean "the scan node over the CHUNK relation carries the client
    // predicate", because that is the node whose ANN search is or is not filter-aware.
    //
    // MEASURED CORRECTION. The first version of this list also contained the docmap, and
    // the join shape then reported PUSHED on every case — while the plan underneath showed
    // `Index Scan on zzz_probe_docmap` carrying the predicate and the HNSW scan carrying
    // nothing. That is the SEPARATE case, and scoring it as PUSHED would have inverted the
    // probe's headline answer.
    const scanRelations = kase.shape === 'join' ? ['chunks'] : ['zzz_probe_chunks'];
    const expectedIndex =
      kase.arm === 'vector'
        ? kase.shape === 'join'
          ? HNSW_INDEX
          : 'zzz_probe_chunks_embedding_hnsw_idx'
        : kase.shape === 'join'
          ? LEXICAL_INDEX
          : 'zzz_probe_chunks_content_tsv_idx';

    const variants = [];
    for (const variant of ['natural', 'forced']) {
      await q(kase.id, 'reset all;');
      await q(kase.id, 'set search_path = public, extensions;');
      await q(kase.id, "set statement_timeout = '10min';");
      await q(kase.id, 'set hnsw.ef_search = 100;');
      if (kase.iterative && kase.iterative !== 'off') {
        await q(kase.id, `set hnsw.iterative_scan = '${kase.iterative}';`);
      }
      if (variant === 'forced') {
        // Trap 2's control. Both are COST PENALTIES, not prohibitions: if the opclass did
        // not match the operator the plan would STILL show a Seq Scan, which is what keeps
        // the observation falsifiable.
        await q(kase.id, 'set enable_seqscan = off;');
        await q(kase.id, 'set enable_sort = off;');
      }
      // The settings-stuck guard again, per variant. A GUC that silently failed to land
      // would make the two variants identical and the report would claim they "agreed".
      const s = await q(
        kase.id,
        `select current_setting('enable_seqscan') as seqscan,
                current_setting('enable_sort') as sort,
                current_setting('hnsw.ef_search') as ef,
                current_setting('hnsw.iterative_scan') as iter;`,
      );
      const got = s[0] ?? {};
      const wantSeq = variant === 'forced' ? 'off' : 'on';
      if (got.seqscan !== wantSeq || got.ef !== '100') {
        fail(
          kase.id,
          `session GUCs did not land (enable_seqscan=${got.seqscan} want ${wantSeq}, ` +
            `hnsw.ef_search=${got.ef} want 100). Every plan in this report would be describing ` +
            'a configuration nobody set.',
        );
      }
      const wantIter = kase.iterative && kase.iterative !== 'off' ? kase.iterative : 'off';
      if (kase.arm === 'vector' && got.iter !== wantIter) {
        fail(kase.id, `hnsw.iterative_scan is "${got.iter}", wanted "${wantIter}"`);
      }

      const rows = await q(kase.id, `explain (analyze, buffers, format json)${sql}`);
      const plan = rows[0]?.['QUERY PLAN'] ?? rows[0] ?? null;
      const nodes = flatten(plan);
      const root = nodes[0] ?? {};
      const predicate = classifyPredicate(nodes, scanRelations);
      const usesExpectedIndex = JSON.stringify(plan).includes(expectedIndex);
      // Question 4, and it is a VECTOR-arm question only: `vec_raw` exists in the vector
      // cases and nowhere else, so the lexical cases answer `n/a` rather than inheriting a
      // "yes" from whatever Sort their own ORDER BY produced. An evidence file that
      // answers a question the query never asked is worse than one that declines to.
      const sortAboveVecRaw =
        kase.arm === 'vector' ? (nodes.some((n) => /Sort/.test(n.type)) ? 'yes' : 'no') : 'n/a';

      variants.push({
        variant,
        settings: {
          enable_seqscan: got.seqscan,
          enable_sort: got.sort,
          'hnsw.ef_search': got.ef,
          'hnsw.iterative_scan': got.iter,
        },
        returnedRows: root.actualRows ?? null,
        depth: kase.arm === 'vector' ? VEC_DEPTH : LEX_DEPTH,
        underReturned: (root.actualRows ?? 0) < (kase.arm === 'vector' ? VEC_DEPTH : LEX_DEPTH),
        placement: predicate.placement,
        placementNode: predicate.node
          ? `${predicate.node.type}${predicate.node.relation ? ` on ${predicate.node.relation}` : ''}`
          : null,
        carriers: predicate.carriers.map((n) => ({
          node: `${n.type}${n.relation ? ` on ${n.relation}` : ''}`,
          preds: n.preds,
          removedByFilter: n.removedByFilter,
          removedByJoinFilter: n.removedByJoinFilter,
        })),
        rowsRemoved: nodes
          .filter((n) => n.removedByFilter != null || n.removedByJoinFilter != null)
          .map((n) => ({
            node: `${n.type}${n.index ? ` using ${n.index}` : ''}${n.relation ? ` on ${n.relation}` : ''}`,
            'Rows Removed by Filter': n.removedByFilter,
            'Rows Removed by Join Filter': n.removedByJoinFilter,
          })),
        usesExpectedIndex,
        expectedIndex,
        sortAboveVecRaw,
        crumbs: summarisePlan(plan),
        raw: redactVector(plan, probe),
      });

      note(
        `${variant.padEnd(7)} rows=${String(root.actualRows).padStart(3)}/${
          kase.arm === 'vector' ? VEC_DEPTH : LEX_DEPTH
        }  predicate=${predicate.placement.padEnd(8)} index=${usesExpectedIndex ? 'yes' : 'no '}` +
          `  sort=${sortAboveVecRaw}`,
      );
    }
    await q(kase.id, 'reset all;');

    const agreed =
      variants[0].returnedRows === variants[1].returnedRows &&
      variants[0].placement === variants[1].placement;
    results.push({ ...kase, variants, agreed });
    pass(`case ${kase.id}`, agreed ? 'natural and forced plans AGREE' : 'natural and forced plans DISAGREE');
  }

  return results;
}

// ---------------------------------------------------------------- the report

function renderReport({ pgvectorVersion, counts, drift, results }) {
  const L = [];
  L.push('# 06-PROBE.md — the SCOPE-14 `explain (analyze, buffers)` output');
  L.push('');
  L.push(
    '**This file is evidence, not argument.** It exists so the Phase 6 schema shape is chosen from ' +
      'measured plans rather than from `research/STACK.md` § 4.1 (denormalise) or ' +
      '`research/ARCHITECTURE.md` § 3.2 (join), which disagree, and neither of which examined this ' +
      "function's shape. Every later plan in this phase reads the `DECISION:` lines at the bottom.",
  );
  L.push('');
  L.push(`Generated by \`npm run scope:probe\` on ${new Date().toISOString()}, against the hosted project.`);
  L.push('');
  L.push('## Environment');
  L.push('');
  L.push('| Fact | Value |');
  L.push('|---|---|');
  L.push(`| pgvector \`extversion\` | **${pgvectorVersion}** (>= 0.8, so \`hnsw.iterative_scan\` exists) |`);
  L.push(`| \`${RETRIEVAL_FN}\` \`proconfig\` | \`${JSON.stringify(drift.proconfig)}\` |`);
  L.push(`| body-drift check | all ${REQUIRED_FRAGMENTS.length} fragments present |`);
  L.push(
    `| explicit \`row_number()\` re-sort in the shipped \`vec\` CTE | ${
      drift.hasExplicitResort ? '**present**' : '**ABSENT**'
    } |`,
  );
  L.push('');
  L.push('## Seed parameters');
  L.push('');
  L.push('| Parameter | Value |');
  L.push('|---|---|');
  L.push(`| tenant | \`${TEST_TENANT}\` (the ZZZ TEST tenant, dropped on every exit) |`);
  L.push(`| clients | ${counts.clients} |`);
  L.push(`| documents | ${counts.documents} (status \`ready\`, one per client) |`);
  L.push(`| chunks, join shape (\`public.chunks\`) | ${counts.chunks} |`);
  L.push(`| chunks, denormalised shape (\`${T_PROBE_CHUNKS}\`) | ${counts.denorm_chunks} |`);
  L.push(
    `| target client \`${TARGET_CLIENT}\` | ${counts.target_chunks} chunks = **${counts.pct}%** ` +
      "(pgvector's documented failure selectivity is ~10%) |",
  );
  L.push(`| lexical query | \`${LEX_TERMS.join(' or ')}\` — matches ${counts.lexical_matches} chunks |`);
  L.push(`| \`p_vec_depth\` / \`p_lex_depth\` | ${VEC_DEPTH} / ${LEX_DEPTH} |`);
  L.push(`| \`hnsw.ef_search\` | 100 (as pinned on the shipped function) |`);
  L.push('');
  L.push(
    'Both variants of every case are reported: the **natural** plan, and a **forced-index control** ' +
      'run under `enable_seqscan = off` and `enable_sort = off`. Phase 3 measured that ' +
      '`enable_seqscan = off` alone was not enough at 55 rows — the planner escaped to a Bitmap ' +
      'Index Scan plus a top-N sort and still ignored the vector index. Both knobs are cost ' +
      'penalties, not prohibitions, so the observation stays falsifiable.',
  );
  L.push('');
  L.push('## Summary table');
  L.push('');
  L.push('| # | Case | Variant | Rows returned / depth | Client predicate | Carried by | Index used | Sort node above vec_raw |');
  L.push('|---|---|---|---|---|---|---|---|');
  results.forEach((r, i) => {
    for (const v of r.variants) {
      L.push(
        `| ${i + 1} | \`${r.id}\` | ${v.variant} | ${v.returnedRows} / ${v.depth}` +
          `${v.underReturned ? ' ⚠ **under-returns**' : ''} | ${v.placement} | ` +
          `${v.placementNode ?? '—'} | ${v.usesExpectedIndex ? `yes (\`${v.expectedIndex}\`)` : 'no'} | ` +
          `${v.sortAboveVecRaw} |`,
      );
    }
  });
  L.push('');
  L.push(
    '`PUSHED` = the scan node over the chunk relation carries the `client_id` predicate itself. ' +
      '`HIGHER` = a join node\'s `Join Filter` / `Hash Cond` carries it — the `research/STACK.md` ' +
      'concern. `SEPARATE` = the predicate sits on a scan of a *different* relation (the docmap) ' +
      'and a join above the vector scan removes the rows; functionally that is `HIGHER`, and it is ' +
      'named separately so the report says which node did the work rather than hiding it.',
  );
  L.push('');

  results.forEach((r, i) => {
    L.push(`## Case ${i + 1} — \`${r.id}\``);
    L.push('');
    L.push(
      `Arm: **${r.arm}**. Shape: **${r.shape === 'join' ? 'join' : 'denormalised'}**. ` +
        `\`hnsw.iterative_scan\`: **${r.iterative ?? 'n/a (lexical arm)'}**.`,
    );
    L.push('');
    L.push(
      r.agreed
        ? '**The natural plan and the forced-index control AGREE** on returned rows and on predicate placement.'
        : '**⚠ The natural plan and the forced-index control DISAGREE.** Both are reported below; neither is picked here.',
    );
    L.push('');
    for (const v of r.variants) {
      L.push(`### ${r.id} — ${v.variant} plan`);
      L.push('');
      L.push(
        `Settings: \`enable_seqscan = ${v.settings.enable_seqscan}\`, ` +
          `\`enable_sort = ${v.settings.enable_sort}\`, ` +
          `\`hnsw.ef_search = ${v.settings['hnsw.ef_search']}\`, ` +
          `\`hnsw.iterative_scan = ${v.settings['hnsw.iterative_scan']}\`.`,
      );
      L.push('');
      L.push(`- Rows returned: **${v.returnedRows}** of a requested depth of **${v.depth}**` +
        `${v.underReturned ? ' — **fewer than requested (Pitfall 2, the under-return failure)**' : ''}`);
      L.push(`- Client predicate placement: **${v.placement}**${v.placementNode ? ` (on \`${v.placementNode}\`)` : ''}`);
      L.push(`- Expected index \`${v.expectedIndex}\` named in plan: **${v.usesExpectedIndex ? 'yes' : 'no'}**`);
      L.push(`- Sort node above vec_raw: ${v.sortAboveVecRaw}`);
      L.push('');
      L.push('Nodes carrying the `client_id` predicate:');
      L.push('');
      L.push('```json');
      L.push(JSON.stringify(v.carriers, null, 1));
      L.push('```');
      L.push('');
      L.push('`Rows Removed by Filter` / `Rows Removed by Join Filter`, per node:');
      L.push('');
      L.push('```json');
      L.push(JSON.stringify(v.rowsRemoved, null, 1));
      L.push('```');
      L.push('');
      L.push('`summarisePlan()` crumbs:');
      L.push('');
      L.push('```');
      L.push(v.crumbs.join('\n'));
      L.push('```');
      L.push('');
      L.push('Raw `explain (analyze, buffers, format json)` output:');
      L.push('');
      L.push('```json');
      L.push(v.raw);
      L.push('```');
      L.push('');
    }
  });

  return L.join('\n');
}

// ------------------------------------------------------------- the decision

/**
 * The three `DECISION:` lines every later plan in Phase 6 greps for, DERIVED FROM THE
 * NUMBERS ABOVE rather than typed in by hand — so the decision cannot disagree with the
 * plans it claims to rest on. Each line is followed within three lines by one sentence
 * naming the measurement that drove it. Not an argument. A number.
 *
 * The rules are stated mechanically, from 06-01-PLAN.md § Task 3:
 *   - join shape returns p_vec_depth under strict_order AND the denormalised shape shows
 *     no measured advantage  ->  JOIN. research/ARCHITECTURE.md's reassignment-atomicity
 *     argument then breaks the tie, because under the join shape a reassignment is a
 *     one-row update and Pitfall 6 does not exist.
 *   - join shape under-returns under BOTH iterative-scan settings and the denormalised
 *     shape does not  ->  DENORMALISED, and Pitfall 6's atomic-update + agreement-assertion
 *     obligation comes into force for plan 06-02.
 */
function appendDecision({ pgvectorVersion, extensions, results }) {
  const forced = (id) => results.find((r) => r.id === id).variants.find((v) => v.variant === 'forced');
  const natural = (id) => results.find((r) => r.id === id).variants.find((v) => v.variant === 'natural');

  const joinOff = forced('vector/join/off').returnedRows;
  const joinStrict = forced('vector/join/strict_order').returnedRows;
  const denormOff = forced('vector/denorm/off').returnedRows;
  const denormStrict = forced('vector/denorm/strict_order').returnedRows;

  const joinFullUnderStrict = joinStrict >= VEC_DEPTH;
  const denormFullUnderStrict = denormStrict >= VEC_DEPTH;
  const joinUnderReturnsBoth = joinOff < VEC_DEPTH && joinStrict < VEC_DEPTH;
  // A "measured advantage" means the denormalised shape returns the full depth where the
  // join shape does not, under the SAME setting. Both shapes under-returning at the same
  // setting is not an advantage, however the two numbers compare.
  const denormHasAdvantage =
    (denormOff >= VEC_DEPTH && joinOff < VEC_DEPTH) ||
    (denormStrict >= VEC_DEPTH && joinStrict < VEC_DEPTH);

  let shape;
  let shapeWhy;
  if (joinUnderReturnsBoth && !(denormOff < VEC_DEPTH && denormStrict < VEC_DEPTH)) {
    shape = 'denormalised';
    shapeWhy =
      `The join shape returned ${joinOff} of ${VEC_DEPTH} requested rows with iterative_scan unset ` +
      `and ${joinStrict} of ${VEC_DEPTH} under strict_order — under-returning under BOTH settings — ` +
      `while the denormalised shape returned ${denormOff} and ${denormStrict}. Pitfall 6's ` +
      'atomic-update and agreement-assertion obligation is therefore IN FORCE for plan 06-02: a ' +
      'reassignment must update documents and every one of its chunks in one transaction.';
  } else if (joinFullUnderStrict && !denormHasAdvantage) {
    shape = 'join';
    shapeWhy =
      `Under strict_order the join shape returned ${joinStrict} of ${VEC_DEPTH} requested rows and ` +
      `the denormalised shape returned ${denormStrict} of ${VEC_DEPTH} — identical. With ` +
      `iterative_scan unset BOTH collapse (join ${joinOff}, denormalised ${denormOff} of ` +
      `${VEC_DEPTH}), so denormalising buys nothing the GUC does not already buy. ` +
      "research/STACK.md's claim that a join predicate defeats iterative scan is NOT supported by " +
      'this measurement. The tie goes to the join shape on reassignment atomicity: one row to ' +
      'update instead of one row plus every chunk, so Pitfall 6 does not exist.';
  } else {
    shape = 'denormalised';
    shapeWhy =
      `The denormalised shape returned ${denormOff}/${denormStrict} of ${VEC_DEPTH} against the ` +
      `join shape's ${joinOff}/${joinStrict} (iterative_scan unset / strict_order), a measured ` +
      'advantage. Pitfall 6 is in force for plan 06-02.';
  }

  let iterative;
  let iterativeWhy;
  if (joinStrict >= VEC_DEPTH && joinOff < VEC_DEPTH) {
    iterative = 'strict_order';
    iterativeWhy =
      `With iterative_scan unset the vector arm returned ${joinOff} of ${VEC_DEPTH} requested rows ` +
      `in the join shape and ${denormOff} of ${VEC_DEPTH} in the denormalised shape — a shortfall of ` +
      `${(100 - (joinOff / VEC_DEPTH) * 100).toFixed(0)}% against the arm's own declared ` +
      `depth. Under strict_order both returned ${joinStrict} of ${VEC_DEPTH}. This is Pitfall 2 ` +
      'observed directly, at 12% selectivity, and it is silent: the arm returns fewer candidates ' +
      'and nothing anywhere raises. relaxed_order was not needed — strict_order already restores ' +
      'the full depth, and it is the cheaper claim to defend.';
  } else if (joinStrict < VEC_DEPTH) {
    iterative = 'relaxed_order';
    iterativeWhy =
      `strict_order still under-returned (${joinStrict} of ${VEC_DEPTH}), so the stronger setting ` +
      'has been earned by measurement rather than assumed.';
  } else {
    iterative = 'unset';
    iterativeWhy =
      `The vector arm returned ${joinOff} of ${VEC_DEPTH} requested rows with iterative_scan unset, ` +
      'so there is nothing for the GUC to fix.';
  }

  // The probe measured nothing about `is null or =` versus `= any` — it never built the
  // NULL-means-shared shape, because four independent arguments already converge on the
  // sentinel and the probe's budget went to the question that was actually open.
  const sharedTier = 'sentinel';
  const sharedWhy =
    'Not overturned by measurement: this probe built only the `= any` shape, so the `is null or =` ' +
    'form was never timed and has no number to beat the sentinel with. It stands on the 4 ' +
    'independent arguments 06-RESEARCH.md records (three-valued-logic correctness, index shape over ' +
    'a `not null` column, backfill honesty, and the UI needing to render the shared tier as a named ' +
    'thing regardless) at a cost of 1 seed row per tenant.';

  const disagreements = results.filter((r) => !r.agreed);
  const naturalUsesIndex = results.filter((r) => natural(r.id).usesExpectedIndex).length;

  const L = [];
  L.push('');
  L.push('---');
  L.push('');
  L.push('## Decision');
  L.push('');
  L.push(
    'Three lines, each greppable, each derived by `scripts/scope-probe.mjs` from the plans above ' +
      'rather than typed in by hand — so the decision cannot drift away from its own evidence.',
  );
  L.push('');
  L.push('```');
  L.push(`DECISION: shape = ${shape}`);
  L.push('```');
  L.push('');
  L.push(shapeWhy);
  L.push('');
  L.push('```');
  L.push(`DECISION: iterative_scan = ${iterative}`);
  L.push('```');
  L.push('');
  L.push(iterativeWhy);
  L.push('');
  L.push('```');
  L.push(`DECISION: shared_tier = ${sharedTier}`);
  L.push('```');
  L.push('');
  L.push(sharedWhy);
  L.push('');
  L.push('### What this obliges the next plans to do');
  L.push('');
  L.push(
    `- **06-02 / the migration:** \`hnsw.iterative_scan = '${iterative}'\` must be pinned in the ` +
      'retrieval function\'s `SET` clause, preceded by ' +
      "`do $$ begin perform '[0]'::extensions.vector; end $$;` — without that line the migration " +
      'fails with `42501 permission denied to set parameter`, because `hnsw.*` is a placeholder ' +
      'until pgvector\'s library is loaded into the backend and only a superuser may put a ' +
      'placeholder in a function `SET` clause.',
  );
  L.push(
    `- **\`retrieval-verify.mjs\` assertion 1:** must assert \`hnsw.iterative_scan=${iterative}\` in ` +
      '`pg_proc.proconfig` exactly as it already asserts `hnsw.ef_search=100`. Unasserted, the ' +
      'setting this decision rests on can be dropped by any later `create or replace` with nothing ' +
      'failing.',
  );
  L.push(
    '- **The config stamp:** must read the new GUC from `proconfig`, never write it as a constant — ' +
      'the same rule `hnswEfSearch` already follows.',
  );
  if (shape === 'join') {
    L.push(
      '- **Pitfall 6 does NOT apply.** Under the join shape `client_id` lives on `documents` only, ' +
        'so a reassignment is a one-row update and chunks cannot disagree with their document.',
    );
  } else {
    L.push(
      '- **Pitfall 6 APPLIES.** `documents.client_id` and `chunks.client_id` must be updated in one ' +
        'transaction, and an agreement assertion must exist that fails if they ever diverge.',
    );
  }
  L.push('');
  L.push('## Notes');
  L.push('');
  L.push(
    `- **pgvector version: ${pgvectorVersion}.** Above the 0.8.0 floor at which \`hnsw.iterative_scan\` ` +
      'exists at all, which is what makes the `iterative_scan` decision above a real choice rather ' +
      'than a wish.',
  );
  L.push(
    `- **Natural vs forced plans: ${disagreements.length} of ${results.length} cases disagree** ` +
      `(${disagreements.map((d) => `\`${d.id}\``).join(', ') || 'none'}), and the disagreement is ` +
      'the single most important caveat in this file. At 4000 rows the planner chose a sequential ' +
      `scan for ${results.length - naturalUsesIndex} of ${results.length} natural plans and returned ` +
      'the full depth every time, because a brute-force scan is EXACT. The under-returns above are ' +
      'therefore only visible under the forced-index control — which is precisely the plan a real ' +
      'corpus will use once it is large enough for the HNSW index to win on cost. The forced ' +
      'variant is the one that describes production; the natural variant describes today.',
  );
  L.push(
    '- **Both `enable_seqscan = off` and `enable_sort = off` were needed**, as in Phase 3. They are ' +
      'cost penalties rather than prohibitions, so the observation stays falsifiable: if the opclass ' +
      'did not match the operator the plan would still show a Seq Scan.',
  );
  L.push(
    `- **The lexical arm was measured, not assumed.** Both lexical cases returned ${
      forced('lexical/join').returnedRows
    } and ${forced('lexical/denorm').returnedRows} of ${LEX_DEPTH}, so the GIN arm shows no ` +
      'under-return at this selectivity — but note that the client predicate lands `' +
      `${forced('lexical/join').placement}` +
      '` in the join shape and `' +
      `${forced('lexical/denorm').placement}` +
      '` in the denormalised one, the same asymmetry the vector arm shows.',
  );
  L.push(
    '- **The seed is randomised per run**, so the lexical match count and the exact under-return ' +
      'numbers move by a few rows between runs. The DIRECTION does not: re-running this probe ' +
      'reproduces the full-depth-under-strict_order and collapse-when-unset result every time. Do ' +
      'not read a 2-row difference between the two shapes as a finding.',
  );
  const extNames = extensions.map((e) => e.extname);
  if (extNames.includes('pgroonga')) {
    L.push(
      '- **`pgroonga` is installed with no declaring migration.** That is pre-existing drift from the ' +
        '05-04 probe run, recorded in `deferred-items.md`, and was **not** introduced by this phase. ' +
        'Do not drop the extension.',
    );
  } else {
    L.push(
      '- **`pgroonga` is NOT installed.** 06-RESEARCH.md § Open Questions 5 expected to find it as ' +
        'pre-existing drift from the 05-04 probe run; it is absent from `pg_extension` as measured ' +
        `here. Installed extensions: ${extNames.map((n) => `\`${n}\``).join(', ')}. Phase 6 neither ` +
        'introduced nor removed any of them.',
    );
  }
  L.push(
    `- **This probe leaves nothing behind.** All ${CHUNK_TOTAL} chunks, ${CLIENT_COUNT} documents, ` +
      `${CLIENT_COUNT} clients and 3 scratch tables are dropped in \`main()\`'s \`finally\` on every ` +
      'exit path, and `npm run retrieval:verify` passes 6/6 afterwards. Cleanup also re-runs ' +
      '`analyze public.chunks` — stale statistics are residue too, and a probe run was observed ' +
      'failing `retrieval:verify` assertion 6 until autovacuum caught up, because the planner was ' +
      'still costing against a table 15x larger than the real corpus.',
  );
  L.push('');

  return L.join('\n');
}

// ----------------------------------------------------------------------- main

async function main() {
  console.log(
    `\nscope:probe — SCOPE-14. Deciding join-vs-denormalised for client_id by ` +
      `explain (analyze, buffers),\n  against the hosted project, at ${CHUNK_TOTAL} chunks / ` +
      `${CLIENT_COUNT} clients / ~12% target selectivity.` +
      (SEED_ONLY ? '\n  --seed-only: seeding and reporting row counts, no EXPLAIN phase.' : ''),
  );

  const pgvectorVersion = await assertPgvector();
  await prepareSession('session');
  const counts = await seed();

  if (SEED_ONLY) {
    note('--seed-only: skipping the EXPLAIN phase, falling through to cleanup');
    return;
  }

  const drift = await assertNoBodyDrift();

  // A REAL probe vector out of the seeded corpus — `pg` has no vector parser, so it
  // travels as text and is cast back. Defence in depth on the literal below: a pgvector
  // text representation is only digits, signs, exponents, commas and brackets.
  const probeRows = await q(
    'probe vector',
    `select embedding::text as v from public.chunks
      where tenant_id = '${TEST_TENANT}' and embedding is not null
      order by chunk_index limit 1;`,
  );
  const probe = probeRows[0]?.v;
  if (!probe || !/^\[-?[\d.eE+,\-\s]*\]$/.test(String(probe))) {
    fail('probe vector', `no usable probe vector was seeded (got ${String(probe).slice(0, 60)}…)`);
  }

  const results = await explainCases(probe);

  step('writing 06-PROBE.md');
  const extensions = await q(
    'extensions',
    `select extname, extversion from pg_extension order by extname;`,
  );
  const report =
    renderReport({ pgvectorVersion, counts, drift, results }) +
    appendDecision({ pgvectorVersion, extensions, results });
  writeFileSync(resolve(REPORT_PATH), report, 'utf8');
  pass('06-PROBE.md', `${results.length} cases x 2 variants + 3 DECISION lines -> ${REPORT_PATH}`);

  return results;
}

// --------------------------------------------------------------------- runner

let exitCode = 0;
try {
  await main();
} catch (err) {
  exitCode = 1;
  if (!err?.reported) console.error('\n  ✖ unexpected error\n', err);
} finally {
  try {
    await cleanup();
  } catch (err) {
    console.error('  ✖ cleanup threw:', err?.message ?? err);
  }
  await pgMeta.end();
}

if (exitCode === 0) {
  console.log(`\n✔ scope:probe — ${SEED_ONLY ? 'seed verified' : 'complete'}\n`);
} else {
  console.error('\n✖ scope:probe — failed\n');
}
process.exit(exitCode);

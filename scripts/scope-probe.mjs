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
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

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
  cleanupDone = true;
  pass('cleanup verified', '0 test tenants, 0 test chunks, 0 scratch tables');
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
    return { pgvectorVersion, counts };
  }

  return { pgvectorVersion, counts };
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

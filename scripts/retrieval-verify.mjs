#!/usr/bin/env node
/**
 * retrieval:verify — machine proof of the two Phase 3 success criteria that cannot
 * be seen in the UI. Runs against the HOSTED project via SUPABASE_DB_URL; Docker and
 * psql are absent on this machine, so it follows the `db-verify.mjs --remote` path.
 *
 * WHY THIS DOES NOT ASSERT "no Seq Scan":
 *   At ~55 rows PostgreSQL correctly prefers a sequential scan over the HNSW index —
 *   pgvector's cost model deliberately produces that, and it is right to. Asserting
 *   the ABSENCE of Seq Scan would fail against a perfectly healthy schema, and the
 *   natural fix would be to weaken the assertion until it passes, losing the check.
 *   What the criterion actually needs to prove is that the index is USABLE by the
 *   operator the RPC uses — the operator/opclass mismatch that silently disables
 *   vector search forever. That is provable at any table size with
 *   `set enable_seqscan = off`, which is a large COST PENALTY, not a prohibition:
 *   if the opclass did not match `<=>`, the plan would STILL show a Seq Scan and this
 *   assertion would correctly fail.
 *
 * WHY `enable_sort = off` IS ALSO SET (deviation from the plan, measured, not assumed):
 *   `enable_seqscan = off` ALONE is not sufficient at this corpus size. Measured on
 *   the live project at 55 chunks, the planner simply switched to a different
 *   non-sequential path and still ignored the vector index:
 *
 *     Limit -> Sort (top-N heapsort)
 *       -> Nested Loop
 *         -> Bitmap Heap Scan on chunks c
 *           -> Bitmap Index Scan on chunks_tenant_idx
 *
 *   Reading that as a failure would have meant weakening the assertion — the exact
 *   trap this file exists to avoid. `enable_sort = off` closes the remaining escape
 *   route, and it is the SAME KIND of knob: a cost penalty, not a prohibition. With
 *   both off the plan becomes
 *
 *     Limit -> Nested Loop
 *       -> Index Scan using chunks_embedding_hnsw_idx on chunks c
 *            Order By: (embedding <=> $vector)
 *
 *   The assertion stays falsifiable, and assertion 2c PROVES that it is falsifiable
 *   by running the identical query through `<->` and `<#>` — operators the
 *   `vector_cosine_ops` index cannot serve. Those two must NOT name the index. If
 *   they ever did, this whole check would be meaningless and the script says so.
 *
 * WHY IT EXPLAINS THE BODY, NOT THE FUNCTION:
 *   `match_chunks` carries two SET clauses, so pg_proc.proconfig is non-null and
 *   PostgreSQL can NEVER inline it. `EXPLAIN ANALYZE select * from match_chunks(...)`
 *   returns a bare `Function Scan` with no inner plan — which is easy to misread as
 *   "no Seq Scan, therefore pass". Assertion 2 below therefore EXPLAINs the body
 *   query, and assertion 1 checks pg_get_functiondef so the two cannot drift apart.
 *   The real inner plan is only visible via auto_explain, whose output goes to the
 *   Postgres logs and therefore cannot be read by a script — which is precisely why
 *   D-24 splits this into "script asserts, human eyeballs".
 *
 * Usage:  npm run retrieval:verify
 * Exit 0 = 4/4 assertions passed. Exit 1 = the first failure, with its reason.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// ------------------------------------------------------------------ constants

/** The seed tenant. "Tenant A" — the one a real search runs as. */
const TENANT_A = '00000000-0000-0000-0000-000000000001';
/** D-25: a fixed, obviously-test tenant, deleted on every exit path. */
const TEST_TENANT = '00000000-0000-0000-0000-0000000000ff';
const TEST_TENANT_NAME = 'ZZZ TEST TENANT — retrieval:verify';
const TEST_DOC_TITLE = 'ZZZ TEST DOC — retrieval:verify';
const TEST_DOC_PATH = `${TEST_TENANT}/zzz-retrieval-verify/zzz-test.txt`;
const FOREIGN_MARKER = 'ZZZ FOREIGN TENANT CHUNK';
const FOREIGN_CONTENT = `${FOREIGN_MARKER} — retrieval:verify`;
const HNSW_INDEX = 'chunks_embedding_hnsw_idx';

// -------------------------------------------------------------------- helpers

/** Minimal dotenv reader — copied from scripts/db-verify.mjs. Avoids a dependency
 *  just to read one key, and keeps this script's env handling identical to the
 *  schema verifier's. */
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

let passed = 0;

function pass(step, detail) {
  passed += 1;
  console.log(`  ✔ ${step}${detail ? ` — ${detail}` : ''}`);
}

/** Throws rather than exiting, so main()'s `finally` always gets to clean up. */
function fail(step, reason) {
  const err = new Error(`FAILED: ${step}\n        ${reason}`);
  err.reported = true;
  console.error(`\n  ✖ ${step}\n        ${reason}\n`);
  throw err;
}

/** Collapses whitespace and lowercases, so a fragment match is not defeated by
 *  the reformatting pg_get_functiondef does to the stored source. */
const norm = (s) => String(s).replace(/\s+/g, ' ').toLowerCase();

/** Walks an EXPLAIN (format json) tree and returns "Node Type[index]" crumbs.
 *  Used for human-readable output: the raw JSON carries a 19 KB vector literal in
 *  every Sort Key / Order By and is unreadable in a terminal. */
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

// ----------------------------------------------------------------- connection

const connectionString = readEnvVar(resolve('.env.local'), 'SUPABASE_DB_URL');
if (!connectionString) {
  console.error('\n  ✖ SUPABASE_DB_URL is not set in .env.local — see .env.example for its shape.\n');
  process.exit(1);
}

// postgres-meta attaches a fresh `once('error')` handler to the pool per query.
// This script issues ~20, which trips Node's default 10-listener ceiling and
// prints a MaxListenersExceededWarning that reads exactly like a failure in a
// verification script. Swallow that one warning; re-print everything else.
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w.name === 'MaxListenersExceededWarning') return;
  console.warn(w.stack ?? String(w));
});

const { PostgresMeta } = await import('@supabase/postgres-meta');
// `max: 1` is LOAD-BEARING. Assertion 2 sets session GUCs (enable_seqscan,
// enable_sort, hnsw.ef_search) in one query and reads a plan in the next; with a
// larger pool the second query could land on a different physical connection where
// none of those settings exist, and every plan measured afterwards would be a lie.
// SUPABASE_DB_URL points at the pooler on port 5432 (SESSION mode) — on port 6543
// (transaction mode) session GUCs would not survive either, which is what the
// settings-stuck guard below actually detects.
const pgMeta = new PostgresMeta({ connectionString, max: 1 });

/** Raw form: returns { data, error } without failing. Used where the error IS the
 *  assertion (assertion 4). */
const tryQuery = (sql) => pgMeta.query(sql);

/** Failing form: any error aborts the run with the step name attached. */
async function q(step, sql) {
  const { data, error } = await pgMeta.query(sql);
  if (error) fail(step, `SQL error ${error.code ?? ''}: ${error.message}`);
  return data ?? [];
}

// ------------------------------------------------------------------- teardown

let testTenantCreated = false;
let cleanupDone = false;
const MANUAL_CLEANUP_SQL = `delete from public.tenants where id = '${TEST_TENANT}';`;

/** D-25: the foreign tenant must never survive this script, including after a
 *  failed assertion. Called from main()'s `finally`. */
async function cleanup() {
  if (!testTenantCreated || cleanupDone) return;
  // documents.tenant_id and chunks.tenant_id are ON DELETE CASCADE, so one delete
  // removes the document and the chunk with it.
  const { error } = await tryQuery(MANUAL_CLEANUP_SQL);
  if (error) {
    console.error(`  ✖ cleanup FAILED: ${error.message}\n        run this by hand: ${MANUAL_CLEANUP_SQL}`);
    return;
  }
  const { data } = await tryQuery(
    `select count(*)::int as n from public.tenants where id = '${TEST_TENANT}';`,
  );
  const remaining = data?.[0]?.n;
  if (remaining !== 0) {
    console.error(`  ✖ cleanup left ${remaining} row(s) — run this by hand: ${MANUAL_CLEANUP_SQL}`);
    return;
  }
  cleanupDone = true;
  console.log(`  cleanup: verified — count(tenants where id = ...ff) = 0`);
}

// `exit` handlers are synchronous; a DELETE cannot be awaited here. So this is a
// loud last-resort notice rather than a second cleanup path — it only fires if the
// process died in a way that skipped main()'s `finally` (SIGINT, a crash in the
// driver). Mirrors smoke-process.mjs's "never leave residue" discipline.
process.on('exit', () => {
  if (testTenantCreated && !cleanupDone) {
    console.error(
      `\n  ⚠ THE TEST TENANT MAY STILL EXIST IN THE LIVE DATABASE.\n` +
        `    Run this in the Supabase SQL Editor:\n      ${MANUAL_CLEANUP_SQL}\n`,
    );
  }
});

// ----------------------------------------------------------------------- main

async function main() {
  console.log('\nretrieval:verify — proving Phase 3 success criteria 4 and 5 against the hosted project\n');

  // ============================================================ ASSERTION 1
  // hnsw.ef_search is pinned (EMB-04). Table-size independent, no plan required.
  const fns = await q(
    '1) match_chunks is pinned and has not drifted',
    `select p.proconfig, p.prosecdef, pg_get_functiondef(p.oid) as def
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'match_chunks';`,
  );

  if (fns.length !== 1) {
    fail(
      '1) match_chunks is pinned and has not drifted',
      `expected exactly one public.match_chunks, found ${fns.length}. More than one means an ` +
        'overload exists and the RPC the app calls may not be the one asserted here.',
    );
  }
  const { proconfig, prosecdef, def } = fns[0];
  const config = Array.isArray(proconfig) ? proconfig : [];

  if (!config.includes('hnsw.ef_search=100')) {
    fail(
      '1) match_chunks is pinned and has not drifted',
      `proconfig does not pin hnsw.ef_search=100 — got ${JSON.stringify(proconfig)}. Without it ` +
        'the RPC searches with ef_search=40 and silently loses recall.',
    );
  }
  const searchPath = config.find((c) => c.startsWith('search_path='));
  if (!searchPath) {
    fail(
      '1) match_chunks is pinned and has not drifted',
      `proconfig has no search_path entry — got ${JSON.stringify(proconfig)}.`,
    );
  }
  if (!searchPath.includes('extensions')) {
    fail(
      '1) match_chunks is pinned and has not drifted',
      `search_path is "${searchPath}" and does not include "extensions". pgvector lives in the ` +
        'extensions schema, so the <=> operator is not resolvable. Do NOT "fix" the Supabase ' +
        'advisor warning by setting search_path = \'\' on this function.',
    );
  }
  if (prosecdef !== false) {
    fail(
      '1) match_chunks is pinned and has not drifted',
      'FOUND-04 violated: match_chunks is SECURITY DEFINER. Milestone 2 RLS would then enforce ' +
        'nothing on the hottest query in the product.',
    );
  }

  // Drift check: the body EXPLAINed in assertion 2 must still be the body deployed.
  const normalisedDef = norm(def);
  const REQUIRED_FRAGMENTS = [
    'order by c.embedding <=> p_query_embedding',
    '1 - (c.embedding <=> p_query_embedding) as similarity',
    'c.embedding is not null',
    "d.status = 'ready'",
  ];
  const missing = REQUIRED_FRAGMENTS.filter((f) => !normalisedDef.includes(norm(f)));
  if (missing.length > 0) {
    fail(
      '1) match_chunks is pinned and has not drifted',
      `the deployed body no longer contains: ${missing.map((m) => `"${m}"`).join(', ')}. ` +
        'Assertion 2 EXPLAINs a hand-written copy of this body; if they diverge, assertion 2 ' +
        'measures a query the product does not run.',
    );
  }
  pass(
    '1) match_chunks is pinned and has not drifted',
    `proconfig ${JSON.stringify(config)}, security invoker, all 4 body fragments present`,
  );

  // ============================================================ ASSERTION 2
  // The HNSW index is usable by <=>.
  const STEP2 = `2) ${HNSW_INDEX} is usable by <=>`;

  // 2a. A REAL probe vector, as text — `pg` has no vector parser, so cast it.
  const probeRows = await q(
    STEP2,
    `select embedding::text as v from public.chunks
      where tenant_id = '${TENANT_A}' and embedding is not null limit 1;`,
  );
  if (probeRows.length === 0) {
    fail(STEP2, 'no embedded chunk found — run `npm run embed:backfill` first');
  }
  const probe = probeRows[0].v;
  // Defence in depth: this literal is inlined into SQL below. A pgvector text
  // representation is only digits, signs, exponents, commas and brackets.
  if (!/^\[-?[\d.eE+,\-\s]*\]$/.test(probe)) {
    fail(STEP2, `the probe vector does not look like a pgvector literal: ${probe.slice(0, 60)}…`);
  }

  // 2b. Settings, as SEPARATE sequential calls on the SAME connection. Session-scoped
  // `set`, NOT `set local`: `set local` outside an explicit transaction is a no-op,
  // and a begin/rollback spanning separate driver calls is exactly the thing that
  // silently does not apply.
  await q(STEP2, 'set search_path = public, extensions;');
  await q(STEP2, 'set hnsw.ef_search = 100;');
  await q(STEP2, 'set enable_seqscan = off;');
  await q(STEP2, 'set enable_sort = off;'); // see the docblock — measured, not assumed
  const settings = await q(
    STEP2,
    `select current_setting('enable_seqscan') as seqscan,
            current_setting('enable_sort')    as sort,
            current_setting('hnsw.ef_search') as ef;`,
  );
  const { seqscan, sort, ef } = settings[0] ?? {};
  if (seqscan !== 'off' || sort !== 'off' || ef !== '100') {
    fail(
      STEP2,
      `session settings did not persist across pgMeta.query() calls; add "pg" as a devDependency ` +
        `and drive a single pg.Client instead (got enable_seqscan=${seqscan}, ` +
        `enable_sort=${sort}, hnsw.ef_search=${ef})`,
    );
  }

  // 2c. The body query, parameterised only by the distance operator, so the same
  // text can serve as its own negative control.
  const bodyFor = (op) => `
    select c.id, 1 - (c.embedding ${op} '${probe}'::extensions.vector) as similarity
      from public.chunks c
      join public.documents d on d.id = c.document_id
     where c.tenant_id = '${TENANT_A}'
       and d.tenant_id = '${TENANT_A}'
       and d.status = 'ready'
       and c.embedding is not null
     order by c.embedding ${op} '${probe}'::extensions.vector
     limit 8;`;

  const planFor = async (op) => {
    const rows = await q(STEP2, `explain (analyze, buffers, format json)${bodyFor(op)}`);
    return rows[0]?.['QUERY PLAN'] ?? rows[0] ?? null;
  };

  const cosinePlan = await planFor('<=>');
  if (!JSON.stringify(cosinePlan).includes(HNSW_INDEX)) {
    fail(
      STEP2,
      `the plan for the <=> query does NOT name ${HNSW_INDEX}, even with enable_seqscan and ` +
        `enable_sort off. The vector_cosine_ops opclass does not match the <=> operator, so ` +
        `vector search is running as a brute-force scan with no error anywhere:\n` +
        summarisePlan(cosinePlan).join('\n        '),
    );
  }

  // The negative control. `<->` (L2) and `<#>` (inner product) cannot be served by a
  // vector_cosine_ops index. If either one still named the index, the assertion above
  // would be matching noise and would prove nothing.
  for (const op of ['<->', '<#>']) {
    const otherPlan = await planFor(op);
    if (JSON.stringify(otherPlan).includes(HNSW_INDEX)) {
      fail(
        STEP2,
        `NEGATIVE CONTROL FAILED: the plan for the ${op} query also names ${HNSW_INDEX}. ` +
          'A vector_cosine_ops index cannot serve that operator, so the positive assertion above ' +
          'is matching something other than real index usage and must not be trusted.',
      );
    }
  }

  console.log(
    `      variant: enable_seqscan=off, enable_sort=off, ef_search=100, index required to APPEAR in plan\n` +
      `      plan: ${summarisePlan(cosinePlan).join(' / ').trim()}\n` +
      `      negative control: <-> and <#> do NOT name ${HNSW_INDEX}`,
  );
  pass(STEP2, `plan names ${HNSW_INDEX}; <-> and <#> do not`);

  // Leave the connection clean for the assertions that follow.
  await q(STEP2, 'reset all;');

  // ============================================================ ASSERTION 3
  const STEP3 = '3) tenant isolation — a foreign chunk with an IDENTICAL vector is never returned';

  // Pre-clean: a previous interrupted run could have left the row, and
  // documents.storage_path is UNIQUE, so the insert below would fail on residue.
  await q(STEP3, MANUAL_CLEANUP_SQL);

  await q(
    STEP3,
    `insert into public.tenants (id, name) values ('${TEST_TENANT}', '${TEST_TENANT_NAME}');`,
  );
  testTenantCreated = true;

  const docRows = await q(
    STEP3,
    `insert into public.documents
       (tenant_id, title, filename, mime_type, byte_size, storage_path, status)
     values ('${TEST_TENANT}', '${TEST_DOC_TITLE}', 'zzz-test.txt', 'text/plain', 1,
             '${TEST_DOC_PATH}', 'ready')
     returning id;`,
  );
  const foreignDocId = docRows[0]?.id;
  if (!foreignDocId) fail(STEP3, 'the foreign documents row was not created');

  // The SAME probe vector. This is the strong form: if the tenancy filter were
  // missing this row would rank at or near #1 (cosine similarity 1.0 against itself),
  // so its absence cannot be explained away as "it just scored low".
  await q(
    STEP3,
    `insert into public.chunks
       (tenant_id, document_id, chunk_index, content, token_count,
        embedding, embedding_model, embedding_dims)
     values ('${TEST_TENANT}', '${foreignDocId}', 0, '${FOREIGN_CONTENT}', 1,
             '${probe}'::extensions.vector, 'text-embedding-3-small', 1536);`,
  );

  // Control: the foreign chunk IS findable — as its own tenant. Without this, an
  // absent row in the tenant-A search could be explained by the fixture being
  // invisible for some unrelated reason (wrong status, NULL vector), and the
  // isolation assertion would pass for the wrong cause.
  const foreignOwnSearch = await q(
    STEP3,
    `select chunk_id, content, similarity
       from public.match_chunks('${TEST_TENANT}', '${probe}'::extensions.vector, 20, 0.0, null);`,
  );
  const selfHit = foreignOwnSearch.find((r) => String(r.content).includes(FOREIGN_MARKER));
  if (!selfHit) {
    fail(
      STEP3,
      'the foreign chunk is not returned even by a search run as its OWN tenant, so its absence ' +
        'from the tenant-A search below would prove nothing about isolation',
    );
  }

  const tenantASearch = await q(
    STEP3,
    `select chunk_id, content, similarity
       from public.match_chunks('${TENANT_A}', '${probe}'::extensions.vector, 20, 0.0, null);`,
  );
  if (tenantASearch.length === 0) {
    fail(STEP3, 'search returned nothing; isolation was not actually exercised');
  }
  const leaked = tenantASearch.filter((r) => String(r.content).includes(FOREIGN_MARKER));
  if (leaked.length > 0) {
    fail(
      STEP3,
      `CROSS-TENANT LEAK: ${leaked.length} chunk(s) belonging to ${TEST_TENANT} were returned by a ` +
        `search run as ${TENANT_A}`,
    );
  }
  pass(
    STEP3,
    `foreign chunk scores ${Number(selfHit.similarity).toFixed(4)} for its own tenant and rank ` +
      `${foreignOwnSearch.indexOf(selfHit) + 1}; absent from all ${tenantASearch.length} rows ` +
      `returned to tenant A`,
  );

  // ============================================================ ASSERTION 4
  const STEP4 = '4) match_chunks raises when called with no tenant id';
  const noTenant = await tryQuery(
    `select * from public.match_chunks('${probe}'::extensions.vector, 8);`,
  );
  if (!noTenant.error) {
    fail(STEP4, 'match_chunks accepted a call with no tenant id');
  }
  const signature = `${String(noTenant.error.message ?? '')}${String(noTenant.error.code ?? '')}`;
  if (!/does not exist|42883/i.test(signature)) {
    fail(
      STEP4,
      `the call failed, but not with the expected "no such function" signature: ${signature}`,
    );
  }
  console.log(
    '      layer: direct SQL -> SQLSTATE 42883 (no matching overload). Through supabase-js the same\n' +
      '      omission is a TypeScript compile error, and through PostgREST it is HTTP 404 PGRST202.',
  );
  pass(STEP4, `SQLSTATE ${noTenant.error.code ?? '?'} — ${String(noTenant.error.message).split('\n')[0]}`);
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
  console.log(`\n✔ retrieval:verify — ${passed}/4 assertions passed\n`);
} else {
  console.error(`\n✖ retrieval:verify — failed after ${passed}/4 assertions\n`);
}
process.exit(exitCode);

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
 *   The retrieval function carries multiple SET clauses, so pg_proc.proconfig is non-null
 *   and PostgreSQL can NEVER inline it. `EXPLAIN ANALYZE select * from
 *   search_chunks_scoped(...)` returns a bare `Function Scan` with no inner plan —
 *   which is easy to misread as "no Seq Scan, therefore pass". Assertions 2 and 6
 *   below therefore EXPLAIN the two arms' body queries, and assertion 1 checks
 *   pg_get_functiondef so the copies cannot drift apart from the deployment. The real
 *   inner plan is only visible via auto_explain, whose output goes to the Postgres
 *   logs and therefore cannot be read by a script — which is precisely why D-24
 *   splits this into "script asserts, human eyeballs".
 *
 * WHAT PLAN 05-11 CHANGED, AND THE RULE IT FOLLOWED:
 *   `0003_hybrid_search.sql` renamed the retrieval function, dropped its predecessor
 *   and replaced the single vector query with a two-arm fusion. Four places in this
 *   file named the old shape and stopped passing. The reflex — delete the offending
 *   fragment until the script goes green — is the exact failure this docblock warns
 *   against, so the repair went the other way: the assertion count went from FOUR to
 *   SIX, and the body-drift fragment list from four entries to TWELVE.
 *
 *     A5 is new: the superseded pre-fusion function must be absent from pg_proc
 *        ENTIRELY. "Exactly one X" would still pass if somebody re-added the
 *        overload under the old name; "zero of the old AND exactly one of the new"
 *        cannot. That overload takes no query terms and applies no fusion, so it is
 *        the unscoped path a stale bundle or a hand-written SQL Editor query reaches.
 *     A6 is new: the lexical arm has an index too, and it was never asserted. It is
 *        proved usable by the SAME falsifiable structure assertion 2 uses — a cost
 *        penalty rather than a prohibition, plus a NEGATIVE CONTROL through a
 *        predicate a `gin (content_tsv)` index cannot serve. Without that control the
 *        positive assertion matches noise, which is what 2c exists to prevent.
 *        OBSERVED FAILING, both halves, by deliberate misdirection on the live project:
 *        point the positive assertion at the trigram index and it fails (the @@ plan
 *        names the tsvector index and only that one); point the negative control at the
 *        trigram index — which the `like '%…%'` predicate genuinely DOES reach — and it
 *        fails too. Assertion 6 is therefore index-SPECIFIC in both directions, not
 *        "some index was used". Re-run the misdirection before trusting any edit here.
 *
 * WHAT PLAN 06-03 CHANGED:
 *   `0005_scoped_retrieval.sql` renamed the function again, to `search_chunks_scoped`, and
 *   added a MANDATORY `p_client_ids` parameter with no default — SCOPE-04's one predicate
 *   location. The two arms' body copies (assertions 2 and 6) gained the `allowed_docs` CTE
 *   both arms now read from instead of their own separate joins, and the drift fragment
 *   list gained `allowed_docs` and `d.client_id = any` — added, per the same rule, never in
 *   place of an existing fragment. Assertion 5 now checks for zero of EVERY superseded name,
 *   not just the immediately-prior one, because a resurrected two-migrations-ago overload
 *   would be exactly as unscoped as a resurrected one-migration-ago overload. Assertions 3
 *   and 4's direct SQL calls gained the new positional argument, and the cleanup helper now
 *   deletes in explicit dependency order — `documents.client_id` has `on delete restrict`,
 *   so a single cascading `delete from tenants` can hit that restriction mid-cascade if
 *   Postgres processes the clients cascade before the documents one.
 *
 * Usage:  npm run retrieval:verify
 * Exit 0 = 6/6 assertions passed. Exit 1 = the first failure, with its reason.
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
/** The lexical arm's index — `gin (content_tsv)`, created by 0002_lexical_columns.sql. */
const LEXICAL_INDEX = 'chunks_content_tsv_idx';
/**
 * The trigram index over the SAME column, created by 0002 so LEX-05's mechanism
 * comparison would be a query change rather than a second backfill. The trigram arm
 * LOST that comparison in 05-09 (MRR 0.0036 against ts_rank_cd's 0.1495) and did not
 * ship, so this index serves no arm today. It is used below as assertion 6's negative
 * control precisely because it is the index a `like '%…%'` predicate CAN reach — which
 * makes "the tsvector index is not named" a real observation rather than the absence of
 * any index at all.
 */
const TRIGRAM_INDEX = 'chunks_content_norm_trgm_idx';
/** FUSE-07 / SCOPE-04. The one retrieval function, matching lib/rag/config.ts's RETRIEVAL_FUNCTION. */
const RETRIEVAL_FN = 'search_chunks_scoped';
/** The superseded retrieval function names, oldest first. Assertion 5 must find ZERO of
 *  every name in this list, forever — a name only ever gets appended here, never removed,
 *  which is the same "the list may grow and may not shrink" rule the drift fragments follow. */
const SUPERSEDED_RETRIEVAL_FNS = ['match_chunks', 'search_chunks_hybrid'];
/** How many assertions this script is contracted to run. Plan 05-11's rule: this number
 *  may go up and may never go down. It was 4 before the fusion landed. */
const TOTAL_ASSERTIONS = 6;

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
// EXPLICIT ORDER, not a single cascading delete. documents.client_id has `on delete
// restrict` (06-02's SCOPE-10 guarantee); a bare `delete from tenants` cascades to both
// `documents` (cascade) and `clients` (cascade) via two separate FKs, and if Postgres
// processes the clients cascade before the documents one, deleting a client that a
// not-yet-deleted document still restricts against raises mid-cascade. Deleting documents
// first removes the restricting reference before clients are ever touched; chunks cascade
// from documents automatically.
const MANUAL_CLEANUP_SQL = `
  delete from public.documents where tenant_id = '${TEST_TENANT}';
  delete from public.clients where tenant_id = '${TEST_TENANT}';
  delete from public.tenants where id = '${TEST_TENANT}';
`;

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
  console.log(
    '\nretrieval:verify — proving Phase 3 success criteria 4 and 5, and FUSE-06/FUSE-07, ' +
      `against the hosted project\n  ${TOTAL_ASSERTIONS} assertions: pinned+drift, vector index, ` +
      'tenant isolation, missing-tenant, superseded-absent, lexical index\n',
  );

  // ============================================================ ASSERTION 1
  // hnsw.ef_search is pinned (EMB-04). Table-size independent, no plan required.
  const STEP1 = `1) ${RETRIEVAL_FN} is pinned and has not drifted`;
  const fns = await q(
    STEP1,
    `select p.proconfig, p.prosecdef, pg_get_functiondef(p.oid) as def
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = '${RETRIEVAL_FN}';`,
  );

  if (fns.length !== 1) {
    fail(
      STEP1,
      `expected exactly one public.${RETRIEVAL_FN}, found ${fns.length}. More than one means an ` +
        'overload exists and the RPC the app calls may not be the one asserted here.',
    );
  }
  const { proconfig, prosecdef, def } = fns[0];
  const config = Array.isArray(proconfig) ? proconfig : [];

  if (!config.includes('hnsw.ef_search=100')) {
    fail(
      STEP1,
      `proconfig does not pin hnsw.ef_search=100 — got ${JSON.stringify(proconfig)}. Without it ` +
        'the RPC searches with ef_search=40 and silently loses recall.',
    );
  }
  // SCOPE-14, mechanised. 06-PROBE.md measured: with hnsw.iterative_scan UNSET, the vector
  // arm returned 15 of its requested 60 candidates at 12% client selectivity — a silent 75%
  // shortfall, because post-filtering discards HNSW candidates and nothing refills them.
  // strict_order restored 60/60 on both candidate schemas. This is a MEASUREMENT pinned in
  // proconfig, not a default, and its absence is exactly the silent failure mode assertion 1
  // already exists to catch for hnsw.ef_search.
  if (!config.includes('hnsw.iterative_scan=strict_order')) {
    fail(
      STEP1,
      `proconfig does not pin hnsw.iterative_scan=strict_order — got ${JSON.stringify(proconfig)}. ` +
        '06-PROBE.md measured this GUC as required: unset, the vector arm silently returns a ' +
        'fraction of its declared depth once a client predicate is in play.',
    );
  }
  const searchPath = config.find((c) => c.startsWith('search_path='));
  if (!searchPath) {
    fail(STEP1, `proconfig has no search_path entry — got ${JSON.stringify(proconfig)}.`);
  }
  if (!searchPath.includes('extensions')) {
    fail(
      STEP1,
      `search_path is "${searchPath}" and does not include "extensions". pgvector lives in the ` +
        'extensions schema, so the <=> operator is not resolvable. Do NOT "fix" the Supabase ' +
        'advisor warning by setting search_path = \'\' on this function.',
    );
  }
  if (prosecdef !== false) {
    fail(
      STEP1,
      `FOUND-04 violated: ${RETRIEVAL_FN} is SECURITY DEFINER. Milestone 2 RLS would then ` +
        'enforce nothing on the hottest query in the product.',
    );
  }

  // THE TRIGRAM BRANCH, ASSERTED IN THE DIRECTION IT ACTUALLY WENT.
  // A trigram lexical arm would need `pg_trgm.strict_word_similarity_threshold` pinned in
  // this function's SET clause, for the same reason hnsw.ef_search is: a GUC left at its
  // default silently changes what the arm returns. That arm lost 05-09's comparison and
  // did NOT ship, so the entry must be ABSENT. Asserting the absence rather than skipping
  // the check is what keeps the two branches distinguishable — a version of this script
  // that only tested the branch that shipped would go green on either.
  const trigramGuc = config.find((c) => c.startsWith('pg_trgm.'));
  if (trigramGuc) {
    fail(
      STEP1,
      `proconfig pins "${trigramGuc}", which means a trigram arm shipped after all. 05-09 ` +
        'measured that arm at MRR 0.0036 against ts_rank_cd\'s 0.1495 and dropped it. If it ' +
        'has legitimately returned, change this branch to REQUIRE the entry — do not delete ' +
        'the check, or neither branch is tested.',
    );
  }

  // Drift check: the bodies EXPLAINed in assertions 2 and 6 must still be the bodies
  // deployed. TWELVE fragments, up from four before the fusion landed. Each one names an
  // invariant whose absence would be a real defect, not merely a text change:
  //   - the join shape (an intersection-only join can merely reorder the intersection,
  //     which deletes the whole point of fusing two arms)
  //   - both reciprocal-rank terms, each with its coalesce (NULL + 0.0164 is NULL, and
  //     every single-arm row would sort to one end of the list regardless of its rank)
  //   - the lexical predicate and the ranking function (ts_rank_cd needs POSITIONAL
  //     information; a stripped tsvector returns a silent zero on every row, which reads
  //     from outside as "hybrid did not help" rather than as a defect)
  //   - both tenant and status filters (a missing one is a cross-tenant or unpublished leak)
  //   - both arm depth limits (an arm sized from the requested row count would make
  //     recall@5 and recall@20 describe two different retrieval systems)
  //   - the final ordering INCLUDING the declared tiebreak (HARN-04: the reciprocal-rank
  //     sum produces genuine exact ties at every position, so without the secondary sort
  //     two runs of the identical configuration return different lists)
  const normalisedDef = norm(def);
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
    // ADDED in 06-03. SCOPE-04's one predicate location: both arms read document
    // visibility from this single CTE instead of carrying their own copies.
    'allowed_docs',
    'd.client_id = any (p_client_ids)',
  ];
  const missing = REQUIRED_FRAGMENTS.filter((f) => !normalisedDef.includes(norm(f)));
  if (missing.length > 0) {
    fail(
      STEP1,
      `the deployed body no longer contains: ${missing.map((m) => `"${m}"`).join(', ')}. ` +
        'Assertions 2 and 6 EXPLAIN hand-written copies of this body; if they diverge, they ' +
        'measure a query the product does not run. Update the copy, never the fragment list ' +
        'alone — this list may grow and may not shrink.',
    );
  }
  pass(
    STEP1,
    `proconfig ${JSON.stringify(config)}, security invoker, no trigram GUC, all ` +
      `${REQUIRED_FRAGMENTS.length} body fragments present`,
  );

  // ============================================================ ASSERTION 2
  // The HNSW index is usable by <=>.
  const STEP2 = `2) ${HNSW_INDEX} is usable by <=> (the VECTOR arm)`;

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

  // 2c. The VECTOR ARM's CTE, parameterised only by the distance operator, so the same
  // text can serve as its own negative control.
  //
  // UPDATED IN 06-03 to the `allowed_docs` + `vec_raw` shape of the scoped function: one
  // CTE selects every document the tenant's clients can see, and `vec_raw` filters against
  // it via `document_id in (...)` instead of joining `documents` and carrying its own
  // tenant/status predicates — the same hoist SCOPE-04 makes inside the real function.
  // `client_id = any(...)` is populated with EVERY client id tenant A has, which is the
  // EXPLAIN-time equivalent of "no client filtering" and keeps this assertion measuring
  // index usability, not scoping (06-09 owns proving the scope itself is enforced).
  const bodyFor = (op) => `
    with allowed_docs as (
      select d.id from public.documents d
       where d.tenant_id = '${TENANT_A}'
         and d.status = 'ready'
         and d.client_id = any (array(select id from public.clients where tenant_id = '${TENANT_A}'))
    )
    select c.id,
           1 - (c.embedding ${op} '${probe}'::extensions.vector) as similarity,
           c.document_id,
           c.chunk_index
      from public.chunks c
     where c.tenant_id = '${TENANT_A}'
       and c.embedding is not null
       and c.document_id in (select id from allowed_docs)
     order by c.embedding ${op} '${probe}'::extensions.vector, c.document_id, c.chunk_index
     limit 60;`;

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

  // SCOPE-01/06-02: documents.client_id is NOT NULL, so this fixture needs a client row of
  // its own before it can own a document. Uses the tenant's own sentinel (shared_client_id)
  // rather than a second ad hoc client — this assertion measures TENANT isolation, and which
  // client owns the foreign document is irrelevant to that.
  const clientRows = await q(
    STEP3,
    `insert into public.clients (id, tenant_id, name)
     values (public.shared_client_id('${TEST_TENANT}'), '${TEST_TENANT}', '${TEST_TENANT_NAME} — shared')
     returning id;`,
  );
  const foreignClientId = clientRows[0]?.id;
  if (!foreignClientId) fail(STEP3, 'the foreign clients row was not created');

  const docRows = await q(
    STEP3,
    `insert into public.documents
       (tenant_id, client_id, title, filename, mime_type, byte_size, storage_path, status)
     values ('${TEST_TENANT}', '${foreignClientId}', '${TEST_DOC_TITLE}', 'zzz-test.txt',
             'text/plain', 1, '${TEST_DOC_PATH}', 'ready')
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
  //
  // The term array is deliberately EMPTY. `websearch_to_tsquery('simple', '')` matches
  // nothing, so the lexical arm contributes no rows and the fused ordering is
  // byte-identical to pure vector search — proved by 05-10's `zzzqqq` control. That keeps
  // this assertion measuring tenancy and nothing else: a foreign row absent because the
  // lexical arm did not match it would prove nothing about the tenant filter.
  const foreignOwnSearch = await q(
    STEP3,
    `select chunk_id, content, similarity
       from public.${RETRIEVAL_FN}(
         '${TEST_TENANT}', '${probe}'::extensions.vector, array[]::text[],
         array['${foreignClientId}']::uuid[], 20);`,
  );
  const selfHit = foreignOwnSearch.find((r) => String(r.content).includes(FOREIGN_MARKER));
  if (!selfHit) {
    fail(
      STEP3,
      'the foreign chunk is not returned even by a search run as its OWN tenant, so its absence ' +
        'from the tenant-A search below would prove nothing about isolation',
    );
  }

  // Every client id tenant A has — this assertion measures TENANT isolation, so the client
  // scope is deliberately as wide as tenant A allows, the same EXPLAIN-time stand-in
  // assertion 2c and 6 use. Narrow client-level scoping is proven separately (06-09).
  const tenantASearch = await q(
    STEP3,
    `select chunk_id, content, similarity
       from public.${RETRIEVAL_FN}(
         '${TENANT_A}', '${probe}'::extensions.vector, array[]::text[],
         array(select id from public.clients where tenant_id = '${TENANT_A}')::uuid[], 20);`,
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
  const STEP4 = `4) ${RETRIEVAL_FN} raises when called with no tenant id`;
  // The full argument list minus its FIRST parameter — embedding, terms, count. There is
  // no overload with that shape and there must never be one: p_tenant_id has no default,
  // so a caller that forgets it fails loudly instead of searching every tenant.
  const noTenant = await tryQuery(
    `select * from public.${RETRIEVAL_FN}(
       '${probe}'::extensions.vector, array[]::text[], 8);`,
  );
  if (!noTenant.error) {
    fail(STEP4, `${RETRIEVAL_FN} accepted a call with no tenant id`);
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

  // ============================================================ ASSERTION 5
  // FUSE-07, mechanised. The superseded pre-fusion function must be GONE, not merely
  // outnumbered.
  //
  // WHY THIS IS THE STRONG FORM AND ASSERTION 1'S "exactly one" IS NOT. Before 0003 this
  // script asserted "exactly one function called <the old name>", which a re-added
  // overload satisfies perfectly. The old signature takes no query terms, applies no
  // fusion and — from Phase 6 — would take no client scope, so anything reaching it
  // returns unfiltered rows with nothing anywhere raising. Zero-of-the-old paired with
  // assertion 1's exactly-one-of-the-new is the pair that cannot be satisfied by a
  // resurrected overload, and it is the assertion a future one would trip.
  const STEP5 = '5) every superseded retrieval function is absent from pg_proc';
  // ADDED IN 06-03: checks EVERY name this project has ever retired, not only the
  // immediately-prior one. `search_chunks_hybrid` took no client scope at all — from
  // Phase 6 onward, a resurrected copy of it is exactly as unscoped as a resurrected
  // `match_chunks` would be, and both must be equally impossible.
  const supersededNames = SUPERSEDED_RETRIEVAL_FNS.map((n) => `'${n}'`).join(', ');
  const superseded = await q(
    STEP5,
    `select p.proname, count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in (${supersededNames})
      group by p.proname;`,
  );
  if (superseded.length > 0) {
    fail(
      STEP5,
      `found superseded function(s) still present: ${superseded.map((r) => `${r.proname} (${r.n})`).join(', ')}. ` +
        'Each was DROPPED on purpose, and its return has to be deliberate: it takes fewer ' +
        'arguments than the live function and is the unscoped path a stale bundle or a ' +
        'hand-written SQL Editor query reaches. Drop it again, or change this script only after ' +
        'writing down why two retrieval functions are correct.',
    );
  }
  pass(STEP5, `0 of ${SUPERSEDED_RETRIEVAL_FNS.length} superseded names, and assertion 1 found exactly 1 ${RETRIEVAL_FN}`);

  // ============================================================ ASSERTION 6
  // The LEXICAL arm's index is usable, by the same falsifiable structure assertion 2 uses.
  //
  // This arm had no assertion at all until 05-11, which is how the vector arm would have
  // looked without assertion 2: a GIN index that silently fails to serve the `@@` operator
  // costs the arm nothing visible, because ts_rank_cd still returns the right rows — just
  // by reading every chunk. At 282 chunks that is invisible; it is the whole query at any
  // real corpus size, on a path 05-13's tuning loop runs hundreds of times.
  const STEP6 = `6) ${LEXICAL_INDEX} is usable by @@ (the LEXICAL arm)`;
  await q(STEP6, 'set search_path = public, extensions;');
  await q(STEP6, 'set enable_seqscan = off;');
  const lexSettings = await q(STEP6, `select current_setting('enable_seqscan') as seqscan;`);
  if (lexSettings[0]?.seqscan !== 'off') {
    fail(
      STEP6,
      `enable_seqscan did not persist onto the connection this assertion EXPLAINs on ` +
        `(got ${lexSettings[0]?.seqscan}); every plan read below would be measuring a ` +
        'different session. The pool is opened with max: 1 for exactly this reason.',
    );
  }

  // The lex_raw CTE of the fusion function, with a real multi-term query. The terms are
  // stems in the shape lib/rag/text/lexical.ts emits, so this matches rows rather than
  // EXPLAINing an empty predicate the planner is free to optimise away.
  //
  // UPDATED IN 06-03 to the same `allowed_docs` shape as the vector arm's copy above —
  // see its comment for why every client id is included rather than a real subset.
  const lexBody = `
    with allowed_docs as (
      select d.id from public.documents d
       where d.tenant_id = '${TENANT_A}'
         and d.status = 'ready'
         and d.client_id = any (array(select id from public.clients where tenant_id = '${TENANT_A}'))
    ),
    q as (select websearch_to_tsquery('simple', 'договор or срок or плаща') as tsq)
    select c.id, ts_rank_cd(c.content_tsv, (select tsq from q), 33) as score,
           c.document_id, c.chunk_index
      from public.chunks c
     where c.tenant_id = '${TENANT_A}'
       and c.content_tsv @@ (select tsq from q)
       and c.document_id in (select id from allowed_docs)
     order by ts_rank_cd(c.content_tsv, (select tsq from q), 33) desc,
              c.document_id, c.chunk_index
     limit 60;`;

  // THE NEGATIVE CONTROL, and it is mandatory for the same reason 2c's is. A `like '%…%'`
  // predicate over content_norm cannot be served by a `gin (content_tsv)` index — there is
  // no operator class connecting them. It CAN be served by the trigram index over the same
  // column, so this control is not merely "no index was used": an index IS used, and it is
  // the wrong one. If the tsvector index were named here too, the positive assertion above
  // would be matching something other than real index usage and would prove nothing.
  const lexNegativeControl = `
    select c.id, c.document_id, c.chunk_index
      from public.chunks c
      join public.documents d on d.id = c.document_id
     where c.tenant_id = '${TENANT_A}'
       and d.tenant_id = '${TENANT_A}'
       and d.status = 'ready'
       and c.content_norm like '%xyz%'
     limit 60;`;

  const explainJson = async (sql) => {
    const rows = await q(STEP6, `explain (analyze, buffers, format json)${sql}`);
    return rows[0]?.['QUERY PLAN'] ?? rows[0] ?? null;
  };

  const lexPlan = await explainJson(lexBody);
  if (!JSON.stringify(lexPlan).includes(LEXICAL_INDEX)) {
    fail(
      STEP6,
      `the plan for the @@ query does NOT name ${LEXICAL_INDEX}, even with enable_seqscan off. ` +
        'The GIN index does not serve the tsvector match operator, so the lexical arm is a ' +
        'brute-force scan of every chunk with no error anywhere:\n' +
        summarisePlan(lexPlan).join('\n        '),
    );
  }

  const lexControlPlan = await explainJson(lexNegativeControl);
  if (JSON.stringify(lexControlPlan).includes(LEXICAL_INDEX)) {
    fail(
      STEP6,
      `NEGATIVE CONTROL FAILED: the plan for a like '%…%' predicate over content_norm also ` +
        `names ${LEXICAL_INDEX}. No operator class connects that predicate to a tsvector GIN ` +
        'index, so the positive assertion above is matching something other than real index ' +
        'usage and must not be trusted.',
    );
  }
  const controlNamesTrigram = JSON.stringify(lexControlPlan).includes(TRIGRAM_INDEX);

  console.log(
    `      variant: enable_seqscan=off, index required to APPEAR in plan\n` +
      `      plan: ${summarisePlan(lexPlan).join(' / ').trim()}\n` +
      `      negative control: like '%…%' does NOT name ${LEXICAL_INDEX}` +
      (controlNamesTrigram ? ` (it reaches ${TRIGRAM_INDEX} instead)` : ' (and reaches no index)'),
  );
  pass(STEP6, `plan names ${LEXICAL_INDEX}; the like-predicate control does not`);

  await q(STEP6, 'reset all;');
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
  console.log(`\n✔ retrieval:verify — ${passed}/${TOTAL_ASSERTIONS} assertions passed\n`);
} else {
  console.error(`\n✖ retrieval:verify — failed after ${passed}/${TOTAL_ASSERTIONS} assertions\n`);
}
process.exit(exitCode);

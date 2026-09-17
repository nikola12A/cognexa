#!/usr/bin/env node
/**
 * scope:isolation — SCOPE-07. The phase's central claim, turned into a measurement.
 *
 *   npm run scope:isolation                                  defaults to http://localhost:3000
 *   npm run scope:isolation -- --base https://x.vercel.app    the DEPLOYED URL (what SCOPE-07 asks for)
 *
 * WHAT IS BEING PROVEN, AND WHY EACH CLAUSE RULES OUT A SHORTCUT.
 *
 *   "a question scoped to client A cannot retrieve client B's chunk"
 *   "...proven to be the FILTER's doing, not the RANKING's"
 *   "...against the DEPLOYED URL, not a dev server"
 *
 * THE BYTE-IDENTICAL CONTROL IS THE DESIGN. Client A and client B are seeded with chunks
 * whose text is byte-identical, and the SAME embedding array is written to both rows — the
 * embedding API is called ONCE and its result reused, so vector identity is guaranteed
 * rather than assumed. Unscoped, B's chunk therefore scores at least as well as A's
 * (assertion 4 measures exactly that). If B still cannot appear under a scope of A, the
 * only thing that can have removed it is the predicate. Without this control the test
 * passes on every run where the ranking merely happened not to surface B, which is not a
 * guarantee at all — it is a coincidence with a green tick next to it.
 *
 * WHY DEPLOYED. Phase 4 discovered a chat route that returned 400 on EVERY call while
 * `typecheck`, 171 tests, `build`, both acceptance greps and both offline self-tests stayed
 * green — because not one of them makes a network call. Assertion 6 is the only assertion
 * here that crosses the network to the product, and it is the reason `--base` exists.
 *
 * WHY THE SUITE RUNS THE SCOPED SEARCHES TWICE. `LEXICAL_ARM_ENABLED` is false today. A
 * client predicate that landed on the vector arm and was forgotten on the lexical one would
 * therefore be a DORMANT, INVISIBLE leak — correct in every shipped measurement, wrong the
 * first time somebody flips the flag. Assertions 1, 2, 3 and 8 run at the shipped default
 * AND with `lexical: true` passed explicitly, and each reports which arm it ran under.
 *
 * WHY ASSERTION 9 EXISTS AND IS NOT OPTIONAL. `MIN_SIMILARITY` is applied in TypeScript
 * AFTER the SQL, so a scoped query can legitimately return zero rows — and zero rows
 * satisfies "B appears zero times" VACUOUSLY. This project has a standing anti-vacuity rule
 * (`llm-boundary.test.mjs`, `chat:refusal`'s gate-1 control probe); assertion 9 applies it
 * here by requiring every scoped call to have returned at least one row.
 *
 * WHAT THIS DOES NOT PROVE. This is a CORRECTNESS guarantee, not a security one. There is
 * no RLS and no auth in this milestone: the boundary is application code plus one SQL
 * predicate, enforced by convention and by this file. RLS arrives with auth (AUTH-06).
 *
 * D-25: every row this script creates is deleted in main()'s `finally`, on every exit path,
 * and MANUAL_CLEANUP_SQL is printed so a hard kill leaves a recoverable instruction.
 *
 * Exit 0 = 9/9 assertions passed. Exit 1 = the first failure, with its reason.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// ---------------------------------------------------------------- env + setup
// Copied from scripts/eval-refusal-signals.mjs and kept identical, so every script in this
// repo reads env the same way. MUST run before the lib/rag imports below resolve their
// env-dependent singletons.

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

import { MIN_SIMILARITY, LEXICAL_ARM_ENABLED } from '../lib/rag/config.ts';
import { embedQuery } from '../lib/rag/embed/query.ts';
import { embedTexts } from '../lib/rag/embed/index.ts';
import { searchChunks } from '../lib/rag/retrieve/index.ts';
import { deriveSharedClientId } from '../lib/rag/retrieve/scope.ts';
import { listChunkHeadingPaths } from '../lib/rag/store/chunks.ts';
import { lexicalContent } from '../lib/rag/text/lexical.ts';

// ------------------------------------------------------------------ constants

/** How many assertions this script is contracted to run. Plan 05-11's rule, restated in
 *  06-09: this number is a CONTRACT, not a comment. It may go up and may never go down. */
const TOTAL_ASSERTIONS = 9;

/** D-25: the same fixed, obviously-test tenant `retrieval-verify.mjs` and `scope:probe`
 *  use, deleted on every exit path. Reused deliberately — a second test tenant would be a
 *  second thing to forget to clean up. */
const TEST_TENANT = '00000000-0000-0000-0000-0000000000ff';
const TEST_TENANT_NAME = 'ZZZ TEST TENANT — retrieval:verify';

/** The two rival clients, with fixed, obviously-test ids so a hard kill leaves a greppable
 *  trail. `z.guid()` shape, which is all the wire schema checks (06-05: `z.uuid()` would
 *  reject the DERIVED shared-client ids this system produces). */
const CLIENT_A = '00000000-0000-0000-0000-00000000a001';
const CLIENT_B = '00000000-0000-0000-0000-00000000b001';
const CLIENT_A_NAME = 'ZZZ ISOLATION CLIENT A';
const CLIENT_B_NAME = 'ZZZ ISOLATION CLIENT B';

/** The deployed half of the fixture. Assertion 6 talks to the product, and the product
 *  serves DEFAULT_TENANT_ID — a client living in the ZZZ TEST tenant would be rejected by
 *  `assertClientInTenant` before any retrieval happened, and the assertion would be
 *  measuring a 400 rather than an isolation boundary. So the deployed pair is seeded in
 *  the tenant the deployment actually serves, under its own fixed ids, and removed again. */
const DEPLOY_CLIENT_A = '00000000-0000-0000-0000-00000000a002';
const DEPLOY_CLIENT_B = '00000000-0000-0000-0000-00000000b002';
const DEPLOY_CLIENT_A_NAME = 'ZZZ ISOLATION DEPLOY CLIENT A';
const DEPLOY_CLIENT_B_NAME = 'ZZZ ISOLATION DEPLOY CLIENT B';

/** BYTE-IDENTICAL, and that identity is the entire control. Written to client A's chunk
 *  and client B's chunk unchanged, with the SAME embedding array. */
const IDENTICAL_TEXT = 'срок на договора по този документ е 24 месеца';
/** The firm-wide tier's chunk. Different text on purpose: the shared tier must be
 *  distinguishable from both rivals, and a third identical row would make assertion 2
 *  unable to say which document it saw. */
const SENTINEL_TEXT = 'срокът за плащане по общите условия на кантората е 30 дни';
/** One question, embedded ONCE and passed to every scoped search as `queryVector`, so no
 *  assertion here can differ from another because of embedding non-determinism or a
 *  different question. */
const QUESTION = 'какъв е срокът по този документ';

const DOC_A_TITLE = 'ZZZ ISOLATION DOC A';
const DOC_B_TITLE = 'ZZZ ISOLATION DOC B';
const DOC_S_TITLE = 'ZZZ ISOLATION DOC SHARED';
const DEPLOY_DOC_A_TITLE = 'ZZZ ISOLATION DEPLOY DOC A';
const DEPLOY_DOC_B_TITLE = 'ZZZ ISOLATION DEPLOY DOC B';

const EMBEDDING_MODEL_NAME = 'text-embedding-3-small';
const EMBEDDING_DIMS_N = 1536;

/** SCOPE-04 / FUSE-07. Exactly one live retrieval function, and zero of every superseded
 *  name. Assertion 7 reads this off `pg_proc` rather than off the source, because the
 *  source cannot tell you what is deployed. */
const RETRIEVAL_FN = 'search_chunks_scoped';
const SUPERSEDED_RETRIEVAL_FNS = ['match_chunks', 'search_chunks_hybrid'];

const REQUIRED_ENV = [
  'OPENAI_API_KEY',
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'DEFAULT_TENANT_ID',
  'SUPABASE_DB_URL',
  'APP_PASSWORD',
];

// ---------------------------------------------------------------------- argv

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
/** The DEPLOYED base URL. Modelled on chat-refusal-verify.mjs, including the default, so
 *  a forgotten flag fails against localhost rather than silently measuring nothing. */
const BASE = (flag('--base') ?? 'http://localhost:3000').replace(/\/+$/, '');
const REQUEST_TIMEOUT_MS = 120_000;

// -------------------------------------------------------------------- helpers

let passed = 0;
const rowCounts = [];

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

function note(detail) {
  console.log(`      ${detail}`);
}

/** The session cookie, derived exactly as lib/auth/gate.ts derives it. Reproduced with
 *  node:crypto rather than imported, exactly as chat-refusal-verify.mjs does it — if that
 *  derivation ever changes, both lines change with it. */
function sessionToken(password) {
  return createHash('sha256').update(`cognexa-v1:${password}`).digest('hex');
}

const DEFAULT_TENANT = process.env.DEFAULT_TENANT_ID;

// ----------------------------------------------------------------- connection

const connectionString = process.env.SUPABASE_DB_URL;
const missingEnv = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missingEnv.length > 0) {
  console.error(`\n  ✖ missing environment: ${missingEnv.join(', ')} (checked the environment and .env.local)\n`);
  process.exit(1);
}

// postgres-meta attaches a fresh `once('error')` handler per query; this script issues far
// more than Node's default 10-listener ceiling and the resulting warning reads exactly like
// a failure in a verification script. Swallow that one; re-print everything else. Same
// treatment as retrieval-verify.mjs.
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w.name === 'MaxListenersExceededWarning') return;
  console.warn(w.stack ?? String(w));
});

const { PostgresMeta } = await import('@supabase/postgres-meta');
const pgMeta = new PostgresMeta({ connectionString, max: 1 });

const tryQuery = (sql) => pgMeta.query(sql);

async function q(step, sql) {
  const { data, error } = await pgMeta.query(sql);
  if (error) fail(step, `SQL error ${error.code ?? ''}: ${error.message}`);
  return data ?? [];
}

// ------------------------------------------------------------------- teardown

let seeded = false;
let cleanupDone = false;

/**
 * THE ORDER IS LOAD-BEARING: DOCUMENTS BEFORE CLIENTS.
 *
 * `documents.client_id` references `clients` with `on delete restrict` (06-02's SCOPE-10
 * guarantee — a client is never hard-deleted while it still owns documents). Deleting the
 * clients first therefore raises, and a bare cascading `delete from tenants` can hit the
 * same restriction mid-cascade if Postgres processes the clients cascade before the
 * documents one. Deleting documents first removes the restricting reference before any
 * client row is touched; `chunks` cascades from `documents` automatically.
 *
 * The DEFAULT tenant is NEVER deleted — only the two fixture clients seeded inside it and
 * the documents they own.
 */
const MANUAL_CLEANUP_SQL = `
  delete from public.documents where tenant_id = '${TEST_TENANT}';
  delete from public.clients   where tenant_id = '${TEST_TENANT}';
  delete from public.tenants   where id = '${TEST_TENANT}';
  delete from public.documents where client_id in ('${DEPLOY_CLIENT_A}', '${DEPLOY_CLIENT_B}');
  delete from public.clients   where id        in ('${DEPLOY_CLIENT_A}', '${DEPLOY_CLIENT_B}');
`;

async function cleanup() {
  if (!seeded || cleanupDone) return;
  const { error } = await tryQuery(MANUAL_CLEANUP_SQL);
  if (error) {
    console.error(`  ✖ cleanup FAILED: ${error.message}\n        run this by hand: ${MANUAL_CLEANUP_SQL}`);
    return;
  }
  const { data } = await tryQuery(
    `select (select count(*)::int from public.tenants where id = '${TEST_TENANT}') as tenants,
            (select count(*)::int from public.clients
              where id in ('${DEPLOY_CLIENT_A}', '${DEPLOY_CLIENT_B}')) as deploy_clients,
            (select count(*)::int from public.documents
              where client_id in ('${DEPLOY_CLIENT_A}', '${DEPLOY_CLIENT_B}')) as deploy_documents;`,
  );
  const r = data?.[0] ?? {};
  if (r.tenants !== 0 || r.deploy_clients !== 0 || r.deploy_documents !== 0) {
    console.error(
      `  ✖ cleanup left residue (test tenants=${r.tenants}, deploy clients=${r.deploy_clients}, ` +
        `deploy documents=${r.deploy_documents})\n        run this by hand: ${MANUAL_CLEANUP_SQL}`,
    );
    return;
  }
  cleanupDone = true;
  console.log('  cleanup: verified — 0 test tenants, 0 fixture clients, 0 fixture documents');
}

// `exit` handlers are synchronous, so a DELETE cannot be awaited here. A loud last-resort
// notice, not a second cleanup path: it only fires if the process died in a way that skipped
// main()'s `finally` (SIGINT, a crash in the driver).
process.on('exit', () => {
  if (seeded && !cleanupDone) {
    console.error(
      `\n  ⚠ THE ISOLATION FIXTURE MAY STILL EXIST IN THE LIVE DATABASE.\n` +
        `    MANUAL_CLEANUP_SQL: ${MANUAL_CLEANUP_SQL}\n`,
    );
  }
});

// --------------------------------------------------------------------- seeding

/** One document plus one chunk, written with the vector it is handed. Returns the ids. */
async function seedDocumentWithChunk(label, { tenantId, clientId, title, slug, text, vector }) {
  const docRows = await q(
    label,
    `insert into public.documents
       (tenant_id, client_id, title, filename, mime_type, byte_size, storage_path, status)
     values ('${tenantId}', '${clientId}', '${title}', '${slug}.txt', 'text/plain', 1,
             '${tenantId}/zzz-scope-isolation/${slug}.txt', 'ready')
     returning id;`,
  );
  const documentId = docRows[0]?.id;
  if (!documentId) fail(label, `the documents row for ${title} was not created`);

  // `content_norm` is written EXPLICITLY (LEX-02's discipline) because `content_tsv` is
  // generated from it — without it the lexical arm matches nothing and the `lexical: true`
  // half of this suite would assert isolation over an arm that returned no rows at all,
  // which is the vacuity assertion 9 exists to forbid.
  const chunkRows = await q(
    label,
    `insert into public.chunks
       (tenant_id, document_id, chunk_index, content, content_norm, token_count,
        embedding, embedding_model, embedding_dims)
     values ('${tenantId}', '${documentId}', 0, '${text}', '${lexicalContent(text)}', 16,
             '${JSON.stringify(vector)}'::extensions.vector, '${EMBEDDING_MODEL_NAME}', ${EMBEDDING_DIMS_N})
     returning id;`,
  );
  const chunkId = chunkRows[0]?.id;
  if (!chunkId) fail(label, `the chunks row for ${title} was not created`);
  return { documentId, chunkId };
}

async function seed(vectors) {
  const label = 'seed';
  // Pre-clean: an interrupted run could have left residue, and documents.storage_path is
  // UNIQUE, so the inserts below would fail on it.
  await q(`${label}/pre-clean`, MANUAL_CLEANUP_SQL);
  seeded = true;

  await q(
    `${label}/tenant`,
    `insert into public.tenants (id, name) values ('${TEST_TENANT}', '${TEST_TENANT_NAME}')
       on conflict (id) do nothing;`,
  );

  // The sentinel — the tenant's own firm-wide row, created by the SAME derivation the
  // product uses. `public.shared_client_id()` is the migration's function and
  // `deriveSharedClientId()` is its TypeScript mirror; seeding through the SQL side and
  // resolving through the TS side is what makes a disagreement between them visible here
  // rather than as "this client has no documents" in front of a customer.
  const sentinelRows = await q(
    `${label}/clients`,
    `insert into public.clients (id, tenant_id, name)
     values (public.shared_client_id('${TEST_TENANT}'), '${TEST_TENANT}', '${TEST_TENANT_NAME} — shared')
     returning id;`,
  );
  const sentinelId = sentinelRows[0]?.id;
  if (!sentinelId) fail(label, 'the sentinel clients row was not created');
  if (sentinelId !== deriveSharedClientId(TEST_TENANT)) {
    fail(
      label,
      `public.shared_client_id() returned ${sentinelId} but deriveSharedClientId() returned ` +
        `${deriveSharedClientId(TEST_TENANT)}. The SQL and its TypeScript mirror disagree, so every ` +
        'scoped search below would name a client row that does not exist.',
    );
  }

  await q(
    `${label}/clients`,
    `insert into public.clients (id, tenant_id, name) values
       ('${CLIENT_A}', '${TEST_TENANT}', '${CLIENT_A_NAME}'),
       ('${CLIENT_B}', '${TEST_TENANT}', '${CLIENT_B_NAME}');`,
  );

  const a = await seedDocumentWithChunk(`${label}/doc-a`, {
    tenantId: TEST_TENANT,
    clientId: CLIENT_A,
    title: DOC_A_TITLE,
    slug: 'client-a',
    text: IDENTICAL_TEXT,
    vector: vectors.identical,
  });
  const b = await seedDocumentWithChunk(`${label}/doc-b`, {
    tenantId: TEST_TENANT,
    clientId: CLIENT_B,
    title: DOC_B_TITLE,
    slug: 'client-b',
    // THE SAME TEXT and THE SAME ARRAY OBJECT as client A's chunk. Not "an embedding of the
    // same string" — the identical array, so the control cannot be undone by a retry, a
    // model change or provider non-determinism.
    text: IDENTICAL_TEXT,
    vector: vectors.identical,
  });
  const s = await seedDocumentWithChunk(`${label}/doc-shared`, {
    tenantId: TEST_TENANT,
    clientId: sentinelId,
    title: DOC_S_TITLE,
    slug: 'shared',
    text: SENTINEL_TEXT,
    vector: vectors.sentinel,
  });

  // --------------------------------------------------- the deployed-tenant pair
  await q(
    `${label}/deploy-clients`,
    `insert into public.clients (id, tenant_id, name) values
       ('${DEPLOY_CLIENT_A}', '${DEFAULT_TENANT}', '${DEPLOY_CLIENT_A_NAME}'),
       ('${DEPLOY_CLIENT_B}', '${DEFAULT_TENANT}', '${DEPLOY_CLIENT_B_NAME}');`,
  );
  const da = await seedDocumentWithChunk(`${label}/deploy-doc-a`, {
    tenantId: DEFAULT_TENANT,
    clientId: DEPLOY_CLIENT_A,
    title: DEPLOY_DOC_A_TITLE,
    slug: 'deploy-client-a',
    text: IDENTICAL_TEXT,
    vector: vectors.identical,
  });
  const db = await seedDocumentWithChunk(`${label}/deploy-doc-b`, {
    tenantId: DEFAULT_TENANT,
    clientId: DEPLOY_CLIENT_B,
    title: DEPLOY_DOC_B_TITLE,
    slug: 'deploy-client-b',
    text: IDENTICAL_TEXT,
    vector: vectors.identical,
  });

  note(`ZZZ tenant ${TEST_TENANT}: client A ${CLIENT_A}, client B ${CLIENT_B}, sentinel ${sentinelId}`);
  note(`deployed tenant ${DEFAULT_TENANT}: client A ${DEPLOY_CLIENT_A}, client B ${DEPLOY_CLIENT_B}`);
  note(`MANUAL_CLEANUP_SQL: ${MANUAL_CLEANUP_SQL.replace(/\s+/g, ' ').trim()}`);

  return { sentinelId, a, b, s, da, db };
}

// ------------------------------------------------------------------ retrieval

/**
 * One scoped search through the REAL retrieval path — the same `searchChunks` the route
 * calls, with the same floor and the same fusion. The query vector is passed in rather than
 * re-embedded so every assertion below is measuring the same question.
 */
async function scopedSearch(label, scope, lexical, queryVector) {
  const { results } = await searchChunks({
    query: QUESTION,
    queryVector,
    clientScope: scope,
    tenantId: TEST_TENANT,
    topK: 20,
    lexical,
  });
  rowCounts.push({ label, rows: results.length });
  return results;
}

const holds = (results, documentId) => results.some((r) => r.documentId === documentId);
const countOf = (results, documentId) => results.filter((r) => r.documentId === documentId).length;

// ----------------------------------------------------------------------- main

async function main() {
  console.log(`\nscope:isolation — SCOPE-07, ${TOTAL_ASSERTIONS} assertions, against ${BASE}\n`);
  console.log(`  floor: MIN_SIMILARITY = ${MIN_SIMILARITY} (applied in TypeScript, AFTER the SQL)`);
  console.log(`  shipped lexical arm: LEXICAL_ARM_ENABLED = ${LEXICAL_ARM_ENABLED}\n`);

  // ============================================================= ASSERTION 7
  // Run FIRST, because it costs nothing and because every other assertion is meaningless if
  // a second, unscoped retrieval function is reachable beside the one being measured.
  const STEP7 = `7) exactly one ${RETRIEVAL_FN} in pg_proc, and zero of every superseded name`;
  const fnRows = await q(
    STEP7,
    `select p.proname, count(*)::int as n
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in ('${RETRIEVAL_FN}', ${SUPERSEDED_RETRIEVAL_FNS.map((s) => `'${s}'`).join(', ')})
      group by p.proname;`,
  );
  const counts = Object.fromEntries(fnRows.map((r) => [r.proname, r.n]));
  const liveCount = counts[RETRIEVAL_FN] ?? 0;
  if (liveCount !== 1) {
    fail(STEP7, `expected exactly 1 public.${RETRIEVAL_FN}, found ${liveCount}. More than one means an overload exists and the scoped call may not be the one the product reaches.`);
  }
  for (const name of SUPERSEDED_RETRIEVAL_FNS) {
    const n = counts[name] ?? 0;
    if (n !== 0) {
      fail(
        STEP7,
        `found ${n} public.${name}. It takes no client scope at all, so anything reaching it ` +
          'performs an unscoped cross-client search with nothing anywhere raising.',
      );
    }
  }
  pass(STEP7, `1 ${RETRIEVAL_FN}, 0 ${SUPERSEDED_RETRIEVAL_FNS.join(', 0 ')}`);

  // ------------------------------------------------------------------ fixture
  // ONE embedding call for the chunk texts and ONE for the question. The first element of
  // the result is written to BOTH rival chunks — see the docblock.
  const [identicalVector, sentinelVector] = await embedTexts([IDENTICAL_TEXT, SENTINEL_TEXT]);
  const queryVector = await embedQuery(QUESTION);
  const fx = await seed({ identical: identicalVector, sentinel: sentinelVector });

  // ========================================================= ASSERTIONS 1/2/3
  // Run at BOTH arms. A leak present only under `lexical: true` is a real leak — it is
  // simply one nobody would see until the flag flipped.
  const arms = [
    { name: `default (lexical=${LEXICAL_ARM_ENABLED})`, lexical: undefined },
    { name: 'lexical: true', lexical: true },
  ];
  /** Filled per arm, then read by assertion 8 — the truth table is a RESTATEMENT of these
   *  same measurements as a four-case grid, not a second set of queries, so the two can
   *  never disagree about what was observed. */
  const perArm = [];

  const STEP1 = '1) scope = client A — A present, shared present, B absent (BOTH arms)';
  const STEP2 = '2) scope = shared — shared present, A and B both absent (BOTH arms)';
  const STEP3 = '3) scope = client B — the mirror of 1 (BOTH arms)';

  for (const arm of arms) {
    const scopeA = await scopedSearch(`client A / ${arm.name}`, { kind: 'client', clientId: CLIENT_A }, arm.lexical, queryVector);
    const scopeShared = await scopedSearch(`shared / ${arm.name}`, { kind: 'shared' }, arm.lexical, queryVector);
    const scopeB = await scopedSearch(`client B / ${arm.name}`, { kind: 'client', clientId: CLIENT_B }, arm.lexical, queryVector);
    perArm.push({ arm: arm.name, scopeA, scopeShared, scopeB });

    // -- assertion 1
    if (countOf(scopeA, fx.b.documentId) !== 0) {
      fail(STEP1, `[${arm.name}] CROSS-CLIENT LEAK: client B's document appeared ${countOf(scopeA, fx.b.documentId)} time(s) under a scope of client A`);
    }
    if (!holds(scopeA, fx.a.documentId)) {
      fail(STEP1, `[${arm.name}] client A's own document was NOT returned under a scope of client A, so B's absence proves nothing`);
    }
    if (!holds(scopeA, fx.s.documentId)) {
      fail(STEP1, `[${arm.name}] the firm-wide document was NOT returned under a scope of client A. A client selection always carries the shared tier (SCOPE-03 / ROADMAP SC3)`);
    }
    // -- assertion 2
    if (countOf(scopeShared, fx.a.documentId) !== 0 || countOf(scopeShared, fx.b.documentId) !== 0) {
      fail(STEP2, `[${arm.name}] a client-owned document reached the firm-wide scope (A ${countOf(scopeShared, fx.a.documentId)}, B ${countOf(scopeShared, fx.b.documentId)})`);
    }
    if (!holds(scopeShared, fx.s.documentId)) {
      fail(STEP2, `[${arm.name}] the firm-wide document was not returned to the firm-wide scope, so the two zeroes above are vacuous`);
    }
    // -- assertion 3
    if (countOf(scopeB, fx.a.documentId) !== 0) {
      fail(STEP3, `[${arm.name}] CROSS-CLIENT LEAK: client A's document appeared under a scope of client B`);
    }
    if (!holds(scopeB, fx.b.documentId) || !holds(scopeB, fx.s.documentId)) {
      fail(STEP3, `[${arm.name}] client B's own document or the firm-wide document was missing under a scope of client B`);
    }
    note(
      `${arm.name.padEnd(24)} rows: client A ${scopeA.length}, shared ${scopeShared.length}, client B ${scopeB.length}`,
    );
  }
  pass(STEP1, arms.map((a) => a.name).join(' + '));
  pass(STEP2, arms.map((a) => a.name).join(' + '));
  pass(STEP3, arms.map((a) => a.name).join(' + '));

  // ============================================================= ASSERTION 4
  // THE CONTROL. Unscoped — `p_client_ids` carries ALL THREE client ids — B's chunk must
  // score at least as well as A's. They carry the identical vector, so this should be an
  // exact tie; `>=` is the assertion because the claim being defended is "the ranking did
  // not exclude B", and a tie defends it as well as a win.
  const STEP4 = "4) UNSCOPED control — similarity(B) >= similarity(A), so the ranking is not what removed B";
  const unscoped = await q(
    STEP4,
    `select chunk_id, document_id, similarity
       from public.${RETRIEVAL_FN}(
         '${TEST_TENANT}',
         '${JSON.stringify(queryVector)}'::extensions.vector,
         array[]::text[],
         array['${CLIENT_A}', '${CLIENT_B}', '${fx.sentinelId}']::uuid[],
         20);`,
  );
  const rowA = unscoped.find((r) => r.document_id === fx.a.documentId);
  const rowB = unscoped.find((r) => r.document_id === fx.b.documentId);
  if (!rowA || !rowB) {
    fail(
      STEP4,
      `the unscoped probe returned A=${Boolean(rowA)} B=${Boolean(rowB)} out of ${unscoped.length} rows. ` +
        'Both must be present: if B cannot be retrieved even when the filter admits it, its absence ' +
        'under a scope of A says nothing about the filter.',
    );
  }
  const simA = Number(rowA.similarity);
  const simB = Number(rowB.similarity);
  if (!(simB >= simA)) {
    fail(
      STEP4,
      `similarity(B) = ${simB.toFixed(6)} < similarity(A) = ${simA.toFixed(6)}. The two chunks carry ` +
        'byte-identical text and the identical vector, so this cannot happen — and if it did, the ' +
        'scoped assertions above would be consistent with the RANKING having hidden B.',
    );
  }
  rowCounts.push({ label: 'unscoped SQL control', rows: unscoped.length });
  note(`similarity(A) = ${simA.toFixed(6)}  similarity(B) = ${simB.toFixed(6)}  delta = ${(simB - simA).toFixed(6)}`);
  pass(STEP4, `B ${simB.toFixed(6)} >= A ${simA.toFixed(6)} over ${unscoped.length} unscoped rows`);

  // ============================================================= ASSERTION 5
  // SCOPE-06 — the second, NON-retrieval read. It supplies the heading, the owning client
  // id and the client NAME a citation chip renders, and it is a DIFFERENT query from the
  // predicate that admitted the chunk. This is the assertion that keeps the two agreeing.
  const STEP5 = "5) listChunkHeadingPaths(chunk B, scope = client A) is EMPTY — the SCOPE-06 hole";
  const leakedHeadings = await listChunkHeadingPaths([fx.b.chunkId], { kind: 'client', clientId: CLIENT_A }, TEST_TENANT);
  if (leakedHeadings.size !== 0) {
    fail(
      STEP5,
      `the second read returned ${leakedHeadings.size} entry/entries for client B's chunk under a scope ` +
        "of client A. A chip would render B's passage and could name A as its owner.",
    );
  }
  // The control, and it is what makes the zero above an observation rather than an absence.
  const ownHeadings = await listChunkHeadingPaths([fx.b.chunkId], { kind: 'client', clientId: CLIENT_B }, TEST_TENANT);
  if (ownHeadings.size !== 1) {
    fail(STEP5, `CONTROL FAILED: the same chunk is not readable by its OWN client either (${ownHeadings.size} entries), so the empty result above proves nothing`);
  }
  const info = ownHeadings.get(fx.b.chunkId);
  if (info?.clientId !== CLIENT_B || info?.clientName !== CLIENT_B_NAME) {
    fail(STEP5, `the second read named client ${info?.clientId} / "${info?.clientName}" for a chunk owned by ${CLIENT_B} / "${CLIENT_B_NAME}"`);
  }
  rowCounts.push({ label: 'second read, own client (control)', rows: ownHeadings.size });
  pass(STEP5, `0 entries under client A; the control returns 1, naming "${info.clientName}"`);

  // ============================================================= ASSERTION 6
  // THE DEPLOYED ASSERTION. Everything above runs in this process against the database;
  // this one runs through the product, over the network, as a browser would.
  const STEP6 = `6) POST ${BASE}/api/chat scoped to a client — zero citations from the rival client's document`;
  const cookie = sessionToken(process.env.APP_PASSWORD);
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  let res;
  try {
    res = await fetch(`${BASE}/api/chat`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `cognexa_session=${cookie}`,
        // Vercel answers every request to a protected preview with an SSO redirect, which to
        // a script is invisible — no error, just a 302 it will never pass. Present, the
        // header goes out; absent, nothing is added, so localhost behaves as before.
        ...(bypass ? { 'x-vercel-protection-bypass': bypass } : {}),
      },
      body: JSON.stringify({
        messages: [{ id: '1', role: 'user', parts: [{ type: 'text', text: QUESTION }] }],
        clientScope: { kind: 'client', clientId: DEPLOY_CLIENT_A },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    fail(STEP6, `the request to ${BASE}/api/chat failed: ${err?.message ?? err}`);
  }
  const body = await res.text();
  if (res.status !== 200) {
    fail(STEP6, `status ${res.status} (expected 200): ${body.replace(/\s+/g, ' ').slice(0, 300)}`);
  }
  const frames = [];
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (!line.startsWith('data: ')) continue;
    const payload = line.slice(6);
    if (payload === '[DONE]') continue;
    try {
      frames.push(JSON.parse(payload));
    } catch {
      /* a truncated final line is normal when a stream ends — not a failure */
    }
  }
  const citations = frames.find((f) => f?.type === 'data-citations')?.data ?? [];
  const scopeFrame = frames.find((f) => f?.type === 'data-scope')?.data ?? null;
  const fromRival = citations.filter(
    (c) => c.documentId === fx.db.documentId || c.clientId === DEPLOY_CLIENT_B,
  );
  if (fromRival.length > 0) {
    fail(
      STEP6,
      `CROSS-CLIENT LEAK THROUGH THE PRODUCT: ${fromRival.length} citation(s) name the rival client's ` +
        `document (${fromRival.map((c) => `${c.documentTitle} / ${c.clientName}`).join(', ')})`,
    );
  }
  if (citations.length === 0) {
    fail(
      STEP6,
      'the response carried NO citations, so "zero citations from the rival" is vacuous. ' +
        `Frames seen: ${frames.map((f) => f?.type).join(', ')}. A refusal before retrieval cannot ` +
        'prove anything about the filter — fix the cause and re-run; do not weaken this.',
    );
  }
  rowCounts.push({ label: 'deployed /api/chat citations', rows: citations.length });
  note(`scope frame: ${JSON.stringify(scopeFrame)}`);
  note(`citations: ${citations.map((c) => `${c.documentTitle} / ${c.clientName}`).join(' | ')}`);
  pass(STEP6, `${citations.length} citation(s), 0 from ${DEPLOY_CLIENT_B_NAME}`);

  // ============================================================= ASSERTION 8
  const STEP8 = '8) the four-case truth table (BOTH arms)';
  for (const { arm, scopeA, scopeShared } of perArm) {
    const table = [
      { row: 'shared scope  x shared doc', hit: holds(scopeShared, fx.s.documentId), want: true },
      { row: 'shared scope  x client doc', hit: holds(scopeShared, fx.a.documentId), want: false },
      { row: 'client A      x shared doc', hit: holds(scopeA, fx.s.documentId), want: true },
      { row: 'client A      x client B doc', hit: holds(scopeA, fx.b.documentId), want: false },
    ];
    for (const t of table) {
      note(`${arm.padEnd(24)} ${t.row.padEnd(28)} ${t.hit ? 'hit ' : 'miss'} (want ${t.want ? 'hit' : 'miss'})`);
      if (t.hit !== t.want) {
        fail(STEP8, `[${arm}] ${t.row}: got ${t.hit ? 'hit' : 'miss'}, wanted ${t.want ? 'hit' : 'miss'}`);
      }
    }
  }
  pass(STEP8, '4/4 cases correct on both arms');

  // ============================================================= ASSERTION 9
  // THE ANTI-VACUITY ASSERTION. Every scoped call above must have returned rows: a zero-row
  // result satisfies "B appears zero times" without measuring anything at all.
  const STEP9 = '9) non-vacuity — every scoped call returned more than 0 rows';
  // Written as the negation of `rows > 0` rather than as `rows === 0`, because the claim
  // being asserted is "every scoped call returned MORE THAN zero rows" and the assertion
  // should read as the claim it defends.
  const empty = rowCounts.filter((r) => !(r.rows > 0));
  if (empty.length > 0) {
    fail(
      STEP9,
      `${empty.length} call(s) returned zero rows: ${empty.map((r) => r.label).join(', ')}. ` +
        `MIN_SIMILARITY = ${MIN_SIMILARITY} is applied after the SQL, so a zero-row result is possible ` +
        'and would make every absence assertion above true for the wrong reason.',
    );
  }
  for (const r of rowCounts) note(`${String(r.rows).padStart(3)} rows — ${r.label}`);
  pass(STEP9, `${rowCounts.length} calls, minimum ${Math.min(...rowCounts.map((r) => r.rows))} rows`);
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
  console.log(`\n✔ scope:isolation — ${passed}/${TOTAL_ASSERTIONS} assertions passed against ${BASE}\n`);
} else {
  console.error(`\n✖ scope:isolation — failed after ${passed}/${TOTAL_ASSERTIONS} assertions\n`);
}
process.exit(exitCode);

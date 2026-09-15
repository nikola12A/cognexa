#!/usr/bin/env node
/**
 * db:verify — runs tests/schema.test.sql and fails loudly on any assertion.
 *
 * Two modes:
 *
 *   npm run db:verify           (default, "local")
 *     `supabase db reset` replays every committed migration into a throwaway
 *     local Postgres, then the assertions run against it. This is the STRONGER
 *     check: it proves the migrations replay from zero. It requires Docker.
 *
 *   npm run db:verify:remote    (`--remote`)
 *     The assertions run against the already-migrated hosted project named by
 *     SUPABASE_DB_URL in .env.local. NO Docker required. This proves the live
 *     schema satisfies FOUND-03/FOUND-04, but does NOT prove replay-from-zero.
 *
 * Written as a Node script rather than a shell one-liner because the project is
 * developed on Windows: an `npm run` script body executes under cmd.exe there, so
 * the `grep | cut | tr` pipeline the plan sketched cannot work cross-platform.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const SQL_FILE = 'tests/schema.test.sql';
const SENTINEL = 'schema assertions passed';

/**
 * Sentinel columns this script REQUIRES the assertion file to produce.
 *
 * The sentinel string alone only proves that nothing raised — and an OLD copy of
 * tests/schema.test.sql raises nothing either, because the assertions it is missing
 * are the ones that would have failed. Naming the keys here is what turns "the file
 * ran" into "the file that ran is the current one": a checkout predating 0004 stops
 * on a missing key instead of reporting a clean sheet for a schema nobody checked.
 *
 * The three 0004 keys carry the per-client scoping facts — the clients rows, the
 * count of documents that carry one, and the foreign key's delete action code.
 */
const REQUIRED_SENTINEL_KEYS = [
  'lexical_columns',
  'lexical_index',
  'retrieval_function',
  'clients_rows',
  'documents_scoped',
  'client_fk_delete_action',
];
const isWindows = process.platform === 'win32';
const REMOTE = process.argv.includes('--remote');

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { shell: isWindows, encoding: 'utf8', ...opts });
}

function fail(message) {
  console.error(`\n✖ db:verify — ${message}`);
  process.exit(1);
}

if (!existsSync(resolve(SQL_FILE))) fail(`${SQL_FILE} not found`);

/** Minimal dotenv reader — avoids a dependency just to read one key. */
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

// ------------------------------------------------------------ remote mode
if (REMOTE) {
  const connectionString = readEnvVar(resolve('.env.local'), 'SUPABASE_DB_URL');
  if (!connectionString) {
    fail('SUPABASE_DB_URL is not set in .env.local — see .env.example for its shape.');
  }

  // `\set` and friends are psql meta-commands; the wire protocol does not know
  // them. Every real assertion in the file is a DO block that RAISEs, so
  // dropping the meta-commands loses nothing.
  const sql = readFileSync(SQL_FILE, 'utf8')
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('\\'))
    .join('\n');

  const { PostgresMeta } = await import('@supabase/postgres-meta');
  const pgMeta = new PostgresMeta({ connectionString, max: 1 });
  try {
    console.log('→ running schema assertions against the hosted project');
    const { data, error } = await pgMeta.query(sql);
    if (error) fail(`schema assertions FAILED: ${error.message}`);
    // The file's final statement selects the sentinel. Requiring it proves the
    // whole script ran, not merely that nothing raised.
    if (!JSON.stringify(data ?? null).includes(SENTINEL)) {
      fail(`the assertions raised no error but never produced "${SENTINEL}"`);
    }
    // The sentinel row carries the lexical facts (0002). Printing them is what
    // makes the run's OUTPUT name the columns and indexes it just proved, rather
    // than leaving "nothing raised" as the only evidence a reader ever sees.
    const row = Array.isArray(data) ? data[0] : null;
    if (row) {
      for (const [key, value] of Object.entries(row)) {
        if (key === 'result') continue;
        console.log(`  ${key.padEnd(24)} ${value ?? '(absent)'}`);
      }
    }

    const absent = REQUIRED_SENTINEL_KEYS.filter(
      (key) => row == null || row[key] === undefined || row[key] === null,
    );
    if (absent.length > 0) {
      fail(
        `the assertions passed but the sentinel row is missing: ${absent.join(', ')}.\n` +
          `    Either ${SQL_FILE} predates the migration that added them, or the\n` +
          '    schema does not carry the fact the key reports. Both are failures.',
      );
    }
  } finally {
    await pgMeta.end();
  }

  console.log(`\n✔ db:verify --remote — ${SENTINEL}`);
  console.log(
    '  NOTE: this proves the LIVE schema is correct. It does NOT prove the\n' +
      '  migrations replay from zero — run `npm run db:verify` (needs Docker) for that.',
  );
  process.exit(0);
}

// 1. Replay every committed migration from zero.
console.log('→ supabase db reset');
const reset = run('npx', ['supabase', 'db', 'reset'], { stdio: 'inherit' });
if (reset.status !== 0) {
  fail(
    'supabase db reset failed. The local stack needs a running Docker engine — ' +
      'install Docker Desktop and retry, or run the assertions against the hosted ' +
      'project with: psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f ' + SQL_FILE,
  );
}

// 2. Resolve the local database URL the CLI just brought up.
const status = run('npx', ['supabase', 'status', '-o', 'env']);
const dbUrl = (status.stdout || '')
  .split(/\r?\n/)
  .map((line) => /^DB_URL="?([^"]+)"?$/.exec(line.trim()))
  .find(Boolean)?.[1];

// 3. Execute the assertions.
const psqlAvailable = run(isWindows ? 'where' : 'which', ['psql']).status === 0;
let result;

if (psqlAvailable && dbUrl) {
  console.log('→ psql -f ' + SQL_FILE);
  result = run('psql', [dbUrl, '-v', 'ON_ERROR_STOP=1', '-f', SQL_FILE]);
} else {
  // No host psql: use the one inside the Supabase postgres container.
  const projectId =
    /^\s*project_id\s*=\s*"([^"]+)"/m.exec(readFileSync('supabase/config.toml', 'utf8'))?.[1] ??
    'supabase';
  const container = `supabase_db_${projectId}`;
  console.log(`→ docker exec ${container} psql (host psql not found)`);
  result = run('docker', [
    'exec', '-i', container,
    'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1',
  ], { input: readFileSync(SQL_FILE, 'utf8') });
}

const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
process.stdout.write(output);

if (result.status !== 0) fail('schema assertions FAILED (see the psql error above)');
if (!output.includes(SENTINEL)) fail(`psql exited 0 but never printed "${SENTINEL}"`);

console.log(`\n✔ db:verify — ${SENTINEL}`);

#!/usr/bin/env node
/**
 * db:verify — resets the local Supabase database from the committed migrations,
 * then runs tests/schema.test.sql against it and fails loudly on any assertion.
 *
 * Written as a Node script rather than a shell one-liner because the project is
 * developed on Windows: an `npm run` script body executes under cmd.exe there, so
 * the `grep | cut | tr` pipeline the plan sketched cannot work cross-platform.
 *
 * Requires a running Docker engine (the Supabase local stack). `psql` is used if
 * it is on PATH; otherwise the postgres container's own psql is used, so no host
 * Postgres installation is needed.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const SQL_FILE = 'tests/schema.test.sql';
const SENTINEL = 'schema assertions passed';
const isWindows = process.platform === 'win32';

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { shell: isWindows, encoding: 'utf8', ...opts });
}

function fail(message) {
  console.error(`\n✖ db:verify — ${message}`);
  process.exit(1);
}

if (!existsSync(resolve(SQL_FILE))) fail(`${SQL_FILE} not found`);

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

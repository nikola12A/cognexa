#!/usr/bin/env node
/**
 * db:types — regenerate `lib/database.types.ts` from a live Postgres schema.
 *
 * Why this exists instead of `supabase gen types typescript --db-url ...`:
 * the Supabase CLI implements typegen by pulling and running the
 * `supabase/postgres-meta` **container**, so it hard-requires a Docker engine
 * even when the target database is a remote hosted project. That is a pure
 * packaging detail — the generator itself is plain TypeScript.
 *
 * This script calls that exact library (`@supabase/postgres-meta`) directly over
 * a normal Postgres connection, producing byte-comparable output with no Docker.
 *
 * Connection string: `SUPABASE_DB_URL` in the gitignored `.env.local`
 * (Supabase Dashboard -> Project Settings -> Database -> Connection string).
 * It is read at run time and never printed.
 *
 * Usage: npm run db:types
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PostgresMeta } from '@supabase/postgres-meta';
import { getGeneratorMetadata } from '@supabase/postgres-meta/dist/lib/generators.js';
import { apply as applyTypescriptTemplate } from '@supabase/postgres-meta/dist/server/templates/typescript.js';

const OUT_FILE = resolve('lib/database.types.ts');
const ENV_FILE = resolve('.env.local');
const VAR = 'SUPABASE_DB_URL';

function fail(message) {
  console.error(`\n✖ db:types — ${message}`);
  process.exit(1);
}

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

const connectionString = readEnvVar(ENV_FILE, VAR);
if (!connectionString) {
  fail(
    `${VAR} is not set. Add it to .env.local — Supabase Dashboard -> Project ` +
      'Settings -> Database -> Connection string (percent-encode the password).',
  );
}

const pgMeta = new PostgresMeta({ connectionString, max: 1 });

try {
  const { data: metadata, error } = await getGeneratorMetadata(pgMeta, {
    includedSchemas: ['public'],
  });
  if (error) fail(`could not read the schema: ${error.message}`);

  const types = await applyTypescriptTemplate({
    ...metadata,
    detectOneToOneRelationships: true,
  });

  // Sanity gate: refuse to write a file that is missing the Milestone-1 schema.
  // The retrieval function is named here because a generated file that has silently
  // lost it would typecheck as `never` at the call site rather than as an error a
  // reader can act on. Updated in 05-10 when the 0003 migration renamed it, and again
  // in 06-03 when the 0005 migration renamed it to add the mandatory client scope; the string must track
  // lib/rag/config.ts's RETRIEVAL_FUNCTION, or db:types fails with the misleading
  // "has the migration been pushed?" on a database that is perfectly up to date.
  for (const expected of [
    'export type Database',
    'tenants:',
    'documents:',
    'chunks:',
    'clients:',
    'search_chunks_scoped',
    // SCOPE-05 rests entirely on the generated argument being NON-optional. A
    // regeneration run against a database missing 0004/0005 would emit a file in
    // which omitting the scope compiles, and the requirement would read as met
    // while unmet — so the absence of the `?` is gated here, not assumed.
    'p_client_ids: string[]',
  ]) {
    if (!types.includes(expected)) {
      fail(`generated output is missing "${expected}" — has the migration been pushed?`);
    }
  }

  writeFileSync(OUT_FILE, types.endsWith('\n') ? types : `${types}\n`);
  console.log(`✔ db:types — wrote lib/database.types.ts (${types.length} chars)`);
} finally {
  await pgMeta.end();
}

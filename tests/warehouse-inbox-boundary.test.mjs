import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Automation stage 1 — the inbox's boundaries, asserted mechanically:
 *   1. migration 0019 is additive only (test and live share one database) and locks its table down;
 *   2. every table access in the inbox / price-impact server code filters tenant_id;
 *   3. no AI SDK / model id in the new non-extract code (llm-boundary enforces it repo-wide too);
 *   4. no inbox route reads file bytes from a request body (files go browser → Storage).
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MIGRATION = 'supabase/migrations/0019_warehouse_inbox.sql';
const SERVER = ['lib/warehouse/server/inbox.ts', 'lib/warehouse/server/price-impact.ts'];

function filesUnder(dir) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return [];
  const out = [];
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...filesUnder(rel));
    else out.push(rel);
  }
  return out;
}

test('0019 is additive: no drop / rename / alter column, alters only its own table, locks it down', () => {
  const sql = read(MIGRATION);
  assert.doesNotMatch(sql, /\bdrop\b/i);
  assert.doesNotMatch(sql, /\brename\b/i);
  assert.doesNotMatch(sql, /alter\s+column/i);
  assert.doesNotMatch(sql, /create\s+or\s+replace/i);
  const altered = [...sql.matchAll(/alter\s+table\s+public\.(\w+)/gi)].map((m) => m[1]);
  assert.deepEqual(altered, ['wh_inbox_items']);
  assert.match(sql, /alter table public\.wh_inbox_items enable row level security/);
  assert.match(sql, /revoke all on public\.wh_inbox_items from anon, authenticated/);
  assert.match(sql, /tenant_id\s+uuid not null/);
  assert.match(sql, /security invoker/);
  assert.match(sql, /for update/);
  assert.match(sql, /grant execute on function public\.wh_create_receipt_from_inbox\([^)]*\) to service_role/);
});

test('every table access in the inbox / price-impact server code filters tenant_id', () => {
  let total = 0;
  for (const f of SERVER) {
    const src = read(f);
    const hits = [...src.matchAll(/\.from\('wh_/g)];
    total += hits.length;
    for (const h of hits) {
      const rest = src.slice(h.index);
      const stmt = rest.slice(0, rest.indexOf(';'));
      // An insert carries the tenant in the row itself; everything else must filter on it.
      if (/^\.from\('wh_\w+'\)\.insert\(/.test(stmt)) assert.match(stmt, /tenant_id: t,/, `${f}: ${stmt.slice(0, 80)}`);
      else assert.match(stmt, /\.eq\('tenant_id'/, `${f}: ${stmt.slice(0, 80)}`);
    }
  }
  assert.ok(total >= 5);
});

test('no AI SDK or model id in the new non-extract inbox code', () => {
  const files = [
    'lib/warehouse/inbox.ts', 'lib/warehouse/recipes/price-impact.ts', ...SERVER,
    ...filesUnder('components/inbox'), ...filesUnder('app/(dashboard)/inbox'),
  ];
  for (const f of files) {
    const src = read(f);
    assert.doesNotMatch(src, /@ai-sdk|from 'ai'|gpt-5/, f);
  }
});

test('no inbox route reads bytes from the request body', () => {
  const files = filesUnder('app/api/warehouse/inbox').filter((f) => f.endsWith('.ts'));
  assert.ok(files.length >= 4);
  for (const f of files) {
    const src = read(f);
    assert.doesNotMatch(src, /formData\(\)|arrayBuffer\(\)|\.blob\(\)/, f);
  }
});

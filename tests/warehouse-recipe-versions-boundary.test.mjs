import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Module 2, stage 3 — versions / saved calculations / planned vs actual, boundaries asserted mechanically:
 *   1. migration 0018 is additive only, locks its tables down, and keeps the old save RPC untouched;
 *   2. every table access in the new repos is tenant-scoped;
 *   3. the stock issues table is read in exactly one file, which never writes;
 *   4. every recipe save goes through the versioning RPC.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MIGRATION = 'supabase/migrations/0018_warehouse_recipe_versions.sql';
const VERSIONS = 'lib/warehouse/server/recipe-versions.ts';
const ACTUALS = 'lib/warehouse/server/recipe-actuals.ts';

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

test('0018 is additive, locks both tables down, versions on save and never redefines wh_save_recipe', () => {
  const sql = read(MIGRATION);
  assert.doesNotMatch(sql, /\bdrop\b/i);
  assert.doesNotMatch(sql, /\brename\b/i);
  assert.doesNotMatch(sql, /alter\s+column/i);
  assert.doesNotMatch(sql, /wh_stock_issues/);
  const altered = [...sql.matchAll(/alter\s+table\s+public\.(\w+)/gi)].map((m) => m[1]);
  assert.ok(altered.length >= 2);
  for (const t of altered) assert.ok(['wh_recipe_versions', 'wh_recipe_calculations'].includes(t), `alters ${t}`);
  assert.match(sql, /alter table public\.wh_recipe_versions\s+enable row level security/);
  assert.match(sql, /alter table public\.wh_recipe_calculations\s+enable row level security/);
  assert.equal((sql.match(/tenant_id\s+uuid not null/g) ?? []).length, 2);
  assert.match(sql, /create function public\.wh_save_recipe_v2\(/);
  assert.match(sql, /wh_immutable/);
  assert.match(sql, /before update on public\.wh_recipe_versions/);
  assert.match(sql, /before update on public\.wh_recipe_calculations/);
  assert.match(sql, /insert into public\.wh_recipe_versions/);
  assert.doesNotMatch(sql, /create\s+(or\s+replace\s+)?function\s+public\.wh_save_recipe\(/i);
});

test('every table access in the versions and actuals repos is tenant-scoped', () => {
  for (const f of [VERSIONS, ACTUALS]) {
    const src = read(f);
    const hits = [...src.matchAll(/\.from\('wh_/g)];
    assert.ok(hits.length >= 1, f);
    for (const h of hits) {
      const rest = src.slice(h.index);
      const stmt = rest.slice(0, rest.indexOf(';'));
      assert.ok(/\.eq\('tenant_id'/.test(stmt) || (/\.insert\(/.test(stmt) && /tenant_id/.test(stmt)), `${f}: ${stmt.slice(0, 100)}`);
    }
  }
});

test('the stock issues table is read only in recipe-actuals.ts, which never writes', () => {
  const src = read(ACTUALS);
  assert.match(src, /wh_stock_issues/);
  for (const w of ['.insert(', '.update(', '.delete(', '.upsert(', '.rpc(']) assert.ok(!src.includes(w), w);
  const others = [
    ...filesUnder('lib/warehouse/recipes'), ...filesUnder('components/warehouse/recipes'),
    ...filesUnder('app/api/warehouse/recipes'), ...filesUnder('app/(dashboard)/warehouse/recipes'), ...filesUnder('app/(print)'),
    'lib/warehouse/server/recipes.ts', VERSIONS,
  ];
  for (const f of others) assert.doesNotMatch(read(f), /wh_stock_issues/, f);
});

test('every recipe save goes through the versioning RPC', () => {
  const src = read('lib/warehouse/server/recipes.ts');
  assert.match(src, /rpc\('wh_save_recipe_v2'/);
  assert.doesNotMatch(src, /rpc\('wh_save_recipe'/);
});

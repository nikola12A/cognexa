import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Module 2, stage 1 — the recipe book's boundaries, asserted mechanically:
 *   1. migration 0016 is additive only (test and live share one database);
 *   2. nothing in the recipe code touches the stock issues table (a recipe never moves stock);
 *   3. every table read in the recipe repo filters tenant_id (no RLS net for the service role).
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MIGRATION = 'supabase/migrations/0016_warehouse_recipes.sql';
const REPO = 'lib/warehouse/server/recipes.ts';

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

test('0016 is additive: no drop / rename / alter column, alters only its own tables, locks them down', () => {
  const sql = read(MIGRATION);
  assert.doesNotMatch(sql, /\bdrop\b/i);
  assert.doesNotMatch(sql, /\brename\b/i);
  assert.doesNotMatch(sql, /alter\s+column/i);
  const altered = [...sql.matchAll(/alter\s+table\s+public\.(\w+)/gi)].map((m) => m[1]);
  assert.ok(altered.length >= 2);
  for (const t of altered) assert.ok(['wh_recipes', 'wh_recipe_lines'].includes(t), `alters ${t}`);
  assert.match(sql, /alter table public\.wh_recipes\s+enable row level security/);
  assert.match(sql, /alter table public\.wh_recipe_lines\s+enable row level security/);
  assert.equal((sql.match(/tenant_id\s+uuid not null/g) ?? []).length, 2);
});

test('the recipe code never mentions the stock issues table', () => {
  const files = [
    ...filesUnder('lib/warehouse/recipes'), ...filesUnder('app/api/warehouse/recipes'),
    ...filesUnder('app/(dashboard)/warehouse/recipes'), ...filesUnder('components/warehouse/recipes'),
    REPO, MIGRATION,
  ];
  assert.ok(files.length >= 4);
  for (const f of files) assert.doesNotMatch(read(f), /wh_stock_issues/, f);
});

test('every table access in the recipe repo filters tenant_id', () => {
  const src = read(REPO);
  const hits = [...src.matchAll(/\.from\('wh_/g)];
  assert.ok(hits.length >= 6);
  for (const h of hits) {
    const rest = src.slice(h.index);
    const stmt = rest.slice(0, rest.indexOf(';'));
    assert.match(stmt, /\.eq\('tenant_id'/, stmt.slice(0, 80));
  }
});

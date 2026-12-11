import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Module 2, stage 2 — the waste / yield norms' boundaries, asserted mechanically:
 *   1. migration 0017 is additive only and ships NO norm data (test and live share one DB);
 *   2. nothing in the stage-2 code touches the stock issues table (norms never move stock);
 *   3. every table access in the norm repo is tenant-scoped.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MIGRATION = 'supabase/migrations/0017_warehouse_waste_norms.sql';
const REPO = 'lib/warehouse/server/waste-norms.ts';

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

test('0017 is additive, ships an empty directory, locks the new tables down and keeps wh_save_recipe\'s signature', () => {
  const sql = read(MIGRATION);
  assert.doesNotMatch(sql, /\bdrop\b/i);
  assert.doesNotMatch(sql, /\brename\b/i);
  assert.doesNotMatch(sql, /alter\s+column/i);
  assert.doesNotMatch(sql, /insert\s+into\s+public\.wh_waste_norms\b/i);
  for (const m of sql.matchAll(/alter\s+table\s+public\.(\w+)([^;]*)/gi)) {
    const [, table, rest] = m;
    if (table === 'tenants' || table === 'wh_recipe_lines') assert.match(rest, /^\s*add column\b/i, `${table}: ${rest.slice(0, 60)}`);
    else assert.ok(['wh_waste_norms', 'wh_waste_norm_history'].includes(table), `alters ${table}`);
  }
  assert.match(sql, /alter table public\.wh_waste_norms\s+enable row level security/);
  assert.match(sql, /alter table public\.wh_waste_norm_history\s+enable row level security/);
  assert.equal((sql.match(/tenant_id\s+uuid not null/g) ?? []).length, 2);
  assert.match(sql, /create or replace function public\.wh_save_recipe\(\s*p_tenant_id\s+uuid,\s*p_recipe_id\s+uuid,\s*p_recipe\s+jsonb,\s*p_lines\s+jsonb\s*\)/);
  assert.match(sql, /coalesce\(l\.value->'losses'/);
});

test('the stage-2 code never mentions the stock issues table', () => {
  const files = [
    ...filesUnder('lib/warehouse/recipes'), ...filesUnder('app/api/warehouse/waste-norms'), ...filesUnder('app/api/warehouse/profile'),
    ...filesUnder('app/(dashboard)/warehouse/waste-norms'), ...filesUnder('components/warehouse/waste-norms'),
    REPO, MIGRATION,
  ];
  assert.ok(files.length >= 6);
  for (const f of files) assert.doesNotMatch(read(f), /wh_stock_issues/, f);
});

test('every table access in the norm repo is tenant-scoped', () => {
  const src = read(REPO);
  const hits = [...src.matchAll(/\.from\('wh_/g)];
  assert.ok(hits.length >= 5);
  for (const h of hits) {
    const rest = src.slice(h.index);
    const stmt = rest.slice(0, rest.indexOf(';'));
    assert.ok(/\.eq\('tenant_id'/.test(stmt) || (/\.insert\(/.test(stmt) && /tenant_id/.test(stmt)), stmt.slice(0, 100));
  }
  const tenants = [...src.matchAll(/\.from\('tenants'\)/g)];
  assert.ok(tenants.length >= 2);
  for (const h of tenants) {
    const rest = src.slice(h.index);
    assert.match(rest.slice(0, rest.indexOf(';')), /\.eq\('id', /);
  }
});

test('the recipe repo writes no norm history itself (the norm repo does)', () => {
  assert.doesNotMatch(read('lib/warehouse/server/recipes.ts'), /wh_waste_norm_history/);
});

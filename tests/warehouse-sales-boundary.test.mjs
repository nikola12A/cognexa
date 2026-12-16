import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Automation stage 2 — sales → issue by recipe; its boundaries, asserted mechanically:
 *   1. migration 0020 is additive only (test and live share one database) and locks its tables down;
 *   2. every table access in the sales server code filters tenant_id;
 *   3. the pure sales module imports only pure warehouse modules (no server, no AI, no database).
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MIGRATION = 'supabase/migrations/0020_warehouse_sales.sql';
const SERVER = 'lib/warehouse/server/sales.ts';

test('0020 is additive: no drop / rename / alter column; existing tables only gain nullable columns; locked down', () => {
  const sql = read(MIGRATION);
  assert.doesNotMatch(sql, /\bdrop\s/i);
  assert.doesNotMatch(sql, /\brename\b/i);
  assert.doesNotMatch(sql, /alter\s+column/i);
  assert.doesNotMatch(sql, /create\s+or\s+replace/i);
  assert.doesNotMatch(sql, /\btruncate\b|\bdelete\s+from\b/i);
  const altered = new Set([...sql.matchAll(/alter\s+table\s+public\.(\w+)/gi)].map((m) => m[1]));
  assert.deepEqual([...altered].sort(), ['wh_inbox_items', 'wh_sale_lines', 'wh_sales', 'wh_stock_issues']);
  for (const existing of ['wh_stock_issues', 'wh_inbox_items']) {
    const stmts = [...sql.matchAll(new RegExp(`alter\\s+table\\s+public\\.${existing}\\b[^;]*;`, 'gi'))].map((m) => m[0]);
    assert.ok(stmts.length >= 1, existing);
    for (const s of stmts) {
      assert.match(s, /add column if not exists/i, s);
      assert.doesNotMatch(s, /not null/i, s);
    }
  }
  for (const own of ['wh_sales', 'wh_sale_lines']) {
    assert.match(sql, new RegExp(`alter table public\\.${own} enable row level security`));
    assert.match(sql, new RegExp(`revoke all on public\\.${own} from anon, authenticated`));
  }
  assert.match(sql, /security invoker/);
  assert.match(sql, /for update/);
  assert.match(sql, /revoke all on function public\.wh_create_sale_from_inbox\([^)]*\) from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.wh_create_sale_from_inbox\([^)]*\) to service_role/);
  assert.doesNotMatch(sql, /grant [^;]* to (anon|authenticated)/i);
});

test('every table access in the sales server code filters tenant_id', () => {
  const src = read(SERVER);
  const hits = [...src.matchAll(/\.from\('wh_/g)];
  assert.ok(hits.length >= 4, `only ${hits.length} table accesses found`);
  for (const h of hits) {
    const rest = src.slice(h.index);
    const stmt = rest.slice(0, rest.indexOf(';'));
    assert.match(stmt, /\.eq\('tenant_id'/, stmt.slice(0, 100));
  }
  assert.match(src, /^import 'server-only';/m);
  assert.match(src, /wh_create_sale_from_inbox/);
  assert.doesNotMatch(src, /@ai-sdk|from 'ai'|gpt-5/);
});

test('lib/warehouse/sales.ts is pure: imports only stock / match / requests / types / recipes', () => {
  const src = read('lib/warehouse/sales.ts');
  const specs = [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
  assert.ok(specs.length >= 3);
  for (const s of specs) assert.ok(['./stock', './match', './requests', './types', './recipes'].includes(s), s);
  assert.doesNotMatch(src, /server-only|@ai-sdk|supabase/);
  assert.match(src, /explode\(/);
  assert.match(src, /allocateFefo\(/);
});

test('the sales routes: admin check first, confirm calls the low-stock sync, preview writes nothing', () => {
  const confirm = read('app/api/warehouse/inbox/[id]/sales/route.ts');
  const preview = read('app/api/warehouse/inbox/[id]/sales/preview/route.ts');
  for (const src of [confirm, preview]) {
    assert.ok([...src.matchAll(/export async function (GET|POST)/g)].length >= 1);
    for (const fn of src.matchAll(/export async function (GET|POST)\([^\n]*\) \{\n\s*([^\n]*)/g)) {
      assert.match(fn[2], /currentRole\(\)\) !== 'admin'\) return forbidden\(\)/, fn[1]);
    }
  }
  assert.match(confirm, /syncLowStockRequests\(\)/);
  assert.match(confirm, /confirmSale\(/);
  assert.doesNotMatch(preview, /confirmSale|syncLowStockRequests|\.rpc\(|\.insert\(|\.update\(/);
});

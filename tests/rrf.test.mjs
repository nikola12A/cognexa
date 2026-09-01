/**
 * FUSE-03 — the TypeScript reference implementation of the fusion, and the test that
 * proves it agrees with the SQL.
 *
 * WHY A SECOND IMPLEMENTATION EXISTS AT ALL, given that duplicating a formula is
 * normally the defect. The fusion arithmetic lives in `0003_hybrid_search.sql`, where it
 * is only reachable through a hosted database. `fuseRrf` is fifteen lines of pure
 * TypeScript with no imports, so the five behaviours below — including the one that
 * catches a mistaken intersection-only join — are testable offline, on every `npm test`,
 * with no credentials. The duplication is only safe because the last test pins the two
 * together on a REAL recorded result, and that test is the point of this file.
 *
 * THE FIXTURE IS A REAL RPC RESULT AND IT WAS CAPTURED LIVE. The governing precedent is
 * quick task 260822-rk7: a route shipped a parameter the model rejects on every call
 * while typecheck, 171 tests, the build and both acceptance greps stayed green, because
 * not one of them made a network call. A fixture invented by hand would reproduce that
 * failure exactly — it would agree with `fuseRrf` by construction and say nothing about
 * the deployed function.
 *
 * Re-capture it with:
 *   RRF_LIVE=1 RRF_WRITE_FIXTURE=1 npm run test:rrf
 * and re-run the live comparison without rewriting the file with:
 *   RRF_LIVE=1 npm run test:rrf
 *
 * THE DELIBERATE ASYMMETRY IN THE REFERENCE, stated here rather than hidden: the SQL
 * tiebreak is `(document_id, chunk_index)` — the declared RETRIEVAL_TIEBREAK — while
 * `fuseRrf` only ever sees ids, so it tiebreaks on `id`. Widening the reference's
 * signature to carry document/chunk keys purely to match a tiebreak would buy no test
 * value. The agreement test therefore compares ORDERING only among rows whose fused
 * scores differ, and compares the row SET in full. The limitation is asserted, not
 * assumed: the fixture is checked for exact ties and the count is reported.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { fuseRrf } from '../lib/rag/retrieve/rrf.ts';
import {
  LEXICAL_ARM_DEPTH,
  RRF_K,
  SEMANTIC_ARM_DEPTH,
} from '../lib/rag/config.ts';

const FIXTURE_PATH = resolve('tests/fixtures/rrf-rpc-result.json');
const LIVE = process.env.RRF_LIVE === '1';
const WRITE_FIXTURE = process.env.RRF_WRITE_FIXTURE === '1';

// --- behaviour 1 -------------------------------------------------------------

test('a row at rank 1 in BOTH arms fuses to exactly 2/(k+1)', () => {
  const [row] = fuseRrf([{ id: 'a', rank: 1 }], [{ id: 'a', rank: 1 }], 60);
  assert.equal(row.id, 'a');
  assert.equal(row.lexicalRank, 1);
  assert.equal(row.semanticRank, 1);
  // 2/61. Written out so a change to the formula fails on a number a reader can check
  // by hand rather than on a symbol that was recomputed the same wrong way.
  assert.ok(
    row.fused.toFixed(9).startsWith('0.032786885'),
    `expected 2/61 = 0.032786885..., got ${row.fused}`,
  );
  assert.ok(Math.abs(row.fused - 2 / 61) < 1e-15);
});

// --- behaviour 2 -------------------------------------------------------------

test('a one-arm-only row is KEPT, not dropped (the mistaken intersection-join case)', () => {
  const fused = fuseRrf(
    [{ id: 'lex-only', rank: 1 }, { id: 'both', rank: 2 }],
    [{ id: 'vec-only', rank: 1 }, { id: 'both', rank: 2 }],
    60,
  );
  const ids = fused.map((r) => r.id).sort();
  assert.deepEqual(ids, ['both', 'lex-only', 'vec-only']);

  // This is the behaviour the whole lexical arm exists for on this corpus. Measured in
  // 05-09: the arm's two genuine wins are n02 and n18, and n18 is retrieved by NOTHING
  // else in this system at any depth. A join that keeps only the intersection deletes it.
  const lexOnly = fused.find((r) => r.id === 'lex-only');
  assert.equal(lexOnly.lexicalRank, 1);
  assert.equal(lexOnly.semanticRank, null);
});

// --- behaviour 3 -------------------------------------------------------------

test('a missing rank contributes exactly 0 — not NaN, and not a penalty', () => {
  const [row] = fuseRrf([{ id: 'a', rank: 3 }], [], 60);
  assert.ok(Number.isFinite(row.fused), `fused must be finite, got ${row.fused}`);
  // Exactly its own arm's contribution and nothing subtracted: 1/(60+3).
  assert.equal(row.fused, 1 / 63);
  assert.equal(row.semanticRank, null);
  assert.ok(!Number.isNaN(row.fused));

  // MEASURED HERE, because it bounds what the lexical arm can contribute and it is not
  // obvious from the formula. At k = 60 with both arm depths at 60, appearing in BOTH
  // arms at the WORST possible rank (60 and 60) still out-scores a single-arm row at
  // rank 1: 2/120 > 1/61. Agreement between the arms therefore dominates depth within
  // an arm across the entire declared search space.
  //
  // Two consequences this project has already measured, and neither is hypothetical:
  // it is why RRF COMPOUNDS a chunk that is a hub in both arms rather than averaging it
  // away — MAP_Guidance_BG.pdf #19 is exactly that, lexical x5 and vector x7 — and it
  // is why a lexical-only win has to sit near the top of its own arm to survive fusion
  // at all.
  const bothWorst = fuseRrf([{ id: 'x', rank: 60 }], [{ id: 'x', rank: 60 }], 60)[0];
  const lexBest = fuseRrf([{ id: 'y', rank: 1 }], [], 60)[0];
  assert.ok(
    bothWorst.fused > lexBest.fused,
    `two arms at rank 60 (${bothWorst.fused}) should out-score one arm at rank 1 (${lexBest.fused})`,
  );
  // And a single-arm row is still ordered by its own rank, so the zero is a zero and
  // not a flattening.
  assert.ok(lexBest.fused > row.fused);
});

// --- behaviour 4 -------------------------------------------------------------

test('raising k compresses the spread between rank 1 and rank 10', () => {
  const spread = (k) => {
    const out = fuseRrf([{ id: 'top', rank: 1 }, { id: 'deep', rank: 10 }], [], k);
    const top = out.find((r) => r.id === 'top').fused;
    const deep = out.find((r) => r.id === 'deep').fused;
    return top / deep;
  };
  const at60 = spread(60);
  const at1 = spread(1);
  assert.ok(Math.abs(at60 - 70 / 61) < 1e-12, `k=60 spread should be ~1.13, got ${at60}`);
  assert.ok(Math.abs(at1 - 11 / 2) < 1e-12, `k=1 spread should be ~5.5, got ${at1}`);
  assert.ok(at60 < at1);
  // The declared value. FIXED by 05-SEARCH-SPACE.md, not swept: the optimum is flat
  // across [20,100] and sweeping it would have multiplied the reachable configuration
  // count by four for no measurable gain.
  assert.equal(RRF_K, 60);
});

// --- behaviour 5: the agreement test ----------------------------------------

/** Minimal dotenv reader — the same one db-verify.mjs and fingerprint.mjs use. */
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

/**
 * The live path. Deliberately NOT the default: a unit test that needs credentials is a
 * unit test that gets skipped, and a skipped test is not an assertion. But a fixture
 * nobody ever re-derives from the real thing rots silently, so the path stays here and
 * the fixture records when it was last taken.
 *
 * n18 is the question this fixture uses, on purpose. It is the one question in the whole
 * frozen 40 that the lexical arm finds and the vector arm does not retrieve at any depth,
 * so its result exercises the full outer join's lexical-only branch on real data rather
 * than on a constructed example.
 */
const ENV_FILE = resolve('.env.local');

async function captureLive() {
  const { createClient } = await import('@supabase/supabase-js');
  const { normalizeForLexical } = await import('../lib/rag/text/lexical.ts');

  const url =
    readEnvVar(ENV_FILE, 'NEXT_PUBLIC_SUPABASE_URL') ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    readEnvVar(ENV_FILE, 'SUPABASE_SERVICE_ROLE_KEY') ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  const tenantId =
    readEnvVar(ENV_FILE, 'EVAL_TENANT_ID') ??
    process.env.EVAL_TENANT_ID ??
    '00000000-0000-0000-0000-0000000000e7';
  if (!url || !key) {
    throw new Error(
      'RRF_LIVE=1 needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local',
    );
  }

  const meta = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));
  const cache = JSON.parse(readFileSync(resolve('eval/cache/query-embeddings.json'), 'utf8'));
  const entry = Object.values(cache.entries).find((e) => e.question === meta.question);
  if (!entry) throw new Error(`no frozen vector for ${JSON.stringify(meta.question)}`);

  const terms = normalizeForLexical(meta.question);
  const client = createClient(url, key, { auth: { persistSession: false } });
  const { data, error } = await client.rpc('search_chunks_hybrid', {
    p_tenant_id: tenantId,
    // REQUIRED. A raw number[] arrives at Postgres as a JSON array and will not
    // implicitly cast to vector — this is the PostgREST-specific half of the call that
    // a direct SQL probe would not exercise.
    p_query_embedding: JSON.stringify(entry.vector),
    p_query_terms: terms,
    p_match_count: 20,
    p_document_ids: null,
    p_rrf_k: RRF_K,
    p_lex_depth: LEXICAL_ARM_DEPTH,
    p_vec_depth: SEMANTIC_ARM_DEPTH,
  });
  if (error) throw new Error(`RPC failed: ${error.message}`);
  return { terms, rows: data ?? [], tenantId };
}

test('the TypeScript reference reproduces the SQL fused_score and ordering on a REAL RPC result', async () => {
  let fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));

  if (LIVE) {
    const { terms, rows, tenantId } = await captureLive();
    if (WRITE_FIXTURE) {
      fixture = {
        ...fixture,
        capturedAt: new Date().toISOString(),
        tenantId,
        terms,
        rrfK: RRF_K,
        lexDepth: LEXICAL_ARM_DEPTH,
        vecDepth: SEMANTIC_ARM_DEPTH,
        matchCount: 20,
        rows,
      };
      writeFileSync(FIXTURE_PATH, `${JSON.stringify(fixture, null, 2)}\n`);
    } else {
      // The live rows must still agree with the committed ones. A drift here is the
      // fixture going stale, and it is louder than a silent pass on old data.
      assert.deepEqual(
        rows.map((r) => r.chunk_id),
        fixture.rows.map((r) => r.chunk_id),
        'the live RPC no longer returns the recorded rows — re-capture with RRF_WRITE_FIXTURE=1 ' +
          'and say in the commit message what moved.',
      );
      fixture = { ...fixture, rows };
    }
  }

  assert.ok(fixture.rows.length > 0, 'the fixture is empty — it would prove nothing');
  assert.equal(fixture.rrfK, RRF_K, 'the fixture was captured at a different RRF_K');

  const lexical = fixture.rows
    .filter((r) => r.lexical_rank !== null)
    .map((r) => ({ id: r.chunk_id, rank: r.lexical_rank }));
  const semantic = fixture.rows
    .filter((r) => r.semantic_rank !== null)
    .map((r) => ({ id: r.chunk_id, rank: r.semantic_rank }));

  // Non-vacuity: if every row came from one arm this test would pass without ever
  // exercising the full outer join, which is the whole thing it is here to check.
  assert.ok(lexical.length > 0, 'no row in the fixture carries a lexical_rank');
  assert.ok(semantic.length > 0, 'no row in the fixture carries a semantic_rank');

  const recomputed = fuseRrf(lexical, semantic, fixture.rrfK);
  const byId = new Map(recomputed.map((r) => [r.id, r]));

  // (a) every fused score agrees to within 1e-9
  for (const row of fixture.rows) {
    const mine = byId.get(row.chunk_id);
    assert.ok(mine, `${row.chunk_id} is in the SQL result but not in the reference output`);
    assert.ok(
      Math.abs(mine.fused - row.fused_score) < 1e-9,
      `${row.chunk_id}: SQL ${row.fused_score} vs TypeScript ${mine.fused}`,
    );
    assert.equal(mine.lexicalRank, row.lexical_rank);
    assert.equal(mine.semanticRank, row.semantic_rank);
  }

  // (b) set equality — the SQL result is truncated to p_match_count, so the reference,
  // fed only those rows, must reproduce exactly that set and nothing else.
  assert.deepEqual(
    recomputed.map((r) => r.id).sort(),
    fixture.rows.map((r) => r.chunk_id).sort(),
  );

  // (c) ordering, among rows whose fused scores DIFFER. Rows that tie are excluded
  // deliberately and the count is asserted rather than assumed — see the header note on
  // the tiebreak asymmetry. Σ 1/(k+rank) ties constantly, which is exactly why HARN-04
  // puts a deterministic secondary sort at all three SQL ordering sites.
  const sqlOrder = fixture.rows.map((r) => r.chunk_id);
  const tsOrder = recomputed.map((r) => r.id);
  const scoreOf = new Map(fixture.rows.map((r) => [r.chunk_id, r.fused_score]));
  let ties = 0;
  for (let i = 1; i < sqlOrder.length; i += 1) {
    if (scoreOf.get(sqlOrder[i]) === scoreOf.get(sqlOrder[i - 1])) ties += 1;
  }
  const distinct = new Set(
    sqlOrder.filter(
      (id, i) =>
        (i === 0 || scoreOf.get(sqlOrder[i - 1]) !== scoreOf.get(id)) &&
        (i === sqlOrder.length - 1 || scoreOf.get(sqlOrder[i + 1]) !== scoreOf.get(id)),
    ),
  );
  assert.deepEqual(
    tsOrder.filter((id) => distinct.has(id)),
    sqlOrder.filter((id) => distinct.has(id)),
    'the reference orders untied rows differently from the SQL',
  );
  assert.ok(
    distinct.size > 0,
    `every row in the fixture is tied with a neighbour (${ties} adjacent ties) — the ordering ` +
      'half of this assertion would be vacuous.',
  );
});

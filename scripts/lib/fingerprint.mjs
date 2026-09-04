/**
 * HARN-03 — the two stamps an evaluation run takes of the world it ran in.
 *
 * THEY ARE DELIBERATELY SEPARATE AND ONLY ONE OF THEM HALTS A RUN.
 *
 *   corpus fingerprint  — what was SEARCHED. A change here invalidates every number
 *                         the run would produce, so a mismatch stops the run.
 *   config stamp        — HOW it was searched. A change here produces a different,
 *                         still-valid number, so it is recorded in the results file
 *                         and halts nothing.
 *
 * Conflating them is the single most likely way this harness becomes something people
 * work around: a fingerprint that halts on `RRF_K = 60 -> 50` makes the tuning loop
 * unusable, and the first thing anyone would do is switch the check off. The tuning
 * knobs therefore live in the stamp, and only the corpus lives in the fingerprint.
 *
 * THE HONEST LIMIT. The D-01 rebuild (`npm run eval:seed`) re-extracts and re-embeds,
 * producing fresh chunk uuids and fresh vectors. A rebuild is therefore a RE-BASELINE
 * event, not a restoration to bit-identity, and this fingerprint will catch it. That
 * is the point, not a defect — but it means the response to a mismatch is "re-run the
 * baseline and commit a new baseline file", never "make the check quieter".
 *
 * Forcing the process down is banned in this file: the caller owns its own exit path,
 * and on Node 24 / Windows an abrupt exit while a keep-alive socket is closing makes
 * the shell see 127 instead of the code that was asked for. Everything here throws.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

import {
  EMBEDDING_DIMS,
  EMBEDDING_MODEL,
  EVAL_TOP_K,
  LEXICAL_ARM_DEPTH,
  LEXICAL_STOPWORDS_SHA256,
  LEXICAL_TRUNCATION_N,
  MIN_SIMILARITY,
  RERANK_CANDIDATE_DEPTH,
  RERANK_MODEL,
  RETRIEVAL_FUNCTION,
  RETRIEVAL_TIEBREAK,
  RRF_K,
  SEARCH_DEFAULT_TOP_K,
  SEMANTIC_ARM_DEPTH,
  TS_RANK_NORMALIZATION,
} from '../../lib/rag/config.ts';
import { LEXICAL_NORMALIZER_VERSION } from '../../lib/rag/text/lexical.ts';

/** The retrieval function the stamp describes. Re-exported from lib/rag/config.ts so
 *  the name lives in exactly one place — the application, the stamp and the pg_proc
 *  lookup below can never disagree about which function produced a results file. */
export { RETRIEVAL_FUNCTION };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class FingerprintError extends Error {}

/** Minimal dotenv reader — the same one db-verify.mjs and retrieval-verify.mjs use.
 *  A dependency is not worth adding to read one key. */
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
 * Opens the direct Postgres connection both stamps read through and returns
 * `{ sql, close }`, where `sql(text)` resolves to rows and rejects on any error.
 *
 * `max: 1` is LOAD-BEARING and copied from retrieval-verify.mjs for the same reason:
 * these queries are read as a set describing ONE database state, and a larger pool
 * could serve them from different physical connections. SUPABASE_DB_URL points at the
 * pooler in SESSION mode.
 */
export async function openDatabase() {
  const connectionString =
    readEnvVar(resolvePath(process.cwd(), '.env.local'), 'SUPABASE_DB_URL') ??
    process.env.SUPABASE_DB_URL;
  if (!connectionString) {
    throw new FingerprintError(
      'SUPABASE_DB_URL is not set in .env.local — see .env.example for its shape. ' +
        'The corpus fingerprint reads the database directly, not through PostgREST.',
    );
  }

  // postgres-meta attaches a fresh `once('error')` handler per query, which trips
  // Node's 10-listener ceiling and prints a warning that reads exactly like a failure.
  process.removeAllListeners('warning');
  process.on('warning', (w) => {
    if (w.name === 'MaxListenersExceededWarning') return;
    console.warn(w.stack ?? String(w));
  });

  const { PostgresMeta } = await import('@supabase/postgres-meta');
  const pgMeta = new PostgresMeta({ connectionString, max: 1 });

  const sql = async (text) => {
    const { data, error } = await pgMeta.query(text);
    if (error) {
      throw new FingerprintError(`SQL error ${error.code ?? ''}: ${error.message}`);
    }
    return data ?? [];
  };

  return { sql, close: () => pgMeta.end() };
}

function assertTenant(tenantId) {
  // The value is inlined as a literal below: postgres-meta's query surface takes SQL
  // text and no parameters, so the shape check IS the injection guard.
  if (!UUID.test(String(tenantId ?? ''))) {
    throw new FingerprintError(`tenantId is not a uuid: ${JSON.stringify(tenantId)}`);
  }
  return String(tenantId);
}

/**
 * What was searched. Returns `{ hex, parts }`; a mismatch must HALT the caller.
 *
 * The parts are chosen so that every way the corpus can move is visible: a document
 * added, removed, retitled, re-uploaded (its file hash) or left out of `ready`; a
 * chunk count that moved; a vector that went missing; a normalised column that is
 * missing or only half written; a re-embed under another model or another dimension
 * count; and — the strong one — the multiset of chunk texts, folded to one md5 in
 * Postgres so a 138-row corpus does not cross the wire.
 *
 * `sql` is the runner from openDatabase(). Hashing happens in Node with utf8 (the
 * default), which is the same convention eval-corpus-dump.mjs documents and what makes
 * Cyrillic reproduce across machines.
 */
export async function corpusFingerprint(sql, tenantId) {
  const tenant = assertTenant(tenantId);

  // `nNormed` counts the rows that have been through lib/rag/text/lexical.ts. It is a
  // fingerprint part and not a config-stamp field on purpose: a half-populated
  // normalisation column changes WHAT WAS SEARCHED, and a lexical run measured against it
  // would report the arm as weak when the truth is that most of the corpus is invisible to
  // it. `is not null` rather than `<> ''` is the whole point of the column being nullable —
  // a chunk that legitimately normalises to an empty string HAS been normalised.
  const rows = await sql(`
select
  (select string_agg(d.id::text || '|' || coalesce(d.content_hash,'') || '|' ||
                     d.status::text || '|' || d.title, E'\n' order by d.id)
     from public.documents d where d.tenant_id = '${tenant}')                                as docs,
  (select count(*) from public.chunks where tenant_id = '${tenant}')                         as n_chunks,
  (select count(*) from public.chunks where tenant_id = '${tenant}' and embedding is not null) as n_embedded,
  (select count(*) from public.chunks where tenant_id = '${tenant}' and content_norm is not null) as n_normed,
  (select string_agg(distinct embedding_model, ',' order by embedding_model)
     from public.chunks where tenant_id = '${tenant}')                                       as models,
  (select string_agg(distinct embedding_dims::text, ',' order by embedding_dims::text)
     from public.chunks where tenant_id = '${tenant}')                                       as dims,
  (select md5(string_agg(content_hash, E'\n' order by content_hash))
     from public.chunks where tenant_id = '${tenant}')                                       as chunk_hashes;`);

  const row = rows[0] ?? {};
  const parts = {
    tenantId: tenant,
    docs: row.docs === null || row.docs === undefined ? '' : String(row.docs),
    nChunks: String(row.n_chunks ?? '0'),
    nEmbedded: String(row.n_embedded ?? '0'),
    nNormed: String(row.n_normed ?? '0'),
    models: row.models === null || row.models === undefined ? '' : String(row.models),
    dims: row.dims === null || row.dims === undefined ? '' : String(row.dims),
    chunkHashes: row.chunk_hashes === null || row.chunk_hashes === undefined ? '' : String(row.chunk_hashes),
  };

  const canonical = Object.entries(parts)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const hex = createHash('sha256').update(canonical).digest('hex');
  return { hex, parts };
}

/**
 * Names the fields that differ between two `parts` objects, so a halt says WHAT moved
 * rather than only that something did. Returns [] when the expected side is absent —
 * a hex alone carries no field-level information and pretending otherwise would be
 * worse than saying so.
 */
export function diffParts(expected, actual) {
  if (!expected || typeof expected !== 'object') return [];
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual ?? {})]);
  const out = [];
  for (const key of keys) {
    if (String(expected[key] ?? '') !== String(actual?.[key] ?? '')) out.push(key);
  }
  return out;
}

/**
 * How it was searched. Recorded into the results file; never a reason to stop.
 *
 * `hnswEfSearch` is READ from the deployed function's own `proconfig` rather than
 * written down here. The value that matters is the one Postgres will actually use,
 * and a constant in this file would keep claiming 100 after somebody redeployed the
 * function without the SET clause — which loses recall silently and is exactly the
 * class of drift this stamp exists to make visible.
 *
 * The lexical fields below are stamped from the day they are DECLARED, exactly as
 * `retrievalTiebreak` is, and for the same reason: 05-05 wires the normaliser into
 * nothing, so every results file produced before the backfill exists still says which
 * stop lists and which truncation length were in the tree when it was measured. Changing
 * `N` or an entry in a stop list without re-running the backfill is then a visible stamp
 * difference rather than an unexplained recall movement.
 *
 * The fusion fields — `rrfK`, `lexicalArmDepth`, `semanticArmDepth`,
 * `tsRankNormalization` — joined in 05-10, when a fused retrieval configuration first
 * existed to describe. All four are FIXED by `05-SEARCH-SPACE.md` and none may be swept;
 * they are stamped anyway, because a constant nobody is allowed to change is exactly the
 * kind that gets changed without anyone noticing.
 *
 * `nNormed` is the one lexical fact that is NOT here: it lives in the FINGERPRINT, because
 * a corpus that is only half normalised is a different corpus and not a different way of
 * searching one.
 */
export async function configStamp(sql, opts = {}) {
  const rows = await sql(`
select p.proconfig
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = '${RETRIEVAL_FUNCTION}';`);

  const proconfig = rows[0]?.proconfig;
  const settings = Array.isArray(proconfig) ? proconfig : [];
  const efEntry = settings.find((s) => String(s).startsWith('hnsw.ef_search='));
  const efValue = efEntry ? Number(String(efEntry).split('=')[1]) : null;

  return {
    embeddingModel: EMBEDDING_MODEL,
    embeddingDims: EMBEDDING_DIMS,
    topK: opts.topK ?? SEARCH_DEFAULT_TOP_K,
    minSimilarity: opts.minSimilarity ?? MIN_SIMILARITY,
    evalTopK: opts.evalTopK ?? EVAL_TOP_K,
    tenantId: opts.tenantId ?? null,
    retrievalFunction: RETRIEVAL_FUNCTION,
    // HARN-04. Stamped from the day it is DECLARED, not from the day SQL starts
    // applying it, so every results file says which tiebreak its ranks were produced
    // under — including the files produced while the answer is "none yet".
    retrievalTiebreak: RETRIEVAL_TIEBREAK,
    // LEX-01 / LEX-06 / LEX-07.
    lexicalNormalizerVersion: LEXICAL_NORMALIZER_VERSION,
    lexicalTruncationN: LEXICAL_TRUNCATION_N,
    stopwordListSha256: LEXICAL_STOPWORDS_SHA256,
    // FUSE-01 / FUSE-02. The fused retrieval configuration, all four FIXED.
    rrfK: RRF_K,
    lexicalArmDepth: LEXICAL_ARM_DEPTH,
    semanticArmDepth: SEMANTIC_ARM_DEPTH,
    // AMENDMENT A-2. `'off'` is now a declared value of the mechanism knob, so it has to be
    // stamped: a vector-only run and a hybrid run are otherwise identical in every field.
    lexicalArm: opts.lexical === false ? 'off' : 'ts_rank_cd',
    tsRankNormalization: TS_RANK_NORMALIZATION,
    // FUSE-08. The reranker on/off axis is part of what `05-SEARCH-SPACE.md` § 3 counts as a
    // configuration, so it MUST travel with the number. `null` when the run did not rerank —
    // absence is "off", and the model/depth appear only when they actually applied. Without
    // this a reranked results file and an un-reranked one produce an IDENTICAL config stamp,
    // and `eval:compare` would report "config stamp: identical in every field" across the
    // single largest difference between two gate runs.
    reranker: opts.rerank
      ? { model: RERANK_MODEL, candidateDepth: RERANK_CANDIDATE_DEPTH }
      : null,
    frozenVectors: Boolean(opts.frozenVectors),
    hnswEfSearch: Number.isFinite(efValue) ? efValue : null,
  };
}

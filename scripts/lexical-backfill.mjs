#!/usr/bin/env node
/**
 * lexical:backfill — LEX-02's data half.
 *
 * 0002_lexical_columns.sql adds `chunks.content_norm` and generates `chunks.content_tsv`
 * from it. Editing source does not populate a column: every chunk that existed before that
 * migration carries `content_norm = NULL`, an EMPTY tsvector, and is therefore invisible to
 * the lexical arm. This script is the data migration, and it is deliberately separate from
 * the schema one.
 *
 *   npm run lexical:backfill                         the eval tenant, rows with no content_norm
 *   npm run lexical:backfill -- --tenant default     DEFAULT_TENANT_ID (the tenant the UI writes to)
 *   npm run lexical:backfill -- --tenant <uuid>      that tenant literally
 *   npm run lexical:backfill -- --all                re-normalise EVERY row, not only the NULL ones
 *   npm run lexical:backfill -- --all --n 4          re-normalise every row at truncation length 4
 *   npm run lexical:backfill -- --limit 20           stop after N rows
 *   npm run lexical:backfill -- --dry-run            report only, write nothing
 *
 * WHY THIS IS A SCRIPT AND NOT AN `UPDATE` INSIDE THE MIGRATION. A PL/pgSQL reimplementation
 * of the normaliser would be a SECOND implementation of the one function whose entire purpose
 * is to be symmetric between the index side and the query side — the exact drift
 * lib/rag/text/lexical.ts exists to make unreachable. It would also be unre-runnable, and the
 * normalisation strategy is going to change at least once: 05-09 sweeps `N` over {4, 5, 6}.
 *
 * WHEN `--all` IS REQUIRED, AND IT IS NOT OPTIONAL THEN. `chunks` carries no column recording
 * which normaliser version or which truncation length produced a row, so
 * `listChunksNeedingLexical`'s SQL predicate has one arm — `content_norm is null` — while the
 * other two arms of the staleness question are a comparison against the CONFIG STAMP. After a
 * change to LEXICAL_NORMALIZER_VERSION, to LEXICAL_TRUNCATION_N, or to either stop-word list,
 * the default run will correctly report zero rows and be COMPLETELY WRONG about the corpus.
 * `--all` is what re-runs it. The first four lines of every run print all three values for
 * exactly this reason.
 *
 * `--n <4|5|6>` OVERRIDES THE TRUNCATION LENGTH FOR THIS RUN ONLY, AND IT REQUIRES `--all`.
 * Plan 05-09's LEX-06 sweep has to measure the arm at each declared truncation length, and a
 * measurement at N=4 against a column produced at N=5 is the "both normalised, different N"
 * asymmetry — which is NOT zero (it matches wherever the shorter prefix equals the longer)
 * and therefore looks like it works. The override exists so the sweep re-normalises through
 * the SHIPPED backfill instead of growing a second normalise-and-write path, and it is
 * refused without `--all` because a partial run at a foreign N would leave the column split
 * between two truncation lengths, which is that same asymmetry inside one corpus. The
 * printed `truncation N` line always names the value actually used.
 *
 * THE FIRST FOUR LINES ARE THE 260822-rk7 LESSON. A probe that hides which configuration it
 * actually ran produces numbers describing a configuration nobody chose. The resolved tenant,
 * the normaliser version, the truncation length and the stop-list hash are printed BEFORE
 * anything is read or written. (`npm run` prints its own two-line wrapper above them; run the
 * file directly to see them as the literal first four lines of output.)
 *
 * THE COUNTS AT THE END ARE READ BACK FROM THE DATABASE, never inferred from the payload
 * length — the same discipline `replaceChunks` applies to `documents.chunk_count`, and for the
 * same reason: there is no transaction spanning the pages, so the database is the only honest
 * source. `n_tsv_nonempty` is read separately from `n_normed` because they answer different
 * questions, and the difference between them is the failure this phase is built to avoid.
 *
 * AND THE NON-VACUITY CHECK IS WHY A COUNT IS NOT ENOUGH. A `content_tsv` that exists on every
 * row and is EMPTY on every row would satisfy any `is not null` count while the lexical arm
 * matched exactly nothing — the silent-zero failure mode 05-SEARCH-SPACE.md § 2 names twice.
 * So the largest chunk in the tenant is re-read and its lexeme count asserted.
 *
 * WHAT THIS SCRIPT DOES NOT ESTABLISH. It writes a column. It does not make the lexical arm
 * work, and nothing here queries `content_tsv`. LEX-03 and LEX-04 — the positive control —
 * are 05-09's, and until they pass, the correct statement remains "the lexical storage
 * exists and is populated".
 *
 * `--import ./tests/ts-resolve.mjs` is REQUIRED and the npm script supplies it: this file
 * imports the real `lib/rag` application source rather than reimplementing the store, so the
 * text it writes goes through exactly the same normaliser and the same tenancy filter as the
 * inline path in `processDocument`.
 *
 * Forcing the process down is banned in this file, for the reason `eval-retrieval.mjs`
 * records: on Node 24 / Windows an abrupt exit while a keep-alive socket is closing makes the
 * shell see 127 rather than the code that was asked for. Failures throw; main() sets the code.
 */
import { readFileSync } from 'node:fs';

// ---------------------------------------------------------------- env + setup
// Copied from scripts/lexical-stopwords.mjs rather than adding a dotenv dependency for one
// reader. Must run BEFORE the lib/rag imports below resolve their env-dependent singletons.
function loadEnvLocal() {
  let raw;
  try {
    raw = readFileSync(new URL('../.env.local', import.meta.url), 'utf8');
  } catch {
    return;
  }
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    if (process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
    }
  }
}
loadEnvLocal();

import { EMBED_BACKFILL_PAGE_SIZE, LEXICAL_STOPWORDS_SHA256, LEXICAL_TRUNCATION_N } from '../lib/rag/config.ts';
import { listChunksNeedingLexical, updateChunkNormalized } from '../lib/rag/store/chunks.ts';
import { LEXICAL_NORMALIZER_VERSION, lexicalContent } from '../lib/rag/text/lexical.ts';
import { openDatabase } from './lib/fingerprint.mjs';

const REQUIRED_ENV = ['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'DEFAULT_TENANT_ID'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The non-vacuity floor. A 500-token chunk that survives stop-word removal with fewer than
 *  twenty distinct lexemes is not a normalisation, it is a bug. Deliberately far below what a
 *  real chunk produces, so that when it fires it is unambiguous. */
const MIN_LEXEMES_ON_LARGEST_CHUNK = 20;

/** A predicate that never clears would otherwise spin forever. 500 x 200 is 100,000 chunks,
 *  far past any Milestone 1 corpus, so reaching it means the predicate is broken. */
const MAX_PASSES = 500;

const argv = process.argv.slice(2);
function flag(name) {
  const i = argv.indexOf(name);
  return i === -1 ? null : argv[i + 1];
}

const TENANT_ARG = flag('--tenant');
const ALL = argv.includes('--all');
const DRY_RUN = argv.includes('--dry-run');
const LIMIT = Number(flag('--limit') ?? 0) || null;
const N_ARG = flag('--n');

/** The truncation length this run writes with. Defaults to the shipped constant; `--n`
 *  overrides it for a sweep pass and is refused without `--all` — see the docblock. */
function resolveTruncationN() {
  if (N_ARG === null || N_ARG === undefined) return LEXICAL_TRUNCATION_N;
  const n = Number(N_ARG);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`--n must be a positive integer, got ${JSON.stringify(N_ARG)}`);
  }
  if (!ALL) {
    throw new Error(
      '--n requires --all. A partial run at a foreign truncation length leaves content_norm ' +
        'split between two lengths, which is the "both normalised, different N" asymmetry ' +
        'inside one corpus: it matches sporadically and therefore looks like it works.',
    );
  }
  return n;
}

/** Inlined as a literal into the read-back SQL: postgres-meta's query surface takes SQL text
 *  and no parameters, so the shape check IS the injection guard. Same rule as fingerprint.mjs. */
function assertUuid(value, label) {
  if (!UUID.test(String(value ?? ''))) {
    throw new Error(`${label} is not a uuid: ${JSON.stringify(value ?? null)}`);
  }
  return String(value);
}

function resolveTenant() {
  if (TENANT_ARG === 'default') {
    return assertUuid(process.env.DEFAULT_TENANT_ID, 'DEFAULT_TENANT_ID');
  }
  if (TENANT_ARG === 'eval' || TENANT_ARG === null || TENANT_ARG === undefined) {
    // The eval tenant is the DEFAULT target, not the ambient one. Every number this phase
    // reports is measured on EVAL_TENANT_ID (05-06), and a backfill that quietly populated a
    // different corpus would leave the measured one unnormalised while looking like it ran.
    const id = process.env.EVAL_TENANT_ID;
    if (!id) {
      throw new Error(
        'EVAL_TENANT_ID is not set (environment or .env.local). This script targets the eval ' +
          'tenant by default; pass --tenant default for DEFAULT_TENANT_ID, or --tenant <uuid>.',
      );
    }
    return assertUuid(id, 'EVAL_TENANT_ID');
  }
  return assertUuid(TENANT_ARG, '--tenant');
}

// ---------------------------------------------------------------------- main

async function main() {
  for (const key of REQUIRED_ENV) {
    if (!process.env[key]) {
      throw new Error(`${key} is not set (checked the environment and .env.local)`);
    }
  }

  const tenantId = resolveTenant();
  const truncationN = resolveTruncationN();

  // The four lines. Nothing above them touches the database or the corpus.
  console.log(`tenant              ${tenantId}`);
  console.log(`normaliser version  ${LEXICAL_NORMALIZER_VERSION}`);
  console.log(
    `truncation N        ${truncationN}` +
      (truncationN === LEXICAL_TRUNCATION_N
        ? ''
        : `  (--n OVERRIDE; the shipped LEXICAL_TRUNCATION_N is ${LEXICAL_TRUNCATION_N})`),
  );
  console.log(`stop-list sha256    ${LEXICAL_STOPWORDS_SHA256}`);
  console.log('');
  console.log(`lexical:backfill    ${ALL ? 'ALL rows (--all)' : 'rows with content_norm IS NULL'}`);
  console.log(`  page size         ${EMBED_BACKFILL_PAGE_SIZE}${LIMIT ? `, capped at ${LIMIT} row(s)` : ''}`);
  console.log(`  mode              ${DRY_RUN ? 'DRY RUN — nothing is written' : 'WRITE'}`);
  console.log('');

  const startedAt = Date.now();
  let db;
  try {
    // ---------------------------------------------------------------- write
    let offset = 0;
    let total = 0;
    let pass = 0;
    let empties = 0;

    for (;;) {
      if (++pass > MAX_PASSES) {
        throw new Error(`still finding work after ${MAX_PASSES} passes — the predicate is not clearing`);
      }
      const room = LIMIT === null ? EMBED_BACKFILL_PAGE_SIZE : Math.min(EMBED_BACKFILL_PAGE_SIZE, LIMIT - total);
      if (room <= 0) break;

      // `--all` matches every row on every pass, so it cannot page by "what is left"; it pages
      // by offset over a deterministic (document_id, chunk_index) order. The default path
      // clears its own predicate as it writes and therefore always reads page 0.
      const rows = await listChunksNeedingLexical(room, tenantId, { all: ALL, offset: ALL ? offset : 0 });
      if (rows.length === 0) break;

      const updates = rows.map((r) => ({ id: r.id, contentNorm: lexicalContent(r.content, truncationN) }));
      empties += updates.filter((u) => u.contentNorm === '').length;

      if (DRY_RUN) {
        total += rows.length;
        const more = rows.length === room ? ' (at least — the page is full)' : '';
        console.log(`  [dry] pass ${pass}: ${rows.length} chunk(s) would be normalised${more}`);
        // A dry run writes nothing, so the default predicate never clears and page 0 would
        // return the same rows forever.
        break;
      }

      await updateChunkNormalized(updates, tenantId);
      total += rows.length;
      offset += rows.length;
      console.log(`  pass ${pass}: normalised ${rows.length} chunk(s) (running total ${total})`);
    }

    if (total === 0) {
      console.log('  0 chunks need normalising — every chunk already carries content_norm.');
    }
    if (empties > 0) {
      // NOT an error. A chunk whose every token is a stop word or shorter than
      // LEXICAL_MIN_TERM_LENGTH normalises to '' and HAS been normalised. It is reported
      // because a large count would mean the normaliser, not the corpus, is at fault.
      console.log(`  ${empties} of ${total} normalised to an EMPTY string (legitimate; reported, not an error)`);
    }

    // ------------------------------------------------- read the counts back
    db = await openDatabase();
    const [counts] = await db.sql(`
select
  (select count(*) from public.chunks where tenant_id = '${tenantId}')                              as n_chunks,
  (select count(*) from public.chunks where tenant_id = '${tenantId}' and content_norm is not null) as n_normed,
  (select count(*) from public.chunks where tenant_id = '${tenantId}'
      and content_tsv is not null and content_tsv <> ''::tsvector)                                  as n_tsv_nonempty;`);

    const nChunks = Number(counts?.n_chunks ?? 0);
    const nNormed = Number(counts?.n_normed ?? 0);
    const nTsv = Number(counts?.n_tsv_nonempty ?? 0);

    console.log('');
    console.log('  read back from the database (not inferred from the payload):');
    console.log(`    n_chunks         ${nChunks}`);
    console.log(`    n_normed         ${nNormed}`);
    console.log(`    n_tsv_nonempty   ${nTsv}`);

    // --------------------------------------------- the non-vacuity check
    const [largest] = await db.sql(`
select id, chunk_index, length(content) as content_chars,
       coalesce(array_length(tsvector_to_array(content_tsv), 1), 0) as n_lexemes
  from public.chunks
 where tenant_id = '${tenantId}'
 order by length(content) desc, id
 limit 1;`);

    if (!largest) {
      throw new Error(`tenant ${tenantId} has no chunks — there is nothing to back-fill or to verify.`);
    }
    const lexemes = Number(largest.n_lexemes ?? 0);
    console.log('');
    console.log('  non-vacuity check — the largest chunk in the tenant:');
    console.log(`    chunk_index      ${largest.chunk_index}  (${largest.content_chars} chars)`);
    console.log(`    lexemes in tsv   ${lexemes}  (floor ${MIN_LEXEMES_ON_LARGEST_CHUNK})`);

    if (!DRY_RUN && lexemes < MIN_LEXEMES_ON_LARGEST_CHUNK) {
      throw new Error(
        `NON-VACUITY CHECK FAILED: the largest chunk carries ${lexemes} lexeme(s), below the floor of ` +
          `${MIN_LEXEMES_ON_LARGEST_CHUNK}. A content_tsv that exists on every row and is empty on every ` +
          'row passes an "is not null" count while the lexical arm matches nothing.',
      );
    }

    if (!DRY_RUN && LIMIT === null) {
      if (nNormed !== nChunks) {
        throw new Error(`n_normed (${nNormed}) <> n_chunks (${nChunks}) after a full run — the corpus is only half normalised.`);
      }
      if (nTsv !== nChunks) {
        throw new Error(
          `n_tsv_nonempty (${nTsv}) <> n_chunks (${nChunks}). Every chunk is normalised but ` +
            `${nChunks - nTsv} produced an empty tsvector, which is the silent failure this check exists for.`,
        );
      }
    }

    console.log('');
    console.log(`  elapsed ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
    console.log('');
    console.log('  NOTE: this populates the lexical STORAGE. Nothing queries content_tsv yet, and the');
    console.log('        lexical arm has not been shown to match a row — LEX-03/LEX-04 prove that in 05-09.');
    console.log('');
  } finally {
    if (db) await db.close();
  }
}

main().catch((err) => {
  console.error('\n  FAIL  lexical:backfill aborted');
  console.error(`        ${err?.message ?? err}`);
  if (err?.cause) console.error('        cause:', err.cause);
  process.exitCode = 1;
});

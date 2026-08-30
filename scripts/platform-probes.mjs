#!/usr/bin/env node
/**
 * probes:platform — six capability probes that settle, by captured output, which lexical
 * machinery this platform can actually run. Phase 5, plan 05-04, task 1.
 *
 * WHY THIS EXISTS AT ALL:
 *   Every branch below has been argued from documentation. Documentation is not evidence
 *   about THIS project's database. The six queries here are cheap, they run once, their raw
 *   output is committed to 05-PLATFORM-PROBES.md, and the branches are then never
 *   re-litigated for the remainder of the milestone.
 *
 * WHAT IT WRITES:
 *   Nothing in the application's data. It is read-only apart from `create extension if not
 *   exists` (P5 and P6) and one deliberately-doomed `create text search dictionary` (P2),
 *   whose ERROR is the probe's result and which is dropped immediately if it unexpectedly
 *   succeeds. No row of `documents`, `chunks` or `tenants` is touched.
 *
 * WHY IT CONNECTS DIRECTLY RATHER THAN THROUGH PostgREST:
 *   `pg_ts_config`, `pg_available_extensions` and `pg_extension` are catalogue relations and
 *   are not exposed over the REST surface. Docker and psql are both absent from this machine,
 *   so `supabase db reset` and a psql shell-out are unavailable; this follows the
 *   `scripts/retrieval-verify.mjs` / `scripts/db-verify.mjs --remote` path through
 *   `@supabase/postgres-meta` and `SUPABASE_DB_URL`.
 *
 * WHY `max: 1`:
 *   Load-bearing, and copied deliberately from retrieval-verify.mjs. `search_path` is set in
 *   one query and relied on by every probe after it; with a larger pool a later query could
 *   land on a different physical connection where that setting does not exist, and P5's and
 *   P6's unqualified function calls would fail for a reason that has nothing to do with the
 *   capability under test.
 *
 * EXIT BEHAVIOUR:
 *   Forcing the process down is banned in this file. A probe that errors is a RESULT, not a
 *   crash — P2's whole answer is an error message. The runner sets an exit code on the way
 *   out and lets the event loop drain, so the connection pool always closes.
 *
 * Usage:  npm run probes:platform
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// -------------------------------------------------------------------- helpers

/** Minimal dotenv reader — copied from scripts/db-verify.mjs so this script's env
 *  handling is identical to the schema verifier's, without a dependency for one key. */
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

const indent = (text) =>
  String(text)
    .split('\n')
    .map((l) => `    ${l}`)
    .join('\n');

function heading(id, question) {
  console.log(`\n${'='.repeat(78)}`);
  console.log(`${id} — ${question}`);
  console.log('='.repeat(78));
}

function showSql(sql) {
  console.log('\nSQL:');
  console.log(indent(sql.trim()));
}

function showResult(label, value) {
  console.log(`\n${label}:`);
  console.log(indent(typeof value === 'string' ? value : JSON.stringify(value, null, 2)));
}

/** An error is rendered as its own text, because in P2 the error IS the answer. */
function renderError(error) {
  const parts = [];
  if (error?.code) parts.push(`code:    ${error.code}`);
  if (error?.severity) parts.push(`severity: ${error.severity}`);
  parts.push(`message: ${String(error?.message ?? error)}`);
  if (error?.detail) parts.push(`detail:  ${error.detail}`);
  if (error?.hint) parts.push(`hint:    ${error.hint}`);
  return parts.join('\n');
}

/** The seven verdict rows, filled in as the probes run and printed as a markdown
 *  table at the end so the committed document's table is produced BY the run. */
const verdicts = [
  { branch: 'Bulgarian text-search configuration', status: 'not run', evidence: 'P1' },
  { branch: 'Bulgarian dictionary as data', status: 'not run', evidence: 'P2' },
  {
    branch: 'The unavailable extension (see STACK.md 1.1)',
    status: 'not run',
    evidence: 'P3 returns no row',
  },
  { branch: 'unaccent', status: 'not run', evidence: 'P3' },
  { branch: 'pgvector version', status: 'not run', evidence: 'P4' },
  { branch: 'PGroonga Cyrillic bigrams', status: 'not run', evidence: 'P5' },
  { branch: 'pg_trgm on Cyrillic', status: 'not run', evidence: 'P6' },
];
const setVerdict = (i, status) => {
  verdicts[i].status = status;
};

// ----------------------------------------------------------------- connection

const connectionString = readEnvVar(resolve('.env.local'), 'SUPABASE_DB_URL');

// postgres-meta attaches a fresh `once('error')` handler to the pool per query, which
// trips Node's default 10-listener ceiling and prints a warning that reads exactly like
// a failure in a probe script. Swallow that one; re-print everything else.
process.removeAllListeners('warning');
process.on('warning', (w) => {
  if (w.name === 'MaxListenersExceededWarning') return;
  console.warn(w.stack ?? String(w));
});

// ---------------------------------------------------------------- probe bodies

/** Extracts the token strings from whatever shape pgroonga_tokenize returns —
 *  a json/jsonb object per row, or a bare string once cast to text. */
function tokenValues(rows) {
  return rows.map((row) => {
    const raw = Object.values(row)[0];
    if (raw == null) return '';
    if (typeof raw === 'object') return String(raw.value ?? JSON.stringify(raw));
    const s = String(raw);
    try {
      const parsed = JSON.parse(s);
      return typeof parsed === 'object' && parsed !== null ? String(parsed.value ?? s) : s;
    } catch {
      return s;
    }
  });
}

/** Two Cyrillic characters, which is what a bigram tokeniser must produce. */
const isCyrillicBigram = (t) => /^[Ѐ-ӿ]{2}$/u.test(t);

async function main(pgMeta) {
  const q = (sql) => pgMeta.query(sql);

  console.log('\nprobes:platform — six capability probes against the hosted project');
  console.log(`date (UTC): ${new Date().toISOString()}`);

  // pgvector, pgroonga and pg_trgm all live in the `extensions` schema on Supabase, so
  // their functions and operators are unqualified only with this on the search_path.
  await q('set search_path = public, extensions;');

  const versionRes = await q('select version();');
  console.log(`postgres:   ${versionRes.data?.[0]?.version ?? renderError(versionRes.error)}`);

  // ============================================================ P1
  heading('P1', 'is there a Bulgarian text-search configuration?');
  const P1_SQL = 'select cfgname from pg_ts_config order by cfgname;';
  showSql(P1_SQL);
  const p1 = await q(P1_SQL);
  if (p1.error) {
    showResult('ERROR', renderError(p1.error));
    setVerdict(0, 'PROBE FAILED');
  } else {
    showResult('RESULT', p1.data);
    const names = p1.data.map((r) => String(r.cfgname));
    const hasBg = names.includes('bulgarian');
    console.log(
      `\nVERDICT: ${names.length} configurations; a row named 'bulgarian' is ${
        hasBg ? 'PRESENT — the branch is OPEN after all' : 'ABSENT'
      }.`,
    );
    setVerdict(0, hasBg ? 'OPEN — a bulgarian configuration exists' : 'closed');
  }

  // ============================================================ P2
  heading('P2', 'can a Bulgarian dictionary be loaded as data?');
  const P2_SQL =
    'create text search dictionary bg_ispell_probe\n' +
    '  (template = ispell, dictfile = bg_bg, afffile = bg_bg);';
  showSql(P2_SQL);
  const p2 = await q(P2_SQL);
  if (p2.error) {
    // The error IS the answer. Recorded in full, unedited.
    showResult('ERROR (this is the probe result)', renderError(p2.error));
    console.log(
      '\nVERDICT: every data-driven dictionary template reads from $SHAREDIR/tsearch_data on the\n' +
        '         database server filesystem, which managed Postgres does not expose. Branch closed.',
    );
    setVerdict(1, 'closed');
  } else {
    showResult('RESULT', p2.data);
    const drop = await q('drop text search dictionary if exists bg_ispell_probe;');
    console.log(
      `\nVERDICT: the dictionary was CREATED — the branch is OPEN after all. Dropped immediately${
        drop.error ? ` (drop failed: ${drop.error.message})` : ' (drop confirmed)'
      }.`,
    );
    setVerdict(1, 'OPEN — a dictionary can be loaded as data');
  }

  // ============================================================ P3
  heading('P3', 'which extensions are actually available?');
  const P3_SQL =
    'select name, default_version, installed_version\n' +
    '  from pg_available_extensions\n' +
    " where name in ('pg_search','pgroonga','pg_trgm','unaccent','vector')\n" +
    ' order by name;';
  showSql(P3_SQL);
  const p3 = await q(P3_SQL);
  if (p3.error) {
    showResult('ERROR', renderError(p3.error));
    setVerdict(2, 'PROBE FAILED');
    setVerdict(3, 'PROBE FAILED');
  } else {
    showResult('RESULT', p3.data);
    const byName = new Map(p3.data.map((r) => [String(r.name), r]));
    const unavailable = !byName.has('pg_search');
    const unaccent = byName.get('unaccent');
    console.log(
      `\nVERDICT: rows returned for ${[...byName.keys()].join(', ') || '(none)'}.\n` +
        `         The extension STACK.md 1.1 names as the source of true term-frequency-saturated\n` +
        `         ranking returns ${unavailable ? 'NO ROW — it is not installable here' : 'A ROW — re-read STACK.md 1.1'}.\n` +
        `         unaccent: ${
          unaccent
            ? `available (${unaccent.default_version}), installed_version = ${
                unaccent.installed_version ?? 'null'
              } — NOT installed by this probe`
            : 'not available'
        }.`,
    );
    setVerdict(2, unavailable ? 'not installable' : 'AVAILABLE — re-read STACK.md 1.1');
    setVerdict(
      3,
      unaccent
        ? unaccent.installed_version == null
          ? 'available but inert on Bulgarian; NOT installed'
          : `INSTALLED (${unaccent.installed_version}) — inert on Bulgarian`
        : 'not available',
    );
  }

  // ============================================================ P4
  heading('P4', 'the pgvector version, asserted rather than assumed');
  const P4_SQL = "select extversion from pg_extension where extname = 'vector';";
  showSql(P4_SQL);
  const p4 = await q(P4_SQL);
  if (p4.error) {
    showResult('ERROR', renderError(p4.error));
    setVerdict(4, 'PROBE FAILED');
  } else {
    showResult('RESULT', p4.data);
    const v = p4.data[0]?.extversion ?? null;
    console.log(`\nVERDICT: pgvector extversion = ${v ?? '(no row — the extension is not installed)'}`);
    setVerdict(4, v ?? 'not installed');
  }

  // ============================================================ P5
  heading('P5', 'the PGroonga Cyrillic tokenisation probe (LEX-05 third arm)');
  const P5_CREATE = 'create extension if not exists pgroonga with schema extensions;';
  showSql(P5_CREATE);
  const p5create = await q(P5_CREATE);
  if (p5create.error) {
    showResult('ERROR', renderError(p5create.error));
    console.log('\nVERDICT: PGroonga cannot be created on this project — the branch is DEAD.');
    setVerdict(5, 'no — the extension could not be created');
  } else {
    showResult('RESULT', p5create.data ?? []);

    const tokenizeSql = (tokenizer) =>
      "select unnest(pgroonga_tokenize('договорът за възлагане на обществена поръчка',\n" +
      `                                'tokenizer', '${tokenizer}'))::text;`;

    let decided = false;
    for (const tokenizer of ['TokenBigram', 'TokenBigramSplitSymbolAlphaDigit']) {
      const sql = tokenizeSql(tokenizer);
      showSql(sql);
      const res = await q(sql);
      if (res.error) {
        showResult('ERROR', renderError(res.error));
        continue;
      }
      showResult('RESULT', res.data);
      const values = tokenValues(res.data);
      console.log('\nTOKENS (verbatim, read these with human eyes):');
      console.log(indent(values.join(' · ')));
      const bigrams = values.filter(isCyrillicBigram).length;
      const isBigram = values.length > 0 && bigrams >= Math.ceil(values.length / 2);
      console.log(
        `\nVERDICT (${tokenizer}): ${values.length} tokens, ${bigrams} of them two-character Cyrillic — ` +
          `${isBigram ? 'YES, it bigram-splits Cyrillic' : 'NO, whole words came back'}.`,
      );
      if (isBigram) {
        setVerdict(5, `yes (${tokenizer})`);
        decided = true;
        break;
      }
      if (tokenizer === 'TokenBigramSplitSymbolAlphaDigit') {
        console.log(
          '\nVERDICT: both tokenisers returned whole words. The PGroonga branch is DEAD; drop it and move on.',
        );
        setVerdict(5, 'no — both tokenisers returned whole words; branch dead');
        decided = true;
      }
    }
    if (!decided) setVerdict(5, 'no — tokenisation could not be measured');
  }

  // ============================================================ P6
  heading('P6', 'pg_trgm on Cyrillic, one line of evidence');
  const P6_CREATE = 'create extension if not exists pg_trgm with schema extensions;';
  showSql(P6_CREATE);
  const p6create = await q(P6_CREATE);
  if (p6create.error) {
    showResult('ERROR', renderError(p6create.error));
    setVerdict(6, 'PROBE FAILED — extension could not be created');
  } else {
    showResult('RESULT', p6create.data ?? []);
    const P6_SQL =
      "select show_trgm('договор') as trgms,\n" +
      "       strict_word_similarity('договор', 'този договор за възлагане') as swsim,\n" +
      "       current_setting('pg_trgm.strict_word_similarity_threshold') as threshold;";
    showSql(P6_SQL);
    let p6 = await q(P6_SQL);
    if (p6.error) {
      // The GUC is registered when the module is first loaded into the session. If the
      // combined statement asked for it before any pg_trgm function had run, split it.
      showResult('ERROR', renderError(p6.error));
      const SPLIT_SQL =
        "select show_trgm('договор') as trgms,\n" +
        "       strict_word_similarity('договор', 'този договор за възлагане') as swsim;";
      console.log('\n(the module had not been loaded into the session; re-running split)');
      showSql(SPLIT_SQL);
      const split = await q(SPLIT_SQL);
      showResult(split.error ? 'ERROR' : 'RESULT', split.error ? renderError(split.error) : split.data);
      const THRESH_SQL = "select current_setting('pg_trgm.strict_word_similarity_threshold') as threshold;";
      showSql(THRESH_SQL);
      const thresh = await q(THRESH_SQL);
      showResult(thresh.error ? 'ERROR' : 'RESULT', thresh.error ? renderError(thresh.error) : thresh.data);
      p6 = {
        error: split.error ?? thresh.error,
        data: [{ ...(split.data?.[0] ?? {}), ...(thresh.data?.[0] ?? {}) }],
      };
    } else {
      showResult('RESULT', p6.data);
    }
    const row = p6.data?.[0] ?? {};
    const trgms = row.trgms ?? null;
    const nTrgms = Array.isArray(trgms) ? trgms.length : String(trgms ?? '').split(',').length;
    const swsim = Number(row.swsim);
    const works = nTrgms > 0 && Number.isFinite(swsim) && swsim > 0;
    console.log(
      `\nVERDICT: show_trgm('договор') → ${nTrgms} trigrams; ` +
        `strict_word_similarity = ${Number.isFinite(swsim) ? swsim : '(none)'}; ` +
        `threshold = ${row.threshold ?? '(unavailable)'}. ` +
        `${works ? 'Cyrillic trigrams WORK.' : 'Cyrillic trigrams did NOT produce a usable score.'}`,
    );
    setVerdict(6, works ? 'works' : 'did not produce a usable score');
  }

  // ======================================================= verdicts table
  console.log(`\n${'='.repeat(78)}`);
  console.log('VERDICTS');
  console.log('='.repeat(78));
  console.log('\n| Branch | Status | Evidence |');
  console.log('|---|---|---|');
  for (const v of verdicts) console.log(`| ${v.branch} | ${v.status} | ${v.evidence} |`);
  console.log(
    '\nThese branches are settled by this output and are not re-litigated for the remainder of\n' +
      'the milestone.\n',
  );
}

// --------------------------------------------------------------------- runner

if (!connectionString) {
  console.error('\n  ✖ SUPABASE_DB_URL is not set in .env.local — see .env.example for its shape.\n');
  process.exitCode = 1;
} else {
  const { PostgresMeta } = await import('@supabase/postgres-meta');
  // `max: 1` — see the docblock. search_path is set once and every later probe relies on it.
  const pgMeta = new PostgresMeta({ connectionString, max: 1 });
  try {
    await main(pgMeta);
  } catch (err) {
    console.error('\n  ✖ unexpected error\n', err);
    process.exitCode = 1;
  } finally {
    await pgMeta.end();
  }
}

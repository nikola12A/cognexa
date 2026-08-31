#!/usr/bin/env node
/**
 * eval:overlap — THE falsification test for this phase's chosen lever.
 *
 *   npm run eval:overlap -- eval/baselines/base-40.json --json eval/baselines/overlap-40.json
 *
 * WHY IT EXISTS, and why it runs BEFORE any retrieval code. The project record contains
 * two incompatible predictions about the questions that actually miss, and the entire
 * justification for building a lexical arm rests on the first of them:
 *
 *   MILESTONES.md § Known Gaps  — "the misses are overwhelmingly cases lexical matching
 *                                 would catch"
 *   PROJECT.md + the v1.0 error analysis
 *                               — the misses cluster on CONCEPTUAL questions, which is
 *                                 where wording differs most and term matching has least
 *                                 to offer
 *
 * Both were written as assertions. Neither was measured. They cannot both be true. This
 * script settles it by cross-tabulating, for each of the 40 gate questions, the
 * normalised-term overlap between the question and its GOLD chunk against the question's
 * measured hit/miss outcome. `05-SEARCH-SPACE.md` § 7 records, before the answer was
 * known, that either outcome is acceptable and neither may be assumed.
 *
 * THE NORMALISER IS IMPORTED, NEVER REIMPLEMENTED. `normalizeForLexical` from
 * `lib/rag/text/lexical.ts` is the single producer of both the indexed lexemes and the
 * query terms (LEX-01). A second copy here would drift from the shipped arm — which is
 * the exact failure LEX-01 exists to prevent — and, worse, it would make this audit
 * measure something the shipped arm will not do. Not one step of that pipeline is
 * re-expressed in this file.
 *
 * THE SPLIT POINT IS DECLARED, NOT CHOSEN AFTER SEEING THE DATA. The split is the MEDIAN
 * overlap over the 40 (the mean of the two central values, since n is even), and a
 * question is HIGH when its overlap is at or above that median. Both halves of that rule
 * are fixed here in code rather than in a judgement made once the cells are visible.
 *
 * WHAT IT READS. The baseline results file supplies the questions, the gold hashes, the
 * hit/miss outcomes and the labels; the database supplies the gold chunk TEXT, read from
 * the tenant the baseline's own config stamp names — never from a flag someone could
 * point elsewhere — and only after the corpus fingerprint has been confirmed to match the
 * one the baseline was measured against. A gold text fetched from a drifted corpus is not
 * the text the baseline scored.
 *
 * Forcing the process down is banned here, as in every other script in this directory:
 * errors are thrown and the runner at the bottom sets `process.exitCode`.
 *
 * `--import ./tests/ts-resolve.mjs` is REQUIRED (the npm script supplies it): the whole
 * point is to reach the real normaliser in `.ts` application source.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

import { lexicalSplit, normalizeForLexical } from '../lib/rag/text/lexical.ts';
import { LEXICAL_TRUNCATION_N } from '../lib/rag/config.ts';
import { corpusFingerprint, openDatabase } from './lib/fingerprint.mjs';

class StopRun extends Error {}

function fail(reason) {
  throw new StopRun(reason);
}

const argv = process.argv.slice(2);

function flag(name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

const JSON_OUT = flag('--json');
const INPUT = argv.find((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));

const USAGE = 'usage: npm run eval:overlap -- <baseline.json> [--json <out.json>]';

/** Shortens a string for a table cell. Whitespace is flattened first so a chunk that
 *  wraps does not blow the column apart. */
function shorten(s, n) {
  const flat = String(s).replace(/\s+/g, ' ').trim();
  return flat.length <= n ? flat : `${flat.substring(0, n - 1)}…`;
}

/** The declared split point: the mean of the two central values for an even n, the
 *  central value itself for an odd one. Fixed here so it cannot become a choice made
 *  after the cells are visible. */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/** The fraction of `a`'s distinct members that also appear in `b`. */
function overlapOf(aTerms, bTerms) {
  const a = new Set(aTerms);
  const b = new Set(bTerms);
  if (a.size === 0) return 0;
  let shared = 0;
  for (const t of a) if (b.has(t)) shared += 1;
  return shared / a.size;
}

function crosstabOf(rows) {
  const cell = (hit, high) => rows.filter((r) => r.hit === hit && r.high === high).length;
  return {
    hitHigh: cell(true, true),
    hitLow: cell(true, false),
    missHigh: cell(false, true),
    missLow: cell(false, false),
  };
}

function printCrosstab(label, c) {
  const total = c.hitHigh + c.hitLow + c.missHigh + c.missLow;
  console.log(`  ${label}  (n = ${total})`);
  console.log('    |            | High overlap | Low overlap |');
  console.log('    |------------|--------------|-------------|');
  console.log(`    | v1.0 hit   | ${String(c.hitHigh).padStart(12)} | ${String(c.hitLow).padStart(11)} |`);
  console.log(`    | v1.0 miss  | ${String(c.missHigh).padStart(12)} | ${String(c.missLow).padStart(11)} |`);
  console.log('');
}

async function main() {
  if (!INPUT) fail(`no baseline file given.\n        ${USAGE}`);

  const absolute = resolvePath(process.cwd(), INPUT);
  let baseline;
  try {
    baseline = JSON.parse(readFileSync(absolute, 'utf8'));
  } catch (err) {
    fail(`could not read or parse ${absolute}\n        ${err?.message ?? err}`);
  }

  const records = Array.isArray(baseline.records) ? baseline.records : [];
  if (records.length === 0) fail(`${INPUT} carries no records — it is not a results file`);

  const tenantId = baseline.configStamp?.tenantId;
  if (!tenantId) {
    fail(
      `${INPUT} carries no configStamp.tenantId, so the tenant its gold chunks live in is\n` +
        '        unknown. Re-measure the baseline with a runner that stamps the tenant.',
    );
  }

  console.log('\neval:overlap');
  console.log(`  baseline   ${INPUT}`);
  console.log(`  questions  ${records.length}`);
  console.log(`  tenant     ${tenantId}  (from the baseline's own config stamp)`);
  console.log(`  truncation N = ${LEXICAL_TRUNCATION_N}, normaliser imported from lib/rag/text/lexical.ts`);

  const db = await openDatabase();
  try {
    // The gold TEXT must come from the same corpus the hit/miss outcomes were measured
    // against. Anything else silently audits one corpus with another's answers.
    const fingerprint = await corpusFingerprint(db.sql, tenantId);
    const expectedHex = baseline.corpusFingerprint?.hex ?? null;
    if (expectedHex && expectedHex !== fingerprint.hex) {
      fail(
        'CORPUS FINGERPRINT MISMATCH — nothing was audited.\n' +
          `        baseline  ${expectedHex}\n` +
          `        database  ${fingerprint.hex}\n` +
          '        The gold chunk text in the database is not the text this baseline scored.',
      );
    }
    console.log(`  corpus fp  ${fingerprint.hex.substring(0, 12)}  matches the baseline\n`);

    // One read of the whole tenant, keyed by the stable content hash. `content_hash` is
    // the only key an eval fixture may use — row uuids are re-minted on every reprocess.
    const rows = await db.sql(
      `select content_hash, content from public.chunks where tenant_id = '${tenantId}';`,
    );
    const textByHash = new Map(rows.map((r) => [r.content_hash, r.content]));

    const questions = [];
    const missingGold = [];
    for (const record of records) {
      const goldHash = record.expected_content_sha256;
      const goldText = goldHash ? textByHash.get(goldHash) : undefined;
      if (!goldText) {
        missingGold.push(record.id);
        continue;
      }

      const questionTerms = new Set(normalizeForLexical(record.question));
      const chunkTerms = new Set(normalizeForLexical(goldText));
      const intersection = [...questionTerms].filter((t) => chunkTerms.has(t)).sort();

      questions.push({
        id: record.id,
        questionType: record.questionType ?? null,
        documentTitle: record.documentTitle ?? null,
        hit: record.hit === true,
        rank: record.rank ?? null,
        // The fraction of the QUESTION's own distinctive terms that appear in the gold
        // chunk. Deliberately asymmetric: a lexical arm can only match on what the query
        // supplies, so normalising by the chunk's size would measure the wrong thing.
        overlap: questionTerms.size === 0 ? 0 : intersection.length / questionTerms.size,
        questionTerms: questionTerms.size,
        chunkTerms: chunkTerms.size,
        shared: intersection.length,
        intersection,
        // ROBUSTNESS. A zero overlap is only a statement about the LEVER if it survives
        // the two knobs that could otherwise explain it away.
        //
        //   at N in {4,5,6} — the whole declared truncation sweep (LEX-06). A shorter
        //   prefix matches MORE, never less, so a zero that holds at N=4 cannot be
        //   rescued by choosing a different N in 05-09.
        //   raw — steps 1-3 only: no stop-word removal and no truncation. If the raw
        //   figure is also zero the paraphrase is genuine; if it is not, the filtering
        //   is what removed the shared terms and a different stop list would matter.
        overlapAtN: {
          4: overlapOf(normalizeForLexical(record.question, 4), normalizeForLexical(goldText, 4)),
          5: overlapOf(normalizeForLexical(record.question, 5), normalizeForLexical(goldText, 5)),
          6: overlapOf(normalizeForLexical(record.question, 6), normalizeForLexical(goldText, 6)),
        },
        overlapRaw: overlapOf(lexicalSplit(record.question), lexicalSplit(goldText)),
      });
    }

    if (missingGold.length > 0) {
      fail(
        `${missingGold.length} gold chunk(s) are not in the corpus: ${missingGold.join(', ')}\n` +
          '        An overlap computed against a missing chunk is not a measurement.',
      );
    }

    const split = median(questions.map((q) => q.overlap));
    for (const q of questions) q.high = q.overlap >= split;

    const crosstab = crosstabOf(questions);
    const byType = {};
    for (const label of [...new Set(questions.map((q) => q.questionType ?? 'unlabelled'))].sort()) {
      byType[label] = crosstabOf(questions.filter((q) => (q.questionType ?? 'unlabelled') === label));
    }

    // --- the report --------------------------------------------------------
    console.log(`  median overlap over the ${questions.length} = ${split.toFixed(4)}  (the declared split point)`);
    console.log(`  HIGH means overlap >= the median; LOW means below it\n`);

    printCrosstab('ALL — at the DECLARED median split', crosstab);
    for (const [label, c] of Object.entries(byType)) printCrosstab(`by question_type: ${label}`, c);

    // The declared split is degenerate whenever the median is 0: every question then
    // satisfies `overlap >= median` and the LOW column is empty by arithmetic. That is
    // reported above exactly as declared and NOT quietly re-cut — but a table with an
    // empty column answers nothing, so the one non-degenerate cut the data admits is
    // printed beside it, labelled for what it is.
    let zeroSplit = null;
    if (split === 0) {
      const rows = questions.map((q) => ({ hit: q.hit, high: q.overlap > 0 }));
      zeroSplit = crosstabOf(rows);
      console.log('  ! THE DECLARED MEDIAN SPLIT IS DEGENERATE: the median overlap is 0.0000, so');
      console.log('    every question satisfies "overlap >= median" and the LOW column is empty by');
      console.log('    arithmetic, not by measurement. That IS the headline finding. The one');
      console.log('    non-degenerate cut the data admits is printed below. It was chosen AFTER');
      console.log('    seeing the data and is therefore descriptive, not a test — but it is not a');
      console.log('    tuned threshold either: it is the boundary between "a term-matching arm has');
      console.log('    something to match on" and "it has nothing".\n');
      printCrosstab('ALL — HIGH means overlap > 0 (post-hoc, disclosed)', zeroSplit);
    }

    const missOverlaps = questions.filter((q) => !q.hit).map((q) => q.overlap);
    const hitOverlaps = questions.filter((q) => q.hit).map((q) => q.overlap);
    const mean = (xs) => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);
    console.log('  mean overlap');
    console.log(`    hits   ${mean(hitOverlaps).toFixed(4)}   (n = ${hitOverlaps.length})`);
    console.log(`    misses ${mean(missOverlaps).toFixed(4)}   (n = ${missOverlaps.length})`);
    console.log(`    median of hits ${median(hitOverlaps).toFixed(4)}   median of misses ${median(missOverlaps).toFixed(4)}\n`);

    // --- the robustness block ----------------------------------------------
    // Printed before the per-question table because it decides how the table is read: a
    // zero-overlap population that dissolves at another truncation length is a knob, and
    // one that does not is a property of the questions.
    const zeroAt = (pick) => questions.filter((q) => pick(q) === 0).length;
    const misses = questions.filter((q) => !q.hit);
    console.log('  ROBUSTNESS — questions whose overlap with their own gold chunk is EXACTLY zero');
    console.log('    setting                      all 40   of the 17 misses');
    for (const n of [4, 5, 6]) {
      const all = zeroAt((q) => q.overlapAtN[n]);
      const miss = misses.filter((q) => q.overlapAtN[n] === 0).length;
      console.log(
        `    N = ${n}${n === LEXICAL_TRUNCATION_N ? ' (shipped)' : '         '}              ` +
          `${String(all).padStart(6)}   ${String(miss).padStart(16)}`,
      );
    }
    console.log(
      `    raw (no filter, no trunc.)   ${String(zeroAt((q) => q.overlapRaw)).padStart(6)}   ` +
        `${String(misses.filter((q) => q.overlapRaw === 0).length).padStart(16)}`,
    );
    console.log('');

    console.log('  per question, sorted by overlap descending');
    console.log('  id          overlap  band  hit  rank  type        |Q|  shared  document');
    console.log('  ' + '-'.repeat(92));
    const sorted = [...questions].sort((a, b) => b.overlap - a.overlap);
    for (const q of sorted) {
      console.log(
        `  ${String(q.id).padEnd(11)} ${q.overlap.toFixed(4)}  ${q.high ? 'HIGH' : 'LOW '}  ` +
          `${q.hit ? ' ✓ ' : ' ✖ '}  ${String(q.rank ?? '—').padStart(4)}  ` +
          `${String(q.questionType ?? '—').padEnd(11)} ${String(q.questionTerms).padStart(3)}  ` +
          `${String(q.shared).padStart(6)}  ${shorten(q.documentTitle ?? '—', 24)}`,
      );
    }
    console.log('');

    if (JSON_OUT) {
      const out = {
        baseline: INPUT,
        ranAt: new Date().toISOString(),
        tenantId,
        corpusFingerprint: fingerprint,
        normalizer: {
          source: 'lib/rag/text/lexical.ts',
          function: 'normalizeForLexical',
          truncationN: LEXICAL_TRUNCATION_N,
        },
        splitRule: 'HIGH when overlap >= the median overlap over all questions; declared before the run',
        medianOverlap: split,
        meanOverlapHits: mean(hitOverlaps),
        meanOverlapMisses: mean(missOverlaps),
        medianOverlapHits: median(hitOverlaps),
        medianOverlapMisses: median(missOverlaps),
        crosstab,
        crosstabByType: byType,
        // Null unless the declared split turned out degenerate; see the note printed above.
        crosstabNonZeroSplit: zeroSplit,
        zeroOverlapCounts: {
          all: Object.fromEntries([4, 5, 6].map((n) => [n, zeroAt((q) => q.overlapAtN[n])])),
          misses: Object.fromEntries(
            [4, 5, 6].map((n) => [n, misses.filter((q) => q.overlapAtN[n] === 0).length]),
          ),
          raw: { all: zeroAt((q) => q.overlapRaw), misses: misses.filter((q) => q.overlapRaw === 0).length },
        },
        questions,
      };
      writeFileSync(resolvePath(process.cwd(), JSON_OUT), `${JSON.stringify(out, null, 2)}\n`, 'utf8');
      console.log(`  wrote ${JSON_OUT}\n`);
    }

    // No verdict is rendered here. THE TOOL REPORTS; THE PLAN JUDGES — the verdict is
    // written into 05-OVERLAP-AUDIT.md by a human reading these cells, and a tool that
    // picked one of the three declared forms itself would be choosing the phase's
    // expectation on the strength of an unstated threshold.
  } finally {
    await db.close().catch(() => {});
  }
}

main().catch((err) => {
  if (err instanceof StopRun) {
    console.error(`\n  FAIL  ${err.message}\n`);
  } else {
    console.error('\n  FAIL  eval:overlap aborted');
    console.error(`        ${err?.message ?? err}\n`);
  }
  process.exitCode = 1;
});

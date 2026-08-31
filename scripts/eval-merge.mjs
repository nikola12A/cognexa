#!/usr/bin/env node
/**
 * eval:merge — concatenates two or more committed `--json` results files into ONE
 * combined baseline, and recomputes the summary from the merged records.
 *
 *   npm run eval:merge -- eval/baselines/base-p6.json eval/baselines/base-nap.json \
 *                         --json eval/baselines/base-40.json
 *
 * WHY IT IS A COMMAND AND NOT AN EDIT. The milestone's gate is scored on the combined
 * 40, and plan 05-06 forbids hand-editing a results file for the obvious reason: a
 * number nobody can re-derive is not a measurement. Everything here is reproducible
 * from two committed inputs by re-running one line.
 *
 * WHY IT IS NOT A FLAG ON THE RUNNER. `eval-retrieval.mjs` scopes its search to ONE
 * `document_title` and takes ONE corpus fingerprint. Teaching it to loop over fixtures
 * would give one results file two document scopes and one stamp, which is the shape
 * that makes a per-document subgroup split impossible to reconstruct later.
 *
 * WHAT IT REFUSES, and why each refusal exists rather than a warning:
 *   - a corpus fingerprint that differs between the inputs. The two halves would then
 *     describe two different haystacks and their sum describes neither.
 *   - a config stamp that differs in any field. Two halves measured under different
 *     retrieval settings do not add up to one measurement.
 *   - overlapping question ids. Silently deduplicating would change `n` without saying
 *     so; silently keeping both would double-count a question.
 *   - a differing headline cutoff `k` or retrieval depth `reportTopK`. Recall at two
 *     cutoffs is two statistics.
 *   - any input whose `kind` is not `recall`.
 *
 * Each record gains `documentTitle`, taken from its own source file. The runner's own
 * records cannot carry it — one file is one document — and without it a combined file
 * collapses the by-document `b`/`c` split to a single group of 40, which is how the
 * "helps parliamentary legalese, hurts tax prose" check stops covering anything without
 * erroring (recorded in deferred-items.md for 05-13, which owns the compare-tool half).
 *
 * The summary comes from `scripts/lib/summarize.mjs`, the same function the runner
 * calls, so the combined figures and the per-fixture figures are the same arithmetic.
 *
 * Forcing the process down is banned here, as in every other script in this directory:
 * errors are thrown and the runner at the bottom sets `process.exitCode`.
 *
 * `--import ./tests/ts-resolve.mjs` is REQUIRED (the npm script supplies it): the
 * summariser reads the declared cutoffs from `lib/rag/config.ts`. It opens no database
 * connection and performs no retrieval.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

import { recallSummary } from './lib/summarize.mjs';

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
const INPUTS = argv.filter((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));

const USAGE =
  'usage: npm run eval:merge -- <a.json> <b.json> [<c.json>…] --json <out.json>';

function readResults(path) {
  const absolute = resolvePath(process.cwd(), path);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(absolute, 'utf8'));
  } catch (err) {
    fail(`could not read or parse ${absolute}\n        ${err?.message ?? err}`);
  }
  if (!Array.isArray(parsed?.records) || parsed.records.length === 0) {
    fail(`${path} carries no records — it is not a results file`);
  }
  if ((parsed.summary?.kind ?? 'recall') !== 'recall') {
    fail(`${path} has kind "${parsed.summary?.kind}" — only recall files can be combined`);
  }
  return { path, ...parsed };
}

function main() {
  if (INPUTS.length < 2) fail(`give at least two results files.\n        ${USAGE}`);
  if (!JSON_OUT) fail(`--json <out.json> is required.\n        ${USAGE}`);

  const files = INPUTS.map(readResults);
  const first = files[0];

  console.log('\neval:merge');
  for (const f of files) {
    console.log(`  in         ${f.path}  (${f.records.length} records, ${f.documentTitle ?? '—'})`);
  }

  // --- the refusals ---------------------------------------------------------
  for (const f of files.slice(1)) {
    if (f.corpusFingerprint?.hex !== first.corpusFingerprint?.hex) {
      fail(
        'corpus fingerprints differ — the inputs describe two different corpora.\n' +
          `        ${first.path}  ${first.corpusFingerprint?.hex}\n` +
          `        ${f.path}  ${f.corpusFingerprint?.hex}\n` +
          '        Re-measure both halves against one corpus before combining them.',
      );
    }
    const keys = new Set([
      ...Object.keys(first.configStamp ?? {}),
      ...Object.keys(f.configStamp ?? {}),
    ]);
    const differing = [...keys].filter(
      (k) => JSON.stringify(first.configStamp?.[k]) !== JSON.stringify(f.configStamp?.[k]),
    );
    if (differing.length > 0) {
      fail(
        `config stamps differ in: ${differing.join(', ')}\n` +
          '        Two halves measured under different retrieval settings do not add up to\n' +
          '        one measurement. Re-run the odd one out.',
      );
    }
    if (f.summary?.k !== first.summary?.k) {
      fail(`headline cutoff differs: ${first.summary?.k} vs ${f.summary?.k}`);
    }
    if (f.summary?.reportTopK !== first.summary?.reportTopK) {
      fail(`retrieval depth differs: ${first.summary?.reportTopK} vs ${f.summary?.reportTopK}`);
    }
  }

  // --- the merge ------------------------------------------------------------
  const records = [];
  const seen = new Map();
  for (const f of files) {
    for (const record of f.records) {
      if (seen.has(record.id)) {
        fail(
          `question id "${record.id}" appears in both ${seen.get(record.id)} and ${f.path}. ` +
            'Deduplicating silently would change n without saying so.',
        );
      }
      seen.set(record.id, f.path);
      records.push({ ...record, documentTitle: f.documentTitle ?? f.corpus ?? null });
    }
  }

  const { summary, cutoffs, hitsAt } = recallSummary(records, {
    k: first.summary.k,
    reportTopK: first.summary.reportTopK,
    model: first.summary.model,
    dims: first.summary.dims,
  });

  const out = {
    // A combined file names its sources rather than one fixture path: the merge is what
    // produced it, and the two halves are what it is auditable against.
    fixture: null,
    sources: files.map((f) => ({
      file: f.path,
      fixture: f.fixture ?? null,
      corpus: f.corpus ?? null,
      documentTitle: f.documentTitle ?? null,
      documentId: f.documentId ?? null,
      records: f.records.length,
      recallAtK: f.summary?.recallAtK ?? null,
      ranAt: f.ranAt ?? null,
      repeat: f.repeat ?? null,
      identical: f.identical ?? null,
    })),
    corpus: files.map((f) => f.corpus ?? '—').join(' + '),
    kind: 'recall',
    questionLanguage: files.every((f) => f.questionLanguage === first.questionLanguage)
      ? first.questionLanguage
      : 'mixed',
    documentLanguage: files.every((f) => f.documentLanguage === first.documentLanguage)
      ? first.documentLanguage
      : 'mixed',
    documentTitle: null,
    documentId: null,
    ranAt: new Date().toISOString(),
    // Identical across the inputs by the refusals above, so taking the first is exact.
    corpusFingerprint: first.corpusFingerprint,
    configStamp: first.configStamp,
    // `repeat` and `identical` are properties of a RUN, and this file is not one. They
    // are carried per source instead, where they still mean what they meant.
    repeat: null,
    identical: files.every((f) => f.identical === true)
      ? true
      : files.some((f) => f.identical === false)
        ? false
        : null,
    summary,
    records,
  };

  writeFileSync(resolvePath(process.cwd(), JSON_OUT), `${JSON.stringify(out, null, 2)}\n`, 'utf8');

  const n = records.length;
  console.log(`\n  merged     ${n} records from ${files.length} files`);
  for (const cutoff of cutoffs) {
    console.log(
      `  recall@${String(cutoff).padEnd(4)}${summary.recallAt[String(cutoff)].toFixed(3)}   (${hitsAt(cutoff)}/${n})` +
        (cutoff === summary.k ? '   <- headline' : ''),
    );
  }
  console.log(`  ceiling    ${summary.rerankerCeiling.toFixed(3)}`);
  console.log(`  MRR        ${summary.mrr.toFixed(3)}   (at @${summary.reportTopK}: ${summary.mrrAt20.toFixed(3)})`);
  if (summary.subgroups) {
    console.log(
      `  subgroup   concrete  n=${summary.subgroups.concrete.n} recall@5=${summary.subgroups.concrete.recallAt5.toFixed(3)}` +
        `    conceptual  n=${summary.subgroups.conceptual.n} recall@5=${summary.subgroups.conceptual.recallAt5.toFixed(3)}`,
    );
  }
  console.log(`\n  wrote ${JSON_OUT}\n`);
}

try {
  main();
} catch (err) {
  if (err instanceof StopRun) {
    console.error(`\n  FAIL  ${err.message}\n`);
  } else {
    console.error('\n  FAIL  eval:merge aborted');
    console.error(`        ${err?.message ?? err}\n`);
  }
  process.exitCode = 1;
}

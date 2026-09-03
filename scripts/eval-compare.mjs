#!/usr/bin/env node
/**
 * eval:compare — HARN-05. A named A/B between two committed `eval:retrieval --json` files.
 *
 *   npm run eval:compare -- <before.json> <after.json> [--label-a "…"] [--label-b "…"]
 *                           [--json <out.json>] [--allow-fingerprint-mismatch]
 *
 * IT OPENS NO DATABASE CONNECTION AND PERFORMS NO RETRIEVAL. It is a pure function of
 * two files that are already in git. That is not an optimisation: a comparison tool
 * that re-measures is a tool whose output depends on when you ran it, and the entire
 * point of the committed baseline is that the "before" side can never move again.
 *
 * WHY THE NAMED LISTS ARE THE POINT (EVAL-01, and Pitfall 1).
 * `research/PITFALLS.md` § 0.4 computed that at n=40 the headline is nearly content-free:
 * `b=9, c=2` and `b=7, c=0` both print `30/40` and both read "gate: pass", and only the
 * second is distinguishable from noise. So this tool never prints a bare recall figure.
 * It prints `N/40`, the discordant counts, the exact two-sided McNemar p-value, the
 * mid-p, and a Wilson interval on each point estimate.
 *
 * And it prints the discordant questions BY NAME with their `question_type` beside them,
 * because the counts alone cannot catch the failure this phase is most exposed to:
 * hybrid retrieval re-winning the concrete questions the vector arm already won while
 * the conceptual ones — the ones an accountant actually asks — stay missed. Nine gains
 * is a good number and a bad result if all nine are concrete. A human reading nine ids
 * can see that in ten seconds; no aggregate can express it.
 *
 * IT REPORTS; IT DOES NOT JUDGE. Exit code 0 for any comparison that completed, in
 * either direction, however bad. The only non-zero exits are refusals — cases where no
 * honest comparison exists to make:
 *
 *   1. the two files describe different corpora (differing `corpusFingerprint.hex`),
 *      unless --allow-fingerprint-mismatch is passed for a deliberate re-baseline;
 *   2. a file is missing, unparseable, or carries no records;
 *   3. the two files share no question ids at all.
 *
 * Forcing the process down is banned in this file: on Node 24 / Windows an abrupt exit
 * taken while a socket is closing makes the shell see 127 rather than the code that was
 * asked for, and a refusal reporting 127 is a refusal reporting nothing. Everything
 * here sets `process.exitCode` and returns.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

// EVAL-06. `attributeArm` is the rule `/search` renders its badge with; `armAttributionOver`
// is the aggregate `eval:retrieval` puts on its own summary. Both are imported rather than
// reimplemented so the page, the run and the comparison cannot print three different answers
// to "which arm produced this hit".
import { attributeArm } from '../lib/rag/retrieve/attribution.ts';
import { armAttributionOver } from './lib/summarize.mjs';
import { mcnemarExact, wilson } from './lib/stats.mjs';

const argv = process.argv.slice(2);

function flag(name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

const positional = argv.filter((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
const [BEFORE_PATH, AFTER_PATH] = positional;
const LABEL_A = flag('--label-a') ?? 'before';
const LABEL_B = flag('--label-b') ?? 'after';
const JSON_OUT = flag('--json');
/** The explicit re-baseline escape hatch. It does NOT silence the finding: the warning
 *  is written into the report body, not only to stderr, so it survives a `>` redirect
 *  into a committed file. A warning that only exists in a terminal did not happen. */
const ALLOW_FINGERPRINT_MISMATCH = argv.includes('--allow-fingerprint-mismatch');

const USAGE =
  'usage: npm run eval:compare -- <before.json> <after.json> [--label-a "…"] [--label-b "…"]\n' +
  '                             [--json <out.json>] [--allow-fingerprint-mismatch]';

/** The cutoffs reported. @5 is the milestone gate; @10 and @20 are the tuning signal. */
const CUTOFFS = [1, 5, 10, 20];

/** Refusals throw; the caller prints and sets the exit code. See the docblock. */
class Refusal extends Error {}

function pct(v) {
  return v === null || v === undefined ? '  n/a ' : v.toFixed(3);
}

function signed(v) {
  if (v === null || v === undefined) return '   n/a';
  const s = v >= 0 ? '+' : '−';
  return `${s}${Math.abs(v).toFixed(3)}`;
}

function readResults(path, side) {
  if (!path) throw new Refusal(`no ${side} file given.\n        ${USAGE}`);
  const absolute = resolvePath(process.cwd(), path);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(absolute, 'utf8'));
  } catch (err) {
    throw new Refusal(`could not read or parse the ${side} file ${absolute}\n        ${err?.message ?? err}`);
  }
  if (!Array.isArray(parsed.records) || parsed.records.length === 0) {
    throw new Refusal(`the ${side} file ${path} carries no records — it is not an eval:retrieval --json output`);
  }
  return { path, ...parsed };
}

/**
 * How deep the run that produced this file actually searched.
 *
 * Load-bearing for honesty across the 05-03 boundary: files written before HARN-06
 * retrieved five candidates, so their records CANNOT answer "was it in the top 20".
 * Reporting recall@20 for such a file by counting ranks would quietly print recall@5
 * three more times under three different names.
 */
function depthOf(file) {
  return file.summary?.reportTopK ?? file.configStamp?.topK ?? file.summary?.k ?? null;
}

/** A hit at `cutoff`, derived from the rank alone so it is computable at any cutoff for
 *  either file. `record.hit` is deliberately NOT used: it was frozen at whichever
 *  headline cutoff that run happened to use. */
function isHit(record, cutoff) {
  return typeof record?.rank === 'number' && record.rank >= 1 && record.rank <= cutoff;
}

function recallOver(records, cutoff, depth) {
  if (records.length === 0) return null;
  if (depth !== null && cutoff > depth) return null;
  return records.filter((r) => isHit(r, cutoff)).length / records.length;
}

function mrrOver(records, cutoff) {
  if (records.length === 0) return null;
  return records.reduce((acc, r) => acc + (isHit(r, cutoff) ? 1 / r.rank : 0), 0) / records.length;
}

/** Named field-level diff of two config stamps. Only differing fields are printed —
 *  a side-by-side dump of two identical stamps is where a real difference goes to hide. */
function diffStamps(a, b) {
  const out = [];
  for (const key of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) {
    const left = JSON.stringify(a?.[key] ?? null);
    const right = JSON.stringify(b?.[key] ?? null);
    if (left !== right) out.push({ field: key, a: a?.[key] ?? null, b: b?.[key] ?? null });
  }
  return out.sort((x, y) => (x.field < y.field ? -1 : 1));
}

/** b / c split over one set of aligned records, at one cutoff. */
function discordantOver(pairsAligned, cutoff) {
  const gained = [];
  const lost = [];
  let bothHit = 0;
  let bothMiss = 0;
  for (const { id, before, after, questionType } of pairsAligned) {
    const wasHit = isHit(before, cutoff);
    const nowHit = isHit(after, cutoff);
    if (!wasHit && nowHit) gained.push({ id, questionType, beforeRank: before.rank ?? null, afterRank: after.rank });
    else if (wasHit && !nowHit) lost.push({ id, questionType, beforeRank: before.rank, afterRank: after.rank ?? null });
    else if (wasHit) bothHit += 1;
    else bothMiss += 1;
  }
  return { b: gained, c: lost, bothHit, bothMiss, unchanged: bothHit + bothMiss };
}

function groupLabel(entry) {
  return `${entry.id}${entry.questionType ? ` (${entry.questionType})` : ''}`;
}

// ----------------------------------------------------------------------- main

function main() {
  const A = readResults(BEFORE_PATH, 'before');
  const B = readResults(AFTER_PATH, 'after');

  const report = [];
  const say = (line = '') => {
    report.push(line);
    console.log(line);
  };

  // ---------------------------------------------------- 1. header
  const fingerprintA = A.corpusFingerprint?.hex ?? null;
  const fingerprintB = B.corpusFingerprint?.hex ?? null;
  const fingerprintMatch = fingerprintA !== null && fingerprintA === fingerprintB;
  const stampDiff = diffStamps(A.configStamp, B.configStamp);
  const depthA = depthOf(A);
  const depthB = depthOf(B);
  const warnings = [];

  say('');
  say('eval:compare');
  say(`  A (${LABEL_A})   ${A.path}`);
  say(`             ran ${A.ranAt ?? '—'}   corpus fp ${(fingerprintA ?? '—').slice(0, 16)}   depth ${depthA ?? '—'}`);
  say(`  B (${LABEL_B})   ${B.path}`);
  say(`             ran ${B.ranAt ?? '—'}   corpus fp ${(fingerprintB ?? '—').slice(0, 16)}   depth ${depthB ?? '—'}`);
  say('');

  if (!fingerprintMatch) {
    if (!ALLOW_FINGERPRINT_MISMATCH) {
      say('  ✖ CORPUS FINGERPRINT MISMATCH — REFUSED. Nothing was compared.');
      say(`      A ${fingerprintA ?? '(none)'}`);
      say(`      B ${fingerprintB ?? '(none)'}`);
      say('');
      say('    The two files were measured against different corpora, so a per-question');
      say('    before/after table would pair questions whose targets are not the same rows.');
      say('    Every b and every c below would be an artefact of the corpus, not of retrieval.');
      say('');
      say('    If this IS a deliberate re-baseline, pass --allow-fingerprint-mismatch and');
      say('    say so in writing next to the number.');
      throw new Refusal('corpus fingerprint mismatch');
    }
    warnings.push(
      'FINGERPRINT MISMATCH OVERRIDDEN — the two files describe DIFFERENT corpora. ' +
        'Every discordant question below may be an artefact of the corpus change rather ' +
        'than of any retrieval change. This is a re-baseline, not an A/B.',
    );
    say(`  ⚠  ${warnings[0]}`);
    say(`      A ${fingerprintA ?? '(none)'}`);
    say(`      B ${fingerprintB ?? '(none)'}`);
    say('');
  } else {
    say(`  corpus fingerprint: identical (${String(fingerprintA).slice(0, 16)}…)`);
  }

  if (stampDiff.length === 0) {
    say('  config stamp: identical in every field');
  } else {
    say('  config stamp differs:');
    for (const d of stampDiff) {
      say(`    ${d.field.padEnd(20)} A: ${JSON.stringify(d.a)}   B: ${JSON.stringify(d.b)}`);
    }
  }

  // ---------------------------------------------------- alignment
  const beforeById = new Map(A.records.map((r) => [r.id, r]));
  const afterById = new Map(B.records.map((r) => [r.id, r]));
  const shared = B.records.map((r) => r.id).filter((id) => beforeById.has(id));
  if (shared.length === 0) {
    say('');
    say('  ✖ NO SHARED QUESTION IDS — REFUSED. Nothing was compared.');
    say(`      A holds ${A.records.length} ids, B holds ${B.records.length}, intersection is empty.`);
    throw new Refusal('the two files share no question ids');
  }
  const onlyA = A.records.map((r) => r.id).filter((id) => !afterById.has(id));
  const onlyB = B.records.map((r) => r.id).filter((id) => !beforeById.has(id));
  if (onlyA.length > 0 || onlyB.length > 0) {
    const w =
      `QUESTION SETS DIFFER — comparing on the ${shared.length} shared ids only. ` +
      `A-only: ${onlyA.join(', ') || 'none'}. B-only: ${onlyB.join(', ') || 'none'}.`;
    warnings.push(w);
    say('');
    say(`  ⚠  ${w}`);
  }

  const aligned = shared.map((id) => ({
    id,
    before: beforeById.get(id),
    after: afterById.get(id),
    questionType: afterById.get(id).questionType ?? beforeById.get(id).questionType ?? null,
  }));
  const beforeRecords = aligned.map((x) => x.before);
  const afterRecords = aligned.map((x) => x.after);
  const n = aligned.length;

  /** The gate cutoff. The "after" file's own headline, so the comparison is made at the
   *  cutoff the run declared rather than at one chosen after seeing the result. */
  const K = B.summary?.k ?? 5;

  // ---------------------------------------------------- 2. aggregate
  say('');
  say(`  AGGREGATE  (n = ${n})`);
  say(`    ${'metric'.padEnd(13)}${LABEL_A.padEnd(15)}${LABEL_B.padEnd(15)}delta`);
  const aggregate = { n, k: K, cutoffs: [], mrr: null };
  for (const cutoff of CUTOFFS) {
    const before = recallOver(beforeRecords, cutoff, depthA);
    const after = recallOver(afterRecords, cutoff, depthB);
    const delta = before === null || after === null ? null : after - before;
    const beforeHits = before === null ? null : Math.round(before * n);
    const afterHits = after === null ? null : Math.round(after * n);
    aggregate.cutoffs.push({ cutoff, before, after, delta, beforeHits, afterHits, n });
    const cell = (v, hits) =>
      (v === null ? 'n/a (depth)' : `${pct(v)} (${hits}/${n})`).padEnd(15);
    say(
      `    ${`recall@${cutoff}`.padEnd(13)}${cell(before, beforeHits)}${cell(after, afterHits)}${signed(delta)}` +
        (cutoff === K ? '   <- gate cutoff' : ''),
    );
  }
  const mrrBefore = mrrOver(beforeRecords, K);
  const mrrAfter = mrrOver(afterRecords, K);
  aggregate.mrr = { before: mrrBefore, after: mrrAfter, delta: mrrAfter - mrrBefore, cutoff: K };
  say(
    `    ${`MRR@${K}`.padEnd(13)}${pct(mrrBefore).padEnd(15)}${pct(mrrAfter).padEnd(15)}${signed(mrrAfter - mrrBefore)}`,
  );

  // ---------------------------------------------------- 3. discordant
  const discordant = { k: K, ...discordantOver(aligned, K) };
  say('');
  say(`  DISCORDANT at @${K}  —  the only questions that carry information`);
  say(`    b (miss -> hit)  ${discordant.b.length}`);
  say(`      ${discordant.b.length ? discordant.b.map(groupLabel).join(', ') : '(none)'}`);
  say(`    c (hit -> miss)  ${discordant.c.length}`);
  say(`      ${discordant.c.length ? discordant.c.map(groupLabel).join(', ') : '(none)'}`);
  say(`    unchanged        ${discordant.unchanged}   (${discordant.bothHit} hit both times, ${discordant.bothMiss} missed both times)`);

  // ---------------------------------------------------- 4. inference
  const mc = mcnemarExact(discordant.b.length, discordant.c.length);
  const hitsBefore = beforeRecords.filter((r) => isHit(r, K)).length;
  const hitsAfter = afterRecords.filter((r) => isHit(r, K)).length;
  const ciBefore = wilson(hitsBefore, n);
  const ciAfter = wilson(hitsAfter, n);
  const overlap = ciAfter[0] <= ciBefore[1] && ciBefore[0] <= ciAfter[1];
  const inference = {
    b: mc.b,
    c: mc.c,
    n: mc.n,
    p: mc.p,
    pMid: mc.pMid,
    before: { hits: hitsBefore, of: n, wilson95: ciBefore },
    after: { hits: hitsAfter, of: n, wilson95: ciAfter },
    intervalsOverlap: overlap,
    overlapRange: overlap ? [Math.max(ciBefore[0], ciAfter[0]), Math.min(ciBefore[1], ciAfter[1])] : null,
  };
  say('');
  say('  INFERENCE  (paired, exact two-sided McNemar on the discordant pairs)');
  say(`    b = ${mc.b}   c = ${mc.c}   n = ${mc.n}`);
  say(`    exact p = ${mc.p.toFixed(4)}     mid-p = ${mc.pMid.toFixed(4)}`);
  say(`    ${LABEL_A}: ${hitsBefore}/${n}   Wilson 95% [${ciBefore[0].toFixed(3)}, ${ciBefore[1].toFixed(3)}]`);
  say(`    ${LABEL_B}: ${hitsAfter}/${n}   Wilson 95% [${ciAfter[0].toFixed(3)}, ${ciAfter[1].toFixed(3)}]`);
  say(
    overlap
      ? `    the two intervals OVERLAP on [${inference.overlapRange[0].toFixed(3)}, ${inference.overlapRange[1].toFixed(3)}] — read as two independent samples these results are indistinguishable; only the paired p above carries the claim`
      : '    the two intervals do NOT overlap',
  );

  // ---------------------------------------------------- 5. subgroup
  // THE DOCUMENT LABEL IS TAKEN FROM THE RECORD WHEN THE RECORD HAS ONE (05-13; the
  // remaining half of the deferred item 05-06 opened). One results file used to be one
  // fixture scoped to one document, so a file-level label was exact. The milestone gate is
  // scored on a COMBINED 40-question file spanning two documents, and on that file the
  // file-level label silently collapses the by-document split into one group of 40 — the
  // "helps parliamentary legalese, hurts tax prose" check stops covering anything, without
  // erroring. `eval:merge` already writes `documentTitle` onto every record; this is the
  // consumer half. The file-level label survives as the fallback for single-fixture files
  // and for anything written before the merge tool existed.
  const fileDocumentLabel = B.documentTitle ?? B.corpus ?? B.fixture ?? '(unnamed)';
  const documentOf = (entry) =>
    entry.after?.documentTitle ?? entry.before?.documentTitle ?? fileDocumentLabel;
  const recordLevelDocuments = aligned.every(
    (e) => (e.after?.documentTitle ?? e.before?.documentTitle) != null,
  );

  const groups = [];
  const byType = new Map();
  for (const entry of aligned) {
    const key = entry.questionType ?? '(unlabelled)';
    if (!byType.has(key)) byType.set(key, []);
    byType.get(key).push(entry);
  }
  for (const [label, entries] of byType) groups.push({ kind: 'question_type', label, entries });

  const byDocument = new Map();
  for (const entry of aligned) {
    const key = documentOf(entry);
    if (!byDocument.has(key)) byDocument.set(key, []);
    byDocument.get(key).push(entry);
  }
  for (const [label, entries] of byDocument) groups.push({ kind: 'document', label, entries });

  const subgroupRows = [];
  const regressions = [];
  for (const group of groups) {
    const d = discordantOver(group.entries, K);
    const gn = group.entries.length;
    const gBefore = group.entries.filter((x) => isHit(x.before, K)).length;
    const gAfter = group.entries.filter((x) => isHit(x.after, K)).length;
    const row = {
      kind: group.kind,
      label: group.label,
      n: gn,
      beforeHits: gBefore,
      afterHits: gAfter,
      recallBefore: gn ? gBefore / gn : null,
      recallAfter: gn ? gAfter / gn : null,
      b: d.b.map((x) => x.id),
      c: d.c.map((x) => x.id),
      // EVAL-04's non-regression clause, stated as a number so it can block: no subgroup
      // of at least 10 questions may lose more than one. At n=20 one question is 5
      // points and two is 10, and a 10-point subgroup drop is a real signal even here.
      regressed: gn >= 10 && d.c.length > 1,
    };
    if (row.regressed) regressions.push(row);
    subgroupRows.push(row);
  }

  say('');
  say(
    `  SUBGROUP   (by question_type, then by document — document label from the ` +
      `${recordLevelDocuments ? 'RECORD' : 'FILE'})`,
  );
  for (const row of subgroupRows) {
    say(
      `    ${row.kind === 'document' ? 'doc ' : 'type'} ${String(row.label).padEnd(22)} n=${String(row.n).padEnd(3)} ` +
        `${pct(row.recallBefore)} -> ${pct(row.recallAfter)}   b=${row.b.length} c=${row.c.length}` +
        (row.c.length ? `  lost: ${row.c.join(', ')}` : ''),
    );
  }
  if (regressions.length > 0) {
    say(
      `    SUBGROUP REGRESSION — ${regressions
        .map((r) => `${r.label} lost ${r.c.length} (${r.c.join(', ')})`)
        .join('; ')}`,
    );
    say('      A subgroup of >= 10 questions may lose at most one. A change that helps one');
    say('      genre and hurts another is a change that can hurt the target customer while');
    say('      the aggregate improves.');
  } else {
    say('    non-regression clause: satisfied (no subgroup of >= 10 lost more than one)');
  }

  // ---------------------------------------------------- 6. attribution (EVAL-06)
  // Computed by `armAttributionOver`, which calls `attributeArm` — the same eleven lines
  // `/search` badges each row with. The page and this number cannot disagree.
  const armAgg = armAttributionOver(afterRecords, K);
  const attribution = {
    ...armAgg,
    note: armAgg.available
      ? `${armAgg.hits} hits at @${K} attributed by attributeArm(k=${K})`
      : 'arm attribution: unavailable (this baseline predates the fused columns)',
    // Which arm produced each question this change GAINED. `b = 8, all vector-only` and
    // `b = 8, all fusion-only` are the same b and opposite findings, and only one of them
    // is evidence that fusion did something.
    gainedBy: null,
  };
  say('');
  say('  ATTRIBUTION   (of the hits, by the rule /search renders)');
  say(`    ${attribution.note}`);
  if (!attribution.available) {
    say('    Printed empty rather than omitted, because a fusion-only count of 0 with recall');
    say('    unchanged is the exact signature of a lexical index that silently matches nothing');
    say('    — and a missing block hides that. Every count here is null, never 0: null is "the');
    say('    records cannot answer", and 0 would be read as a finding.');
  } else {
    const line = (label, count, idList) =>
      say(
        `    hits attributed ${label.padEnd(14)}${String(count).padStart(3)}   ` +
          `${count ? idList.join(', ') : '(none)'}`,
      );
    line('vector-only', attribution.vectorOnly, attribution.vectorOnlyIds);
    line('lexical-only', attribution.lexicalOnly, attribution.lexicalOnlyIds);
    line('both', attribution.both, attribution.bothIds);
    line('fusion-only', attribution.fusionOnly, attribution.fusionOnlyIds);
    if (attribution.lexicalZeroRowQuestions !== null) {
      say(
        `    questions where the lexical arm returned ZERO rows at all   ` +
          `${attribution.lexicalZeroRowQuestions}/${n}`,
      );
    }

    // The one-line interpretation. `fusion-only` is the number that answers "did fusion do
    // anything, or is this the vector arm with extra steps?" — the failure ROADMAP Success
    // Criterion 2 was written to prevent.
    const recallMoved = inference.b !== inference.c || hitsAfter !== hitsBefore;
    say('');
    if (attribution.fusionOnly === 0 && !recallMoved) {
      say('    READ: fusion-only is 0 AND recall did not move. That is the exact signature of a');
      say('    lexical arm that contributes nothing to the ranking — a fused list that is the');
      say('    vector arm with extra steps. Check the lexical zero-row count above before');
      say('    concluding it is the fusion rather than the index.');
    } else if (attribution.fusionOnly === 0) {
      say('    READ: fusion-only is 0 — every hit was already inside one arm\'s own top-k, so');
      say('    fusion produced no hit by itself. Recall still moved, which means fusion changed');
      say('    the ORDER of rows the arms already had rather than adding one.');
    } else {
      say(
        `    READ: fusion-only is ${attribution.fusionOnly} — ${attribution.fusionOnly} hit(s) reached the fused top-${K} without ` +
          `either arm\n          ranking them in its own top-${K}. Those are the hits fusion itself produced.`,
      );
    }
  }

  // Gains, by the arm that supplied them — attributeArm applied per discordant question.
  if (armAgg.available && discordant.b.length > 0) {
    const gainedBy = discordant.b.map((entry) => {
      const rec = afterById.get(entry.id);
      return {
        id: entry.id,
        questionType: entry.questionType ?? null,
        arm: attributeArm(
          { lexicalRank: rec.goldLexicalRank, semanticRank: rec.goldSemanticRank },
          K,
        ),
      };
    });
    attribution.gainedBy = gainedBy;
    say('');
    say(`    gains (b) by arm:  ${gainedBy.map((g) => `${g.id}=${g.arm}`).join(', ')}`);
  }

  // ---------------------------------------------------- 7. hub
  const hubA = A.summary?.hubHistogram ?? [];
  const hubB = B.summary?.hubHistogram ?? [];
  const hubKeys = new Set([...hubA, ...hubB].map((h) => h.contentSha256));
  const hubDelta = [...hubKeys].map((hash) => {
    const a = hubA.find((h) => h.contentSha256 === hash) ?? null;
    const b = hubB.find((h) => h.contentSha256 === hash) ?? null;
    return {
      contentSha256: hash,
      documentTitle: (b ?? a).documentTitle ?? null,
      chunkIndex: (b ?? a).chunkIndex ?? null,
      before: a?.count ?? 0,
      after: b?.count ?? 0,
      delta: (b?.count ?? 0) - (a?.count ?? 0),
    };
  }).sort((x, y) => y.after - x.after || y.before - x.before);
  say('');
  say(`  HUB CHUNKS  (top-${K} slots; ${LABEL_A} -> ${LABEL_B})`);
  if (hubDelta.length === 0) {
    say('    (neither file carries a hub histogram — it was added in 05-03)');
  } else {
    for (const h of hubDelta) {
      const idx = h.chunkIndex === null ? '—' : `#${h.chunkIndex}`;
      say(
        `    ${String(h.documentTitle ?? '—').padEnd(24)} ${String(idx).padEnd(5)} ` +
          `x${h.before} -> x${h.after}   ${h.delta > 0 ? '+' : ''}${h.delta}`,
      );
    }
  }
  say('');

  // EVAL-04, addressable rather than only enumerable. `rows` is the ordered table a human
  // reads; these are the keys a script asserts on — `subgroup.conceptual.c` is the list the
  // non-regression clause turns on, and finding it by scanning an array for a label is how a
  // renamed label silently stops being checked. A label with no questions is OMITTED, never
  // bucketed (05-SEARCH-SPACE § 6).
  const byQuestionTypeKeyed = Object.fromEntries(
    subgroupRows.filter((r) => r.kind === 'question_type').map((r) => [r.label, r]),
  );
  const byDocumentKeyed = Object.fromEntries(
    subgroupRows.filter((r) => r.kind === 'document').map((r) => [r.label, r]),
  );

  const out = {
    header: {
      a: { label: LABEL_A, file: A.path, ranAt: A.ranAt ?? null, corpusFingerprint: fingerprintA, depth: depthA, configStamp: A.configStamp ?? null },
      b: { label: LABEL_B, file: B.path, ranAt: B.ranAt ?? null, corpusFingerprint: fingerprintB, depth: depthB, configStamp: B.configStamp ?? null },
      fingerprintMatch,
      fingerprintMismatchOverridden: !fingerprintMatch && ALLOW_FINGERPRINT_MISMATCH,
      configStampDiff: stampDiff,
      sharedQuestionIds: shared.length,
      onlyInA: onlyA,
      onlyInB: onlyB,
      warnings,
    },
    aggregate,
    discordant,
    inference,
    subgroup: {
      rows: subgroupRows,
      byQuestionType: byQuestionTypeKeyed,
      byDocument: byDocumentKeyed,
      documentLabelSource: recordLevelDocuments ? 'record' : 'file',
      regressions: regressions.map((r) => r.label),
      regressionFlagged: regressions.length > 0,
      // The two declared question_type subgroups, hoisted so `subgroup.conceptual` is a
      // direct read. Present only when the label has questions.
      ...byQuestionTypeKeyed,
    },
    attribution,
    hub: { before: hubA, after: hubB, delta: hubDelta },
  };

  if (JSON_OUT) {
    writeFileSync(resolvePath(process.cwd(), JSON_OUT), `${JSON.stringify(out, null, 2)}\n`, 'utf8');
    console.log(`  wrote ${JSON_OUT}\n`);
  }

  // No verdict, and no non-zero exit for a bad result. The plan that owns the gate reads
  // these numbers and decides; this tool's only job is to make deciding wrongly hard.
}

try {
  main();
} catch (err) {
  if (err instanceof Refusal) {
    console.error(`\n  REFUSED  ${err.message}\n`);
  } else {
    console.error('\n  FAIL  eval:compare aborted');
    console.error(`        ${err?.stack ?? err?.message ?? err}`);
  }
  process.exitCode = 1;
}

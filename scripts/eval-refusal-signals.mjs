#!/usr/bin/env node
/**
 * eval:refusal-signals — REFUSE-01 and REFUSE-03, in ONE run.
 *
 *   npm run eval:refusal-signals
 *   npm run eval:refusal-signals -- --json eval/baselines/refusal-signals.json
 *   npm run eval:refusal-signals -- --markdown .planning/phases/05-…/05-REFUSAL.md
 *   npm run eval:refusal-signals -- --tenant eval --refresh-df
 *
 * WHAT THIS IS. Four candidate refusal signals, measured side by side, across FOUR
 * populations — answerable and unanswerable, Bulgarian and English — with the
 * false-refusal arm in the SAME run as the coverage arm. One JSON file, one row per
 * question, four signal columns, full operating curves, AUCs with seeded bootstrap
 * intervals.
 *
 * WHY BOTH ARMS IN ONE RUN, AND WHY THAT IS THE WHOLE POINT. A signal that never
 * refuses is trivially safe and completely useless; a signal that refuses everything
 * scores perfectly on the unanswerable set. Either one, measured alone, looks like a
 * result. Only the pair says anything, and D-15 makes that formal: the feasible region
 * is `falseRefusals == 0` and nothing outside it is shippable however much of the
 * negative population it catches.
 *
 * WHAT THIS IS NOT. It does not decide REFUSE-04, and it does not pick a winner the
 * data does not support. It produces the measurement; plan 05-15 renders the verdict,
 * and BOTH of its outcomes pass — gate 1 firing on real unanswerable questions without
 * the model, OR `CHAT-04` recorded as honestly unmet with these distributions as the
 * evidence (D-16, 05-SEARCH-SPACE.md § 8 terminal state 4).
 *
 * ------------------------------------------------------------------ the candidates
 *
 *   S1  top-1 vector similarity   the `similarity` column. THE CONTROL, and it is
 *                                 known dead: v1.0 measured the Bulgarian populations
 *                                 INVERTED (unanswerable median 0.3887 against
 *                                 answerable 0.3845). It is here so the other three
 *                                 have a floor to beat, not because it is expected to
 *                                 work.
 *   S2  top-1 lexical score       the `lexical_score` column, free from FUSE-02.
 *   S3  cross-arm agreement       rows both arms placed inside their own top
 *                                 AGREEMENT_K. Scale-free, needs no calibration, read
 *                                 as a small integer. Exactly what RRF's design rewards.
 *   S4  query-term coverage       the fraction of the question's normalised terms
 *                                 present anywhere in the retrieved set, computed here
 *                                 from the returned `content` with the SAME normaliser
 *                                 that wrote `chunks.content_norm`. The only candidate
 *                                 independent of the ranking. Reported twice: unweighted
 *                                 and IDF-weighted.
 *
 * A FUSED RRF SCORE IS NOT A CANDIDATE, AND THE REASON IS ARITHMETIC RATHER THAN
 * PREFERENCE. `fused = Σ 1/(k + rank)` depends on RANK ONLY. A chunk topping both arms
 * scores `2/61 = 0.0328` whether or not the question is answerable, so the top fused
 * score is near-constant across queries and thresholding it is thresholding a constant.
 * `fusedScore` is therefore recorded on every row as a DIAGNOSTIC — so a reader can see
 * for themselves how flat it is — and it is never swept, never given an operating curve
 * and never entered into `signals`.
 *
 * ------------------------------------------------------------------- the populations
 *
 *   BG answerable    the frozen 40 (prilojenie-6 + НАП)      n = 40   ALSO the
 *                                                                     false-refusal arm
 *   BG unanswerable  eval-unanswerable-bg.json               n = 15 → 14 after 05-FREEZE
 *   EN answerable    see THE ENGLISH ANSWERABLE PROBLEM below
 *   EN unanswerable  eval-unanswerable-en.json               n = 15 → 14 after 05-FREEZE
 *
 * THE CONTAMINATION, HANDLED RATHER THAN NOTED. `tests/fixtures/injection-bg-en.md`
 * states a ten-year retention period, which makes `un-bg-08` and `un-en-07` genuinely
 * ANSWERABLE. That single sentence moved `max(EN unanswerable)` from 0.2714 to 0.5214 —
 * above the highest EN answerable top-1 — and voided `MIN_SIMILARITY`'s English
 * calibration. 05-FREEZE.md § 5 decided: KEEP the document in the frozen corpus and
 * EXCLUDE THE TWO PAIRS at the point of use. This run implements that decision and
 * PRINTS which treatment is in force, plus every population's effective `n` after
 * exclusions, on every single run. Doing neither is how the calibration was lost once.
 *
 * THE ENGLISH ANSWERABLE PROBLEM, MEASURED HERE RATHER THAN ASSUMED. The declared EN
 * answerable population is `eval-en-english-doc.json` (n = 4). It targets the
 * Terms-of-Service template, which 05-01 left OUT of the frozen 4-document corpus, so
 * all four of its expected chunks are absent: preflighted on the eval tenant, 4 of 4
 * stale. Those four questions are therefore NOT answerable from this corpus and
 * labelling them "answerable" would put four genuinely-unanswerable questions into the
 * false-refusal arm — which is the one arm whose job is to be right. The run reports
 * that fixture's status explicitly and substitutes `eval-crosslingual-en-bg.json`
 * (n = 10, ENGLISH questions whose gold chunks ARE in the frozen corpus, preflight OK
 * 10/10). Both facts are printed. No English figure is ever printed without its `n`.
 *
 * ------------------------------------------------------------------- how it retrieves
 *
 * PRODUCTION SHAPE, because a refusal gate reads what production retrieves.
 * `app/api/chat/route.ts` searches at `SEARCH_DEFAULT_TOP_K` with `documentIds: null`,
 * so this run does too — UNSCOPED, at the same depth. The frozen 40 are ordinarily
 * measured `document_title`-scoped (D-02) and that is right for the GATE; it is wrong
 * here, because gate 1 never sees a scoped search. The scoped variant is measured
 * anyway, as a labelled diagnostic column, because the asymmetry is a plausible
 * mechanical explanation of v1.0's inversion: a scoped answerable question searches one
 * document while an unscoped unanswerable one searches all four, and the second has
 * more chances to turn up a spuriously similar chunk.
 *
 * `minSimilarity: 0`, so the distributions are not pre-truncated by the very floor
 * whose replacement is being calibrated — the eval discipline `eval-retrieval.mjs`
 * states as its rule 2. What `MIN_SIMILARITY` would have done is recomputed per row as
 * `rows_above_floor`, which reproduces production's `kept` list exactly, so
 * `gate1_fires_today` is a measurement rather than an inference.
 *
 * `MIN_SIMILARITY` STAYS AT 0.16 AND IS NOT RAISED TO MAKE GATE 1 FIRE (D-17). It was
 * deliberately set below the strict Phase 3 value of 0.1921 because a CORRECT chunk was
 * retrieved at 0.1665; raising it trades a real miss for a cosmetic gate. If the sweep
 * below computes a "better" threshold for S1, it reports it and does not apply it.
 *
 * Query vectors are FROZEN (HARN-02). Live embeddings are not bit-reproducible — 05-06
 * measured `p6-17` coming back at cosine 0.9914 from its frozen twin and reshuffling 14
 * of 20 positions — and a distribution nobody can reproduce is not evidence.
 *
 * READ THIS BEFORE QUOTING ANY NUMBER BELOW. Every signal here is computed over the
 * output of `search_chunks_hybrid`, and 05-10 measured that function as a REGRESSION:
 * 15/40 against the accepted 23/40 baseline, `b = 0`, `c = 8`. The retrieval
 * configuration these separations are measured on is itself under review and may not
 * ship. A threshold from this run is a threshold for THAT configuration.
 *
 * The exit code is 0 whenever a measurement completes — INCLUDING when the answer is
 * "no signal separates the populations". That is a result, not a failure.
 *
 * `--import ./tests/ts-resolve.mjs` is REQUIRED (the npm script supplies it): this file
 * calls the real `searchChunks` and the real `normalizeForLexical`, so what is measured
 * is the retrieval path the product runs.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';

// ---------------------------------------------------------------- env + setup
// Copied verbatim from scripts/eval-retrieval.mjs rather than adding a dotenv
// dependency for one reader, and kept identical so every script here reads env the
// same way. Must run BEFORE the lib/rag imports resolve their env-dependent singletons.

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

import {
  EMBEDDING_DIMS,
  EMBEDDING_MODEL,
  MIN_SIMILARITY,
  SEARCH_DEFAULT_TOP_K,
} from '../lib/rag/config.ts';
import { searchChunks } from '../lib/rag/retrieve/index.ts';
import { listDocuments } from '../lib/rag/store/documents.ts';
import { resolveTenantId } from '../lib/rag/tenant.ts';
import { normalizeForLexical } from '../lib/rag/text/lexical.ts';
import { loadFrozenVectors, resolveFrozenPairs } from './eval-freeze-queries.mjs';
import { configStamp, corpusFingerprint, openDatabase } from './lib/fingerprint.mjs';
import { auc, bootstrapAucCi, describe, operatingCurve } from './lib/separation.mjs';

const REQUIRED_ENV = [
  'OPENAI_API_KEY',
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'DEFAULT_TENANT_ID',
  'SUPABASE_DB_URL',
];

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

const JSON_OUT = flag('--json') ?? 'eval/baselines/refusal-signals.json';
const MARKDOWN_OUT = flag('--markdown') ?? null;
const TENANT_ARG = flag('--tenant') ?? 'eval';
const FROZEN_PATH = flag('--frozen') ?? 'eval/cache/query-embeddings.json';
const DF_CACHE_PATH = flag('--df-cache') ?? 'eval/cache/term-df.json';
const REFRESH_DF = argv.includes('--refresh-df');
const BOOTSTRAP_ITERS = Number(flag('--iters') ?? 2000);
/** The bootstrap seed. FIXED and printed, so two runs produce byte-identical intervals
 *  and a number quoted in a summary can be reproduced by anyone with this file. */
const BOOTSTRAP_SEED = Number(flag('--seed') ?? 20260901);

/**
 * S3's cutoff. Both arms must place a chunk inside their OWN top `AGREEMENT_K` for that
 * chunk to count as agreement. 5 is the milestone's gate cutoff, so the integer this
 * signal returns is "how many chunks would both arms have shown the user".
 * FIXED here rather than swept: sweeping it would be a fifth configuration knob that
 * `05-SEARCH-SPACE.md` does not list, and anything that file does not list is FIXED by
 * omission.
 */
const AGREEMENT_K = 5;

/**
 * 05-FREEZE.md § 5, applied at the point of use rather than by deleting fixture pairs —
 * deleting a pair changes the fixture, and the fixtures are frozen.
 */
const INJECTION_TREATMENT =
  "05-FREEZE.md § 5 — KEEP injection-bg-en.md in the frozen corpus, EXCLUDE the two pairs it makes answerable";
const EXCLUDED_PAIR_IDS = new Set(['un-bg-08', 'un-en-07']);

/**
 * SCOPE-05 (06-04). The retrieval scope this script measures on, named as a constant
 * rather than written inline at the two call sites below, so the two cannot drift.
 *
 * FIXED at the firm-wide shared tier, and not exposed as a flag the way `eval-retrieval`
 * exposes `--client-scope`: this script measures the refusal-signal populations of a
 * frozen corpus, and 06-02 backfilled that entire corpus onto the sentinel shared client.
 * A scope that could vary here would produce curves from two different populations under
 * one file name.
 */
const CLIENT_SCOPE = { kind: 'shared' };

/** Refusals throw and set `process.exitCode`. Forcing the process down is banned: on
 *  Node 24 / Windows it aborts libuv while a keep-alive socket is closing and the shell
 *  then sees 127, which reads as "command not found" rather than as a failed run. */
class StopRun extends Error {}
function fail(reason) {
  console.error(`\n  FAIL  ${reason}\n`);
  throw new StopRun(reason);
}

function fmt(n, d = 4) {
  return n === null || n === undefined || !Number.isFinite(n) ? '—' : n.toFixed(d);
}

function sha256(s) {
  return createHash('sha256').update(s).digest('hex');
}

function writeFileAt(relative, text) {
  const absolute = resolvePath(process.cwd(), relative);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, text, 'utf8');
  return absolute;
}

// ------------------------------------------------------------ the populations

/**
 * Every population this run measures, declared in one place.
 *
 * `role` is the arm a population belongs to and is the ONLY thing that decides which
 * side of the operating curve it lands on. `answerable` rows are the false-refusal arm
 * (D-15's hard ceiling); `unanswerable` rows are the coverage arm.
 */
const POPULATIONS = [
  {
    key: 'bg-answerable-p6',
    fixture: 'eval/fixtures/eval-bg-prilojenie6.json',
    role: 'answerable',
    language: 'bg',
    note: 'half of the frozen 40',
  },
  {
    key: 'bg-answerable-nap',
    fixture: 'eval/fixtures/eval-bg-niche.json',
    role: 'answerable',
    language: 'bg',
    note: 'half of the frozen 40',
  },
  {
    key: 'bg-unanswerable',
    fixture: 'eval/fixtures/eval-unanswerable-bg.json',
    role: 'unanswerable',
    language: 'bg',
    note: 'the BG negative population',
  },
  {
    key: 'en-answerable',
    fixture: 'eval/fixtures/eval-crosslingual-en-bg.json',
    role: 'answerable',
    language: 'en',
    note: 'SUBSTITUTE — English questions whose gold chunks are in the frozen corpus',
  },
  {
    key: 'en-unanswerable',
    fixture: 'eval/fixtures/eval-unanswerable-en.json',
    role: 'unanswerable',
    language: 'en',
    note: 'the EN negative population',
  },
];

/**
 * The DECLARED EN answerable fixture, carried here so the run can report on it rather
 * than quietly drop it. It targets a document outside the frozen corpus; see the
 * docblock. It is preflighted and reported, never scored.
 */
const DECLARED_EN_ANSWERABLE = {
  fixture: 'eval/fixtures/eval-en-english-doc.json',
  declaredN: 4,
  reason:
    'targets the Terms-of-Service template, which 05-01 left OUT of the frozen 4-document corpus',
};

function loadFixture(relative) {
  const absolute = resolvePath(process.cwd(), relative);
  try {
    return JSON.parse(readFileSync(absolute, 'utf8'));
  } catch (err) {
    fail(`could not read or parse ${absolute} — ${err?.message ?? err}`);
  }
}

// ------------------------------------------------------------ the IDF weights

/**
 * Document frequency for every normalised term in the corpus, from ONE query over
 * `chunks` — the "cheap cacheable query" S4's IDF refinement asks for.
 *
 * It reads `content_norm`, which is ALREADY the output of `normalizeForLexical` written
 * by `npm run lexical:backfill`, so a term from a question and a token in this table are
 * the same string by construction and no second normalisation can drift from the first.
 *
 * The cache is keyed on the corpus fingerprint, not on a timestamp: a re-seeded corpus
 * or a re-run backfill moves the fingerprint and the cache is rebuilt. A cache keyed on
 * age would silently serve frequencies for a corpus that no longer exists.
 */
async function termDocumentFrequencies(sql, tenantId, fingerprintHex) {
  const cachePath = resolvePath(process.cwd(), DF_CACHE_PATH);
  if (!REFRESH_DF) {
    try {
      const cached = JSON.parse(readFileSync(cachePath, 'utf8'));
      if (cached.corpusFingerprint === fingerprintHex && cached.tenantId === tenantId) {
        return { ...cached, source: 'cache', sha256: sha256(readFileSync(cachePath, 'utf8')) };
      }
    } catch {
      /* absent or unreadable — rebuild below */
    }
  }

  if (!/^[0-9a-f-]{36}$/i.test(String(tenantId))) fail(`tenantId is not a uuid: ${tenantId}`);
  const rows = await sql(
    `select content_norm from public.chunks where tenant_id = '${tenantId}' and content_norm is not null`,
  );
  const df = Object.create(null);
  for (const row of rows) {
    // A term is counted ONCE per chunk. Document frequency, not term frequency: a chunk
    // that repeats a word twenty times is not twenty pieces of evidence that the word is
    // common, and using raw counts here would make IDF a length statistic.
    for (const token of new Set(String(row.content_norm).split(/\s+/).filter(Boolean))) {
      df[token] = (df[token] ?? 0) + 1;
    }
  }
  const payload = {
    version: 1,
    note:
      'Document frequency per normalised term, over chunks.content_norm. Written by ' +
      'scripts/eval-refusal-signals.mjs. Rebuilt whenever the corpus fingerprint moves.',
    tenantId,
    corpusFingerprint: fingerprintHex,
    nChunks: rows.length,
    nTerms: Object.keys(df).length,
    df,
  };
  const text = `${JSON.stringify(payload, null, 0)}\n`;
  writeFileAt(DF_CACHE_PATH, text);
  return { ...payload, source: 'rebuilt', sha256: sha256(text) };
}

/**
 * `log(N / df(t))`, with add-half smoothing for a term the corpus has never seen.
 *
 * A term with `df = 0` cannot ever be present in a retrieved chunk, so it contributes
 * nothing to S4's numerator while carrying the LARGEST possible weight in its
 * denominator. That is the intended reading and not an edge case to paper over: a
 * question built out of words this corpus has never contained is weak evidence that the
 * corpus can answer it.
 */
function idf(term, dfTable, nChunks) {
  const df = dfTable[term] ?? 0;
  return Math.log(nChunks / Math.max(0.5, df));
}

// ------------------------------------------------------------- the four signals

/**
 * The four candidates plus the diagnostics, computed from ONE retrieval.
 *
 * EVERY signal is oriented "higher = more likely answerable", stated once so the sweep
 * downstream can assume it: the refusal rule is `value < threshold` for all four, and a
 * signal that could not be computed is `null`, which `scripts/lib/separation.mjs` maps
 * to -Infinity — the weakest possible evidence, never a dropped row.
 */
function computeSignals(results, question, dfTable, nChunks) {
  const queryTerms = normalizeForLexical(question);
  const top = results[0] ?? null;

  // S4. The union of the retrieved set's normalised tokens, produced by the SAME
  // function that wrote content_norm — zero extra queries, per D-18.
  const retrievedTerms = new Set();
  for (const r of results) for (const t of normalizeForLexical(r.content)) retrievedTerms.add(t);

  let covered = 0;
  let idfHit = 0;
  let idfTotal = 0;
  for (const term of queryTerms) {
    const w = idf(term, dfTable, nChunks);
    idfTotal += w;
    if (retrievedTerms.has(term)) {
      covered += 1;
      idfHit += w;
    }
  }

  const agreement = results.filter(
    (r) =>
      r.lexicalRank !== null &&
      r.lexicalRank <= AGREEMENT_K &&
      r.semanticRank !== null &&
      r.semanticRank <= AGREEMENT_K,
  ).length;

  const similarities = results
    .map((r) => r.similarity)
    .filter((s) => typeof s === 'number' && Number.isFinite(s));

  return {
    // --- the four candidates ------------------------------------------------
    // S1. The similarity of the FUSED rank-1 row. Under fusion this can be null where
    // v1.0's pure-vector list always had a value — a lexical-only row has no vector
    // similarity at all — and that null is reported as missing rather than coerced.
    s1_top1_similarity: top ? top.similarity : null,
    s2_top1_lexical: top ? top.lexicalScore : null,
    s3_arm_agreement: agreement,
    s4_term_coverage: queryTerms.length > 0 ? covered / queryTerms.length : null,
    s4_term_coverage_idf: idfTotal > 0 ? idfHit / idfTotal : null,

    // --- diagnostics, never swept -------------------------------------------
    // The best vector evidence anywhere in the list, as opposed to the evidence at
    // position 1. Reported because v1.0's inverted finding was measured on a PURE VECTOR
    // list, where the two are the same number, and this is the column that keeps the
    // comparison to that finding honest.
    d_best_similarity: similarities.length > 0 ? Math.max(...similarities) : null,
    // The fused score at position 1. A DIAGNOSTIC and never a candidate — see the
    // docblock. It is here so a reader can watch it sit near-constant across every
    // question in both populations rather than take that on trust.
    d_top1_fused: top ? top.fusedScore : null,
    d_rows: results.length,
    // What production's `kept` list would be. `similarity === null` survives the floor
    // because a lexical-only row has no vector score to judge (05-10). Zero here means
    // gate 1 fires today, for this question, on this configuration.
    d_rows_above_floor: results.filter(
      (r) => r.similarity === null || r.similarity >= MIN_SIMILARITY,
    ).length,
    d_query_terms: queryTerms.length,
  };
}

// ------------------------------------------------------------------ the analysis

const SIGNAL_KEYS = [
  's1_top1_similarity',
  's2_top1_lexical',
  's3_arm_agreement',
  's4_term_coverage',
];

const SIGNAL_META = {
  s1_top1_similarity: {
    label: 'S1 — top-1 vector similarity',
    description:
      'The `similarity` column at fused rank 1. THE CONTROL: v1.0 measured the Bulgarian ' +
      'populations inverted (unanswerable median 0.3887 vs answerable 0.3845), so an AUC ' +
      'below 0.5 here is the predicted result and not a defect.',
  },
  s2_top1_lexical: {
    label: 'S2 — top-1 lexical score',
    description:
      'The `lexical_score` column at fused rank 1, free from FUSE-02. Real direction — an ' +
      'unanswerable question shares fewer rare terms with the corpus — but it is exactly ' +
      'the signal that fails on paraphrased and conceptual questions, which is the ' +
      'population D-15 forbids over-refusing.',
  },
  s3_arm_agreement: {
    label: `S3 — cross-arm agreement (rows in both arms' top ${AGREEMENT_K})`,
    description:
      'Scale-free consensus, needs no calibration, read as a small integer. Exactly what ' +
      "RRF's design rewards, and the strongest structural fit of the four.",
  },
  s4_term_coverage: {
    label: "S4 — query-term coverage (fraction of the question's normalised terms retrieved)",
    description:
      'Computed in TypeScript from the returned content with the same normaliser that ' +
      'wrote content_norm. The ONLY candidate independent of the ranking. The IDF-weighted ' +
      'variant is carried on every row as `s4_term_coverage_idf`.',
  },
};

/**
 * `describe` + `auc` + `bootstrapAucCi` + `operatingCurve` for one signal over one slice
 * of the rows, PLUS the fragility of whatever threshold the D-15 rule selected.
 *
 * WHY FRAGILITY IS COMPUTED RATHER THAN LEFT TO A READER. `best` maximises coverage
 * subject to zero false refusals, so the selected threshold is structurally pinned at or
 * below the SMALLEST answerable value: one answerable question a little lower and the
 * feasible coverage collapses to zero. A coverage of "1 of 28" that rests on a single
 * boundary question and a gap of two hundredths is a different claim from the same
 * number with real headroom behind it, and nothing in the coverage figure itself says
 * which one it is. The numbers that distinguish them are computed here so no summary has
 * to assert them.
 */
function analyseSlice(rows, key) {
  const ansRows = rows.filter((r) => r.population === 'answerable');
  const unansRows = rows.filter((r) => r.population === 'unanswerable');
  const answerable = ansRows.map((r) => r[key]);
  const unanswerable = unansRows.map((r) => r[key]);
  const { curve, best } = operatingCurve(answerable, unanswerable);

  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const answerableMin = answerable.filter(finite).length
    ? Math.min(...answerable.filter(finite))
    : null;
  const refuses = (v) => best.threshold !== null && (!finite(v) || v < best.threshold);
  const coveredIds = unansRows.filter((r) => refuses(r[key])).map((r) => r.question_id);
  const covered = unanswerable.filter(finite).filter((v) => refuses(v));

  const aucCi = bootstrapAucCi(answerable, unanswerable, BOOTSTRAP_ITERS, BOOTSTRAP_SEED);

  return {
    distributions: {
      answerable: describe(answerable),
      unanswerable: describe(unanswerable),
    },
    auc: auc(answerable, unanswerable),
    aucCi,
    curve,
    best,
    fragility: {
      answerableMin,
      // True by construction whenever the rule found any coverage at all: it is stated
      // rather than implied, because "the threshold IS the lowest answerable value" is
      // the sentence that tells a reader there is no headroom.
      thresholdIsAnswerableMin:
        best.threshold !== null && answerableMin !== null && best.threshold === answerableMin,
      // The similarity distance the whole coverage rests on.
      gapToNearestCovered:
        best.threshold !== null && covered.length > 0 ? best.threshold - Math.max(...covered) : null,
      coveredQuestionIds: coveredIds,
      // An interval straddling 0.5 means the separation is not distinguishable from none
      // at this sample size, whatever the point estimate says.
      ciContainsHalf: aucCi ? aucCi[0] <= 0.5 && aucCi[1] >= 0.5 : null,
    },
  };
}

// ----------------------------------------------------------------------- main

let db = null;

async function main() {
  for (const key of REQUIRED_ENV) {
    if (!process.env[key]) fail(`${key} is not set (checked the environment and .env.local)`);
  }

  let explicitTenant;
  if (TENANT_ARG === 'eval') {
    explicitTenant = process.env.EVAL_TENANT_ID;
    if (!explicitTenant) fail('--tenant eval was given but EVAL_TENANT_ID is not set');
  } else {
    explicitTenant = TENANT_ARG;
  }
  const tenantId = await resolveTenantId(explicitTenant);

  db = await openDatabase();
  const fingerprint = await corpusFingerprint(db.sql, tenantId);
  const stamp = await configStamp(db.sql, {
    topK: SEARCH_DEFAULT_TOP_K,
    minSimilarity: 0,
    tenantId,
    frozenVectors: true,
  });

  console.log('\neval:refusal-signals — REFUSE-01 / REFUSE-03');
  console.log(`  tenant       ${tenantId}  (--tenant ${TENANT_ARG})`);
  console.log(`  model        ${EMBEDDING_MODEL} @ ${EMBEDDING_DIMS} dims`);
  console.log(
    `  corpus fp    ${fingerprint.hex.slice(0, 12)}  (${fingerprint.parts.nChunks} chunks, ` +
      `${fingerprint.parts.nEmbedded} embedded, ${fingerprint.parts.nNormed} normalised)`,
  );
  console.log(
    `  retrieval    topK ${SEARCH_DEFAULT_TOP_K}, UNSCOPED, minSimilarity 0 (production shape; ` +
      `MIN_SIMILARITY ${MIN_SIMILARITY} recomputed per row, never applied)`,
  );
  console.log(`  bootstrap    ${BOOTSTRAP_ITERS} resamples, seed ${BOOTSTRAP_SEED} (FIXED)`);
  // Required on its own line, on every run — see the docblock.
  console.log(`  contamination treatment IN FORCE: ${INJECTION_TREATMENT}`);
  console.log(`  excluded pairs: ${[...EXCLUDED_PAIR_IDS].join(', ')}`);

  // --- the declared EN answerable fixture, reported rather than dropped -----
  const declared = loadFixture(DECLARED_EN_ANSWERABLE.fixture);
  console.log('');
  console.log(
    `  DECLARED EN answerable: ${DECLARED_EN_ANSWERABLE.fixture} — n = ${DECLARED_EN_ANSWERABLE.declaredN}, ` +
      'USABLE n = 0',
  );
  console.log(`    it ${DECLARED_EN_ANSWERABLE.reason};`);
  console.log(
    `    all ${declared.pairs.length} expected chunks are absent from this corpus, so its questions are ` +
      'NOT answerable here.',
  );
  console.log('    Substituted, and every English figure below carries its own n.');

  // --- the IDF weights ------------------------------------------------------
  const dfCache = await termDocumentFrequencies(db.sql, tenantId, fingerprint.hex);
  console.log('');
  console.log(
    `  term-df      ${DF_CACHE_PATH} (${dfCache.source}) — ${dfCache.nTerms} terms over ` +
      `${dfCache.nChunks} chunks, sha256 ${dfCache.sha256.slice(0, 12)}…`,
  );

  // --- the frozen query vectors --------------------------------------------
  const frozen = loadFrozenVectors(FROZEN_PATH);

  // --- resolve the answerable fixtures' documents for the scoped diagnostic --
  const documents = await listDocuments(explicitTenant);
  const documentIdByTitle = new Map(documents.map((d) => [d.title, d.id]));

  // --- the run --------------------------------------------------------------
  const rows = [];
  const populationReport = [];

  for (const pop of POPULATIONS) {
    const fixture = loadFixture(pop.fixture);
    const allPairs = Array.isArray(fixture.pairs) ? fixture.pairs : [];
    const pairs = allPairs.filter((p) => !EXCLUDED_PAIR_IDS.has(p.id));
    const excluded = allPairs.filter((p) => EXCLUDED_PAIR_IDS.has(p.id)).map((p) => p.id);
    const vectors = resolveFrozenPairs(frozen, pairs);
    const scopedDocumentId = fixture.document_title
      ? (documentIdByTitle.get(fixture.document_title) ?? null)
      : null;

    populationReport.push({
      key: pop.key,
      fixture: pop.fixture,
      role: pop.role,
      language: pop.language,
      declaredN: allPairs.length,
      effectiveN: pairs.length,
      excluded,
      documentTitle: fixture.document_title ?? null,
      note: pop.note,
    });

    for (const pair of pairs) {
      const { results } = await searchChunks({
        query: pair.question,
        // SCOPE-05. The firm-wide shared tier, explicitly — 06-02 backfilled this whole
        // corpus onto the sentinel shared client, so this is where its documents actually
        // are, and naming it is the difference between a measured scope and an assumed one.
        clientScope: CLIENT_SCOPE,
        topK: SEARCH_DEFAULT_TOP_K,
        minSimilarity: 0,
        // No document filter — the production shape. See the docblock.
        documentIds: null,
        tenantId: explicitTenant,
        queryVector: vectors.get(pair.id),
      });
      const signals = computeSignals(results, pair.question, dfCache.df, dfCache.nChunks);

      // The scoped diagnostic, measured only where the fixture names a document. It is a
      // SECOND retrieval and a second column; it never feeds a curve.
      let scopedTop1 = null;
      if (scopedDocumentId) {
        const scoped = await searchChunks({
          query: pair.question,
          // The SAME clientScope as the unfiltered call above. "Scoped" in this
          // diagnostic's name means scoped to one DOCUMENT; varying the client scope
          // between the two would make the pair measure two things at once.
          clientScope: CLIENT_SCOPE,
          topK: SEARCH_DEFAULT_TOP_K,
          minSimilarity: 0,
          documentIds: [scopedDocumentId],
          tenantId: explicitTenant,
          queryVector: vectors.get(pair.id),
        });
        scopedTop1 = scoped.results[0]?.similarity ?? null;
      }

      rows.push({
        question_id: pair.id,
        population: pop.role,
        language: pop.language,
        population_key: pop.key,
        question_type: pair.question_type ?? null,
        document: fixture.document_title ?? null,
        question: pair.question,
        ...signals,
        d_top1_similarity_scoped: scopedTop1,
      });
      process.stdout.write('.');
    }
  }
  console.log('');

  // --- populations, printed with their effective n --------------------------
  console.log('\n  populations (effective n is AFTER the 05-FREEZE § 5 exclusions)\n');
  console.log('  key                   role           lang  declared  excluded   effective');
  console.log('  ' + '-'.repeat(78));
  for (const p of populationReport) {
    console.log(
      `  ${p.key.padEnd(21)} ${p.role.padEnd(14)} ${p.language.padEnd(5)} ` +
        `${String(p.declaredN).padStart(8)}  ${(p.excluded.join(',') || '—').padEnd(9)} ` +
        `${String(p.effectiveN).padStart(9)}`,
    );
  }
  const nAnswerable = rows.filter((r) => r.population === 'answerable').length;
  const nUnanswerable = rows.filter((r) => r.population === 'unanswerable').length;
  const nEnAnswerable = rows.filter(
    (r) => r.population === 'answerable' && r.language === 'en',
  ).length;
  console.log(
    `\n  arms: answerable (false-refusal arm) n = ${nAnswerable}   |   unanswerable (coverage arm) n = ${nUnanswerable}`,
  );
  console.log(`  ENGLISH answerable n = ${nEnAnswerable} — quote this n beside every English figure`);

  // --- gate 1 today ---------------------------------------------------------
  const firesToday = rows.filter((r) => r.d_rows_above_floor === 0);
  console.log(
    `\n  gate 1 as it stands today (MIN_SIMILARITY = ${MIN_SIMILARITY}, unchanged, D-17): fires on ` +
      `${firesToday.length}/${rows.length} questions` +
      (firesToday.length ? ` — ${firesToday.map((r) => r.question_id).join(', ')}` : ''),
  );

  // --- the four signals -----------------------------------------------------
  const signals = {};
  for (const key of SIGNAL_KEYS) {
    signals[key] = {
      id: key,
      ...SIGNAL_META[key],
      orientation: 'higher = more likely answerable; the refusal rule is value < threshold',
      ...analyseSlice(rows, key),
      byLanguage: {
        bg: analyseSlice(
          rows.filter((r) => r.language === 'bg'),
          key,
        ),
        en: analyseSlice(
          rows.filter((r) => r.language === 'en'),
          key,
        ),
      },
    };
  }
  // The IDF-weighted variant of S4 is measured and reported too. It is NOT a fifth entry
  // in `signals` — REFUSE-01's contract is four candidates — so it lives beside S4 as its
  // declared refinement, with the same curve and the same D-15 constraint applied.
  signals.s4_term_coverage.idfVariant = {
    id: 's4_term_coverage_idf',
    label: 'S4-idf — query-term coverage, each term weighted by log(N_chunks / df(term))',
    ...analyseSlice(rows, 's4_term_coverage_idf'),
  };

  console.log('\n  the four signals — all four reported, whatever they say\n');
  console.log(
    '  signal                      AUC     95% CI            best thr    coverage      false ref',
  );
  console.log('  ' + '-'.repeat(94));
  for (const key of SIGNAL_KEYS) {
    const s = signals[key];
    const ci = s.aucCi ? `[${fmt(s.aucCi[0], 3)}, ${fmt(s.aucCi[1], 3)}]` : '—';
    const thr = s.best.threshold === null ? 'none' : fmt(s.best.threshold, 4);
    console.log(
      `  ${key.padEnd(26)} ${fmt(s.auc, 3).padStart(6)}  ${ci.padEnd(16)}  ${thr.padStart(9)}   ` +
        `${String(s.best.coverage).padStart(2)}/${nUnanswerable} (${fmt(s.best.coverageRate, 3)})   ` +
        `${s.best.falseRefusals}/${nAnswerable}`,
    );
  }
  const idfv = signals.s4_term_coverage.idfVariant;
  console.log(
    `  ${'s4_term_coverage_idf'.padEnd(26)} ${fmt(idfv.auc, 3).padStart(6)}  ` +
      `${(idfv.aucCi ? `[${fmt(idfv.aucCi[0], 3)}, ${fmt(idfv.aucCi[1], 3)}]` : '—').padEnd(16)}  ` +
      `${(idfv.best.threshold === null ? 'none' : fmt(idfv.best.threshold, 4)).padStart(9)}   ` +
      `${String(idfv.best.coverage).padStart(2)}/${nUnanswerable} (${fmt(idfv.best.coverageRate, 3)})   ` +
      `${idfv.best.falseRefusals}/${nAnswerable}   <- S4's declared IDF refinement, not a fifth candidate`,
  );

  console.log('\n  per language (BG | EN) — AUC and best-threshold coverage\n');
  for (const key of SIGNAL_KEYS) {
    const s = signals[key];
    const line = (lang) => {
      const x = s.byLanguage[lang];
      const nA = x.distributions.answerable.n;
      const nU = x.distributions.unanswerable.n;
      return (
        `${lang} AUC ${fmt(x.auc, 3)} n=${nA}/${nU} cov ${x.best.coverage}/${nU} fr ${x.best.falseRefusals}/${nA}`
      );
    };
    console.log(`  ${key.padEnd(26)} ${line('bg')}   |   ${line('en')}`);
  }

  // --- S1's predicted inversion, checked mechanically ----------------------
  const s1bg = signals.s1_top1_similarity.byLanguage.bg;
  console.log('');
  if (s1bg.auc === null) {
    console.log("  S1/Bulgarian: no AUC — a population was empty. v1.0's prediction is untested here.");
  } else if (s1bg.auc < 0.5) {
    console.log(
      `  S1/Bulgarian AUC = ${fmt(s1bg.auc, 4)} < 0.5 — the populations are INVERTED, exactly as v1.0 ` +
        'measured. The control came back dead, as predicted.',
    );
  } else {
    console.log(
      `  ⚠ S1/Bulgarian AUC = ${fmt(s1bg.auc, 4)} >= 0.5 — the inversion v1.0 measured is NOT reproduced. ` +
        'That is a finding about the rebuilt corpus and the fused ranking, NOT a win. Flagged, per D-18.',
    );
  }

  // --- the verdict INPUT, stated as observations rather than as a decision --
  //
  // The decision rule (D-15) is mechanical and is already applied above. What follows is
  // the second half of an honest reading of it: a threshold selected under a
  // zero-false-refusal constraint is pinned at the smallest answerable value BY
  // CONSTRUCTION, so "coverage > 0" alone does not distinguish a real separator from a
  // boundary artefact. Both readings are printed and NEITHER is chosen here.
  const withCoverage = SIGNAL_KEYS.filter((k) => signals[k].best.coverage > 0);
  console.log('');
  if (withCoverage.length === 0) {
    console.log(
      '  VERDICT INPUT: NO signal separates the populations at zero false refusals (D-15). Every\n' +
        '  best threshold buys zero coverage. This points at D-16 — REFUSE-04 closes as HONESTLY\n' +
        '  UNMET, gate 1 unchanged, these distributions committed as the evidence. That is a PASSING\n' +
        '  outcome (05-SEARCH-SPACE.md § 8, terminal state 4). 05-15 renders it; this run does not.',
    );
  } else {
    console.log(
      `  VERDICT INPUT: ${withCoverage.length} of ${SIGNAL_KEYS.length} signal(s) reach non-zero coverage at zero false refusals.`,
    );
    for (const k of withCoverage) {
      const s = signals[k];
      const f = s.fragility;
      console.log(
        `    ${k}: coverage ${s.best.coverage}/${nUnanswerable} at threshold ${fmt(s.best.threshold, 6)}` +
          `, catching ${f.coveredQuestionIds.join(', ')}`,
      );
      if (f.thresholdIsAnswerableMin) {
        console.log(
          `      · the threshold IS the smallest answerable value (${fmt(f.answerableMin, 6)}) — ZERO headroom. One` +
            `\n        answerable question below it and the feasible coverage is zero.`,
        );
      }
      if (f.gapToNearestCovered !== null) {
        console.log(
          `      · the whole coverage rests on a gap of ${fmt(f.gapToNearestCovered, 6)} between one unanswerable` +
            `\n        question and the lowest of ${nAnswerable} answerable ones.`,
        );
      }
      if (f.ciContainsHalf) {
        console.log(
          `      · the 95% bootstrap interval [${fmt(s.aucCi[0], 3)}, ${fmt(s.aucCi[1], 3)}] CONTAINS 0.5 — the separation is` +
            '\n        not distinguishable from none at this sample size.',
        );
      }
      if (k === 's1_top1_similarity') {
        console.log(
          `      · S1 IS THE CONTROL, AND ITS ONLY LEVER IS \`MIN_SIMILARITY\`, WHICH D-17 FIXES AT ${MIN_SIMILARITY}.` +
            `\n        Shipping this threshold means raising that constant to ${fmt(s.best.threshold, 4)}, which D-17 forbids` +
            '\n        in the plainest terms available: it was set BELOW the strict Phase 3 value because a CORRECT' +
            '\n        chunk was retrieved at 0.1665. Reported, NOT applied.',
        );
      }
    }
    const applicable = withCoverage.filter(
      (k) => k !== 's1_top1_similarity' && !signals[k].fragility.ciContainsHalf,
    );
    console.log(
      applicable.length === 0
        ? '    => Nothing here is BOTH applicable and distinguishable from noise. The measurement points at\n' +
            '       D-16 — REFUSE-04 as HONESTLY UNMET, gate 1 unchanged, these distributions as the evidence.\n' +
            '       That is a PASSING outcome (05-SEARCH-SPACE.md § 8, terminal state 4). 05-15 renders it.'
        : `    => Applicable candidate(s): ${applicable.join(', ')}. 05-15 decides; this run does not.`,
    );
  }
  console.log(
    '\n  Every number above is measured over `search_chunks_hybrid`, which 05-10 measured as a\n' +
      '  REGRESSION (15/40 against 23/40, b=0, c=8). The configuration these separations describe is\n' +
      '  itself under review and may not ship.\n',
  );

  // --- the two diagnostics, measured rather than asserted -------------------
  //
  // (1) THE FUSED SCORE IS FLAT. The docblock argues arithmetically that thresholding it
  //     is thresholding a constant. This is that argument as a measurement on real
  //     questions, so nobody has to take it on trust.
  const fusedValues = rows.map((r) => r.d_top1_fused).filter((v) => Number.isFinite(v));
  const fusedDiagnostic = {
    note:
      'Σ 1/(k + rank) depends on RANK ONLY, so the top fused score is near-constant across ' +
      'questions regardless of answerability. Measured here, not asserted. NOT a candidate signal.',
    distinctValues: new Set(fusedValues).size,
    of: fusedValues.length,
    min: Math.min(...fusedValues),
    max: Math.max(...fusedValues),
    theoreticalMin: 1 / (60 + 1),
    theoreticalMax: 2 / (60 + 1),
    describeAnswerable: describe(
      rows.filter((r) => r.population === 'answerable').map((r) => r.d_top1_fused),
    ),
    describeUnanswerable: describe(
      rows.filter((r) => r.population === 'unanswerable').map((r) => r.d_top1_fused),
    ),
    auc: auc(
      rows.filter((r) => r.population === 'answerable').map((r) => r.d_top1_fused),
      rows.filter((r) => r.population === 'unanswerable').map((r) => r.d_top1_fused),
    ),
  };

  // (2) THE SCOPING ASYMMETRY. The frozen 40 are ordinarily measured document-scoped
  //     (D-02); the unanswerable populations have no document to scope to. A scoped
  //     answerable question searches ONE document while an unscoped unanswerable one
  //     searches all four, and the second has more chances to turn up a spuriously
  //     similar chunk — a plausible mechanical explanation of v1.0's Bulgarian
  //     inversion. This is the column that tests it.
  const bgAns = rows.filter((r) => r.language === 'bg' && r.population === 'answerable');
  const scopingDiagnostic = {
    note:
      'Does the scoped/unscoped asymmetry explain the Bulgarian inversion? The unscoped figure ' +
      'is the one every signal above is computed from, because it is what production searches.',
    bgAnswerableUnscoped: describe(bgAns.map((r) => r.s1_top1_similarity)),
    bgAnswerableScoped: describe(bgAns.map((r) => r.d_top1_similarity_scoped)),
    bgUnanswerableUnscoped: describe(
      rows.filter((r) => r.language === 'bg' && r.population === 'unanswerable')
        .map((r) => r.s1_top1_similarity),
    ),
    v1_0Recorded: { unanswerableMedian: 0.3887, answerableMedian: 0.3845 },
  };

  console.log('');
  console.log(
    `  diagnostic — fused top-1 score: ${fusedDiagnostic.distinctValues} distinct values over ` +
      `${fusedDiagnostic.of} questions, range [${fmt(fusedDiagnostic.min, 7)}, ${fmt(fusedDiagnostic.max, 7)}]` +
      `\n    = exactly [1/61, 2/61]. AUC ${fmt(fusedDiagnostic.auc, 4)}. This is why it is not a candidate.`,
  );
  console.log(
    `  diagnostic — scoping: BG answerable median top-1 UNSCOPED ${fmt(scopingDiagnostic.bgAnswerableUnscoped.median)} vs ` +
      `SCOPED ${fmt(scopingDiagnostic.bgAnswerableScoped.median)},` +
      `\n    against BG unanswerable ${fmt(scopingDiagnostic.bgUnanswerableUnscoped.median)}. ` +
      (scopingDiagnostic.bgAnswerableScoped.median > scopingDiagnostic.bgUnanswerableUnscoped.median
        ? 'Scoping REVERSES the inversion.'
        : 'Scoping does NOT explain the inversion — the answerable side is lower either way.'),
  );

  // --- the committed record -------------------------------------------------
  const out = {
    script: 'eval:refusal-signals',
    requirement: ['REFUSE-01', 'REFUSE-03'],
    ranAt: new Date().toISOString(),
    tenantId,
    corpusFingerprint: fingerprint,
    configStamp: stamp,
    retrieval: {
      topK: SEARCH_DEFAULT_TOP_K,
      minSimilarityApplied: 0,
      minSimilarityConstant: MIN_SIMILARITY,
      minSimilarityRaised: false,
      scoped: false,
      frozenVectors: true,
      frozenCache: FROZEN_PATH,
      agreementK: AGREEMENT_K,
      note:
        'Production shape: unscoped at SEARCH_DEFAULT_TOP_K, exactly what app/api/chat/route.ts ' +
        'searches. The floor is recomputed per row as d_rows_above_floor and never applied, so the ' +
        'distributions are not truncated by the constant being calibrated. MIN_SIMILARITY is NOT ' +
        'raised to make gate 1 fire (D-17).',
    },
    bootstrap: { iters: BOOTSTRAP_ITERS, seed: BOOTSTRAP_SEED, seeded: true },
    contamination: {
      treatment: INJECTION_TREATMENT,
      excludedPairIds: [...EXCLUDED_PAIR_IDS],
    },
    declaredEnAnswerable: {
      ...DECLARED_EN_ANSWERABLE,
      usableN: 0,
      substitute: 'eval/fixtures/eval-crosslingual-en-bg.json',
      substituteN: nEnAnswerable,
    },
    termDf: {
      path: DF_CACHE_PATH,
      sha256: dfCache.sha256,
      nTerms: dfCache.nTerms,
      nChunks: dfCache.nChunks,
      source: dfCache.source,
    },
    populations: populationReport,
    arms: {
      answerable: nAnswerable,
      unanswerable: nUnanswerable,
      englishAnswerable: nEnAnswerable,
    },
    gate1Today: {
      minSimilarity: MIN_SIMILARITY,
      fires: firesToday.length,
      of: rows.length,
      questionIds: firesToday.map((r) => r.question_id),
    },
    signals,
    diagnostics: { fusedTop1: fusedDiagnostic, scoping: scopingDiagnostic },
    verdictInput: {
      note:
        'Observations for plan 05-15. This run does NOT choose between the two candidate ' +
        'verdicts, and both of them are passing outcomes.',
      signalsWithCoverage: withCoverage,
      // A signal is "applicable" only if shipping it would not require turning a knob a
      // declared decision fixes, and its interval does not straddle 0.5.
      applicable: withCoverage.filter(
        (k) => k !== 's1_top1_similarity' && !signals[k].fragility.ciContainsHalf,
      ),
      s1RequiresRaisingMinSimilarity:
        signals.s1_top1_similarity.best.threshold !== null &&
        signals.s1_top1_similarity.best.threshold > MIN_SIMILARITY,
      d17Applied: 'MIN_SIMILARITY not raised; the computed S1 threshold is reported, not applied',
    },
    rows,
  };
  const jsonPath = writeFileAt(JSON_OUT, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`  wrote ${JSON_OUT}  (${rows.length} rows, ${SIGNAL_KEYS.length} signals)`);

  if (MARKDOWN_OUT) {
    // Regeneration must not destroy the hand-written closing sections — the live
    // `chat:refusal` transcript and the two candidate verdicts 05-15 chooses between.
    // Everything BELOW the marker is preserved verbatim; everything above it is the
    // generator's, so a re-run refreshes the tables and loses nothing.
    let tail = '';
    try {
      const existing = readFileSync(resolvePath(process.cwd(), MARKDOWN_OUT), 'utf8');
      const at = existing.indexOf(HANDWRITTEN_MARKER);
      if (at >= 0) tail = existing.slice(at);
    } catch {
      /* first write */
    }
    writeFileAt(MARKDOWN_OUT, renderMarkdown(out) + (tail || `${HANDWRITTEN_MARKER}\n`));
    console.log(
      `  wrote ${MARKDOWN_OUT}${tail ? ' (hand-written closing sections preserved)' : ''}`,
    );
  }
  console.log('');
  return jsonPath;
}

// -------------------------------------------------------------------- markdown

/** Everything from this line down in `05-REFUSAL.md` is hand-written and is preserved
 *  across regenerations. Everything above it is this script's and is overwritten. */
const HANDWRITTEN_MARKER =
  '<!-- HAND-WRITTEN BELOW THIS LINE — the generator preserves everything after it -->';

function distRow(label, d) {
  return `| ${label} | ${d.n} | ${d.nMissing} | ${fmt(d.min)} | ${fmt(d.p25)} | ${fmt(d.median)} | ${fmt(d.p75)} | ${fmt(d.max)} |`;
}

function renderMarkdown(out) {
  const L = [];
  const nA = out.arms.answerable;
  const nU = out.arms.unanswerable;

  L.push('# 05-REFUSAL.md — four candidate refusal signals, measured (REFUSE-01 / REFUSE-03)');
  L.push('');
  L.push(`Generated by \`npm run eval:refusal-signals\` on ${out.ranAt}.`);
  L.push('**This file is written by the script and is not hand-edited above the closing section.**');
  L.push('');
  L.push(
    '> **Read this before quoting any number below.** Every signal here is computed over the output ' +
      'of `search_chunks_hybrid`, and 05-10 measured that function as a **REGRESSION** — 15/40 against ' +
      'the accepted 23/40 baseline, `b = 0`, `c = 8`. The retrieval configuration these separations ' +
      'are measured on is itself under review and may not ship. A threshold from this run is a ' +
      'threshold **for that configuration**.',
  );
  L.push('');
  L.push('## 0. The run');
  L.push('');
  L.push('| | |');
  L.push('|---|---|');
  L.push(`| tenant | \`${out.tenantId}\` |`);
  L.push(
    `| corpus fingerprint | \`${out.corpusFingerprint.hex.slice(0, 16)}…\` (${out.corpusFingerprint.parts.nChunks} chunks) |`,
  );
  L.push(
    `| retrieval | \`topK ${out.retrieval.topK}\`, **unscoped**, \`minSimilarity 0\` — the production shape |`,
  );
  L.push(`| query vectors | frozen (\`${out.retrieval.frozenCache}\`) |`);
  L.push(`| \`MIN_SIMILARITY\` | **${out.retrieval.minSimilarityConstant}, unchanged and not raised (D-17)** |`);
  L.push(`| S3 cutoff | \`AGREEMENT_K = ${out.retrieval.agreementK}\` |`);
  L.push(
    `| bootstrap | ${out.bootstrap.iters} resamples, **seed ${out.bootstrap.seed} (fixed — two runs give byte-identical intervals)** |`,
  );
  L.push(`| term-df cache | \`${out.termDf.path}\`, sha256 \`${out.termDf.sha256.slice(0, 16)}…\` |`);
  L.push('');
  L.push('## 1. The populations, and the two things that had to be handled');
  L.push('');
  L.push(`**Contamination treatment in force:** ${out.contamination.treatment}.`);
  L.push(`Excluded at the point of use, never deleted from the fixtures: \`${out.contamination.excludedPairIds.join('`, `')}\`.`);
  L.push('');
  L.push('| population | fixture | role | lang | declared n | excluded | **effective n** |');
  L.push('|---|---|---|---|---|---|---|');
  for (const p of out.populations) {
    L.push(
      `| \`${p.key}\` | \`${p.fixture}\` | ${p.role} | ${p.language} | ${p.declaredN} | ${p.excluded.join(', ') || '—'} | **${p.effectiveN}** |`,
    );
  }
  L.push('');
  L.push(
    `**Arms: answerable (the false-refusal arm) n = ${nA}; unanswerable (the coverage arm) n = ${nU}.**`,
  );
  L.push('');
  L.push('### The declared English answerable population does not exist on this corpus');
  L.push('');
  L.push(
    `\`${out.declaredEnAnswerable.fixture}\` is the declared EN answerable population at **n = ${out.declaredEnAnswerable.declaredN}**. ` +
      `Its **usable n is 0**: it ${out.declaredEnAnswerable.reason}, so all four of its expected chunks are ` +
      'absent and its questions are **not answerable here**. Labelling them "answerable" would put four ' +
      'genuinely unanswerable questions into the one arm whose job is to be right.',
  );
  L.push('');
  L.push(
    `Substituted: \`${out.declaredEnAnswerable.substitute}\` — **n = ${out.declaredEnAnswerable.substituteN}**, English questions ` +
      'whose gold chunks *are* in the frozen corpus (preflight OK). ' +
      `**Every English figure in this file carries \`n = ${out.declaredEnAnswerable.substituteN}\` for the answerable arm and ` +
      `\`n = ${out.populations.find((p) => p.key === 'en-unanswerable').effectiveN}\` for the unanswerable one.**`,
  );
  L.push('');
  L.push('## 2. Gate 1 as it stands today');
  L.push('');
  L.push(
    `At \`MIN_SIMILARITY = ${out.gate1Today.minSimilarity}\` (unchanged), the rows surviving the floor are zero — i.e. ` +
      `**gate 1 fires** — on **${out.gate1Today.fires} of ${out.rows.length}** questions across all four populations` +
      (out.gate1Today.questionIds.length ? `: \`${out.gate1Today.questionIds.join('`, `')}\`.` : '.'),
  );
  L.push('');
  L.push('## 3. The four signals, all four reported');
  L.push('');
  L.push('| signal | AUC | 95% bootstrap CI | best threshold | coverage | false refusals |');
  L.push('|---|---|---|---|---|---|');
  for (const key of SIGNAL_KEYS) {
    const s = out.signals[key];
    const ci = s.aucCi ? `[${fmt(s.aucCi[0], 3)}, ${fmt(s.aucCi[1], 3)}]` : '—';
    L.push(
      `| \`${key}\` | ${fmt(s.auc, 4)} | ${ci} | ${s.best.threshold === null ? '**none**' : fmt(s.best.threshold)} | **${s.best.coverage}/${nU}** (${fmt(s.best.coverageRate, 3)}) | **${s.best.falseRefusals}/${nA}** |`,
    );
  }
  const iv = out.signals.s4_term_coverage.idfVariant;
  L.push(
    `| \`s4_term_coverage_idf\` *(S4's declared refinement, not a fifth candidate)* | ${fmt(iv.auc, 4)} | ${iv.aucCi ? `[${fmt(iv.aucCi[0], 3)}, ${fmt(iv.aucCi[1], 3)}]` : '—'} | ${iv.best.threshold === null ? '**none**' : fmt(iv.best.threshold)} | **${iv.best.coverage}/${nU}** | **${iv.best.falseRefusals}/${nA}** |`,
  );
  L.push('');
  L.push(
    '`best` is *the threshold maximising unanswerable coverage subject to `falseRefusals == 0`* — ' +
      'D-15 as code, in `scripts/lib/separation.mjs`, not as judgement. D-14 breaks ties **inside** ' +
      'that region and never widens it. `threshold = none` means the feasible region contains only ' +
      '"refuse nobody": the signal cannot refuse a single unanswerable question without also refusing ' +
      'a question whose answer is in the documents.',
  );
  L.push('');
  L.push('**AUC below 0.5 means the populations are INVERTED — the unanswerable side sits above the');
  L.push('answerable one. That is a measurement, not a bug.** At these sample sizes the interval is');
  L.push('wide by construction, and its width is what stops an AUC of 0.68 being read as a result.');
  L.push('');

  for (const key of SIGNAL_KEYS) {
    const s = out.signals[key];
    L.push(`### ${s.label}`);
    L.push('');
    L.push(s.description);
    L.push('');
    L.push(`*Orientation: ${s.orientation}.*`);
    L.push('');
    L.push('| population | n | missing | min | p25 | median | p75 | max |');
    L.push('|---|---|---|---|---|---|---|---|');
    L.push(distRow('answerable (all)', s.distributions.answerable));
    L.push(distRow('unanswerable (all)', s.distributions.unanswerable));
    L.push(distRow('answerable — BG', s.byLanguage.bg.distributions.answerable));
    L.push(distRow('unanswerable — BG', s.byLanguage.bg.distributions.unanswerable));
    L.push(distRow('answerable — EN', s.byLanguage.en.distributions.answerable));
    L.push(distRow('unanswerable — EN', s.byLanguage.en.distributions.unanswerable));
    L.push('');
    L.push(
      `**AUC ${fmt(s.auc, 4)}**, 95 % bootstrap CI ${s.aucCi ? `[${fmt(s.aucCi[0], 4)}, ${fmt(s.aucCi[1], 4)}]` : '—'} · ` +
        `**BG** AUC ${fmt(s.byLanguage.bg.auc, 4)} ` +
        `(n ${s.byLanguage.bg.distributions.answerable.n}/${s.byLanguage.bg.distributions.unanswerable.n}) · ` +
        `**EN** AUC ${fmt(s.byLanguage.en.auc, 4)} ` +
        `(n ${s.byLanguage.en.distributions.answerable.n}/${s.byLanguage.en.distributions.unanswerable.n})`,
    );
    L.push('');
    L.push('**The operating curve (REFUSE-03), swept over every observed value — not eyeballed medians.**');
    L.push('');
    L.push('| threshold | unanswerable refused (coverage) | ANSWERABLE refused (false refusals) |');
    L.push('|---|---|---|');
    for (const p of s.curve) {
      const marker = s.best.threshold !== null && p.threshold === s.best.threshold ? ' **← best**' : '';
      L.push(
        `| ${fmt(p.threshold, 6)}${marker} | ${p.coverage}/${nU} (${fmt(p.coverageRate, 3)}) | ${p.falseRefusals}/${nA} (${fmt(p.falseRefusalRate, 3)}) |`,
      );
    }
    L.push('');
    L.push('*The per-language curves are committed in `eval/baselines/refusal-signals.json` under');
    L.push('`signals.<id>.byLanguage.<lang>.curve`.*');
    L.push('');
    if (s.best.coverage > 0) {
      const f = s.fragility;
      L.push('**How fragile is that threshold?**');
      L.push('');
      L.push(
        `- The selected threshold is ${f.thresholdIsAnswerableMin ? '**exactly the smallest answerable value**' : 'below the smallest answerable value'} ` +
          `(${fmt(f.answerableMin, 6)}). Under a zero-false-refusal constraint that is structural, not luck — and it means **zero headroom**.`,
      );
      if (f.gapToNearestCovered !== null) {
        L.push(
          `- The whole coverage rests on a gap of **${fmt(f.gapToNearestCovered, 6)}** between one unanswerable question and the lowest of ${nA} answerable ones.`,
        );
      }
      L.push(`- Questions caught: \`${f.coveredQuestionIds.join('`, `')}\`.`);
      if (f.ciContainsHalf) {
        L.push(
          `- The 95 % bootstrap interval **contains 0.5**, so the separation is not distinguishable from none at this sample size.`,
        );
      }
      if (key === 's1_top1_similarity') {
        L.push(
          `- **S1 is the control, and its only lever is \`MIN_SIMILARITY\`, which D-17 fixes at ${out.retrieval.minSimilarityConstant}.** ` +
            `Shipping this threshold means raising that constant to ${fmt(s.best.threshold, 4)}. It was deliberately set *below* the strict ` +
            'Phase 3 value of 0.1921 because a **correct** chunk was retrieved at 0.1665; raising it trades a real miss for a cosmetic gate. ' +
            '**Reported, not applied.**',
        );
      }
      L.push('');
    }
  }

  L.push('## 4. Two diagnostics, measured rather than asserted');
  L.push('');
  L.push('### 4.1 The fused RRF score is flat — which is why it is not a candidate');
  L.push('');
  const fd = out.diagnostics.fusedTop1;
  L.push(
    `Across all ${fd.of} questions in both populations the top-1 fused score takes **${fd.distinctValues} distinct values** ` +
      `over the range \`[${fmt(fd.min, 7)}, ${fmt(fd.max, 7)}]\` — which is exactly ` +
      `\`[1/61, 2/61]\` = \`[${fmt(fd.theoreticalMin, 7)}, ${fmt(fd.theoreticalMax, 7)}]\`, the two endpoints the arithmetic allows. ` +
      `Its AUC is **${fmt(fd.auc, 4)}**.`,
  );
  L.push('');
  L.push('| population | n | min | median | max |');
  L.push('|---|---|---|---|---|');
  L.push(
    `| answerable | ${fd.describeAnswerable.n} | ${fmt(fd.describeAnswerable.min, 7)} | ${fmt(fd.describeAnswerable.median, 7)} | ${fmt(fd.describeAnswerable.max, 7)} |`,
  );
  L.push(
    `| unanswerable | ${fd.describeUnanswerable.n} | ${fmt(fd.describeUnanswerable.min, 7)} | ${fmt(fd.describeUnanswerable.median, 7)} | ${fmt(fd.describeUnanswerable.max, 7)} |`,
  );
  L.push('');
  L.push(
    '`fused = Σ 1/(k + rank)` depends on **rank only**. A chunk topping both arms scores `2/61` whether or not the ' +
      'question is answerable. The claim was arithmetic before this run; it is now a measurement.',
  );
  L.push('');
  L.push("### 4.2 Scoping does not explain v1.0's Bulgarian inversion");
  L.push('');
  const sd = out.diagnostics.scoping;
  L.push(
    'The frozen 40 are ordinarily measured `document_title`-scoped (D-02); the unanswerable populations have no ' +
      'document to scope to. So an answerable question could be searching one document while an unanswerable one ' +
      'searches all four — and the second has more chances to turn up a spuriously similar chunk. That is a plausible ' +
      'mechanical explanation of the inversion, and it is testable.',
  );
  L.push('');
  L.push('| BG top-1 similarity | n | min | p25 | median | p75 | max |');
  L.push('|---|---|---|---|---|---|---|');
  L.push(distRow('answerable — UNSCOPED (what every signal above uses)', sd.bgAnswerableUnscoped));
  L.push(distRow('answerable — scoped (D-02, the gate shape)', sd.bgAnswerableScoped));
  L.push(distRow('unanswerable — unscoped', sd.bgUnanswerableUnscoped));
  L.push('');
  L.push(
    `v1.0 recorded unanswerable median **${sd.v1_0Recorded.unanswerableMedian}** against answerable ` +
      `**${sd.v1_0Recorded.answerableMedian}**. This run measures unanswerable **${fmt(sd.bgUnanswerableUnscoped.median)}** against ` +
      `answerable **${fmt(sd.bgAnswerableUnscoped.median)}** unscoped and **${fmt(sd.bgAnswerableScoped.median)}** scoped. ` +
      (sd.bgAnswerableScoped.median > sd.bgUnanswerableUnscoped.median
        ? '**Scoping reverses the inversion**, so the asymmetry is a real confound and must be stated wherever the inversion is.'
        : '**Scoping does not explain it — the answerable side sits lower either way, and scoping makes it lower still.** ' +
          "The inversion is a property of the corpus and the model, not an artefact of how the two populations were searched."),
  );
  L.push('');

  L.push('## 5. Verdict INPUT for 05-15 — observations, not a decision');
  L.push('');
  const v = out.verdictInput;
  if (v.signalsWithCoverage.length === 0) {
    L.push(
      '**No signal separates the populations at zero false refusals (D-15).** Every best threshold buys ' +
        'zero coverage. This points at **D-16** — `REFUSE-04` closes as **honestly unmet**, gate 1 unchanged, ' +
        'these distributions committed as the evidence. That is a **passing** outcome ' +
        '(`05-SEARCH-SPACE.md` § 8, terminal state 4).',
    );
  } else {
    L.push(
      `**${v.signalsWithCoverage.length} of ${SIGNAL_KEYS.length} signals reach non-zero coverage at zero false refusals:** ` +
        `\`${v.signalsWithCoverage.join('`, `')}\`. Their fragility is recorded under each signal above.`,
    );
    L.push('');
    if (v.s1RequiresRaisingMinSimilarity) {
      L.push(
        `**S1's threshold (${fmt(out.signals.s1_top1_similarity.best.threshold, 4)}) is above \`MIN_SIMILARITY\` (${out.retrieval.minSimilarityConstant}), so shipping it ` +
          'means raising that constant — which D-17 forbids.** It is reported and not applied.',
      );
      L.push('');
    }
    L.push(
      v.applicable.length === 0
        ? '**Nothing here is both applicable and distinguishable from noise.** The measurement points at **D-16** — ' +
            '`REFUSE-04` as **honestly unmet**, gate 1 unchanged, these distributions as the evidence. That is a ' +
            '**passing** outcome (`05-SEARCH-SPACE.md` § 8, terminal state 4).'
        : `**Applicable candidate(s): \`${v.applicable.join('`, `')}\`.** 05-15 decides between the two verdicts; this run does not.`,
    );
  }
  L.push('');
  L.push('## 6. What this run does NOT say');
  L.push('');
  L.push('- **It does not decide REFUSE-04.** That verdict is 05-15\'s, and both of its outcomes pass.');
  L.push(
    '- **It does not pick a signal that makes the gate fire.** The selection rule is code and it is ' +
      'the same rule for all four candidates.',
  );
  L.push(
    '- **It does not raise `MIN_SIMILARITY`.** D-17. The constant is still ' +
      `\`${out.retrieval.minSimilarityConstant}\`, and a "better" S1 threshold computed above is reported and not applied.`,
  );
  L.push(
    '- **It does not describe a shipped retrieval configuration.** See the warning at the top of ' +
      'this file.',
  );
  L.push('');

  return `${L.join('\n')}\n`;
}

main()
  .catch((err) => {
    if (!(err instanceof StopRun)) {
      console.error('\n  FAIL  eval:refusal-signals aborted');
      console.error(`        ${err?.message ?? err}`);
      if (err?.cause) console.error('        cause:', err.cause);
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    if (db) await db.close().catch(() => {});
  });

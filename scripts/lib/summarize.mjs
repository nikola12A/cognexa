/**
 * THE recall arithmetic, owned by one file and imported by everything that reports it.
 *
 * WHY THIS FILE EXISTS. Plan 05-06 has to produce a COMBINED 40-question baseline out
 * of two 20-question runs, and the milestone's gate is scored on that combined number.
 * The obvious route — recompute recall in the merge tool — puts two implementations of
 * the same arithmetic in the repository, and the day they disagree is the day the gate
 * is decided by whichever one somebody happened to run. `scripts/lib/stats.mjs` already
 * establishes the pattern for the McNemar/Wilson side; this is the same discipline
 * applied to the recall side, which until now lived inline in `eval-retrieval.mjs`.
 *
 * Everything here is a PURE function of a `records` array. It opens no database, makes
 * no retrieval, and reads no fixture: a record already carries its `rank` (1-based
 * within the full retrieved list, or null) and its `questionType`, which is exactly the
 * information every cutoff below is derived from. That is what lets a merged file be
 * summarised by the same code that summarised each half.
 *
 * Forcing the process down is banned in this file — it is a library, and the caller
 * owns its own exit path.
 */
import { EVAL_RECALL_CUTOFFS } from '../../lib/rag/config.ts';
// EVAL-06. The SAME rule `/search` renders its badge with. Imported, never reimplemented —
// see the docblock of `lib/rag/retrieve/attribution.ts`: a page and a number computed by two
// functions disagree exactly once, while somebody is reading a tuning result.
import { attributeArm } from '../../lib/rag/retrieve/attribution.ts';
import { hubHistogram } from './stats.mjs';

/** Nearest-rank percentile over an already-sorted ascending array. */
export function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx];
}

/**
 * The top-1 similarity distribution. Reported on every scored run, answerable or not:
 * on an unanswerable fixture it IS the negative population the D-15 separator is
 * calibrated against.
 */
export function top1Distribution(records) {
  const top1s = records
    .map((r) => r.top1)
    .filter((v) => typeof v === 'number')
    .sort((a, b) => a - b);
  return {
    min: top1s[0] ?? null,
    p25: percentile(top1s, 0.25),
    median: percentile(top1s, 0.5),
    p75: percentile(top1s, 0.75),
    max: top1s[top1s.length - 1] ?? null,
  };
}

/**
 * Does this record carry the per-arm placement of its own gold chunk?
 *
 * Presence of the KEY, not truthiness of the value: `null` is a real measurement — "the arm
 * did not return the gold chunk within its declared depth" — while an absent key means the
 * run predates FUSE-02 and cannot answer the question at all. Collapsing the two would
 * attribute every hit in a pre-fusion baseline to `fusion-only`, and a `fusionOnly` count is
 * read as evidence that fusion is contributing.
 */
function carriesArmRanks(record) {
  return record !== null && typeof record === 'object'
    && 'goldLexicalRank' in record && 'goldSemanticRank' in record;
}

/**
 * EVAL-06 — every HIT attributed to the lexical arm, the vector arm, both, or fusion alone.
 *
 * Counted over the hits at `k`, because the question EVAL-06 asks is "what produced the
 * questions this configuration gets right", and a miss has no gold row in the window to
 * attribute. Ids travel beside every count: `fusionOnly = 3` and `fusionOnly = 3, all
 * concrete and already high-overlap` are the same number and opposite findings.
 *
 * Returns every count as `null` — never `0` — when the records cannot answer. Same discipline
 * 05-10 applied to `similarity`: `0` reads as "measured, and it is zero", which here is the
 * headline signature of a lexical index that silently matches nothing.
 */
export function armAttributionOver(records, k) {
  const unavailable = {
    available: false,
    k,
    hits: null,
    vectorOnly: null,
    lexicalOnly: null,
    both: null,
    fusionOnly: null,
    vectorOnlyIds: null,
    lexicalOnlyIds: null,
    bothIds: null,
    fusionOnlyIds: null,
    lexicalZeroRowQuestions: null,
    lexicalZeroRowIds: null,
  };
  if (records.length === 0 || !records.every(carriesArmRanks)) return unavailable;

  const ids = { 'vector-only': [], 'lexical-only': [], both: [], 'fusion-only': [] };
  let hits = 0;
  for (const r of records) {
    if (!(typeof r.rank === 'number' && r.rank >= 1 && r.rank <= k)) continue;
    hits += 1;
    ids[attributeArm({ lexicalRank: r.goldLexicalRank, semanticRank: r.goldSemanticRank }, k)]
      .push(r.id);
  }

  // Printed BESIDE the attribution, because the two numbers together separate the two ways
  // `fusionOnly = 0` can happen: an arm that matched nothing on every question (this count
  // high), or an arm that matched and was simply out-ranked (this count low).
  const zeroRow = records
    .filter((r) => Array.isArray(r.results))
    .filter((r) => r.results.every((x) => x.lexicalRank === null || x.lexicalRank === undefined))
    .map((r) => r.id);
  const anyResults = records.some((r) => Array.isArray(r.results));

  return {
    available: true,
    k,
    hits,
    vectorOnly: ids['vector-only'].length,
    lexicalOnly: ids['lexical-only'].length,
    both: ids.both.length,
    fusionOnly: ids['fusion-only'].length,
    vectorOnlyIds: ids['vector-only'],
    lexicalOnlyIds: ids['lexical-only'],
    bothIds: ids.both,
    fusionOnlyIds: ids['fusion-only'],
    lexicalZeroRowQuestions: anyResults ? zeroRow.length : null,
    lexicalZeroRowIds: anyResults ? zeroRow : null,
  };
}

/**
 * HARN-06. Every cutoff is a slice of the SAME ordered list, so the figures are nested
 * by construction: recall@1 <= recall@5 <= recall@10 <= recall@20 cannot be violated by
 * an approximate index, because no second search was ever made.
 *
 * Returns `{ summary, cutoffs, hitsAt }`. The two extras are for the caller's printing
 * loop, so the printed table and the serialised object can never disagree about how
 * many questions a cutoff caught.
 */
export function recallSummary(records, opts) {
  const { k, reportTopK, model, dims } = opts;
  const n = records.length;
  const cutoffs = [...new Set([...EVAL_RECALL_CUTOFFS, k])].sort((a, b) => a - b);
  const hitsAt = (cutoff) => records.filter((r) => r.rank !== null && r.rank <= cutoff).length;

  const recallAt = {};
  for (const cutoff of cutoffs) recallAt[String(cutoff)] = hitsAt(cutoff) / n;

  // TWO MRRs, and the distinction is load-bearing. `mrr` truncates at the headline
  // cutoff, which is what every figure recorded before 05-03 meant (v1.0's 0.337 was
  // taken from a depth-5 run) — redefining it at depth 20 would silently make an old
  // number and a new number incomparable while both were called "MRR". `mrrAt20` is the
  // full-depth figure and it is the one to TUNE on.
  const mrr =
    records.reduce((acc, r) => acc + (r.rank !== null && r.rank <= k ? 1 / r.rank : 0), 0) / n;
  const mrrAt20 = records.reduce((acc, r) => acc + (r.rank ? 1 / r.rank : 0), 0) / n;

  // The reranker's ceiling: every question the retriever already finds and merely ranks
  // too low, so it is the most a reordering of the same candidates could ever recover.
  const rerankerCeiling = recallAt[String(reportTopK)] - recallAt[String(k)];

  // EVAL-04. Read from the record's own label; never inferred. If a single record is
  // unlabelled the block is omitted entirely rather than guessed — a subgroup table with
  // a silent "other" bucket is how a non-regression rule stops covering half its rows.
  const unlabelled = records.filter((r) => !r.questionType).length;
  let subgroups = null;
  if (unlabelled === 0) {
    subgroups = {};
    for (const label of ['concrete', 'conceptual']) {
      const group = records.filter((r) => r.questionType === label);
      const gHits = group.filter((r) => r.rank !== null && r.rank <= 5).length;
      subgroups[label] = {
        n: group.length,
        hits: gHits,
        recallAt5: group.length ? gHits / group.length : 0,
        recallAt10: group.length
          ? group.filter((r) => r.rank !== null && r.rank <= 10).length / group.length
          : 0,
        // Truncated at the headline cutoff, exactly like the top-level `mrr`, so the two
        // are the same statistic at two scopes rather than two statistics.
        mrr: group.length
          ? group.reduce((acc, r) => acc + (r.rank !== null && r.rank <= k ? 1 / r.rank : 0), 0) /
            group.length
          : 0,
      };
    }
  }

  const summary = {
    kind: 'recall',
    pairs: n,
    k,
    reportTopK,
    model,
    dims,
    hits: hitsAt(k),
    recallAtK: recallAt[String(k)],
    recallAtOne: recallAt['1'],
    recallAt,
    rerankerCeiling,
    mrr,
    mrrAt20,
    subgroups,
    // EVAL-06, on the run's OWN summary so a single scored file answers "did fusion do
    // anything" without needing a comparison to be run against it.
    armAttribution: armAttributionOver(records, k),
    hubHistogram: hubHistogram(records, k),
    // No `gate` and no `passed`. THE RUNNER REPORTS; THE PLAN JUDGES.
    top1Distribution: top1Distribution(records),
  };

  return { summary, cutoffs, hitsAt, unlabelled };
}

/**
 * How well does a candidate refusal signal separate two populations? REFUSE-01 / REFUSE-03.
 *
 * PURE AND DEPENDENCY-FREE, for the same reason `scripts/lib/stats.mjs` is: the phase's
 * REFUSE-04 verdict is rendered on the numbers these functions produce, so this is a file
 * whose arithmetic has to be auditable by reading it rather than by trusting a changelog.
 *
 * WHY AUC AND NOT "COMPARE THE MEDIANS". Two medians tell you nothing about how much the
 * two distributions interleave, and interleaving is the whole question — a threshold lives
 * in the overlap or it lives nowhere. The AUC used here is the probability of superiority,
 * i.e. the Mann-Whitney U statistic normalised onto [0, 1]:
 *
 *     auc(positives, negatives) = P(a random positive > a random negative)
 *                                 + 0.5 * P(they tie)
 *
 * 0.5 means NO separation. Below 0.5 means the populations are INVERTED — the negatives
 * sit above the positives — which is not a bug in this file and is exactly what v1.0
 * measured for Bulgarian top-1 similarity (unanswerable median 0.3887 against answerable
 * 0.3845). A signal that comes back below 0.5 has been measured, and the measurement is
 * the deliverable.
 *
 * ORIENTATION, STATED ONCE SO EVERY CALLER MEANS THE SAME THING BY IT. Throughout this
 * project the POSITIVES are the ANSWERABLE questions and the NEGATIVES are the
 * unanswerable ones, and every candidate signal is oriented "higher = more likely
 * answerable". So a useful signal has AUC > 0.5 and refuses when the value falls BELOW a
 * threshold.
 *
 * MISSING VALUES ARE NOT DROPPED. A signal that could not be computed for a question —
 * no vector row came back at all, the lexical arm matched nothing — is the weakest
 * possible evidence that the question is answerable, not an absent observation. Dropping
 * those rows would quietly delete the population a refusal gate exists to catch. `null`
 * and `undefined` are therefore mapped to -Infinity, which sorts below every real value
 * and ties with itself.
 *
 * Forcing the process down is banned here: this is a library and the caller owns its own
 * exit path.
 */

/** Missing is not absent — see the docblock. -Infinity sorts below every real value. */
function numeric(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : Number.NEGATIVE_INFINITY;
}

/**
 * The probability of superiority — the Mann-Whitney statistic normalised onto [0, 1].
 *
 * O(|pos| * |neg|), which at 40 x 15 is 600 comparisons and needs no rank-sum cleverness.
 * The naive form is written out because it is the form the definition above states, and
 * a reader can check it against that definition in one pass.
 *
 * @param {Array<number|null|undefined>} positives the ANSWERABLE population
 * @param {Array<number|null|undefined>} negatives the UNANSWERABLE population
 * @returns {number|null} the AUC, or null when either population is empty
 */
export function auc(positives, negatives) {
  const pos = (positives ?? []).map(numeric);
  const neg = (negatives ?? []).map(numeric);
  if (pos.length === 0 || neg.length === 0) return null;
  let total = 0;
  for (const p of pos) {
    for (const n of neg) {
      if (p > n) total += 1;
      else if (p === n) total += 0.5;
    }
  }
  return total / (pos.length * neg.length);
}

/**
 * A deterministic 32-bit PRNG (mulberry32).
 *
 * SEEDED ON PURPOSE. A bootstrap interval computed from `Math.random` is a different
 * number on every run, so a committed baseline file would show a diff for no reason and
 * nobody could reproduce the interval quoted in a summary. `Math.random` is deliberately
 * absent from this file.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Nearest-rank percentile over an already-sorted ascending array. */
function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx];
}

/**
 * A percentile bootstrap 95 % interval for the AUC, resampled with replacement from each
 * population independently.
 *
 * WHY IT IS REPORTED EVERY TIME. At 40 against 15 the interval is WIDE, and its width is
 * the thing that stops an AUC of 0.68 being read as a result. A point estimate with no
 * interval at these sample sizes invites exactly the over-reading this phase's search-space
 * document exists to prevent.
 *
 * @param {Array<number|null|undefined>} positives
 * @param {Array<number|null|undefined>} negatives
 * @param {number} [iters] resamples
 * @param {number} [seed] PRNG seed; the same seed gives byte-identical output
 * @returns {[number, number]|null} [lo, hi], or null when either population is empty
 */
export function bootstrapAucCi(positives, negatives, iters = 2000, seed = 20260901) {
  const pos = (positives ?? []).map(numeric);
  const neg = (negatives ?? []).map(numeric);
  if (pos.length === 0 || neg.length === 0) return null;
  const rand = mulberry32(seed);
  const draws = [];
  for (let i = 0; i < iters; i += 1) {
    const p = new Array(pos.length);
    for (let j = 0; j < pos.length; j += 1) p[j] = pos[Math.floor(rand() * pos.length)];
    const n = new Array(neg.length);
    for (let j = 0; j < neg.length; j += 1) n[j] = neg[Math.floor(rand() * neg.length)];
    draws.push(auc(p, n));
  }
  draws.sort((a, b) => a - b);
  return [percentile(draws, 0.025), percentile(draws, 0.975)];
}

/**
 * min / p25 / median / p75 / max plus `n` and the count of unmeasurable values.
 *
 * `nMissing` is reported separately rather than folded into the quantiles, because
 * "the vector arm returned nothing" and "the vector arm returned something weak" are
 * different statements and a distribution that silently merges them is a distribution
 * nobody can act on.
 */
export function describe(values) {
  const all = values ?? [];
  const real = all.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  return {
    n: all.length,
    nMissing: all.length - real.length,
    min: real[0] ?? null,
    p25: percentile(real, 0.25),
    median: percentile(real, 0.5),
    p75: percentile(real, 0.75),
    max: real[real.length - 1] ?? null,
  };
}

/**
 * The full operating curve for one signal, and the D-15-respecting selection over it.
 *
 * THE DECISION RULE IS CODE, NOT JUDGEMENT — that is the point of this function existing
 * rather than a paragraph of prose beside a table:
 *
 *     best = the threshold maximising unanswerable coverage
 *            SUBJECT TO falseRefusals == 0                      // D-15, a hard ceiling
 *
 * D-15 DEFINES the feasible region and BINDS D-14. D-14 (a wrong answer costs more than an
 * unnecessary refusal — the buyer acts on the answer and answers to НАП) breaks ties WITHIN
 * that region; it never widens it. A signal that refuses even one question whose answer is
 * in the documents is not shipped, however much of the negative population it catches. UAT
 * scenario 12 already showed what a refusal on a valid Bulgarian question looks like in
 * front of a person.
 *
 * The refusal rule is `value < threshold`, so the swept candidates are the observed values
 * themselves plus one point above the maximum: at `threshold = v` every row strictly below
 * `v` refuses, which enumerates every distinct partition the rule can produce.
 *
 * @param {Array<number|null|undefined>} answerable   the FALSE-REFUSAL arm
 * @param {Array<number|null|undefined>} unanswerable the coverage arm
 * @returns {{ curve: Array<{threshold:number, coverage:number, coverageRate:number,
 *             falseRefusals:number, falseRefusalRate:number}>,
 *            best: {threshold:number|null, coverage:number, coverageRate:number,
 *                   falseRefusals:number} }}
 */
export function operatingCurve(answerable, unanswerable) {
  const ans = (answerable ?? []).map(numeric);
  const unans = (unanswerable ?? []).map(numeric);
  const observed = [...new Set([...ans, ...unans])].filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  // One candidate above the maximum, so "refuse everything measurable" is on the curve and
  // its false-refusal cost is visible rather than implied. A signal that only reaches full
  // coverage there has told you it refuses the answerable population too.
  const candidates = observed.length > 0 ? [...observed, observed[observed.length - 1] + 1e-9] : [0];

  const curve = candidates.map((threshold) => {
    const coverage = unans.filter((v) => v < threshold).length;
    const falseRefusals = ans.filter((v) => v < threshold).length;
    return {
      threshold,
      coverage,
      coverageRate: unans.length ? coverage / unans.length : 0,
      falseRefusals,
      falseRefusalRate: ans.length ? falseRefusals / ans.length : 0,
    };
  });

  // The feasible region is `falseRefusals === 0`. It is never empty: a threshold at or
  // below the minimum observed value refuses nobody, which scores zero coverage and is
  // exactly the "no signal separates" answer stated as a number.
  const feasible = curve.filter((p) => p.falseRefusals === 0);
  let best = { threshold: null, coverage: 0, coverageRate: 0, falseRefusals: 0 };
  for (const point of feasible) {
    // Strict `>` keeps the LOWEST threshold that achieves the maximum coverage, which is
    // the most conservative member of the tied set — D-14 breaking a tie inside the region.
    if (point.coverage > best.coverage) {
      best = {
        threshold: point.threshold,
        coverage: point.coverage,
        coverageRate: point.coverageRate,
        falseRefusals: point.falseRefusals,
      };
    }
  }
  return { curve, best };
}

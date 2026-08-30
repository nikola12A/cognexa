/**
 * The statistical arithmetic the Phase 5 gate is reported with. EVAL-01.
 *
 * PURE, AND DEPENDENCY-FREE ON PURPOSE. This module pulls in nothing at all — not
 * node builtins, not a stats package. That is not minimalism for its own sake: the
 * milestone closes on the number these three functions produce, so this is the one
 * place in the repository where the arithmetic has to be auditable by reading it. A
 * dependency here would move the audit into somebody else's changelog. `n = b + c` is
 * at most 40 in this project, so `C(n, i) * 0.5^n` is exactly representable in double
 * precision and no library is warranted for the exact conditional test either.
 *
 * WHY EXACT AND NOT CHI-SQUARE. With `n = b + c` well under 25, the chi-square
 * approximation is not appropriate. The exact conditional (binomial) form is the
 * primary p-value because it is what `research/PITFALLS.md` § 0.4 used to compute the
 * committed "minimum b required" table this phase plans against; switching to mid-p
 * after seeing the data would be moving the goalposts. `pMid` is computed and returned
 * alongside it so that both are reported from the first run rather than one of them
 * being reached for later.
 *
 * THE OPERATIVE FACT (PITFALLS § 0.4). Reaching the gate needs a net of +7 (23 -> 30).
 * At net +7 the result is statistically real only if AT MOST ONE question regresses:
 * `b = 8, c = 1` gives p = 0.039, while `b = 9, c = 2` gives p = 0.065 — the same
 * headline `30/40`, the same "gate: pass", and not distinguishable from noise. That
 * pair of numbers is the entire reason EVAL-01 forbids reporting a bare `0.750`.
 *
 * Pinned by `tests/stats.test.mjs` against the values PITFALLS.md committed, including
 * an anti-vacuity assertion that fails if any of this degenerates to a constant.
 */

/**
 * Exact two-sided McNemar on the discordant pairs of a PAIRED before/after run.
 *
 * @param {number} b questions that went miss -> hit
 * @param {number} c questions that went hit  -> miss
 * @returns {{ b: number, c: number, n: number, p: number, pMid: number }}
 *   `p` is the exact two-sided conditional p-value; `pMid` the mid-p variant.
 *
 * The concordant pairs — questions that hit both times or missed both times — carry no
 * information about the direction of the change and are deliberately not arguments.
 */
export function mcnemarExact(b, c) {
  const n = b + c;
  if (n === 0) return { b, c, n, p: 1, pMid: 1 };
  const x = Math.min(b, c);
  let pmf = Math.pow(0.5, n); // P(X = 0)
  let cdf = pmf; // P(X <= 0)
  let pmfAtX = x === 0 ? pmf : 0;
  for (let i = 1; i <= x; i++) {
    pmf = (pmf * (n - i + 1)) / i; // C(n,i) 0.5^n from C(n,i-1) 0.5^n
    cdf += pmf;
    if (i === x) pmfAtX = pmf;
  }
  return { b, c, n, p: Math.min(1, 2 * cdf), pMid: Math.min(1, 2 * (cdf - 0.5 * pmfAtX)) };
}

/**
 * Wilson score interval for a binomial point estimate.
 *
 * Reported beside every recall figure because a reader will otherwise assume the number
 * is precise. At n = 40 it is not: 23/40 is [0.422, 0.715] and 30/40 is [0.598, 0.858],
 * and those two intervals OVERLAP on [0.598, 0.715]. Read as two independent samples,
 * the baseline and the gate are indistinguishable — which is exactly why the paired
 * McNemar figure above, and not the interval, is what carries the claim.
 *
 * Wilson rather than the normal-approximation ("Wald") interval: Wald has abysmal
 * coverage at small n and produces bounds outside [0, 1] near the ends.
 *
 * @param {number} hits successes
 * @param {number} n trials
 * @param {number} [z] normal quantile; the default is the two-sided 95% value
 * @returns {[number, number]} lower and upper bound, clamped to [0, 1]
 */
export function wilson(hits, n, z = 1.959964) {
  const p = hits / n, d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/**
 * EVAL-05 — the hub-chunk histogram: how many of the run's top-`k` slots each chunk took.
 *
 * WHAT IT IS FOR. Retrieval can look healthy in aggregate while a handful of chunks
 * absorb most of the slots, which caps recall no matter what else improves. The v1.0
 * measurement to beat: chunk 37 of `prilojenie-6` took rank 1 for 11 of 68 questions
 * and a top-5 slot for 20 of 68, and only 34 of 60 chunks ever reached rank 1. A
 * lexical arm with no IDF at all can make that worse, so the histogram is reported on
 * every scored run, before and after, and it is how you find out which lever moved it.
 *
 * Keyed on `contentSha256` and never on a row uuid: `replaceChunks` re-inserts with
 * fresh uuids on every reprocess, so a uuid-keyed histogram would compare two runs by
 * identifiers that changed for reasons having nothing to do with retrieval.
 *
 * @param {Array<{ results?: Array<{ rank?: number, contentSha256: string,
 *                 documentTitle?: string|null, chunkIndex?: number, excerpt?: string }> }>} records
 * @param {number} k the cutoff; only results at rank <= k are counted
 * @returns {Array<{ contentSha256: string, count: number, documentTitle: string|null,
 *                   chunkIndex: number|null, excerpt: string|null }>} top 5, count descending
 */
export function hubHistogram(records, k) {
  const byHash = new Map();
  for (const record of records ?? []) {
    for (const result of record?.results ?? []) {
      if (typeof result?.rank === 'number' && result.rank > k) continue;
      const hash = result?.contentSha256;
      if (typeof hash !== 'string' || hash.length === 0) continue;
      const existing = byHash.get(hash);
      if (existing) {
        existing.count += 1;
      } else {
        byHash.set(hash, {
          contentSha256: hash,
          count: 1,
          documentTitle: result.documentTitle ?? null,
          chunkIndex: result.chunkIndex ?? null,
          excerpt: result.excerpt ?? null,
        });
      }
    }
  }
  // Ties broken on the hash so the histogram is a deterministic function of its input —
  // the same discipline HARN-04 applies to the retrieval ordering itself. Without it a
  // two-run comparison could report a "changed" hub list that only reordered equals.
  return [...byHash.values()]
    .sort((a, z) => z.count - a.count || (a.contentSha256 < z.contentSha256 ? -1 : 1))
    .slice(0, 5);
}

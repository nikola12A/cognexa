import type { RetrievedChunk } from './types';

/**
 * REFUSE-02 — THE refusal decision, as one pure function.
 *
 * PURE, AND THE PURITY IS THE REQUIREMENT RATHER THAN A STYLE PREFERENCE. Nothing
 * guarded to the server runtime is imported, no configuration module is read, no ambient
 * environment variable is consulted, no I/O of any kind is performed — and the single
 * import is an `import type`, therefore erased at runtime. Two things follow, and both
 * are the point.
 *
 * (The names of the things this file must not contain are deliberately absent from it:
 * `tests/relevance.test.mjs` enforces their absence by scanning this source, and a
 * docblock that spelled them out would fail that scan while describing why it should
 * pass. Resolved in the stronger form — they appear zero times, so no careless
 * copy-paste can introduce one either. This is occurrence #21 of the
 * prescribed-text-defeats-its-own-grep defect; see `deferred-items.md`.)
 *
 *   - The judgement is unit-testable offline with no database, no credential and no
 *     bundler. `tests/relevance.test.mjs` runs under plain `node --test`.
 *   - Swapping the signal that drives gate 1 is a change to THIS FILE and nothing else.
 *     Before this existed, the judgement was an inline `results.length === 0` in
 *     `app/api/chat/route.ts`, so every future signal was a route edit — and a route
 *     that has to be edited to change a threshold is a route whose ordering guarantees
 *     get re-litigated every time.
 *
 * WHY THE BODY IS AS SMALL AS IT IS, AND WHY THAT IS A MEASUREMENT RATHER THAN A STUB.
 * Plan 05-12 measured four candidate refusal signals side by side over 78 questions in
 * four populations — 50 answerable (the false-refusal arm) against 28 unanswerable — with
 * full operating curves and seeded bootstrap intervals. `eval/baselines/refusal-signals.json`
 * and `05-REFUSAL.md` are the committed record. The result:
 *
 *     s1_top1_similarity   AUC 0.4993  [0.362, 0.634]   coverage 1/28   BG AUC 0.4661
 *     s2_top1_lexical      AUC 0.4346  [0.298, 0.581]   coverage 0/28
 *     s3_arm_agreement     AUC 0.4086  [0.289, 0.534]   coverage 0/28
 *     s4_term_coverage     AUC 0.3532  [0.217, 0.507]   coverage 0/28
 *
 * Three of the four buy ZERO unanswerable coverage at D-15's hard ceiling of zero false
 * refusals. The fourth is S1, the CONTROL, whose interval contains 0.5, whose entire
 * coverage is one English question resting on a similarity gap of 0.021, and whose only
 * lever is `MIN_SIMILARITY` — which D-17 fixes at 0.16 and forbids raising to make a gate
 * fire. So no signal ships, and this function makes exactly the judgement gate 1 already
 * made.
 *
 * THAT IS NOT THE SAME AS DOING NOTHING. Deleting gate 1 would make the generation model
 * the only refusal net BY ARCHITECTURE rather than by measurement, and the difference
 * between those two sentences is the whole of `REFUSE-04`. Gate 1 stays, it keeps its
 * position above both the model call site and the API-key pre-flight, and the seam that
 * a future signal needs now exists.
 *
 * GATE 2 IS UNTOUCHED. The model's own abstention marker is measured 6/6 in both
 * languages on the real corpus and is the only working net. This is a cheap
 * short-circuit for the obvious case, never a replacement for it.
 *
 * `queryTerms` IS DELIBERATELY UNUSED TODAY AND DELIBERATELY PRESENT. S4 — query-term
 * coverage, the only candidate independent of the ranking — needs it, and adding a
 * parameter later is a change at the call site, which is precisely the route edit this
 * file exists to make unnecessary. The seam is complete now or it is not a seam.
 */

/**
 * Why a refusal happened. The value travels to three places: the structured log line,
 * the `data-refusal` frame the client reads, and any future assertion script.
 *
 * Only `no-rows` is returned by the shipped implementation. The other four are RESERVED
 * — declared, documented, and unreachable until the signal that would produce them is
 * measured to separate the populations at zero false refusals. They are listed in
 * `RESERVED_RELEVANCE_REASONS` below and `tests/relevance.test.mjs` asserts both halves:
 * that nothing returns them, and that this file explains each one. A union member nobody
 * explained is dead code wearing an extension point's clothes.
 */
export type RelevanceReason =
  /** Retrieval returned nothing at all after the similarity floor. The only shipped reason. */
  | 'no-rows'
  /** RESERVED — S3. Neither arm's top-K agrees on any chunk, so the two retrieval
   *  mechanisms found nothing in common. Measured AUC 0.4086; buys zero coverage. */
  | 'no-consensus'
  /** RESERVED — S2. The lexical arm scored the best row below a calibrated floor.
   *  Measured AUC 0.4346; buys zero coverage, and it is the signal that fails hardest on
   *  paraphrased and conceptual questions, which is the population D-15 forbids
   *  over-refusing. */
  | 'weak-lexical'
  /** RESERVED — S4. Too few of the question's normalised terms appear anywhere in the
   *  retrieved set. Measured AUC 0.3532 unweighted, 0.3282 IDF-weighted; both below 0.5,
   *  i.e. inverted. */
  | 'weak-coverage'
  /** RESERVED — Phase 6 (SCOPE-05). The request named a client scope that contains no
   *  documents, so there is nothing to answer from and no retrieval is worth running.
   *  This is a scoping fact rather than a relevance signal, and it cannot be measured
   *  until per-client scoping exists. */
  | 'empty-scope';

export type RelevanceVerdict =
  | { answerable: true }
  | { answerable: false; reason: RelevanceReason };

/** The reasons the shipped implementation can actually return. */
export const SHIPPED_RELEVANCE_REASONS = ['no-rows'] as const satisfies readonly RelevanceReason[];

/** Declared, documented above, and returned by nothing — see the docblock on
 *  `RelevanceReason`. Adding a signal means moving a member from this list to the one
 *  above in the same change that implements it. */
export const RESERVED_RELEVANCE_REASONS = [
  'no-consensus',
  'weak-lexical',
  'weak-coverage',
  'empty-scope',
] as const satisfies readonly RelevanceReason[];

/**
 * Can the retrieved context answer this question?
 *
 * @param results    the fused, floor-filtered retrieval result, exactly as the route
 *                   received it from `searchChunks`. Read-only: the route hands the same
 *                   array to `buildRagPrompt` on the next line.
 * @param queryTerms the question's normalised lexical terms, from the same
 *                   `normalizeForLexical` that wrote `chunks.content_norm`. Unused
 *                   today; see the docblock.
 */
export function judgeRelevance(
  results: readonly RetrievedChunk[],
  queryTerms: readonly string[],
): RelevanceVerdict {
  // Nothing cleared the floor, so there is no context to ground an answer in and no
  // judgement to make beyond that. This is the whole of the shipped gate.
  if (results.length === 0) return { answerable: false, reason: 'no-rows' };

  // Everything else is answerable, BY MEASUREMENT. Each of the four candidate signals
  // that could refuse here was swept over every observed threshold, and every one of
  // them costs at least one false refusal on the 50-question answerable arm before it
  // catches a single unanswerable question. D-15 makes that trade unavailable, and D-14
  // — a wrong answer costs more than an unnecessary refusal — breaks ties INSIDE the
  // feasible region rather than widening it. Refusing here would be a preference wearing
  // a measurement's clothes.
  //
  // `queryTerms` is where the S4 branch attaches when a corpus large enough to separate
  // the populations exists. It is referenced here so the parameter is not mistaken for
  // an oversight by a reader or removed by a tidying pass.
  void queryTerms;
  return { answerable: true };
}

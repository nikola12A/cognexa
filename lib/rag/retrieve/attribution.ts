/**
 * FUSE-04 — the arm-attribution rule, in ONE place.
 *
 * WHY THIS IS A SHARED MODULE AND NOT A HELPER INSIDE THE PAGE. `/search` shows the
 * operator which arm produced a row; plan 05-13's evaluation counts how many rows each
 * arm produced. If those two answers are computed by two functions they will disagree,
 * and the disagreement will be discovered while looking at a tuning result — the worst
 * possible moment, because it is indistinguishable from the tuning having done something.
 * The page and the number read the same eleven lines below.
 *
 * PURE BY CONSTRUCTION. The only import is a TYPE, erased at compile time, so this file
 * is safe to import from a client component: it can never drag the service-role database
 * client into a browser bundle. Do not add a runtime import here.
 *
 * WHAT `fusion-only` IS FOR, and it is the reason this file exists at all. It counts the
 * rows that reached the fused top-k WITHOUT either arm ranking them in its own top-k —
 * that is, the rows fusion itself produced. A `fusion-only` count of zero, with recall
 * unchanged, is the exact signature of "this is the vector arm with extra steps", which
 * is the failure the phase's Success Criterion 2 exists to detect. The count is only
 * meaningful if it is computed the same way everywhere, hence this file.
 *
 * READ 05-10's MEASUREMENT BEFORE INTERPRETING A RESULT FROM THIS FUNCTION. On the frozen
 * forty questions, at the declared parameters, ZERO `lexical-only` rows reached the top
 * five — not one, across all forty. That is a measured property of reciprocal rank fusion
 * at these parameters, not a defect in this rule: a row both arms merely noticed at their
 * worst ranks out-scores a row one arm ranked first. So a page full of `и двата` badges is
 * the expected picture, and it is the finding rather than a bug in the display.
 */

import type { RetrievedChunk } from './types';

/**
 * Which arm or arms are responsible for a row appearing where it does.
 *
 * The four values are exhaustive and mutually exclusive, which is what makes them
 * countable: every row in a fused list gets exactly one.
 */
export type ArmAttribution = 'lexical-only' | 'vector-only' | 'both' | 'fusion-only';

/**
 * The default `k`. Five, because `recall@5` is the phase's declared metric and the number
 * on the page has to be the number in the evaluation. A caller measuring at another depth
 * passes its own; nothing here assumes five.
 */
export const ATTRIBUTION_K = 5;

/**
 * Attribute one fused row to the arm or arms that ranked it inside their own top `k`.
 *
 * A null rank means the arm did not return this chunk AT ALL within its declared depth —
 * which is a different statement from "returned it at a poor rank", and the two are
 * deliberately collapsed here: both mean "this arm's own top-k does not contain this row".
 * The distinction is still visible on the page, where a null prints as an em-dash and a
 * poor rank prints as its number.
 *
 * `fusion-only` is therefore reachable in two ways: both arms returned the row outside
 * their top-k, or — impossible through the deployed SQL, whose full outer join guarantees
 * at least one arm has every row, but reachable through a hand-built object — neither arm
 * returned it. Both mean the same thing for counting purposes, so neither is a special
 * case.
 */
export function attributeArm(
  row: Pick<RetrievedChunk, 'lexicalRank' | 'semanticRank'>,
  k: number = ATTRIBUTION_K,
): ArmAttribution {
  // A non-positive or fractional k would make EVERY row `fusion-only`, and that value is
  // read as evidence that fusion is contributing. A silently wrong zero here would be
  // reported as a finding, so it fails loudly instead.
  if (!Number.isInteger(k) || k < 1) {
    throw new RangeError(
      `attributeArm: k must be a positive integer, received ${String(k)}. Every row would ` +
        'otherwise be attributed to fusion, and that count is read as evidence.',
    );
  }

  const inLexical = row.lexicalRank !== null && row.lexicalRank <= k;
  const inVector = row.semanticRank !== null && row.semanticRank <= k;

  if (inLexical && inVector) return 'both';
  if (inLexical) return 'lexical-only';
  if (inVector) return 'vector-only';
  return 'fusion-only';
}

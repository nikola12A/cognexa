/**
 * FUSE-03 — the reference implementation of the fusion `search_chunks_hybrid` computes.
 *
 * PURE, AND WITH NO IMPORTS AT ALL. That is a property, not an accident: the fusion
 * arithmetic otherwise exists only inside a hosted database, where testing it costs
 * credentials and a network round trip. Fifteen lines with no dependencies can be
 * exercised on every `npm test`, offline, and cannot drag a service-role client into a
 * browser bundle by transitive import.
 *
 * IT IS NOT THE PRODUCTION PATH AND MUST NOT BECOME ONE. `0003_hybrid_search.sql` owns
 * the fusion, because Phase 6 needs exactly one predicate location in which to enforce
 * per-client scoping. This file exists so that migration has a regression test which does
 * not need a database — `tests/rrf.test.mjs` pins the two together against a real
 * recorded RPC result, which is the only thing that makes a second implementation safe.
 *
 * THE ONE DELIBERATE ASYMMETRY. The SQL breaks ties on `(document_id, chunk_index)` — the
 * declared RETRIEVAL_TIEBREAK — and this function only ever receives ids, so it breaks
 * ties on `id`. Widening the signature to carry document and chunk keys purely to match a
 * tiebreak would buy no test value, so the limitation is stated instead of hidden, and
 * the agreement test compares ordering only among rows whose fused scores differ.
 */

/** One arm's placement for one candidate. `rank` is 1-based, exactly as SQL's
 *  `row_number()` produces it. */
export type ArmRank = { id: string; rank: number };

export type FusedRow = {
  id: string;
  lexicalRank: number | null;
  semanticRank: number | null;
  fused: number;
};

/**
 * Reciprocal rank fusion: each arm contributes `1 / (k + rank)`, and an arm that did not
 * return the candidate contributes exactly `0`.
 *
 * Zero and not a penalty, and the union and not the intersection — those two choices are
 * the whole of what fusion is. A row present in only one arm survives; the alternative
 * can merely reorder the rows both arms already agreed on.
 */
export function fuseRrf(
  lexical: readonly ArmRank[],
  semantic: readonly ArmRank[],
  k: number,
): FusedRow[] {
  const lex = new Map(lexical.map((r) => [r.id, r.rank]));
  const vec = new Map(semantic.map((r) => [r.id, r.rank]));
  const ids = new Set([...lex.keys(), ...vec.keys()]); // union == FULL OUTER JOIN
  return [...ids]
    .map((id) => {
      const lr = lex.get(id) ?? null;
      const sr = vec.get(id) ?? null;
      return {
        id,
        lexicalRank: lr,
        semanticRank: sr,
        fused: (lr === null ? 0 : 1 / (k + lr)) + (sr === null ? 0 : 1 / (k + sr)),
      };
    })
    .sort((a, b) => b.fused - a.fused || a.id.localeCompare(b.id));
}

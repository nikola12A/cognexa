import { EMBED_BATCH_MAX_INPUTS, EMBED_BATCH_MAX_TOKENS, EMBED_MAX_INPUT_TOKENS } from '../config';
import { RagError } from '../errors';
import { MESSAGES } from '../messages';
import { countTokens } from '../text/tokens';

/**
 * Splits an input array into request batches, budgeted by TOKENS first and input
 * count second. Returns arrays of INDICES into the original array, never the
 * strings themselves, so the caller can map results back positionally.
 *
 * Pure on purpose: this is the piece most likely to be wrong and the only piece
 * that can be tested without spending money.
 */
export function planBatches(texts: readonly string[]): number[][] {
  const batches: number[][] = [];
  let current: number[] = [];
  let tokens = 0;

  texts.forEach((text, i) => {
    const n = countTokens(text);
    // D-08: fail loudly rather than let the API silently truncate at 8192.
    // CHUNK_MAX_TOKENS is 800, so this can only fire if chunking regresses —
    // which is exactly why it is worth asserting. The technical numbers go to
    // the log; the user gets the Bulgarian copy.
    if (n > EMBED_MAX_INPUT_TOKENS) {
      console.error(
        '[EMBEDDING] input over budget',
        `index ${i}`,
        `${n} tokens`,
        `limit ${EMBED_MAX_INPUT_TOKENS}`,
      );
      throw new RagError('EMBEDDING', MESSAGES.embeddingChunkTooLarge);
    }
    if (
      current.length > 0 &&
      (current.length >= EMBED_BATCH_MAX_INPUTS || tokens + n > EMBED_BATCH_MAX_TOKENS)
    ) {
      batches.push(current);
      current = [];
      tokens = 0;
    }
    current.push(i);
    tokens += n;
  });

  if (current.length > 0) batches.push(current);
  return batches;
}

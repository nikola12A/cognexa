import 'server-only';
import { EMBEDDING_DIMS, EMBEDDING_MODEL } from '../config';
import { RagError } from '../errors';
import { MESSAGES } from '../messages';
import { planBatches } from './batch';
import { openaiClient } from './client';

export { composeEmbedText } from './compose';
export { planBatches } from './batch';

/**
 * Embeds N texts and returns N vectors, positionally aligned with the input.
 *
 * Three assertions guard the one failure this phase cannot survive: a corpus where
 * every chunk carries a FOREIGN vector. That reads exactly like "the embedding model
 * is bad at Bulgarian" during the exit gate, with no error anywhere.
 *
 * Retry/backoff is the SDK's (maxRetries = EMBED_MAX_RETRIES): it already retries
 * 408/409/429/5xx and connection errors with exponential backoff and honours
 * Retry-After. A hand-rolled loop that ignores Retry-After gets rate-limited harder.
 */
export async function embedTexts(texts: readonly string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const client = openaiClient();
  const out = new Array<number[]>(texts.length);

  for (const batch of planBatches(texts)) {
    let res;
    try {
      res = await client.embeddings.create({
        model: EMBEDDING_MODEL,
        input: batch.map((i) => texts[i]),
        // Explicit even though 1536 is -small's native size: the D-21 escape hatch
        // (swap to text-embedding-3-large @ dimensions 1536) then changes ONE
        // constant instead of adding a parameter under gate pressure. The API
        // re-normalises when `dimensions` is used; manual truncation would not.
        dimensions: EMBEDDING_DIMS,
      });
    } catch (err) {
      console.error('[EMBEDDING] embeddings.create failed', err);
      throw new RagError('EMBEDDING', MESSAGES.embeddingFailed, err);
    }

    if (res.data.length !== batch.length) {
      console.error('[EMBEDDING] length mismatch', `sent ${batch.length}`, `got ${res.data.length}`);
      throw new RagError('EMBEDDING', MESSAGES.embeddingFailed);
    }

    for (const item of res.data) {
      // Map by `index`, NEVER by array position. If the API ever reorders, a
      // positional pairing hands every chunk someone else's vector, silently.
      const target = batch[item.index];
      if (target === undefined || item.embedding.length !== EMBEDDING_DIMS) {
        console.error('[EMBEDDING] bad item', `index ${item.index}`, `dims ${item.embedding?.length}`);
        throw new RagError('EMBEDDING', MESSAGES.embeddingFailed);
      }
      out[target] = item.embedding;
    }
  }

  if (out.some((v) => v === undefined)) {
    console.error('[EMBEDDING] hole in the result array');
    throw new RagError('EMBEDDING', MESSAGES.embeddingFailed);
  }
  return out;
}

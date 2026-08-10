import { Tiktoken } from 'js-tiktoken/lite';
import cl100k_base from 'js-tiktoken/ranks/cl100k_base';

/**
 * Token counting for CHUNK-01, using the tokenizer `text-embedding-3-small`
 * actually uses (`TOKENIZER_ENCODING` = cl100k_base).
 *
 * A character estimate cannot substitute: Bulgarian measures ~2.1 chars/token
 * against English's ~4.5, so a character-sized splitter yields Bulgarian chunks
 * roughly 2.1x coarser than English ones — degrading exactly the language this
 * product must serve, silently.
 *
 * Module-level singleton. Constructing the rank table costs a measured 133 ms; per-request
 * construction would pay it on every document. The main `js-tiktoken` entry inlines
 * all six rank tables (5.4 MB) — the subpath imports above pull only cl100k (1.06 MB),
 * which is what keeps the serverless bundle sane (PITFALLS Pitfall 4).
 */
const encoder = new Tiktoken(cl100k_base);

export function countTokens(text: string): number {
  return encoder.encode(text).length;
}

export function encodeTokens(text: string): number[] {
  return encoder.encode(text);
}

export function decodeTokens(tokens: readonly number[]): string {
  return encoder.decode(tokens as number[]);
}

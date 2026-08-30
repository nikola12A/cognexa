import 'server-only';
import OpenAI from 'openai';
import { EMBED_MAX_RETRIES, EMBED_TIMEOUT_MS } from '../config';
import { RagError } from '../errors';
import { MESSAGES } from '../messages';

/**
 * The ONLY OpenAI client in the codebase, and the only reader of OPENAI_API_KEY —
 * the same one-file-owns-one-secret rule `tenant.ts` applies to the environment
 * variable naming the tenant.
 *
 * `import 'server-only'` turns an accidental client-component import into a build
 * error rather than a leaked API key.
 *
 * The singleton is LAZY, not module-level-eager: an OpenAI instance holds a
 * connection pool and is meant to be reused, but constructing it at import time
 * would make a missing key crash routes that never embed anything.
 */
let client: OpenAI | null = null;

export function openaiClient(): OpenAI {
  if (client) return client;
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new RagError('CONFIG', MESSAGES.embeddingKeyMissing);
  client = new OpenAI({ apiKey, maxRetries: EMBED_MAX_RETRIES, timeout: EMBED_TIMEOUT_MS });
  return client;
}

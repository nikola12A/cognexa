import 'server-only';
import { RagError } from '../errors';
import { MESSAGES } from '../messages';
import { normalizeExtractedText } from '../text/normalize';
import { embedTexts } from './index';

/**
 * D-07. The query is embedded with NO heading prefix (D-05 applies to the corpus
 * only — different code paths on purpose) and MUST pass through the same
 * `normalizeExtractedText` the corpus went through. A curly quote or a soft hyphen
 * in the question would otherwise place it in a different representation from the
 * text it is meant to match, silently.
 */
export async function embedQuery(query: string): Promise<number[]> {
  const normalized = normalizeExtractedText(query);
  if (normalized.trim().length === 0) {
    throw new RagError('VALIDATION', MESSAGES.searchEmptyQuery);
  }
  const [vector] = await embedTexts([normalized]);
  return vector;
}

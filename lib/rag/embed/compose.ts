import { EMBED_HEADING_SEPARATOR } from '../config';

/**
 * D-05. The single cheapest retrieval-quality win in the pipeline: a chunk that
 * reads „срокът е 14 дни" mid-section carries no occurrence of „връщане", so the
 * heading is what makes it findable. `chunks.content` is NEVER modified (D-06) —
 * Phase 4 quotes it verbatim in citations and must not show a synthetic prefix.
 */
export function composeEmbedText(headingPath: string | null, content: string): string {
  const heading = headingPath?.trim();
  return heading ? `${heading}${EMBED_HEADING_SEPARATOR}${content}` : content;
}

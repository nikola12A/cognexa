import { LANGUAGE_CYRILLIC_RATIO } from '../config';

const CYRILLIC = /\p{Script=Cyrillic}/u;
const LATIN = /\p{Script=Latin}/u;

/**
 * D-22 — script-ratio language detection, not a language model.
 *
 * MUST run AFTER the mojibake gate (lib/rag/text/integrity.ts). Mojibake is
 * pure Latin by construction ('Ð'/'Ñ' + cp1252 punctuation), so corrupted
 * Bulgarian would be confidently labelled 'en' and the wrong label would then
 * be persisted for the life of the document.
 *
 * Returns null when the text contains no letters at all — a page of figures is
 * not evidence of either language and must not be forced into one.
 */
export function detectLanguage(text: string): 'bg' | 'en' | null {
  let cyrillic = 0;
  let latin = 0;
  for (const ch of text) {
    if (CYRILLIC.test(ch)) cyrillic++;
    else if (LATIN.test(ch)) latin++;
  }
  const letters = cyrillic + latin;
  if (letters === 0) return null;
  return cyrillic / letters >= LANGUAGE_CYRILLIC_RATIO ? 'bg' : 'en';
}

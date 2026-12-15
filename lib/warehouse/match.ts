import type { Article, Counterparty } from './types';

/**
 * Linking what the AI read off an invoice to records we already have.
 * Deterministic and conservative: a wrong automatic match is worse than none,
 * because the user may not notice it — so below the threshold we return null and
 * the screen asks.
 */

// Unicode-aware word edges: a plain \b is ASCII-only in JS, so „ООД" (Cyrillic) was never stripped
// and „Балкан Фреш" did not match „Балкан Фреш ООД".
const LEGAL_FORMS = /(?<![\p{L}\p{N}])(е?оод|ад|еад|ет|сд|кд|кда|ltd|llc|gmbh|sa|srl)(?![\p{L}\p{N}])/gu;

/** Lower-case words of letters/digits, without quotes, punctuation or legal forms. */
export function normaliseName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[„“"'`«»]/g, '')
    .replace(LEGAL_FORMS, ' ')
    .replace(/[^\p{L}\p{N}%.,]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');

/** By ЕИК (also inside a BG… VAT number), then by exact normalised name. */
export function matchSupplier(
  extracted: { name: string | null; eik: string | null; vatNumber: string | null },
  counterparties: Counterparty[],
): Counterparty | null {
  const eik = digits(extracted.eik) || digits(extracted.vatNumber);
  if (eik) {
    const byEik = counterparties.find((c) => digits(c.eik) === eik || digits(c.vatNumber) === eik);
    if (byEik) return byEik;
  }
  if (extracted.name) {
    const n = normaliseName(extracted.name);
    const byName = counterparties.find((c) => normaliseName(c.name) === n);
    if (byName) return byName;
  }
  return null;
}

/** Tokens for similarity: words ≥ 2 chars; numbers with units kept together (1 л, 400 г, 3%). */
function tokens(s: string): Set<string> {
  const t = normaliseName(s)
    .replace(/(\d)[.,](\d)/g, '$1.$2')
    .replace(/(\d+(?:\.\d+)?)\s*(кг|г|гр|л|мл|бр|%)/g, '$1$2')
    .split(' ')
    .map((w) => w.replace(/[.,]+$/, ''))
    .filter((w) => w.length >= 2 || /\d/.test(w));
  return new Set(t);
}

/** Sørensen–Dice over token sets: 1 = same words, 0 = nothing in common. */
export function nameSimilarity(a: string, b: string): number {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let common = 0;
  for (const t of A) if (B.has(t)) common++;
  return (2 * common) / (A.size + B.size);
}

export const ARTICLE_MATCH_THRESHOLD = 0.6;

/** By barcode first (exact), else the most similar name above the threshold. */
export function matchArticle(
  line: { name: string; barcode: string | null },
  articles: Article[],
): { article: Article; score: number; by: 'barcode' | 'name' } | null {
  const code = digits(line.barcode);
  if (code) {
    const byCode = articles.find((a) => a.barcode && a.barcode === code);
    if (byCode) return { article: byCode, score: 1, by: 'barcode' };
  }
  let best: { article: Article; score: number } | null = null;
  for (const a of articles) {
    const score = nameSimilarity(line.name, a.name);
    if (!best || score > best.score) best = { article: a, score };
  }
  return best && best.score >= ARTICLE_MATCH_THRESHOLD ? { ...best, by: 'name' } : null;
}

/** Map a printed unit onto our unit list; unknown units fall back to „бр.". */
export function normaliseUnit(unit: string | null): string {
  const u = (unit ?? '').toLowerCase().replace(/\.$/, '').trim();
  if (['кг', 'kg', 'килограм', 'килограма'].includes(u)) return 'кг';
  if (['л', 'l', 'литър', 'литра'].includes(u)) return 'л';
  if (['чувал', 'чувала', 'чув'].includes(u)) return 'чувал';
  if (['туба', 'туби'].includes(u)) return 'туба';
  if (['кашон', 'кашона', 'каш', 'кш'].includes(u)) return 'кашон';
  if (['палет', 'палета', 'пал'].includes(u)) return 'палет';
  return 'бр.';
}

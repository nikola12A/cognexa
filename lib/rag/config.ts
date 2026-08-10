/**
 * Every tunable constant for the RAG pipeline lives here.
 * No call site may inline any of these values (PITFALLS Pitfall 1).
 */

export const STORAGE_BUCKET = 'documents';
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB (DOC-06)
export const SIGNED_UPLOAD_TTL_SECONDS = 60 * 60 * 2; // 2 h

export const ALLOWED_MIME_TYPES = {
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'text/markdown': '.md',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
} as const;

export type AllowedMimeType = keyof typeof ALLOWED_MIME_TYPES;

export const ALLOWED_TYPE_LABEL = 'PDF, DOCX, TXT, Markdown';

// Reserved for Phase 3 — declared here so no call site ever inlines them (PITFALLS Pitfall 1).
export const EMBEDDING_MODEL = 'text-embedding-3-small';
export const EMBEDDING_DIMS = 1536;

// ============================================================================
// Phase 2 — Text extraction & chunking (D-12: no call site may inline any of these)
// ============================================================================

// --- Chunking (D-08, D-09). Same numbers for Bulgarian and English, deliberately. ---
export const CHUNK_TARGET_TOKENS = 500;
export const CHUNK_OVERLAP_TOKENS = 75; // 15 % of the target
export const CHUNK_MIN_TOKENS = 40; // a trailing scrap smaller than this is merged back
export const CHUNK_MAX_TOKENS = 800; // hard-window ceiling; far below the 8192 embed cap
export const TOKENIZER_ENCODING = 'cl100k_base'; // the tokenizer text-embedding-3-small uses

// --- Failure gates (D-13, D-14) ---
// 50 sits an order of magnitude below the lowest real page measured (625 chars on a
// partial final page of a 15-page contract) and comfortably above a scanned page whose
// only text layer is a page number — which is exactly the D-13 case.
export const MIN_CHARS_PER_PAGE = 50;
export const MIN_DOCUMENT_CHARS = 100;
// Measured: clean BG/EN/FR all score 0.000 on the bigram test; real UTF-8-read-as-cp1252
// mojibake scores 0.370; a mostly-English document with one corrupt phrase scores 0.065.
// 0.02 sits in that empty band, so there is no false-positive range.
export const MOJIBAKE_REPLACEMENT_MAX_RATIO = 0.05;
export const MOJIBAKE_CYRILLIC_MAX_RATIO = 0.02;

// --- Language (D-22) ---
// 0.2 is defensible because Bulgarian business documents routinely embed Latin product
// names, while English documents essentially never contain 20 % Cyrillic.
export const LANGUAGE_CYRILLIC_RATIO = 0.2;

// --- Lifecycle (D-05, D-03) ---
export const PROCESSING_STALE_AFTER_MS = 10 * 60 * 1000; // 10 min > the 300 s maxDuration
export const DOCUMENTS_POLL_INTERVAL_MS = 2000; // D-03; DocumentList.tsx currently inlines 3000

// --- Structure ---
export const HEADING_MAX_CHARS = 90;
export const HEADING_PATH_MAX_LEVELS = 2;
export const HEADING_PATH_SEPARATOR = ' > ';
export const CHUNK_INSERT_BATCH_SIZE = 200;

// --- Sentence segmentation (D-10) ---
// Measured: Intl.Segmenter output is byte-identical for locales 'bg', 'en' and 'und' —
// V8 does not wire CLDR sentence-break suppression sets into it, so it splits on
// `гр.`, `доц.`, `Prof.` and `excl.` at every locale. These sets ARE the abbreviation
// handling, not a backstop. Do not "fix" this by threading documents.language through.
export const SEGMENTER_LOCALE = 'bg';
// Membership is tested case-insensitively (sentences.ts), because a real document
// capitalises an abbreviation whenever it opens a sentence: `Проф. Иванов`, `Ул. Витоша`.
// Entries are therefore acronyms-free on purpose — `ЕИК` and `ДДС` are NOT listed even
// though they are common, because they are acronyms that TERMINATE a sentence
// ("...без ДДС.") rather than abbreviations that continue one. Listing them merged two
// real sentences into one; see 02-01-SUMMARY.md.
export const BG_ABBREVIATIONS: ReadonlySet<string> = new Set([
  'г', 'гр', 'с', 'ул', 'бул', 'пл', 'кв', 'обл', 'общ', 'ж.к', 'т.е', 'т.н', 'т.нар',
  'лв', 'др', 'проф', 'доц', 'инж', 'арх', 'д-р', 'чл', 'ал', 'т', 'бр', 'стр', 'вкл',
  'напр', 'сл', 'мин', 'макс', 'ср', 'ок', 'изд', 'ред', 'св', 'ап', 'ет', 'бл', 'вх',
  // Inert: the abbreviation regex requires a leading letter, so '№' can never match.
  // Kept so the set reads as the document-domain vocabulary it is.
  '№',
]);
export const EN_ABBREVIATIONS: ReadonlySet<string> = new Set([
  'Mr', 'Mrs', 'Ms', 'Dr', 'Prof', 'Inc', 'Ltd', 'Co', 'vs', 'etc', 'e.g', 'i.e', 'No',
  'Fig', 'approx', 'St', 'Jr', 'Sr', 'Ave', 'Rd', 'Sec', 'Art', 'p', 'pp', 'Vol', 'Ch',
  // Price lists are in scope and always carry these; without them a chunk ends at
  // "1250.50 EUR excl." and the next one starts at "VAT."
  'excl', 'incl',
]);

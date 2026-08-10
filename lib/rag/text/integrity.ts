import {
  MIN_CHARS_PER_PAGE,
  MIN_DOCUMENT_CHARS,
  MOJIBAKE_CYRILLIC_MAX_RATIO,
  MOJIBAKE_REPLACEMENT_MAX_RATIO,
} from '../config';
import { MESSAGES } from '../messages';

/**
 * The two silent-corruption gates (D-13 chars/page, D-14 mojibake).
 *
 * Both failure modes this phase exists to kill are invisible: a scanned PDF
 * extracts to a handful of page numbers, and encoding corruption extracts to
 * plausible-looking Latin gibberish. Neither throws, so neither is caught by
 * anything except an explicit measurement.
 */

// cp1252 image of UTF-8 continuation bytes 0x80–0xBF, computed once at module scope.
const CP1252_CONTINUATION = new Set(
  new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 0x40 }, (_, i) => 0x80 + i)),
);

export type MojibakeReport = { replacementRatio: number; cyrillicMojibakeRatio: number };

/**
 * Two independent measurements, because the two corruptions are disjoint:
 *
 * - `replacementRatio` catches cp1251 bytes decoded as UTF-8 (measured 0.632) —
 *   the legacy-Bulgarian-.txt case.
 * - `cyrillicMojibakeRatio` catches UTF-8 bytes decoded as cp1252 (measured 0.370) —
 *   the classic corruption, which produces exactly ZERO replacement characters.
 *
 * The second is a bigram test, not a "suspicious Latin-1 character" ratio: the naive
 * form scores 0.118 on ordinary French/German and would reject clean documents
 * (PITFALLS Pitfall 8). UTF-8 Cyrillic is always D0/D1 followed by a continuation
 * byte, which reads as 'Ð'/'Ñ' followed by a cp1252 continuation glyph — a pair that
 * effectively never occurs in real Latin-script prose.
 */
export function mojibakeReport(text: string): MojibakeReport {
  const chars = [...text];
  const total = chars.length || 1;
  let replacement = 0;
  let cyrillicMojibake = 0;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    if (c === '\uFFFD' || (c >= '\uE000' && c <= '\uF8FF')) replacement++; // U+FFFD or PUA
    // UTF-8 Cyrillic is always D0/D1 xx; read as cp1252 that is 'Ð'/'Ñ' + continuation.
    if ((c === 'Ð' || c === 'Ñ') && CP1252_CONTINUATION.has(chars[i + 1] ?? ''))
      cyrillicMojibake++;
  }
  return { replacementRatio: replacement / total, cyrillicMojibakeRatio: cyrillicMojibake / total };
}

export type IntegrityVerdict =
  | { ok: true }
  | { ok: false; reason: 'no_text' | 'too_short' | 'mojibake'; message: string; detail: string };

/**
 * Decides whether extracted text is usable at all.
 *
 * `message` is user-facing and lands in `documents.error_message` and the browser.
 * `detail` carries the measurement and belongs on `RagError.cause` / the server log
 * only — it is never rendered.
 *
 * The order of the checks is load-bearing: a scanned PDF is ALSO short in total,
 * so the chars-per-page test must run first or the D-13 case gets the generic
 * "too short" copy instead of the one that tells the user their PDF is a scan.
 */
export function checkExtractionIntegrity(input: {
  text: string;
  pageCount: number | null;
}): IntegrityVerdict {
  const { text, pageCount } = input;
  const chars = text.length;

  // 1. D-13 — a real text layer that averages fewer than MIN_CHARS_PER_PAGE
  //    characters per page is a scan whose only text is page furniture.
  if (pageCount !== null && pageCount > 0 && chars / pageCount < MIN_CHARS_PER_PAGE) {
    return {
      ok: false,
      reason: 'no_text',
      message: MESSAGES.noTextLayer,
      detail: `${chars} chars over ${pageCount} pages`,
    };
  }

  // 2. Pageless formats (DOCX/TXT/MD, D-20) get a whole-document floor instead.
  const trimmed = text.trim().length;
  if (trimmed < MIN_DOCUMENT_CHARS) {
    return {
      ok: false,
      reason: 'too_short',
      message: MESSAGES.emptyDocument,
      detail: `${trimmed} chars after trim, floor is ${MIN_DOCUMENT_CHARS}`,
    };
  }

  // 3. D-14 — encoding corruption. Runs last because it is the most expensive
  //    check and the only one that scans every character.
  const report = mojibakeReport(text);
  if (
    report.replacementRatio > MOJIBAKE_REPLACEMENT_MAX_RATIO ||
    report.cyrillicMojibakeRatio > MOJIBAKE_CYRILLIC_MAX_RATIO
  ) {
    return {
      ok: false,
      reason: 'mojibake',
      message: MESSAGES.mojibake,
      detail:
        `replacement=${report.replacementRatio.toFixed(3)} ` +
        `cyrillic=${report.cyrillicMojibakeRatio.toFixed(3)}`,
    };
  }

  return { ok: true };
}

import type { Citation } from '../chat/types';

const EXCERPT_CLOSE = '</excerpt>';
const BLOCK_CLOSE = '</document_excerpts>';

/**
 * D-24 / CHAT-07 — retrieved content, delimited and labelled as untrusted DATA.
 *
 * TWO independent defences, because one is not enough:
 *
 *  (a) JSON.stringify on every chunk's content. The published guidance this follows: wrap
 *      third-party strings in a JSON object rather than concatenating them into free-form
 *      text, because JSON escaping provides unambiguous delimiters between the untrusted
 *      payload and the surrounding structure, so an attacker cannot close a quote or tag to
 *      "break out". A bare XML wrapper does NOT make a hostile </excerpt> inert; JSON
 *      escaping does. The rule is vendor-independent — it is about the string, not the
 *      model — so the 2026-08-22 provider change does not touch it.
 *  (b) Belt and braces: the two closing tokens are stripped from the content first, so
 *      even a bug in (a) cannot produce a stray closer.
 *
 * The MODEL SEES ORDINALS ONLY. No chunk uuid, no document uuid, ever — an ordinal
 * outside 1..N is trivially detectable, a mangled uuid is not.
 *
 * PLACEMENT IS A RECORDED DEVIATION: the published guidance recommends delivering untrusted
 * content in tool-result blocks rather than a system prompt. D-24 chooses the system prompt
 * because a tool call puts a model round trip in front of the first token. The mitigation is
 * measurement (the committed injection fixture), not architecture. See 04-06-PLAN.md and
 * 04-RESEARCH.md Pattern 9 — both written against the previous generation vendor and neither
 * re-verified against the current one. Re-running the injection fixture is the escalation
 * path if an excerpt is ever obeyed.
 */
function sanitize(content: string): string {
  return content.split(EXCERPT_CLOSE).join(' ').split(BLOCK_CLOSE).join(' ');
}

/** Machine-facing prompt text: an ASCII hyphen and bare numbers. This is NOT the
 *  Bulgarian page label the UI renders — formatPages() in lib/ui/ stays the UI's, and
 *  the two must not be merged. */
function pagesAttr(pageFrom: number | null, pageTo: number | null): string {
  if (pageFrom === null) return 'n/a';
  if (pageTo === null || pageFrom === pageTo) return String(pageFrom);
  return `${pageFrom}-${pageTo}`;
}

export function formatContextBlock(citations: Citation[]): string {
  const elements = citations.map((c) =>
    [
      `<excerpt id="${c.ordinal}" document=${JSON.stringify(c.documentTitle)} pages=${JSON.stringify(
        pagesAttr(c.pageFrom, c.pageTo),
      )} section=${JSON.stringify(c.headingPath ?? '')}>`,
      JSON.stringify(sanitize(c.snippet)),
      EXCERPT_CLOSE,
    ].join('\n'),
  );
  return ['<document_excerpts>', ...elements, BLOCK_CLOSE].join('\n');
}

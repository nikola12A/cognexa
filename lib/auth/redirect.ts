/**
 * The `next` round trip on the password gate: the middleware writes the
 * parameter, the login form reads it back. Both halves live here so the write
 * and the read are unit-tested together and cannot drift apart.
 *
 * No runtime dependencies, deliberately. The writing half executes on the Edge
 * runtime and the reading half executes in the browser inside a client
 * component, so anything reached from this file would have to be safe in both.
 * Pure string inspection is also what makes every rule below directly testable.
 */

/**
 * Where a successful login lands when it carries no usable destination.
 * Matches the root route's own redirect target, so the application holds one
 * answer to "where does a signed-in user start" rather than two.
 */
export const DEFAULT_POST_LOGIN_PATH = '/chat';

/** Appended by the router to its own fetches; it must not survive the round trip. */
const ROUTER_PARAM = '_rsc';

/**
 * Builds the value of the `next` parameter from the request that was blocked.
 * Carrying the query string is the whole point: a session that lapses on
 * /search?q=... must come back to that question, not to an empty field.
 */
export function buildNextParam(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete(ROUTER_PARAM);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/**
 * Returns `candidate` only when it is a same-origin relative path; otherwise
 * returns `fallback`.
 *
 * Accepted shape: one leading slash, then a character that is neither a second
 * slash nor a backslash. Everything else is refused, which covers absolute
 * URLs (including ones carrying an embedded credential), the protocol-relative
 * `//host` form, the backslash spellings browsers normalise into it, and any
 * non-slash scheme such as one that would execute script.
 *
 * Characters at or below U+0020, plus U+007F, are refused outright rather than
 * trimmed away: browsers discard tab, LF and CR while parsing a URL, so a
 * tolerant reading of `/<tab>/host` would hand the browser `//host` back.
 */
export function safeNextPath(
  candidate: string | null | undefined,
  fallback: string = DEFAULT_POST_LOGIN_PATH,
): string {
  if (typeof candidate !== 'string' || candidate.length === 0) return fallback;
  for (let i = 0; i < candidate.length; i++) {
    const code = candidate.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return fallback;
  }
  if (!candidate.startsWith('/')) return fallback;
  if (candidate.startsWith('//') || candidate.startsWith('/\\')) return fallback;
  return candidate;
}

/**
 * Access codes and session tokens. Pure and runtime-agnostic (Web Crypto only), so the
 * middleware, the route handlers and the tests share one implementation. Never import
 * `server-only` here — the middleware imports this file.
 *
 * ACCESS CODES. A person signs in with a code alone, so the code is both "who" and
 * "proof". It is therefore generated, never chosen: 12 symbols from a 32-symbol
 * alphabet = 60 bits, unguessable even with sign-in throttling switched off, and unique
 * across the platform by construction (and by a unique index on its hash). The alphabet
 * leaves out 0/O and 1/I so a code read aloud or typed from paper survives.
 *
 * LOOKUP. A salted password hash cannot be searched for, and a code has no username to
 * find the salt by. Because the code itself carries 60 random bits, a keyed hash
 * (HMAC-SHA256 with a server secret) is the right tool: deterministic, so it can be an
 * index key, and useless to anyone holding the table without the secret.
 *
 * SESSIONS. A stateless signed cookie — `base64url(payload).base64url(hmac)` — carrying
 * the person, the firm, and the epoch the session was issued under. The middleware
 * checks the signature on every request and the person's row (active, epoch) against
 * the database, so a reset or a deactivation ends a session within seconds.
 */

export const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 symbols: no 0 O 1 I
export const CODE_LENGTH = 12;

/** A fresh code, grouped for reading: K7MQ-4XPT-9RWD. 256 % 32 === 0, so no modulo bias. */
export function generateAccessCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  const chars = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

/** What a person typed → the canonical code. Case, spaces and dashes do not matter;
 *  any symbol outside the alphabet makes the input invalid, and '' is returned. */
export function normalizeAccessCode(input: string): string {
  const s = input.toUpperCase().replace(/[\s-]+/g, '');
  if (s.length !== CODE_LENGTH) return '';
  for (const ch of s) if (!CODE_ALPHABET.includes(ch)) return '';
  return s;
}

/** The last group, shown to an admin so they can tell two people's codes apart. */
export function codeHint(code: string): string {
  const n = normalizeAccessCode(code);
  return n ? n.slice(-4) : '';
}

const enc = new TextEncoder();

async function hmac(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s: string): Uint8Array | null {
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** The database key for a code. Labelled, so the same secret never signs two kinds of thing alike. */
export async function codeLookupHash(code: string, secret: string): Promise<string> {
  return hex(await hmac(secret, `cognexa-code-v1:${normalizeAccessCode(code)}`));
}

/** For throttling: a client key (IP) is stored hashed, never raw. */
export async function clientKeyHash(key: string, secret: string): Promise<string> {
  return hex(await hmac(secret, `cognexa-client-v1:${key}`));
}

export type SessionPayload = {
  /** person */ u: string;
  /** firm (tenant) */ t: string;
  /** session epoch it was issued under */ e: number;
  /** expiry, unix seconds */ x: number;
};

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

export async function signSession(p: SessionPayload, secret: string): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify(p)));
  const sig = b64url(await hmac(secret, `cognexa-session-v1:${body}`));
  return `${body}.${sig}`;
}

/** The payload if the signature is valid and the session has not expired, else null. */
export async function verifySession(token: string | undefined, secret: string, now = Date.now()): Promise<SessionPayload | null> {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot !== token.lastIndexOf('.')) return null;
  const body = token.slice(0, dot);
  const expected = b64url(await hmac(secret, `cognexa-session-v1:${body}`));
  if (!timingSafeEqual(expected, token.slice(dot + 1))) return null;
  const raw = fromB64url(body);
  if (!raw) return null;
  let p: SessionPayload;
  try {
    p = JSON.parse(new TextDecoder().decode(raw)) as SessionPayload;
  } catch {
    return null;
  }
  const uuid = /^[0-9a-f-]{36}$/i;
  if (typeof p?.u !== 'string' || !uuid.test(p.u) || typeof p.t !== 'string' || !uuid.test(p.t)) return null;
  if (!Number.isInteger(p.e) || !Number.isInteger(p.x) || p.x * 1000 <= now) return null;
  return p;
}

/** Length-independent, value-constant-time string compare. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

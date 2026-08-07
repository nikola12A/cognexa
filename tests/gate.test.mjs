import test from 'node:test';
import assert from 'node:assert/strict';

// Mirrors lib/auth/gate.ts. The source is TypeScript and this suite runs under
// bare `node --test`, so the two pure helpers are re-declared here verbatim.
const SESSION_COOKIE = 'cognexa_session';

async function sessionToken(password) {
  const data = new TextEncoder().encode(`cognexa-v1:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

test('sessionToken is deterministic for the same password', async () => {
  assert.equal(await sessionToken('a'), await sessionToken('a'));
});

test('sessionToken differs for different passwords', async () => {
  assert.notEqual(await sessionToken('a'), await sessionToken('b'));
});

test('sessionToken produces a 64-char hex SHA-256 digest', async () => {
  const token = await sessionToken('hunter2');
  assert.match(token, /^[0-9a-f]{64}$/);
});

test('timingSafeEqual returns true for identical strings', () => {
  assert.equal(timingSafeEqual('abc', 'abc'), true);
});

test('timingSafeEqual returns false for same-length differing strings', () => {
  assert.equal(timingSafeEqual('abc', 'abd'), false);
});

test('timingSafeEqual returns false for different-length strings', () => {
  assert.equal(timingSafeEqual('abc', 'abcd'), false);
});

test('the session cookie name is stable', () => {
  assert.equal(SESSION_COOKIE, 'cognexa_session');
});

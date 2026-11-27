import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CODE_ALPHABET, codeHint, codeLookupHash, generateAccessCode, normalizeAccessCode, signSession, verifySession,
} from '../lib/auth/codes.ts';
import { guestMayAccess, ownerOnlyPath, permissionLevel } from '../lib/auth/roles.ts';

const SECRET = 'x'.repeat(48);

test('access codes: 12 symbols from the unambiguous alphabet, grouped 4-4-4', () => {
  for (let i = 0; i < 200; i++) {
    const c = generateAccessCode();
    assert.match(c, /^[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}$/);
  }
  assert.equal(CODE_ALPHABET.length, 32);
  for (const ch of '01IO') assert.ok(!CODE_ALPHABET.includes(ch), ch);
});

test('access codes do not repeat (10 000 draws)', () => {
  const seen = new Set();
  for (let i = 0; i < 10_000; i++) seen.add(generateAccessCode());
  assert.equal(seen.size, 10_000);
});

test('typing is forgiving about case, spaces and dashes — and strict about everything else', () => {
  assert.equal(normalizeAccessCode('k7mq-4xpt-9rwd'), 'K7MQ4XPT9RWD');
  assert.equal(normalizeAccessCode(' K7MQ 4XPT 9RWD '), 'K7MQ4XPT9RWD');
  assert.equal(normalizeAccessCode('K7MQ-4XPT-9RW0'), '', 'zero is not in the alphabet');
  assert.equal(normalizeAccessCode('K7MQ-4XPT'), '');
  assert.equal(normalizeAccessCode("'; drop table--"), '');
  assert.equal(codeHint('k7mq-4xpt-9rwd'), '9RWD');
});

test('the lookup hash is keyed: same code + same secret = same hash; another secret = another hash', async () => {
  const a = await codeLookupHash('K7MQ-4XPT-9RWD', SECRET);
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, await codeLookupHash('k7mq 4xpt 9rwd', SECRET));
  assert.notEqual(a, await codeLookupHash('K7MQ-4XPT-9RWD', 'y'.repeat(48)));
});

const P = { u: '11111111-1111-4111-8111-111111111111', t: '00000000-0000-0000-0000-000000000001', e: 0, x: Math.floor(Date.now() / 1000) + 3600 };

test('a signed session verifies and carries the person, firm and epoch', async () => {
  const tok = await signSession(P, SECRET);
  assert.deepEqual(await verifySession(tok, SECRET), P);
});

test('a session with a changed firm, a foreign signature, or no signature is rejected', async () => {
  const tok = await signSession(P, SECRET);
  const [body, sig] = tok.split('.');
  const forged = Buffer.from(JSON.stringify({ ...P, t: '22222222-2222-4222-8222-222222222222' })).toString('base64url');
  assert.equal(await verifySession(`${forged}.${sig}`, SECRET), null, 'switching firm breaks the signature');
  assert.equal(await verifySession(tok, 'z'.repeat(48)), null);
  assert.equal(await verifySession(body, SECRET), null);
  assert.equal(await verifySession('', SECRET), null);
  assert.equal(await verifySession(undefined, SECRET), null);
});

test('an expired session is rejected', async () => {
  const tok = await signSession({ ...P, x: Math.floor(Date.now() / 1000) - 1 }, SECRET);
  assert.equal(await verifySession(tok, SECRET), null);
});

test('roles: staff are the guest permission level; owner and admin are admin', () => {
  assert.equal(permissionLevel('staff'), 'guest');
  assert.equal(permissionLevel('admin'), 'admin');
  assert.equal(permissionLevel('owner'), 'admin');
});

test('the platform console is owner-only; the team page is closed to staff', () => {
  for (const p of ['/platforma', '/api/platform/firms', '/api/platform']) assert.ok(ownerOnlyPath(p), p);
  for (const p of ['/ekip', '/chat', '/platformata-x']) assert.ok(!ownerOnlyPath(p), p);
  assert.equal(guestMayAccess('/ekip', 'GET'), false);
  assert.equal(guestMayAccess('/api/team', 'GET'), false);
  assert.equal(guestMayAccess('/api/team', 'POST'), false);
});

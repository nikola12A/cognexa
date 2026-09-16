import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import {
  resolveScopeIds,
  deriveSharedClientId,
  ClientScopeSchema,
} from '../lib/rag/retrieve/scope.ts';

/**
 * SCOPE-05. The retrieval scope resolver, tested on the arms that must THROW as hard as
 * on the arms that must resolve.
 *
 * The throwing arms are the point of the file. Three of the five real `searchChunks`
 * call sites are `.mjs` evaluation scripts, and `tsconfig.json`'s `include` covers
 * `.ts`/`.tsx` only — so for those three the compiler proves nothing and a thrown error
 * is the only thing standing between a forgotten scope and a search that quietly reads
 * every client the tenant has.
 *
 * NOTHING HERE TOUCHES THE NETWORK. `resolveScopeIds` is pure by design: the resolution
 * of the union to an id array happens in TypeScript, the ENFORCEMENT stays in the SQL
 * predicate, and this file tests the first without needing the second.
 */

const TENANT = '11111111-2222-3333-4444-555555555555';
const SHARED = deriveSharedClientId(TENANT);
const CLIENT_A = 'aaaaaaaa-1111-2222-3333-444444444444';

test('a shared scope resolves to exactly the shared client id', () => {
  const ids = resolveScopeIds({ kind: 'shared' }, SHARED);
  assert.deepEqual(ids, [SHARED]);
});

test('a client scope resolves to the client PLUS the firm-wide shared tier', () => {
  const ids = resolveScopeIds({ kind: 'client', clientId: CLIENT_A }, SHARED);
  // Order is part of the contract: the selected client first, the shared tier second,
  // so a log line reading `[SEARCH] scope client 2` names what was chosen before what
  // was implied. SCOPE-03 / ROADMAP SC3: picking a client never excludes the firm-wide
  // documents, because no selection in the product means "this client and nothing else".
  assert.deepEqual(ids, [CLIENT_A, SHARED]);
});

test('the resolved array is never empty and never carries a duplicate', () => {
  for (const scope of [{ kind: 'shared' }, { kind: 'client', clientId: CLIENT_A }]) {
    const ids = resolveScopeIds(scope, SHARED);
    assert.ok(ids.length > 0, `resolved an EMPTY id array for ${JSON.stringify(scope)} — the SQL ` +
      'predicate would then admit no document at all and every search would return nothing');
    assert.equal(new Set(ids).size, ids.length, 'duplicate id in the resolved scope');
  }

  // The degenerate case a real tenant can reach: the shared row selected AS a client.
  const ids = resolveScopeIds({ kind: 'client', clientId: SHARED }, SHARED);
  assert.deepEqual(ids, [SHARED]);
});

test('an ABSENT scope throws rather than resolving to anything', () => {
  assert.throws(() => resolveScopeIds(undefined, SHARED), /scope/i);
  assert.throws(() => resolveScopeIds(null, SHARED), /scope/i);
});

test('a client scope with no client id throws', () => {
  assert.throws(() => resolveScopeIds({ kind: 'client' }, SHARED), /clientId/);
  assert.throws(() => resolveScopeIds({ kind: 'client', clientId: '' }, SHARED), /clientId/);
});

test('an unknown kind throws — there is no widest-scope arm', () => {
  // `all` is the arm somebody will reach for the first time a search needs to be widened.
  // It must not exist: "search everything" is exactly the behaviour this phase removes,
  // and a resolver that silently accepted an unknown kind would reinstate it by typo.
  assert.throws(() => resolveScopeIds({ kind: 'all' }, SHARED), /kind/);
  assert.throws(() => resolveScopeIds({ kind: '' }, SHARED), /kind/);
});

test('a missing shared client id throws rather than producing a one-element scope', () => {
  assert.throws(() => resolveScopeIds({ kind: 'shared' }, undefined), /shared/i);
  assert.throws(() => resolveScopeIds({ kind: 'client', clientId: CLIENT_A }, ''), /shared/i);
});

test('deriveSharedClientId reproduces the migration derivation exactly', () => {
  // Computed here from first principles rather than copied from the implementation:
  // `0004_clients.sql` defines the id as `uuid_in(md5(tenant || ':shared')::cstring)`,
  // i.e. the 32 hex digits of that digest laid out in 8-4-4-4-12. If the TypeScript and
  // the SQL ever disagree, every scoped search reads a client row that does not exist
  // and returns nothing — silently, because an empty result is also a legal answer.
  const hex = createHash('md5').update(`${TENANT}:shared`).digest('hex');
  const expected = [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');

  assert.equal(deriveSharedClientId(TENANT), expected);
  assert.match(
    deriveSharedClientId(TENANT),
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  );
});

test('the md5 machinery itself is the standard one (the derivation test is not self-referential)', () => {
  // A known published vector. Without it, the test above only proves that two calls to
  // the same hash agree with each other, which they would even if the digest were wrong.
  assert.equal(createHash('md5').update('').digest('hex'), 'd41d8cd98f00b204e9800998ecf8427e');
});

test('deriveSharedClientId rejects a tenant id it cannot derive from', () => {
  assert.throws(() => deriveSharedClientId(undefined), /tenant/i);
  assert.throws(() => deriveSharedClientId(''), /tenant/i);
});

// ------------------------------------------------------- SCOPE-05 on the wire (06-05)

/**
 * The schema `app/api/chat/route.ts` and `app/api/search/route.ts` both parse their body
 * with. It lives in `scope.ts` rather than being written out twice so that these
 * assertions are about the SHIPPED object and not about a copy of it — two hand-maintained
 * copies of a security boundary is how the two routes come to disagree about what a
 * missing scope means.
 *
 * WHAT THESE PROVE AND WHAT THEY DO NOT. They prove the parse. They do not prove that a
 * live POST to either route returns 400 or 404, because `npm run test` runs offline and
 * importing either route file would pull the generation SDK and the service-role client
 * into a unit suite. 06-09 owns the deployed proof and the isolation measurement.
 */
test('an absent scope is a parse failure, not a default', () => {
  // The whole point of 06-05. Until this plan both routes fell back to
  // `clientScope ?? { kind: 'shared' }`, which meant a request that forgot the field and a
  // request that chose the firm-wide tier were the same request. They are not, and a
  // boundary that cannot tell them apart is not a boundary.
  assert.equal(ClientScopeSchema.safeParse(undefined).success, false);
  assert.equal(ClientScopeSchema.safeParse(null).success, false);
});

test('a shared scope parses', () => {
  const parsed = ClientScopeSchema.safeParse({ kind: 'shared' });
  assert.equal(parsed.success, true);
  assert.deepEqual(parsed.data, { kind: 'shared' });
});

test('a client scope parses only with a well-formed uuid', () => {
  assert.equal(ClientScopeSchema.safeParse({ kind: 'client', clientId: CLIENT_A }).success, true);
  // THE REGRESSION THIS TEST EXISTS FOR. The firm-wide shared client id is an md5 digest
  // laid out 8-4-4-4-12, so its RFC version and variant nibbles are effectively random;
  // `z.uuid()` accepts only ~12% of them (measured over 10,000) and would 400 the one
  // client every tenant is guaranteed to have, for roughly seven tenants in eight. The
  // default tenant's id happens to be RFC-valid, which is why the bug was invisible.
  assert.equal(
    ClientScopeSchema.safeParse({ kind: 'client', clientId: deriveSharedClientId(TENANT) }).success,
    true,
    'the derived shared client id must parse — if this fails, the schema is validating RFC version bits the derivation does not produce',
  );
  // A digest whose version nibble (0) and variant nibble (0) are both RFC-invalid, which
  // is the common case rather than the exotic one.
  assert.equal(
    ClientScopeSchema.safeParse({ kind: 'client', clientId: '00000000-0000-0000-0000-000000000000' })
      .success,
    true,
  );
  // A client arm with no id is the shape a half-built request body has. It must be a 400
  // at the boundary rather than a throw from `resolveScopeIds` deeper in — the throw is
  // correct, but it surfaces as a 500 and reads as a server fault.
  assert.equal(ClientScopeSchema.safeParse({ kind: 'client' }).success, false);
  assert.equal(ClientScopeSchema.safeParse({ kind: 'client', clientId: 'not-a-uuid' }).success, false);
});

test('there is no arm meaning every client', () => {
  // The same property `resolveScopeIds` asserts, enforced one layer earlier so the widest
  // scope cannot even be NAMED on the wire.
  assert.equal(ClientScopeSchema.safeParse({ kind: 'all' }).success, false);
  assert.equal(ClientScopeSchema.safeParse({ clientId: CLIENT_A }).success, false);
});

test('a parsed wire scope is directly resolvable — no adapter between the two', () => {
  // If these ever needed a conversion step, that step would be a third place the union's
  // shape is written down and the first place it could drift.
  const parsed = ClientScopeSchema.parse({ kind: 'client', clientId: CLIENT_A });
  assert.deepEqual(resolveScopeIds(parsed, SHARED), [CLIENT_A, SHARED]);
});

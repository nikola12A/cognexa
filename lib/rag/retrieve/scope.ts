import { createHash } from 'node:crypto';
import { z } from 'zod';

/**
 * The retrieval scope: its type, and the one place the union is turned into the id array
 * the SQL predicate consumes.
 *
 * Pure. Deliberately NO `server-only` here, exactly as `retrieve/types.ts` is structured,
 * so a client component can `import type { ClientScope }` without dragging the
 * service-role Supabase client into its bundle. Nothing below reads a row or opens a
 * socket.
 */

/**
 * SCOPE-05. The retrieval scope. REQUIRED everywhere — a union rather than an id that can
 * be left off, because "no client selected" must be a value the compiler forces every call
 * site to construct. An optional client-id field is the bug; this union is the fix.
 *
 * WHY A UNION AND NOT `clientId: string | null`:
 *   - `null` and "forgot to pass it" are indistinguishable at a `JSON.parse` boundary.
 *     `{ kind: 'shared' }` is not — it can only arrive because somebody wrote it.
 *   - A union forces every branch to handle both arms, and `tsc`'s exhaustiveness checking
 *     catches a third arm added later instead of letting it fall into a default.
 *   - It reads as a CHOICE at the call site rather than an ABSENCE.
 */
export type ClientScope = { kind: 'shared' } | { kind: 'client'; clientId: string };

/**
 * SCOPE-05 ON THE WIRE. The same union, as the thing an HTTP body is parsed with.
 *
 * REQUIRED, with no `.optional()` and no `.nullish()`. 06-04 shipped this schema optional
 * in both route files for exactly one plan — nothing sent the field until now, and
 * 400-ing every chat request for a wave would have broken the live product — with a
 * `?? { kind: 'shared' }` at each call site and a comment naming 06-05 as the plan that
 * deletes the fallback. This is that deletion. An absent scope is now a 400.
 *
 * WHY IT LIVES HERE RATHER THAN IN EACH ROUTE. Two route handlers parse it and both then
 * hand the result to `resolveScopeIds` below. Written out twice, the two copies are free
 * to disagree about what a missing field means — and the failure that produces is one
 * route quietly searching a wider scope than the other, which is invisible until it
 * appears in an answer. One declaration, one meaning, and `tests/scope.test.mjs` asserts
 * the SHIPPED object rather than a copy of it.
 *
 * A DISCRIMINATED UNION RATHER THAN A NULLABLE ID, for the reason given on `ClientScope`
 * above and one more that only applies at this boundary: `null` and "the client forgot to
 * send it" are indistinguishable after `JSON.parse`, and `{ kind: 'shared' }` can only
 * arrive because somebody wrote it.
 */
export const ClientScopeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('shared') }),
  // `z.guid()`, NOT `z.uuid()`. This is not a stylistic preference and reversing it breaks
  // the product for most tenants.
  //
  // Zod 4's `z.uuid()` enforces RFC 9562: the version nibble must be 1-8 and the variant
  // nibble must be one of 8/9/a/b. The firm-wide shared client id is NOT an RFC uuid — it
  // is an md5 digest laid out in 8-4-4-4-12, by `0004_clients.sql` and its TypeScript
  // mirror below — so those two nibbles are effectively random and only ~12% of digests
  // satisfy the RFC. Measured over 10,000 derived ids: 12.1% accepted.
  //
  // The picker can select the shared row AS a client (`resolveScopeIds` handles that
  // degenerate case explicitly), so under `z.uuid()` roughly seven tenants in eight would
  // get a 400 on the one client every tenant is guaranteed to have. The default tenant's
  // id happens to fall in the 12% that validates, which is exactly why this survived
  // review — it works on the only tenant anyone has looked at.
  //
  // `z.guid()` checks the SHAPE, which is all this field needs: the value is not trusted
  // on the strength of being well-formed. `assertClientInTenant` is what trusts it, and it
  // does so by finding the row.
  z.object({ kind: z.literal('client'), clientId: z.guid() }),
]);

/**
 * SCOPE-03. The id of a tenant's firm-wide shared client row, derived rather than read.
 *
 * `0004_clients.sql` defines it as `uuid_in(md5(p_tenant_id::text || ':shared')::cstring)`
 * and seeds the row with exactly that value, so this is a mirror of the migration, not a
 * second convention. The mirroring is what `tests/scope.test.mjs` asserts from first
 * principles — if the two ever disagree, a scoped search names a client row that does not
 * exist and returns nothing at all, which is indistinguishable from "this client has no
 * documents".
 *
 * A synchronous derivation rather than the round trip `lib/rag/store/clients.ts` makes:
 * the shared id is now needed on the hot path of every single search, and the SQL function
 * it mirrors is `immutable` and reads no row, so there is no stale answer to be had in
 * either direction. The store's asynchronous `sharedClientId()` remains the right call for
 * a path that is already talking to the database and is not in a search's latency budget.
 */
export function deriveSharedClientId(tenantId: string): string {
  if (!tenantId || typeof tenantId !== 'string') {
    throw new Error(
      `deriveSharedClientId needs a tenant id, received ${JSON.stringify(tenantId)}. ` +
        'Resolve the tenant first — deriving a shared client from an absent tenant would ' +
        'produce a well-formed uuid nothing in the database references.',
    );
  }
  const hex = createHash('md5').update(`${tenantId}:shared`).digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

/**
 * SCOPE-04's one honest cost: resolving the union to the id array the SQL predicate
 * consumes happens here, in one place, in a handful of lines. The ENFORCEMENT — the
 * predicate itself — is still in SQL, inside the retrieval function's `allowed_docs` CTE,
 * which is the single location both fusion arms read visibility from. (The function is
 * named as a value in exactly one place, `lib/rag/config.ts`; naming it again in prose
 * here is what `tests/rag-boundary.test.mjs` surface 2 exists to stop, because a comment
 * naming it is how a second call site gets rationalised later.)
 *
 * THROWS RATHER THAN DEFAULTING, on every arm it cannot resolve. An absent or malformed
 * scope must be a hard failure; falling back to a wider id set would reinstate exactly the
 * unfiltered search this phase exists to remove, and it would do it silently, on a path
 * where the only visible symptom is another client's document in an answer.
 *
 * A CLIENT SELECTION ALWAYS INCLUDES THE SHARED TIER (SCOPE-03 / ROADMAP SC3). There is no
 * selection in the product that means "this client and nothing else", because the firm-wide
 * documents — price lists, standard terms, the firm's own procedures — answer questions
 * asked in the context of any client. The inverse is not true, which is why the shared arm
 * resolves to one id and the client arm to two.
 */
export function resolveScopeIds(scope: ClientScope, sharedClientId: string): string[] {
  if (!scope || typeof scope !== 'object') {
    throw new Error(
      `resolveScopeIds received no retrieval scope (${JSON.stringify(scope)}). The scope is ` +
        'required at every call site and has no default: a search with no scope would read ' +
        'every client the tenant has, which is the leak this phase removes.',
    );
  }
  if (!sharedClientId || typeof sharedClientId !== 'string') {
    throw new Error(
      `resolveScopeIds received no shared client id (${JSON.stringify(sharedClientId)}). ` +
        'Every scope includes the firm-wide shared tier, so an absent shared id cannot be ' +
        'resolved around — derive it with deriveSharedClientId(tenantId) first.',
    );
  }

  if (scope.kind === 'shared') return [sharedClientId];

  if (scope.kind === 'client') {
    const { clientId } = scope;
    if (!clientId || typeof clientId !== 'string') {
      throw new Error(
        `resolveScopeIds got a client scope with no clientId (${JSON.stringify(clientId)}). ` +
          'A client arm without its id is the shape a half-built request body has; it must ' +
          'not degrade into the shared scope, which would file the search under the wrong ' +
          'tier rather than failing.',
      );
    }
    // Deduplicated because the shared row is itself selectable as a client in the picker,
    // and a repeated id in `p_client_ids` would widen nothing but would make the logged
    // scope size lie about how many tiers were searched.
    return clientId === sharedClientId ? [sharedClientId] : [clientId, sharedClientId];
  }

  // Unreachable while `ClientScope` has two arms — which is the point. If a third arm is
  // ever added, `tsc` flags this line, and until somebody handles it deliberately the
  // runtime refuses. There is NO widest-scope arm and no default: "search everything" is
  // the behaviour being removed, and it must not be reachable by typo.
  throw new Error(
    `resolveScopeIds got an unknown scope kind ${JSON.stringify((scope as { kind?: unknown }).kind)}. ` +
      "The declared arms are 'shared' and 'client'; there is no arm meaning every client.",
  );
}

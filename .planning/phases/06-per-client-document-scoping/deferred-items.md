# Phase 06 — Deferred Items

Discoveries made during execution that are out of scope for the plan that found them.

---

## 1. `shared_client_id()`'s formula is not pinned by a schema assertion

**Found:** 06-04, Task 1
**Status:** OPEN

`lib/rag/retrieve/scope.ts`'s `deriveSharedClientId` mirrors `0004_clients.sql`'s
`uuid_in(md5(p_tenant_id::text || ':shared')::cstring)` in TypeScript, because the shared
client id is now needed synchronously on the hot path of every search.

The mirror is unit-tested from first principles (`tests/scope.test.mjs`) and was confirmed
to agree with the live SQL function on the default tenant during 06-04
(`5ff03914-cb3d-6107-a614-112f7247934c` from both sides). **But nothing in `npm run test`
or `npm run db:verify:remote` would notice if a later migration changed the SQL side.**

If the two ever disagree, every scoped search names a client row that does not exist and
returns nothing at all — which is indistinguishable from "this client has no documents",
so there is no symptom to debug from.

**The fix is one assertion in `tests/schema.test.sql`**: call `public.shared_client_id()`
on a fixed uuid and compare against the expected digest. Cheap; unowned by any plan.

---

## 2. Client-isolation is true by construction but has never been measured

**Found:** 06-04, verification
**Status:** OWNED BY 06-09 — recorded here so it is not mistaken for done

06-04's live probe could not demonstrate that a chunk owned by client B is absent under a
scope of client A, because no tenant has a second client yet. The claim rests on one SQL
predicate plus one id-set intersection, both of which were read, not run, against two
clients. 06-09's isolation test is the measurement.

---

## 3. A formatter run over this repository needs pinned options

**Found:** 06-04, Task 3
**Status:** OPEN (tooling hygiene, not a defect)

There is no `.prettierrc` and `prettier` is not a devDependency, but the source is
consistently single-quoted at 100 columns and several files carry `// prettier-ignore`.
A bare `npx prettier --write` reformats the repository into double quotes at 80 columns.

06-04 did this by accident and repaired it by hand. **Either commit a `.prettierrc`
(`{ "singleQuote": true, "printWidth": 100 }`) or remove the `prettier-ignore` comments
that imply one exists.** A one-line config would have prevented the whole episode.

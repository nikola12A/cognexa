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

---

## 4. `z.uuid()` is a live trap anywhere else in this codebase

**Found:** 06-05, Task 3
**Status:** FIXED at the three known call sites; the RULE is unowned

Zod 4's `z.uuid()` enforces RFC 9562 — version nibble 1-8, variant nibble 8/9/a/b.
Any id this system **derives** rather than generates will fail it most of the time:
`shared_client_id()` is an md5 digest laid out 8-4-4-4-12, and **only 12.1% of derived
ids validate** (measured over 10,000 samples). The default tenant's id happens to be in
that 12%, which is why the bug was invisible through all of 06-02, 06-03 and 06-04.

Fixed to `z.guid()` in `ClientScopeSchema`, `PATCH /api/documents/{id}` and
`POST /api/documents/upload-url`. **What is not covered:** nothing stops the next schema
from reaching for `z.uuid()` again. `documentIds: z.array(z.uuid())` in
`app/api/search/route.ts` is currently CORRECT — document ids come from
`crypto.randomUUID()` — so a blanket ban would be wrong, which is exactly why this needs
a boundary-test surface or a comment convention rather than a find-and-replace.

**Cheapest fix:** a SURFACE 7 in `tests/rag-boundary.test.mjs` allow-listing the files
where `z.uuid()` is legitimate, on the SURFACE 2 model. Unowned by any plan.

---

## 5. A worktree that runs `next build` needs its own `node_modules`

**Found:** 06-05, Task 2
**Status:** OPEN (tooling hygiene, costs a minute per worktree)

The worktree had no `node_modules`. `tsc --noEmit` and `node --test` both pass anyway,
because Node's resolver walks up and finds the main checkout's copy — so the gap is
invisible until the first `next build`, which fails with `Could not find the Next.js
package`. Turbopack will not compile files outside the workspace root, and a junction to
the main checkout fails harder still: `Symlink [project]/node_modules is invalid, it
points out of the filesystem root`.

**`npm ci` in the worktree is the fix** — 16 seconds, and it is the form that cannot move
`package-lock.json`. Worth doing as part of worktree creation rather than discovering it
two tasks into a plan.

---

## 6. The chat composer's document dropdown is inert for one wave

**Found:** 06-05, Task 3
**Status:** OWNED BY 06-08 — recorded here so it is not mistaken for a defect

D-01 removed the per-document filter from `/api/chat`, and `ChatPanel` now sends
`clientScope` instead. `Composer.tsx` still renders the document `<select>` and it now
changes nothing; `documentIdRef` in `ChatPanel` is written and never read.

Both are 06-08's file and 06-08's replacement (the client picker). Editing that markup
from 06-05 would have collided with the plan that owns it, in a wave where 06-06, 06-07
and 06-08 run in parallel. **If 06-08 slips, this control should be hidden rather than
left lying to the user.**

**RESOLVED by 06-08.** The `<select>` is gone, `documentIdRef` is gone, and
`grep -rn "documentId" components/chat/` returns nothing. The control never shipped inert
to a user.

---

## 7. `npm run lint` is broken repository-wide

**Found:** independently by 06-06 (Task 1 verification) and 06-07 (Task 2 verification)
**Status:** OPEN (tooling, pre-existing, affects every plan equally)

The script is `next lint`, which **Next 16 removed**. It now parses `lint` as a project
directory and exits with `Invalid project directory provided, no such directory: …/lint`.
Nothing in this repository has been linted since the Next 16 upgrade.

Every Phase 6 plan's `<verify>` block prescribes `rtk npm run lint`, so every executor from
here on will hit this. Both 06-06 and 06-07 substituted `npm run build` / `tsc --noEmit`
plus `npm run test` as their gate and recorded the substitution rather than silently
skipping a verification step — neither rewired the project's lint tooling from inside a UI
plan, since that is exactly the out-of-scope change the scope boundary exists to prevent.

**The fix is the documented migration:** `npx @next/codemod@canary next-lint-to-eslint-cli`,
then point the script at `eslint` (Next 16's documented replacement). Out of scope for a UI
plan; unowned. Worth doing before 06-10's human-verification checkpoint so the phase does
not close with a red tool nobody ran.

---

## 8. Two dead copy keys left in `lib/rag/messages.ts`

**Found:** 06-08, Task 1
**Status:** OPEN (dead constant, zero behaviour)

`chatDocumentFilterLabel` („Документ") and `chatDocumentFilterAll` („Всички документи") are
now referenced by nothing — `grep -rn "chatDocumentFilter" --include=*.ts --include=*.tsx`
matches only their own declarations. They belonged to the chat document dropdown that D-01
removed.

**Not deleted here on purpose.** `lib/rag/messages.ts` is not in 06-08's `files_modified`,
and it IS in the file set of 06-06 and 06-07, which were running in parallel worktrees —
editing it would have been a merge conflict over two dead lines. It is also the file whose
diff 06-08's own acceptance criteria require to be empty.

**The trap for whoever deletes them:** `chatDocumentFilterAll` holds the string
„Всички документи", which is one word away from „Всички клиенти" — the escape hatch this
phase bans outright. Deleting it is right; retargeting it at clients is the leak. Cheapest
fix, unowned by any plan.

---
phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
plan: 04
subsystem: infra
tags: [hnsw, pgvector, explain, tenancy, regression-test, d-23, d-24, d-25, emb-04]

# Dependency graph
requires:
  - phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
    plan: 02
    provides: "55 embedded chunks — the probe vector every assertion is built on, and the corpus the plan would be vacuous without"
  - phase: 01-foundation-upload-full-schema
    provides: "chunks_embedding_hnsw_idx, match_chunks with its two SET clauses, the seed tenant, and the scripts/db-verify.mjs --remote connection pattern (no Docker, no psql)"
provides:
  - "npm run retrieval:verify — four machine assertions covering Phase 3 Success Criteria 4 and 5, surviving into Milestone 2's RLS work as the regression test"
  - "A falsifiable proof that vector_cosine_ops matches <=>, with <-> and <#> as an in-script negative control"
  - "A tenant-isolation fixture that writes a foreign tenant into the LIVE database and provably removes it on every exit path"
  - "The measured record that enable_seqscan = off alone is NOT sufficient at 55 rows"
affects: [03-05-eval-fixtures, 03-06-exit-gate, phase-04-chat, milestone-2-rls]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Verification scripts assert against the DATABASE (pg_proc, EXPLAIN, the RPC), never against application code — this one imports nothing from lib/ and so cannot be broken by a refactor, nor made to pass by one."
    - "Every planner knob used to force a plan is paired with a NEGATIVE CONTROL that must fail. `enable_seqscan = off` / `enable_sort = off` are cost penalties, not prohibitions, so the same query through `<->` and `<#>` must NOT name the index — otherwise the positive assertion is matching noise."
    - "A tenant-isolation fixture is only meaningful if the foreign row is proven FINDABLE first. The script searches as the foreign tenant (expects rank 1, similarity 1.0000) before searching as tenant A (expects absence)."
    - "`max: 1` on PostgresMeta is load-bearing wherever session GUCs are set in one query and read in the next, and the script asserts the settings stuck rather than assuming it."

key-files:
  created:
    - scripts/retrieval-verify.mjs
  modified:
    - package.json

key-decisions:
  - "Added `set enable_sort = off` to the plan's prescribed `set enable_seqscan = off`. Measured, not assumed: with seqscan alone the planner escaped to a Bitmap Index Scan on chunks_tenant_idx plus a top-N heapsort and still ignored the vector index. Not a weakened assertion — a negative control through <-> and <#> proves the knobs did not manufacture the result."
  - "Added an in-script negative control (<-> and <#> must NOT name the index) and a findability control (the foreign chunk must be returned to its OWN tenant at rank 1) that the plan did not ask for. Both close the failure mode where an assertion passes for the wrong reason."
  - "EMB-04 marked COMPLETE — assertion 1 reads hnsw.ef_search=100 out of pg_proc.proconfig on the live project, which is table-size independent and cannot be faked by a plan."
  - "D-24 closed on the equivalent inlined query, not on the plan inside match_chunks. The auto_explain status was never reported, so whether Phase 4 can profile the RPC from the inside is explicitly still unknown."

patterns-established:
  - "Pattern: when a plan's prescribed verification does not fire against a healthy system, strengthen the forcing and add a negative control — never relax the assertion. This is the second Phase 3 plan whose prescribed check needed hardening rather than loosening."

requirements-completed: [EMB-04]

# Metrics
duration: 41min
completed: 2026-08-19
---

# Phase 3 Plan 04: The HNSW and Tenant-Isolation Proof Summary

**`npm run retrieval:verify` — four database-level assertions that prove the two Phase 3 success criteria nobody can see in the UI: that `chunks_embedding_hnsw_idx` is genuinely usable by the `<=>` operator `match_chunks` uses, and that tenant isolation holds against a foreign chunk carrying a byte-identical vector.**

## Performance

- **Duration:** ~41 min wall clock (including the D-24 human gate)
- **Tasks:** 2 of 2
- **Files modified:** 2 (1 created, 1 modified — excluding planning docs)

## Task Commits

1. **Task 1: `scripts/retrieval-verify.mjs` — four assertions with guaranteed cleanup** — `22d5e54` (feat)
2. **Task 2: D-24 human gate** — no code; the reply is recorded verbatim below

## The script's output, verbatim

```
retrieval:verify — proving Phase 3 success criteria 4 and 5 against the hosted project

  ✔ 1) match_chunks is pinned and has not drifted — proconfig ["search_path=public, extensions","hnsw.ef_search=100"], security invoker, all 4 body fragments present
      variant: enable_seqscan=off, enable_sort=off, ef_search=100, index required to APPEAR in plan
      plan: Limit /   Nested Loop /     Index Scan using chunks_embedding_hnsw_idx on chunks /     Memoize /       Index Scan using documents_pkey on documents
      negative control: <-> and <#> do NOT name chunks_embedding_hnsw_idx
  ✔ 2) chunks_embedding_hnsw_idx is usable by <=> — plan names chunks_embedding_hnsw_idx; <-> and <#> do not
  ✔ 3) tenant isolation — a foreign chunk with an IDENTICAL vector is never returned — foreign chunk scores 1.0000 for its own tenant and rank 1; absent from all 20 rows returned to tenant A
      layer: direct SQL -> SQLSTATE 42883 (no matching overload). Through supabase-js the same
      omission is a TypeScript compile error, and through PostgREST it is HTTP 404 PGRST202.
  ✔ 4) match_chunks raises when called with no tenant id — SQLSTATE 42883 — function public.match_chunks(vector, integer) does not exist
  cleanup: verified — count(tenants where id = ...ff) = 0

✔ retrieval:verify — 4/4 assertions passed
```

The plan required this SUMMARY to quote the `variant:` line verbatim so the D-24 audit knows what it is confirming. It is:

```
variant: enable_seqscan=off, enable_sort=off, ef_search=100, index required to APPEAR in plan
```

Note `enable_sort=off`. That is not what the plan prescribed. See the deviation below — it is the most important thing in this document.

## Deviations from Plan

### Auto-fixed issues

**1. [Rule 1 - Bug] `enable_seqscan = off` alone does NOT produce an HNSW plan at 55 rows**

- **Found during:** Task 1, assertion 2
- **Issue:** The plan prescribed forcing the index with `set enable_seqscan = off` and asserting that `chunks_embedding_hnsw_idx` appears in the plan. Run exactly as written against the live project, it does not. The planner simply took a *different* non-sequential route and still ignored the vector index:

  ```
  Limit  (cost=35.66..35.68 rows=8 width=32) (actual time=0.716..0.718 rows=8 loops=1)
    ->  Sort  (cost=35.66..35.80 rows=55 width=32)
          Sort Method: top-N heapsort  Memory: 25kB
          ->  Nested Loop  (cost=2.91..34.56 rows=55 width=32)
                ->  Bitmap Heap Scan on chunks c  (cost=2.77..32.50 rows=55)
                      Recheck Cond: (tenant_id = '00000000-0000-0000-0000-000000000001'::uuid)
                      ->  Bitmap Index Scan on chunks_tenant_idx  (cost=0.00..2.75 rows=55)
                ->  Memoize
                      ->  Index Scan using documents_pkey on documents d
  Execution Time: 0.767 ms
  ```

  This is the exact trap the plan's own objective warns about, one level deeper than it anticipated: not `Seq Scan` this time, but a bitmap scan on `chunks_tenant_idx` plus a sort. The tempting "fix" — asserting merely that no `Seq Scan` appears — would have PASSED on this plan while proving nothing at all about the vector index.
- **Fix:** added `set enable_sort = off` alongside it. This is the same *kind* of knob: a large cost penalty, not a prohibition. If no index could serve the `ORDER BY`, PostgreSQL would still emit a Sort (expensively) and the assertion would still correctly fail. With both off, the plan becomes:

  ```
  Limit  (cost=72.05..77.07 rows=8 width=32) (actual time=57.713..57.806 rows=8 loops=1)
    ->  Nested Loop  (cost=72.05..106.56 rows=55 width=32)
          ->  Index Scan using chunks_embedding_hnsw_idx on chunks c  (cost=71.91..104.50 rows=55)
                Order By: (embedding <=> '[...]'::vector)
                Buffers: shared hit=136
          ->  Memoize
                ->  Index Scan using documents_pkey on documents d
  Execution Time: 57.854 ms
  ```

  `Buffers: shared hit=136` against 25 for the bitmap path is the index being genuinely walked, not merely named.
- **Files modified:** `scripts/retrieval-verify.mjs` (the rationale is written into the file's docblock, with the failing plan quoted inline, so the next reader cannot repeat the mistake)
- **Commit:** `22d5e54`

**2. [Rule 2 - Missing critical functionality] The assertion had no proof that it was falsifiable**

- **Found during:** Task 1, assertion 2, immediately after deviation 1
- **Issue:** Once you are turning planner knobs off to force an outcome, "the index appeared" stops being self-evidently meaningful. Nothing in the prescribed script distinguished *genuine opclass compatibility* from *a knob that leaves the planner no alternative*.
- **Fix:** the script now runs the identical query twice more through `<->` (L2) and `<#>` (inner product), operators a `vector_cosine_ops` index cannot serve, under the same two knobs. Both must NOT name the index, and the script fails loudly with `NEGATIVE CONTROL FAILED` if either does. Measured: `<=>` → `true`, `<->` → `false`, `<#>` → `false`. The positive result therefore means what it claims.
- **Files modified:** `scripts/retrieval-verify.mjs`
- **Commit:** `22d5e54`

**3. [Rule 2 - Missing critical functionality] The isolation test could have passed for the wrong reason**

- **Found during:** Task 1, assertion 3
- **Issue:** The plan asserted only that the foreign chunk is *absent* from a tenant-A search. But absence has many innocent causes — a document whose status is not `ready`, a NULL vector, a failed insert. Any of them would make the isolation test pass while testing nothing.
- **Fix:** before the tenant-A search, the script searches as the foreign tenant and requires the chunk to come back. Measured: **rank 1, similarity 1.0000** (it carries the probe vector itself). Only then does absence from tenant A mean isolation.
- **Files modified:** `scripts/retrieval-verify.mjs`
- **Commit:** `22d5e54`

**4. [Rule 3 - Blocking] `MaxListenersExceededWarning` printed mid-run and reads like a failure**

- **Found during:** Task 1, first full run
- **Issue:** `postgres-meta` attaches a fresh `once('error')` handler to the pool per query. This script issues ~20, tripping Node's 10-listener ceiling. In a green-tick verification script an unexplained yellow warning is worse than noise — it invites the reader to distrust a passing run.
- **Fix:** a `process.on('warning')` filter that swallows that one warning class and re-prints everything else.
- **Files modified:** `scripts/retrieval-verify.mjs`
- **Commit:** `22d5e54`

**5. [Rule 3 - Blocking] The D-24 checkpoint SQL as written would have produced a false alarm**

- **Found during:** Task 2, composing the human gate
- **Issue:** The plan required the checkpoint's `how-to-verify` be presented *verbatim*. Its fallback SQL omits `set enable_sort = off`, so the user would have seen the bitmap+sort plan above and correctly reported a defect that does not exist.
- **Fix:** presented the block verbatim except for that one added line, with the measured evidence for it stated in the checkpoint message itself so the user could judge the change rather than take it on trust.
- **Commit:** n/a (checkpoint message)

## D-24 — the human audit

**The user's reply, verbatim, across their replies:**

```
plan: index
Index Scan using chunks_embedding_hnsw_idx on chunks c
```

**What this establishes.** A human independently opened the Supabase SQL Editor, ran the query themselves, and read a real plan containing `Index Scan using chunks_embedding_hnsw_idx on chunks c`. Combined with the in-script negative control (`<->` and `<#>` do not name the index), this closes the question the gate exists for: the `vector_cosine_ops` opclass genuinely matches the `<=>` operator, and the `enable_seqscan` / `enable_sort` knobs did not manufacture the result. Success Criterion 4 is proven by two independent observers using two different tools.

**What is missing, stated plainly.**

- The user did **not** paste the full plan text — only the single decisive node line. The plan's acceptance criterion asked for the whole `EXPLAIN` output stored verbatim here. What is stored verbatim is what was supplied.
- **`auto_explain: unknown / not reported.`** The user did not say whether step 3 (the `auto_explain` recipe) worked or was blocked by a missing role-level grant. Not "blocked" and not "worked" — unknown.

**The consequence, stated plainly.** The plan *inside* `match_chunks` was never observed. `match_chunks` carries two `SET` clauses, so `pg_proc.proconfig` is non-null and PostgreSQL can never inline it — `EXPLAIN ANALYZE select * from match_chunks(...)` returns a bare `Function Scan` with no inner plan. D-24 was closed on the **equivalent inlined query** instead, and assertion 1's drift check is what makes "equivalent" a defensible word: it requires the deployed body to still contain all four load-bearing fragments (`order by c.embedding <=> p_query_embedding`, `1 - (c.embedding <=> p_query_embedding) as similarity`, `c.embedding is not null`, `d.status = 'ready'`). But whether Phase 4 has a usable route to profile the RPC **from the inside** when retrieval is slow remains an **open question**. Logged in STATE.md Blockers/Concerns.

## Verification

The plan's `<verification>` block, all re-run at close:

| Check | Result |
| --- | --- |
| `npm run retrieval:verify` | **exit 0**, 4/4 assertions, `cleanup: verified` |
| `select count(*) from public.tenants where id = '…00ff'` | **0** — asserted inside the script *and* confirmed by an independent query after the process exited |
| `git status --porcelain supabase/migrations/` | **empty** — no migration added |
| `npm test` | **PASS** — `tsc --noEmit` clean, **69 tests, 0 failures** |

Task-level acceptance criteria (all `grep -n` against `scripts/retrieval-verify.mjs` unless noted):

| Pattern | Matches |
| --- | --- |
| `"retrieval:verify"` in `package.json` | 1 |
| `proconfig` | 7 lines |
| `hnsw.ef_search=100` | 2 lines |
| `pg_get_functiondef` | 3 lines |
| `enable_seqscan` | 8 lines |
| `current_setting('enable_seqscan')` | 1 line — the settings-stuck guard exists |
| `chunks_embedding_hnsw_idx` | 2 lines (via the `HNSW_INDEX` constant) |
| `00000000-0000-0000-0000-0000000000ff` | 1 line |
| `delete from public.tenants` | 1 line |
| `42883` | 2 lines |
| `max: 1` | 2 lines, with a 6-line comment saying it is load-bearing and why |

File is 518 lines (plan floor: 180).

### The cleanup-on-failure claim was tested, not assumed

The plan's must-have truth "the script deletes every row it created, **including when an assertion fails**" is the kind of claim that is normally asserted and never exercised. A copy of the script with a forced failure injected immediately after the foreign-tenant inserts was run against the live database:

```
  ✔ 1) match_chunks is pinned and has not drifted — …
  ✔ 2) chunks_embedding_hnsw_idx is usable by <=> — …

  ✖ 3) tenant isolation — a foreign chunk with an IDENTICAL vector is never returned
        INJECTED FAILURE — testing that cleanup runs on the failure path

  cleanup: verified — count(tenants where id = ...ff) = 0

✖ retrieval:verify — failed after 2/4 assertions
---exit code: 1
```

The copy was a temporary file, never committed, and was deleted immediately.

## The corpus, checked before relying on it

The 03-02 SUMMARY warns that the corpus is not durable and that a tenant-isolation check passing against an empty table is worthless. Measured independently at the start of this plan and again after the final run — identical both times:

```json
tenants: [{"id":"00000000-0000-0000-0000-000000000001","name":"Default Tenant"}]
docs:    [{"filename":"prilojenie-6.pdf","status":"ready","chunk_count":55}]
chunks:  [{"total":55,"embedded":55,"mn":1536,"mx":1536}]
```

The corpus survived. No re-seed was needed, and no residue was left: exactly one tenant remains.

## Decisions Made

- **Strengthen the forcing, never relax the assertion.** When the prescribed check failed against a healthy schema, the response was `enable_sort = off` plus a negative control — not "assert no Seq Scan". This is now the second Phase 3 plan whose prescribed verification needed *hardening*; the pattern is recorded above.
- **Assert against the database, never against `lib/`.** This script imports nothing from application code. Plan 03-03 was building `lib/rag/retrieve/` concurrently, so importing it would have been a race; but the deeper reason is durability — a verification that reads `pg_proc`, `EXPLAIN` and the RPC cannot be broken by a refactor, nor made to pass by one, and survives intact into Milestone 2's RLS work.
- **A negative control is part of the assertion, not an extra.** Any check that forces an outcome must demonstrate it can also fail.
- **EMB-04 marked COMPLETE.** Assertion 1 reads `hnsw.ef_search=100` directly out of `pg_proc.proconfig` on the live project. That is table-size independent, does not depend on any query plan, and cannot be satisfied by accident.

## Requirements Evaluated

| ID | Requirement | Verdict | Evidence |
| --- | --- | --- | --- |
| **EMB-04** | `hnsw.ef_search` is pinned explicitly rather than left at its default | **COMPLETE** | `proconfig` on the live `public.match_chunks` reads `["search_path=public, extensions","hnsw.ef_search=100"]`. Asserted as an exact array-entry match, not a substring of a plan, so it holds at any table size and independently of what the planner chooses. The companion `search_path` assertion is what keeps it usable: an empty `search_path` (the Supabase advisor's suggested "fix") would break the `<=>` operator outright. |
| **EMB-02** | pgvector column with an HNSW index using cosine distance | already Complete (03-02) — **caveat now discharged.** 03-02 noted "the index has not yet served a query". It has: `Index Scan using chunks_embedding_hnsw_idx … Order By: (embedding <=> …)`, `Buffers: shared hit=136`, read by both this script and a human. |

## Success Criteria

| # | Criterion | Status |
| --- | --- | --- |
| 1 | SC4 proven in the honest form: `hnsw.ef_search=100` from `pg_proc.proconfig`; `chunks_embedding_hnsw_idx` required in the plan under forced settings; rationale for not asserting "no Seq Scan" written into the script | **PASS** — plus the plan-prescribed rationale extended with the measured reason `enable_seqscan` alone is insufficient |
| 2 | SC5 proven both ways: a foreign tenant's identically-vectored chunk absent from a tenant-A search, and a tenant-less RPC call raises 42883 | **PASS** — foreign chunk at rank 1 / similarity 1.0000 for its own tenant, absent from all 20 rows for tenant A; `SQLSTATE 42883 function public.match_chunks(vector, integer) does not exist` |
| 3 | The script cleans up on every exit path and the cleanup is itself verified | **PASS** — verified post-delete count inside the script, exercised on the failure path with an injected failure, and confirmed independently after exit |
| 4 | A human has read a real plan and confirmed it names the HNSW index | **PASS with a documented gap** — `plan: index` and the decisive node line were supplied; the full plan text and the `auto_explain` status were not |

## Known Stubs

None. The script contains no placeholder values, no hardcoded empty collections, and no assertion that is disabled or skipped.

## Next Phase Readiness

**Ready for plan 03-05** (eval fixtures). Nothing in this plan blocks it. `npm run retrieval:verify` is now the cheap regression check to run first if 03-05 or 03-06 sees retrieval behaving strangely — it distinguishes "the index is dead" from "the embeddings are bad" in about four seconds, which is exactly the ambiguity the exit gate must not be debugging under pressure.

**Carried concerns (all pre-existing, none introduced here):**

1. **Whether `match_chunks` can be profiled from the inside is unknown** — the `auto_explain` status was never reported. New; logged in STATE.md.
2. **The corpus is still not durable.** Verified present today; nothing guarantees tomorrow. If a future plan finds an empty `chunks` table, assertion 2 fails with `no embedded chunk found — run npm run embed:backfill first`, which is the correct loud failure rather than a vacuous pass.
3. **The two deferred documents remain outstanding** (real-size English, niche Bulgarian accounting), deadline plan 03-05, unchanged by this plan.

## Self-Check: PASSED

- `scripts/retrieval-verify.mjs` — present on disk, 518 lines
- `package.json` — contains `"retrieval:verify"`
- Commit `22d5e54` — verified in `git log`

---
*Phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate*
*Completed: 2026-08-19*

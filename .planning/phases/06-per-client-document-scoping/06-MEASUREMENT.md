# Phase 6 — measurement log (SCOPE-15)

Append-only. EVAL-02's discipline carries into this phase: a run that is not logged did not
happen, and a number without the configuration it was taken on is not a measurement.

---

## Step 1 — migration-safety identity check

**Date:** 2026-09-15
**Plan:** 06-02, Task 3
**Commit under test:** `ad2d426` (migration `0004_clients.sql` applied live at `54fb616`)
**Verdict:** **PASS — bit-identical.** The migration changed no retrieval behaviour.

### What this check is for

`0004_clients.sql` adds `public.clients`, adds `documents.client_id`, and backfills every
existing document to its tenant's shared client. **Nothing in it should move a retrieval
result.** This step proves that, and it has to be taken here and nowhere else:
`corpusFingerprint` (`scripts/lib/fingerprint.mjs` L150-191) builds its `docs` string from
`d.id`, `d.content_hash`, `d.status` and `d.title` only — it does **not** read `client_id` —
so every fixture's `expected_corpus_fingerprint` survives this migration untouched. That is
what makes the check free, and it is the only thing that will later separate *"the migration
broke something"* from *"scoping changed the number"*. Plan 06-11 extends the fingerprint
deliberately and re-baselines; taking that step first would have destroyed this check before
it could be run.

`scripts/lib/fingerprint.mjs` is **unchanged by plan 06-02** — confirmed with
`git diff --stat 54fb616 -- scripts/lib/fingerprint.mjs`, which prints nothing.

### The configuration every number below was taken on

This matters more than the numbers. The shipped retrieval path is:

- **vector-only** — `LEXICAL_ARM_ENABLED = false` (`lib/rag/config.ts` L312). The run goes
  through the fused function `search_chunks_hybrid` with an **empty `p_query_terms`**, which
  05-10's `zzzqqq` control measured as byte-identical to pure vector search. The runner
  confirms it per fixture: *the lexical arm returned ZERO rows on 20/20 questions.*
- **un-reranked** — `reranker: null`. There is no Cohere production key; gate runs 2 and 3
  were measured on a trial key that forbids production use and were never shipped.
- frozen query vectors (`--frozen eval/cache/query-embeddings.json`), tenant `eval`
  (`00000000-0000-0000-0000-0000000000e7`), `text-embedding-3-small` / 1536 dims,
  `topK 20`, `evalTopK 5`, `hnsw.ef_search 100`, `rrfK 60`, arm depths 60/60.

`eval:compare` reports **`config stamp: identical in every field`** on both halves, so this
is asserted rather than described.

### The two comparisons

The frozen 40 lives in two fixtures and is compared as two halves, exactly as every gate run
in `eval/baselines/gate-runs.md` does.

| | half A — `eval-bg-prilojenie6.json` | half B — `eval-bg-niche.json` |
|---|---|---|
| before (pre-migration) | `eval/baselines/pre-0004-p6.json` | `eval/baselines/pre-0004-nap.json` |
| after (post-migration) | `eval/baselines/post-0004-p6.json` | `eval/baselines/post-0004-nap.json` |
| before ran at | 2026-09-15T14:51:14.066Z | 2026-09-15T14:51:44.505Z |
| after ran at | 2026-09-15T16:04:46.293Z | 2026-09-15T16:04:56.440Z |
| corpus fingerprint **before** | `4cc812b164cc905469f6aa7cacdc1d832b9e991152ccbde58bde1ac4321d3400` | `4cc812b164cc905469f6aa7cacdc1d832b9e991152ccbde58bde1ac4321d3400` |
| corpus fingerprint **after** | `4cc812b164cc905469f6aa7cacdc1d832b9e991152ccbde58bde1ac4321d3400` | `4cc812b164cc905469f6aa7cacdc1d832b9e991152ccbde58bde1ac4321d3400` |
| fingerprints equal? | **yes**, and the `parts` object is equal field by field, not only the hex | **yes**, same |
| recall@5 | 0.600 (12/20) → 0.600 (12/20) | 0.550 (11/20) → 0.550 (11/20) |
| **b (miss → hit)** | **b = 0** | **b = 0** |
| **c (hit → miss)** | **c = 0** | **c = 0** |
| differing questions | **0** (12 hit both times, 8 missed both times) | **0** (11 hit both times, 9 missed both times) |
| exact McNemar | n = 0, p = 1.0000 | n = 0, p = 1.0000 |

Combined over the frozen 40: **b = 0, c = 0, 0 differing questions out of 40**, recall@5
23/40 = 0.575 before and after. Every subgroup is flat (`concrete` 0.636→0.636 and
0.769→0.769, `conceptual` 0.556→0.556 and 0.143→0.143), and every hub-chunk count is
unchanged (`x6 → x6  0`, `x5 → x5  0`, …).

### Stronger than b = 0 / c = 0

`eval:compare` scores on ranks and `content_hash`, which is HARN-01's definition of identity.
The result files were then diffed **structurally**, field by field, across all 40 records:

> Excluding `tookMs`, the 40 records are **byte-identical** — every `rank`, `similarity`,
> `lexicalRank`, `lexicalScore`, `semanticRank`, `fusedScore`, `chunkIndex`, `documentTitle`,
> `headingPath`, `contentSha256` and `excerpt` matches. The `summary` object is byte-identical
> too. The only top-level keys that differ are `ranAt` and `records`, and within `records` the
> only differing field is **`tookMs`** — wall-clock latency (e.g. 218 → 182 ms), which is not a
> rank, not a score and not a content hash.

b = 0 / c = 0 only says no question crossed the @5 boundary. This says nothing moved at all.

### The false alarm, recorded on purpose

The **first** post-migration run was NOT identical: recall@5 came out 0.350 (7/20) against the
baseline's 0.600, with the runner printing `[SEARCH] terms 3` and `terms 4`.

The cause was **the command, not the migration**. `scripts/eval-retrieval.mjs` L421 resolves
the arm as `lexical: FORCE_LEXICAL ? true : !NO_LEXICAL` — the lexical arm is ON unless
`--no-lexical` is passed, even though `LEXICAL_ARM_ENABLED = false` is the shipped default in
`lib/rag/config.ts`. The baseline had been taken with `--no-lexical` (its stamp reads
`lexicalArm: "off"`); the first re-run omitted the flag and so measured the hybrid instead of
the shipped path. The flag was added and the run repeated; the result is the table above.

Two reasons this is written down rather than quietly fixed:

1. **It proves the check is not vacuous.** A comparison that cannot fail proves nothing. This
   one detected a configuration difference of exactly the kind it exists to catch, and named
   it — 5 of the 40 questions changed hit/miss state — before anything was concluded.
2. **The trap is still there for every later plan in this phase.** `--no-lexical` must be on
   the command line of every Phase 6 run. Omitting it silently measures a different product.
   The stamp is what catches it after the fact; the flag is what prevents it.

No baseline was re-cut and no difference was absorbed. The plan's STOP rule was honoured: the
non-identical run was diagnosed to a cause outside the migration, and the identity claim rests
only on the corrected run.

### What this does NOT establish

- It says nothing about whether scoping is *correct* — only that the write-side migration is
  **inert**. The retrieval filter lands in 06-03 and is measured separately.
- Every document in both tenants currently sits on the shared client, so the `client_id`
  column is uniform. A migration cannot be proven inert against a distribution that does not
  yet exist; what is proven is that adding the column, the table and the backfill moved
  nothing.
- These are the same 40 questions the phase has scored before. The run adds **no new evidence
  about recall** and does not count against EVAL-02's `m <= 5` budget (see `gate-runs.md`).

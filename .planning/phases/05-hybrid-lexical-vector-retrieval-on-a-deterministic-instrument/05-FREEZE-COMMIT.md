# 05-FREEZE-COMMIT.md — the implementation freeze (D-10)

    frozen_at_commit: afde511205294cda31dc5b4891ccc222b60d1ca2

**Date:** 2026-09-04
**Declared by:** plan 05-13, Task 3 (`checkpoint:decision`, one-way door)
**Selected option:** `spend-more` then freeze — one further gate configuration was authorised and
spent (gate run 3), and the freeze was taken on it because it is the configuration that satisfies
`05-SEARCH-SPACE.md` § 5.

---

## 1. The frozen configuration

| knob | frozen value | source |
|---|---|---|
| retrieval function | `search_chunks_hybrid` | `0003_hybrid_search.sql` |
| lexical mechanism | **off** | AMENDMENT A-2 (2026-09-04); `LEXICAL_ARM_ENABLED = false` |
| truncation `N` | 6 (dormant — the arm is off) | LEX-06 |
| `ts_rank_cd` bitmask | 33 (dormant) | 05-09 |
| `rrf_k` | 60 | FIXED |
| arm weights | 1:1 | FIXED |
| arm depths | 60 lexical / 60 semantic | FIXED |
| `hnsw.ef_search` | 100, pinned on the function | FIXED, asserted by `retrieval:verify` A1 |
| `hnsw.iterative_scan` | unset | FIXED |
| embedding model | `text-embedding-3-small` @ 1536 | FIXED |
| `MIN_SIMILARITY` | 0.16 | FIXED (D-17) |
| **reranker** | **`cohere/rerank-v3.5` over the top 20 — MEASURED, NOT SHIPPED** | AMENDMENT A-1; see § 4 |

With the lexical arm off, `p_query_terms` is empty and the fused function is byte-identical to pure
vector search — measured, not assumed, by 05-10's `zzzqqq` control at all ten positions.

## 2. The number at the freeze

```
frozen 40, vector + rerank top-20        32/40 = 0.800   Wilson 95% [0.652, 0.895]
against the accepted v1.0 baseline       23/40 = 0.575   Wilson 95% [0.422, 0.715]
b = 10   c = 1
exact two-sided McNemar p = 0.0117       pMid = 0.0063
intervals OVERLAP on [0.652, 0.715]
gate measurements spent: m = 3 of 5
```

`05-SEARCH-SPACE.md` § 5's at-most-one-regression clause is **SATISFIED** (c = 1, `p6-10`), and
`eval:compare` prints `non-regression clause: satisfied` on every subgroup. It is the only one of the
three scored configurations that does. `recall@20` is `0.900`, **unchanged from the baseline** — the
reranker reordered the baseline's own candidate pool and lost nothing from it.

**No verdict is rendered here.** `05-15` renders it, and the held-out set blocks it. A 40-question
number the implementation was tuned against cannot answer the question the held-out set exists to
ask.

## 3. Proof, at the freeze

`git status --porcelain` at the freeze commit — **empty output, the tree was clean**:

```
$ git status --porcelain
$
```

| check | command | result |
|---|---|---|
| the commit exists | `git cat-file -e afde511…` | **exit 0** |
| it is an ancestor of HEAD | `git merge-base --is-ancestor afde511… HEAD` | **exit 0** |
| the held-out fixture does NOT exist at it | `git cat-file -e afde511…:eval/fixtures/heldout-bg.json` | **fails** — `fatal: path … does not exist in afde5112…` |
| no held-out file of any name exists at it | `git ls-tree -r --name-only afde511… \| grep -i 'heldout\|held-out'` | **zero paths** |
| ledger row count at it | `git show afde511…:eval/baselines/gate-runs.md \| grep -cE '^\|\s*[0-9]+\s*\|'` | **3** — at most 5 ✔ |
| suite green at it | `npm test` / `tsc --noEmit` / `npm run build` / `npm run retrieval:verify` | **260 pass / 0 / 0 / 6-of-6** |

**A held-out set authored before the freeze is not held out.** The fourth row is the mechanical proof
that it was not.

## 4. What is frozen and what is NOT shipped — the gap, stated plainly

**The frozen configuration and the shipped configuration are not the same thing, and the difference
is the reranker.**

| | recall@5 on the frozen 40 | shipped today? |
|---|---|---|
| what the customer receives at this commit — pure vector, no reranker | **23/40 = 0.575** | **yes** |
| the frozen, measured configuration — vector + `rerank-v3.5` top 20 | **32/40 = 0.800** | **NO** |

The reranker was measured on a **Cohere trial key**, whose terms permit evaluation and **forbid
production or commercial use**. `isRerankEnabled()` reads `COGNEXA_RERANK`, which is set nowhere.
**D-12's requirement that the lever ship in the live product is OWED AND UNMET**, and this document
says so rather than letting the 0.800 imply otherwise. Turning it on needs a production key and
nothing else — the code path is complete, wired into `searchChunks`, and exercised by three gate runs.

Two further obligations survive the freeze, both recorded in `deferred-items.md`:

- **the deployed TTFT and refusal re-assertion.** Every latency and refusal figure in `05-TUNING.md`
  § 8.6–8.7 is **LOCAL**, labelled local, and measured against `npm run dev`. No deployed build runs
  this phase's retrieval at all, and the standing no-push decision holds.
- **`attributeArm` needs a fifth value.** Its `fusion-only` class is the residual of a two-arm rule
  and now catches the reranker's contribution. The count is right; the word is stale.

## 5. LEX-01 … LEX-07 — closed as built and measured, and NOT in the shipped path

Said explicitly so the requirement checkboxes cannot imply otherwise.

The lexical arm exists, works and is proven: `content_norm`, `content_tsv`, both GIN indexes, the
shared normaliser, and `ts_rank_cd` passing its positive control at **rank 1 on 30 of 30 rows** with
strictly positive scores. Those requirements are closed on their own wording and stay closed.

**The arm is switched off in the frozen configuration.** On this corpus it was measured as poorly
aimed — 8/40 alone, 0.000 on all twenty `prilojenie-6` questions at full depth, conceptual recall@5
exactly 0.000 — and every configuration containing it scored worse against § 5's clause than the one
without it. Turning it on is one constant (`LEXICAL_ARM_ENABLED`), so the machinery is preserved
rather than deleted, and a different corpus is a re-measurement rather than a rebuild.

**The named cost: `n18` is lost outright.** Its gold chunk has no vector rank at any depth; the
lexical arm ranks it first; a human verified it end to end through `/chat` with a correct citation.
Recorded in AMENDMENT A-2 **before** gate run 3 executed, so it is a cost that was accepted rather
than one that was noticed afterwards.

## 6. The rule this document creates

> **No file under `lib/rag/` or `supabase/migrations/` changes after this commit for the remainder of
> the phase. If one must, the freeze is VOID and must be re-declared with a new SHA, and the fact
> recorded here.**

**Do not rewrite history after this point.** D-09's proof uses `git merge-base --is-ancestor` and
`git cat-file -e` against this SHA, and both are fragile to rebasing and amending.

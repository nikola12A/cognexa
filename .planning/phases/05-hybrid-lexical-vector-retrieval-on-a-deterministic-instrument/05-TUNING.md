# 05-TUNING.md — the tuning log, the arm attribution, and the subgroup check

**Plan:** 05-13. **Opened:** 2026-09-02.

This file is the record required by `05-SEARCH-SPACE.md` § 9 and by plan 05-13's `<output>`.
Every gate run reported here also has a row in `eval/baselines/gate-runs.md`; that file is the
budget ledger and this one is the reasoning.

---

## § 0. The open verification from 05-11, closed by OBSERVATION — and its own recipe was ill-posed

05-11's checkpoint answer (b) was recorded as **PARTIAL**. The slider *label* re-render was
confirmed by the user; whether a result row displaying `близост —` **survives** a raised
„Минимална близост" threshold was not. `deferred-items.md` § OPEN VERIFICATION required 05-13 to
close it in its first minutes, because `/search` is the instrument this plan's tuning loop is
watched through.

**It is closed. The null-similarity row survives.** Observed, not read.

### How it was observed, and why this is observation rather than code reading

The slider is **not** a client-side filter. `components/search/SearchPanel.tsx:110` puts its value
into the POST body as `minSimilarity`; `app/api/search/route.ts:58` hands it to `searchChunks`;
`lib/rag/retrieve/index.ts:136` applies it. A POST at a raised threshold therefore drives exactly
the code path a dragged slider does, end to end, against the running dev server. The question text
was a string literal in a **UTF-8 file**, never passed through `argv` — 05-11 measured a Windows
shell mangling Cyrillic in the request body, which reads exactly like a dead lexical arm.

### The measurement — `n06`, „трябва ли да посоча сумата и в нашите пари, и в чуждите?"

| floor | rows | scored rows | `близост —` rows | the null row's fate |
|---|---|---|---|---|
| 0.00 | 20 | 19 | 1 (`prilojenie-6.pdf #17`, лекс. 3 · вект. —) | present at position 6 |
| 0.35 | 6 | 5 | 1 | **survives**, at position 3 — *above* a scored row at 0.3787 |
| 0.90 | **1** | **0** | **1** | **survives alone** |

**The 0.90 row is the whole proof, and it is two-directional in a single measurement.** The filter
demonstrably fires — all nineteen scored rows are dropped, including the vector arm's own rank-1
chunk at 0.3913 — and the null-similarity row is demonstrably exempt. Neither half can be vacuous:
a no-op filter would have returned 20 rows, and a filter that dropped nulls would have returned 0.

The row's ordinal position is preserved too, not merely its presence: at floor 0.35 it still sits
above `MAP_Guidance_BG.pdf #11` at similarity 0.3787, because the floor filters the fused output
and does not re-rank it.

`lib/rag/retrieve/index.ts:136` is correct **and now observed to be correct.** Those were different
things until this run, and this phase's discipline is that they stay different things.

### The finding that matters more than the answer: the prescribed recipe could not have tested it

`deferred-items.md` prescribes closing this by *"running `ако дейността ми е в една страна, а живея
в друга, къде подавам?` on `/search`, raising the slider to ~0.35, and confirming any row whose
`близост` column reads „—" is still present"*, and adds: *"If one disappears, that is a real defect
in the floor and it blocks 05-13."*

**That recipe is ill-posed in two independent ways, and both were measured before it was trusted.**

1. **`n18` at the UI's default `topK = 8` produces ZERO `близост —` rows.** Run it: eight rows come
   back and every one carries a similarity. There is nothing for the slider to filter, and the
   check would have passed **vacuously** — the exact failure mode 05-03 recorded when it refused to
   rely on a self-comparison giving `b=0, c=0`.

2. **The row the human actually watched is not a `близост —` row.** `лекс. 4 · вект. 33` on
   `MAP_Guidance_BG.pdf #17` carries **similarity 0.3146** — it is a *both-arms* row, not a
   lexical-only one. At a floor of 0.35 it is **correctly dropped**, because 0.3146 < 0.35.
   Somebody following the recipe literally would have watched the one row this whole phase cares
   about disappear at exactly the prescribed threshold, and the recipe told them in advance to
   read that as *"a real defect in the floor"* that *"blocks 05-13"*. **It would have been a false
   defect report against correct code, blocking the plan that is holding the phase's budget.**

That is why the branch was located first — eleven of the frozen 40 produce at least one
`близост —` row at `topK = 20` (`n06`, `n20`, `p6-03`, `p6-07`, `p6-10`, `p6-11`, `p6-12`, `p6-13`,
`p6-14`, `p6-16`, `p6-17`, `p6-18`) — and the observation was taken on one that genuinely
exercises it.

**Consequence for the tuning loop below: `/search` carries no unresolved question into it.**

# eval/

Product assets, not phase documentation.

These files were scattered across two closed phase directories until Phase 5 (D-05). They live
at the repository root now because **Phase 6 re-runs them** (SCOPE-15): a question set that is
re-executed by a later phase is part of the product, not part of the record of the phase that
happened to author it.

## What each directory holds

- **`fixtures/`** — the question sets. Nine JSON files. The two that carry the frozen 40 gate
  questions are `eval-bg-prilojenie6.json` (20 pairs) and `eval-bg-niche.json` (20 pairs); both
  are frozen for milestone v1.1 under EVAL-07 — see
  `.planning/phases/05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument/05-FREEZE.md`.
- **`baselines/`** — committed `--json` result files from evaluation runs, one directory per
  milestone (`v1.0/`). These are the numbers a later run is compared against, so they are
  read-only history: add a new directory, never edit an old file. Result files carried over
  from the Phase 4 run are prefixed `p4-` because their original names are byte-identical to
  fixture filenames and a baseline that looks like a fixture is a trap.
- **`corpus/`** — the document bytes the frozen corpus is rebuilt from. Committed
  deliberately: before plan 05-01, `prilojenie-6.pdf` was gitignored and
  `MAP_Guidance_BG.pdf` / `p516.pdf` existed only inside Supabase Storage — the exact
  single point of failure D-01 was written to remove, on a database that has been
  found empty once already. All three are public government documents. The authority
  on **which** of them the frozen corpus contains is the `CORPUS` constant at the top
  of `scripts/eval-seed-corpus.mjs`, not this directory listing;
  `corpus/not-declared/` holds bytes recovered for safekeeping that the constant does
  **not** name.
- **`cache/`** — the frozen query-embedding cache. Keeps a repeat run from re-embedding the
  same question text, which is what makes repeat-run identity assertable.
- **`receipts/`** — run-once receipts. A record that a specific run actually happened, against
  a specific corpus, on a specific commit.

## Rebuilding the corpus

`npm run eval:seed` deletes and re-seeds the declared corpus into `EVAL_TENANT_ID` through the
real ingestion pipeline (D-01). It is a **re-baseline event**, not a restoration: it produces
new chunk uuids and new vectors.

## About the old paths

`.planning/phases/03-embeddings-vector-storage-the-bulgarian-retrieval-gate/` and
`.planning/phases/04-rag-chat-citations-the-refusal-gate/` prose still references the old
`…/eval/` paths. That is deliberate. Those are closed phase records — they are history and are
not rewritten to match a later layout. Only executable code was repointed.

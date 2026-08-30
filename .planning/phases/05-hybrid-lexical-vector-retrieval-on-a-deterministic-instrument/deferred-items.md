# Deferred items — Phase 5

Discovered during execution, deliberately not fixed in the plan that found them.

## From 05-01

### The frozen corpus is 4 documents; v1.0 was measured on 6

`scripts/eval-seed-corpus.mjs` seeds exactly the four documents plan 05-01 declared:
`prilojenie-6.pdf`, `MAP_Guidance_BG.pdf`, `p516.pdf`, `injection-bg-en.md`. The live v1.0
corpus also held `Terms of Service Template (PDF).pdf` (5 chunks) and `headings-bg.docx`
(1 chunk) — 143 chunks in total against the rebuild's 138.

This does **not** affect the gate: the frozen 40 are `document_title`-scoped (D-02), so the size
of the haystack cannot move them. It **does** affect every unscoped fixture:

- `eval/fixtures/eval-crosslingual-bg-en.json` targets the Terms-of-Service template, which is
  not in the frozen corpus. Preflight will fail on it, correctly.
- `eval/fixtures/eval-unanswerable-*.json` were calibrated against the larger haystack.

The bytes are preserved at `eval/corpus/not-declared/terms-of-service-template.pdf` so this is a
one-line change to `CORPUS` whenever a later plan decides the unscoped fixtures matter.
`headings-bg.docx` is already committed at `tests/fixtures/headings-bg.docx`.

**Decide this in 05-06**, where the baseline is re-confirmed on the new instrument — that is the
plan that first has to say which fixtures it is re-running.

### The stamped fingerprint describes the DEFAULT tenant, not the eval tenant

Every number in this phase so far — including the two 05-02 identity runs — was measured against
`DEFAULT_TENANT_ID`, whose corpus is the live v1.0 one: **6 documents / 144 chunks**, fingerprint
`474e2cc87853…`. That is what both fixtures are now stamped with, because it is the corpus the
`0.600` / `0.550` baselines were taken on and re-baselining before re-confirming them would have
destroyed the comparison this phase exists to make.

`EVAL_TENANT_ID`'s rebuilt corpus is 4 documents / 138 chunks and has a **different** fingerprint.
The moment a run is pointed at it, both fixtures must be re-stamped with `--write-fingerprint` and
the baseline re-measured — the fingerprint gate will refuse to score until that happens, which is
the mechanism working, not an obstacle.

`eval-retrieval.mjs` has no `--tenant` flag; `searchChunks` takes the seam but the runner passes
nothing. **Decide in 05-06** along with the 4-vs-6-document question above: they are the same
decision seen from two sides.

### `npm run eval:seed` output is buried under pdf.js warnings

Seeding three PDFs emits ~60 lines of `Warning: TypeError: Math.sumPrecise is not a function` and
font-substitution notices from the bundled PDF.js, on stderr. Harmless — extraction is correct
and the character counts match the v1.0 record exactly — but the script's own twelve lines are
hard to find without `2>/dev/null`. The same filter `scripts/retrieval-verify.mjs` applies to
`MaxListenersExceededWarning` would work here. Cosmetic; not fixed because it is not this plan's
task and swallowing warnings from an extraction library is a decision worth making deliberately.

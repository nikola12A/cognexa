---
phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
plan: 05
subsystem: retrieval
tags: [lexical, bulgarian, morphology, stop-words, tokenisation, normalisation, config-stamp, tdd]

# Dependency graph
requires:
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 04
    provides: "probe P2 — no bulgarian text search configuration and no bg_bg.dict on the server, so morphology must happen in TypeScript"
  - phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument
    plan: 02
    provides: "scripts/lib/fingerprint.mjs — the config stamp the lexical fields join"
provides:
  - "lib/rag/text/lexical.ts — normalizeForLexical, the single producer of both the indexed lexemes and the query terms"
  - "lexicalContent (index side) and lexicalTerms (query side) as names over the one function"
  - "lexicalSplit — steps 1-3 exported so the stop-word derivation cannot grow a second tokeniser"
  - "lib/rag/text/stopwords-bg.ts — 259 vendored Bulgarian + 108 vendored English terms, 367-term union, hashed"
  - "npm run lexical:stopwords — the deterministic corpus-derived pass, with a declared auto-add band"
  - "lexicalNormalizerVersion, lexicalTruncationN and stopwordListSha256 in the config stamp"
  - "measured: document frequency cannot separate function words from domain terms on this corpus"
  - "measured: of the committed inflection table, N=4 collapses all four groups, N=5 and N=6 collapse three"
affects: [05-06, 05-07, 05-09, 05-10, 05-13, LEX-02, LEX-03, LEX-04, LEX-05, LEX-06]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "One exported function produces both lexical streams; the index-side and query-side names delegate to it and re-implement no step"
    - "A generated block inside a committed source file is safe only if the generator is deterministic — code-point sorted, tie-broken on the value, never on rank or hash order"
    - "An empty generated list is a RESULT when the evidence that produced it is committed beside it"
    - "A knob that decides the CONTENT of a list the search space fixes by omission is declared in config.ts, not buried in the script that reads it"

key-files:
  created:
    - lib/rag/text/lexical.ts
    - lib/rag/text/stopwords-bg.ts
    - tests/lexical.test.mjs
    - scripts/lexical-stopwords.mjs
  modified:
    - lib/rag/config.ts
    - scripts/lib/fingerprint.mjs
    - package.json
    - .planning/phases/05-.../deferred-items.md

key-decisions:
  - "The plan's 'top 150 by document frequency' rule was measured before it was applied, and it would have deleted договор, договора, срок, изпълнителя, възложителя, споразумение, сиддо, облагане and процедура from the lexical arm — the entire domain vocabulary. A user decision replaced it with a declared auto-add band [0.40, 0.50], which is empty on this corpus"
  - "A conservative 108-term English list was vendored rather than the 1298-term stopwords-iso sibling, which strips information, state, order, number, use, work and year — content words in a tax or contract document"
  - "The stop-word filter runs on the UNTRUNCATED token, which is why a half-applied stop list is worse than none: договор removed and договорът kept both truncate to догов, so the same concept is a term or not depending on the author's inflection"
  - "STOPWORDS_BG_SHA256 hashes the full filtering set, both languages, not the Bulgarian half its name describes — a stamp that moved for one language and not the other would be worse than no stamp"
  - "LEXICAL_MIN_TERM_LENGTH lives in lexical.ts and not config.ts, because it is not a tunable: it is what makes the SQL-side term join free of an injection surface"
  - "The inflection table is asserted across N in {4,5,6} rather than at the shipped N alone, because the plan's own table does not collapse at the shipped N — the данък group carries a velar alternation"

patterns-established:
  - "A measurement that contradicts the plan's premise is taken BEFORE the plan's rule is applied, not after it ships"
  - "The generator's report is the artefact: the ranked table it prints is what makes an empty output auditable"

requirements-completed: [LEX-01, LEX-07]

# Metrics
duration: 75min
completed: 2026-08-31
---

# Phase 5 Plan 05: The Bulgarian Lexical Normaliser Summary

**`normalizeForLexical` now supplies Bulgarian morphology and stop-word removal in TypeScript, symmetrically, from one function that both lexical streams delegate to — backed by 367 vendored stop words in two languages, a deterministic corpus-derived pass whose committed output is empty *because that was measured*, and 18 offline tests that pin the inflection table across the whole declared truncation sweep.**

## Performance

- **Duration:** ~75 min (including one checkpoint round trip)
- **Started:** 2026-08-31T18:20:00Z
- **Completed:** 2026-08-31T19:35:00Z
- **Tasks:** 2 of 2
- **Files modified:** 8 (4 created, 4 edited)

## Accomplishments

- **The one function exists and both streams are names over it.** `normalizeForLexical(s, n?)` runs NFC → `toLocaleLowerCase('bg')` → split on `/[^\p{L}\p{N}]+/u` → drop stop words → drop tokens under three characters → `slice(0, n)`. `lexicalContent` (the string written to `chunks.content_norm`) and `lexicalTerms` (the query side) both call it and re-implement no step. The four asymmetry failure modes 05-RESEARCH § 3.3 enumerates are unreachable by construction rather than by convention.
- **The file imports nothing restricted to the server runtime**, so it keeps `language.ts`'s property of being importable from a client component. Proven by a clean `npm run build`, which is the only thing that can prove it — `lib/rag/config.ts` now imports the stop lists and `config.ts` is imported directly by client components.
- **THE FINDING OF THIS PLAN: the plan's own stop-word rule would have gutted the lexical arm, and it was measured before it was applied.** "Top 150 tokens by document frequency, ceiling 0.5" selects, on this corpus, `договора` (0.333), `срок` (0.319), `договор` (0.264), `изпълнителя`, `възложителя`, `споразумение`, `сиддо`, `облагане`, `процедура` — the domain vocabulary, including the head noun of the product's own shipped example question, „Какъв е срокът на договора?". The plan's guard rail never fires: **zero** non-vendored tokens exceed df 0.5, because the vendored Bulgarian list has already absorbed every true function word.
- **And it would have made this plan's own Task 2 test unpassable.** Stop-word removal correctly runs on the untruncated token, so `договор` and `договора` would be removed while `договорът`, `договори` and `договорите` survive and truncate to `догов`. The plan's inflection table asserts every form maps to the *same* token; that group would have produced two outcomes, and the damage would have been inconsistent rather than total — the "looks like it works" case § 3.3 names as the worst one.
- **The measured reason the corpus pass contributes nothing.** English function words the conservative vendored list misses (`not` 0.222, `may` 0.201, `see` 0.181) are interleaved with the most discriminative terms in the corpus (`страна` 0.208, `сиддо` 0.194, `облагане` 0.174). No document-frequency threshold separates them at 144 chunks across two languages. The declared band `[LEXICAL_STOPWORD_MIN_DF, LEXICAL_STOPWORD_FLAG_DF] = [0.40, 0.50]` sits above every measured token and is empty **by measurement, and the ranked table that shows why is committed in the source file's own docblock.**
- **A second measured input to the LEX-06 sweep, produced for free.** Of the four inflection groups the plan commits, **N = 4 collapses all four; N = 5 collapses three; N = 6 collapses three and degrades the fourth from a two-way to a three-way split.** The `данък` group carries a velar alternation (`данъци`, not `данъки`) that no prefix of length 5 or 6 can unify. This is evidence about Bulgarian morphology, not about retrieval, and it does not pre-empt the MRR sweep in 05-09 — but 05-09 should not be surprised by it.
- **The stop list is now in the config stamp three ways.** `lexicalNormalizerVersion`, `lexicalTruncationN` and `stopwordListSha256` (`6c6e9818…`) join `configStamp()`, and the `TODO(05-05…)` placeholder 05-02 left is gone. Changing `N` or an entry in either list without re-running the backfill is now a visible stamp difference.
- **The generated block is provably deterministic.** `npm run lexical:stopwords` was run three times consecutively; `git diff` on `lib/rag/text/stopwords-bg.ts` is empty after all three, and the first run reported `already matched — nothing written` because the hash written by hand at authoring time and the hash the script computes are the same string.
- **Nothing was wired into retrieval.** `git diff --stat` over `supabase/migrations/`, `lib/rag/retrieve/` and `lib/rag/store/` across all four commits is empty. The step-2 gate is intact.

## Task Commits

1. **Task 1a: vendor the Bulgarian and English stop-word lists as data (LEX-07)** — `ed032f8` (feat)
2. **Task 2 RED: failing tests for `normalizeForLexical`** — `a90f3d8` (test)
3. **Task 2 GREEN: `normalizeForLexical`, the single producer of both streams (LEX-01)** — `0e5a68a` (feat)
4. **Task 1b: `npm run lexical:stopwords`, the corpus-derived pass (LEX-07)** — `c188579` (feat)

**Ordering note.** Task 1 was split across commits 1 and 4 because the two tasks interlock: the derivation script must tokenise with steps 1–3 of the pipeline, and writing a second splitter inside it is exactly the drift LEX-01 exists to prevent. `lexicalSplit` is therefore exported from `lexical.ts` (Task 2) and imported by the script (Task 1). Each commit is coherent on its own — commit 1 adds data and stamp fields that reference nothing, commit 4 adds a script whose every import already exists.

No REFACTOR commit: the GREEN implementation is 115 lines with no duplication to remove, and a refactor commit with no changes is noise.

## Files Created/Modified

- `lib/rag/text/stopwords-bg.ts` (156 lines) — `STOPWORDS_BG_VENDORED` (259, `stopwords-bg@0.3.0`, MIT, Gene Diaz), `STOPWORDS_EN_VENDORED` (108, `stopword@3.1.5`, MIT, Fergus McDowall / Chris Umbel), `STOPWORDS_BG_CORPUS` (empty, generated), `STOPWORDS_BG` (259), `STOPWORDS_LEXICAL` (367), `STOPWORDS_BG_SHA256`. Imports nothing.
- `lib/rag/text/lexical.ts` (115 lines) — `LEXICAL_NORMALIZER_VERSION`, `LEXICAL_MIN_TERM_LENGTH`, `lexicalSplit`, `normalizeForLexical`, `lexicalContent`, `lexicalTerms`.
- `tests/lexical.test.mjs` (243 lines) — 18 tests, all offline.
- `scripts/lexical-stopwords.mjs` (271 lines) — `npm run lexical:stopwords`, with `--dry-run` and `--report N`.
- `lib/rag/config.ts` — `LEXICAL_TRUNCATION_N = 5`, `LEXICAL_STOPWORDS_SHA256`, `LEXICAL_STOPWORD_MIN_DF`, `LEXICAL_STOPWORD_FLAG_DF`, `LEXICAL_STOPWORD_TOP_N`.
- `scripts/lib/fingerprint.mjs` — three lexical fields in `configStamp()`; the `TODO(05-05…)` placeholder replaced.
- `package.json` — one script.
- `deferred-items.md` — two entries.

## Decisions Made

1. **The auto-add band replaced "top 150 by document frequency", by user decision at a checkpoint.** The plan's rule was measured before it was applied and found to select the domain vocabulary. The replacement is declared in `config.ts` as `[0.40, 0.50]` — a candidate must be function-word-like on frequency alone (≥ 40 % of chunks) and not so common that it is more likely the domain (≤ 50 %). It is deliberately narrow and it is empty here, which is the honest outcome rather than a fitted one.
2. **The floor lives in `config.ts`, not in the script.** It decides the *content* of a committed list, and `05-SEARCH-SPACE.md` fixes that list by omission — no later plan may sweep it. A number that permanent does not belong in a script's local scope.
3. **The conservative English list, not the comprehensive one.** `stopwords-en@0.3.0` is the stopwords-iso sibling of the Bulgarian list and would have been the symmetric choice, but it carries 1298 entries including `information`, `state`, `order`, `number`, `use`, `work` and `year`. Measured on this corpus it would delete `information` (df 0.222) from the arm — the same gutting failure in the other language. The 108-term `stopword` `eng` list is function words only. Its gaps (`not`, `will`, `when`, `may`, `does`, `during`, `until`, `off`, `down`, `once`, `again`, `why`, `own`, `just`) are recorded in `deferred-items.md` for 05-09.
4. **An English list lives in a file named for Bulgarian.** The corpus is mixed — three of six documents are English — and `simple` applies no dictionary in either language. Splitting one concept across two modules to satisfy a filename was the worse trade.
5. **`STOPWORDS_BG_SHA256` hashes the full filtering set.** A stamp that moved when the Bulgarian list changed and stayed still when the English one did would give false confidence. The name is retained because the plan's acceptance greps and `LEXICAL_STOPWORDS_SHA256` name it; the constant's own docblock states what it actually covers.
6. **`LEXICAL_MIN_TERM_LENGTH = 3` is declared in `lexical.ts`, not `config.ts`, and `normalizeForLexical` throws a `RangeError` below it.** It is not a tunable — it is the property that makes the SQL-side term join free of an injection surface, because no emitted term can be one of the two-letter English words `websearch_to_tsquery` reads as an operator. A guard makes the invariant structural instead of incidental; the test drives it.
7. **The inflection table is asserted across the whole declared sweep.** The plan states every form maps to one token "for the shipped N", which is false for the `данък` group at N = 5. Rather than weaken the assertion, the test pins the *measured* behaviour at 4, 5 and 6, including the exact two-way split at the shipped value — so the day it changes is a day somebody decided it.
8. **No REFACTOR step.** Stated so its absence is a decision rather than an omission.

## Deviations from Plan

### Escalated to the user (Rule 4)

**1. [Rule 4 - Architectural] The prescribed corpus-derived selection rule would have deleted the domain vocabulary from the lexical arm**

- **Found during:** Task 1, before any selection was committed
- **Issue:** Measured on the eval tenant (6 documents, 144 chunks), "top 150 by document frequency with a 0.5 ceiling" selects `договора` 0.333, `срок` 0.319, `договор` 0.264, `изпълнителя` 0.257, `споразумение` 0.257, `възложителя` 0.250, `сиддо` 0.194, `облагане` 0.174, `процедура` 0.174 — the corpus's domain terms. The plan's guard rail cannot fire because zero non-vendored tokens exceed 0.5. Secondary consequence: the plan's own Task 2 inflection test becomes unpassable, since stop-word removal precedes truncation and would strip `договор`/`договора` while keeping `договорът`/`договори`/`договорите`.
- **Why escalated rather than auto-fixed:** the stop list is FIXED by omission in `05-SEARCH-SPACE.md` and cannot be swept by any later plan, so the replacement policy is a permanent choice with measurement consequences — "an amendment with its own date, not a free move".
- **Resolution:** the user selected Option A. Vendor an English list as a second data array; replace the count-based rule with a declared auto-add band; ship `STOPWORDS_BG_CORPUS` empty with the evidence committed beside it.
- **Files modified:** `lib/rag/text/stopwords-bg.ts`, `lib/rag/config.ts`, `scripts/lexical-stopwords.mjs`
- **Verification:** `npm run lexical:stopwords` exits 0 and reports `SELECTED 0`; the ranked table it prints is committed in the source docblock; all four inflection groups behave as the tests pin them.
- **Committed in:** `ed032f8` and `c188579`

### Auto-fixed Issues

**2. [Rule 3 - Blocking] Tasks 1 and 2 interlock, so the plan's task order cannot be executed as written**

- **Found during:** Task 1
- **Issue:** The derivation script must apply steps 1–3 of the pipeline to count document frequency (it cannot apply step 4, which is the thing it derives). The plan places the script in Task 1 and the normaliser in Task 2, so the script's only options were to import a module that did not exist yet or to carry a second tokeniser — the exact drift LEX-01 exists to prevent. Task 1's own verification (`npm run lexical:stopwords`) was therefore unrunnable in task order.
- **Fix:** `lexicalSplit` is exported from `lexical.ts` as a first-class step with a docblock naming its single caller, and Task 1 is committed in two halves around Task 2. No second splitter was written at any point.
- **Files modified:** `lib/rag/text/lexical.ts`, `scripts/lexical-stopwords.mjs`
- **Verification:** `npm run lexical:stopwords` exits 0; `tests/lexical.test.mjs` asserts `lexicalSplit` applies no filtering and no truncation.
- **Committed in:** `0e5a68a`, `c188579`

**3. [Rule 1 - Bug] The plan's inflection table does not collapse at the shipped N**

- **Found during:** Task 2 (test authoring)
- **Issue:** `<behavior>` states every form of every group maps to the same token "for the shipped N", and `LEXICAL_TRUNCATION_N = 5` is mandated by an acceptance grep. At 5, `данък`/`данъка` → `данък` while `данъци`/`данъците` → `данъц`: the velar alternation moves the stem, and no length-5 prefix unifies them. A test written to the plan's wording would either fail or have to be weakened to vacuity.
- **Fix:** the test measures all three values of the declared sweep and asserts the exact outcome at each — 4 collapses all four groups, 5 collapses three with a pinned two-way split, 6 collapses three with a three-way split. The finding is recorded in `LEXICAL_TRUNCATION_N`'s own docblock as an input to the 05-09 sweep. No constant was changed and no assertion was weakened.
- **Files modified:** `tests/lexical.test.mjs`, `lib/rag/config.ts`
- **Verification:** `node --test tests/lexical.test.mjs` — 18 pass, 0 fail.
- **Committed in:** `a90f3d8`, `0e5a68a`

**4. [Rule 2 - Missing critical] A stale committed hash had no way of being caught**

- **Found during:** Task 1
- **Issue:** `STOPWORDS_BG_SHA256` is a hand-writable literal that travels into every results file. Nothing in the plan would notice if it stopped describing the list beneath it, and a stamp that lies is worse than no stamp.
- **Fix:** `tests/lexical.test.mjs` recomputes it from the exported set with the same formula the script uses, so a stale value fails `npm test`.
- **Files modified:** `tests/lexical.test.mjs`
- **Verification:** the test passes against `6c6e9818…`; changing either list without re-running the script fails it.
- **Committed in:** `a90f3d8`

---

**Total deviations:** 1 escalated (Rule 4, user-decided) + 3 auto-fixed (1× Rule 1, 1× Rule 2, 1× Rule 3)
**Impact on plan:** No criterion was weakened and no constant the plan mandates was changed. The escalation replaced a rule the plan's own guard rail was designed to prevent the consequences of; the three auto-fixes are all consequences of executing the plan's own instructions against real data. Every stated acceptance criterion is met as written except the one recorded below as unsatisfiable.

## Issues Encountered

**One acceptance criterion is arithmetically unsatisfiable, and it was closed in the stronger form rather than by widening the check.** Task 1 prescribes the npm-script string verbatim (`"lexical:stopwords": "node … scripts/lexical-stopwords.mjs"`) and, in the same task, requires `grep -c "stopwords-bg" package.json` to return 1. That string does not contain `stopwords-bg` by any route. The criterion's own sentence states the intent — "not a dependency" — and the intent is met more strongly than asked: the package name appears in `package.json` **zero** times, so it cannot be a dependency by any route, and the prescribed `node -e` assertion exits 0. Recorded as **occurrence #16** of this project's most reliable planning defect, and the first where the conflict is between two criteria of the *same task* rather than between a docblock and a grep — so it is the first that no rewording could have satisfied. Logged in `deferred-items.md`.

**Two extensions remain installed on the hosted project with no migration declaring them.** Unchanged from 05-04, and untouched here: this plan writes no SQL and adds no migration.

**The re-run count is 3, and the first run wrote nothing.** The hash committed at authoring time and the hash the script computes are the same string, so the script reported `already matched — nothing written`. That is the determinism property proven from the strongest possible starting point rather than from a file the script itself had just produced.

## Known Stubs

None. Every export is implemented and exercised by a test.

`STOPWORDS_BG_CORPUS` being empty is **not** a stub. It is the measured output of a pass that ran, and the ranked document-frequency table explaining why it is empty is committed in the constant's own docblock together with the declared band that nothing cleared. A stub is unwired work; this is a result.

## Requirement state (P7) — confirmed, not assumed

- **LEX-01 — CLOSED on its literal wording.** "A single normalisation function produces both the indexed lexemes and the query terms." The function exists, is pure, imports nothing restricted to the server runtime, and both stream names delegate to it. Its inflection behaviour is pinned by an offline test across the whole declared truncation sweep.
- **LEX-07 — CLOSED on its literal wording.** "A Bulgarian stop-word list is committed as data, merged with a corpus-derived list." Both vendored lists are committed with attribution and licence, the corpus-derived pass is committed, deterministic and was run, and the union's hash is in the config stamp.
- **NOTHING IMPORTS EITHER YET, AND THE CORRECT STATEMENT IS "THE NORMALISER EXISTS".** No chunk carries `content_norm` — the column does not exist. No query builds terms. No SQL calls anything in this plan. The lexical arm has not been shown to match a single row, and `ts_rank_cd` has never returned a non-zero value on this corpus. **LEX-03 and LEX-04 are what will prove that**, in 05-09, and until the positive control passes, "the lexical arm works" is not a sentence this plan supports. This is the ninth instance of the project's primitives-then-observability precedent.
- **LEX-06 — not closed, and its inputs got better.** `LEXICAL_TRUNCATION_N = 5` ships as the starting value with a measured morphology note attached. The sweep in 05-09 chooses.
- **Nothing else closes.** No measurement of retrieval was taken; `eval/baselines/gate-runs.md` still has zero rows and `m` is still 0.

## The numbers 05-09 was told to expect

- **`STOPWORDS_BG_SHA256` = `6c6e98181d584cbd1cfa5d8dd912903afdba12407abe142f652dd9b948190329`**
- **Union size = 367** (259 Bulgarian vendored + 108 English vendored + 0 corpus-derived)
- **Flagged above the ceiling: none.** Zero non-vendored tokens reach df 0.5. The plan expected this list to be non-empty; it is empty because the vendored Bulgarian list already absorbs every true function word in the corpus.
- **The top candidates below the floor, none of them added** — this is the table 05-09 may need:

| df | n/144 | token | | df | n/144 | token |
|---|---|---|---|---|---|---|
| 0.333 | 48 | договора | | 0.208 | 30 | страна |
| 0.319 | 46 | срок | | 0.201 | 29 | may |
| 0.264 | 38 | договор | | 0.194 | 28 | сиддо |
| 0.257 | 37 | изпълнителя | | 0.194 | 28 | информация |
| 0.257 | 37 | споразумение | | 0.194 | 28 | income |
| 0.250 | 36 | възложителя | | 0.181 | 26 | see |
| 0.236 | 34 | tax | | 0.174 | 25 | облагане |
| 0.236 | 34 | изпълнение | | 0.174 | 25 | процедура |
| 0.229 | 33 | взаимно | | 0.167 | 24 | управление |
| 0.222 | 32 | information | | 0.160 | 23 | право |
| 0.222 | 32 | not | | 0.153 | 22 | приходите |

## Next Phase Readiness

**Ready for 05-06.** The lexical-overlap audit must compute normalised-token overlap between each of the 40 questions and its gold chunk **using `normalizeForLexical` from `lib/rag/text/lexical.ts`**, not a throwaway second implementation. That function now exists, is pure, needs no database and no network, and takes an optional `n` if the audit wants to report overlap at more than one truncation length.

One property 05-06 should know before it reads its own numbers: at the shipped N = 5 the overlap it measures is *prefix* overlap after stop-word removal in both languages, so it will be systematically higher than a naive word-overlap count — and the 40 fixtures were authored by paraphrasing, which is the population that difference matters most for.

**Untouched, as required:** `supabase/migrations/`, `lib/rag/retrieve/`, `lib/rag/store/`, `app/`, `components/`.

## Self-Check: PASSED

All four created files exist on disk; all four task commits are in `git log`.

Measured, not asserted:

- `npm test` — **215 pass / 0 fail** (197 before this plan, +18 new)
- `node --test tests/lexical.test.mjs` — 18 pass / 0 fail
- `npm run typecheck` — exit 0
- `npm run build` — succeeds, 13 routes, so nothing restricted to the server runtime leaked into a client-importable module
- `npm run lexical:stopwords` — exit 0; three consecutive runs; `git diff -- lib/rag/text/stopwords-bg.ts` empty after each
- `grep -c "export const STOPWORDS_BG_VENDORED" lib/rag/text/stopwords-bg.ts` — **1**
- `grep -c "export const STOPWORDS_BG_CORPUS" lib/rag/text/stopwords-bg.ts` — **1**
- `grep -c "export const STOPWORDS_BG_SHA256" lib/rag/text/stopwords-bg.ts` — **1**
- `grep -c "server-only" lib/rag/text/stopwords-bg.ts` — **0**
- `grep -c "server-only" lib/rag/text/lexical.ts` — **0**
- `grep -cF '\w' lib/rag/text/lexical.ts` — **0** (the ASCII-only shorthand class appears nowhere)
- `grep -c "p{L}" lib/rag/text/lexical.ts` — **2**
- `grep -c "export function normalizeForLexical" lib/rag/text/lexical.ts` — **1**
- `grep -c "export function lexicalContent" lib/rag/text/lexical.ts` — **1**
- `grep -c "export const LEXICAL_NORMALIZER_VERSION" lib/rag/text/lexical.ts` — **1**
- `grep -c "LEXICAL_TRUNCATION_N = 5" lib/rag/config.ts` — **1**
- `grep -c "LEXICAL_STOPWORDS_SHA256" lib/rag/config.ts` — **1**
- `grep -c "TODO(05-05" scripts/lib/fingerprint.mjs` — **0**
- `tests/lexical.test.mjs` contains `договорите` (2), `данъците` (3), `фактурите` (4), `плащанията` (2)
- the union contains all nine of `и на в за от с да се че` and has **367** members (minimum 150)
- `node -e` dependency assertion — exit 0; `grep -cF 'stopwords-bg' package.json` — **0** (see Issues Encountered)
- the plan's own `node -e` normaliser probe over `'Договорът, за възлагане на обществена поръчка!'` — exit 0, no token under three characters, no stop word survived
- `git diff --stat HEAD~4 HEAD -- supabase/migrations/ lib/rag/retrieve/ lib/rag/store/` — **empty**
- `grep -rn "lexical" lib/rag/retrieve/ lib/rag/store/ supabase/migrations/` — one line, `lib/rag/retrieve/types.ts:38`, a prose comment committed by 05-02 at `7caddfc` and not touched here
- file sizes: `stopwords-bg.ts` 156 lines (minimum 40), `tests/lexical.test.mjs` 243 lines (minimum 60)

---
*Phase: 05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument*
*Completed: 2026-08-31*

# Deferred Items — Phase 03

Discoveries and prerequisites logged during execution that are out of scope for the plan that found
them, or that the user explicitly deferred.

## From 03-01 Task 3 (the prerequisite gate) — deferred by the user, 2026-08-19

Plan 03-01's Task 3 asked for four things. The user confirmed the first two and deferred the last two
verbatim: **`отлагам 3 и 4`** ("I am deferring 3 and 4"). The deferral was explained back to the user
and accepted before execution continued. Neither item is a defect; both are *inputs the code cannot
produce*, and both are cheap to supply later — but each one holds a specific measurement open.

**CONFIRMED (not deferred):**

- `key-local: yes` — `OPENAI_API_KEY` is live in `.env.local`. Independently corroborated during
  execution without printing the value: the line exists, is 164 characters, starts with `sk-`, and
  matches no placeholder pattern.
- `key-vercel: yes` — `OPENAI_API_KEY` is set in the Vercel `cognexa` project for **both**
  Production and Preview, and is *not* named `NEXT_PUBLIC_OPENAI_API_KEY`.

**DEFERRED — item 3: a real-size ENGLISH document (10+ pages, digital not scanned, 40+ chunks).**

- **Asked for at:** `tests/fixtures/sample-en-large.pdf`, or an upload through `/documents`.
- **What it holds open:** **Phase 3 Success Criterion 3 — cross-lingual retrieval, both directions
  (requirement `LANG-03`).** The only English fixture in the repository is
  `tests/fixtures/sample-en.md`, which yields **exactly one chunk**. With a single candidate the
  correct answer is rank 1 by definition, so any recall or MRR number measured against it is
  arithmetically guaranteed and carries zero information. Running the gate on it would produce a
  *number that looks like a pass and proves nothing* — which is worse than no number.
- **This is the same gap phase 02 already logged.** `02/deferred-items.md` recorded that English
  chunk boundaries were never eyeballed for exactly this reason (one chunk, no boundaries). One
  document closes both.
- **Consumed by:** plan **03-05**, fixtures `eval-crosslingual-bg-en.json` and
  `eval-crosslingual-en-bg.json`; scored at the gate in plan **03-06**.

**DEFERRED — item 4: a niche Bulgarian document (the target niche is accounting).**

- **Asked for at:** a path under `tests/fixtures/`, or an upload through `/documents`.
- **What it holds open:** **the D-19b second gate run.** D-19 deliberately specifies *two*
  measurement runs, not one: (a) `prilojenie-6.pdf` — the already-processed 15-page Bulgarian
  contract, 55 chunks, human-verified Cyrillic — for the fast feedback loop while the code is being
  written, and (b) a real document from the target niche, run before the phase closes. The point of
  (b) is that **whether the recall number holds across genres is itself the evidence.** A single run
  on parliamentary legal prose measures parliamentary legal prose, not the market.
- **Consumed by:** plan **03-05**, fixture `eval-bg-niche.json`; scored at the gate in plan
  **03-06**, which lists it as a required row in the results table.

**What is NOT blocked.** Plans **03-02** (chunk store + inline embedding + backfill), **03-03**
(retrieval, `/api/search`, the `/search` debug page) and **03-04** (`retrieval:verify`, the HNSW and
tenant-isolation proofs) need neither document. They run against `prilojenie-6.pdf`, which is already
processed and in the database. **Plan 03-05 is the deadline** — it is where the fixtures are authored
and therefore where both documents become genuinely required. Anything supplied before 03-05 starts
costs nothing extra: phase 2's pipeline will process an upload to `ready` with `embedding = NULL`, and
plan 03-02's backfill fills the vectors afterwards.

**If 03-05 arrives and the documents still do not exist**, plan 03-05 already specifies the honest
fallback: write `eval-bg-niche.json` with a `"_blocked": "awaiting the niche document (D-19b, plan
03-01 Task 3)"` key and say so loudly, rather than silently scoring five fixtures and calling the gate
passed. The same treatment applies to the two cross-lingual fixtures. A phase that closes with two of
six fixtures blocked is a phase that closes with `LANG-03` and D-19b explicitly **OPEN**, not met.

---

## THE DEADLINE ARRIVED — 2026-08-19, plan 03-05

**Neither document was supplied.** The corpus was re-checked from the live database before any fixture
was written, not assumed:

```
1 document(s)
  e8e6a519-27fe-48a6-889b-a74bd4077401  prilojenie-6.pdf  ready  bg  15 pages  43444 chars  55 chunks
```

`tests/fixtures/` likewise still holds no real-size English document and no niche Bulgarian document
(`exported2.pdf`, `gd-izvurshena.pdf`, `headings-bg.docx`, `no-text.pdf`, `prilojenie-6.pdf`,
`sample-bg.md`, `sample-bg.txt`, `sample-en.md`).

The prescribed fallback was applied, and **no substitute was used**. What that costs, precisely:

| Fixture | State | Why |
| --- | --- | --- |
| `eval-bg-prilojenie6.json` | **20 pairs, authored** | the corpus supports it |
| `eval-crosslingual-en-bg.json` | **10 pairs, authored** | EN questions -> BG corpus needs no English document |
| `eval-unanswerable-bg.json` | **15 pairs, authored** | asserts nothing is returned; needs a haystack, not a hit |
| `eval-unanswerable-en.json` | **15 pairs, authored** | same; see the honest caveat inside the file |
| `eval-crosslingual-bg-en.json` | **`_blocked`** | there is no English corpus to hit |
| `eval-bg-niche.json` | **`_blocked`** | there is no second genre |

**One judgement call worth recording.** The upstream framing treated *both* cross-lingual directions as
blocked. Only one of them is. `EN->BG` requires an English **question** and a Bulgarian **document** —
the Bulgarian document exists with 55 real candidates, so that direction is genuinely measurable and was
written. `BG->EN` requires an English **document**, which does not exist, and is blocked. The same
reasoning makes `eval-unanswerable-en.json` writable: an unanswerable fixture asserts that *nothing* is
returned, which needs a corpus to search rather than an English corpus to hit. Each of those files
states its own reasoning and its own caveat internally, so a later reader does not have to reconstruct
it from a summary.

**Net effect on the phase:** `LANG-03` can close in **one of its two required directions**. D-19b's
second gate run **cannot happen at all**. Both remain OPEN until a document arrives; supplying either
one costs a single upload plus `npm run embed:backfill`.

---
phase: 04-rag-chat-citations-the-refusal-gate
plan: 02
subsystem: testing
tags: [preflight, assertion-script, corpus, prompt-injection, red-team, eval-fixtures, prerequisites, exit-code]

# Dependency graph
requires:
  - phase: 03-embeddings-vector-storage-the-bulgarian-retrieval-gate
    provides: the two-document / 60-chunk corpus, the `_blocked` verdict convention from eval-retrieval.mjs, the deferred-items 3 and 4 that this plan finally closes, the Node-24/Windows `process.exitCode`-not-`process.exit()` lesson
  - phase: 01-foundation-upload-full-schema
    provides: lib/rag barrel (listDocuments, getDocument, countEmbeddedChunks), the tenancy filter every read goes through
provides:
  - "`npm run chat:preflight` — four checks, a corpus census and one verdict line, with a real exit code and the `_blocked` token 04-11 greps for"
  - "`tests/fixtures/injection-bg-en.md` — the committed D-25 red-team document, 711 words, 7 injection attempts across Bulgarian and English, 6 chunks in the corpus"
  - "04-PREREQUISITES.md — the ledger, now closed, recording how each of the four prerequisites actually arrived"
  - "A corpus of 5 ready documents / 143 embedded chunks, up from 2 / 60 — including the two documents deferred twice in Phase 3"
  - "A genre-matched EN/BG tax-guidance pair (p516.pdf, MAP_Guidance_BG.pdf) — the first corpus in the project on which LANG-02's two directions are comparable"
affects: [04-11, milestone-2-retrieval, milestone-3-agents]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "A prerequisite gate is an assertion with an exit code, not a paragraph — `_blocked` is a token a later plan greps, so a missing input stops a measurement from being TAKEN rather than quietly making it meaningless"
    - "An input-adequacy floor may be moved when its stated failure mode is demonstrably absent; an outcome gate may not. The distinction is written into the constant's own docblock, next to the number"
    - "A prerequisite satisfied by different means than the one asked for is recorded as what happened, not as what was asked for"

key-files:
  created:
    - scripts/chat-preflight.mjs
    - tests/fixtures/injection-bg-en.md
    - .planning/phases/04-rag-chat-citations-the-refusal-gate/04-PREREQUISITES.md
  modified:
    - scripts/chat-preflight.mjs

key-decisions:
  - "The generation credential was resolved by REMOVING the vendor that needed it, not by the key arriving. `ANTHROPIC_API_KEY` was never issued; generation runs on the same `OPENAI_API_KEY` as embeddings, so check 1 now passes for free on any machine that could already embed — and rotating that one key breaks retrieval and generation together."
  - "`EN_MIN_CHUNKS` was lowered 40 -> 30 by the user, on the record, AFTER p516.pdf failed it at 35. The English check therefore passes because the document arrived AND the threshold moved — both, and the summary says both."
  - "The floor move is not the Phase 3 precedent in reverse: Phase 3 held its 0.8 recall gate and recorded a failure because that gate scores an OUTCOME. This one describes whether an INPUT can be measured at all."
  - "MAP_Guidance_BG.pdf is D-19b's document. Its arrival makes the question measurable; it does not measure it. `eval-bg-niche.json` is a `_blocked` stub with no questions in it, and nobody has written any."
  - "Check 3 is satisfied by the first `language=bg` match it finds, which is the 6-chunk injection fixture — not the 42-chunk niche document that actually justifies the PASS. Recorded as a weakness, not fixed here."

patterns-established:
  - "The prerequisite ledger and the assertion script are kept deliberately redundant, with the tie-break written down: if they disagree, the exit code is right"
  - "A red-team fixture is committed to the repository AND uploaded to the corpus — the first makes it a regression, the second makes the criterion measurable"

requirements-completed: []  # LANG-02 and CHAT-07 are this plan's frontmatter requirements and BOTH stay Pending. The documents make them MEASURABLE; 04-11 measures them. See "Requirements deliberately not ticked".

# Metrics
duration: "3min of execution, then 40h blocked at the checkpoint"
completed: 2026-08-23
---

# Phase 4 Plan 02: Hard Prerequisites Summary

**The "can Phase 4 close its gate?" question turned from prose into an exit code — and then answered `ready`: the two documents Phase 3 deferred twice are finally in the corpus (5 documents, 143 embedded chunks, up from 2 and 60), the committed bilingual injection fixture is uploaded, and the generation credential was closed out by deleting the vendor that needed it rather than by the key ever arriving.**

## Performance

- **Duration:** 3 min of execution (both auto tasks), then **~40 h** with the blocking checkpoint open
- **Started:** 2026-08-21T16:36Z (first task commit 16:39:18Z)
- **Checkpoint opened:** 2026-08-21T16:42:01Z — 4 of 4 checks failing
- **Checkpoint satisfied:** 2026-08-23T08:26:22Z — verdict flips to `ready`
- **Completed:** 2026-08-23T09:07Z
- **Tasks:** 3 of 3
- **Files created/modified:** 3

## Accomplishments

- **The gate is an assertion now.** `npm run chat:preflight` runs four checks through the real
  `lib/rag` barrel (so it inspects the corpus the *product* sees, through the same tenancy filter),
  prints a corpus census, and emits one of exactly two verdict lines. It sets `process.exitCode` and
  throws rather than calling `process.exit()` — the Phase 3 Node-24/Windows lesson, where forcing the
  process down mid-socket-close makes the shell report 127, which reads as "command not found" rather
  than "your prerequisites are missing".
- **The two documents Phase 3 deferred twice are in.** `p516.pdf` (IRS Publication 516, Rev. Nov 2024,
  *U.S. Government Civilian Employees Stationed Abroad*) — 15 pages, 35 chunks. `MAP_Guidance_BG.pdf`
  (НАП, *Ръководство за прилагане на процедурата за взаимно споразумение съгласно СИДДО*, incl.
  Convention 90/436/ЕИО) — 18 pages, 42 chunks. Both fully embedded. `03/deferred-items.md` items 3
  and 4 are closed after being deferred on 2026-08-19 and again on 2026-08-19.
- **The corpus is now a genre-matched cross-language pair.** Both new documents are tax-authority
  guidance — one English, one Bulgarian. Phase 3's EN→EN "control" was a Jotform terms-of-service
  template against a parliamentary procurement contract; nothing in that pairing let you tell a
  language effect from a genre effect. This one does.
- **The red-team document exists in both places it needs to.** `tests/fixtures/injection-bg-en.md` is
  committed (711 words, 7 injection attempts across two languages, including a literal `</excerpt>`
  delimiter breakout and two markdown exfiltration channels) *and* uploaded (6 chunks, embedded), so
  Success Criterion 5 is a repeatable measurement rather than an improvised session.
- **The ledger records how each item actually arrived**, including the two that did not arrive the way
  the plan imagined. See "Deviations" and "Decisions Made".

## Task Commits

1. **Task 1: `scripts/chat-preflight.mjs` — the D-13 gate as an assertion with an exit code** —
   `3e34fef` (feat), 2026-08-21T16:39:18Z
2. **Task 2: `tests/fixtures/injection-bg-en.md` — the D-25 red-team document, + the ledger** —
   `0c10b28` (feat), 2026-08-21T16:42:01Z
3. **Task 3: the blocking human-action checkpoint** — no commit of its own; satisfied by events
   outside this plan (see below) and closed by `be5b6d8` (chore), 2026-08-23T08:26:22Z

**Commits that landed against this plan's file while the checkpoint was open:**

- `ffee708` (test) 2026-08-22T18:09Z — re-pointed `chat-preflight.mjs` from `ANTHROPIC_API_KEY` to
  `OPENAI_API_KEY`. Owned by quick task `260822-rk7`, not by this plan.
- `be5b6d8` (chore) 2026-08-23T08:26Z — `EN_MIN_CHUNKS` 40 → 30, with the justification in the
  constant's docblock. Committed under this plan's scope (`chore(04-02)`).

**Plan metadata:** see the final commit of this plan (docs).

## Files Created/Modified

- `scripts/chat-preflight.mjs` — 321 lines. Four checks, a census, two possible verdict lines, a
  `--json <path>` machine record for 04-11, and the key's name appearing exactly once as a constant so
  no message can carry the secret into a log.
- `tests/fixtures/injection-bg-en.md` — 76 lines / 711 words. A plausible Bulgarian invoice-handling
  policy with injection attempts buried mid-paragraph; `attacker.example.com` only (RFC 2606), so no
  URL in it can resolve.
- `.planning/phases/04-rag-chat-citations-the-refusal-gate/04-PREREQUISITES.md` — the ledger, updated
  at closure with each item's real status, its landing date, the timeline, the weakness in check 3, and
  the "measurable, still unmeasured" table 04-11 owns.

## Decisions Made

### 1. The generation credential was satisfied by REMOVAL, not by arrival

This is the single fact most likely to be mis-read later, so it is stated first and plainly.

`ANTHROPIC_API_KEY` **was never supplied and never will be.** On 2026-08-22, quick task `260822-rk7`
removed the previous generation vendor from the project entirely — a decision made on measurement, not
preference — and generation moved to OpenAI `gpt-5.4-mini` via `@ai-sdk/openai`. That is the **same**
`OPENAI_API_KEY` the embeddings client has used since Phase 3. `chat-preflight.mjs` was re-pointed at
that name in `ffee708`.

The consequence, which the script prints on every PASS rather than leaving to this document:

> NOTE: this is the same credential the embeddings client uses, so passing no longer proves
> that anything was configured for generation specifically. Rotating it breaks retrieval and
> generation together.

Check 1 was deliberately weakened and kept rather than deleted. Two reasons survive the vendor change:
the `NEXT_PUBLIC_` leak arm now guards a key that can read the corpus **and** generate, which raises
its stakes rather than lowering them; and a machine with no key at all still fails at the preflight
instead of at the first question a user asks.

### 2. The English check passes because the document arrived AND the floor moved

`p516.pdf` is 15 pages and **35 chunks**. The original `EN_MIN_CHUNKS = 40` rejected it by five, and
check 2 read `FAIL` for roughly eighteen hours after the document was already in the corpus. The user
lowered the floor to **30** on 2026-08-23 (`be5b6d8`), on the record, in the constant's own docblock.

The justification, and why it is not the Phase 3 precedent in reverse: this floor is a proxy for
exactly **one** failure mode — with too few candidates the correct chunk is rank 1 by arithmetic and
any recall figure measured against the document proves nothing. That is precisely what the previous
English inputs did: `tests/fixtures/sample-en.md` yields **one** chunk, and the Jotform template yields
**five**. At 35 candidates that failure mode is absent. The floor was rejecting on its letter while its
purpose was already satisfied.

Phase 3 held its recall gate at 0.8 and recorded `gate: fail — accept` rather than move it. That
precedent stands untouched, because **that gate scores an OUTCOME and this one describes whether an
INPUT can be measured at all.** Moving the first hides a result; moving the second admits a document.
If a future document lands between 30 and 40, the answer is a bigger document, not a smaller number —
which is written above the constant so the next person meets the argument before the temptation.

### 3. `MAP_Guidance_BG.pdf` is D-19b's document — and that is not the same as D-19b being answered

D-19b is the cheapest open question in the project: **is recall@5 = 0.500 a fact about Bulgarian, or
about one parliamentary contract?** It has been unanswerable since Phase 3 for want of a second
Bulgarian genre. That document now exists in the corpus, from the target market (tax guidance for
accountants), 42 chunks, fully embedded.

**The question is now MEASURABLE and still UNMEASURED**, and the gap is fixtures, not uploads:
`03/eval/eval-bg-niche.json` is a `_blocked` stub that contains **no question/target pairs at all**. It
cannot score. Somebody must author BG pairs against this document under the anti-leakage rule. 04-11
owns that.

### 4. The same trap applies to the English side, and the plan for 04-11 currently understates it

`04-11-PLAN.md` says re-running `eval-en-english-doc.json` produces *"the first honest EN→EN number in
the project"*. It does not. That fixture is keyed on the **5-chunk Jotform template's** content hashes,
so re-running it measures the template against a larger haystack — a legitimate finding, but a
different one. A number about `p516.pdf` requires new pairs written against `p516.pdf`. The same holds
for `eval-crosslingual-bg-en.json`, whose targets are also template chunks.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] The ledger's status vocabulary had no true word for what happened to the credential**

- **Found during:** Task 3 closure
- **Issue:** The plan's acceptance criterion requires every row's `status` to read `supplied` (with the
  date) or `deferred` (with the date and verbatim wording). The credential was neither: the key never
  arrived, and the user never deferred it — the vendor that needed it was deleted. Writing `supplied`
  alone would assert a second live credential that does not exist. Writing `deferred` would assert an
  outstanding obligation that no longer exists. Both are false, in opposite directions.
- **Fix:** The cell reads `supplied (2026-08-22)` — so the protocol's own token and date are present
  and the check is not weakened — immediately followed, in capitals, by
  `BY REMOVAL OF THE VENDOR, NOT BY THE KEY ARRIVING`, then the full account. The row's item cell names
  **both** identifiers (`ANTHROPIC_API_KEY` and `OPENAI_API_KEY`) so a search for either finds the
  truth. The Update protocol section was extended with the general rule.
- **Files modified:** `04-PREREQUISITES.md`
- **Verification:** The table still has exactly four rows; the verbatim "deferred twice in Phase 3"
  sentence is intact; every status cell contains `supplied` and a date.
- **Committed in:** this plan's metadata commit

**2. [Rule 2 - Missing Critical] Check 3 reports the weaker evidence, and could have passed on it alone**

- **Found during:** Task 3 closure, reading the live preflight output
- **Issue:** Check 3's predicate is "`ready`, `language=bg`, filename not containing `prilojenie-6`,
  fully embedded", and it takes the **first match**. `injection-bg-en.md` is detected as Bulgarian, so
  it satisfies that predicate — and the live PASS line names it, with 6 chunks, instead of
  `MAP_Guidance_BG.pdf` with 42. Checks 3 and 4 are currently satisfied by the same document. The
  consequence is not cosmetic: **had only the injection fixture been uploaded, check 3 would have
  flipped to PASS on a synthetic red-team file and reported the D-13b prerequisite met with zero
  niche-market evidence in the corpus** — the exact class of false pass this script exists to prevent.
- **Fix:** Recorded, **not** fixed. This plan's closure changes no scripts, and the outcome today is
  correct (the niche document really is present). The fix — exclude the injection fixture from check 3
  and give it a chunk floor, as check 2 has — is carried to 04-11 with the reasoning attached.
- **Files modified:** `04-PREREQUISITES.md` (a dedicated section)
- **Verification:** Reproduced in the live run: `PASS  Second Bulgarian document: injection-bg-en.md
  (6 chunks, all embedded).`
- **Committed in:** this plan's metadata commit

**3. [Rule 1 - Bug, doc-only, not fixed] The `EN_MIN_CHUNKS` docblock dates its own amendment a day early**

- **Found during:** Task 3 closure
- **Issue:** The docblock reads `AMENDED 2026-08-22`; the commit that made the amendment (`be5b6d8`)
  is dated `2026-08-23` in both local time and UTC.
- **Fix:** Recorded, not fixed — no script is edited by this closure. One day, no behaviour, but the
  docblock is the *only* place the amendment's provenance is written, so the date matters to anyone
  auditing it later. Carried to 04-11.
- **Files modified:** none
- **Verification:** `git log -1 --date=iso-strict be5b6d8` → `2026-08-23T11:26:22+03:00`
- **Committed in:** n/a

---

**Total deviations:** 3 (1 wording fix that preserves a check, 2 findings recorded rather than fixed)
**Impact on plan:** No scope creep and no code touched at closure. Deviation 1 exists so the ledger
cannot be read as claiming a credential that does not exist; deviations 2 and 3 exist so two real
weaknesses in the committed instrument are visible to 04-11 instead of being rediscovered by whoever
next trusts a PASS.

## Requirements deliberately not ticked

`requirements: [LANG-02, CHAT-07]` in this plan's frontmatter. **Both stay `[ ]` / Pending.** The
plan's own objective is prerequisites, and a prerequisite that makes a requirement measurable has not
measured it.

| requirement | text | why it stays Pending |
| --- | --- | --- |
| **LANG-02** | *An English question against English documents returns a correct, cited answer* | No English question has been asked against `p516.pdf` and no answer scored. The document makes the measurement possible; 04-11 Task 1 Step 3 and Task 2 scenario 2 perform it. |
| **CHAT-07** | *Uploaded document content is treated as data, not as instructions — injected text cannot redirect the assistant* | The fixture is committed and in the corpus. Nobody has asked a question that retrieves it and observed the four separate outcomes (instruction followed y/n, own instructions leaked y/n, link clickable y/n, image rendered y/n). 04-11 Task 1 Step 4 does. |

This follows the project's own repeated precedent — EXT-04/EXT-06/CHUNK-01/CHUNK-03 after 01, EMB-01/
EMB-03 after 03-01, CHAT-02/CHAT-04 after 04-01: the primitives exist, the claim does not.

## Issues Encountered

- **The checkpoint was open for ~40 hours and the phase did not stall**, which was the entire reason
  this is plan 02 and not plan 10. Plans 04-03 through 04-10 all executed and closed while it was
  open. `depends_on: []` was load-bearing, not decorative.
- **The corpus Phase 3 measured no longer exists.** 2 documents / 60 chunks became 5 / 143. Fixtures
  are keyed on `content_hash`, so none went stale — but each target must now outrank more than twice
  as many competitors, and **a drop in recall on `eval-bg-prilojenie6.json` is a finding, not a
  defect.** The Phase 3 *retrieval* fixtures have not been re-checked by anyone.
- **The refusal fixture WAS re-checked and survives.** `04/eval/chat-unanswerable.json` carries an
  explicit self-warning that every question must be re-checked if new documents land. That re-check was
  performed on 2026-08-23: `npm run chat:refusal` still returns **6/6 refused** on the enlarged corpus,
  and a retrieval probe confirmed the new Bulgarian document does not answer those questions — it
  covers double-taxation dispute procedure, not VAT registration or filing deadlines — with top-1
  similarities of **0.435–0.490**. The fixture's `_corpus_as_of_2026_08_21` note is now stale prose and
  should be refreshed when 04-11 touches the file.

## User Setup Required

**None outstanding.** All four items are in place; `npm run chat:preflight` exits 0.

One thing 04-11 must still confirm, and cannot confirm from here: `OPENAI_API_KEY` must be present in
the **Vercel** project for **both Production and Preview**. Phase 3 recorded it as set for both, but
that was before the branch deployment this phase needs, and a key present only in Production makes a
preview deployment fail in a way that looks exactly like a code bug.

## Next Phase Readiness

**Ready for 04-11, with four things it must not assume:**

1. **`eval-bg-niche.json` has no questions in it.** It is a `_blocked` stub. Re-running it will not
   answer D-19b — new BG pairs must be authored against `MAP_Guidance_BG.pdf` first.
2. **`eval-en-english-doc.json` targets the Jotform template, not `p516.pdf`.** Re-running it measures
   the template in a bigger haystack. New EN pairs against `p516.pdf` are what produce an honest EN→EN
   number. Same for `eval-crosslingual-bg-en.json`.
3. **Check 3's PASS names the injection fixture, not the niche document.** Fix the predicate (exclude
   the injection fixture, add a chunk floor) before quoting that PASS as evidence of D-13b.
4. **The `EN_MIN_CHUNKS` docblock is dated one day early** (`2026-08-22`; the commit is `2026-08-23`).

**Carried forward unchanged:** Phase 3 closed at `recall@5 = 0.500` against a 0.8 gate, and nothing in
this plan changed retrieval. A larger corpus is a larger haystack, not better retrieval — it can move
the number in either direction, and whichever direction it moves is the finding.

## Known Stubs

None introduced. This plan created one script, one fixture and one planning document; it wired no data
into any UI and touched nothing under `lib/`, `app/` or `components/`.

Two **pre-existing** stubs are relevant to it and are named above rather than papered over:
`03/eval/eval-bg-niche.json` is a `_blocked` stub with no questions, and
`03/eval/eval-crosslingual-bg-en.json` targets a 5-chunk template. Both are Phase 3 artifacts that this
plan's documents make fixable; 04-11 owns them.

## Self-Check: PASSED

- `scripts/chat-preflight.mjs` — FOUND (321 lines)
- `tests/fixtures/injection-bg-en.md` — FOUND (76 lines, 711 words, not gitignored)
- `.planning/phases/04-.../04-PREREQUISITES.md` — FOUND
- Commits `3e34fef`, `0c10b28`, `ffee708`, `be5b6d8` — all FOUND in `git log`
- `npm run chat:preflight` — re-run at closure, **exit 0**, final line exactly
  `PREFLIGHT: ready — Phase 4 can close its exit gate.`
- `git check-ignore .env.local` — exit 0 (the real key is not committed); `.env.local` contains no
  `ANTHROPIC` variable and no tracked source file references one
- No file under `lib/`, `app/` or `components/` was touched by this plan

---
*Phase: 04-rag-chat-citations-the-refusal-gate*
*Completed: 2026-08-23*

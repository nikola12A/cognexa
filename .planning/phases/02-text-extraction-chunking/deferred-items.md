# Deferred Items — Phase 02

Discoveries logged during execution that are out of scope for the plan that found them.

## From 02-05 (the EXIT GATE)

All five Phase 2 success criteria were confirmed PASS by a human on the Vercel preview deployment
(see `02-HUMAN-UAT.md`). Nothing below is a failing behaviour. Both items are *evidence* gaps — a
number that was never written down — recorded so that "the human approved Phase 2" is never later
read as "every number in the acceptance criteria was quoted back".

- **The `[PROCESS]` log's own `emptyPages` value was never read off the deployed function.**
  Plan 02-05's Task 3 acceptance criterion for Success Criterion 5 asks for *both* numbers: the
  exact list the extractor logs (`console.info('[PROCESS]', …, 'emptyPages: N [..]')`, line 121 of
  `lib/rag/process.ts`) and the chunk-derived approximation the debug page renders in
  `Празни страници`. The user reported the page value — **0** — but did not open the Vercel runtime
  log to quote the log value alongside it. The two are therefore *inferred* to agree rather than
  observed to: the approximation read 0, and the local `npm run smoke:process` run on the identical
  file printed `emptyPages []`, so both known measurements of this document say zero. The
  cross-check that was actually specified — exact list versus approximation, **on the deployed
  environment** — has not been performed. It is one minute of work the next time a document is
  processed on a preview: open the deployment's Runtime Logs, find the `[PROCESS]` line, compare.
  Do it on a document that has *some* empty pages, where the two can genuinely disagree — on a
  fully digital PDF both are trivially zero and the check proves almost nothing. Low risk: the
  derivation is unit-reasoned (closed-range expansion, not endpoint-only) and the `page_count`
  it subtracts from comes from the same extractor that logs the exact list.

- **The Vercel deployment log was never read to confirm the build ran on Node 22.x.** Plan 02-05
  step 3 of `<what-built>` asks for this explicitly, because local development runs Node 24 while
  `openai@7` and `unpdf` both declare `>=22`, so "it works locally" says nothing about the
  function. What *is* established: `engines.node` is pinned to `"22.x"` in `package.json` and
  committed, Vercel honours that pin for both build and runtime, and the deployment successfully
  extracted a 15-page PDF into 55 chunks — so a runtime satisfying the dependencies' floor is
  proven by behaviour. The literal version string in the build log is what is missing. Lowest
  priority; check it the next time a deployment log is open for another reason.

- **Chunk-boundary quality was only eyeballed on the Bulgarian side.** Success Criterion 3 asks the
  operator to "scan ten chunks in each language and confirm none starts or ends mid-word or
  mid-sentence". The English fixture `tests/fixtures/sample-en.md` is short enough that it produced
  **exactly one chunk** (412 tokens), so there were no English chunk boundaries to inspect at all —
  a single chunk has only the document's own start and end. The Bulgarian side was checked across
  its three chunks, and plan 02-03 separately measured `prilojenie-6.pdf` at 55 chunks with 2 open
  endings. To close this properly, a longer English document (roughly 2 000+ words, so it produces
  five or more chunks) is needed. Low risk: `chunkDocument` is language-agnostic below the
  sentence splitter, and `splitSentences`' English abbreviation handling has its own unit tests.

## Environment facts established while closing the gate

Not deferred work — recorded here because a future phase that needs a preview deployment will hit
the same wall.

- **The Vercel project is now connected to the GitHub repository.** It was not before; the phase 1
  deploy went out by another route. Pushing a branch is now what produces a preview.
- **Vercel silently skips builds whose commit author email does not match an email on the connected
  GitHub account.** No error, no failed deployment — the push simply produces nothing, which reads
  exactly like a broken integration. Resolved by `git config --local user.email n75581408@gmail.com`
  (local repository only; `user.name` and the global config were left alone). If commits ever stop
  triggering previews again, check the author email first.

# Project Retrospective

*A living document updated after each milestone. Lessons feed forward into future planning.*

## Milestone: v1.0 — RAG MVP

**Shipped:** 2026-08-24
**Phases:** 4 | **Plans:** 26 | **Tasks:** 67 | **Commits:** 173 | **Days:** 17

### What Was Built

- **Phase 1** — A password-gated Next.js 16 app live on Vercel, browser-direct signed-URL upload to a private Supabase Storage bucket, and the *complete* Milestone-1 schema in one committed migration: `tenants` / `documents` / `chunks` with a nullable `vector(1536)`, an HNSW cosine index and a `SECURITY INVOKER` `match_chunks` that cannot be called without a tenant id.
- **Phase 2** — PDF / DOCX / TXT / MD → one `ExtractedDocument` with real page numbers and heading paths, an NFC + bigram mojibake gate, a cp1251 fallback for legacy Bulgarian text, and `chunkDocument` packing token-sized, sentence-respecting, page-attributed chunks.
- **Phase 3** — `lib/rag/embed/` and `lib/rag/retrieve/` as the codebase's only OpenAI and only vector-search call sites, a `/search` debug page with live top-k and threshold sliders, `npm run retrieval:verify` (index usability + tenant isolation at the database level), and `npm run eval:retrieval` reporting recall@5 / recall@1 / MRR against content-hash-keyed fixtures.
- **Phase 4** — `POST /api/chat` as the only generation call site: gate-1 refusal above the model, citations streamed before tokens, the abstention marker pumped out of the stream; plus the rehype `[n]` plugin, citation chips with quoted passages, the sources panel, and two committed instruments (`chat:refusal`, `chat:ttft`) that the success criteria are literally stated in terms of.

### What Worked

- **Shipping the whole schema in Phase 1 was the single highest-leverage decision.** HNSW builds fine on an empty table and `chunks.embedding` was nullable, so Phase 2 shipped completely without an embedding provider and Phases 2-4 needed zero migrations. The phase boundaries stayed clean because the data model never moved under them.
- **Gates written as exit criteria with a number, not a feeling.** "recall@5 ≥ 0.8" is falsifiable; "retrieval works well" is not. When Phase 3 missed, there was nothing to argue about — and the honest failure is what made Phase 4 correct.
- **Executing the escape hatch instead of recommending it.** D-21 said "if the gate fails, swap to `-large`". It was actually swapped, actually re-embedded, actually measured, and actually reverted when it lost. That converted a permanent open question ("would the bigger model have fixed it?") into a closed one for the cost of one afternoon.
- **Instruments as committed scripts with exit codes.** `chat:refusal`, `chat:ttft`, `eval:retrieval`, `retrieval:verify`, `chat:preflight` — each turns a success criterion into something re-runnable. The D-26 re-run reproducing 0.600 *bit-identically* on a 2.4×-larger corpus was only possible because the measurement was a script, not a session.
- **Refusing to tick a requirement that half-passed.** `CHAT-04` and `EMB-07` ship unticked with the evidence written against them. That discipline is why the corrections at the Phase 4 gate were catchable at all.
- **Human UAT on the deployed URL, not localhost.** Phase 2's whole gate was "a human reads Cyrillic on a *preview* deployment" — the failure mode was environment-specific and nothing else would have closed it. Phase 4 repeated the pattern and caught a valid-question refusal that no instrument reported.

### What Was Inefficient

- **The headline recall number was wrong for four days and propagated into six documents.** 0.500 was the *reverted* `-large` model's score; the shipped `-small` configuration always measured 0.600. The correct number was sitting in `03-RESULTS.md` §7.1 the whole time, inside a sentence nobody carried forward. **Cost:** every downstream document had to be corrected at the Phase 4 gate instead of being right from the start.
- **D-19b slipped three phases.** The niche Bulgarian document was deferred at Phase 3 plan 03-01, missed its plan 03-05 deadline, stayed an empty `_blocked` stub through the entire Phase 4 gate, and was finally closed *after* the milestone was declared complete. It took one fixture-authoring session. **It should have been a blocking prerequisite, not a deferred item** — it was the evidence that decided whether 0.600 described Bulgarian or one document.
- **The English corpus problem was known and tolerated for two phases.** Every English number before Phase 4 was measured against a 6-page / 5-chunk template or a one-chunk fixture, where the correct answer is rank 1 by arithmetic. Those numbers proved nothing and were nonetheless recorded and reasoned from.
- **A `reasoningEffort` value the model rejects with a 400 shipped green.** Typecheck, 171 tests, the build and both offline self-tests all passed while the product could not answer a single question, because none of them made a network call. Caught the same day, but only because someone ran it live.
- **Eleven checkpoint items were asked for and four were observed.** Plan 04-09's browser check requested eleven confirmations; the human approved four. The remaining seven were correctly recorded as *unexercised* rather than passed — but they then had to be re-gathered at 04-11 under gate pressure.

### Patterns Established

- **Dated annotation over rewriting.** When a claim turns out wrong, append a dated correction beneath it and leave the original unedited. The planning docs read as a *record* rather than as a rolling assertion, and superseded predictions stay visible — which is what let two false claims be caught rather than quietly disappearing.
- **`[x]` means the plan ran, not that the gate passed.** Made explicit in the roadmap after Phase 3, and it is now the project's convention.
- **One call site per external dependency.** `lib/rag/embed/` is the only OpenAI embeddings caller, `lib/rag/retrieve/` the only `match_chunks` caller, `POST /api/chat` the only generation caller — each enforced by a committed boundary test. Vendor swaps became one-file operations; the whole generation-vendor replacement was a quick task.
- **Tenancy by required argument.** Every `lib/rag/` helper takes `tenantId` as a required parameter, so the filter cannot be forgotten at a call site. There is no database safety net until RLS exists.
- **Anti-leakage rule for eval fixtures, and user review before the run counts.** Fixture questions are paraphrased, not lifted from the document, so the eval measures retrieval rather than string matching — and a gate run taken before the user reviews the questions does not count.
- **Success criteria stated in terms of a runnable instrument.** If a criterion cannot be checked by a script or a human on a deployed URL, it is not a criterion yet.

### Key Lessons

1. **Prove the hard thing before building on top of it — but if the proof fails, do not pretend it succeeded.** Phase 3 was designed so "a bad answer in Phase 4 is unambiguously a generation problem". The gate failed, that premise was explicitly *retired* rather than quietly kept, and Phase 4 was designed against the failure mode instead. The payoff was concrete: a fluent, well-cited, wrong-document answer was caught during the gate run rather than by a customer.
2. **A number quoted from the wrong row survives longer than a number nobody wrote down.** 0.500 propagated through six documents because it looked authoritative. **Record which configuration produced every measurement, in the same sentence as the measurement.**
3. **A deferred prerequisite does not get cheaper by waiting.** D-19b cost one session and blocked the project's central question for three phases. Prerequisites that decide *what a number means* should block, not defer.
4. **Green offline checks say nothing about a live API contract.** 171 passing tests coexisted with a product that could not answer a single question. Every external-API parameter needs one live probe.
5. **In this domain, the model is not the lever.** A 6.5×-more-expensive embedding model scored *worse*. Lexical overlap predicted retrieval success better than the model did. The levers are retrieval architecture — hybrid search, chunk size, scoping, reranking — not vendor choice.
6. **Measure the same fixture twice, on purpose.** Re-running the Phase 3 eval unchanged during Phase 4 produced a bit-identical result on a 2.4×-larger corpus. That single run served as a correction *and* as a reproducibility control, and it is what proved the scoped/unscoped divergence.

### Cost Observations

- Model profile: `quality` throughout (`.planning/config.json`), mode `yolo`, granularity `coarse`.
- Parallelization enabled; research, plan-check and verifier agents all on. Nyquist validation off.
- **Notable:** the most expensive artifacts in the milestone were not code. Phase 3's six plans produced ~1 200 LOC and a failing number; Phase 4's eleven plans produced the chat and three long results documents. **The evidence-gathering, not the implementation, dominated.** That is the correct ratio for a milestone whose entire purpose was to find out whether the core idea works — but it should be expected and budgeted for, not treated as overhead.

---

## Cross-Milestone Trends

### Process Evolution

| Milestone | Phases | Plans | Days | Key Change |
|-----------|--------|-------|------|------------|
| v1.0 | 4 | 26 | 17 | Baseline. Established dated-annotation discipline, `[x]` ≠ gate passed, one-call-site-per-vendor, and instruments-as-committed-scripts |

### Cumulative Quality

| Milestone | Test/fixture files | Committed instruments | Gates passed | Gates failed & accepted |
|-----------|--------------------|-----------------------|--------------|--------------------------|
| v1.0 | 21 | 5 (`eval:retrieval`, `retrieval:verify`, `chat:refusal`, `chat:ttft`, `chat:preflight`) | 3 of 4 phases | 1 (Phase 3, recall 0.600 vs 0.8) |

### Top Lessons (Verified Across Milestones)

*Needs a second milestone to cross-validate. The v1.0 candidates most likely to hold:*

1. Record the configuration alongside every measurement — a number without its provenance will be quoted wrong.
2. Prerequisites that determine what a number *means* must block, not defer.
3. Offline test suites do not validate live API contracts.

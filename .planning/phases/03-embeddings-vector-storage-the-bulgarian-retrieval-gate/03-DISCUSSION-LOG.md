# Phase 3: Embeddings, Vector Storage & the Bulgarian Retrieval Gate - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-08-11
**Phase:** 3-embeddings-vector-storage-the-bulgarian-retrieval-gate
**Areas discussed:** Embedding placement, Embedded text, Eval-set authorship, Eval corpus, Debug page, Relevance threshold, Verification mechanics, Partial-failure policy, Re-processing policy, Embedding visibility

**Mode:** interactive, one question per turn, conducted in Bulgarian at the user's request.

---

## Embedding placement in the pipeline

| Option | Description | Selected |
|--------|-------------|----------|
| Inside `/process` | `processDocument` grows one step; single endpoint; existing „Опитай пак" handles the already-written chunks | |
| Separate `/embed` route | Second fire-and-forget call; isolates cost; allows re-embedding without re-extraction; introduces an in-between status question | |
| Inline + backfill script | Inline for new documents, plus `embed:backfill` for NULL/stale vectors; doubles as the pre-built model-swap escape hatch | ✓ |

**User's choice:** Inline + backfill script
**Notes:** The backfill script's second role — the contingency path if recall@5 falls below 0.8 — is what made it worth building up front rather than only if needed.

---

## What text is sent to OpenAI per chunk

| Option | Description | Selected |
|--------|-------------|----------|
| `heading_path` + `content` | Fixes the mid-section chunk that never mentions its own topic; `chunks.content` untouched so citations are unaffected | ✓ |
| `content` only | Zero divergence between what is searched and what is shown; simplest | |
| Document title + `heading_path` + `content` | Most context; risk that the filename dominates the vector on short chunks and intra-document discrimination degrades | |

**User's choice:** `heading_path` + `content`
**Notes:** Research calls heading-prepending "the single cheapest retrieval-quality win in the whole pipeline". Phase 2 already captured `heading_path` for all three format families specifically so this would be available.

---

## Eval-set authorship

| Option | Description | Selected |
|--------|-------------|----------|
| Hybrid — Claude drafts, user edits | Implementation drafts ~20 questions under a hard anti-leakage rule; user reviews and rewrites every one before the gate counts | ✓ |
| User writes everything | Most honest; zero leakage risk; blocks the phase until written | |
| Claude generates, no review | Fastest; generator and searcher share a text surface, so recall inflates and the gate becomes ceremonial | |

**User's choice:** Hybrid
**Notes:** The anti-leakage rule was stated as a hard constraint under every option: the question must not reuse the chunk's distinctive keywords and must read the way a real client would ask.

---

## Eval corpus

| Option | Description | Selected |
|--------|-------------|----------|
| Real niche document + comparable English | The number that comes out is the number for the actual market; requires the user to source documents first | |
| Proven contract + public English document | Zero user effort; measures parliamentary legal prose rather than the niche's language | |
| Both — two separate measurements | Fast loop on `prilojenie-6` during implementation, then a real niche document before the phase closes | ✓ |

**User's choice:** Both — two separate measurements
**Notes:** Implies two sets of ~20 questions for review. Separately established: an English document of real size must enter the corpus regardless, because `sample-en.md` yields exactly one chunk and cross-lingual measurement against it would be meaningless.

---

## Retrieval debug page

| Option | Description | Selected |
|--------|-------------|----------|
| `/search` with full controls | Standalone page; top-k and threshold sliders, document filter; score/document/page/heading/text per result | ✓ |
| `/search` read-only | Fixed top-k and threshold from `config.ts`; shows exactly what Phase 4's chat will see; calibration becomes edit-constant-and-restart | |
| Extension of `/documents/[id]` | No new page; but searches one document only, while the cross-lingual criterion needs corpus-wide search | |

**User's choice:** `/search` with full controls
**Notes:** Established during the question that adjustable knobs here do not violate the project's "no user-facing tuning knobs" boundary — that rule governs the customer-facing product, and `/search` is an operator tool behind the shared password.

---

## Relevance threshold

| Option | Description | Selected |
|--------|-------------|----------|
| Single threshold = the lower of the measured values | One constant; all four language-pair numbers recorded; error leans toward "let it through to Claude" where Phase 4 has a second net | ✓ |
| Per-question-language threshold | Two constants via the existing `detectLanguage()`; sharper for monolingual cases but does not cover the cross-lingual pairs, where scores are lowest | |
| Phase 3 measures only, Phase 4 decides | Numbers recorded, constant left at 0.0; forces Phase 4 to build the refusal gate and calibrate simultaneously | |

**User's choice:** Single threshold = the lower of the measured values
**Notes:** The deciding argument: the correct floor depends on the pair (question language × document language), not the question's language alone, so a per-question-language threshold mis-serves exactly the cross-lingual case the phase exists to measure.

---

## Verification of HNSW scan and tenant isolation

| Option | Description | Selected |
|--------|-------------|----------|
| Automated script | `retrieval:verify` following the `db-verify` pattern; fails on `Seq Scan`, proves isolation, asserts the RPC raises without a tenant, cleans up | |
| Manual in Supabase SQL Editor | Zero new code, human reads the real plan; not repeatable, and adds to four already-open manual items from Phase 1 | |
| Script + one manual check | Script is the truth and runs on every change; user reads the plan once in the dashboard to confirm the script asserts something real | ✓ |

**User's choice:** Script + one manual check
**Notes:** Flagged before the choice: the isolation test writes a second tenant and a foreign chunk into the live hosted database, because Docker is still unavailable. Accepted, with a fixed test uuid and guaranteed cleanup.

---

## Partial embedding failure

| Option | Description | Selected |
|--------|-------------|----------|
| Whole document fails | Existing rule: any throw → `markFailed` → red pill → „Опитай пак"; preserves `ready` ⇒ fully searchable; costs a re-embed of under one eurocent | ✓ |
| `ready` with a visible missing-vector indicator | Document partially usable, loss visible; costs a new UI state and a second embedding path | |
| `ready` silently, log only | Least code; is exactly the "demo works until the client asks about section 7" scenario | |

**User's choice:** Whole document fails
**Notes:** The mechanism that makes the alternatives dangerous: `match_chunks` already filters `c.embedding is not null`, so missing vectors are skipped with no error anywhere.

---

## Re-processing policy

| Option | Description | Selected |
|--------|-------------|----------|
| Full recompute inline, cache only in backfill | No cache logic in `/process`; backfill's skip is its query predicate (`embedding is null` or stale model), not a cache | ✓ |
| Cache everywhere by hash + model | Fastest re-processing; a mis-keyed cache pairs a foreign vector with correct text and reads like a bad model during the gate | |
| Full recompute always, even in backfill | Simplest possible rule; an interrupted backfill restarts from zero every time | |

**User's choice:** Full recompute inline, cache only in backfill
**Notes:** Two facts shaped this: the embedded text is now `heading_path` + `content`, so `chunks.content_hash` alone is no longer a valid cache key; and a full re-embed of 55 chunks costs roughly $0.0005, so the cache buys seconds, not money.

---

## Embedding visibility in the UI

| Option | Description | Selected |
|--------|-------------|----------|
| `/documents/[id]` only | Summary header gains "embedded X/Y — model, dims"; document list untouched; exactly the extension Phase 2's D-23 reserved | ✓ |
| Also an indicator in the document list | Honest during the transition; costs a new UI state and per-poll counting for a condition that becomes unreachable after backfill | |
| Nowhere in the UI | Least work; means opening the dashboard whenever the question "which model was this one" comes up during the gate | |

**User's choice:** `/documents/[id]` only

---

## Claude's Discretion

- Batch size per embedding request; retry/backoff on 429 and 5xx
- `openai` SDK versus plain `fetch`
- Module layout under `lib/rag/embed/` and `lib/rag/retrieve/`, and the barrel's public surface
- Exact Bulgarian wording of new failure copy
- The eval runner's CLI shape and output format; the exact anti-leakage drafting instruction
- Slider ranges and defaults on `/search`
- Whether embedding is one pass over all chunks or interleaved with the chunk insert

## Deferred Ideas

- Per-language relevance thresholds (rejected here; revisit if the four recorded numbers diverge badly)
- Embedding indicator in the document list (rejected; the condition becomes unreachable)
- Per-chunk embedding cache on the inline path (rejected on risk-versus-value)
- Hybrid search — QUAL-02, Milestone 2
- Multi-turn query rewriting — QUAL-01, Milestone 2
- `hnsw.iterative_scan` and per-tenant partial indexes — Milestone 2
- `halfvec` / 3072 dimensions — unnecessary; `-large @ dimensions: 1536` needs no schema change
- The refusal behaviour itself — Phase 4, CHAT-04

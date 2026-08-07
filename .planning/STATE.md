# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-08-07)

**Core value:** A user uploads their company's documents and gets accurate, cited answers to questions about them — in Bulgarian and in English.
**Current focus:** Phase 1 — Foundation, Upload & Full Schema

## Current Position

Phase: 1 of 4 (Foundation, Upload & Full Schema)
Plan: — of — (not yet planned)
Status: Ready to plan
Last activity: 2026-08-07 — Roadmap created; 41 v1 requirements mapped across 4 phases

Progress: [░░░░░░░░░░] 0%

## Performance Metrics

**Velocity:**
- Total plans completed: 0
- Average duration: —
- Total execution time: —

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

**Recent Trend:**
- Last 5 plans: —
- Trend: —

*Updated after each plan completion*

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- [Roadmap]: The **full** `0001_init.sql` lands in Phase 1 — `documents`, `chunks` (nullable `embedding`), the HNSW index and `match_chunks`. HNSW builds on an empty table (unlike ivfflat), which is precisely what makes Phase 2 shippable with no embedding provider.
- [Roadmap]: Browser-direct signed-URL upload is a Phase 1 *structural* decision, not an optimisation — Vercel's 4.5 MB body cap is not configurable, and proxying works on a test PDF and fails mid-demo.
- [Roadmap]: Phase 3 owns the Bulgarian retrieval question as a hard exit gate (recall@5 >= 0.8) with no LLM in the loop, so a bad answer in Phase 4 is unambiguously a generation problem.
- [Roadmap]: Page attribution and heading path are captured in Phase 2 — retrofitting them means re-extracting and re-embedding every document.

### Pending Todos

[From .planning/todos/pending/ — ideas captured during sessions]

None yet.

### Blockers/Concerns

- **Bulgarian retrieval quality is the project's central unknown.** No benchmark exists for `text-embedding-3-small` on Bulgarian (MIRACL excludes it). Resolved or escalated at the Phase 3 exit gate; escape hatch (`-large` at `dimensions: 1536`) is pre-built via `embedding_model`/`embedding_dims` columns from the first migration.
- **Phase 2's failure modes are silent and one is environment-specific.** Exit criterion is deliberately a human reading extracted Bulgarian text on a Vercel preview deployment, not a unit test.
- **The similarity threshold for the refusal gate cannot be researched** — it must be calibrated on real data, separately for BG and EN, during Phase 3. Expect ~0.25–0.40 and expect the two languages to differ.

## Session Continuity

Last session: 2026-08-07
Stopped at: ROADMAP.md and STATE.md written; REQUIREMENTS.md traceability populated
Resume file: None

Next: `/gsd:plan-phase 1`

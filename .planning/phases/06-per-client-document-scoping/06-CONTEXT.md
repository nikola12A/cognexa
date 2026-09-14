# Phase 6: Per-Client Document Scoping - Context

**Gathered:** 2026-09-14
**Status:** Ready for planning

<domain>
## Phase Boundary

An accounting firm's documents are organised by the client they belong to, and retrieval
is structurally incapable of reaching a different client's document — enforced in the SQL,
visible in the UI, and proven against the deployed URL. This phase covers: a `clients`
table under `tenants`, `documents.client_id`, a client filter inside the retrieval SQL
function, client CRUD (create/rename/archive — never hard-delete), a persistent client
picker in chat, per-document assignment at upload and reassignment afterward, visible scope
labelling on every answer/refusal/citation, and a re-run of Phase 5's frozen-40 + held-out-20
fixtures once scoping ships.

We clarified HOW to implement this — the WHAT is fixed by REQUIREMENTS.md (SCOPE-01…15,
already very precisely specified) and ROADMAP.md (Phase 6 success criteria). New
capabilities are out of scope; see `<deferred>`.

</domain>

<decisions>
## Implementation Decisions

### Chat picker vs. the existing per-document filter

- **D-01: The client picker REPLACES the existing single-document dropdown in
  `components/chat/Composer.tsx`, it does not coexist with it.** Picking a client (or
  leaving "Общи документи на кантората" / no selection) scopes retrieval to that client +
  shared, full stop. There is no additional per-document narrowing inside a client
  selection — REQUIREMENTS.md's Out of Scope table explicitly bans "Per-client retrieval
  tuning knobs," and a document-level dropdown layered under a client selection is exactly
  that knob. This also matches the real workflow ("ask about this client"), not "ask about
  this file."
- The `documentIds` plumbing that already exists in `searchChunks` / `/api/chat` /
  `Composer.tsx` is superseded by a client-scoped equivalent, not extended alongside it.

### Client management surface

- **D-02: A new, dedicated `/clients` page**, added as a fourth link in `AppHeader.tsx`
  (alongside Чат / Документи / Търсене). It lists clients with inline rename (same
  editable-in-place interaction style, no dialog primitive needed) and an archive action
  per client, plus a row to create a new one.
- Follows the project's existing "no modal/dialog primitive" constraint: archiving uses the
  same two-step inline confirm pattern `Composer.tsx` already uses for „Нов разговор"
  (`MESSAGES.chatNewConversationConfirm` / `...Yes` / `...No`) rather than introducing a
  new confirmation mechanism.

### Upload & reassignment flow

- **D-03: A client selector appears in the upload flow before the file is picked**
  (defaulting to shared / no client), and **every row in the documents list
  (`components/upload/DocumentList.tsx`) gets its own inline client dropdown** that fires a
  reassignment update immediately on change. Both reuse the existing `<select>` styling
  Composer's document filter already established (`rounded-lg border border-neutral-300...`)
  rather than introducing a new control type.
- No batch-assignment UI. No "upload lands shared by default, assign later only" — the
  selector is presented at upload time, not deferred.

### Scope-label visual treatment

- **D-04: A small neutral badge appears above every assistant turn** (both an answered
  response and a refusal), naming the scope that was searched — e.g. "🔎 Клиент X + общи" —
  reusing the project's existing neutral-colour discipline (the accent colour stays reserved
  for the send control and focus rings; the badge is not accent-coloured).
- **Citation chips get the client name appended**, e.g. `документ.pdf, стр. 3 (Клиент X)`.
- Refusal copy (SCOPE-12) names the scope inside the badge, not by rewriting the refusal
  sentence itself — the sentence stays as REFUSE-02's isolated, unit-tested function
  produces it; the badge is the added surface, not a change to that function's output.

### Claude's Discretion

- Exact badge/pill markup, spacing, and Bulgarian wording beyond the pattern shown above.
- Whether `/clients` needs its own loading/empty states beyond what `/documents` already
  establishes as a pattern.
- The exact reassignment interaction detail (e.g. whether a reassignment shows a toast,
  matches the existing `router.refresh()` pattern documents.ts pages use, etc.) — implementer
  discretion within the existing UI conventions already scouted below.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Requirements & roadmap (authoritative on WHAT, not HOW)
- `.planning/REQUIREMENTS.md` § Per-Client Document Scoping — SCOPE-01 through SCOPE-15,
  the full precise requirement set for this phase
- `.planning/ROADMAP.md` § Phase 6: Per-Client Document Scoping — the five Success Criteria
  and the explicit "inherited risk from Phase 5" section (overfitting gap, 0.400 vs 0.800)
- `.planning/PROJECT.md` § Current Milestone: v1.1 — business trigger, default scoping
  behaviour (selected client + shared; no selection = shared only)

### Phase 5 carried-forward items this phase must consume
- `.planning/phases/05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument/05-RESULTS.md`
  §9 "Carried forward" — names four things Phase 6 must settle or consume:
  `hnsw.iterative_scan` (unset, pending this phase's own `explain` probe), the
  `listChunkHeadingPaths` / SCOPE-06 read (proven to be the *only* other read site of
  `chunks` by Phase 5's boundary test), the SCOPE-14 probe itself, and SCOPE-15's
  fixture-re-run obligation (frozen 40 **and** held-out 20, not just the 40)
- `.planning/phases/05-hybrid-lexical-vector-retrieval-on-a-deterministic-instrument/05-RESULTS.md`
  §4/§8 — the measured overfitting gap (32/40=0.800 frozen vs 8/20=0.400 held-out,
  non-overlapping Wilson intervals). Any Phase 6 reasoning about retrieval quality headroom
  must use 0.400 as the honest baseline, not 0.800.

### Schema & retrieval (research inputs to the SCOPE-14 probe — resolved by measurement, not this discussion)
- `supabase/migrations/0001_init.sql` — base schema: `tenants`, `documents`, `chunks`,
  original `match_chunks`
- `supabase/migrations/0003_hybrid_search.sql` — current `search_chunks_hybrid`, the ONE
  SQL function all retrieval goes through; comments explain why fusion lives in SQL
  specifically so Phase 6 has exactly one predicate location for the client filter
- `research/STACK.md` and `research/ARCHITECTURE.md` (referenced in ROADMAP.md as reaching
  opposite conclusions on join-vs-denormalise; the `explain (analyze, buffers)` probe named
  by SCOPE-14 is the decider, not this discussion)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `components/chat/Composer.tsx` — the exact `<select>` styling and disabled/busy-state
  pattern to reuse for the client picker (`rounded-lg border border-neutral-300 px-2 py-1
  text-xs...`), and the two-step inline confirm pattern (no dialog primitive) to reuse for
  archiving a client
- `lib/rag/retrieve/index.ts` — `searchChunks()` already threads an optional
  `documentIds` array through to `search_chunks_hybrid`; the client-scoping filter is
  architecturally the same shape (an additional required parameter through this one call
  site)
- `lib/rag/store/documents.ts` / `lib/rag/store/chunks.ts` — the established pattern for
  every table: tenant-filtered helpers, `resolveTenantId()` evaluation seam, `select('*')`
  banned, explicit column lists
- `components/upload/DocumentList.tsx`, `components/upload/UploadDropzone.tsx` — where the
  client selector (upload) and per-row reassignment dropdown (list) attach
- `app/(dashboard)/documents/page.tsx` — the page-owns-its-own-wrapper convention
  (`mx-auto max-w-4xl`) a new `/clients` page should follow for visual consistency

### Established Patterns
- Every table with customer data carries `tenant_id`, filtered explicitly at every call
  site in `lib/rag/` — `client_id` on `documents` (and wherever `chunks` ends up carrying it,
  per the SCOPE-14 probe) follows the same discipline, not RLS
- `SECURITY INVOKER` + tenant-id-as-first-required-argument on every retrieval RPC — the new
  client filter argument should follow the same "no default, so a forgetful caller gets a
  hard compile/runtime failure" shape SCOPE-05 already requires
- Neutral colour discipline: accent reserved for the primary action (send) and focus rings
  only; every other control (resets, filters, badges) is neutral
- No dialog/modal primitive anywhere in the app — confirmations are inline, two-step, in
  place

### Integration Points
- `app/(dashboard)/chat/page.tsx` → `ChatPanel` → `Composer` — where `documentId` state
  becomes `clientId` state
- `app/api/chat/route.ts` — `BodySchema` currently validates `documentIds`; becomes (or
  adds) a required client-scope field
- `lib/rag/store/chunks.ts` `listChunkHeadingPaths()` — explicitly flagged by SCOPE-06 and
  by Phase 5's own carried-forward note as the second, non-retrieval read that must be
  scoped too
- `components/shell/AppHeader.tsx` — where the new `/clients` nav link is added

</code_context>

<specifics>
## Specific Ideas

- Scope badge copy example given during discussion: "🔎 Клиент X + общи" above a turn,
  and `документ.pdf, стр. 3 (Клиент X)` on a citation chip. These are illustrative, not
  frozen final copy — exact Bulgarian wording is Claude's discretion (see above).
- The shared-bucket label itself is NOT open for discussion — REQUIREMENTS.md fixes it
  verbatim as "Общи документи на кантората" (SCOPE-03).

</specifics>

<deferred>
## Deferred Ideas

None raised during this discussion that fall outside the phase — the four areas discussed
were all within the SCOPE-01…15 boundary already fixed by REQUIREMENTS.md.

### Reviewed Todos (not folded)

None — `todo match-phase 6` returned zero matches.

</deferred>

---

*Phase: 06-per-client-document-scoping*
*Context gathered: 2026-09-14*

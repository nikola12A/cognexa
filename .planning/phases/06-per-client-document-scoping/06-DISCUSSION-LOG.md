# Phase 6: Per-Client Document Scoping - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-09-14
**Phase:** 06-per-client-document-scoping
**Areas discussed:** Chat picker vs. document filter, Client management surface, Upload & reassignment flow, Scope-label visual treatment

---

## Chat picker vs. document filter

| Option | Description | Selected |
|--------|-------------|----------|
| Client picker replaces it | Drop the per-document dropdown entirely; client (or shared) selection alone scopes retrieval | ✓ |
| Client picker narrows document dropdown | Keep both; client selection filters which documents the dropdown offers | |
| Client picker sits above, document dropdown removed only for now | Add client picker as required control; leave document dropdown wired but hidden | |

**User's choice:** Client picker replaces it.
**Notes:** Matches accountant workflow ("ask about this client," not "ask about this file");
per-document narrowing within a client selection would be the "per-client retrieval tuning
knob" REQUIREMENTS.md explicitly bans.

---

## Client management surface

| Option | Description | Selected |
|--------|-------------|----------|
| New /clients page | Fourth nav link, own page, inline rename + archive, no dialog primitive needed | ✓ |
| Inline on /documents | Fold into existing /documents page as a collapsible panel | |
| Minimal inline creation, no management page | Only create-on-the-fly from a dropdown; rename/archive deferred | |

**User's choice:** New /clients page.
**Notes:** Consistent with the existing three-link nav pattern and the inline-editing style
already used elsewhere (Composer's two-step confirm) — no new dialog primitive required.

---

## Upload & reassignment flow

| Option | Description | Selected |
|--------|-------------|----------|
| Client selector before upload, per-row reassign after | Dropdown before file picker (default shared); per-row reassign dropdown in the list | ✓ |
| Upload always lands shared, reassign only afterward | Skip upload-time picker; always reassign after | |
| Batch mode: upload multiple, assign client once after | Multiple unassigned uploads, one batch-assign step | |

**User's choice:** Client selector before upload, per-row reassign after.
**Notes:** Reuses the existing `<select>` pattern already established by Composer's document
filter; no new batch-selection UI needed.

---

## Scope-label visual treatment

| Option | Description | Selected |
|--------|-------------|----------|
| Small badge above each answer + refusal, chip suffix on citations | Neutral pill above every assistant turn; client name appended to citation chips | ✓ |
| Inline in the sentence, no separate badge | Weave scope into refusal/answer copy itself | |
| Persistent header label only, nothing per-turn | Rely solely on the always-visible client picker | |

**User's choice:** Small badge above each answer + refusal, chip suffix on citations.
**Notes:** Keeps the neutral-colour discipline (accent reserved for send + focus rings);
badge stays legible even on scroll-back or screenshot, independent of current picker state.

---

## Claude's Discretion

- Exact badge/pill markup, spacing, and final Bulgarian wording
- Whether `/clients` needs its own loading/empty states beyond the `/documents` pattern
- Exact reassignment interaction detail (toast, `router.refresh()`, etc.)

## Deferred Ideas

None — all four discussed areas stayed within the SCOPE-01…15 boundary already fixed by
REQUIREMENTS.md. No scope creep occurred during this discussion.

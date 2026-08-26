# Stack Research — v1.1 Hybrid Retrieval & Client Scoping

**Domain:** Adding Bulgarian-capable lexical retrieval + RRF fusion + per-client scoping to a live Next.js/Supabase/pgvector RAG system
**Researched:** 2026-08-26
**Confidence:** HIGH on Supabase platform availability (verified against Supabase's own build manifest and docs); HIGH on the RRF and pgvector mechanics; MEDIUM on Bulgarian-specific retrieval behaviour (no published Bulgarian IR benchmark exists — see PITFALLS.md); MEDIUM-LOW on reranker Bulgarian quality (vendor language lists checked individually, see § 3).

> **Scope discipline.** Everything already locked in `.planning/milestones/v1.0-research/STACK.md` stays locked. This document only covers what v1.1 *adds*. Nothing here proposes replacing Next.js, React, Tailwind, Supabase, pgvector, `text-embedding-3-small`, `gpt-5.4-mini`, `ai@7.0.73`, `js-tiktoken`, or the `lib/rag/` boundary.

---

## Executive Summary — the prescriptive answers

| Open question | Answer | Confidence |
|---|---|---|
| **True BM25 on Supabase?** | **NO. `pg_search` (ParadeDB) is not in Supabase's extension build manifest and cannot be installed.** Do not write "BM25" in the requirements. The lexical arm will be `ts_rank_cd` or PGroonga scoring, neither of which is BM25. | **HIGH** |
| **Bulgarian stemmer as a Postgres dictionary?** | **NO — all data-driven dictionary templates (`ispell`/hunspell, `synonym`, `thesaurus`, and even `simple`'s stop-word file) require files in `$SHAREDIR/tsearch_data` on the DB server filesystem. Supabase gives no filesystem access.** Branch closed. | **HIGH** (mechanism) / **MEDIUM** (no Supabase page states it; 10-min in-phase probe confirms) |
| **So where does stemming happen?** | **In the application layer, in TypeScript, in `lib/rag/text/`, applied symmetrically at index time and query time.** Start with **truncation stemming** (prefix normalisation at `N = 5`), not a BulStem port. | HIGH (placement) / LOW-MEDIUM (the value of `N`) |
| **Is there a maintained Bulgarian stemmer on npm?** | **NO.** Nothing exists. `bulstem`, `bulgarian-stemmer`, `node-bulstem`, `nlp-bg` are all 404. `snowball-stemmers@0.6.0` has no Bulgarian (Snowball itself has no Bulgarian algorithm). **You will write it yourself or truncate.** | **HIGH** |
| **Useful Bulgarian language data on npm** | `stopwords-bg@0.3.0` (MIT, 6.9 KB — solves PITFALLS § 9) and `dictionary-bg@2.0.0` (hunspell as *data*, tri-licensed GPL/LGPL/MPL). Neither is a stemmer. **Vendor the stop-word list; do not depend on it.** | HIGH |
| **`unaccent` on Cyrillic?** | **Verifiably a NO-OP on Bulgarian.** The default `unaccent.rules` in PostgreSQL contains exactly **two** Cyrillic rules — `Ё→Е` and `ё→е` — and `ё` is **not a letter of the Bulgarian alphabet.** Do not add it. | **HIGH** — the rules file was read directly |
| **The option nobody costed: PGroonga** | **`pgroonga@3.2.5` IS in Supabase's build manifest and has an official Supabase docs page.** Language-agnostic n-gram full-text search — it needs no stemmer at all. A genuine third arm for the "choose by measurement" comparison the milestone already commits to. | **HIGH** (availability) / **LOW** (Cyrillic tokeniser behaviour) |
| **RRF: library or hand-rolled?** | **Hand-rolled. There is no credible library and there should not be — it is four lines.** Formula and `k` in § 2.2. | HIGH |
| **RRF in SQL or TypeScript?** | **SQL, inside one new `hybrid_search` RPC — but return both input ranks as columns.** One round trip, boundary test stays intact, and TypeScript still gets everything it needs to log and test. | HIGH |
| **pgvector filtered search with `client_id`** | pgvector **0.8.2** on Supabase — confirmed from the build manifest, so `hnsw.iterative_scan` is available. Use **`strict_order`**, not `relaxed_order`, because RRF consumes rank positions. **And denormalise `client_id` onto `chunks`** — see § 4.1. | HIGH / MEDIUM-HIGH on the denormalisation argument |
| **Cross-encoder reranker** | **`rerank()` is already exported by the installed `ai@7.0.73`, and `@ai-sdk/gateway@4.0.59` is already deduped in the tree. Zero new npm packages, zero new vendor accounts.** Use `cohere/rerank-v3.5` via Vercel AI Gateway — **Cohere is the only vendor that names Bulgarian in its own docs.** | HIGH (mechanism) / MEDIUM (Bulgarian quality) |
| **New npm dependencies** | **Zero required.** One optional data file (`stopwords-bg`) that should be vendored rather than depended on. | HIGH |

---

## Recommended Stack (additions only)

### Core additions

| Technology | Version | Purpose | Why recommended |
|---|---|---|---|
| **PostgreSQL FTS, `simple` config** | built-in | Lexical arm tokenisation + `@@` matching | The only text-search machinery Supabase can be made to run for Bulgarian. It does **no** morphology — that is supplied by the application (§ 1.6). |
| **`ts_rank_cd` with an explicit normalisation bitmask** | built-in | Lexical relevance score | Cover-density ranking rewards query terms appearing *close together* — a far better proxy for "this passage answers the question" than raw term frequency, and it partially blunts the measured hub-chunk problem. **Never the default bitmask `0`.** |
| **`pg_trgm`** | contrib (any Supabase PG) | Alternative lexical arm, measured against the above | Morphology-agnostic by construction — a suffix difference costs 2–3 trigrams, not the match. **Only via `strict_word_similarity` / `<<%`.** |
| **`pgvector`** | **0.8.2** (already installed) | Vector arm + iterative scans under `client_id` filtering | `hnsw.iterative_scan` requires ≥ 0.8.0. Confirmed available. |
| **`ai`** | **7.0.73** (already installed) | `rerank()` via Vercel AI Gateway | Already in the tree. Verified to export `rerank`. **No upgrade, no new package.** |
| **`@ai-sdk/gateway`** | **4.0.59** (already installed, transitive) | AI Gateway provider | Already deduped on `@ai-sdk/provider-utils@5.0.28`. |
| **`cohere/rerank-v3.5`** (model string) | — | Cross-encoder reranker, the in-phase fallback lever | The only reranker whose vendor documentation **names Bulgarian**. Reached through AI Gateway, so no Cohere account. |

### Supporting

| Library / extension | Version | Purpose | When to use |
|---|---|---|---|
| `pgroonga` | 3.2.5 | Language-agnostic n-gram FTS | **Time-boxed third arm only.** Gate it on the C5 lexical-copy positive control; drop it if C5 does not come back near 1.0 within one session. |
| `stopwords-bg` | 0.3.0 (MIT, 6.9 KB) | Bulgarian stop-word list | **Vendor the data into `lib/rag/text/stopwords-bg.ts`; do not add the dependency.** Merge with the corpus-derived top-150-by-document-frequency list. |
| `@ai-sdk/cohere` | **4.0.28 EXACTLY** | Direct Cohere provider | **Only if AI Gateway is rejected.** 4.0.29+ duplicates `@ai-sdk/provider-utils`. |

### Development tools

| Tool | Purpose | Notes |
|---|---|---|
| `scripts/gen-types.mjs` (existing) | Regenerate `Database` types | Must be re-run after the `content_tsv` / `client_id` / `hybrid_search` migration. Docker is unavailable on this machine, so the existing `@supabase/postgres-meta` path stays the only one. |
| `db-verify.mjs` (existing) | Schema assertions against the hosted project | Extend with: exactly one retrieval function in `pg_proc`; `extversion` of `vector`; the tsvector column's presence; `chunks.client_id` agreeing with `documents.client_id`. |
| `explain (analyze, buffers)` | Prove where the `client_id` filter is applied | The five-minute check that decides § 4.1's schema question. |

---

## Installation

```bash
# npm: NOTHING IS REQUIRED.
#   - RRF is SQL.
#   - The Bulgarian normaliser is ~40 lines of TypeScript you write.
#   - rerank() is already exported by the installed ai@7.0.73.
#
# Optional, and preferably vendored as a data file instead of installed:
#   npm install stopwords-bg@0.3.0
#
# ONLY if Vercel AI Gateway is rejected in favour of a direct Cohere client:
#   npm install @ai-sdk/cohere@4.0.28      # NOT latest — 4.0.29+ duplicates provider-utils
```

```sql
-- Migration, only for the arm(s) that win the measured comparison:
create extension if not exists pg_trgm  with schema extensions;   -- trigram arm
create extension if not exists pgroonga with schema extensions;   -- time-boxed third arm
```

```bash
# Environment, only if the reranker is pulled in:
#   Local:    AI_GATEWAY_API_KEY=...     (one key, created in the Vercel dashboard, budget-capped)
#   Deployed: nothing — VERCEL_OIDC_TOKEN is injected automatically
```

---

## 1. Bulgarian lexical search in Postgres — what is actually available on Supabase

### 1.0 How "available on Supabase" was determined

Two independent authoritative sources, both queried 2026-08-26:

1. **Supabase's own extension build manifest** — the `supabase/postgres` repo, `nix/ext/` directory and `nix/ext/versions.json`. This is the set of *non-contrib* extensions Supabase compiles into its Postgres image. Queried via the GitHub API.
2. **Supabase's published per-extension docs pages** — `supabase.com/docs/guides/database/extensions/<name>`.

Contrib extensions (`pg_trgm`, `unaccent`, `fuzzystrmatch`, `btree_gin`, `pgcrypto`, …) ship with PostgreSQL itself and are enableable on Supabase without appearing in that manifest.

**Verbatim `nix/ext/` listing (2026-08-26):** `gdal, hypopg, index_advisor, orioledb, pg-safeupdate, pg_backtrace, pg_cron, pg_graphql, pg_hashids, pg_isolation_regress, pg_jsonschema, pg_net, pg_partman, pg_plan_filter, pg_regress, pg_repack, pg_stat_monitor, pg_tle, pgaudit, pgjwt, pgmq, pgroonga, pgrouting, pgsodium, pgsql-http, pgtap, pgvector, pljava, plpgsql-check, plv8, postgis, rum, supautils, timescaledb, vault, wal2json, wrappers`

**`pg_search` is absent. `pg_bm25` is absent. `pg_textsearch` is absent.**

### 1.1 True BM25 — **NOT AVAILABLE. Say so in the requirements.**

| Claim | Evidence | Confidence |
|---|---|---|
| ParadeDB's `pg_search` (the BM25 index extension) is not in Supabase's build manifest | The `nix/ext/` listing above | **HIGH** |
| Supabase does not ship it in any default allow-list | Vendor/community reporting: "AWS RDS, Supabase, and Neon do not yet ship `pg_search` in their default extension allow-lists" | MEDIUM |
| The Supabase↔ParadeDB "partnership" is a *separate-instance* integration, not an in-database extension | supabase.com/partners/paradedb is a partner listing with no enable command; supabase discussion #18061 records ParadeDB integrations with Alibaba Cloud, Ubicloud and Tembo and "no concrete plans with Supabase" | MEDIUM |
| `pg_search` is a Rust/`pgrx` C-ABI extension; Supabase permits no custom compiled extensions | Platform model | HIGH |
| TigerData's `pg_textsearch` (BM25, 2026) fails for the same reason | pgxn / vendor announcement | MEDIUM |

**Consequence for the milestone text.** `PROJECT.md` and `MILESTONES.md` say "hybrid **BM25** + vector fused with RRF" in several places. **That phrase is not deliverable on this platform.** The honest phrasing is *"hybrid lexical + vector, fused with RRF."* This matters beyond pedantry for two reasons this project has already been bitten by:

- It is exactly the "what shipped that the words oversell" failure the project committed to avoiding — and the outreach emails go out the day Phase 6 lands.
- BM25's saturating term-frequency (`k1`) and length normalisation (`b`) are precisely the properties that would have blunted **PITFALLS § 9's hub-chunk problem**. `ts_rank_cd` has **no IDF at all** and `ts_rank`'s length normalisation is **off by default**. Planning as if BM25's protections are present, then shipping `ts_rank_cd`, walks straight into the hub chunk.

> **Recommendation: amend the wording to "hybrid lexical + vector" in Phase 5's plan and record why. The gate (recall@5 ≥ 0.75) does not move.**

### 1.2 `to_tsvector('simple', …)` on Cyrillic — what it does and does not do

| Behaviour | Verdict on Bulgarian |
|---|---|
| Lowercases | ✅ Works on Cyrillic. `Д` → `д` is correct. |
| Splits by token class | ✅ Cyrillic runs are classified as `word` (not `asciiword`) and tokenise correctly. |
| Applies a stop-word list | ⚠️ **`simple` has NO stop-word file configured by default**, and you cannot install one (§ 1.5). So `и`, `на`, `в`, `за`, `от`, `с`, `да`, `се`, `че` become lexemes that match nearly every chunk. Feeds PITFALLS § 9 directly. |
| Stems | ❌ **Nothing. Zero morphology.** `договор` / `договора` / `договорът` / `договори` / `договорите` are five unrelated lexemes. |
| Normalises Unicode | ❌ No. (The pipeline already NFC-normalises at extraction, so this is covered upstream.) |

Snowball has no Bulgarian algorithm; there is no `bulgarian` text search configuration and there will not be one. Verified against the Snowball algorithm list — Czech, Polish, Russian, Serbian present; **Bulgarian absent**.

**`plainto_tsquery` / `websearch_to_tsquery` with `simple` on Cyrillic:** they *parse* fine — Cyrillic input yields Cyrillic lexemes, ANDed (`plainto_`) or ANDed/ORed with quoted-phrase support (`websearch_`). The problem is not parsing. It is that **the dictionary applied to the query is the same do-nothing `simple` dictionary applied to the index**, so query-side inflection survives verbatim and fails to match. Additionally **`websearch_to_tsquery` cannot emit prefix-match (`:*`) labels** — documented — so the "strip the suffix and add `:*`" trick forces hand-built `to_tsquery` strings, which means hand-built escaping, which means an injection surface on user text.

**Verdict: `to_tsvector('simple', content)` unmodified is a trap.** It runs, returns rows, throws no error, and matches the wrong things — the exact silent-failure shape PITFALLS § 7 describes. It is viable **only** with a TypeScript-side normaliser applied identically on both sides (§ 1.6).

### 1.3 `pg_trgm` — available, but the naive form is disqualifying

**Availability: HIGH.** `pg_trgm` is PostgreSQL contrib, enableable on Supabase with `create extension pg_trgm with schema extensions;` (matching the existing `vector` / `pgcrypto` convention in `0001_init.sql`).

**Viability over ~500-token chunk bodies — the decisive question, and the answer is nuanced:**

| Operator | Semantics | Verdict: 10-word query vs a ~1100-char Bulgarian chunk |
|---|---|---|
| `similarity(a,b)` / `a % b` | Symmetric; denominator is the **union** of both trigram sets | ❌ **Unusable.** The chunk's trigram set dwarfs the query's, so similarity ≈ 0.02–0.05 for *every* chunk. At the default `pg_trgm.similarity_threshold = 0.3` it matches **nothing, ever**. A naive `content % query` arm returns the empty set and looks like "trigrams don't work in Bulgarian." They do; it is being used wrong. |
| `word_similarity(a,b)` / `a <% b` | Finds the best-matching extent of `b`; not penalised by `b`'s length. Default threshold 0.6 | ✅ Viable |
| `strict_word_similarity(a,b)` / `a <<% b` | As above, extents aligned to word boundaries. Default threshold 0.5 | ✅ **Use this one.** `strict_word_similarity('договор', chunk)` matches `договора` — they share `дог ого гов ово вор`. |

**Index size and latency at a few thousand chunks (MEDIUM confidence — extrapolated, not measured):**

- A `gin_trgm_ops` index stores a hashed entry per distinct trigram, so Cyrillic's 2-bytes-per-character does **not** inflate entry size. What rises modestly is *distinct*-trigram count, because Bulgarian generates many inflected surface forms.
- Rule of thumb from the pg_trgm literature: a GIN trigram index over free text runs **1.5×–3× the size of the indexed text**. At today's 143 chunks × ~1100 chars ≈ 157 KB, the index is under 1 MB. At 5 000 chunks ≈ 5.5 MB of text, expect **8–17 MB**. Trivial for Supabase either way.
- **Latency is the real cost, not size.** `<%` / `<<%` are index-supported by `gin_trgm_ops`, but the *rescoring* step computes the actual similarity per candidate row over the full chunk text. At a few thousand candidates that is tens of milliseconds. **Keep the `tenant_id`/`client_id` predicate inside the trigram CTE so it never scans the whole table, and cap the arm at 30–60 candidates.**
- **GIN, not GiST.** GiST trigram indexes are smaller but markedly slower for this access pattern, and are only preferable when you need `<->` distance ordering via a k-NN index scan.

**Genuine strengths here:** morphology-agnostic by construction (a suffix difference costs 2–3 trigrams out of ~8 — the Bulgarian inflection problem sidestepped without a stemmer); tolerant of typos, OCR noise and Latin-transliterated Bulgarian.

**Genuine weaknesses:** **no IDF whatsoever** — a trigram match inside `на` counts as much as one inside `амортизация`, which directly amplifies the hub chunk; write-path cost on the burst insert of a document's chunks (PITFALLS § 12); pattern queries with few extractable trigrams degenerate to full scans.

### 1.4 `unaccent` — **verifiably a no-op on Bulgarian. Do not add it.**

**Availability: HIGH** (contrib, enableable on Supabase). **Relevance: verifiably zero.**

I read PostgreSQL's shipped `contrib/unaccent/unaccent.rules` directly (2 662 rules, from `postgres/postgres` master, 2026-08-26) and enumerated every rule whose source character is in the Cyrillic block (U+0400–U+04FF):

| Source | Codepoint | Maps to | Codepoint |
|---|---|---|---|
| `Ё` | U+0401 | `Е` | U+0415 |
| `ё` | U+0451 | `е` | U+0435 |

**That is the complete list. Two rules.** And **`ё` is not a letter of the Bulgarian alphabet** — it is Russian. The 30 letters of written Bulgarian (а б в г д е ж з и й к л м н о п р с т у ф х ц ч ш щ ъ ь ю я) appear **nowhere** in `unaccent.rules`.

**Consequences, both worth stating:**

- **`unaccent` does literally nothing to Bulgarian text.** It is not harmful — it is inert. Adding it means an extension, a text search dictionary and a configuration in the schema, in the from-zero replay that has never been run, and in `scripts/gen-types.mjs`'s surface, for **zero measurable effect**.
- **This also corrects a plausible-sounding intuition that should not survive into the plan.** `й` *is* Unicode-decomposable (NFD of U+0439 is U+0438 + U+0306 COMBINING BREVE), so one might expect `unaccent` to fold `й` → `и` and thereby damage Bulgarian by merging `бой`/`бои`, `край`/`краи`. **It does not — that rule is not in the file.** Neither the "it helps" story nor the "it hurts" story is true. It simply does not apply.

> **Verdict: do not install `unaccent`.** Not because it is dangerous, but because it is verifiably inert on this corpus and every dependency in the schema has a cost. **Confidence: HIGH — the rules file was read, not recalled.**
>
> (If a document ever arrives containing Russian `ё`, the correct fix is one line in the TypeScript normaliser, alongside the stemming and stop-word logic that already has to live there.)

### 1.5 A Bulgarian dictionary loaded as DATA rather than as a C extension — **branch CLOSED**

This was the most promising-looking escape hatch and it does not exist. **All** of PostgreSQL's data-driven dictionary templates read from the **server's filesystem**:

| Template | What it needs | Why it fails on Supabase |
|---|---|---|
| `ispell` (also loads hunspell `.dic`/`.aff`) | `dictfile = 'bg_bg'` → `$SHAREDIR/tsearch_data/bg_bg.dict`; `afffile = 'bg_bg'` → `…/bg_bg.affix` | No filesystem access on managed Postgres. There is no `COPY`-equivalent into `$SHAREDIR`. |
| `synonym` | `synonyms = 'bg'` → `$SHAREDIR/tsearch_data/bg.syn` | Same |
| `thesaurus` | `dictfile = 'bg'` → `$SHAREDIR/tsearch_data/bg.ths` | Same |
| `simple` with a custom stop list | `stopwords = 'bg'` → `$SHAREDIR/tsearch_data/bg.stop` | Same |

**Note the last row carefully: you cannot even install a Bulgarian stop-word list into the `simple` dictionary on Supabase.** Stop-word removal must therefore *also* happen in the application layer. That is a second, independent reason the normaliser has to be TypeScript.

**Is `pg_tle` an escape hatch?** No. Supabase ships `pg_tle` (Trusted Language Extensions), which installs extensions written in *trusted* languages (SQL, PL/pgSQL, PL/v8) from a SQL string. **It provides no hook for registering a text search dictionary template** — that requires a C `init`/`lexize` function pair. It cannot carry a hunspell dictionary. LOW-MEDIUM confidence that no exotic workaround exists anywhere; HIGH confidence that none is worth the risk inside a phase with a hard gate.

**Confidence, stated as the quality gate demands:** the *mechanism* (files under `$SHAREDIR/tsearch_data`) is **HIGH confidence, from the PostgreSQL documentation**. The claim "**therefore** Supabase forbids it" is **MEDIUM — documented by implication, not documented explicitly**; no Supabase page states it. **The 10-minute Phase-5 probe:**

```sql
select cfgname from pg_ts_config;          -- expect: no 'bulgarian' row
create text search dictionary bg_ispell    -- expect: ERROR: could not open dictionary file
  (template = ispell, dictfile = bg_bg, afffile = bg_bg);
```

Run it in plan 1. If it somehow succeeds, reopen this branch. It will not.

### 1.6 Application-layer stemming — **this is where stemming happens**

#### Is there a maintained JS/TS Bulgarian stemmer on npm? **No.**

Queried against the live npm registry, 2026-08-26:

| Package | Result |
|---|---|
| `bulstem` | **404 — does not exist** |
| `bulgarian-stemmer` | **404 — does not exist** |
| `node-bulstem` | **404 — does not exist** |
| `nlp-bg` | **404 — does not exist** |
| `snowball-stemmers` | `0.6.0`, ISC, last published **2022-06-26**. A JS port of Snowball. **Snowball has no Bulgarian algorithm**, so this package cannot contain one. Useless here. |
| `stemmer` | `2.0.1`, MIT, 12.9 KB, 2022-11-02. **Porter — English only.** Useless here. |
| `natural` | `8.1.1`, MIT, **13.8 MB unpacked**, 2026-02-27. Stemmers for English, Russian and Spanish only. **13.8 MB into a Vercel bundle for zero Bulgarian coverage — no.** |

**Conclusion: there is no maintained Bulgarian stemmer on npm. BulStem must be ported by hand, or replaced with truncation.** HIGH-confidence negative — the registry was queried directly, not recalled.

#### Bulgarian language *data* that does exist on npm

| Package | Version | Published | License | Size | Verdict |
|---|---|---|---|---|---|
| **`stopwords-bg`** | `0.3.0` | 2022-06-27 | **MIT** | **6.9 KB** | ✅ **Useful data.** PITFALLS § 9 calls a real Bulgarian stop-word list "the highest-leverage single fix for the lexical arm's hub problem." Stale, but stop words do not change. **Recommendation: read it once, merge with a corpus-derived top-150-by-document-frequency list, and commit the union as a plain `.ts` array. Do not take a runtime dependency on a four-year-dormant package for 200 strings.** |
| `dictionary-bg` | `2.0.0` | 2023-11-03 | **`GPL-2.0 OR LGPL-2.1 OR MPL-1.1`** | 1.6 MB | ⚠️ Hunspell `.dic`/`.aff` as data. **Cannot be loaded into Postgres (§ 1.5).** In principle usable with `nspell` in TypeScript, but `nspell` exposes spellcheck/suggest, **not stemming** — deriving stems from affix flags is a research project, not a phase task. **The tri-license includes MPL-1.1, which is workable in a commercial SaaS, but read it before shipping.** |
| `hunspell-dict-bg-bg` | `0.1.0` | **2018-12-07** | — | — | Abandoned. Ignore. |

#### The recommendation: truncation stemming first, BulStem port only if measured to be needed

```
normalizeForLexical(s: string): string[] =
  NFC → lowercase → strip punctuation → split on non-letter/digit
  → drop stop words (committed list)
  → drop tokens shorter than 3 chars
  → token.slice(0, N)          // N declared up front; start at 5
```

Why this and not BulStem, **for this phase**:

| Criterion | Truncation | BulStem port |
|---|---|---|
| Correctness surface | One integer (`N`). Trivially unit-testable against an inflection table. | ~200 suffix rules with 2-char left context. A whole new bug class inside a phase whose gate is a fragile retrieval number. |
| Symmetry guarantee (PITFALLS § 8) | Free — same function, by construction | Free — same |
| Fits Bulgarian morphology? | **Unusually well.** Bulgarian inflection is almost entirely *suffixal*, including the definite article (`договор` → `договорът`/`договора`/`договори`/`договорите`). A 5-char prefix collapses all four to `догов`. | Yes, better — it is designed for exactly this |
| Failure mode | **Over-stemming collisions.** At `N=3`, `данък` and `данни` both → `дан`. `план`/`планина` collapse. Collisions cost precision, and precision is what feeds the hub chunk. | Under- and over-stemming on irregulars |
| Cost | ~40 lines | Multi-day port + a rule file + its own test corpus |
| Reversibility | Change `N`, reindex, re-run — but **every `N` tried is another `m` in PITFALLS § 0.5's overfitting count.** | Not a tunable |

**On `N`:** the Slavic IR literature's usual sweet spot for truncation stemming is **5** (4 for the most heavily inflected, 6 for the least). Bulgarian is analytic in noun case but heavily suffixal in definiteness and number, which argues for the shorter end. **Recommendation: `N = 5`, with `N ∈ {4, 5, 6}` declared as a three-configuration search up front and the choice made on MRR (the development signal), not on recall@5 (the gate).** LOW-MEDIUM confidence on the specific value — this is precisely what "chosen by measurement" means, and it must be measured, not asserted.

**BulStem stays on the shelf as the documented escalation**, exactly parallel to how the reranker is the escalation for recall. Pull it in only if truncation's C5 positive control passes but real-question recall does not move.

#### What breaks if the indexing side and the query side stem differently

Worth stating plainly, because it is the single most likely way the whole lexical arm silently does nothing:

- **Index stemmed, query not:** `content_tsv` holds `догов`; the query holds `договора`. `@@` is **false for every row**. Lexical recall = 0. The fused ranking becomes byte-identical to pure vector search — a "hybrid" that is not hybrid, scoring exactly the v1.0 baseline, indistinguishable from "hybrid didn't help."
- **Query stemmed, index not:** also **false for every row** (unless you add `:*`, which `websearch_to_tsquery` cannot emit).
- **Both stemmed but with different `N`:** matches only where the shorter prefix happens to equal the longer — i.e. only for words of exactly that length. Sporadic, partial. **This is the worst case, because it is not zero: it looks like it works.**
- **Both stemmed but one drops stop words and the other does not:** the extra function-word lexemes broaden the match to nearly every chunk if ORed, or annihilate it if ANDed. Either way the ranking is garbage.

**Enforcement, structural rather than a comment:**
1. **One exported function, `normalizeForLexical`, in `lib/rag/text/`. It is the ONLY producer of both the indexed token stream and the query term array.** This is the project's established "one call site per external dependency" pattern applied to a pure function.
2. **The tsvector column must be a plain column written by the application, NOT `GENERATED ALWAYS AS (to_tsvector('simple', content))`.** A generated column cannot call TypeScript and would silently reintroduce the asymmetry.
3. **A committed unit test over an inflection table** — `договор/договорът/договора/договори/договорите`, `данък/данъка/данъци/данъците`, `фактура/фактурата/фактури`, `плащане/плащания/плащанията` — asserting every form maps to the same token. Pure, offline, fast.
4. **Put `N` and the stop-list hash in the corpus fingerprint** the harness asserts (PITFALLS § 3). If someone changes `N` without reindexing, the eval must fail loudly rather than drift.

### 1.7 PGroonga — available on Supabase, and not costed anywhere in the project record

**This is the finding most likely to change Phase 5's plan, so it is stated with its uncertainty attached.**

| Claim | Confidence |
|---|---|
| `pgroonga` versions **3.0.7 / 3.2.5** are in Supabase's extension build manifest, for PG 15 and 17 | **HIGH** |
| Supabase publishes an official docs page with `create extension pgroonga with schema extensions;` | **HIGH** |
| Supabase's own page frames it as: native Postgres FTS is "limited to alphabet and digit based languages"; PGroonga "supports all languages" | HIGH |
| PGroonga's n-gram tokenisers make it **stemmer-free by design** — it indexes character n-grams, so `договор` and `договора` share most index terms | MEDIUM |
| PGroonga's default `TokenBigram` tokeniser **does not bigram-split runs of alphabetic characters** — it falls back to word-splitting for them. **Whether Groonga classifies Cyrillic as "alphabet" is the decisive unknown.** If it does, the default configuration has the *same* inflection failure as `simple`, and `TokenBigramSplitSymbolAlphaDigit` (or `TokenNgram` with explicit options) must be specified. | **LOW — VERIFY IN PHASE 5** |
| PGroonga scoring (`pgroonga_score()`) is Groonga's, which is **TF-based, not BM25**. Groonga offers `scorer_tf_idf` as an opt-in. | MEDIUM |

**Why it is worth one time-boxed session:**
- It deletes the entire stemming problem — no `N` to tune, no BulStem, no symmetry risk. Three of this phase's risk items removed at once.
- Its query operator (`&@~`) takes user text without the `to_tsquery` escaping/injection surface PITFALLS § 8 warns about.
- If it works on Cyrillic, it is strictly better than truncation on the linguistics.

**Why it is not the recommendation:**
- It is a **new extension, a new index type, a new operator vocabulary and a new failure surface**, introduced into a phase whose gate is a fragile n=40 number. That is a lot of added variance.
- The Cyrillic tokeniser question is unresolved. Bad answer → the session is wasted; good answer → the payoff is large.
- Supabase's docs page is thin, there is little field reporting of PGroonga on Supabase, and none in Bulgarian.
- Its index is larger than a tsvector GIN index, which lands on the burst-insert write path (PITFALLS § 12).
- **It counts as another configuration in PITFALLS § 0.5's `m`.**

> **Recommendation: treat PGroonga as a THIRD arm in the comparison the milestone already commits to making by measurement ("plain `tsvector` versus `pg_trgm`"), time-boxed to one session, evaluated with the C5 lexical-copy positive control FIRST.** If C5 does not come back near 1.0 inside the box, drop it and do not look back. Declare it as one of the `m` configurations up front.

### 1.8 The recommendation, stated once

> **Stemming happens in the application layer, in TypeScript, in `lib/rag/text/normalizeForLexical.ts`, as prefix truncation at `N = 5`, applied identically when writing `chunks.content_tsv` and when building the `to_tsquery` term array. Postgres does no morphology at all: the text search configuration is `simple` and its only job is tokenisation.**
>
> Not a Postgres dictionary (impossible — § 1.5). Not `unaccent` (verifiably inert — § 1.4). Not none (that is the silent-failure case — § 1.2). Not a BulStem port in this phase (cost/risk — § 1.6), but BulStem is the documented escalation if truncation's positive control passes and real recall does not move.
>
> The lexical arm ranks with **`ts_rank_cd`** and an explicit normalisation bitmask (`1|32` first, compared against `2|32`), **never** the default `0`. **This is not BM25 and must not be called BM25.**
>
> `pg_trgm` with **`strict_word_similarity` / `<<%`** is the second arm in the measured comparison — never `similarity()` / `%`, which returns the empty set at any sane threshold against 1100-character chunks.
>
> `pgroonga` is a time-boxed third arm, gated on the C5 positive control.

---

## 2. Reciprocal Rank Fusion

### 2.1 Library or hand-rolled? **Hand-rolled. Add nothing.**

RRF is four lines. npm packages exist, and all are disqualified by adoption (download counts measured against the npm downloads API, last 30 days to 2026-08-24):

| Package | Version | Published | Downloads/month | Verdict |
|---|---|---|---|---|
| `fusion-rank` | 0.5.3 | 2026-03-26 | **23** | ❌ Effectively unused. Single maintainer, no track record. |
| `pg-hybrid-rrf` | 0.1.0 | 2026-07-31 | **148** | ❌ `0.1.0`, one month old, and it would own the SQL you need to control. |
| `hybrid-search-pgvector` | 1.0.0 | 2026-06-06 | **12** | ❌ Abandoned on arrival. |
| `@lathrys-at/ruffle` | 0.2.0 | 2026-07-03 | — | ❌ Same class. |

Depending on any of these for an algorithm that fits in a `SELECT` would violate the project's own established judgement (the same reasoning that rejected LangChain for a text splitter), and would put a third party between you and the ranking logic the entire phase is gated on. **Write it.**

### 2.2 The canonical formula and the `k` constant

**Formula** (Cormack, Clarke & Buettcher, *"Reciprocal Rank Fusion outperforms Condorcet and individual Rank Learning Methods"*, SIGIR '09):

```
RRFscore(d ∈ D) = Σ        1 / ( k + rank_r(d) )
                  r ∈ R
```

`R` is the set of rankings being fused, `rank_r(d)` is `d`'s **1-based** position in ranking `r`, and a document **absent** from a ranking contributes **0** — not NULL, not a penalty.

Elasticsearch restates it identically and documents `k`'s semantics:

> "This value determines how much influence documents in individual result sets per query have over the final ranked result set. A higher value indicates that lower ranked documents have more influence." — default **60**.

**Where the `k = 60` convention comes from, precisely:** the original paper used `k = 60` **without training it** — picked as a reasonable constant and reported as such — and RRF still beat Condorcet Fuse, CombMNZ and every learning-to-rank method tested on LETOR 3. Elasticsearch, OpenSearch, Azure AI Search and LlamaIndex all default to 60. **Supabase's own hybrid-search recipe uses 50**, the only common variation, and within noise of 60.

**What `k` actually does, in one sentence:** it flattens the reciprocal curve. At `k = 60`, rank 1 scores `1/61 = 0.0164` and rank 10 scores `1/70 = 0.0143` — a 13% spread. At `k = 1`, rank 1 scores `0.5` and rank 10 scores `0.091` — an 82% spread. Small `k` behaves like "whoever won either arm wins"; large `k` behaves like "whoever appears in both arms wins."

> **Recommendation, and it is the same one PITFALLS § 10 reaches from the statistics: fix `k = 60`, write down that you fixed it, and do not sweep it.** The optimum is flat across `k ∈ [20, 100]`, so sweeping buys nothing measurable at n=40 and costs real selection-bias inflation. One free parameter removed from `m`.

### 2.3 SQL or TypeScript? **SQL — one new RPC — but return both input ranks**

| | Fusion in SQL (one `hybrid_search` RPC) | Fusion in TypeScript (two queries, fuse in `lib/rag/retrieve/`) |
|---|---|---|
| Round trips per chat request | **1** | **2** |
| Added latency | ~0 | One extra Supabase round trip — 30–80 ms of pure additive TTFT, against a measured median of 1228 ms, a < 2000 ms criterion, and a Bulgarian tail already over 2 s |
| Query-vector transport | Sent once | Sent **twice** (a 1536-float JSON array, ~25 KB serialised) |
| Testability | SQL is harder to unit-test | ✅ Pure function, trivially unit-testable |
| Log both input rankings | ⚠️ Only if the function returns them | ✅ Free |
| Boundary discipline (PITFALLS § 15) | ✅ **One RPC, one call site, one place the `client_id` filter lives.** The existing committed boundary test extends naturally. | ❌ **A second independent query path to `chunks`** — a new unguarded route to the same data, to which the "tenancy by required argument" pattern does not automatically extend |
| Candidate depth cost | Controlled in SQL; only `match_count` rows cross the wire | Both arms' full candidate lists (~60 rows × ~1100 chars ≈ 66 KB **each**) cross the wire on every chat request, to be thrown away |

**The boundary-discipline row is decisive**, and it is worth being explicit about why. This project's strongest current safety property is that `lib/rag/retrieve/index.ts` is the only file naming `match_chunks`, enforced by a committed test. Phase 6's entire deliverable is "retrieval cannot reach a document belonging to a different client — **enforced inside `match_chunks`, not at a call site**." TypeScript fusion means *two* SQL surfaces must both carry the client filter, and the one easiest to forget (the lexical one) is the one added under Phase 5's schedule pressure.

> **Recommendation: fusion in SQL, in a single new `hybrid_search` RPC that replaces `match_chunks` as the retrieval entry point — but the RPC MUST return `lexical_rank`, `semantic_rank`, `lexical_score`, `semantic_score` and `rrf_score` as columns alongside the content.**
>
> That clause buys back everything TypeScript would have given you. The eval harness gets both input rankings for free — exactly what PITFALLS § 2's controls **C1 (arm isolation)** and **C2 (complementarity ceiling)** require, and they are otherwise the most expensive controls to build. The fusion arithmetic becomes verifiable from the returned columns without a second query. `/search` can render the diagnostic view. **Five extra columns is the entire cost of not having to choose.**
>
> Then add a thin TypeScript `fuseRRF()` pure function used **only in tests**, asserting the SQL's `rrf_score` equals the reference implementation given the returned ranks. A real regression test for the SQL, written once, run offline, free.

### 2.4 Non-negotiable SQL shape (Supabase's reference recipe + PITFALLS § 11)

- **`full outer join` on `chunk_id`**, never `inner join` — otherwise fusion can only reorder the intersection, the opposite of the point.
- **`coalesce(1.0 / (rrf_k + rank_ix), 0.0)` on BOTH arms** — without it `NULL + 0.0164` is `NULL` and every single-arm row sorts to an end.
- **Candidate depth ≥ 30 per arm** before fusion (Supabase uses `least(match_count, 30) * 2`). At 143 chunks the cost is nil, and shallow candidate lists are the most-reported cause of "RRF didn't help."
- **`row_number() over (order by …)`** for ranks, with a **deterministic tiebreaker** (`, c.id`) in both arms — PITFALLS § 3, cause #2.
- **`p_min_similarity` must NOT be applied inside the vector CTE.** It truncates the candidate list before fusion. If it survives at all it belongs on the fused output — and per PITFALLS § 6 it arguably belongs nowhere.
- **`rrf_k` as a parameter with `default 60`**, not a literal, so the eval can vary it without a migration — while being declared fixed at 60 for the gate run.

---

## 3. Cross-encoder reranker — the in-phase fallback lever

### 3.1 The headline, because it changes the cost calculus completely

> **`ai@7.0.73` — the exact version already installed in this repo — exports a `rerank()` function, and `@ai-sdk/gateway@4.0.59` is already in the tree, deduped on `@ai-sdk/provider-utils@5.0.28`.**
>
> Verified by running Node against this repo's own `node_modules`, 2026-08-26:
> ```
> ai version: 7.0.73
> has rerank: function
> exports: createGateway, embed, embedMany, gateway, rerank, wrapEmbeddingModel, …
>
> npm ls @ai-sdk/provider-utils @ai-sdk/gateway
>   ai@7.0.73
>   ├── @ai-sdk/gateway@4.0.59
>   │   └── @ai-sdk/provider-utils@5.0.28 deduped
>   └── @ai-sdk/provider-utils@5.0.28
> ```
>
> **Adding a reranker therefore requires ZERO new npm dependencies and ZERO new vendor accounts.** It is a Vercel AI Gateway model string plus one already-installed function.

```typescript
import { rerank } from 'ai';

const { ranking } = await rerank({
  model: 'cohere/rerank-v3.5',   // plain string → AI Gateway provider
  query: userQuestion,
  documents: candidates.map(c => c.content),
  topN: 5,
});
// ranking: [{ originalIndex, score, document }, …] sorted by relevance
```

**Authentication:** on Vercel deployments the SDK uses the automatically-injected `VERCEL_OIDC_TOKEN` — **no secret to create, store or rotate**. Locally it reads `AI_GATEWAY_API_KEY`, one value created in the Vercel dashboard. **Per-key spend budgets exist.** For a solo builder funding this personally, a hard prepaid cap is materially different from an open-ended provider invoice.

**Billing:** AI Gateway charges **no markup and no platform fee** — provider list price, deducted from a prepaid AI Gateway Credits balance. Every Vercel team gets monthly free credits and a free-tier model subset.

### 3.2 Vendor comparison — with the Bulgarian question answered honestly

| Vendor / model | Bulgarian **explicitly named** in the vendor's own supported-language list? | Price | New vendor relationship? | Native binaries? |
|---|---|---|---|---|
| **Cohere `rerank-v3.5`** | ✅ **YES, traceably.** Cohere's Rerank docs state v3.5 "supports the same languages as `embed-multilingual-v3.0`", and that model's published language table lists **Bulgarian, ISO code `bg`**, by name. | $2.00 / 1k searches list. Carries AI Gateway's **free-tier** flag. | ❌ No — via AI Gateway | ✅ None |
| **Cohere `rerank-v4-fast`** | ⚠️ **Named only as "multilingual, 100+ languages."** No per-language table found for v4. Bulgarian is *implied*, not named. Released 2026-04-06. | $2.00 / 1k searches. Carries the **free-tier** flag. | ❌ No — via AI Gateway | ✅ None |
| Cohere `rerank-v4-pro` | ⚠️ Same as v4-fast | $2.50 / 1k searches | ❌ No — via AI Gateway | ✅ None |
| **Voyage `rerank-2.5`** | ❌ **NOT named.** "Multilingual" with no per-language list found. Reported +7.94% over Cohere v3.5 across 93 retrieval datasets — **none of which include Bulgarian.** 32k context. | $0.05 / 1M input tokens ≈ **$0.50 / 1k searches** at 20 × 500-token docs. First 200M tokens free per account. | ❌ No — via AI Gateway | ⚠️ The **npm** `voyageai@0.4.0` peer-depends on `@huggingface/transformers` and `onnxruntime-node` — **native binaries, disqualified.** Via AI Gateway, not an issue. |
| Voyage `rerank-2.5-lite` | ❌ Not named | $0.02 / 1M ≈ $0.20 / 1k searches | ❌ No — via AI Gateway | Same |
| **Jina `jina-reranker-v3`** | ❌ **NOT named.** "100+ languages", and Jina's published *evaluated*-language lists (which do include Russian, Polish, Hungarian, Finnish) **do not contain Bulgarian**. | Jina token-package pricing | ✅ **YES — new account and key.** Not on AI Gateway's reranking list. | ✅ None (hosted API) |
| **OpenAI** | — | — | — | **OpenAI ships NO rerank endpoint.** Their own cookbook on cross-encoder reranking uses third-party rerankers. Confirmed 2026-08-26. |

**The Bulgarian finding, stated as the quality gate requires: Cohere is the only vendor whose own published documentation names Bulgarian.** For `rerank-v3.5` the chain is `Rerank docs → "same languages as embed-multilingual-v3.0" → language table containing "bg"`. That is a traceable claim, not a vibe. Every other vendor says "multilingual" and leaves Bulgarian to inference.

**This should decide the vendor.** Bulgarian is the product's primary language, and this project has already been burned once by assuming multilingual coverage transfers — the `text-embedding-3-large` swap was executed for real and scored *worse* on Bulgarian at 6.5× the cost.

> **Recommendation: `cohere/rerank-v3.5` via Vercel AI Gateway, with `cohere/rerank-v4-fast` as a one-string A/B on the same 40 fixtures if v3.5 disappoints.** Start with the model whose Bulgarian support is documented, not the newer one whose support is asserted.

### 3.3 Latency — a genuine gate risk, not a footnote

Reranking 20 documents of ~500 tokens ≈ 10k tokens per call:

| Source | Figure | Confidence |
|---|---|---|
| Vendor-adjacent benchmarking | Cohere Rerank 3.5 adds **~80–150 ms p50** for chunks under 2k tokens; **200 ms+ p99** past 3k tokens | MEDIUM |
| Independent third-party benchmark | p50 **373 ms**, mean 570 ms, p90 617 ms (different conditions, longer documents) | LOW-MEDIUM |
| General hosted-API overhead | 100–400 ms added to pipeline p50, spiking under load | LOW |

**Honest range for this project's shape: 150–400 ms added at p50.** No published figure for Bulgarian input specifically exists.

**Why it is a gate risk.** Reranking happens *before* the first generated token, so it lands entirely on TTFT. The shipped baseline is **median TTFT 1228 ms on the deployed URL against a < 2000 ms criterion**, with a documented tail where **5 of 27 runs exceeded 2 s and all five were Bulgarian**. Adding 150–400 ms to the median leaves 370–620 ms of headroom and makes the existing Bulgarian tail materially worse. Hybrid fusion's own added SQL cost lands on top.

**Therefore:**
- **You cannot hide this behind the stream.** The current design streams citations *before* tokens; the reranker decides which citations exist, so it must complete first.
- **If the reranker is pulled in, `chat:ttft` must be re-run on the deployed URL in the same plan**, and the < 2000 ms median criterion re-asserted rather than inherited. PITFALLS § 5 says this; these numbers are why.
- **Mitigation if TTFT fails:** rerank the top **10**, not the top 20. Halving the payload roughly halves the reranker's compute, and PITFALLS § 1's analysis suggests the gold chunk is rarely below rank 10 when it is retrieved at all.

### 3.4 The second-vendor question, answered

The prompt frames adding a second paid vendor as a real cost to the user. **Via AI Gateway it is not a second vendor relationship in the sense that matters:**

- No Cohere signup, no Cohere dashboard, no second credit card, no second set of terms.
- No new npm package (`rerank` ships in the installed `ai@7.0.73`).
- No new production secret (OIDC on Vercel).
- Spend is prepaid credits with a per-key budget cap, not an invoice.
- `cohere/rerank-v3.5` and `cohere/rerank-v4-fast` carry AI Gateway's **free-tier** flag (input shown as $0.00/1M in the model catalogue).

> ⚠️ **The free-tier reading is MEDIUM confidence and must be verified in the dashboard before it is planned around.** Cohere prices Rerank **per search**, not per token, so a token-denominated catalogue column showing `$0.00/1M` may be a display artefact rather than a statement that reranking is free. What *is* HIGH confidence: both models carry the free-tier flag, free-tier requests are rate-limited per model, and the monthly free credit stops the moment you purchase credits.
>
> **Independent fallback if the free tier does not hold:** a **Cohere trial API key** is free, allows **1,000 API calls per month** at 10 req/min, and works against the Cohere-compatible `/v2/rerank` endpoint. Phase 5's whole evaluation is 40 questions × a declared handful of configurations — comfortably inside 1,000 calls. Cohere's rate-limit docs do **not** address commercial use of trial keys, so **use a trial key for evaluation only, never for the deployed app.**

**Worst realistic case if no free path holds:** at $2.00 / 1k searches, a demo plus early trial usage of ~500 questions/month costs **$1.00/month**. That is not a meaningful financial commitment. The meaningful cost is *architectural* — a second inference vendor in the hot path of the product's only generation route — and AI Gateway absorbs most of that too.

---

## 4. pgvector filtered search with an added `client_id`

**Platform fact, verified rather than assumed:** Supabase's build manifest (`nix/ext/versions.json`) lists `vector` up to **0.8.2** for PostgreSQL 15 and 17 — matching the 0.8.2 recorded in the milestone context. **`hnsw.iterative_scan` requires ≥ 0.8.0 and is therefore available. Confidence: HIGH.** Still re-assert it at runtime (`select extversion from pg_extension where extname = 'vector';`) and put it in the corpus fingerprint.

### 4.1 What changes — and the part nobody has noticed

pgvector's README states it plainly:

> "With approximate indexes, filtering is applied **after** the index is scanned. If a condition matches 10% of rows, with HNSW and the default `hnsw.ef_search` of 40, only 4 rows will match on average."

This project pins `ef_search = 100`, so at 10% selectivity ~10 candidates survive the index scan — before the *four other* predicates already stacked in `match_chunks` (`d.status = 'ready'`, `c.embedding is not null`, `p_document_ids`, `p_min_similarity`) take their cut. Under-return below `p_match_count` is live at a firm with ~10 clients, and it is **silent**: the query returns rows, just fewer and worse ones.

**Now the part specific to this schema, and the most important finding in this section:**

> **`client_id` is planned to live on `documents`, but the HNSW index is on `chunks`. A predicate on a JOINED table cannot be pushed into the index scan — and therefore `hnsw.iterative_scan` CANNOT COMPENSATE FOR IT.**
>
> Iterative scan works by having the index-scan node keep pulling more of the graph until *its own* filter conditions yield enough tuples. A join predicate is evaluated in a higher plan node (nested loop / hash join). The index scan happily reports "I found 100 rows, done"; the join then discards 90 of them; the `LIMIT` receives 10. **The knob you reached for never sees the predicate.**
>
> **Recommendation: denormalise `client_id` onto `chunks`, exactly as `tenant_id` already is, and for exactly the reason the existing migration comment gives for `tenant_id`** — *"tenant_id is DENORMALISED on purpose: it makes the Milestone 2 RLS policy a column compare instead of a correlated subquery per vector-scan candidate row."* The same argument, with the same force, one column later. Keep `documents.client_id` as the source of truth; make `chunks.client_id` a maintained copy written by the same code path that writes `chunks.tenant_id`; add an agreement assertion to `db-verify.mjs`.
>
> Confidence: **MEDIUM-HIGH.** The pgvector post-filtering behaviour is HIGH (documented). That a *join* predicate defeats iterative scan is standard Postgres executor behaviour and follows necessarily, but I found no pgvector document stating it for the join case specifically. **Verify with `explain (analyze, buffers)` in Phase 6's first plan** — a five-minute check that decides a schema column, and therefore a migration.

Note that the *existing* function already has this shape for `d.status = 'ready'` and `d.tenant_id`. It gets away with it because those predicates match ~100% of rows. `client_id` is the first predicate with real selectivity.

### 4.2 Scan settings — the concrete recommendation

```sql
create or replace function public.hybrid_search (...)
  ...
  set search_path = public, extensions
  set hnsw.ef_search = 100
  set hnsw.iterative_scan = 'strict_order'   -- NOT relaxed_order. See below.
as $$ ... $$;
```

| Setting | Value | Rationale |
|---|---|---|
| `hnsw.ef_search` | **100** (unchanged) | Already pinned. Raising it (e.g. 400) is the fallback if iterative scan is somehow unavailable. |
| `hnsw.iterative_scan` | **`strict_order`** | ⚠️ **PITFALLS § 13 recommends `relaxed_order`; this document disagrees and says so explicitly.** `relaxed_order` returns results *slightly out of distance order*, and **RRF consumes rank positions**. Approximate ordering feeds wrong ranks into `1/(k + rank)` at exactly the ranks where the reciprocal curve is steepest. `strict_order` trades some recall for exactness, and exactness is what fusion needs. If `strict_order` measurably under-returns, the correct escalation is `relaxed_order` **inside a `WITH … AS MATERIALIZED` CTE with an outer `ORDER BY distance + 0`** — pgvector's own documented remedy; the `+ 0` is required on PG 17+ — assigning `row_number()` only in the outer query. |
| `hnsw.max_scan_tuples` | leave at **20 000** default | Irrelevant at 143 chunks; it becomes the knob around ~50 000. Record it in the fingerprint so a future change is attributable. |
| `hnsw.scan_mem_multiplier` | leave at **1** default | pgvector's note: raise this only if raising `max_scan_tuples` does not improve recall. |

**A pgvector-documented trap that applies directly:** for queries filtering by *distance* — which `p_min_similarity` is — pgvector says to use a materialized CTE and place the distance filter **outside** it. That is structurally the same advice PITFALLS § 11 gives for a different reason (don't truncate the candidate list before fusion). **Two independent arguments, one conclusion: `p_min_similarity` comes out of the vector CTE.**

### 4.3 Does a partial or composite index help?

| Index | Helps? | Why |
|---|---|---|
| `create index … on documents (tenant_id, client_id)` | ✅ **Yes, but not for the vector scan.** Speeds the join-side filter and the documents-list UI. Cheap — add it. Does **nothing** for HNSW under-return. |
| A **partial HNSW** index per client — `… using hnsw (embedding vector_cosine_ops) where client_id = '<uuid>'` | ❌ **No.** pgvector recommends partial indexes "if filtering by only a few **distinct values**" — a fixed, small, known set like `category_id = 123`. Client IDs are unbounded, per-tenant and created at runtime. One HNSW index per client would have to be built by the application on client creation. Unmanageable. |
| A **composite** index over `client_id` + `embedding` | ❌ **Does not exist.** HNSW is single-column over the vector. There is no multicolumn HNSW. |
| **List partitioning** by `client_id` | ⚠️ pgvector's Multitenancy section recommends list partitioning or separate tables precisely because a shared approximate index lets one tenant's vectors affect another's recall and speed. **Architecturally correct and out of scope for v1.1.** Note it for the milestone where a real customer's corpus grows. |
| `create index … on chunks (tenant_id, client_id)` btree, **after denormalising** | ✅ Lets the planner choose a plain filtered scan when selectivity makes HNSW not worth it. At 143 chunks Postgres will pick a seq scan anyway, and be exactly right. |

### 4.4 The `NULL`-means-shared predicate and the index

PITFALLS § 16 covers the three-valued-logic hazards and floats a **sentinel "Shared" client UUID** instead of `NULL`. **From a pure index standpoint the sentinel is clearly better:**

- `d.client_id in (p_client_id, SHARED_UUID)` is a plain `IN` over a `NOT NULL` btree column — index-friendly and pushable.
- `d.client_id is null or d.client_id = p_client_id` is an `OR` over a nullable column, which commonly produces a BitmapOr or a seq scan.

Combined with the post-filtered-HNSW problem above, the `OR` form compounds two planner-hostile shapes. **This document independently reaches PITFALLS' sentinel recommendation, on index grounds rather than correctness grounds.** Two independent arguments for the same design is the strongest signal available before implementation.

---

## 5. New npm dependencies

### 5.1 The answer: **zero required. One optional, and it should be vendored instead.**

| Candidate | Version | Needed? | Dedupe against `ai@7.0.73` / `@ai-sdk/provider-utils@5.0.28` |
|---|---|---|---|
| **(nothing)** for hybrid search | — | Hybrid + RRF is **pure SQL in a migration** plus a **hand-written TypeScript normaliser**. No package solves the Bulgarian problem, and none is needed for RRF. | n/a |
| **(nothing)** for reranking | — | `rerank` is exported by `ai@7.0.73`, already installed. `@ai-sdk/gateway@4.0.59` already in the tree. | ✅ **Already deduped** — `npm ls @ai-sdk/provider-utils` shows `5.0.28` at every node, verified 2026-08-26. |
| `stopwords-bg` | `0.3.0`, MIT, **6.9 KB unpacked**, 2022-06-27 | ⚠️ **Optional — recommendation is to VENDOR it, not depend on it.** It is a static list of ~200 Bulgarian strings in a package dormant for four years. Copy it into `lib/rag/text/stopwords-bg.ts` with attribution, merge with the corpus-derived top-150-by-document-frequency list PITFALLS § 9 calls for, and commit the union. A dependency whose entire value is a frozen data file should be a data file. | n/a (no runtime dep) |

### 5.2 If a direct provider SDK is used instead of AI Gateway — the exact pin

**Not recommended** (AI Gateway needs no package at all), but if the project ever wants Cohere directly, the dependency matrix was queried version-by-version:

| Package | Version | `@ai-sdk/provider-utils` pin | `@ai-sdk/provider` pin | Verdict |
|---|---|---|---|---|
| `@ai-sdk/cohere` | 4.0.24 | 5.0.24 exact | 4.0.6 | ❌ Duplicates |
| `@ai-sdk/cohere` | 4.0.25–4.0.27 | 5.0.25–5.0.27 exact | 4.0.7 | ❌ Duplicates |
| **`@ai-sdk/cohere`** | **4.0.28** | **5.0.28 exact** | **4.0.7** | ✅ **The ONLY safe version. Dedupes cleanly against `ai@7.0.73`.** |
| `@ai-sdk/cohere` | 4.0.29 | 5.0.29 exact | 4.0.7 | ❌ Forces a second nested copy — the exact trap that bit this project on `@ai-sdk/react` and again on `@ai-sdk/openai` |
| `@ai-sdk/cohere` | **4.0.30 (`latest`)** | 5.0.30 exact | **4.0.8** | ❌ **TWO duplicated packages, not one.** Do not install `latest`. |
| `cohere-ai` (official SDK) | 8.0.1 | n/a | n/a | ❌ **4.9 MB unpacked**; peer-depends on four AWS/Smithy packages; pulls `convict`, `form-data`, `formdata-node`, `readable-stream`. Wildly disproportionate for one POST. |
| `voyageai` | 0.4.0 | n/a | n/a | ❌ **Peer-depends on `@huggingface/transformers` and `onnxruntime-node` — native binaries.** Disqualified by the deployment target regardless of anything else. |

**The rule, restated because this project has paid for it twice:** any `@ai-sdk/*` provider must pin the *same exact* `@ai-sdk/provider-utils` as `ai@7.0.73` (**5.0.28**) **and** the same `@ai-sdk/provider` (**4.0.7**). Verify with `npm ls @ai-sdk/provider-utils @ai-sdk/provider` — both must show **one** version, `deduped` everywhere.

### 5.3 Postgres extensions to enable (migration, not npm)

```sql
-- Only for the arm(s) that win the measured comparison:
create extension if not exists pg_trgm  with schema extensions;
create extension if not exists pgroonga with schema extensions;
```

Both are enableable on Supabase (`pg_trgm` is contrib; `pgroonga@3.2.5` is in the build manifest with an official docs page). **Enable neither speculatively** — an extension enabled "just in case" is an extension in the schema, in `scripts/gen-types.mjs`'s output, and in the from-zero replay that has never been run.

---

## Alternatives Considered

| Recommended | Alternative | When the alternative wins |
|---|---|---|
| `simple` tsvector + TypeScript truncation stemming | **BulStem ported to TypeScript** | Truncation's C5 positive control passes but real-question recall does not move — i.e. the lexical arm works mechanically but under-matches on inflection. Then the port is the right next step, and PITFALLS' BulStem finding becomes the plan. |
| `simple` tsvector + TypeScript truncation stemming | **PGroonga n-gram FTS** | Its Cyrillic tokeniser turns out to bigram-split (verify in Phase 5), C5 comes back near 1.0, and the write-path cost measures acceptable. Then it is linguistically better and removes three risk items. Time-box it. |
| `ts_rank_cd` lexical arm | **`pg_trgm` `strict_word_similarity` arm** | The milestone already commits to deciding this by measurement, which is right. Trigram wins if the corpus turns out to be typo-heavy, transliteration-heavy, or if truncation's over-stemming collisions cost more precision than trigram's missing IDF does. |
| Fusion in SQL | **Fusion in TypeScript** | You are debugging the fusion itself and want a REPL. Do it in a throwaway script, not in the production path. |
| RRF | **Weighted score normalisation (min-max / z-score of similarity and `ts_rank_cd`)** | Never here. The two scores are on incomparable, non-stationary scales, and v1.0 measured that Bulgarian similarity distributions are *inverted* between answerable and unanswerable questions. Rank-based fusion is scale-free, which is exactly why it is right for this corpus. |
| `k = 60` | `k = 50` (Supabase's recipe) | Indistinguishable at n=40. Pick one, write it down, do not sweep. |
| `cohere/rerank-v3.5` via AI Gateway | **`cohere/rerank-v4-fast`** | v3.5 disappoints on the fixtures. It is a one-string change. Note that v4's Bulgarian support is asserted, not documented. |
| `cohere/*` via AI Gateway | **`voyage/rerank-2.5`** | Cost becomes the binding constraint (Voyage is ~4× cheaper per search) **and** Bulgarian quality measures equivalent on the fixtures. Do not assume the second part. |
| Vercel AI Gateway | **Direct Cohere API + `@ai-sdk/cohere@4.0.28`** | AI Gateway's free tier proves illusory *and* direct Cohere pricing is materially better, or you need a Cohere feature the Gateway has not surfaced. Then pin 4.0.28 exactly. |
| `hnsw.iterative_scan = strict_order` | **`relaxed_order` in a materialized CTE with an outer re-sort** | `strict_order` measurably under-returns at realistic client selectivity. pgvector's own documented remedy; costs one CTE and an `ORDER BY distance + 0`. |
| Denormalised `chunks.client_id` | **`client_id` only on `documents`** | The `explain (analyze)` probe shows the filter *is* applied inside the index scan node (it will not be) — or the corpus stays small enough forever that HNSW never matters. The latter is true today and false at the first real customer. |
| Sentinel "Shared" client UUID | **Nullable `client_id`, NULL = shared** | The team is confident about writing the null-safe predicate exactly once and testing the four-case truth table. Defensible; the sentinel is simply safer, and there is no RLS backstop in v1.1. |

---

## What NOT to add — and why

| Do not add | Why | Instead |
|---|---|---|
| **The word "BM25" in any requirement, plan, results file or outreach email** | `pg_search` / `pg_bm25` / `pg_textsearch` are compiled extensions and **none is available on Supabase**. Shipping `ts_rank_cd` while the docs say BM25 is precisely the "words oversell what shipped" failure the project committed to avoiding — and it hides that BM25's `k1` saturation and `b` length normalisation, the two things that would have blunted the hub chunk, are **absent**. | "Hybrid lexical + vector, fused with RRF." Amend the occurrences in `PROJECT.md` / `MILESTONES.md`. |
| `pg_search` (ParadeDB) | Not in Supabase's build manifest. Not installable. The ParadeDB "partnership" is a separate-instance integration. | `ts_rank_cd` on a `simple` tsvector, or PGroonga. |
| `unaccent` | **Verifiably inert on Bulgarian.** The shipped `unaccent.rules` contains exactly two Cyrillic rules — `Ё→Е` and `ё→е` — and `ё` is not a Bulgarian letter. It adds an extension, a dictionary and a config for zero effect. | Nothing. If Russian `ё` ever appears, handle it in one line of the TypeScript normaliser. |
| `similarity()` / the `%` operator over `chunks.content` | Symmetric and union-normalised: a 10-word query against a ~1100-char chunk scores ~0.03 for **every** chunk. At the default 0.3 threshold it matches **nothing, ever**, and the failure looks like "trigrams don't work in Bulgarian." | `strict_word_similarity()` / `<<%` (default threshold 0.5). |
| `to_tsvector('bulgarian', …)` | **Does not exist and never will.** Snowball has no Bulgarian algorithm. | `to_tsvector('simple', <normalised token stream>)`. |
| `GENERATED ALWAYS AS (to_tsvector('simple', content))` | A generated column cannot call the TypeScript normaliser, so it silently reintroduces the index/query asymmetry — the single most likely way the lexical arm ends up matching nothing. | A plain `tsvector` column written by the application in the same pass as chunking. |
| `websearch_to_tsquery` / `plainto_tsquery` on raw user text | They cannot emit prefix labels, and they apply the *dictionary*, not your normaliser — asymmetry again. Copying Supabase's English-shaped recipe verbatim is the trap. | `to_tsquery` built from an already-normalised, already-escaped term array. Never interpolate raw user text. |
| `natural` (npm) | **13.8 MB unpacked** into a Vercel bundle, for stemmers covering English, Russian and Spanish. **Zero Bulgarian coverage.** | Hand-written truncation normaliser (~40 lines). |
| `snowball-stemmers`, `stemmer` | Snowball/Porter ports. **Snowball has no Bulgarian.** Both last published 2022. | Same. |
| `hunspell-dict-bg-bg` | Last published **2018-12-07**. Abandoned — and it could not be loaded into Postgres anyway. | Same. |
| `dictionary-bg` (as a stemmer) | It is a spellcheck dictionary, not a stemmer; `nspell` exposes no stemming API. Cannot be loaded into Postgres (§ 1.5). **License `GPL-2.0 OR LGPL-2.1 OR MPL-1.1` — read it before shipping in a commercial SaaS.** | Same. |
| `fusion-rank`, `pg-hybrid-rrf`, `hybrid-search-pgvector`, `@lathrys-at/ruffle` | 12–148 downloads/month, all published within the last five months, all single-maintainer. Third-party ownership of the exact logic the phase's gate measures. | Four lines of SQL + a reference `fuseRRF()` used only in tests. |
| `cohere-ai@8.0.1` | 4.9 MB unpacked, four AWS/Smithy peer deps, `convict`. | `rerank()` from `ai@7.0.73` via AI Gateway. |
| `voyageai@0.4.0` (npm) | Peer-depends on `@huggingface/transformers` and `onnxruntime-node` — **native binaries in a Vercel function.** | AI Gateway (`voyage/rerank-2.5`), if Voyage is wanted at all. |
| `@ai-sdk/cohere@latest` (4.0.30) | Pins `@ai-sdk/provider-utils@5.0.30` **and** `@ai-sdk/provider@4.0.8` exactly, against the tree's `5.0.28` / `4.0.7`. **Two** duplicated packages. | Nothing (use AI Gateway). If forced: pin **`4.0.28`** exactly. |
| Any local / ONNX reranker (`@xenova/transformers`, `onnxruntime-node`, FlashRank ports) | Native binaries, a model download at cold start, and the 250 MB function bundle cap. Categorically excluded by the deployment target. | Hosted rerank via AI Gateway. |
| `@supabase/ssr` | Still arrives with auth, which is a later milestone. v1.1 has no auth. | Unchanged: `@supabase/supabase-js` + service role + `server-only`. |
| A second Supabase query path for the lexical arm | Service role bypasses everything and there is no RLS backstop in v1.1. A second path is a second place the `client_id` filter can be forgotten. | One `hybrid_search` RPC, one call site, boundary test extended in Phase 5. |
| `strip()` on the tsvector | `ts_rank_cd` returns **zero** for stripped vectors. The lexical arm would silently rank everything equally. | Never strip. Assert `ts_rank_cd > 0` for a known match in a unit test. |
| Default `ts_rank` normalisation (`0`) | `0` means "ignore document length." Longer chunk → more matching lexemes → higher rank, mechanically. Directly feeds the measured hub chunk (rank 1 for 11 of 68 questions). | `ts_rank_cd` with an explicit bitmask: `1\|32` first, compared against `2\|32`. |
| `hnsw.iterative_scan = 'relaxed_order'` as the default | Returns results **slightly out of distance order**, and RRF consumes rank positions. Approximate ranks corrupt `1/(k+rank)` where the curve is steepest. | `strict_order`. Escalate to `relaxed_order` **only** inside a `WITH … AS MATERIALIZED` CTE with an outer `ORDER BY distance + 0`. |
| A partial HNSW index per client | Client IDs are unbounded and runtime-created. pgvector's partial-index advice covers "a few distinct values", not this. | Denormalise `client_id` onto `chunks` and rely on iterative scan. Partitioning is a later-milestone answer. |
| An "all clients" convenience toggle anywhere | Out of scope by PITFALLS § 17, restated here because it is a *stack* temptation too: `/search` already has operator sliders. | No such option in v1.1. |

---

## Version Compatibility

| Package / extension | Compatible with | Notes |
|---|---|---|
| `ai@7.0.73` | `@ai-sdk/provider-utils@5.0.28`, `@ai-sdk/provider@4.0.7`, `@ai-sdk/gateway@4.0.59` | **Verified in this repo's `node_modules`, 2026-08-26.** Exports `rerank`, `gateway`, `createGateway`. **No upgrade needed for reranking.** |
| `@ai-sdk/openai@4.0.45` | same tree | Unchanged. Do not bump — 4.0.46 breaks the dedupe (already recorded in v1.0 STACK). |
| `@ai-sdk/react@4.0.76` | same tree | Unchanged. |
| `@ai-sdk/cohere@4.0.28` | `ai@7.0.73` | **Only** if AI Gateway is rejected. 4.0.29+ duplicates. |
| `pgvector 0.8.2` | Supabase PG 15 and 17 | Confirmed in Supabase's build manifest. `hnsw.iterative_scan` requires ≥ 0.8.0 ✅. `max_scan_tuples` default 20 000; `scan_mem_multiplier` default 1. |
| `pgroonga 3.2.5` | Supabase PG 15 and 17 | In the build manifest; official Supabase docs page. **Cyrillic tokeniser behaviour unverified.** |
| `pg_trgm` (contrib) | Any Supabase PG | Enable into the `extensions` schema, matching `0001_init.sql`'s existing convention. |
| Node 22.x on Vercel | unchanged | `openai@7` requires `>= 22`. Nothing here changes that. |
| `export const runtime = 'nodejs'` | unchanged | Still required. Nothing added here works better on edge. |

---

## Where this document DISAGREES with `PITFALLS.md`

Stated explicitly, as the brief requires:

| Topic | PITFALLS.md | This document | Why |
|---|---|---|---|
| `hnsw.iterative_scan` value | Recommends **`relaxed_order`** (§ 13) | Recommends **`strict_order`**, escalating to `relaxed_order` only inside a materialized CTE with an outer re-sort | PITFALLS itself flags the concern in its Integration Gotchas table ("`relaxed_order` feeding ranks straight into RRF — ranks are approximate"). This document promotes that caveat to the default, because RRF consumes ranks and the reciprocal curve is steepest exactly where the approximation bites. |
| Where `client_id` lives | Implicitly on `documents` (§ 13, § 16, § 18 all discuss `documents.client_id`) | **Denormalise it onto `chunks` as well**, mirroring `tenant_id` | A join predicate cannot be pushed into the HNSW index scan, so `iterative_scan` — PITFALLS' own recommended fix for under-return — **cannot compensate for a filter on `documents`**. Needs an `explain` probe to confirm; if confirmed it changes the migration. |
| Bulgarian lexical options | Enumerates `tsvector` + `pg_trgm` | Adds a **third documented option, PGroonga**, verified available on Supabase | PITFALLS did not survey Supabase's extension manifest. PGroonga is language-agnostic and removes the stemming problem entirely — worth one time-boxed session. |
| `unaccent` on Cyrillic | Not covered | **Verifiably inert on Bulgarian** — the shipped rules file has two Cyrillic rules and neither involves a Bulgarian letter | Read the rules file directly. Closes the question in both directions: it neither helps nor hurts, so it is pure cost. |
| Reranker cost framing | Open question ("do multilingual cross-encoder rerankers cover Bulgarian adequately? Belongs in STACK research") | **Answered: Cohere names Bulgarian; nobody else does. And it costs zero new dependencies and zero new vendor accounts via AI Gateway.** | Direct answer to PITFALLS' own § "Open questions this research could not resolve". |

Everything else in `PITFALLS.md` is endorsed without qualification, and several of its recommendations are independently re-derived here from different evidence (the sentinel-UUID design, `p_min_similarity` leaving the vector CTE, fixing `rrf_k = 60`).

---

## Open questions for Phase 5 / Phase 6 — each is a short probe, not research

| # | Question | The probe | Decides |
|---|---|---|---|
| 1 | Does Supabase genuinely refuse a file-based text search dictionary? | `select cfgname from pg_ts_config;` then `create text search dictionary bg_ispell (template = ispell, dictfile = bg_bg, afffile = bg_bg);` — expect "could not open dictionary file" | Closes § 1.5 permanently. **10 min, Phase 5 plan 1.** |
| 2 | Does Groonga classify Cyrillic as "alphabet" (word-split) or tokenise it by n-gram? | Enable `pgroonga`, index the corpus with the default tokeniser, run the **C5 lexical-copy positive control** *and* an inflected-form query. If the inflected query returns nothing, retry with `TokenBigramSplitSymbolAlphaDigit`. | Whether PGroonga is a viable third arm. **Time-box to one session, Phase 5 lexical-index plan.** |
| 3 | Does a `client_id` predicate on the **joined** `documents` table defeat `hnsw.iterative_scan`? | `explain (analyze, buffers)` on the scoped query against a seeded N-client fixture; check whether the filter appears in the Index Scan node or in a higher join node | **Whether `client_id` must be denormalised onto `chunks`** — i.e. the shape of the Phase 6 migration. **Phase 6, first plan.** |
| 4 | Is `cohere/rerank-v*` actually free on AI Gateway's free tier, or is `$0.00/1M` a per-token display artefact for a per-search-priced model? | One rerank call, then read the AI Gateway usage dashboard | Only the *budget* narrative, not the technical plan. Do it before the reranker is planned as "free." |
| 5 | What truncation length `N` is right for this corpus? | The declared three-configuration sweep `N ∈ {4,5,6}`, scored on **MRR** (development signal), never on recall@5 (the gate) | The lexical arm's quality. **Phase 5 lexical-index plan. Counts as 3 toward `m`.** |
| 6 | Does `ts_rank_cd`'s normalisation bitmask meaningfully move the hub-chunk histogram? | `1\|32` vs `2\|32` on the same fixtures, reading the per-chunk top-5 appearance histogram rather than recall | Whether length normalisation alone blunts the hub chunk, or whether the stop-word list is doing the work. **Counts as 2 toward `m`.** |

---

## Sources

**Verified against this repository or by reading source directly (HIGH — reproducible):**
- `node -e "require('ai')"` run against `C:\Users\User\Desktop\Cognexa\node_modules` — `ai@7.0.73` exports `rerank`, `gateway`, `createGateway`, `embed`, `embedMany`, `wrapEmbeddingModel`.
- `npm ls @ai-sdk/provider-utils @ai-sdk/gateway` — a single deduped `@ai-sdk/provider-utils@5.0.28`; `@ai-sdk/gateway@4.0.59` already present via `ai@7.0.73`.
- `supabase/migrations/0001_init.sql` — the `match_chunks` signature, the five stacked WHERE predicates, `set hnsw.ef_search = 100`, `security invoker`, the `tenant_id` denormalisation comment on `chunks`, the `revoke`/`grant` pair.
- [`postgres/postgres` → `contrib/unaccent/unaccent.rules`](https://github.com/postgres/postgres/blob/master/contrib/unaccent/unaccent.rules) — read in full (2 662 rules) and filtered to the Cyrillic block: **exactly two rules, `Ё`→`Е` (U+0401→U+0415) and `ё`→`е` (U+0451→U+0435)**. No Bulgarian letter appears.

**Supabase platform (HIGH — Supabase's own build manifest, queried via the GitHub API 2026-08-26):**
- [`supabase/postgres` → `nix/ext/`](https://github.com/supabase/postgres/tree/develop/nix/ext) — the definitive set of non-contrib extensions Supabase compiles. **`pg_search` / `pg_bm25` / `pg_textsearch` absent; `pgroonga` and `rum` present.**
- [`supabase/postgres` → `nix/ext/versions.json`](https://github.com/supabase/postgres/blob/develop/nix/ext/versions.json) — `vector` max **0.8.2** (PG 15, 17); `pgroonga` **3.0.7 / 3.2.5**; `rum` 1.3.
- [Supabase Docs — PGroonga](https://supabase.com/docs/guides/database/extensions/pgroonga) — `create extension pgroonga with schema extensions;`; native Postgres FTS "limited to alphabet and digit based languages"; PGroonga supports "all languages". **HIGH** for availability, **LOW** for Cyrillic tokeniser specifics (not covered by the page).
- [Supabase Docs — Extensions overview](https://supabase.com/docs/guides/database/extensions) — "over 50 extensions"; no complete list published on the page (hence the manifest above).
- [Supabase Docs — Hybrid search](https://supabase.com/docs/guides/ai/hybrid-search) — the reference RRF function: `full outer join`, `least(match_count,30)*2` per arm, `rrf_k` default 50, `coalesce(1.0/(rrf_k+rank_ix), 0.0)`, "`ts_rank_cd` is not indexable".

**PostgreSQL / pgvector (HIGH — official documentation):**
- [pgvector README — Filtering, Iterative Index Scans, Multitenancy, FAQ](https://github.com/pgvector/pgvector) — "filtering is applied **after** the index is scanned"; `strict_order` vs `relaxed_order`; the materialized-CTE + `ORDER BY distance + 0` remedy (`+ 0` required on PG 17+); `hnsw.max_scan_tuples` 20 000; `hnsw.scan_mem_multiplier` 1; partial indexes only "if filtering by only a few distinct values"; list partitioning for tenant isolation; distance filters belong **outside** the materialized CTE.
- [PostgreSQL — Dictionaries](https://www.postgresql.org/docs/current/textsearch-dictionaries.html) — `ispell`/hunspell `dictfile`/`afffile`, `synonym`, `thesaurus`, and even `simple`'s `stopwords` **all resolve under `$SHAREDIR/tsearch_data`**; what `simple` does (lowercase + optional stop words, no morphology).
- [PostgreSQL — Controlling Text Search](https://www.postgresql.org/docs/current/textsearch-controls.html) — `ts_rank` vs `ts_rank_cd`; the normalisation bitmask (default `0` = ignore length); `ts_rank_cd` returning zero on stripped vectors; `websearch_to_tsquery` not recognising prefix-match labels.
- [PostgreSQL — pg_trgm](https://www.postgresql.org/docs/current/pgtrgm.html) — `similarity` union-normalisation; `word_similarity` / `strict_word_similarity`; `%` / `<%` / `<<%`; default thresholds 0.3 / 0.6 / 0.5; `gin_trgm_ops` vs `gist_trgm_ops`.
- [Snowball — Stemming algorithms](https://snowballstem.org/algorithms/) — full language list. **Bulgarian absent.**

**RRF (HIGH):**
- [Cormack, Clarke & Buettcher, SIGIR '09 — *Reciprocal Rank Fusion outperforms Condorcet and individual Rank Learning Methods*](https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf) — the original paper; `k = 60` used without training; beat Condorcet Fuse, CombMNZ and every LTR method on LETOR 3.
- [Elasticsearch — Reciprocal Rank Fusion](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/reciprocal-rank-fusion) — the formula quoted verbatim, rank constant default **60**, the semantics of `k`, and the citation to the paper above.

**AI SDK / Vercel AI Gateway (HIGH — official docs, cross-checked against installed code):**
- [AI SDK Core — `rerank`](https://ai-sdk.dev/docs/reference/ai-sdk-core/rerank) — AI SDK v7; `import { rerank } from 'ai'`; `model` / `query` / `documents` / `topN`; `ranking` return shape (`originalIndex`, `score`, `document`); Cohere demonstrated as the provider.
- [Vercel Docs — AI Gateway Reranking](https://vercel.com/docs/ai-gateway/modalities/reranking) (last updated 2026-07-24) — `rerank({ model: 'cohere/rerank-v3.5', … })` with a plain string; `gateway.rerankingModel(...)`; Cohere-compatible `/v1/rerank` and `/v2/rerank`; **not** available on the OpenAI- or Anthropic-compatible endpoints.
- [Vercel Docs — AI Gateway Pricing](https://vercel.com/docs/ai-gateway/pricing) (last updated 2026-08-01) — **no markup, no platform fee**; free tier with a model subset and per-model rate limits; prepaid credits; BYOK with no markup on the paid tier.
- [Vercel Docs — AI Gateway Authentication & BYOK](https://vercel.com/docs/ai-gateway/authentication-and-byok) (2026-07-31) — `AI_GATEWAY_API_KEY` read automatically by the AI SDK; `VERCEL_OIDC_TOKEN` automatic on Vercel deployments; per-key spend budgets.
- [Vercel AI Gateway — models filtered by reranking capability](https://vercel.com/ai-gateway/models?capabilities=reranking) — `cohere/rerank-v3.5`, `cohere/rerank-v4-fast`, `cohere/rerank-v4-pro`, `voyage/rerank-2.5` ($0.05/1M), `voyage/rerank-2.5-lite` ($0.02/1M). Cohere entries carry the free-tier flag. **MEDIUM** on the free-tier reading — Cohere prices per search, not per token.

**Reranker vendors:**
- [Cohere Docs — Rerank](https://docs.cohere.com/docs/rerank) — model list `rerank-v4.0-pro`, `rerank-v4.0-fast`, `rerank-v3.5`, `rerank-english-v3.0`, `rerank-multilingual-v3.0`; v3.5 "supports the same languages as `embed-multilingual-v3.0`"; v3.5/v3.0 context length 4096 tokens. **HIGH.**
- [Cohere Docs — Embed](https://docs.cohere.com/docs/cohere-embed) — the `embed-multilingual-v3.0` supported-language table. **Bulgarian is listed by name with ISO code `bg`.** **HIGH** — the only vendor source found that names Bulgarian.
- [Cohere Docs — Rate limits](https://docs.cohere.com/docs/rate-limits) — Rerank trial key **10 req/min**; trial keys capped at **1,000 API calls per month**; production 1,000 req/min. Commercial use of trial keys is not addressed. **HIGH** for the numbers.
- Cohere Rerank 4 Pro / 4 Fast pricing ($2.50 / $2.00 per 1k searches), released 2026-04-06, "100+ languages" — third-party pricing aggregators (OpenRouter, aipricing.guru). **MEDIUM.** Bulgarian **not** named for v4.
- [Jina — jina-reranker-v3](https://jina.ai/models/jina-reranker-v3/) and the [Jina announcement post](https://jina.ai/news/jina-reranker-v3-0-6b-listwise-reranker-for-sota-multilingual-retrieval/) — "100+ languages"; the published *evaluated*-language lists include Russian, Polish, Hungarian, Finnish. **Bulgarian not named.** Not on AI Gateway. **MEDIUM.**
- [Voyage AI — Pricing](https://docs.voyageai.com/docs/pricing) and [Vercel AI Gateway — rerank-2.5](https://vercel.com/ai-gateway/models/rerank-2.5) — $0.05/1M input tokens, 32k context, first 200M tokens free per account, "+7.94% over Cohere Rerank v3.5 on 93 retrieval datasets". **Bulgarian not named.** **MEDIUM.**
- [OpenAI Cookbook — Search reranking with cross-encoders](https://developers.openai.com/cookbook/examples/search_reranking_with_cross-encoders) — OpenAI ships **no** rerank endpoint; the cookbook uses third-party rerankers. **HIGH** (negative claim verified against OpenAI's own material).
- Cohere Rerank 3.5 latency: "~80–150 ms p50 for chunks under 2k tokens, 200 ms+ p99 past 3k" (agentset.ai reranker profile); an independent benchmark reporting p50 373 ms / mean 570 ms / p90 617 ms (ZeroEntropy). **LOW-MEDIUM** — different conditions; no Bulgarian-specific figure exists.

**npm registry (HIGH — queried directly 2026-08-26 via `npm view`, `npm search` and the downloads API):**
- `bulstem`, `bulgarian-stemmer`, `node-bulstem`, `nlp-bg` — **all 404. No Bulgarian stemmer exists on npm.**
- `snowball-stemmers@0.6.0` (ISC, 2022-06-26) — Snowball ports; no Bulgarian algorithm exists to port.
- `stemmer@2.0.1` (MIT, 12.9 KB, 2022-11-02) — Porter, English only.
- `natural@8.1.1` (MIT, **13.8 MB unpacked**, 2026-02-27) — stemmers for English, Russian and Spanish only.
- `stopwords-bg@0.3.0` (**MIT, 6.9 KB**, 2022-06-27) — Bulgarian stop-word list.
- `dictionary-bg@2.0.0` (**GPL-2.0 OR LGPL-2.1 OR MPL-1.1**, 1.6 MB, 2023-11-03); `hunspell-dict-bg-bg@0.1.0` (2018-12-07, abandoned).
- `@ai-sdk/cohere` dependency matrix across 4.0.24–4.0.30 — **only `4.0.28` pins `@ai-sdk/provider-utils@5.0.28` and `@ai-sdk/provider@4.0.7`.**
- `cohere-ai@8.0.1` (4.9 MB, AWS/Smithy peers, `convict`); `voyageai@0.4.0` (peers `@huggingface/transformers`, `onnxruntime-node`).
- Download counts, last 30 days to 2026-08-24: `fusion-rank` **23**, `pg-hybrid-rrf` **148**, `hybrid-search-pgvector` **12**.

**Secondary / corroborating (MEDIUM–LOW):**
- Vendor and community reporting that "AWS RDS, Supabase, and Neon do not yet ship `pg_search` in their default extension allow-lists"; [supabase discussion #18061](https://github.com/orgs/supabase/discussions/18061) — ParadeDB integrations exist with Alibaba Cloud, Ubicloud and Tembo, "no concrete plans with Supabase." Corroborates the manifest finding.
- [BulStem (Nakov, 2003)](http://lml.bas.bg/~nakov/bulstem/BulStem.pdf) with [Python](https://github.com/mhardalov/bulstem-py) and [C#](https://github.com/tbmihailov/bulstem-cs) ports — carried forward from `PITFALLS.md`; **evaluated here and deferred** as the documented escalation behind truncation stemming, not adopted for Phase 5.

---
*Stack research for: v1.1 hybrid retrieval + client scoping*
*Researched: 2026-08-26*

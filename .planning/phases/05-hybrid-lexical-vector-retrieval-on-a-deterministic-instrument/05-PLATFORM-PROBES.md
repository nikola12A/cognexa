# 05-PLATFORM-PROBES.md — the six capability probes, captured verbatim

**Run:** 2026-08-30, 17:48:44 UTC · plan 05-04 task 1 · `npm run probes:platform` · exit 0
**Target:** the hosted Supabase project, over `SUPABASE_DB_URL` through `@supabase/postgres-meta`
with `max: 1` (Docker and psql are both absent from this machine, so `supabase db reset` and a
psql shell-out are unavailable)
**PostgreSQL:** `PostgreSQL 17.6 on aarch64-unknown-linux-gnu, compiled by gcc (GCC) 15.2.0, 64-bit`

Which lexical machinery this platform can actually run had been argued from documentation across
two research documents and never measured. This file is the measurement. Everything under
**The captured session** is the unedited stdout of one run of `scripts/platform-probes.mjs`; the
only removal is the two-line npm wrapper banner.

## Verdicts

| Branch | Status | Evidence |
|---|---|---|
| Bulgarian text-search configuration | closed | P1 |
| Bulgarian dictionary as data | closed | P2 |
| The unavailable extension (see STACK.md 1.1) | not installable | P3 returns no row |
| unaccent | available but inert on Bulgarian; NOT installed | P3 |
| pgvector version | 0.8.2 | P4 |
| PGroonga Cyrillic bigrams | yes (TokenBigram) | P5 |
| pg_trgm on Cyrillic | works | P6 |

## The three facts plans 05-07 and 05-09 consume

1. **`pgvector` is `0.8.2`** — read from `extversion`, not assumed. That is ≥ 0.8.0, so
   `hnsw.iterative_scan` exists on this project. Phase 5 still leaves it unset (Research § 4.4);
   what P4 settles is that Phase 6 *has* the option rather than having to plan around its absence.
2. **PGroonga bigram-splits Cyrillic — yes, on the default `TokenBigram`.** 44 tokens came back
   for `договорът за възлагане на обществена поръчка`, 33 of them two-character Cyrillic pairs,
   overlapping exactly as a bigram tokeniser must: `до · ог · го · ов · во · ор · ръ · ът`. The
   fallback `TokenBigramSplitSymbolAlphaDigit` was never needed. Groonga's own documentation gives
   Japanese as its only worked example and never names Cyrillic, so this was rated MEDIUM
   confidence in research and is now measured. The eleven non-bigram tokens are the boundary pairs
   containing a space (`т `, ` з`, `а `) plus the final single `а` — i.e. the tokeniser runs
   across word boundaries too, which is the expected n-gram behaviour and not a defect.
   **This does not make PGroonga the winning arm.** It keeps the third arm of LEX-05 alive for its
   time-boxed session; the positive control still decides it, and it still counts as one
   configuration toward `m` whether it wins or loses.
3. **P2's error text confirms the dictionary branch is closed.** The database answered
   `F0000: could not open dictionary file "/usr/lib/postgresql/share/postgresql/tsearch_data/bg_bg.dict":
   No such file or directory`. That is the mechanism named in research — every data-driven
   dictionary template (`ispell`/hunspell, `synonym`, `thesaurus`, and `simple`'s stop-word file)
   reads from `$SHAREDIR/tsearch_data` on the DB server filesystem, and managed Postgres does not
   expose it. The error names the exact path it tried, so this is not an inference.

Two further facts worth carrying forward:

- **P1 returned 29 text-search configurations and none of them is `bulgarian`.** `russian` and
  `serbian` are present and `bulgarian` is not, which is Snowball's coverage exactly: it has no
  Bulgarian algorithm. Morphology therefore happens in TypeScript, symmetrically, or not at all.
- **`pg_trgm` on Cyrillic works, with a number rather than a hope.** `show_trgm('договор')`
  returned 8 hashed trigrams (`0x0550e3`, `0x066ec6`, …, printed as hex because a multi-byte
  trigram is reduced to the upper three bytes of a legacy CRC32), and
  `strict_word_similarity('договор', 'този договор за възлагане')` returned **1**, with the
  session threshold at the documented default **0.5**.

## What this run changed on the hosted project

P3 was taken **before** P5 and P6 ran, and it recorded `installed_version: null` for both
`pgroonga` and `pg_trgm`. P5 and P6 then executed `create extension if not exists … with schema
extensions`, both of which succeeded. **Both extensions are now installed on the hosted project
and no migration under `supabase/migrations/` declares them.** That is schema drift created
deliberately by a probe, it is recorded in `deferred-items.md`, and the migration that adopts
whichever arm wins LEX-05 is where it gets reconciled. `unaccent` was **not** installed and must
not be: its shipped rules file carries exactly two Cyrillic rules, `Ё→Е` and `ё→е`, and `ё` is not
a letter of the Bulgarian alphabet.

Nothing else changed. No row of `documents`, `chunks` or `tenants` was read or written, no index
was created, and the doomed dictionary of P2 never came into existence.

## The captured session

```text
probes:platform — six capability probes against the hosted project
date (UTC): 2026-08-30T17:48:44.623Z
postgres:   PostgreSQL 17.6 on aarch64-unknown-linux-gnu, compiled by gcc (GCC) 15.2.0, 64-bit

==============================================================================
P1 — is there a Bulgarian text-search configuration?
==============================================================================

SQL:
    select cfgname from pg_ts_config order by cfgname;

RESULT:
    [
      {
        "cfgname": "arabic"
      },
      {
        "cfgname": "armenian"
      },
      {
        "cfgname": "basque"
      },
      {
        "cfgname": "catalan"
      },
      {
        "cfgname": "danish"
      },
      {
        "cfgname": "dutch"
      },
      {
        "cfgname": "english"
      },
      {
        "cfgname": "finnish"
      },
      {
        "cfgname": "french"
      },
      {
        "cfgname": "german"
      },
      {
        "cfgname": "greek"
      },
      {
        "cfgname": "hindi"
      },
      {
        "cfgname": "hungarian"
      },
      {
        "cfgname": "indonesian"
      },
      {
        "cfgname": "irish"
      },
      {
        "cfgname": "italian"
      },
      {
        "cfgname": "lithuanian"
      },
      {
        "cfgname": "nepali"
      },
      {
        "cfgname": "norwegian"
      },
      {
        "cfgname": "portuguese"
      },
      {
        "cfgname": "romanian"
      },
      {
        "cfgname": "russian"
      },
      {
        "cfgname": "serbian"
      },
      {
        "cfgname": "simple"
      },
      {
        "cfgname": "spanish"
      },
      {
        "cfgname": "swedish"
      },
      {
        "cfgname": "tamil"
      },
      {
        "cfgname": "turkish"
      },
      {
        "cfgname": "yiddish"
      }
    ]

VERDICT: 29 configurations; a row named 'bulgarian' is ABSENT.

==============================================================================
P2 — can a Bulgarian dictionary be loaded as data?
==============================================================================

SQL:
    create text search dictionary bg_ispell_probe
      (template = ispell, dictfile = bg_bg, afffile = bg_bg);

ERROR (this is the probe result):
    code:    F0000
    severity: ERROR
    message: could not open dictionary file "/usr/lib/postgresql/share/postgresql/tsearch_data/bg_bg.dict": No such file or directory

VERDICT: every data-driven dictionary template reads from $SHAREDIR/tsearch_data on the
         database server filesystem, which managed Postgres does not expose. Branch closed.

==============================================================================
P3 — which extensions are actually available?
==============================================================================

SQL:
    select name, default_version, installed_version
      from pg_available_extensions
     where name in ('pg_search','pgroonga','pg_trgm','unaccent','vector')
     order by name;

RESULT:
    [
      {
        "name": "pg_trgm",
        "default_version": "1.6",
        "installed_version": null
      },
      {
        "name": "pgroonga",
        "default_version": "3.2.5",
        "installed_version": null
      },
      {
        "name": "unaccent",
        "default_version": "1.1",
        "installed_version": null
      },
      {
        "name": "vector",
        "default_version": "0.8.2",
        "installed_version": "0.8.2"
      }
    ]

VERDICT: rows returned for pg_trgm, pgroonga, unaccent, vector.
         The extension STACK.md 1.1 names as the source of true term-frequency-saturated
         ranking returns NO ROW — it is not installable here.
         unaccent: available (1.1), installed_version = null — NOT installed by this probe.

==============================================================================
P4 — the pgvector version, asserted rather than assumed
==============================================================================

SQL:
    select extversion from pg_extension where extname = 'vector';

RESULT:
    [
      {
        "extversion": "0.8.2"
      }
    ]

VERDICT: pgvector extversion = 0.8.2

==============================================================================
P5 — the PGroonga Cyrillic tokenisation probe (LEX-05 third arm)
==============================================================================

SQL:
    create extension if not exists pgroonga with schema extensions;

RESULT:
    []

SQL:
    select unnest(pgroonga_tokenize('договорът за възлагане на обществена поръчка',
                                    'tokenizer', 'TokenBigram'))::text;

RESULT:
    [
      {
        "unnest": "{\"value\":\"до\",\"position\":0,\"force_prefix_search\":false}"
      },
      {
        "unnest": "{\"value\":\"ог\",\"position\":1,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"го\",\"position\":2,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ов\",\"position\":3,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"во\",\"position\":4,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ор\",\"position\":5,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ръ\",\"position\":6,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ът\",\"position\":7,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"т \",\"position\":8,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\" з\",\"position\":9,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"за\",\"position\":10,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"а \",\"position\":11,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\" в\",\"position\":12,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"въ\",\"position\":13,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ъз\",\"position\":14,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"зл\",\"position\":15,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ла\",\"position\":16,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"аг\",\"position\":17,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"га\",\"position\":18,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ан\",\"position\":19,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"не\",\"position\":20,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"е \",\"position\":21,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\" н\",\"position\":22,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"на\",\"position\":23,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"а \",\"position\":24,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\" о\",\"position\":25,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"об\",\"position\":26,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"бщ\",\"position\":27,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ще\",\"position\":28,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ес\",\"position\":29,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ст\",\"position\":30,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"тв\",\"position\":31,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ве\",\"position\":32,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ен\",\"position\":33,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"на\",\"position\":34,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"а \",\"position\":35,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\" п\",\"position\":36,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"по\",\"position\":37,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ор\",\"position\":38,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ръ\",\"position\":39,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ъч\",\"position\":40,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"чк\",\"position\":41,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"ка\",\"position\":42,\"force_prefix_search\":true}"
      },
      {
        "unnest": "{\"value\":\"а\",\"position\":43,\"force_prefix_search\":true}"
      }
    ]

TOKENS (verbatim, read these with human eyes):
    до · ог · го · ов · во · ор · ръ · ът · т  ·  з · за · а  ·  в · въ · ъз · зл · ла · аг · га · ан · не · е  ·  н · на · а  ·  о · об · бщ · ще · ес · ст · тв · ве · ен · на · а  ·  п · по · ор · ръ · ъч · чк · ка · а

VERDICT (TokenBigram): 44 tokens, 33 of them two-character Cyrillic — YES, it bigram-splits Cyrillic.

==============================================================================
P6 — pg_trgm on Cyrillic, one line of evidence
==============================================================================

SQL:
    create extension if not exists pg_trgm with schema extensions;

RESULT:
    []

SQL:
    select show_trgm('договор') as trgms,
           strict_word_similarity('договор', 'този договор за възлагане') as swsim,
           current_setting('pg_trgm.strict_word_similarity_threshold') as threshold;

RESULT:
    [
      {
        "trgms": [
          "0x0550e3",
          "0x066ec6",
          "0x20bb85",
          "0x2c85ee",
          "0x345e4f",
          "0x6c5e47",
          "0x6e1554",
          "0x753921"
        ],
        "swsim": 1,
        "threshold": "0.5"
      }
    ]

VERDICT: show_trgm('договор') → 8 trigrams; strict_word_similarity = 1; threshold = 0.5. Cyrillic trigrams WORK.

==============================================================================
VERDICTS
==============================================================================

| Branch | Status | Evidence |
|---|---|---|
| Bulgarian text-search configuration | closed | P1 |
| Bulgarian dictionary as data | closed | P2 |
| The unavailable extension (see STACK.md 1.1) | not installable | P3 returns no row |
| unaccent | available but inert on Bulgarian; NOT installed | P3 |
| pgvector version | 0.8.2 | P4 |
| PGroonga Cyrillic bigrams | yes (TokenBigram) | P5 |
| pg_trgm on Cyrillic | works | P6 |

These branches are settled by this output and are not re-litigated for the remainder of
the milestone.
```

---

These branches are settled by this output and are not re-litigated for the remainder of the
milestone.

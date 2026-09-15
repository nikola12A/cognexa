/**
 * Every tunable constant for the RAG pipeline lives here.
 * No call site may inline any of these values (PITFALLS Pitfall 1).
 */
import { STOPWORDS_BG_SHA256 } from './text/stopwords-bg';

export const STORAGE_BUCKET = 'documents';
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB (DOC-06)
export const SIGNED_UPLOAD_TTL_SECONDS = 60 * 60 * 2; // 2 h

export const ALLOWED_MIME_TYPES = {
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'text/markdown': '.md',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
} as const;

export type AllowedMimeType = keyof typeof ALLOWED_MIME_TYPES;

export const ALLOWED_TYPE_LABEL = 'PDF, DOCX, TXT, Markdown';

// Reserved for Phase 3 — declared here so no call site ever inlines them (PITFALLS Pitfall 1).
// D-21 SWAP EXECUTED AND THEN REVERTED, both on 2026-08-20. See 03-RESULTS.md §5 and §7.
// `-small` measured recall@5 = 0.600 on the Bulgarian gate fixture, so the pre-built escape
// hatch was taken for real: `-large` @ dimensions 1536, all 60 chunks re-embedded, no
// migration. It scored 0.500 — WORSE on the product's primary language — while winning
// EN->BG (0.600 -> 0.900). At n=20 and n=10 both differences are inside the noise, and when
// differences are noise the cheaper model wins: `-large` costs $0.13/MTok against $0.02.
// Reverted to `-small` at the user's decision. The swap remains one constant away.
// EMBEDDING_DIMS stays 1536 through both directions: the API `dimensions` parameter
// RE-NORMALISES the vector, so the same vector(1536) column, the same HNSW index and the same
// vector_cosine_ops operator class keep working. Manually slicing a 3072-dim vector would NOT
// normalise and would silently break cosine.
export const EMBEDDING_MODEL = 'text-embedding-3-small';
export const EMBEDDING_DIMS = 1536;

// ============================================================================
// Phase 2 — Text extraction & chunking (D-12: no call site may inline any of these)
// ============================================================================

// --- Chunking (D-08, D-09). Same numbers for Bulgarian and English, deliberately. ---
export const CHUNK_TARGET_TOKENS = 500;
export const CHUNK_OVERLAP_TOKENS = 75; // 15 % of the target
export const CHUNK_MIN_TOKENS = 40; // a trailing scrap smaller than this is merged back
export const CHUNK_MAX_TOKENS = 800; // hard-window ceiling; far below the 8192 embed cap
export const TOKENIZER_ENCODING = 'cl100k_base'; // the tokenizer text-embedding-3-small uses

// --- Failure gates (D-13, D-14) ---
// 50 sits an order of magnitude below the lowest real page measured (625 chars on a
// partial final page of a 15-page contract) and comfortably above a scanned page whose
// only text layer is a page number — which is exactly the D-13 case.
export const MIN_CHARS_PER_PAGE = 50;
export const MIN_DOCUMENT_CHARS = 100;
// Measured: clean BG/EN/FR all score 0.000 on the bigram test; real UTF-8-read-as-cp1252
// mojibake scores 0.370; a mostly-English document with one corrupt phrase scores 0.065.
// 0.02 sits in that empty band, so there is no false-positive range.
export const MOJIBAKE_REPLACEMENT_MAX_RATIO = 0.05;
export const MOJIBAKE_CYRILLIC_MAX_RATIO = 0.02;

// --- Language (D-22) ---
// 0.2 is defensible because Bulgarian business documents routinely embed Latin product
// names, while English documents essentially never contain 20 % Cyrillic.
export const LANGUAGE_CYRILLIC_RATIO = 0.2;

// --- Lifecycle (D-05, D-03) ---
export const PROCESSING_STALE_AFTER_MS = 10 * 60 * 1000; // 10 min > the 300 s maxDuration
export const DOCUMENTS_POLL_INTERVAL_MS = 2000; // D-03; read by DocumentList.tsx (plan 02-05)

// --- Structure ---
export const HEADING_MAX_CHARS = 90;
export const HEADING_PATH_MAX_LEVELS = 2;
export const HEADING_PATH_SEPARATOR = ' > ';
export const CHUNK_INSERT_BATCH_SIZE = 200;

// --- Sentence segmentation (D-10) ---
// Measured: Intl.Segmenter output is byte-identical for locales 'bg', 'en' and 'und' —
// V8 does not wire CLDR sentence-break suppression sets into it, so it splits on
// `гр.`, `доц.`, `Prof.` and `excl.` at every locale. These sets ARE the abbreviation
// handling, not a backstop. Do not "fix" this by threading documents.language through.
export const SEGMENTER_LOCALE = 'bg';
// Membership is tested case-insensitively (sentences.ts), because a real document
// capitalises an abbreviation whenever it opens a sentence: `Проф. Иванов`, `Ул. Витоша`.
// Entries are therefore acronyms-free on purpose — `ЕИК` and `ДДС` are NOT listed even
// though they are common, because they are acronyms that TERMINATE a sentence
// ("...без ДДС.") rather than abbreviations that continue one. Listing them merged two
// real sentences into one; see 02-01-SUMMARY.md.
export const BG_ABBREVIATIONS: ReadonlySet<string> = new Set([
  'г', 'гр', 'с', 'ул', 'бул', 'пл', 'кв', 'обл', 'общ', 'ж.к', 'т.е', 'т.н', 'т.нар',
  'лв', 'др', 'проф', 'доц', 'инж', 'арх', 'д-р', 'чл', 'ал', 'т', 'бр', 'стр', 'вкл',
  'напр', 'сл', 'мин', 'макс', 'ср', 'ок', 'изд', 'ред', 'св', 'ап', 'ет', 'бл', 'вх',
  // Inert: the abbreviation regex requires a leading letter, so '№' can never match.
  // Kept so the set reads as the document-domain vocabulary it is.
  '№',
]);
export const EN_ABBREVIATIONS: ReadonlySet<string> = new Set([
  'Mr', 'Mrs', 'Ms', 'Dr', 'Prof', 'Inc', 'Ltd', 'Co', 'vs', 'etc', 'e.g', 'i.e', 'No',
  'Fig', 'approx', 'St', 'Jr', 'Sr', 'Ave', 'Rd', 'Sec', 'Art', 'p', 'pp', 'Vol', 'Ch',
  // Price lists are in scope and always carry these; without them a chunk ends at
  // "1250.50 EUR excl." and the next one starts at "VAT."
  'excl', 'incl',
]);

// ============================================================================
// Phase 3 — Embeddings & retrieval (D-12: no call site may inline any of these)
// ============================================================================

// --- Embedding requests -----------------------------------------------------
// The binding OpenAI limit is 300,000 tokens summed across ONE request, not the
// memorable 2048-input cap: 2048 x 800 tokens would be 1.6M and a hard 400.
// text-embedding-3-small also hard-caps at 8192 tokens per individual input.
export const EMBED_MAX_INPUT_TOKENS = 8_000; // D-08 assertion; API hard cap is 8192
export const EMBED_BATCH_MAX_INPUTS = 96; // API cap is 2048; 96 keeps a payload ~200 KB
export const EMBED_BATCH_MAX_TOKENS = 100_000; // API cap is 300_000; 3x headroom
export const EMBED_MAX_RETRIES = 4; // the SDK default is 2; it already honours Retry-After
export const EMBED_TIMEOUT_MS = 60_000; // the SDK default is 10 min — far too slow to fail
// 1536 float64s serialise to ~30 KB of JSON per row, so the vector write-back is
// per-row UPDATE, never a batched insert (CHUNK_INSERT_BATCH_SIZE = 200 would be ~6 MB).
export const EMBED_WRITE_CONCURRENCY = 8;
export const EMBED_BACKFILL_PAGE_SIZE = 200; // rows read per backfill pass
// D-05: the embedded text is `heading_path` + this separator + `content`.
// chunks.content itself is NEVER modified (D-06) — only the string handed to OpenAI.
export const EMBED_HEADING_SEPARATOR = '\n\n';

// --- Retrieval (D-09, D-14) -------------------------------------------------
export const SEARCH_DEFAULT_TOP_K = 8;
export const SEARCH_MIN_TOP_K = 1;
export const SEARCH_MAX_TOP_K = 20;
export const SEARCH_MAX_QUERY_CHARS = 1_000;
// D-14 / D-16: ONE threshold, set to the LOWEST of the four measured language-pair
// separators. Phase 3 measures and locks it; Phase 4 builds the refusal gate that
// consumes it.
// Do NOT import a number from a blog post: text-embedding-3-* similarities run at
// roughly HALF of ada-002's (~0.43 vs ~0.85), so pre-2024 advice (0.7-0.8) is wrong by 2x.
//
// Measured 2026-08-20 on text-embedding-3-small @ 1536 dims — the model in place; see
// 03-RESULTS.md §3 and §7. RECALIBRATED after the -large swap was reverted, so this value
// is derived from the model that is actually running, not from the one that was tried.
// Four language-pair separators on -small: BG->BG 0.2840, BG->EN 0.2802 (not a real
// separator — that pair scored recall 0/4), EN->BG 0.2249, EN->EN 0.1921.
// The strict D-14 rule (lowest of the four) gives 0.1921. It is NOT used, for one measured
// reason: the lowest similarity at which a CORRECT chunk was actually retrieved anywhere in
// the run is 0.1665 (xen2-04, rank 3). A threshold of 0.1921 would refuse a retrieval that
// was demonstrably right — the "unearned refusal with no net at all" case D-14 exists to
// avoid, where erring low merely hands a weak chunk to Phase 4's prompt-level abstention.
// So: min(rule 0.1921, empirical floor 0.1665) = 0.1665, rounded DOWN to 0.16.
// Both models independently land on 0.16 by different routes — on -large the D-14 rule
// itself produced 0.1620 and the floor was 0.2225. The value is stable across the swap.
//
// READ 03-RESULTS.md §3 BEFORE RELYING ON THIS FOR REFUSAL. All four pairs OVERLAPPED —
// none produced a clean separator. For Bulgarian the populations are INVERTED: the 15
// unanswerable BG questions have a HIGHER median top-1 (0.3887) than the 20 answerable
// ones (0.3845), and all 15 clear 0.16 comfortably. A similarity threshold cannot
// implement a refusal gate for Bulgarian at ANY value on this evidence. It does light
// useful work for English only.
export const MIN_SIMILARITY = 0.16;
// /search operator sliders (D-09, D-11). This page is an operator tool behind the
// shared password — it is NOT the "no user-facing tuning knobs" boundary.
export const SEARCH_SLIDER_MIN_SIMILARITY = 0;
export const SEARCH_SLIDER_MAX_SIMILARITY = 0.8;
export const SEARCH_SLIDER_SIMILARITY_STEP = 0.01;

// --- The exit gate (D-21) ---------------------------------------------------
export const EVAL_TOP_K = 5;
export const EVAL_RECALL_AT_5_GATE = 0.8;

// ============================================================================
// Phase 5 — the deterministic retrieval instrument
// ============================================================================

/** HARN-04. The deterministic secondary sort key for every retrieval ordering site.
 *  `(document_id, chunk_index)` and NOT `chunks.id`: `replaceChunks` re-inserts with
 *  fresh uuids on every reprocess and D-01 rebuilds the corpus from git, so a uuid
 *  tiebreak reorders ties on every rebuild. `chunks_doc_index_key unique
 *  (document_id, chunk_index)` already exists, so the pair is a total order that
 *  survives reprocessing.
 *
 *  APPLIED IN SQL SINCE 05-10. `0003_hybrid_search.sql` carries it at all three
 *  ordering sites — the two depth-limited arm subqueries and the final fused order —
 *  because the reciprocal-rank sum produces genuine exact ties constantly and at
 *  every position, not rarely: ranks 3 and 7 sum to exactly what ranks 4 and 6 do. */
export const RETRIEVAL_TIEBREAK = 'document_id, chunk_index' as const;

/** HARN-06. Every scored run retrieves this many candidates ONCE and slices the same
 *  list for the 1/5/10/20 cutoffs, so the metrics are nested by construction. Three
 *  separate searches under an approximate index need not be nested, and once fusion
 *  exists an arm depth derived from `match_count` would make the 5 and 20 figures
 *  describe two different retrieval systems: Supabase's reference recipe sizes each
 *  arm `least(match_count, 30) * 2`, so the fused ranking at position 3 is not the
 *  same ranking in a depth-5 run as in a depth-20 one. `--k` therefore chooses only
 *  which cutoff is the HEADLINE; it never changes what is retrieved. */
export const EVAL_REPORT_TOP_K = 20;

/** HARN-06. The cutoffs every scored run reports, sliced from the one result list
 *  above. `recall@20 - recall@5` is the reranker's ceiling — the whole reason @10 and
 *  @20 are measured at all. A ceiling of 0 means FUSE-08 cannot recover anything and
 *  D-13 applies without spending a session finding that out. */
export const EVAL_RECALL_CUTOFFS = [1, 5, 10, 20] as const;

// --- The lexical arm's TypeScript morphology (LEX-01, LEX-06, LEX-07) --------
// PostgreSQL's `simple` configuration lowercases and tokenises Cyrillic correctly and
// then does zero morphology, no Bulgarian dictionary can be installed here (probe P2),
// no maintained Bulgarian stemmer exists on npm and Snowball has no Bulgarian algorithm.
// So morphology happens in `lib/rag/text/lexical.ts` or nowhere.

/** LEX-06. Truncation stemming length. N = 5 was the starting value — the Slavic-IR
 *  convention, 4 for the most heavily inflected languages and 6 for the least.
 *
 *  CHOSEN AT 6 BY THE DECLARED SWEEP (plan 05-09, `05-LEXICAL-ARM.md`), scored on MRR with
 *  recall@10 as the tiebreak, never on recall@5. Measured over the frozen 40 with the
 *  corpus re-normalised through `npm run lexical:backfill -- --all --n <N>` at each value:
 *
 *      N = 4   MRR 0.1114   recall@10 0.2250   zero-row 6
 *      N = 5   MRR 0.1113   recall@10 0.2250   zero-row 7
 *      N = 6   MRR 0.1495   recall@10 0.2250   zero-row 9   <- chosen
 *
 *  THE MARGIN IS ONE QUESTION WIDE AND MUST NOT BE READ AS A FINDING. recall@10 is
 *  IDENTICAL at all three values, and the entire MRR difference decomposes into `n08`
 *  moving from rank 9 to rank 1 (58 % of it) plus three questions swapping between ranks 1
 *  and 2. The complementarity ceiling — the number this phase actually turns on — is
 *  0.625 at every value of N and every bitmask. N was chosen by following the rule that was
 *  declared before the data, not because the rule found something.
 *
 *  IT ALSO DISAGREES WITH THE MORPHOLOGY TABLE, AND THAT DISAGREEMENT IS THE RECORD.
 *  `tests/lexical.test.mjs` measures that on the committed inflection groups N = 4 collapses
 *  all four, N = 5 splits `данък` two ways, and N = 6 splits it THREE ways — so on
 *  morphology 6 is the worst of the three. 05-05 wrote that down and said explicitly that it
 *  is evidence about Bulgarian morphology rather than about retrieval, and that it does not
 *  pre-empt this sweep. It did not: retrieval MRR chose the value the inflection table likes
 *  least. Both measurements stand; neither is softened. */
export const LEXICAL_TRUNCATION_N = 6;

/** LEX-07. The hash of every term the normaliser filters through, re-exported under a
 *  language-neutral name because both languages' lists feed it. It enters the config
 *  stamp, so changing a list without re-running the backfill shows up as a different
 *  stamp rather than as an unexplained recall movement. */
export const LEXICAL_STOPWORDS_SHA256 = STOPWORDS_BG_SHA256;

/** LEX-07. The auto-add band for the corpus-derived pass (`npm run lexical:stopwords`),
 *  declared here rather than buried in the script because it decides the CONTENT of a
 *  committed list that `05-SEARCH-SPACE.md` fixes by omission and no later plan may sweep.
 *
 *  A candidate must appear in at least 40 % of chunks to be treated as function-word-like
 *  on frequency alone, and in at most 50 % — above which it is printed and flagged for a
 *  human instead of added, because a term in half the corpus is at least as likely to be
 *  the domain as it is to be noise.
 *
 *  THE BAND IS DELIBERATELY NARROW AND IT IS EMPTY ON THIS CORPUS. Measured 2026-08-30
 *  over 144 chunks: the highest document frequency of any token outside the vendored
 *  lists is 0.333 (`договора`), and every token above ~0.15 is either an English function
 *  word the conservative vendored list misses (`not` 0.222, `may` 0.201) or a Bulgarian
 *  domain term (`сиддо` 0.194, `страна` 0.208). Document frequency cannot tell them apart
 *  at this corpus size and language mix. The floor sits above every measured domain term
 *  on purpose: the cost of adding a domain term to a stop list is deleting it from the
 *  lexical arm entirely, and the cost of missing a function word is a broader OR-match
 *  that the length-normalisation bitmask still ranks. See lib/rag/text/stopwords-bg.ts. */
export const LEXICAL_STOPWORD_MIN_DF = 0.4;
export const LEXICAL_STOPWORD_FLAG_DF = 0.5;

/** LEX-07. How many corpus-derived terms may be written at most, once the band above has
 *  filtered the candidates. */
export const LEXICAL_STOPWORD_TOP_N = 150;

// --- The fusion (FUSE-01, FUSE-02) ------------------------------------------
// Every value below is FIXED by `05-SEARCH-SPACE.md` and none of them may be swept.
// They live here rather than only in the migration so the config stamp records the
// configuration each results file was produced under.

/** FUSE-01. The reciprocal-rank fusion constant: each arm contributes 1/(k + rank).
 *  FIXED at 60 by declaration, not by a sweep. The optimum is flat across [20,100],
 *  so sweeping it buys nothing at n=40 and costs real selection-bias inflation —
 *  `rrf_k` alone would have multiplied the reachable configuration count by four. */
export const RRF_K = 60;

/** FUSE-01. How many candidates each arm contributes to the fusion.
 *
 *  DELIBERATELY INDEPENDENT OF `match_count`, and that is the whole point. Supabase's
 *  own reference recipe sizes each arm as `least(match_count, 30) * 2`, which would
 *  make the fused ranking at position 3 differ between a depth-5 run and a depth-20
 *  one — recall@5 and recall@20 would then describe two different retrieval systems
 *  and HARN-06's nested cutoffs would be meaningless.
 *
 *  60 is the depth the lexical arm was measured at in 05-09, so the arm's standalone
 *  numbers and its contribution to the fusion describe the same list. */
export const LEXICAL_ARM_DEPTH = 60;

/**
 * THE LEXICAL ARM IS OFF, and this constant is the whole of AMENDMENT A-2's shipping half.
 *
 * IT IS NOT A ROLLBACK OF PHASE 5. The arm was built, and LEX-01…LEX-07 are closed as built
 * and measured: `ts_rank_cd` passes its positive control at rank 1 on 30 of 30 rows, the
 * normaliser, the columns, the GIN index and the fusion function all exist and all work. What
 * was measured is that on THIS corpus it is poorly AIMED, and the numbers are not close:
 *
 *   hybrid RRF, no reranker    15/40   b=0, c=8 against the baseline's 23/40, p=0.0078
 *   hybrid RRF + reranker      30/40   c=3 — VIOLATES the at-most-one-regression clause
 *   vector only + reranker     32/40   c=1 — the only configuration that satisfies it
 *
 * The arm's own recall@5 alone is 8/40, it scores 0.000 on all twenty `prilojenie-6`
 * questions at full depth, and its conceptual recall@5 is exactly 0.000 — measured in 05-09
 * against `05-OVERLAP-AUDIT.md`'s step-2 prediction, which it confirmed on all six points.
 *
 * WHAT TURNING IT OFF COSTS, so nobody re-enables it without knowing: `n18`. Its gold chunk
 * has no vector rank at ANY depth, the lexical arm ranks it FIRST, and a human verified it end
 * to end through `/chat` with a correct citation (05-11). This configuration cannot answer it.
 * `n02`, the arm's other unique win, survives at vector rank 20 — inside the pool by one slot.
 *
 * THE VALUE IS `false` AND THE MACHINERY STAYS. Flipping this to `true` restores the hybrid
 * with no other edit, which is what makes re-testing it on a different corpus cheap. A corpus
 * of real customer questions may well phrase them lexically — the user's own browser test
 * reused `срок` and `договор` verbatim — and that population is measured on ONE side only.
 */
export const LEXICAL_ARM_ENABLED = false;
export const SEMANTIC_ARM_DEPTH = 60;

/** LEX-05 / FUSE-01. `ts_rank_cd`'s normalisation bitmask, 33 == 1|32: divide by
 *  1 + log(document length), then scale the result into (0, 1).
 *
 *  BITMASK 0 IS FORBIDDEN by `05-SEARCH-SPACE.md`. It applies no length normalisation
 *  at all, so a longer chunk collects more matching lexemes and outranks a shorter one
 *  mechanically — and this corpus has a measured hub-chunk problem an IDF-less lexical
 *  arm can make strictly worse. `#19` of MAP_Guidance_BG.pdf is a hub in BOTH arms
 *  (lexical ×5, vector ×7), so RRF compounds it rather than averaging it away.
 *
 *  33 over 34 is a measured noise tie: at N = 6 the two bitmasks are byte-identical on
 *  all 40 questions. Phase 3's `-small`/`-large` precedent — when differences are noise
 *  the simpler option wins — decided it. */
export const TS_RANK_NORMALIZATION = 33;

/**
 * FUSE-08 / D-12 — the cross-encoder reranker's model id, written BYTE-IDENTICALLY to the
 * string `05-SEARCH-SPACE.md` § 2 declares, vendor prefix included.
 *
 * The prefix is kept deliberately. It is the form the Vercel AI Gateway takes and the form
 * the declared space names, so this constant and the search space can be compared by eye.
 * `lib/rag/rerank/` strips the `cohere/` segment for the direct REST call — see AMENDMENT
 * A-1 (2026-09-03): the Gateway is unreachable for billing reasons, the MODEL is unchanged,
 * and the transport change is an amendment with its own date rather than a free move.
 *
 * THIS FILE NAMES A HOSTED VENDOR, so `tests/rag-boundary.test.mjs` allow-lists it by exact
 * path beside `lib/rag/rerank/`. Same treatment `RETRIEVAL_FUNCTION` already gets, and for
 * the same reason 05-10 recorded: the name has to be a value somewhere.
 */
export const RERANK_MODEL = 'cohere/rerank-v3.5';

/**
 * How many fused candidates are handed to the reranker. TWENTY, and the number is a
 * measurement rather than a default.
 *
 * 05-06 measured the two documents' ceiling SHAPES and they differ: `prilojenie-6` climbs
 * 0.600 -> 0.800 -> 0.900 across @5/@10/@20, while the НАП document is nearly flat to @10
 * (0.550 -> 0.600) and then jumps to 0.900. **A top-10 reranker recovers ONE question on
 * НАП; a top-20 one recovers SEVEN.** The search space names top 10 only as a fallback if
 * the latency criterion fails, and taking it costs most of the recoverable population on
 * the harder document — a trade to be made against a measured TTFT number, never for
 * tidiness.
 *
 * A search asking for fewer rows than this still retrieves this many when reranking is on,
 * and truncates AFTER the reordering. Reranking eight rows out of eight is a reordering, not
 * a recovery.
 */
export const RERANK_CANDIDATE_DEPTH = 20;

/** FUSE-07 / SCOPE-04. The ONE retrieval function. Each predecessor was DROPPED rather
 *  than replaced in place — by the 0003 migration, then again by the 0005 migration when
 *  the mandatory client scope was added — so exactly one retrieval function exists in
 *  `pg_proc` and a stale caller fails loudly instead of reaching an overload that takes
 *  no query terms and no client scope. Renaming rather than overloading is what makes
 *  that failure loud: PostgREST resolves RPC overloads by the JSON keys in the request
 *  body, so a surviving unscoped signature would be silently reachable from a stale
 *  browser bundle. Read by the config stamp, so every results file says which function
 *  produced its ranks. */
export const RETRIEVAL_FUNCTION = 'search_chunks_scoped' as const;

// ============================================================================
// Phase 4 — Chat, citations & the refusal gate
// (project rule: no call site may inline any of these values)
// ============================================================================

// --- Gate 2, the prompt-level abstention (D-02) -----------------------------
// The model is instructed to begin its reply with this EXACT string when the
// excerpts do not answer the question; the route handler watches the first text
// deltas for it, swaps in the refusal state and suppresses the citation chips.
// Chosen so it cannot collide with the citation-marker regex /\[(\d{1,2})\]/ —
// it contains no digits, so that pattern can never match any part of it.
// For Bulgarian this is not a backstop: 03-RESULTS.md §3 measured the answerable
// and unanswerable similarity populations as INVERTED, so the SQL floor (Gate 1)
// essentially never fires on a Bulgarian question and this marker is the ONLY net.
export const CHAT_ABSTENTION_MARKER = '[[NO_ANSWER_IN_DOCS]]';

// --- Conversation (D-19, CHAT-05) -------------------------------------------
// A COUNT, deliberately not a token budget. The generation model ships its own tokenizer,
// which produces roughly 1.0-1.35x the tokens of the `cl100k_base` encoder this repo
// already uses for chunking, so a token cap computed with js-tiktoken is not the cap it
// claims to be. D-19 calls this "a safety rail, not a design feature"; a count is the
// honest form of that. 20 messages is roughly 10 exchanges, comfortably inside the
// generation model's context window. The model's own identifier is deliberately NOT
// written here: this file is imported directly by client components, and the one place
// the model id may appear is the route handler that calls it — which is what
// tests/llm-boundary.test.mjs enforces.
export const CHAT_MAX_HISTORY_MESSAGES = 20;

// Omitted, the provider sends the model ceiling as the request's hard limit, which removes
// the only spend ceiling on this route. The reasoning-effort control is soft guidance; this
// is the strict one. 2000 is generous for a cited RAG answer, and at the lowest effort
// setting almost none of it is consumed by hidden reasoning tokens — which stops being true
// at any higher setting, where this one cap covers reasoning AND visible output together.
export const CHAT_MAX_OUTPUT_TOKENS = 2_000;

// --- Citation rendering (D-15, 04-UI-SPEC §8) --------------------------------
// A ~500-token Bulgarian chunk is roughly 1100 characters. 240 characters at
// 12px/1.5 in a 448px chip is about four lines, so three chips stay shorter than
// the answer they support — which is the stated reason this constant exists.
// Truncation happens in JavaScript, in the component, never with CSS line-clamp,
// and never on the server (the full chunk ships in the stream so the expansion
// needs no second request).
export const CITATION_SNIPPET_MAX_CHARS = 240;

// --- Chat transcript behaviour (04-UI-SPEC §12) ------------------------------
// The transcript pins to the bottom while streaming ONLY while the reader is
// already within this distance of the bottom. Yanking the viewport away from
// someone reading a citation is how streaming chat UIs become unusable.
export const CHAT_AUTOSCROLL_THRESHOLD_PX = 64;

// --- The empty state's example questions (04-UI-SPEC §3) ---------------------
// Evidence-driven, not decoration. Phase 3's strongest measured finding is that
// retrieval succeeds when the question's wording overlaps the document's and fails
// when it does not (0.5988-0.6341 for lexically-overlapping questions against a
// 0.3413 median for paraphrased ones — 03-RESULTS.md §8). The first question typed
// decides how the demo reads, so these demonstrate the lexical shape that works.
// The first string is verbatim the question that measured 0.6341, the best
// similarity recorded anywhere in the project.
// RECORDED HONESTLY: these are demo-corpus-specific for Milestone 1. Deriving them
// per corpus is a Milestone 2 job, and this constant is where that change lands.
export const CHAT_EXAMPLE_QUESTIONS: readonly string[] = [
  'Какъв е срокът на договора?',
  'Какви са условията за плащане?',
  'Какви са задълженията на изпълнителя?',
] as const;

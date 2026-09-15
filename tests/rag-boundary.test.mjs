import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The retrieval code boundary, asserted mechanically.
 *
 * `lib/rag/retrieve/index.ts` has declared in prose since Phase 3 that it is the only file
 * that reaches the retrieval function, and until this file existed NOTHING tested it.
 * `tests/llm-boundary.test.mjs` covers the generation and embedding vendor surfaces only.
 *
 * WHY THIS MATTERS MORE FROM PHASE 5 ONWARD. The lexical arm is a SECOND path to chunk
 * data, and the service role bypasses row-level security entirely — there is no database
 * backstop. A second path is a second place Phase 6's per-client filter can be forgotten,
 * and forgetting it there returns another company's document to a paying customer. The
 * cheapest defence available today is that both paths are countable, and this file counts
 * them.
 *
 * SIX SURFACES ARE TRACKED — the RPC call, the RPC name, the SUPERSEDED RPC name, the direct
 * chunks read, a hosted reranker, and (since 06-04) an OPTIONAL declaration of the retrieval
 * scope. The split between the first two is the load-bearing design decision in this file —
 * read the note above RPC_MENTION_PATTERN before changing it.
 *
 * SCOPE NOTE FOR FUTURE READERS — do not "fix" this. The three walked roots are lib/, app/
 * and components/. This file lives outside all three, so the patterns written below cannot
 * match the file that defines them. Widening the walk to cover the test directory would make
 * the suite fail on itself, exactly as the sibling boundary test warns.
 */

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const WALKED_ROOTS = ['lib', 'app', 'components'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx']);

/**
 * SURFACE 1 — the retrieval RPC CALL. This is the surface FUSE-05 exists for: "exactly one
 * call site". It matches the call syntax, never a mention, for the same reason the sibling
 * boundary test matches `openai.chat(` rather than the vendor's name in prose.
 *
 * BOTH function names are covered deliberately. The first is what production calls today;
 * the second is what plan 05-10 introduces. Covering both means this assertion is
 * non-vacuous now AND survives the rename without being edited under schedule pressure —
 * a boundary test that has to be touched to make a rename compile is a boundary test that
 * gets widened during the rename.
 */
const RPC_PATTERN = /\.rpc\(\s*['"`](?:match_chunks|search_chunks_hybrid|search_chunks_scoped)['"`]/;

/** The only directory from which the retrieval RPC may be called. */
const ALLOWED_RPC_PREFIXES = ['lib/rag/retrieve/'];

/**
 * SURFACE 2 — the retrieval RPC NAMED anywhere at all, in prose, in a generated type key,
 * or in a call.
 *
 * WHY THIS IS A SEPARATE SURFACE WITH A SEPARATE ALLOW-LIST. A single broad pattern over
 * both would be unusable: the name legitimately appears in the generated database types, in
 * the type aliases derived from them, and in eight explanatory comments across three
 * directories. Allow-listing the DIRECTORIES those live in would permit a real call from
 * `components/` and `lib/rag/process.ts`, which is the exact thing surface 1 forbids — the
 * broad pattern would have bought a longer allow-list and less enforcement. So the call is
 * allow-listed by PREFIX (new callers may land beside the existing one) and the mention is
 * allow-listed by EXACT PATH (a new file naming it is a decision somebody makes on purpose).
 *
 * This inventory is deliberately asymmetric: a path leaving it is fine and does not fail,
 * a path ENTERING it fails. Plan 05-11 drives this list toward empty once FUSE-07 drops the
 * superseded function; that direction is free, the other direction is reviewed.
 */
const RPC_MENTION_PATTERN = /match_chunks|search_chunks_hybrid|search_chunks_scoped/;

const ALLOWED_RPC_MENTION_PATHS = [
  'components/chat/Composer.tsx',
  'components/chat/RefusalCard.tsx',
  'components/search/SearchPanel.tsx',
  'lib/database.types.ts',
  'lib/rag/chat/types.ts',
  'lib/rag/process.ts',
  'lib/rag/retrieve/index.ts',
  'lib/rag/retrieve/types.ts',
  'lib/rag/store/chunks.ts',
  'lib/rag/store/client.ts',
  // ADDED IN 05-10, deliberately, which is what this list is for — the suite failed on
  // both and named them, and the failure is what forced the decision rather than an
  // afterthought. Neither is prose that could simply be reworded:
  //   lib/rag/config.ts      holds RETRIEVAL_FUNCTION, the single string the application,
  //                          the config stamp and the pg_proc lookup all read. The name
  //                          has to be a VALUE somewhere, and one place is the point.
  //   lib/rag/retrieve/rrf.ts is the TypeScript reference for the fusion the migration
  //                          computes; a reference implementation that does not say what
  //                          it mirrors is how the two silently diverge.
  'lib/rag/config.ts',
  'lib/rag/retrieve/rrf.ts',
];

/**
 * SURFACE 2b — the SUPERSEDED retrieval function, which must now appear in NO file at all.
 *
 * WHY THIS COULD NOT BE WRITTEN IN 05-08 AND CAN BE WRITTEN NOW. When this file was created
 * the superseded function was the one serving production, so every one of the ten inventoried
 * mentions described live behaviour and a zero-occurrence assertion would have been simply
 * false. Migration 0003 DROPPED it. `scripts/retrieval-verify.mjs` assertion 5 now proves it is
 * gone from `pg_proc`; this proves the same thing about the TypeScript sources, and the two
 * together are what make its return a deliberate act rather than an accident.
 *
 * WHY BOTH PROOFS ARE NEEDED. The database assertion catches a resurrected function that
 * nothing calls. This one catches the opposite and more dangerous case: a caller — or a
 * comment that rationalises one later — naming a function that no longer exists, which fails
 * at RUN TIME with PGRST202 on a customer request rather than at build time.
 *
 * THE SUCCESSOR NAME IS DELIBERATELY NOT REMOVED FROM `RPC_PATTERN` above. Covering both names
 * there is what keeps the anti-vacuity assertion on `lib/rag/retrieve/index.ts` meaningful:
 * narrowing that pattern to the surviving name would make a future rename silently disarm it,
 * which is the whole reason it was written to cover two names before either rename happened.
 */
const SUPERSEDED_RPC_PATTERN = /match_chunks|search_chunks_hybrid/;

/**
 * SURFACE 3 — a direct read of the chunks table through the query builder.
 *
 * Independent of surface 1 on purpose. `lib/rag/store/chunks.ts` exports
 * `listChunkHeadingPaths`, a second, NON-retrieval read that renders document titles and
 * quoted passages and sits outside the retrieval function entirely. It is the most easily
 * missed hole in Phase 6's scoping work. This assertion is what makes that a one-file change
 * rather than an audit.
 */
const CHUNKS_READ_PATTERN = /\.from\(\s*['"`]chunks['"`]\s*\)/;

/** The only directory from which the chunks table may be read directly. */
const ALLOWED_CHUNKS_PREFIXES = ['lib/rag/store/'];

/**
 * SURFACE 4 — a hosted cross-encoder reranker.
 *
 * THIS IS A DECISION, NOT A FORMALITY, and it is recorded here rather than left to drift.
 * The sibling boundary test's generation pattern matches an `@ai-sdk/` specifier, a
 * generation model id, or a chat call. A cross-encoder reranker is reached as a plain
 * function import with a bare model string and matches NONE of those three — so a reranker
 * landing inside `lib/rag/retrieve/` would leave that file's "the retrieval pipeline stays
 * free of the generation dependency" assertion passing while a hosted vendor call ran in the
 * middle of retrieval.
 *
 * The decision: RERANKING IS INFERENCE BUT IT IS NOT GENERATION. It gets its own directory,
 * `lib/rag/rerank/`, and its own allow-list here. The distinction is drawn where it is
 * because the generation boundary exists so retrieval stays runnable and diagnosable with no
 * inference in the loop — that is what makes a bad answer attributable, and it is the
 * property this project's retired Phase 3 premise cost it once already. A reranker is a
 * ranking component with a different failure mode from an answer generator, but it is still
 * a hosted vendor call and it must be VISIBLE at the boundary rather than invisible.
 *
 * WHAT ACTUALLY HAPPENED WHEN THE RERANKER SHIPPED (05-13), because the paragraph above made
 * a testable prediction and it was HALF wrong. Of the CODE, it was right: `lib/rag/rerank/`
 * imports no `@ai-sdk/` package, names no generation model and makes no chat call, so the
 * sibling test would indeed not have seen a reranker placed inside `lib/rag/retrieve/`.
 * But the sibling test DID fire on the new file — on its DOCBLOCK, which explained which
 * provider package it deliberately does not use and had to name it to do so. The prose was
 * reworded and the allow-list was NOT widened. Recorded because the near-miss is the useful
 * part: the two boundaries overlap on text, not only on imports.
 */
const RERANK_PATTERN = /\brerank\s*\(|['"`]cohere\/rerank|api\.cohere\.com|rerank-v3\.5/;

/**
 * WIDENED IN 05-13, when the reranker actually shipped as code, and widened rather than
 * translated. The original two alternatives assumed the Vercel AI Gateway: a bare `rerank(`
 * call and the Gateway's prefixed `cohere/rerank-…` model string. The reranker is reached by
 * a direct HTTPS POST instead (`05-SEARCH-SPACE.md` AMENDMENT A-1), so a pattern that only
 * knew the Gateway shape would have gone green over a live vendor call — the exact
 * "asserted the branch that shipped" failure A1 of `retrieval-verify.mjs` was rewritten to
 * avoid. Both new alternatives name the direct transport.
 *
 * NOTE WHAT IS DELIBERATELY *NOT* IN THE PATTERN: `rerankChunks(`. `lib/rag/retrieve/` is
 * SUPPOSED to call the rerank module — that is the architecture this boundary exists to
 * produce — and a pattern matching the local call would fail the containment assertion for
 * doing the right thing. The pattern targets the VENDOR REACH, not the local seam.
 */

/**
 * Where a hosted reranker is permitted to live.
 *
 * `lib/rag/config.ts` is allow-listed BY EXACT PATH, not as a directory prefix, and it earns
 * the exemption the same way `RETRIEVAL_FUNCTION` did in 05-10: the declared model id has to
 * be a value somewhere, and the search space's own string is what it must equal. The exact
 * path means the exemption cannot spread to a sibling.
 */
const ALLOWED_RERANK_PREFIXES = ['lib/rag/rerank/', 'lib/rag/config.ts'];

/** The file that MUST match, so the assertion below cannot pass over an empty set. */
const RERANK_ANTI_VACUITY_PATH = 'lib/rag/rerank/index.ts';

/**
 * SURFACE 6 — SCOPE-05. No source file under lib/, app/ or components/ may declare the
 * retrieval scope as an optional field.
 *
 * The requirement's whole content is that a call site which leaves the scope off fails to
 * compile. An optional declaration ANYWHERE silently deletes that guarantee — `tsc` stops
 * complaining, the runtime guard inside `searchChunks` is the only thing left, and nothing
 * else in this suite would notice. There is no allow-list and there must never be one: an
 * optional form of this field has no legitimate use, which is exactly what distinguishes
 * it from the RPC NAME on surface 2.
 *
 * WHAT IT DELIBERATELY DOES NOT MATCH. `clientScope?.kind` and similar optional-chaining
 * reads are not declarations and are fine; the pattern requires the `?` to be immediately
 * followed by a `:`, which only a type annotation produces.
 */
const SCOPE_OPTIONAL_PATTERN = /clientId\?:|clientScope\?:/;

/**
 * ANTI-VACUITY for surface 6, following SURFACE 4's `RERANK_ANTI_VACUITY_PATH` model but
 * built differently out of necessity: surface 6 asserts ZERO occurrences, so there is no
 * file that may match and therefore no path to point at. A known-bad STRING is the
 * equivalent — it proves the regex matches what it claims to before the emptiness of the
 * real walk is believed, so a typo in the pattern cannot make this surface pass by
 * matching nothing anywhere.
 */
const SCOPE_OPTIONAL_FIXTURES = ['  clientId?: string;', '  clientScope?: ClientScope;'];
const SCOPE_REQUIRED_FIXTURES = [
  '  clientScope: ClientScope;',
  '  clientId: string;',
  'const id = scope?.clientId;',
];

function collectSourceFiles(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectSourceFiles(full, out);
    else if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) out.push(full);
  }
  return out;
}

function walkedFiles() {
  const files = [];
  for (const root of WALKED_ROOTS) {
    const abs = path.join(REPO_ROOT, root);
    if (fs.existsSync(abs)) collectSourceFiles(abs, files);
  }
  return files;
}

function referencingPaths(pattern) {
  return walkedFiles()
    .filter((f) => pattern.test(fs.readFileSync(f, 'utf8')))
    .map((f) => path.relative(REPO_ROOT, f).split(path.sep).join('/'))
    .sort();
}

const RPC_MATCHES = referencingPaths(RPC_PATTERN);
const RPC_MENTIONS = referencingPaths(RPC_MENTION_PATTERN);
const SUPERSEDED_MENTIONS = referencingPaths(SUPERSEDED_RPC_PATTERN);
const CHUNKS_MATCHES = referencingPaths(CHUNKS_READ_PATTERN);
const RERANK_MATCHES = referencingPaths(RERANK_PATTERN);
const SCOPE_OPTIONAL_MATCHES = referencingPaths(SCOPE_OPTIONAL_PATTERN);

test('the walk actually reads source files (the assertions below are not vacuous)', () => {
  const scanned = walkedFiles();
  assert.ok(
    scanned.length > 50,
    `expected the three walked roots to hold a real codebase, found ${scanned.length} files. ` +
      'Every assertion in this file can pass over an empty set, so this one goes first. ' +
      'Do not delete this assertion.',
  );
});

test('the retrieval RPC is called only from lib/rag/retrieve/', () => {
  const offenders = RPC_MATCHES.filter(
    (file) => !ALLOWED_RPC_PREFIXES.some((prefix) => file.startsWith(prefix)),
  );
  assert.deepEqual(
    offenders,
    [],
    `these files call the retrieval RPC from outside the allow-list ` +
      `[${ALLOWED_RPC_PREFIXES.join(', ')}]: ${offenders.join(', ')}. The service role bypasses ` +
      'row-level security, so a second call site is a second place the tenant filter — and, from ' +
      'Phase 6, the per-client filter — can be forgotten, with no database backstop. Funnel the ' +
      'call through lib/rag/retrieve/ — do not delete this assertion and do not widen the ' +
      'allow-list to make a new caller compile.',
  );
});

test('lib/rag/retrieve/index.ts IS in the RPC call set (the RPC half is not vacuous)', () => {
  assert.ok(
    RPC_MATCHES.includes('lib/rag/retrieve/index.ts'),
    'the retrieval module no longer calls the retrieval RPC by name — the assertion above would ' +
      'then pass over an empty set and prove nothing, which is precisely what a rename done in ' +
      'a hurry looks like. Found: ' +
      (RPC_MATCHES.join(', ') || '(nothing)') +
      '. Both the current and the successor function name are covered by the pattern, so a ' +
      'legitimate rename keeps this green. Do not delete this assertion.',
  );
});

test('no NEW file names the retrieval RPC outside the committed inventory', () => {
  const newcomers = RPC_MENTIONS.filter((file) => !ALLOWED_RPC_MENTION_PATHS.includes(file));
  assert.deepEqual(
    newcomers,
    [],
    `these files name the retrieval RPC and are not in the committed inventory: ` +
      `${newcomers.join(', ')}. Naming it is not itself a violation — the generated types and ` +
      'several explanatory comments do it by right. Landing a NEW one without saying so is the ' +
      'violation, because prose that names the function is how a second call site gets ' +
      'rationalised later. Add the path above deliberately, or move the reference.',
  );

  // The inventory cannot be vacuous either: every caller necessarily names what it calls.
  assert.ok(RPC_MENTIONS.length > 0, 'nothing names the retrieval RPC — see the assertion above');
  for (const caller of RPC_MATCHES) {
    assert.ok(
      RPC_MENTIONS.includes(caller),
      `${caller} calls the retrieval RPC but does not appear in the mention set — the two ` +
        'patterns have drifted out of agreement and the inventory is no longer a superset.',
    );
  }
});

test('the superseded retrieval function is named in ZERO files under lib/, app/ and components/', () => {
  assert.deepEqual(
    SUPERSEDED_MENTIONS,
    [],
    `these files still name the retrieval function that migration 0003 DROPPED: ` +
      `${SUPERSEDED_MENTIONS.join(', ')}. It no longer exists in the database — ` +
      'scripts/retrieval-verify.mjs assertion 5 proves that against pg_proc — so a call reaching ' +
      'it fails at RUN TIME with PGRST202 on a customer request, and a comment naming it is how a ' +
      'caller gets rationalised back into existence. Point the reference at the surviving ' +
      'function, or delete it. Do not add an allow-list to this assertion: the inventory above ' +
      'exists for names that may legitimately appear, and this one may not appear at all.',
  );

  // ANTI-VACUITY. A pattern that matched nothing would pass this test for the wrong reason, and
  // so would a walk that never reached lib/rag/. The surviving function IS named by real files,
  // so requiring at least one of them proves the walk and the matcher both work before the
  // emptiness above is believed.
  assert.ok(
    RPC_MENTIONS.length > 0,
    'no file names the surviving retrieval function either, so the zero-occurrence assertion ' +
      'above passed over a walk that found nothing and proves nothing. Do not delete this check.',
  );
});

test('the chunks table is read directly only from lib/rag/store/', () => {
  const offenders = CHUNKS_MATCHES.filter(
    (file) => !ALLOWED_CHUNKS_PREFIXES.some((prefix) => file.startsWith(prefix)),
  );
  assert.deepEqual(
    offenders,
    [],
    `these files read the chunks table directly from outside the allow-list ` +
      `[${ALLOWED_CHUNKS_PREFIXES.join(', ')}]: ${offenders.join(', ')}. This is tracked ` +
      'independently of the RPC surface: a file may sit inside the retrieval allow-list and ' +
      'still violate this rule, which is the point of counting two surfaces rather than one. ' +
      'Every read must go through a helper that takes tenantId as a required argument, so the ' +
      'filter cannot be forgotten at a call site. Do not delete this assertion.',
  );
});

test('lib/rag/store/chunks.ts IS in the chunks read set (the chunks half is not vacuous)', () => {
  assert.ok(
    CHUNKS_MATCHES.includes('lib/rag/store/chunks.ts'),
    'the chunk store no longer reads its own table through the query builder — the assertion ' +
      'above would then pass over an empty set. Found: ' +
      (CHUNKS_MATCHES.join(', ') || '(nothing)') +
      '. Do not delete this assertion.',
  );
});

test('the hosted reranker is reached ONLY from lib/rag/rerank/ (and named in config)', () => {
  const strays = RERANK_MATCHES.filter(
    (p) => !ALLOWED_RERANK_PREFIXES.some((allowed) => p === allowed || p.startsWith(allowed)),
  );
  assert.deepEqual(
    strays,
    [],
    `these files reach a hosted reranker from outside the allow-list: ${strays.join(', ')}. ` +
      `Reranking is inference and belongs in [${ALLOWED_RERANK_PREFIXES.join(', ')}], not inline ` +
      'in the retrieval pipeline, where the sibling generation boundary cannot see it. ' +
      '`lib/rag/retrieve/` may CALL `rerankChunks` — that is the seam — but it may not carry a ' +
      'vendor endpoint, a vendor model string or a vendor call of its own.',
  );
});

test('lib/rag/rerank/index.ts IS in the reranker set (the reranker half is not vacuous)', () => {
  // 05-13 FLIPPED THIS. It was `assert.deepEqual(RERANK_MATCHES, [])` — correct while no
  // reranker existed, and silently satisfied by deleting the module. Now that one has
  // shipped, an empty set means the vendor call moved somewhere this pattern no longer sees,
  // which is indistinguishable from a clean boundary and is the failure the containment
  // assertion above cannot catch on its own.
  assert.ok(
    RERANK_MATCHES.includes(RERANK_ANTI_VACUITY_PATH),
    `${RERANK_ANTI_VACUITY_PATH} no longer matches RERANK_PATTERN, so the containment ` +
      'assertion above is now passing over an empty or shrunken set. Either the reranker was ' +
      'removed — in which case delete this test AND record why in the phase log — or its ' +
      'transport changed and the pattern must be WIDENED to see the new one. Found: ' +
      (RERANK_MATCHES.join(', ') || '(nothing)') +
      '. Do not delete this assertion to make a run green.',
  );
});

test('the retrieval scope is declared optional in ZERO files under lib/, app/ and components/', () => {
  assert.deepEqual(
    SCOPE_OPTIONAL_MATCHES,
    [],
    `these files declare the retrieval scope as an OPTIONAL field: ` +
      `${SCOPE_OPTIONAL_MATCHES.join(', ')}. SCOPE-05's entire content is that a call site ` +
      'leaving the scope off fails to compile, and one optional declaration deletes that for ' +
      'every call site downstream of it — silently, because nothing about a search with no ' +
      'scope looks different until another client\'s document appears in an answer. Make the ' +
      'field required and construct the union at the call site. Do not add an allow-list: ' +
      'unlike the RPC name on surface 2, an optional form of this field has no legitimate use.',
  );

  // ANTI-VACUITY. A zero-occurrence assertion passes just as happily over a regex that
  // matches nothing at all, which is what a typo in the pattern produces. SURFACE 4 solves
  // this by naming a file that MUST match; this surface has no such file by construction,
  // so the pattern is exercised against known-bad and known-good strings instead.
  for (const bad of SCOPE_OPTIONAL_FIXTURES) {
    assert.ok(
      SCOPE_OPTIONAL_PATTERN.test(bad),
      `SCOPE_OPTIONAL_PATTERN no longer matches ${JSON.stringify(bad)}, so the assertion ` +
        'above is passing over a pattern that sees nothing. Fix the pattern, never the fixture.',
    );
  }
  for (const good of SCOPE_REQUIRED_FIXTURES) {
    assert.ok(
      !SCOPE_OPTIONAL_PATTERN.test(good),
      `SCOPE_OPTIONAL_PATTERN matches ${JSON.stringify(good)}, which is a REQUIRED ` +
        'declaration or an optional-chaining read, not an optional declaration. A pattern ' +
        'this broad would fail the suite for doing the right thing.',
    );
  }
});

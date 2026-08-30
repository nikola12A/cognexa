#!/usr/bin/env node
/**
 * eval:freeze — writes the committed query-vector cache ONCE, and owns the key
 * formula that the evaluation runner reads it back with.
 *
 *   npm run eval:freeze -- eval/fixtures/eval-bg-prilojenie6.json eval/fixtures/eval-bg-niche.json
 *   npm run eval:freeze -- <fixture...> [--out eval/cache/query-embeddings.json] [--force]
 *
 * HARN-02. `searchChunks` otherwise turns every question into a fresh embeddings
 * request, so two runs of one fixture are two measurements rather than one repeated.
 * With a committed cache the question side of the pipeline is a constant, and the
 * only thing left that can move a rank is the retrieval code under test.
 *
 * THE KEY IS THE NORMALISED QUESTION, not the raw one: `embedQuery` runs
 * `normalizeExtractedText` before it embeds anything (D-07 / Pitfall 15), so hashing
 * the raw spelling would write an entry that the same question, retyped with a curly
 * quote, could never find.
 *
 * Three rules keep the file trustworthy:
 *   - Floats are written at full precision. Rounding a vector changes the ranking it
 *     produces, which is the one thing this file exists to hold still.
 *   - Each vector is serialised on ONE line, so 40 entries are ~50 readable lines
 *     instead of ~61 000 and a diff to this file is legible.
 *   - An existing entry is never silently rewritten with a different vector. Re-freezing
 *     without noticing is how a frozen cache stops being frozen.
 *
 * Forcing the process down is banned here for the same reason it is banned in
 * eval-retrieval.mjs: on Node 24 / Windows it aborts libuv while a Supabase or OpenAI
 * keep-alive socket is closing and the shell then sees 127 instead of the code we asked
 * for. Errors are thrown; the runner at the bottom sets `process.exitCode`.
 *
 * `--import ./tests/ts-resolve.mjs` is REQUIRED (the npm script supplies it): the key
 * formula imports the real normaliser and the real config, so it cannot drift from what
 * the product embeds.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EMBEDDING_DIMS, EMBEDDING_MODEL } from '../lib/rag/config.ts';
import { normalizeExtractedText } from '../lib/rag/text/normalize.ts';

export const DEFAULT_CACHE_PATH = 'eval/cache/query-embeddings.json';
export const CACHE_VERSION = 1;
const CACHE_NOTE =
  'Written by `npm run eval:freeze`. Never hand-edited. A missing key is a hard failure, never a silent live embed.';

/** The cache file itself is unusable — wrong shape, wrong model, wrong dimensions. */
export class FrozenCacheError extends Error {}
/** The cache is fine and a question is not in it. Distinct on purpose: this one names ids. */
export class FrozenCacheMissError extends Error {}

/**
 * The one key formula. Read by the writer below AND by eval-retrieval.mjs, so the
 * two cannot disagree about what a question is called.
 */
export function frozenKey(question) {
  const normalised = normalizeExtractedText(String(question));
  const hash = createHash('sha256').update(normalised).digest('hex');
  return `${hash}|${EMBEDDING_MODEL}|${EMBEDDING_DIMS}`;
}

/**
 * Reads the committed cache and returns `Map<key, number[]>`.
 *
 * Every refusal here is deliberate. Returning an empty Map for a missing file, or
 * quietly accepting entries written by another model, would report itself downstream
 * as "20/20 keys missing" or — far worse — as a run whose numbers came from vectors
 * no current code could reproduce.
 */
export function loadFrozenVectors(cachePath) {
  const absolute = resolvePath(process.cwd(), cachePath);
  let raw;
  try {
    raw = readFileSync(absolute, 'utf8');
  } catch (err) {
    throw new FrozenCacheError(
      `could not read the frozen query cache at ${absolute} — run \`npm run eval:freeze\` first (${err?.message ?? err})`,
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new FrozenCacheError(`${absolute} is not valid JSON: ${err?.message ?? err}`);
  }

  if (parsed?.version !== CACHE_VERSION) {
    throw new FrozenCacheError(
      `${absolute} declares version ${JSON.stringify(parsed?.version)}, expected ${CACHE_VERSION}`,
    );
  }
  if (parsed.model !== EMBEDDING_MODEL) {
    throw new FrozenCacheError(
      `${absolute} was written for model "${parsed.model}" but the running config is "${EMBEDDING_MODEL}". ` +
        'Vectors from two models are not comparable; re-freeze rather than mix them.',
    );
  }
  if (parsed.dims !== EMBEDDING_DIMS) {
    throw new FrozenCacheError(
      `${absolute} was written at ${parsed.dims} dimensions but the running config is ${EMBEDDING_DIMS}`,
    );
  }
  if (!parsed.entries || typeof parsed.entries !== 'object') {
    throw new FrozenCacheError(`${absolute} has no "entries" object`);
  }

  const out = new Map();
  for (const [key, entry] of Object.entries(parsed.entries)) {
    const vector = entry?.vector;
    if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMS) {
      throw new FrozenCacheError(
        `${absolute}: entry ${key} carries ${Array.isArray(vector) ? vector.length : 'no'} values, expected ${EMBEDDING_DIMS}`,
      );
    }
    if (vector.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
      throw new FrozenCacheError(`${absolute}: entry ${key} contains a non-finite value`);
    }
    out.set(key, vector);
  }
  return out;
}

/**
 * Resolves every pair against the cache BEFORE the run starts, returning
 * `Map<pair.id, number[]>`.
 *
 * All-or-nothing on purpose. Resolving lazily inside the loop would let a run get
 * fifteen questions in and then stop, having already spent time and produced a
 * partial record set that looks like a measurement.
 */
export function resolveFrozenPairs(cache, pairs) {
  const resolved = new Map();
  const missing = [];
  for (const pair of pairs) {
    const key = frozenKey(pair.question);
    const vector = cache.get(key);
    if (!vector) {
      missing.push(`${pair.id} (${key.slice(0, 12)}…)`);
      continue;
    }
    resolved.set(pair.id, vector);
  }
  if (missing.length > 0) {
    throw new FrozenCacheMissError(
      `${missing.length} of ${pairs.length} questions are not in the frozen cache: ${missing.join(', ')}. ` +
        'Re-run `npm run eval:freeze` for this fixture. The run stops here rather than embedding them live, ' +
        'because a partly-frozen run reports itself as frozen.',
    );
  }
  return resolved;
}

/**
 * Serialises the cache with one line per vector.
 *
 * Built by hand rather than with a pretty-printer: `JSON.stringify(obj, null, 2)`
 * puts every one of the 61 440 floats on its own line, and the result is a file
 * nobody can read and git cannot diff usefully. `JSON.stringify` on the ARRAY keeps
 * full float precision, so this is a formatting choice and not a lossy one.
 */
export function serialiseCache(entries) {
  const keys = Object.keys(entries).sort();
  const body = keys
    .map((key) => {
      const { question, vector } = entries[key];
      return `    ${JSON.stringify(key)}: { "question": ${JSON.stringify(question)}, "vector": ${JSON.stringify(vector)} }`;
    })
    .join(',\n');
  return [
    '{',
    `  "version": ${CACHE_VERSION},`,
    `  "model": ${JSON.stringify(EMBEDDING_MODEL)},`,
    `  "dims": ${EMBEDDING_DIMS},`,
    `  "note": ${JSON.stringify(CACHE_NOTE)},`,
    '  "entries": {',
    body,
    '  }',
    '}',
    '',
  ].join('\n');
}

// ---------------------------------------------------------------- the writer
// Everything below runs only when this file is the entry point. The two loaders
// above are imported by the runner and by the unit tests, which must not need a
// credential, a network or an .env.local.

function loadEnvLocal() {
  let raw;
  try {
    raw = readFileSync(new URL('../.env.local', import.meta.url), 'utf8');
  } catch {
    return;
  }
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    if (process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
    }
  }
}

function readExistingEntries(absolute) {
  try {
    const parsed = JSON.parse(readFileSync(absolute, 'utf8'));
    if (parsed?.entries && typeof parsed.entries === 'object') return parsed.entries;
  } catch {
    // No file yet, or an unreadable one. Either way the writer starts from nothing;
    // the reader above is the strict one.
  }
  return {};
}

const sameVector = (a, b) =>
  Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);

async function main() {
  loadEnvLocal();
  const argv = process.argv.slice(2);
  const force = argv.includes('--force');
  const outIndex = argv.indexOf('--out');
  const outPath = outIndex >= 0 ? argv[outIndex + 1] : DEFAULT_CACHE_PATH;
  const fixtures = argv.filter(
    (a, i) => !a.startsWith('--') && argv[i - 1] !== '--out',
  );

  if (fixtures.length === 0) {
    throw new Error(
      'no fixture given.\n        usage: npm run eval:freeze -- <fixture.json> [<fixture.json>...] [--out <cache.json>] [--force]',
    );
  }
  if (!process.env.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is not set (checked the environment and .env.local)');
  }

  // Imported here, not at the top: the loaders above are read by unit tests that
  // have no credential, and this module resolves its OpenAI client from the env.
  const { embedTexts } = await import('../lib/rag/embed/index.ts');

  console.log('\neval:freeze');
  console.log(`  model      ${EMBEDDING_MODEL} @ ${EMBEDDING_DIMS} dims`);
  console.log(`  out        ${outPath}`);

  /** @type {{ key: string, question: string, from: string }[]} */
  const wanted = [];
  const seen = new Set();
  for (const fixturePath of fixtures) {
    const absolute = resolvePath(process.cwd(), fixturePath);
    const fixture = JSON.parse(readFileSync(absolute, 'utf8'));
    const pairs = Array.isArray(fixture.pairs) ? fixture.pairs : [];
    if (pairs.length === 0) throw new Error(`${fixturePath} has no pairs`);
    for (const pair of pairs) {
      const key = frozenKey(pair.question);
      if (seen.has(key)) continue;
      seen.add(key);
      wanted.push({ key, question: pair.question, from: `${fixturePath}#${pair.id}` });
    }
    console.log(`  fixture    ${fixturePath} (${pairs.length} pairs)`);
  }

  const absoluteOut = resolvePath(process.cwd(), outPath);
  const entries = readExistingEntries(absoluteOut);
  const fresh = wanted.filter((w) => !entries[w.key]);
  const already = wanted.length - fresh.length;
  console.log(`  questions  ${wanted.length} distinct, ${already} already cached, ${fresh.length} to embed\n`);

  const toEmbed = force ? wanted : fresh;
  if (toEmbed.length > 0) {
    // The normalised text is what goes to OpenAI, exactly as embedQuery sends it —
    // otherwise the cached vector would not be the vector the live path produces.
    const vectors = await embedTexts(toEmbed.map((w) => normalizeExtractedText(w.question)));
    const conflicts = [];
    for (const [i, item] of toEmbed.entries()) {
      const vector = vectors[i];
      if (vector.length !== EMBEDDING_DIMS) {
        throw new Error(`${item.from}: the API returned ${vector.length} values, expected ${EMBEDDING_DIMS}`);
      }
      const existing = entries[item.key]?.vector;
      if (existing && !sameVector(existing, vector)) {
        conflicts.push(item);
        if (!force) continue;
      }
      entries[item.key] = { question: item.question, vector };
    }
    if (conflicts.length > 0 && !force) {
      throw new Error(
        `${conflicts.length} cached vector(s) differ from what the API returns now, and the file was NOT ` +
          `rewritten:\n        ${conflicts.map((c) => `${c.from} -> ${c.key}`).join('\n        ')}\n` +
          '        Re-freezing silently is how a "frozen" cache stops being frozen. Pass --force if the ' +
          'change is intended, and record the re-baseline.',
      );
    }
    if (conflicts.length > 0) {
      console.log(`  --force: ${conflicts.length} entry(ies) rewritten with a new vector\n`);
    }
  }

  mkdirSync(dirname(absoluteOut), { recursive: true });
  writeFileSync(absoluteOut, serialiseCache(entries), 'utf8');

  const total = Object.keys(entries).length;
  console.log(`  wrote ${outPath} — ${total} entries, ${EMBEDDING_DIMS} dims each\n`);
}

const isEntryPoint =
  process.argv[1] && resolvePath(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  main().catch((err) => {
    console.error('\n  FAIL  eval:freeze');
    console.error(`        ${err?.message ?? err}`);
    if (err?.cause) console.error('        cause:', err.cause);
    console.error('');
    process.exitCode = 1;
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The generation / embedding code boundary, asserted mechanically.
 *
 * WHY THIS FILE WAS RE-SPECIFIED ON 2026-08-22 — READ BEFORE SIMPLIFYING IT.
 * Until that date generation and embeddings ran on two different vendors, so a single
 * import-specifier pattern could stand in for "the generation dependency". They now run on
 * ONE vendor and ONE credential. A test that merely swapped the vendor string would become
 * either vacuous (the string is legitimately everywhere) or falsely failing (lib/rag/embed/
 * imports it by right). So this file now tracks TWO patterns that share a vendor and must
 * never share a directory.
 *
 * The crossing assertion is the new tooth, and it could not have existed before: with two
 * vendors the separation was accidental, held up by the billing account rather than by
 * design. With one vendor it has to be stated. /api/search stays the project's only clean
 * instrument for telling a retrieval failure apart from a generation failure, and that is
 * what these assertions protect.
 *
 * An allow-list of prefixes rather than "the token appears nowhere outside X" is
 * deliberate: it stays true as new files land inside those directories, so nobody ever
 * has to weaken it to make a legitimate addition compile.
 *
 * SCOPE NOTE FOR FUTURE READERS — do not "fix" this. The three walked roots are lib/,
 * app/ and components/. This file lives under tests/, which is NOT one of them, so the
 * patterns written below cannot match the file that defines them. Widening the walk to
 * include tests/ would make the suite fail on itself.
 */

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const WALKED_ROOTS = ['lib', 'app', 'components'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx']);

/** Import specifiers and model ids for the GENERATION dependency — never prose. */
const GENERATION_PATTERN = /@ai-sdk\/|\bgpt-5|openai\.chat\(/;

/** The import specifier for the EMBEDDING dependency — the official vendor SDK, by name. */
const EMBEDDING_PATTERN = /from ['"]openai['"]/;

/** The only directories from which the generation dependency may be reached. */
/**
 * WIDENED 2026-11-25, explicitly: the warehouse module reads supplier invoices with
 * the same model (photo / PDF → structured data). It is a separate feature with its
 * own two directories — the model call (lib/warehouse/extract/) and its route
 * (app/api/warehouse/) — and it touches nothing under lib/rag/, so every retrieval-
 * pipeline assertion below still holds unchanged. lib/ai/ stays reserved.
 */
const ALLOWED_GENERATION_PREFIXES = [
  'app/api/chat/',
  'lib/rag/chat/',
  'components/chat/',
  'lib/warehouse/extract/',
  'app/api/warehouse/',
];

/** The only directory from which the embedding SDK may be reached. */
const ALLOWED_EMBEDDING_PREFIXES = ['lib/rag/embed/'];

/** Retrieval-pipeline directories that must stay generation-free forever. */
const RETRIEVAL_PIPELINE_PREFIXES = [
  'lib/rag/retrieve/',
  'lib/rag/embed/',
  'lib/rag/extract/',
  'lib/rag/chunk/',
  'lib/rag/store/',
];

function collectSourceFiles(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectSourceFiles(full, out);
    else if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) out.push(full);
  }
  return out;
}

function referencingPaths(pattern) {
  const files = [];
  for (const root of WALKED_ROOTS) {
    const abs = path.join(REPO_ROOT, root);
    if (fs.existsSync(abs)) collectSourceFiles(abs, files);
  }
  return files
    .filter((f) => pattern.test(fs.readFileSync(f, 'utf8')))
    .map((f) => path.relative(REPO_ROOT, f).split(path.sep).join('/'))
    .sort();
}

const GENERATION_MATCHES = referencingPaths(GENERATION_PATTERN);
const EMBEDDING_MATCHES = referencingPaths(EMBEDDING_PATTERN);

test('the walk actually reads source files (the assertions below are not vacuous)', () => {
  const scanned = [];
  for (const root of WALKED_ROOTS) collectSourceFiles(path.join(REPO_ROOT, root), scanned);
  assert.ok(
    scanned.length > 50,
    `expected the three walked roots to hold a real codebase, found ${scanned.length} files`,
  );
});

test('the generation dependency is reachable only from the allowed directories', () => {
  for (const file of GENERATION_MATCHES) {
    assert.ok(
      ALLOWED_GENERATION_PREFIXES.some((prefix) => file.startsWith(prefix)),
      `${file} references the generation dependency but is outside the allow-list ` +
        `[${ALLOWED_GENERATION_PREFIXES.join(', ')}]. Move the call, or make the case for ` +
        `widening the allow-list explicitly — do not delete this assertion.`,
    );
  }
});

test('app/api/chat/route.ts IS in the generation matching set (the boundary is not passing vacuously)', () => {
  assert.ok(
    GENERATION_MATCHES.includes('app/api/chat/route.ts'),
    'the chat route no longer references the generation dependency — a boundary test that ' +
      'passes because the feature was deleted is worthless. Found: ' +
      (GENERATION_MATCHES.join(', ') || '(nothing)') +
      '. Do not delete this assertion.',
  );
});

test('app/api/search/route.ts stays free of the generation dependency', () => {
  assert.equal(
    GENERATION_MATCHES.includes('app/api/search/route.ts'),
    false,
    "/api/search is the project's only clean instrument for telling a retrieval failure " +
      'apart from a generation failure. The moment it can generate, that instrument is gone. ' +
      'Do not delete this assertion.',
  );
});

test('the retrieval pipeline stays free of the generation dependency', () => {
  const offenders = GENERATION_MATCHES.filter((file) =>
    RETRIEVAL_PIPELINE_PREFIXES.some((prefix) => file.startsWith(prefix)),
  );
  assert.deepEqual(
    offenders,
    [],
    `retrieval-pipeline files reference the generation dependency: ${offenders.join(', ')}. ` +
      'Retrieval must stay runnable and diagnosable with no generation in the loop — that is ' +
      'what makes a bad answer attributable. Do not delete this assertion.',
  );
});

test('the embedding SDK is reachable only from lib/rag/embed/', () => {
  for (const file of EMBEDDING_MATCHES) {
    assert.ok(
      ALLOWED_EMBEDDING_PREFIXES.some((prefix) => file.startsWith(prefix)),
      `${file} imports the embedding SDK but is outside the allow-list ` +
        `[${ALLOWED_EMBEDDING_PREFIXES.join(', ')}]. Since 2026-08-22 one vendor serves both ` +
        'jobs, so this separation is no longer enforced by the billing account — it is ' +
        'enforced here or nowhere. Funnel the call through lib/rag/embed/ — do not delete ' +
        'this assertion.',
    );
  }
});

test('lib/rag/embed/client.ts IS in the embedding matching set (the embedding half is not vacuous)', () => {
  assert.ok(
    EMBEDDING_MATCHES.includes('lib/rag/embed/client.ts'),
    'the embedding client no longer imports the vendor SDK by name — the assertion above ' +
      'would then pass over an empty set and prove nothing. Found: ' +
      (EMBEDDING_MATCHES.join(', ') || '(nothing)') +
      '. Do not delete this assertion.',
  );
});

test('no single file holds BOTH the generation and the embedding surface', () => {
  const both = GENERATION_MATCHES.filter((file) => EMBEDDING_MATCHES.includes(file));
  assert.deepEqual(
    both,
    [],
    `these files hold both the generation and the embedding surface: ${both.join(', ')}. ` +
      'One file holding both is how a generation change silently alters embeddings, and ' +
      'vice versa: the two share a vendor and a credential, so nothing outside this ' +
      'assertion keeps them apart. Split the file — do not delete this assertion.',
  );
});

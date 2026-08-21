import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The Phase 3 / Phase 4 code boundary, asserted mechanically.
 *
 * This REPLACES the Phase 3 assertion that the generation provider appeared nowhere
 * under lib/, app/ or components/. That assertion is dead by design: Phase 4 is the
 * phase that legitimately introduces the provider, so an absence check can only be
 * satisfied by deleting the feature. What survives is the useful half — the provider
 * must be reachable from a SMALL, NAMED set of directories and from nowhere else.
 *
 * An allow-list of prefixes rather than "the token appears nowhere outside X" is
 * deliberate: it stays true as new files land inside those three directories, so
 * nobody ever has to weaken it to make a legitimate addition compile.
 *
 * SCOPE NOTE FOR FUTURE READERS — do not "fix" this. The three walked roots are lib/,
 * app/ and components/. This file lives under tests/, which is NOT one of them, so the
 * pattern written below cannot match the file that defines it. Widening the walk to
 * include tests/ would make the suite fail on itself.
 */

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const WALKED_ROOTS = ['lib', 'app', 'components'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx']);

/** Import specifiers and model ids for the generation provider — never prose. */
const PROVIDER_PATTERN = /@ai-sdk|claude-sonnet|from ['"]anthropic|\banthropic\(/;

/** The only directories from which the generation provider may be reached. */
const ALLOWED_PREFIXES = ['app/api/chat/', 'lib/rag/chat/', 'components/chat/'];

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

function providerReferencingPaths() {
  const files = [];
  for (const root of WALKED_ROOTS) {
    const abs = path.join(REPO_ROOT, root);
    if (fs.existsSync(abs)) collectSourceFiles(abs, files);
  }
  return files
    .filter((f) => PROVIDER_PATTERN.test(fs.readFileSync(f, 'utf8')))
    .map((f) => path.relative(REPO_ROOT, f).split(path.sep).join('/'))
    .sort();
}

const MATCHES = providerReferencingPaths();

test('the walk actually reads source files (the assertions below are not vacuous)', () => {
  const scanned = [];
  for (const root of WALKED_ROOTS) collectSourceFiles(path.join(REPO_ROOT, root), scanned);
  assert.ok(
    scanned.length > 50,
    `expected the three walked roots to hold a real codebase, found ${scanned.length} files`,
  );
});

test('the generation provider is reachable only from the three chat directories', () => {
  for (const file of MATCHES) {
    assert.ok(
      ALLOWED_PREFIXES.some((prefix) => file.startsWith(prefix)),
      `${file} references the generation provider but is outside the allow-list ` +
        `[${ALLOWED_PREFIXES.join(', ')}]. Move the call, or make the case for widening ` +
        `the allow-list explicitly — do not delete this assertion.`,
    );
  }
});

test('app/api/chat/route.ts IS in the matching set (the boundary is not passing vacuously)', () => {
  assert.ok(
    MATCHES.includes('app/api/chat/route.ts'),
    'the chat route no longer references the generation provider — a boundary test that ' +
      'passes because the feature was deleted is worthless. Found: ' +
      (MATCHES.join(', ') || '(nothing)'),
  );
});

test('app/api/search/route.ts stays free of the generation provider', () => {
  assert.equal(
    MATCHES.includes('app/api/search/route.ts'),
    false,
    '/api/search is the project\'s only clean instrument for telling a retrieval failure ' +
      'apart from a generation failure. The moment it can generate, that instrument is gone.',
  );
});

test('the retrieval pipeline stays free of the generation provider', () => {
  const offenders = MATCHES.filter((file) =>
    RETRIEVAL_PIPELINE_PREFIXES.some((prefix) => file.startsWith(prefix)),
  );
  assert.deepEqual(
    offenders,
    [],
    `retrieval-pipeline files reference the generation provider: ${offenders.join(', ')}`,
  );
});

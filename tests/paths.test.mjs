/**
 * Unit tests for lib/rag/store/paths.ts — the pure half of the upload path.
 *
 * Run via `npm test`, which loads ./tests/ts-resolve.mjs so the extensionless
 * `../config` import inside paths.ts resolves the way the bundler resolves it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  slugifyFilename,
  buildStoragePath,
  validateUploadRequest,
} from '../lib/rag/store/paths.ts';
import { MAX_UPLOAD_BYTES, ALLOWED_TYPE_LABEL } from '../lib/rag/config.ts';

const PDF = 'application/pdf';
const HASH = 'a'.repeat(64);
const TENANT = '00000000-0000-0000-0000-000000000001';

/** Runs `fn`, asserts it threw a RagError('VALIDATION'), returns the message. */
function expectValidationError(fn) {
  try {
    fn();
  } catch (err) {
    assert.equal(err.name, 'RagError', 'expected a RagError');
    assert.equal(err.code, 'VALIDATION', 'expected code VALIDATION');
    assert.equal(err.status, 400, 'VALIDATION must map to HTTP 400');
    return err.message;
  }
  assert.fail('expected the call to throw, but it returned normally');
}

test('slugifyFilename: a fully Cyrillic name falls back to the "document" stem', () => {
  assert.equal(slugifyFilename('Ценоразпис 2026.pdf', PDF), 'document.pdf');
});

test('slugifyFilename: spaces, parentheses and case are normalised', () => {
  assert.equal(slugifyFilename('My Report (final) v2.PDF', PDF), 'my-report-final-v2.pdf');
});

test('slugifyFilename: the stem is capped at 100 characters', () => {
  const out = slugifyFilename('a'.repeat(300) + '.pdf', PDF);
  assert.equal(out, 'a'.repeat(100) + '.pdf');
  assert.equal(out.replace(/\.pdf$/, '').length, 100);
});

test('slugifyFilename: the extension comes from the mime type, not the filename', () => {
  assert.equal(slugifyFilename('notes.pdf', 'text/markdown'), 'notes.md');
  assert.equal(slugifyFilename('notes.md', PDF), 'notes.pdf');
});

test('buildStoragePath: tenant id is segment 1 and document id is segment 2', () => {
  const path = buildStoragePath(TENANT, 'abc-123', 'report.pdf', PDF);
  assert.equal(path, `${TENANT}/abc-123/report.pdf`);

  const segments = path.split('/');
  assert.equal(segments.length, 3);
  assert.equal(segments[0], TENANT, 'segment 1 MUST be the tenant id (DOC-07)');
  assert.equal(segments[1], 'abc-123', 'segment 2 MUST be the document id (DOC-07)');
});

test('validateUploadRequest: an unsupported mime type names the type and the allowed list', () => {
  const msg = expectValidationError(() =>
    validateUploadRequest({ mimeType: 'image/png', byteSize: 10, contentHash: HASH }),
  );
  assert.match(msg, /image\/png/);
  assert.ok(msg.includes(ALLOWED_TYPE_LABEL), `message must list allowed types, got: ${msg}`);
  assert.ok(msg.includes('PDF, DOCX, TXT, Markdown'));
});

test('validateUploadRequest: an oversized file names both the actual size and the limit', () => {
  const msg = expectValidationError(() =>
    validateUploadRequest({ mimeType: PDF, byteSize: 28_600_000, contentHash: HASH }),
  );
  assert.ok(msg.includes('27.3 MB'), `message must name the actual size, got: ${msg}`);
  assert.ok(msg.includes('20 MB'), `message must name the limit, got: ${msg}`);
});

test('validateUploadRequest: an empty file is rejected as empty', () => {
  const msg = expectValidationError(() =>
    validateUploadRequest({ mimeType: PDF, byteSize: 0, contentHash: HASH }),
  );
  assert.match(msg, /empty/);
});

test('validateUploadRequest: a malformed content hash is rejected', () => {
  const msg = expectValidationError(() =>
    validateUploadRequest({ mimeType: PDF, byteSize: 1024, contentHash: 'nothex' }),
  );
  assert.match(msg, /content hash/i);

  expectValidationError(() =>
    validateUploadRequest({ mimeType: PDF, byteSize: 1024, contentHash: 'A'.repeat(64) }),
  );
});

test('validateUploadRequest: a valid PDF under the limit returns without throwing', () => {
  assert.doesNotThrow(() =>
    validateUploadRequest({ mimeType: PDF, byteSize: MAX_UPLOAD_BYTES - 1, contentHash: HASH }),
  );
  assert.doesNotThrow(() =>
    validateUploadRequest({ mimeType: 'text/plain', byteSize: 1, contentHash: HASH }),
  );
});

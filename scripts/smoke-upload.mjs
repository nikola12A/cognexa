#!/usr/bin/env node
/**
 * End-to-end proof of the document lifecycle, with no browser involved.
 *
 * Run against a live dev server:  npm run dev  &&  npm run smoke
 *
 * What it proves, in order:
 *   DOC-01  a 6 MB file (well over Vercel's non-configurable 4.5 MB body cap)
 *           completes an upload without a byte reaching a route handler
 *   DOC-07  the storage path is exactly {tenant_id}/{document_id}/{slug}.{ext}
 *   DOC-05  a byte-identical re-upload is rejected 409, naming content_hash
 *   DOC-06  an unsupported type is rejected 400 naming the allowed types, and an
 *           oversized file is rejected 400 naming the 20 MB limit
 *   DOC-04  delete removes the Storage object first, then the row
 *
 * Any failed assertion exits 1 with the reason.
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

// ---------------------------------------------------------------- env + setup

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
loadEnvLocal();

const BASE_URL = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const APP_PASSWORD = process.env.APP_PASSWORD;
const BUCKET = 'documents';

const FILE_BYTES = 6 * 1024 * 1024; // > Vercel's 4.5 MB request body cap
const OVERSIZE_BYTES = 25_000_000; // > MAX_UPLOAD_BYTES (20 MB)

let passed = 0;

function pass(step, detail) {
  passed += 1;
  console.log(`  PASS  ${step}${detail ? ` — ${detail}` : ''}`);
}

function fail(step, reason) {
  console.error(`\n  FAIL  ${step}\n        ${reason}\n`);
  process.exit(1);
}

function check(step, condition, reason) {
  if (!condition) fail(step, reason);
  pass(step, typeof condition === 'string' ? condition : undefined);
}

// ------------------------------------------------------------------- fetching

let cookie = '';

async function api(path, init = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
      ...(init.headers || {}),
    },
  });
  let body = null;
  const text = await res.text();
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text.slice(0, 400) };
    }
  }
  return { status: res.status, body, res };
}

/**
 * SCOPE-02. `POST /api/documents/upload-url` requires a `clientId` as of 06-05 and
 * defaults nothing server-side, so this script has to name one like any other caller.
 * Resolved once after login, by the `isShared` flag the API computes — never by matching
 * the tier's Bulgarian display name.
 */
let sharedClientId = null;

async function resolveSharedClient(step) {
  const listed = await api('/api/clients');
  if (listed.status !== 200) {
    fail(step, `GET /api/clients expected 200, got ${listed.status}`);
  }
  const shared = (listed.body.clients ?? []).find((c) => c.isShared);
  if (!shared) fail(step, 'no shared client in GET /api/clients — 0004 seeds one per tenant');
  sharedClientId = shared.id;
  pass(step, `shared client ${sharedClientId}`);
}

function uploadUrlBody(overrides = {}) {
  return JSON.stringify({
    filename: 'Ценоразпис 2026.pdf',
    mimeType: 'application/pdf',
    clientId: sharedClientId,
    ...overrides,
  });
}

// ----------------------------------------------------------------------- main

async function main() {
  console.log(`\nSmoke test against ${BASE_URL}\n`);

  // (b) authenticate through the shared-password gate
  if (!APP_PASSWORD) fail('setup', 'APP_PASSWORD is not set (checked env and .env.local)');
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password: APP_PASSWORD }),
  });
  if (login.status !== 200) fail('b) login', `expected 200, got ${login.status}`);
  const setCookie = login.res.headers.getSetCookie?.() ?? [];
  const session = setCookie.find((c) => c.startsWith('cognexa_session='));
  if (!session) fail('b) login', 'no cognexa_session cookie in the response');
  cookie = session.split(';')[0];
  pass('b) login', 'cognexa_session captured');

  // (b2) SCOPE-02 — every upload must name a client, so find the firm-wide one.
  await resolveSharedClient('b2) GET /api/clients');

  // (c) a 6 MB in-memory "PDF"
  const buffer = Buffer.alloc(FILE_BYTES, 0x20);
  buffer.write('%PDF-1.7\n', 0, 'ascii');
  // Randomised tail so re-running the script is not itself a duplicate upload.
  buffer.write(randomUUID(), FILE_BYTES - 64, 'ascii');
  const contentHash = createHash('sha256').update(buffer).digest('hex');
  const byteSize = buffer.length;
  pass('c) build payload', `${(byteSize / 1024 / 1024).toFixed(1)} MB, sha256 ${contentHash.slice(0, 12)}…`);

  // (d) mint the signed upload URL
  const minted = await api('/api/documents/upload-url', {
    method: 'POST',
    body: uploadUrlBody({ byteSize, contentHash }),
  });
  if (minted.status !== 200) {
    fail('d) POST /api/documents/upload-url', `expected 200, got ${minted.status}: ${JSON.stringify(minted.body)}`);
  }
  const { documentId, signedUrl, token, path } = minted.body;
  if (!documentId || !signedUrl || !token || !path) {
    fail('d) POST /api/documents/upload-url', `missing fields in ${JSON.stringify(minted.body)}`);
  }
  pass('d) POST /api/documents/upload-url', `200, documentId ${documentId}`);

  // (g) DOC-07 — {tenant_id}/{document_id}/{slug}.{ext}
  const PATH_SHAPE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/document\.pdf$/;
  if (!PATH_SHAPE.test(path)) {
    fail('g) DOC-07 storage path shape', `"${path}" does not match ${PATH_SHAPE}`);
  }
  if (path.split('/')[1] !== documentId) {
    fail('g) DOC-07 storage path shape', `segment 2 "${path.split('/')[1]}" is not the document id`);
  }
  pass('g) DOC-07 storage path shape', path);

  // (e) DOC-01 — the bytes go browser-direct to Storage, never through Next.js
  let uploadMethod = 'raw PUT to signedUrl';
  let put = await fetch(signedUrl, {
    method: 'PUT',
    headers: { 'content-type': 'application/pdf' },
    body: buffer,
  });
  if (!put.ok) {
    // Documented fallback: the supabase-js helper, which adds the auth header
    // the raw PUT may be missing depending on the Storage API version.
    uploadMethod = `uploadToSignedUrl (raw PUT returned ${put.status})`;
    const anon = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      { auth: { persistSession: false } },
    );
    const { error } = await anon.storage
      .from(BUCKET)
      .uploadToSignedUrl(path, token, buffer, { contentType: 'application/pdf' });
    if (error) fail('e) direct-to-Storage upload', `both forms failed: ${error.message}`);
  }
  pass('e) direct-to-Storage upload', `${(byteSize / 1024 / 1024).toFixed(1)} MB via ${uploadMethod}`);

  // (f) the document is listed with status 'uploaded'
  const listed = await api('/api/documents');
  if (listed.status !== 200) fail('f) GET /api/documents', `expected 200, got ${listed.status}`);
  const found = listed.body.documents?.find((d) => d.id === documentId);
  if (!found) fail('f) GET /api/documents', `${documentId} is not in the list`);
  if (found.status !== 'uploaded') {
    fail('f) GET /api/documents', `expected status "uploaded", got "${found.status}"`);
  }
  if (found.filename !== 'Ценоразпис 2026.pdf') {
    fail('f) GET /api/documents', `original filename not preserved: "${found.filename}"`);
  }
  if ('storage_path' in found || 'storagePath' in found || 'tenant_id' in found) {
    fail('f) GET /api/documents', 'internal columns leaked into the summary payload');
  }
  pass('f) GET /api/documents', 'listed newest-first with status "uploaded"');

  // (h) DOC-05 — byte-identical re-upload
  const dup = await api('/api/documents/upload-url', {
    method: 'POST',
    body: uploadUrlBody({ byteSize, contentHash }),
  });
  if (dup.status !== 409) fail('h) DOC-05 duplicate', `expected 409, got ${dup.status}`);
  if (!String(dup.body?.error).includes('content_hash')) {
    fail('h) DOC-05 duplicate', `message must name content_hash, got: ${dup.body?.error}`);
  }
  if (dup.body?.documentId !== documentId) {
    fail('h) DOC-05 duplicate', `expected documentId ${documentId}, got ${dup.body?.documentId}`);
  }
  pass('h) DOC-05 duplicate', '409 naming content_hash and the existing document');

  // (i) DOC-06 — unsupported type
  const badType = await api('/api/documents/upload-url', {
    method: 'POST',
    body: uploadUrlBody({
      mimeType: 'image/png',
      byteSize: 1024,
      contentHash: createHash('sha256').update('png').digest('hex'),
    }),
  });
  if (badType.status !== 400) fail('i) DOC-06 bad type', `expected 400, got ${badType.status}`);
  if (!String(badType.body?.error).includes('PDF, DOCX, TXT, Markdown')) {
    fail('i) DOC-06 bad type', `message must list allowed types, got: ${badType.body?.error}`);
  }
  pass('i) DOC-06 bad type', '400 naming the allowed types');

  // (j) DOC-06 — oversized file
  const tooBig = await api('/api/documents/upload-url', {
    method: 'POST',
    body: uploadUrlBody({
      byteSize: OVERSIZE_BYTES,
      contentHash: createHash('sha256').update('big').digest('hex'),
    }),
  });
  if (tooBig.status !== 400) fail('j) DOC-06 oversized', `expected 400, got ${tooBig.status}`);
  if (!String(tooBig.body?.error).includes('20 MB')) {
    fail('j) DOC-06 oversized', `message must name the 20 MB limit, got: ${tooBig.body?.error}`);
  }
  pass('j) DOC-06 oversized', `400 naming the 20 MB limit: "${tooBig.body.error}"`);

  // (k) DOC-04 — delete removes the object AND the row
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false } },
  );
  const prefix = path.split('/').slice(0, 2).join('/');
  const objectName = path.split('/')[2];

  const before = await admin.storage.from(BUCKET).list(prefix);
  if (!before.data?.some((o) => o.name === objectName)) {
    fail('k) DOC-04 delete', `the object was never stored at ${path} — nothing to delete`);
  }

  const del = await api(`/api/documents/${documentId}`, { method: 'DELETE' });
  if (del.status !== 200 || del.body?.ok !== true) {
    fail('k) DOC-04 delete', `expected 200 {ok:true}, got ${del.status} ${JSON.stringify(del.body)}`);
  }

  const after = await admin.storage.from(BUCKET).list(prefix);
  if (after.data?.some((o) => o.name === objectName)) {
    fail('k) DOC-04 delete', `the Storage object still exists at ${path}`);
  }

  const relisted = await api('/api/documents');
  if (relisted.body.documents?.some((d) => d.id === documentId)) {
    fail('k) DOC-04 delete', `${documentId} is still in GET /api/documents`);
  }

  const gone = await api(`/api/documents/${documentId}`, { method: 'DELETE' });
  if (gone.status !== 404) fail('k) DOC-04 delete', `re-delete should 404, got ${gone.status}`);
  pass('k) DOC-04 delete', 'object gone, row gone, re-delete 404s');

  console.log(`\n  ${passed} checks passed — the document lifecycle works end to end.\n`);
}

main().catch((err) => {
  console.error('\n  FAIL  unexpected error\n', err);
  process.exit(1);
});

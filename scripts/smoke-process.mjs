#!/usr/bin/env node
/**
 * End-to-end proof of the PROCESSING lifecycle, with no browser involved.
 *
 *   npm run dev
 *   npm run smoke:process -- tests/fixtures/prilojenie-6.pdf [--base http://localhost:3000]
 *
 * What it proves, in order:
 *   1  upload      a real document reaches Storage browser-direct (Phase 1 path, reused)
 *   2  DOC-02      POST /process moves it uploaded -> processing -> ready and writes chunks
 *   3  D-06        a second /process REPLACES the chunks: the count is identical, not doubled
 *   4  D-05        a concurrent /process is refused 409 with the Bulgarian copy
 *   5  EXT-04      a text-free PDF lands in `failed` with a readable Bulgarian message, not a 500
 *   6  Pitfall 7   a document that failed and is then retried ends `ready` with error_message NULL
 *   7  cleanup     every document this script created is deleted again
 *
 * `--import ./tests/ts-resolve.mjs` is REQUIRED (the npm script supplies it): this
 * file imports the real `MESSAGES` from `.ts` application source rather than
 * re-typing the Bulgarian strings, so the assertions cannot drift from the copy
 * the user actually sees.
 *
 * Any failed assertion exits 1 with the reason.
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, extname, resolve as resolvePath } from 'node:path';
import { createClient } from '@supabase/supabase-js';

import { MESSAGES } from '../lib/rag/messages.ts';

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

const argv = process.argv.slice(2);
const baseFlagIndex = argv.indexOf('--base');
const BASE_URL = (
  (baseFlagIndex >= 0 ? argv[baseFlagIndex + 1] : undefined) ||
  process.env.BASE_URL ||
  'http://localhost:3000'
).replace(/\/$/, '');
const FILE_ARG = argv.find((a, i) => !a.startsWith('--') && i !== baseFlagIndex + 1);

const APP_PASSWORD = process.env.APP_PASSWORD;
const BUCKET = 'documents';

const MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

let passed = 0;
/** Every document id this run created, so step 7 can remove all of them even
 *  after an early failure would otherwise leave residue. */
const created = [];

function pass(step, detail) {
  passed += 1;
  console.log(`  PASS  ${step}${detail ? ` — ${detail}` : ''}`);
}

function fail(step, reason) {
  console.error(`\n  FAIL  ${step}\n        ${reason}\n`);
  cleanup()
    .catch(() => {})
    .finally(() => process.exit(1));
  // cleanup() is async; block the rest of main() from continuing meanwhile.
  throw new Error(`FAILED: ${step}`);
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
  return { status: res.status, body };
}

/** SCOPE-02. Resolved once after login; see the call site. */
let sharedClientId = null;

/** Mints a signed upload URL and creates the `documents` row. Does NOT upload. */
async function mintUpload(buffer, filename, mimeType) {
  const contentHash = createHash('sha256').update(buffer).digest('hex');
  const minted = await api('/api/documents/upload-url', {
    method: 'POST',
    body: JSON.stringify({
      filename,
      mimeType,
      byteSize: buffer.length,
      contentHash,
      clientId: sharedClientId,
    }),
  });
  if (minted.status !== 200) {
    fail('upload-url', `expected 200 for ${filename}, got ${minted.status}: ${JSON.stringify(minted.body)}`);
  }
  created.push(minted.body.documentId);
  return minted.body;
}

/** The browser-direct PUT. Copied from smoke-upload.mjs rather than refactoring
 *  Phase 1 code that is already verified. */
async function putBytes(minted, buffer, mimeType, step) {
  const put = await fetch(minted.signedUrl, {
    method: 'PUT',
    headers: { 'content-type': mimeType },
    body: buffer,
  });
  if (put.ok) return 'raw PUT';
  const anon = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { auth: { persistSession: false } },
  );
  const { error } = await anon.storage
    .from(BUCKET)
    .uploadToSignedUrl(minted.path, minted.token, buffer, { contentType: mimeType });
  if (error) fail(step, `both upload forms failed: ${error.message}`);
  return `uploadToSignedUrl (raw PUT returned ${put.status})`;
}

const process_ = (id) => api(`/api/documents/${id}/process`, { method: 'POST' });

async function documentById(id) {
  const listed = await api('/api/documents');
  if (listed.status !== 200) fail('GET /api/documents', `expected 200, got ${listed.status}`);
  return listed.body.documents?.find((d) => d.id === id) ?? null;
}

// ------------------------------------------------------------------- fixtures

/**
 * A structurally valid one-page PDF whose content stream draws nothing — the
 * closest honest stand-in for a scanned page, and cheaper than committing a
 * binary. Measured through `extractPdf`: pageCount 1, 0 characters, emptyPages
 * [1], which is exactly the D-13 chars-per-page case.
 *
 * `marker` randomises the bytes so a re-run is not blocked as a DOC-05 duplicate.
 */
function buildTextFreePdf(marker) {
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</ProcSet[/PDF]>>>>',
    '<</Length 0>>\nstream\n\nendstream',
  ];
  let pdf = `%PDF-1.4\n% ${marker}\n`;
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/** A short but perfectly valid Bulgarian .txt — over the 100-character floor, so
 *  it reaches `ready` once its bytes exist. */
function buildValidText(marker) {
  return Buffer.from(
    'Договорът се сключва между двете страни за срок от една година. ' +
      'Цената е 1250.50 лв. без ДДС и се заплаща до 5-о число на всеки месец. ' +
      'Доставката се извършва в гр. София, ул. Витоша 15. ' +
      `Идентификатор на теста: ${marker}.\n`,
    'utf8',
  );
}

// ------------------------------------------------------------------- teardown

async function cleanup() {
  for (const id of created.splice(0)) {
    await api(`/api/documents/${id}`, { method: 'DELETE' }).catch(() => {});
  }
}

// ----------------------------------------------------------------------- main

async function main() {
  console.log(`\nProcessing smoke test against ${BASE_URL}\n`);

  if (!FILE_ARG) fail('setup', 'usage: npm run smoke:process -- <file> [--base http://host]');
  const filePath = resolvePath(process.cwd(), FILE_ARG);
  let fileBytes;
  try {
    fileBytes = readFileSync(filePath);
  } catch (err) {
    fail('setup', `cannot read ${filePath}: ${err.message}`);
  }
  const fileMime = MIME_BY_EXT[extname(filePath).toLowerCase()];
  if (!fileMime) fail('setup', `unsupported extension for ${filePath}`);
  if (!APP_PASSWORD) fail('setup', 'APP_PASSWORD is not set (checked env and .env.local)');

  // Every request below carries the Phase 1 password-gate cookie, exactly as
  // smoke-upload.mjs does. Uses a raw fetch because the session arrives as a
  // Set-Cookie header, not in the JSON body.
  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: APP_PASSWORD }),
  });
  if (loginRes.status !== 200) fail('setup', `login expected 200, got ${loginRes.status}`);

  // --------------------------------------------------------------- 1) upload
  const setCookie = loginRes.headers.getSetCookie?.() ?? [];
  const sessionCookie = setCookie.find((c) => c.startsWith('cognexa_session='));
  if (!sessionCookie) fail('1) upload', 'no cognexa_session cookie in the login response');
  cookie = sessionCookie.split(';')[0];

  // SCOPE-02. `POST /api/documents/upload-url` requires a `clientId` as of 06-05 and
  // defaults nothing server-side, so this script names one like any other caller. The
  // firm-wide row is found by the `isShared` flag the API computes, never by matching
  // the tier's Bulgarian display name.
  const listedClients = await api('/api/clients');
  if (listedClients.status !== 200) {
    fail('1) upload', `GET /api/clients expected 200, got ${listedClients.status}`);
  }
  sharedClientId = (listedClients.body.clients ?? []).find((c) => c.isShared)?.id;
  if (!sharedClientId) {
    fail('1) upload', 'no shared client in GET /api/clients — 0004 seeds one per tenant');
  }

  const marker = randomUUID();
  // Randomise the tail so re-running the script is not itself a DOC-05 duplicate.
  const docBytes = Buffer.concat([fileBytes, Buffer.from(`\n% smoke ${marker}\n`, 'latin1')]);
  const minted = await mintUpload(docBytes, basename(filePath), fileMime);
  const method = await putBytes(minted, docBytes, fileMime, '1) upload');
  const documentId = minted.documentId;
  pass(
    '1) upload',
    `${basename(filePath)} ${(docBytes.length / 1024).toFixed(0)} KB via ${method}, id ${documentId}`,
  );

  // ------------------------------------------------------------- 2) DOC-02
  const first = await process_(documentId);
  if (first.status !== 200) {
    fail('2) POST /process', `expected 200, got ${first.status}: ${JSON.stringify(first.body)}`);
  }
  const r = first.body;
  if (r.status !== 'ready') fail('2) POST /process', `expected status "ready", got "${r.status}"`);
  if (!(r.chunkCount > 0)) fail('2) POST /process', `expected chunkCount > 0, got ${r.chunkCount}`);
  pass(
    '2) POST /process',
    `pages ${r.pageCount} · chars ${r.charCount} · chunkCount ${r.chunkCount} · ` +
      `tokens ${r.tokenMin}/${r.tokenMean}/${r.tokenMax} · language ${r.language} · ` +
      `emptyPages [${r.emptyPages.join(', ')}]`,
  );

  const listedReady = await documentById(documentId);
  if (!listedReady || listedReady.status !== 'ready') {
    fail('2) POST /process', `the row is "${listedReady?.status}", not "ready"`);
  }
  if (listedReady.chunkCount !== r.chunkCount) {
    fail('2) POST /process', `row chunk_count ${listedReady.chunkCount} != response ${r.chunkCount}`);
  }

  // ----------------------------------------------------- 3) D-06 idempotency
  const second = await process_(documentId);
  if (second.status !== 200) {
    fail('3) D-06 idempotency', `second run expected 200, got ${second.status}: ${JSON.stringify(second.body)}`);
  }
  if (second.body.chunkCount !== r.chunkCount) {
    fail(
      '3) D-06 idempotency',
      `chunkCount changed across runs: ${r.chunkCount} then ${second.body.chunkCount} — ` +
        'chunks were appended, not replaced',
    );
  }
  pass('3) D-06 idempotency', `${r.chunkCount} then ${second.body.chunkCount} chunks — replaced, not appended`);

  // ------------------------------------------------------ 4) D-05 stale guard
  // Both requests are fired without awaiting either, so the second arrives while
  // the first genuinely holds the claim. Exactly one must win; which one is a
  // race the database resolves, and asserting on the PAIR is what makes this
  // deterministic.
  const [a, b] = await Promise.all([process_(documentId), process_(documentId)]);
  const statuses = [a.status, b.status].sort();
  if (statuses[0] !== 200 || statuses[1] !== 409) {
    fail('4) D-05 stale guard', `expected one 200 and one 409, got ${a.status} and ${b.status}`);
  }
  const conflict = a.status === 409 ? a : b;
  if (conflict.body?.error !== MESSAGES.alreadyProcessing) {
    fail('4) D-05 stale guard', `409 body is "${conflict.body?.error}", expected "${MESSAGES.alreadyProcessing}"`);
  }
  pass('4) D-05 stale guard', `409 "${conflict.body.error}"`);

  // -------------------------------------------------------- 5) EXT-04 failure
  const scanBytes = buildTextFreePdf(marker);
  const scanMinted = await mintUpload(scanBytes, 'scanned-empty.pdf', 'application/pdf');
  await putBytes(scanMinted, scanBytes, 'application/pdf', '5) EXT-04 text-free file');
  const scanRun = await process_(scanMinted.documentId);
  if (scanRun.status !== 422) {
    fail('5) EXT-04 text-free file', `expected 422, got ${scanRun.status}: ${JSON.stringify(scanRun.body)}`);
  }
  const expectedFailures = [MESSAGES.noTextLayer, MESSAGES.emptyDocument];
  if (!expectedFailures.includes(scanRun.body?.error)) {
    fail('5) EXT-04 text-free file', `unexpected message: "${scanRun.body?.error}"`);
  }
  const scanRow = await documentById(scanMinted.documentId);
  if (scanRow?.status !== 'failed') {
    fail('5) EXT-04 text-free file', `row is "${scanRow?.status}", expected "failed"`);
  }
  if (scanRow.errorMessage !== scanRun.body.error) {
    fail(
      '5) EXT-04 text-free file',
      `row error_message "${scanRow.errorMessage}" differs from the HTTP body "${scanRun.body.error}"`,
    );
  }
  pass('5) EXT-04 text-free file', `HTTP 422, status failed, errorMessage "${scanRow.errorMessage}"`);

  // ------------------------------------------- 6) Pitfall 7 — retry clears it
  // The document row is created but its bytes are deliberately NOT uploaded yet,
  // so the first /process fails in downloadObject. That is a real failure with a
  // real error_message; uploading the bytes and retrying then proves the claim's
  // `error_message: null` actually clears it.
  const textBytes = buildValidText(marker);
  const textMinted = await mintUpload(textBytes, 'retry-me.txt', 'text/plain');
  const missing = await process_(textMinted.documentId);
  if (missing.status !== 502 || missing.body?.error !== MESSAGES.downloadFailed) {
    fail(
      '6) retry clears error_message',
      `expected 502 "${MESSAGES.downloadFailed}", got ${missing.status} ${JSON.stringify(missing.body)}`,
    );
  }
  const failedRow = await documentById(textMinted.documentId);
  if (failedRow?.status !== 'failed' || failedRow.errorMessage !== MESSAGES.downloadFailed) {
    fail(
      '6) retry clears error_message',
      `expected a failed row carrying the download message, got ${failedRow?.status} / "${failedRow?.errorMessage}"`,
    );
  }
  await putBytes(textMinted, textBytes, 'text/plain', '6) retry clears error_message');
  const retry = await process_(textMinted.documentId);
  if (retry.status !== 200 || retry.body?.status !== 'ready') {
    fail('6) retry clears error_message', `retry expected 200 ready, got ${retry.status} ${JSON.stringify(retry.body)}`);
  }
  const retriedRow = await documentById(textMinted.documentId);
  if (retriedRow?.status !== 'ready' || retriedRow.errorMessage !== null) {
    fail(
      '6) retry clears error_message',
      `expected ready with errorMessage null, got ${retriedRow?.status} / ${JSON.stringify(retriedRow?.errorMessage)}`,
    );
  }
  pass(
    '6) retry clears error_message',
    `failed "${MESSAGES.downloadFailed}" then ready with errorMessage null, ${retry.body.chunkCount} chunk(s)`,
  );

  // ------------------------------------------------------------- 7) cleanup
  const toRemove = [...created];
  await cleanup();
  const listed = await api('/api/documents');
  const residue = (listed.body.documents ?? []).filter((d) => toRemove.includes(d.id));
  if (residue.length > 0) {
    fail('7) cleanup', `${residue.length} document(s) survived deletion: ${residue.map((d) => d.id).join(', ')}`);
  }
  pass('7) cleanup', `removed ${toRemove.length} documents: ${toRemove.join(', ')}`);

  console.log(`\n  ${passed} checks passed — extraction, chunking and the failure path all work end to end.\n`);
}

main().catch(async (err) => {
  if (String(err?.message).startsWith('FAILED: ')) return; // already reported by fail()
  console.error('\n  FAIL  unexpected error\n', err);
  await cleanup().catch(() => {});
  process.exit(1);
});

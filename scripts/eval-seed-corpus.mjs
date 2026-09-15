#!/usr/bin/env node
/**
 * D-01. Rebuilds the frozen evaluation corpus from files committed in git.
 *
 *   npm run eval:seed
 *
 * WHY THIS EXISTS. The hosted database was found completely EMPTY once during
 * Phase 3 and the corpus had to be reassembled from memory. A baseline that exists
 * only as the residue of manual uploads is a baseline that can evaporate, and every
 * number in milestone v1.1 is read off that corpus. After this script, the corpus is
 * a git artefact: `eval/corpus/` holds the bytes, this file holds the list, and one
 * command puts them back.
 *
 * WHAT IT IS NOT. This is a RE-BASELINE, not a restoration. `replaceChunks` inserts
 * fresh uuids and the embedding call returns fresh vectors, so the rebuilt corpus is
 * the same DOCUMENTS but not the same ROWS. Eval fixtures are keyed on
 * `content_hash` precisely so that survives; anything keyed on `chunks.id` does not.
 *
 * WHICH TENANT. Everything below happens in EVAL_TENANT_ID (D-03), never in the
 * tenant the UI writes to. That is what lets the user keep uploading demo documents
 * for a sales conversation without moving a measured baseline — and it is what stops
 * this script's delete-first step from removing a document they were about to show.
 *
 * `--import ./tests/ts-resolve.mjs` is REQUIRED (the npm script supplies it): this
 * file drives the REAL ingestion pipeline from `.ts` application source. A corpus
 * assembled by inserting chunk rows directly is not the corpus the product produces,
 * and measuring retrieval against it would measure a fiction.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, extname, resolve as resolvePath } from 'node:path';

// ---------------------------------------------------------------- env, first

/** Minimal dotenv reader. Same shape as scripts/smoke-process.mjs uses. */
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

/** Refusals throw and set `process.exitCode`. Forcing the process down instead is
 *  banned here: on Node 24 / Windows, tearing the runtime down while a Supabase
 *  keep-alive socket is mid-close aborts libuv and the shell sees 127, which reads
 *  like "command not found" rather than a failed seed. Measured during Phase 3 on
 *  scripts/eval-retrieval.mjs, where 127 became 1 once the exit was removed. */
class StopRun extends Error {}

function fail(reason) {
  throw new StopRun(reason);
}

const UI_TENANT_ID = process.env.DEFAULT_TENANT_ID ?? null;
const EVAL_TENANT_ID = process.env.EVAL_TENANT_ID;

// ------------------------------------------------------------------ the corpus

/**
 * The frozen corpus, declared here and nowhere else. One entry per document.
 *
 * `injection-bg-en.md` is INCLUDED, per the decision recorded in 05-FREEZE.md § 5:
 * the document stays and the two pairs it contaminates (`un-bg-08`, `un-en-07`) are
 * excluded at the point of use instead. The run prints which way that went every
 * time, because it is the kind of decision that gets silently forgotten and then
 * silently invalidates an English calibration — which is exactly what happened once.
 *
 * `eval/corpus/` exists because these bytes were NOT in git when plan 05-01 ran:
 * prilojenie-6.pdf was gitignored and the other two lived only in Supabase Storage,
 * the single point of failure D-01 exists to remove. They were recovered from
 * Storage and committed; prilojenie-6.pdf was confirmed byte-identical to the local
 * copy that produced the v1.0 baseline.
 */
const CORPUS = [
  { file: 'eval/corpus/prilojenie-6.pdf', title: 'prilojenie-6.pdf' },
  { file: 'eval/corpus/MAP_Guidance_BG.pdf', title: 'MAP_Guidance_BG.pdf' },
  { file: 'eval/corpus/p516.pdf', title: 'p516.pdf' },
  { file: 'tests/fixtures/injection-bg-en.md', title: 'injection-bg-en.md' },
];

/** Kept in step with ALLOWED_MIME_TYPES; only the extensions the corpus uses. */
const MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

// ------------------------------------------------------------------- the tenant

/**
 * Creates the eval tenant row if it is absent, and resolves the tenant's shared
 * client. `documents.tenant_id` has a foreign key to `public.tenants`, so without
 * the tenant row every insert below fails with a constraint violation that says
 * nothing about the real cause.
 *
 * The shared client is resolved HERE, at runtime, by calling
 * `public.shared_client_id(uuid)` — never hardcoded. `0004_clients.sql` made
 * `documents.client_id` NOT NULL, so a seed that omitted it would be rejected
 * outright; that is the constraint working, and the fix belongs in this script
 * rather than in the constraint. Deriving the id from the SQL function keeps one
 * source of truth: the same expression seeded the row and backfilled every
 * pre-existing document against it, so a copy of the digest kept here could drift
 * from the rows that already reference it.
 *
 * The lookup also asserts the client ROW exists, not merely that the function
 * returns a uuid. The function is pure and reads nothing, so it answers happily
 * for a tenant that has no shared client at all — and the foreign key would then
 * fail four documents later with a message about a constraint rather than about a
 * missing migration.
 *
 * Goes through @supabase/postgres-meta on SUPABASE_DB_URL, the same path
 * scripts/retrieval-verify.mjs uses. Docker and psql are both unavailable on this
 * machine, so `supabase db` and a raw `psql -c` are not options.
 */
async function ensureTenantRow(tenantId) {
  const connectionString = process.env.SUPABASE_DB_URL;
  if (!connectionString) {
    fail('SUPABASE_DB_URL is not set in .env.local — see .env.example for its shape.');
  }

  // postgres-meta attaches a fresh once('error') handler per query; two queries stay
  // well under Node's ceiling, but the filter matches retrieval-verify.mjs so the
  // two scripts behave identically when one is run after the other.
  process.removeAllListeners('warning');
  process.on('warning', (w) => {
    if (w.name === 'MaxListenersExceededWarning') return;
    console.warn(w.stack ?? String(w));
  });

  const { PostgresMeta } = await import('@supabase/postgres-meta');
  const pgMeta = new PostgresMeta({ connectionString, max: 1 });
  try {
    const { error } = await pgMeta.query(
      `insert into public.tenants (id, name) values ('${tenantId}', 'Eval Tenant') on conflict (id) do nothing;`,
    );
    if (error) fail(`could not create the eval tenant row: ${error.message}`);

    const { data, error: readError } = await pgMeta.query(
      `select name from public.tenants where id = '${tenantId}';`,
    );
    if (readError) fail(`could not read the eval tenant row back: ${readError.message}`);
    if (!data?.length) fail(`the eval tenant row ${tenantId} does not exist after the insert`);

    const { data: clientRows, error: clientError } = await pgMeta.query(
      `select c.id, c.name
         from public.clients c
        where c.tenant_id = '${tenantId}'
          and c.id = public.shared_client_id('${tenantId}');`,
    );
    if (clientError) {
      fail(`could not resolve the shared client of the eval tenant: ${clientError.message}`);
    }
    if (!clientRows?.length) {
      fail(
        `the eval tenant ${tenantId} has no shared client row.\n` +
          '    0004_clients.sql seeds one per tenant. If this tenant was created after\n' +
          '    that migration ran, re-run its insert — do NOT invent a client id here.',
      );
    }

    return { tenantName: data[0].name, clientId: clientRows[0].id, clientName: clientRows[0].name };
  } finally {
    await pgMeta.end().catch(() => {});
  }
}

// -------------------------------------------------------------------- the seed

/** Deletes every document of the eval tenant — Storage object first, then the row.
 *
 *  DELETE FIRST is not tidiness. `documents_tenant_hash_idx` is
 *  `unique (tenant_id, content_hash)`, so re-uploading the same bytes into the same
 *  tenant is a DUPLICATE error, and a seed script that cannot be run twice is not a
 *  rebuild. Chunks cascade from the row; the Storage object does not. */
async function wipeEvalTenant(tenantId, lib) {
  const existing = await lib.listDocuments(tenantId);
  if (existing.length === 0) {
    console.log('  wipe      nothing to remove — the eval tenant is empty');
    return 0;
  }

  for (const summary of existing) {
    // getDocument resolves the tenant from the (overridden) environment and is the
    // only helper that projects storage_path, which listDocuments deliberately omits.
    const row = await lib.getDocument(summary.id);
    await lib.removeObject(row.storage_path).catch((err) => {
      // A missing object is not a reason to abort a rebuild — the row is what makes
      // the unique index conflict, and it is deleted either way.
      console.warn(`  warn      could not remove ${row.storage_path}: ${err.message}`);
    });
    await lib.deleteDocumentRow(summary.id, tenantId);
    console.log(`  wipe      ${summary.title}`);
  }
  return existing.length;
}

/** createDocument -> signed upload -> PUT -> processDocument. The real pipeline,
 *  in the order scripts/smoke-process.mjs proved, minus the HTTP layer: this script
 *  needs no dev server and no password gate, so a rebuild works from a cold repo. */
async function seedOne(entry, lib, clientId) {
  const path = resolvePath(process.cwd(), entry.file);
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch {
    fail(
      `corpus file missing: ${entry.file}\n` +
        '    Refusing to seed a PARTIAL corpus — a baseline measured against a corpus\n' +
        '    that is missing a document is not comparable to any other number.',
    );
  }

  const filename = basename(path);
  const mimeType = MIME_BY_EXT[extname(path).toLowerCase()];
  if (!mimeType) fail(`unsupported extension for ${entry.file}`);

  const contentHash = createHash('sha256').update(bytes).digest('hex');
  const { id, storagePath } = await lib.createDocument({
    title: entry.title,
    filename,
    mimeType,
    byteSize: bytes.length,
    contentHash,
    clientId,
  });

  const minted = await lib.createSignedUpload(storagePath);
  const put = await fetch(minted.signedUrl, {
    method: 'PUT',
    headers: { 'content-type': mimeType },
    body: bytes,
  });
  if (!put.ok) fail(`upload of ${filename} failed: HTTP ${put.status} ${put.statusText}`);

  const result = await lib.processDocument(id);
  return { ...result, title: entry.title, filename, contentHash };
}

// ----------------------------------------------------------------------- main

async function main() {
  console.log(`\n  tenant    ${EVAL_TENANT_ID}  (EVAL_TENANT_ID — every write below lands here)`);
  console.log(`  ui tenant ${UI_TENANT_ID ?? '(unset)'}  (DEFAULT_TENANT_ID — deliberately untouched)`);

  if (UI_TENANT_ID && UI_TENANT_ID === EVAL_TENANT_ID) {
    fail(
      'EVAL_TENANT_ID equals DEFAULT_TENANT_ID.\n' +
        '    The point of D-03 is that they differ: with one tenant, this script would\n' +
        "    delete the user's demo documents and a demo upload would move the baseline.",
    );
  }

  const { tenantName, clientId, clientName } = await ensureTenantRow(EVAL_TENANT_ID);
  console.log(`  tenants   row present: "${tenantName}"`);
  // Printed on every run for the reason 260822-rk7 recorded: a run that hides which
  // request it actually sent produces numbers describing a configuration nobody
  // chose. Every seeded document below is filed under exactly this client.
  console.log(`  client    ${clientId}  "${clientName}"  (public.shared_client_id, resolved live)`);

  const injection = CORPUS.find((d) => d.title === 'injection-bg-en.md');
  console.log(
    `  05-FREEZE injection-bg-en.md is ${injection ? 'INCLUDED' : 'EXCLUDED'} — ` +
      `${injection ? 'un-bg-08 and un-en-07 must be excluded at the point of use' : 'the unanswerable populations are intact'}`,
  );

  // Imported here, after DEFAULT_TENANT_ID has been redirected. The helpers read it
  // at call time, so a static import would also be correct — this keeps the
  // ordering visible rather than relying on that.
  const [documents, storage, process_] = await Promise.all([
    import('../lib/rag/store/documents.ts'),
    import('../lib/rag/store/storage.ts'),
    import('../lib/rag/process.ts'),
  ]);
  const lib = {
    listDocuments: documents.listDocuments,
    getDocument: documents.getDocument,
    createDocument: documents.createDocument,
    deleteDocumentRow: documents.deleteDocumentRow,
    createSignedUpload: storage.createSignedUpload,
    removeObject: storage.removeObject,
    processDocument: process_.processDocument,
  };

  console.log('');
  const removed = await wipeEvalTenant(EVAL_TENANT_ID, lib);
  if (removed > 0) console.log(`  wipe      removed ${removed} document(s)\n`);
  else console.log('');

  let totalChunks = 0;
  let totalEmbedded = 0;
  for (const entry of CORPUS) {
    const r = await seedOne(entry, lib, clientId);
    totalChunks += r.chunkCount;
    totalEmbedded += r.embeddedCount;
    console.log(
      `  seed      ${r.title}  pages ${r.pageCount ?? '-'} · chars ${r.charCount} · ` +
        `chunks ${r.chunkCount} · embedded ${r.embeddedCount} · language ${r.language ?? '-'}`,
    );
  }

  console.log(`\n  SEEDED ${CORPUS.length} documents, ${totalChunks} chunks, ${totalEmbedded} embedded\n`);

  if (totalEmbedded !== totalChunks) {
    fail(`${totalChunks - totalEmbedded} chunk(s) carry no vector — the corpus is not searchable.`);
  }

  console.log(
    '  NOTE  This rebuild produced NEW chunk uuids and NEW vectors. It is a\n' +
      '        re-baseline event, not a restoration to bit-identity. Any number\n' +
      '        measured before this run is comparable only through content_hash.\n',
  );
}

// --------------------------------------------------------------------- entry
// Last in the file on purpose: `main()` reads CORPUS, and a call placed above a
// `const` declaration hits the temporal dead zone rather than the array.

if (!EVAL_TENANT_ID) {
  console.error(
    '\n  ✖ EVAL_TENANT_ID is not set (checked the environment and .env.local).\n' +
      '    It names the tenant this script seeds and every evaluation run reads.\n' +
      '    Copy the line from .env.example into .env.local. It is LOCAL ONLY —\n' +
      '    do not set it in Vercel.\n',
  );
  process.exitCode = 1;
} else {
  // The whole pipeline — createDocument, claimForProcessing, replaceChunks, the
  // embedding write-back — resolves its tenant through lib/rag/tenant.ts, which
  // reads DEFAULT_TENANT_ID. Only the four D-03 helpers take an explicit argument,
  // and deliberately so: threading a tenant through every ingestion write would be
  // a far larger change than the evaluation seam warrants. Pointing THIS PROCESS's
  // environment at the eval tenant redirects all of it at once, and because this is
  // a standalone script the override cannot escape into the running app.
  //
  // Both ids are printed on every run rather than assumed, for the reason
  // 260822-rk7 recorded: a probe that hides which request it actually sent produces
  // numbers describing a configuration nobody chose.
  process.env.DEFAULT_TENANT_ID = EVAL_TENANT_ID;

  await main().catch((err) => {
    if (err instanceof StopRun) {
      console.error(`\n  ✖ ${err.message}\n`);
    } else {
      console.error('\n  ✖ unexpected error\n', err);
    }
    process.exitCode = 1;
  });
}

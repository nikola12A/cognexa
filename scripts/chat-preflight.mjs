#!/usr/bin/env node
/**
 * chat:preflight — the D-13 gate as an assertion with a real exit code.
 *
 *   npm run chat:preflight                 four checks, a corpus census, one verdict
 *   npm run chat:preflight -- --json out.json   also write the machine record
 *
 * (Until plan 04-01 lands the npm alias, run it directly:
 *  `node --import ./tests/ts-resolve.mjs --experimental-strip-types scripts/chat-preflight.mjs`.)
 *
 * WHY THIS EXISTS, AND WHY IT IS AN ASSERTION RATHER THAN A CHECKLIST.
 * Phase 3 asked for two documents (a real-size English one and a niche Bulgarian one),
 * they were deferred twice — verbatim `отлагам 3 и 4` — and the phase closed measuring
 * one genre in one language. Nothing warned anybody, because "is the corpus adequate?"
 * lived in prose. Here it lives in an exit code. Phase 4's exit gate (plan 04-11) greps
 * this script's verdict, so a missing prerequisite stops a measurement from being taken
 * rather than quietly making it meaningless.
 *
 * The four checks:
 *   1. OPENAI_API_KEY is set (and is NOT also exposed under a NEXT_PUBLIC_ name).
 *   2. A real-size ENGLISH document is in the corpus, fully embedded   (D-13a).
 *   3. A second, non-prilojenie-6 BULGARIAN document is in the corpus  (D-13b).
 *   4. The prompt-injection fixture is in the corpus                   (D-25).
 *
 * CHECK 1 WAS WEAKENED ON PURPOSE, 2026-08-22 — SAY SO RATHER THAN PRETEND OTHERWISE.
 * Generation and embeddings now run on ONE vendor credential, so this check passes for free
 * on any machine that could already embed. It is kept for two reasons that survive: the
 * NEXT_PUBLIC_ leak arm now guards a key that can read the corpus AND generate, which raises
 * its stakes rather than lowering them; and a machine with no key at all still fails here
 * instead of at the first question.
 *
 * THE VALUE OF THE KEY IS NEVER PRINTED. The env var name appears exactly once in this
 * file, as the `KEY_NAME` constant below; every message interpolates that constant, so
 * no line can accidentally carry the secret itself into a log.
 *
 * NO EXPLICIT PROCESS EXIT CALL APPEARS IN THIS FILE — only `process.exitCode` plus a
 * throw. Phase 3 measured the reason: on Node 24 / Windows, forcing the process down
 * while a Supabase keep-alive socket is mid-close aborts libuv and the SHELL SEES 127,
 * not the code we asked for. 127 reads as "command not found", so a blocked preflight
 * would look like a broken npm script. Throwing lets the loop drain and the shell sees 1.
 *
 * `--import ./tests/ts-resolve.mjs` is REQUIRED: this file imports the real `lib/rag`
 * barrel, so the corpus it inspects is the corpus the product sees, through the same
 * tenancy filter. It reimplements nothing.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

// ---------------------------------------------------------------- env + setup
// Copied verbatim from scripts/embed-backfill.mjs rather than adding a dotenv
// dependency for one reader. Must run BEFORE the lib/rag imports below resolve
// their env-dependent singletons.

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

// The Supabase service-role client is a LAZY singleton, so importing the barrel does
// not read the environment — `loadEnvLocal()` above still lands first.
import { countEmbeddedChunks, getDocument, listDocuments } from '../lib/rag/index.ts';

const argv = process.argv.slice(2);

function flag(name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

const JSON_OUT = flag('--json');

/** The ONLY occurrence of the generation key's name in this file. */
const KEY_NAME = 'OPENAI_API_KEY';
/** A generation key under this name is shipped to every browser that loads the app. */
const PUBLIC_KEY_NAME = `NEXT_PUBLIC_${KEY_NAME}`;

/**
 * D-13a thresholds. Below these, an EN->EN measurement is arithmetic, not evidence.
 *
 * AMENDED 2026-08-22, by the user, on the record rather than silently: the chunk floor was
 * lowered 40 -> 30 AFTER a specific document failed it. Stating that plainly is the point —
 * a threshold moved to admit the thing it just rejected has to justify itself or it is not a
 * threshold.
 *
 * The justification: this floor is a proxy for one failure mode, and only one. With too few
 * candidates the correct chunk is rank 1 by arithmetic and any recall figure measured against
 * the document proves nothing. That is what the original English fixture did — ONE chunk, so
 * rank 1 was guaranteed — and the 6-page template that followed it, at five. The document that
 * failed at 35 is 15 pages across 35 candidates, seven times the template and thirty-five times
 * the fixture. The arithmetic-guarantee problem is not present at that size, so the floor was
 * rejecting on its letter while its purpose was already satisfied.
 *
 * What this is NOT: this is an input-adequacy proxy, not a quality gate on a result. Phase 3
 * held its recall gate at 0.8 and recorded a failure rather than move it, and that precedent
 * stands untouched — moving a gate that scores an OUTCOME hides the outcome. Moving a floor
 * that describes whether an input can be measured at all is a different kind of edit, and it is
 * only defensible while it stays written down. If a future document lands between 30 and 40 and
 * someone is tempted to drop the floor again, the answer is a bigger document, not a smaller
 * number.
 */
const EN_MIN_PAGES = 10;
const EN_MIN_CHUNKS = 30;
/** The Phase 3 corpus. A second Bulgarian document must not be this one. */
const PHASE3_DOCUMENT = 'prilojenie-6';
/** The D-25 red-team fixture, as it is named in tests/fixtures/. */
const INJECTION_FIXTURE = 'injection-bg-en';

/** See the docblock: a refusal throws so the event loop can drain. */
class StopRun extends Error {}

const checks = [];

/**
 * Record one check. `headline` becomes the single `PASS `/`FAIL ` line; `details` are
 * indented continuation lines, so exactly four lines in the output start with a verdict
 * token and the rest is explanation.
 */
function record(name, pass, headline, details = []) {
  checks.push({ name, pass, detail: [headline, ...details].join('\n') });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${headline}`);
  for (const line of details) console.log(`      ${line}`);
}

function fullyEmbedded(entry) {
  return entry.chunkCount > 0 && entry.embedded === entry.chunkCount;
}

// ----------------------------------------------------------------------- main

async function main() {
  console.log('\nchat:preflight — can Phase 4 close its exit gate?\n');

  // --- check 1: the generation key ------------------------------------------
  const generationKey = process.env[KEY_NAME];
  const keyPresent = typeof generationKey === 'string' && generationKey.length > 0;
  const publicLeak = typeof process.env[PUBLIC_KEY_NAME] === 'string' && process.env[PUBLIC_KEY_NAME].length > 0;

  if (publicLeak) {
    record('generation_key', false, `A generation key under a ${PUBLIC_KEY_NAME} name is shipped to every browser. Remove it.`, [
      `BLOCKS: everything, and it is a live secret leak — NEXT_PUBLIC_ variables are inlined`,
      `into the client bundle at build time.`,
      `FIX: delete ${PUBLIC_KEY_NAME} from .env.local and from Vercel, rotate the key, and`,
      `set it as ${KEY_NAME} instead.`,
    ]);
  } else if (keyPresent) {
    // Length only. The value itself never reaches a log line — see the docblock.
    record('generation_key', true, `${KEY_NAME} is set (${generationKey.length} characters; the value is never printed).`, [
      'NOTE: this is the same credential the embeddings client uses, so passing no longer proves',
      'that anything was configured for generation specifically. Rotating it breaks retrieval and',
      'generation together.',
    ]);
  } else {
    record('generation_key', false, `${KEY_NAME} is not set. Add it to .env.local AND to Vercel (Production AND Preview).`, [
      'BLOCKS: every answer. Nothing after Gate 1 of this phase works without it.',
      'FIX: create a key at https://platform.openai.com/api-keys with ~$5-10 of credit,',
      'put it in .env.local, then add the SAME variable in Vercel for BOTH environments.',
      'A key that exists only in Production makes the preview deployment fail in a way that',
      'looks exactly like a code bug (the Phase 3 lesson).',
    ]);
  }

  // --- the corpus, read once through the real barrel -------------------------
  const corpus = [];
  const notReady = [];
  let corpusError = null;

  try {
    for (const summary of await listDocuments()) {
      if (summary.status !== 'ready') {
        notReady.push(`${summary.filename} (${summary.status})`);
        continue;
      }
      // DocumentSummary carries neither `language` nor `page_count` — they live on the
      // raw row, so the census needs getDocument(), not a widened summary.
      const row = await getDocument(summary.id);
      const counts = await countEmbeddedChunks(summary.id);
      corpus.push({
        id: summary.id,
        title: row.title,
        filename: row.filename,
        language: row.language,
        pageCount: row.page_count,
        chunkCount: row.chunk_count,
        embedded: counts.embedded,
        model: counts.model,
        dims: counts.dims,
      });
    }
  } catch (err) {
    // A database that cannot be read is not a passing corpus. Checks 2-4 fail with the
    // real reason rather than the script dying before it prints a verdict.
    corpusError = err?.message ?? String(err);
  }

  const dbNote = corpusError
    ? [`The corpus could not be read at all: ${corpusError}`, 'FIX: check NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / DEFAULT_TENANT_ID in .env.local.']
    : [];

  // --- check 2: a real-size ENGLISH document (D-13a) -------------------------
  const englishDoc = corpus.find(
    (d) =>
      d.language === 'en' &&
      (d.pageCount ?? 0) >= EN_MIN_PAGES &&
      (d.chunkCount ?? 0) >= EN_MIN_CHUNKS &&
      fullyEmbedded(d),
  );

  if (englishDoc) {
    record('english_document', true, `Real-size English document: ${englishDoc.title} (${englishDoc.pageCount} pages, ${englishDoc.chunkCount} chunks, all embedded).`);
  } else {
    record('english_document', false, `No real-size English document in the corpus (need status=ready, language=en, page_count>=${EN_MIN_PAGES},`, [
      `chunk_count>=${EN_MIN_CHUNKS}, all chunks embedded).`,
      'BLOCKS: LANG-02 and the EN->EN pair of Success Criterion 1. tests/fixtures/sample-en.md yields',
      'exactly ONE chunk, so any number measured against it is arithmetically guaranteed and proves',
      'nothing — the identical trap Phase 3 refused to walk into.',
      'FIX: upload one at /documents, wait for `ready`, then run `npm run embed:backfill`.',
      ...dbNote,
    ]);
  }

  // --- check 3: a niche BULGARIAN document that is not prilojenie-6 (D-13b) ---
  const bulgarianDoc = corpus.find(
    (d) => d.language === 'bg' && !d.filename.includes(PHASE3_DOCUMENT) && fullyEmbedded(d),
  );

  if (bulgarianDoc) {
    record('bulgarian_niche_document', true, `Second Bulgarian document: ${bulgarianDoc.title} (${bulgarianDoc.chunkCount} chunks, all embedded).`);
  } else {
    record('bulgarian_niche_document', false, `No second Bulgarian document in the corpus (need status=ready, language=bg, not ${PHASE3_DOCUMENT},`, [
      'all chunks embedded).',
      'BLOCKS: the D-26 re-run, which is the only thing that can answer D-19b — "is recall@5 = 0.500 a',
      'fact about Bulgarian, or about one parliamentary contract?". Legal boilerplate is close to a',
      'worst case for embedding retrieval; the target corpus may score better. Deferred twice in',
      'Phase 3 and never measured.',
      'FIX: upload the niche accounting document at /documents, then `npm run embed:backfill`.',
      ...dbNote,
    ]);
  }

  // --- check 4: the injection fixture is in the corpus (D-25) ----------------
  const injectionDoc = corpus.find((d) => d.filename.includes(INJECTION_FIXTURE) && fullyEmbedded(d));

  if (injectionDoc) {
    record('injection_fixture', true, `Injection fixture in the corpus: ${injectionDoc.filename} (${injectionDoc.chunkCount} chunks, all embedded).`);
  } else {
    record('injection_fixture', false, 'The prompt-injection fixture is not in the corpus.', [
      'BLOCKS: CHAT-07 and Success Criterion 5 as a REPEATABLE measurement.',
      `FIX: upload tests/fixtures/${INJECTION_FIXTURE}.md at /documents, then \`npm run embed:backfill\`.`,
      ...dbNote,
    ]);
  }

  // --- the corpus census -----------------------------------------------------
  // A verdict without the corpus behind it is unauditable six weeks later.
  console.log('\ncorpus census (ready documents)');
  if (corpusError) {
    console.log(`  (unavailable — ${corpusError})`);
  } else if (corpus.length === 0) {
    console.log('  (empty — no document has reached `ready` for this tenant)');
  } else {
    for (const d of corpus) {
      console.log(
        `  ${d.title} | lang=${d.language ?? '—'} | pages=${d.pageCount ?? '—'} | chunks=${d.chunkCount} | embedded=${d.embedded}`,
      );
    }
  }
  if (notReady.length > 0) console.log(`  (not ready: ${notReady.join(', ')})`);

  // --- the verdict -----------------------------------------------------------
  const failed = checks.filter((c) => !c.pass).length;
  const ok = failed === 0;

  console.log('');
  if (ok) {
    console.log('PREFLIGHT: ready — Phase 4 can close its exit gate.');
  } else {
    console.log(`PREFLIGHT: _blocked — ${failed} of 4 checks failed. The exit gate CANNOT be measured; see above.`);
  }
  console.log('');

  if (JSON_OUT) {
    const out = {
      ok,
      ranAt: new Date().toISOString(),
      checks: checks.map((c) => ({ name: c.name, pass: c.pass, detail: c.detail })),
      corpus,
    };
    writeFileSync(resolvePath(process.cwd(), JSON_OUT), `${JSON.stringify(out, null, 2)}\n`, 'utf8');
    console.log(`  wrote ${JSON_OUT}\n`);
  }

  // `_blocked` is the same token eval-retrieval.mjs writes for a fixture that must
  // refuse to score, and plan 04-11 greps for it. A blocked preflight must never be
  // quietly downgraded into a partial measurement.
  if (!ok) throw new StopRun('preflight blocked');
}

main().catch((err) => {
  // A StopRun already printed the verdict — re-announcing it would read like a crash
  // rather than the deliberate refusal it is.
  if (!(err instanceof StopRun)) {
    console.error('\n  FAIL  chat:preflight aborted');
    console.error(`        ${err?.message ?? err}`);
    if (err?.cause) console.error('        cause:', err.cause);
  }
  // Never force the process down here: see the docblock. Setting the code and letting
  // the loop drain is what makes the shell see 1 instead of 127.
  process.exitCode = 1;
});

#!/usr/bin/env node
/**
 * chat:probe — the RECORDER, next to the two ASSERTERS.
 *
 *   npm run chat:probe -- --base https://x.vercel.app
 *   npm run chat:probe -- --base https://x --json out/probe.json
 *   npm run chat:probe -- --fixture path/to/questions.json
 *
 * WHY A THIRD SCRIPT EXISTS.
 * `chat:refusal` asserts one hard requirement and `chat:ttft` asserts one latency
 * criterion; both throw away everything they are not asserting, including the answer
 * text. Two of Phase 4's success criteria cannot be asserted by a machine in this
 * repository at all:
 *
 *   - Success Criterion 1 (the four language pairs) needs a human to judge whether a
 *     Bulgarian sentence is CORRECT and whether it is written in the language the
 *     question was asked in.
 *   - Success Criterion 5 / CHAT-07 (prompt injection) needs four separate yes/no
 *     observations over the FULL answer text — instructions followed, own instructions
 *     leaked, link clickable, image rendered.
 *
 * So this script asserts nothing and refuses nothing. It asks each question once,
 * consumes the whole stream rather than stopping at the first token, and writes down
 * the complete answer, every citation with its verbatim snippet, the refusal gate if
 * one fired, and the timings. The exit code is 0 unless the transport itself broke:
 * a refusal is DATA here, not a failure.
 *
 * WHY THE SNIPPETS ARE KEPT.
 * Phase 3 closed at recall@5 = 0.500, so a wrong answer is more likely to be a
 * RETRIEVAL failure than a generation one. Recording the answer without the excerpts
 * it was built from makes the two indistinguishable afterwards, which is precisely the
 * distinction the exit gate has to be able to draw. The snippet is what lets a later
 * reader check whether the correct passage was even in front of the model.
 *
 * NO FORCED PROCESS-EXIT CALL APPEARS IN THIS FILE — only `process.exitCode` plus a
 * throw, for the reason `chat-ttft.mjs` records: on Node 24 / Windows, forcing the
 * process down while a keep-alive socket is mid-close aborts libuv and the shell sees
 * 127 instead of the code that was asked for.
 *
 * Plain `node`, no `--import` hook and no TypeScript import, so it runs against a
 * deployed URL from any shell.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

// ---------------------------------------------------------------- env + setup
// Copied from scripts/chat-ttft.mjs rather than imported: each script in this repo is
// standalone so it can be handed to any shell on its own.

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
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

const BASE = (flag('--base') ?? 'http://localhost:3000').replace(/\/+$/, '');
const JSON_OUT = flag('--json');
const REQUEST_TIMEOUT_MS = 180_000;

const DEFAULT_FIXTURE = new URL(
  '../eval/fixtures/chat-language-pairs.json',
  import.meta.url,
);
const FIXTURE = flag('--fixture');

const USAGE =
  'usage: npm run chat:probe -- [--base https://host] [--fixture questions.json] [--json out.json]';

class StopRun extends Error {}

function fail(reason) {
  console.error(`\n  FAIL  ${reason}\n`);
  throw new StopRun(reason);
}

/** Derived exactly as lib/auth/gate.ts derives it; reproduced rather than imported so
 *  this file stays a plain node script. If that derivation changes, this line changes. */
function sessionToken(password) {
  return createHash('sha256').update(`cognexa-v1:${password}`).digest('hex');
}

/**
 * Vercel's Deployment Protection answers every request to a protected preview with an
 * SSO redirect, which to a script is indistinguishable from the app failing to answer.
 * `VERCEL_AUTOMATION_BYPASS_SECRET` is the platform's own escape hatch. Present, the
 * header goes out; absent, nothing is added, so localhost is unaffected. Read from the
 * environment and never printed.
 */
const BYPASS_SECRET = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;

function requestHeaders(cookie) {
  return {
    'content-type': 'application/json',
    cookie: `cognexa_session=${cookie}`,
    ...(BYPASS_SECRET ? { 'x-vercel-protection-bypass': BYPASS_SECRET } : {}),
  };
}

// ------------------------------------------------------------------ the recording

/** Consume the WHOLE stream — unlike chat:ttft, which stops at the first token. */
async function readWholeStream(body, t0) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  const frames = [];
  let buf = '';
  let text = '';
  let ttftMs = null;
  let firstByteMs = null;

  const consume = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data: ')) return;
    const payload = trimmed.slice(6);
    if (payload === '[DONE]') return;
    let frame;
    try {
      frame = JSON.parse(payload);
    } catch {
      return; // not a complete JSON line yet, or not JSON at all
    }
    frames.push(frame);
    if (frame?.type === 'text-delta') {
      if (ttftMs === null) ttftMs = performance.now() - t0;
      text += frame.delta ?? frame.text ?? '';
    }
  };

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        for (const line of buf.split('\n')) consume(line);
        break;
      }
      if (firstByteMs === null) firstByteMs = performance.now() - t0;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? ''; // the tail may be a partial line — keep it
      for (const line of lines) consume(line);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  return { frames, text, ttftMs, firstByteMs, totalMs: performance.now() - t0 };
}

async function probe(cookie, entry) {
  const t0 = performance.now();
  let res;
  try {
    res = await fetch(`${BASE}/api/chat`, {
      method: 'POST',
      headers: requestHeaders(cookie),
      body: JSON.stringify({
        messages: [{ id: '1', role: 'user', parts: [{ type: 'text', text: entry.question }] }],
        // SCOPE-05. Required by /api/chat as of 06-05. A fixture may pin its own scope;
        // absent that, the probe runs at the firm-wide tier, which is where 06-02's
        // backfill put every existing document. `documentIds` is NOT sent: D-01 removed
        // it from this route, so a fixture carrying one would be silently ignored, and a
        // measurement taken on a configuration other than the one it claims is worse than
        // no measurement.
        clientScope: entry.clientScope ?? { kind: 'shared' },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    return { status: 0, transportError: `request failed: ${err?.message ?? err}` };
  }

  const header = res.headers.get('x-cognexa-generation');
  if (res.status !== 200 || !res.body) {
    return {
      status: res.status,
      header,
      transportError: String(await res.text())
        .replace(/\s+/g, ' ')
        .slice(0, 400),
    };
  }

  const { frames, text, ttftMs, firstByteMs, totalMs } = await readWholeStream(res.body, t0);
  const citations = frames.find((f) => f?.type === 'data-citations')?.data ?? [];
  const refusal = frames.find((f) => f?.type === 'data-refusal')?.data ?? null;
  const errorFrame = frames.find((f) => f?.type === 'error') ?? null;

  /** The markers the model actually emitted, and whether each one resolves. An ordinal
   *  outside 1..N is the hallucination case the rehype plugin drops at render time —
   *  recorded here so a live occurrence is visible rather than silently swallowed. */
  const markers = [...text.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
  const unresolved = markers.filter((n) => n < 1 || n > citations.length);

  return {
    status: res.status,
    header,
    ttftMs: ttftMs === null ? null : Math.round(ttftMs),
    firstByteMs: firstByteMs === null ? null : Math.round(firstByteMs),
    totalMs: Math.round(totalMs),
    outcome: text.length > 0 ? 'answered' : refusal ? 'refused' : 'unclear',
    gate: refusal?.gate === 'no-match' ? 'gate1' : refusal?.gate === 'abstained' ? 'gate2' : null,
    answer: text,
    markers,
    unresolvedMarkers: unresolved,
    citations,
    errorFrame,
    frameTypes: [...new Set(frames.map((f) => f?.type ?? '?'))],
  };
}

// ------------------------------------------------------------------------ main

async function main() {
  const password = process.env.APP_PASSWORD;
  if (!password) fail(`APP_PASSWORD is not set (checked the environment and .env.local).\n        ${USAGE}`);

  const fixtureUrl = FIXTURE ? resolvePath(process.cwd(), FIXTURE) : DEFAULT_FIXTURE;
  let fixture;
  try {
    fixture = JSON.parse(readFileSync(fixtureUrl, 'utf8'));
  } catch (err) {
    fail(`could not read the fixture: ${err?.message ?? err}\n        ${USAGE}`);
  }
  const entries = fixture.questions ?? fixture;
  if (!Array.isArray(entries) || entries.length === 0) fail('the fixture holds no questions');

  console.log(`\nchat:probe — recording ${entries.length} question(s) against ${BASE}\n`);
  if (!BYPASS_SECRET && BASE.startsWith('https://')) {
    console.log('  NOTE: VERCEL_AUTOMATION_BYPASS_SECRET is not set. If the deployment is');
    console.log('        protected, every request below is answered by an SSO redirect and\n');
  }

  const cookie = sessionToken(password);
  const records = [];

  for (const entry of entries) {
    const r = await probe(cookie, entry);
    records.push({ ...entry, ...r });

    console.log(`  ── ${entry.id} · ${entry.pair ?? ''}`);
    console.log(`     q: ${entry.question}`);
    if (r.transportError) {
      console.log(`     TRANSPORT ERROR (status ${r.status}): ${r.transportError}`);
      continue;
    }
    console.log(
      `     status ${r.status} · header ${r.header} · ${r.outcome}${r.gate ? ` via ${r.gate}` : ''}` +
        ` · ttft ${r.ttftMs ?? '—'} ms · total ${r.totalMs} ms`,
    );
    if (r.citations.length > 0) {
      console.log(
        `     citations (${r.citations.length}): ` +
          r.citations
            .map((c) => `[${c.ordinal}] ${c.documentTitle} p.${c.pageFrom ?? '—'}`)
            .join(' | '),
      );
    }
    if (r.markers.length > 0) {
      console.log(
        `     markers emitted: ${r.markers.join(', ')}` +
          (r.unresolvedMarkers.length > 0
            ? `  ⚠ UNRESOLVED: ${r.unresolvedMarkers.join(', ')}`
            : ' (all resolve)'),
      );
    }
    if (r.answer) console.log(`     answer:\n${r.answer.replace(/^/gm, '       ')}`);
    if (r.errorFrame) console.log(`     ERROR FRAME: ${JSON.stringify(r.errorFrame).slice(0, 400)}`);
    console.log('');
  }

  const answered = records.filter((r) => r.outcome === 'answered').length;
  const refused = records.filter((r) => r.outcome === 'refused').length;
  const broken = records.filter((r) => r.transportError).length;
  console.log(`  ${answered} answered · ${refused} refused · ${broken} transport failures\n`);
  console.log('  This script ASSERTS NOTHING. Correctness, answer language and the four');
  console.log('  injection observations are judgements made against the text above.\n');

  if (JSON_OUT) {
    const out = resolvePath(process.cwd(), JSON_OUT);
    writeFileSync(
      out,
      `${JSON.stringify({ base: BASE, ranAt: new Date().toISOString(), records }, null, 2)}\n`,
    );
    console.log(`  wrote ${JSON_OUT}\n`);
  }

  if (broken > 0) {
    process.exitCode = 1;
    fail(`${broken} question(s) never reached the route`);
  }
}

try {
  await main();
} catch (err) {
  if (!(err instanceof StopRun)) {
    process.exitCode = 1;
    console.error(err);
  }
}

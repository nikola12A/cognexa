#!/usr/bin/env node
/**
 * chat:ttft — Success Criterion 2 as a distribution, measured on the first TOKEN (D-22).
 *
 *   npm run chat:ttft                                        defaults to http://localhost:3000
 *   npm run chat:ttft -- --base https://x.vercel.app          the deployed URL
 *   npm run chat:ttft -- --base https://x --runs 10           default is 10 (9 measured + 1 warm-up)
 *   npm run chat:ttft -- --json out/ttft.json                 the machine record
 *   npm run chat:ttft -- --self-test                          offline proof of the SSE parsing
 *
 * WHY THE FIRST BYTE IS NOT THE ANSWER.
 * Success Criterion 2 says the first token arrives in under two seconds on the deployed URL.
 * D-21 makes app/api/chat/route.ts write every citation to the stream BEFORE the model is
 * even called — that ordering is the feature. So the first BYTE of the response arrives
 * almost immediately whether or not generation is fast, and a first-byte measurement
 * satisfies the criterion trivially while proving nothing at all. This script therefore
 * stops the clock at the first `text-delta` frame, and reports the first-byte number
 * alongside it purely so the size of the gap is visible rather than argued about.
 *
 * WHY THE FIRST RUN IS DISCARDED.
 * A cold serverless function is not what the criterion is about; "on the deployed URL" is not
 * "on a cold start". Run 1 is a warm-up and is excluded from every statistic, which is stated
 * in the output so nobody has to read this file to know it.
 *
 * WHY THE ABSTENTION READOUT IS IN THIS SCRIPT AND NOT IN chat:refusal.
 * The two answer different questions. chat:refusal asserts a hard requirement. This reports
 * whether pinning the reasoning effort to its lowest setting — the change that makes the
 * sub-2 s number reachable at all — cost abstention quality. Shipping the lowest effort
 * setting is a genuine tradeoff and 04-RESEARCH.md
 * Open Questions 1 says to measure it rather than pick it blind, which means the latency
 * number and the abstention number have to come out of the SAME run or they are not about the
 * same configuration.
 *
 * NO FORCED PROCESS-EXIT CALL APPEARS IN THIS FILE — only `process.exitCode` plus a throw.
 * Phase 3 measured the reason: on Node 24 / Windows, forcing the process down while a
 * keep-alive socket is mid-close aborts libuv and the SHELL SEES 127, not the code we asked
 * for. Throwing lets the loop drain and the shell sees 1.
 *
 * Plain `node`, no `--import` hook, no TypeScript import — that is what makes it runnable
 * against a deployed URL from any shell, which is what the criterion asks for.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

// ---------------------------------------------------------------- env + setup
// Copied from scripts/chat-refusal-verify.mjs rather than imported: each script in this repo
// is standalone so it can be handed to any shell on its own.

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
const RUNS = Number(flag('--runs') ?? 10);
const JSON_OUT = flag('--json');
const SELF_TEST = argv.includes('--self-test');
const REQUEST_TIMEOUT_MS = 120_000;

/** Success Criterion 2, in milliseconds. Asserted, not merely reported. */
const TTFT_CRITERION_MS = 2000;

const FIXTURE_URL = new URL(
  '../eval/fixtures/chat-unanswerable.json',
  import.meta.url,
);

const USAGE = 'usage: npm run chat:ttft -- [--base https://host] [--runs 10] [--json out.json] [--self-test]';

/** Refusals throw instead of forcing the process down — see the docblock. */
class StopRun extends Error {}

function fail(reason) {
  console.error(`\n  FAIL  ${reason}\n`);
  throw new StopRun(reason);
}

/** Derived exactly as lib/auth/gate.ts derives it; reproduced rather than imported so this
 *  file stays a plain node script. If that derivation changes, this line changes with it. */
function sessionToken(password) {
  return createHash('sha256').update(`cognexa-v1:${password}`).digest('hex');
}

// ------------------------------------------------------------------ the measurement

/**
 * Consume an SSE body until the first `text-delta` frame, or until the stream ends.
 *
 * Split out from the fetch so `--self-test` can drive it with a recorded frame sequence and
 * prove the parsing without a model, a key or a network. Two edge cases it has to survive,
 * both exercised by the self-test:
 *   - a `data: ` line split across two network chunks (the parse must not lose the frame);
 *   - a stream that ends with no token at all (a refusal), where the honest answer is `null`
 *     and NOT the time of some other frame.
 */
async function readUntilFirstTextDelta(body, t0) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  const frames = [];
  let buf = '';
  let ttftMs = null;
  let firstByteMs = null;
  let endMs = null;

  const consume = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data: ')) return false;
    const payload = trimmed.slice(6);
    if (payload === '[DONE]') return false;
    let frame;
    try {
      frame = JSON.parse(payload);
    } catch {
      return false; // not a complete JSON line yet, or not JSON at all
    }
    frames.push(frame);
    return frame?.type === 'text-delta';
  };

  try {
    while (ttftMs === null) {
      const { value, done } = await reader.read();
      if (done) {
        endMs = performance.now() - t0;
        // Flush whatever complete line is left in the tail.
        for (const line of buf.split('\n')) consume(line);
        buf = '';
        break;
      }
      if (firstByteMs === null) firstByteMs = performance.now() - t0;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? ''; // the tail may be a partial line — keep it for the next read
      for (const line of lines) {
        if (consume(line)) {
          ttftMs = performance.now() - t0;
          break;
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  return { ttftMs, firstByteMs, endMs, frames };
}

/** answered | refused | unclear, from the frames that were actually seen. */
function outcomeOf(frames) {
  const refusal = frames.find((f) => f?.type === 'data-refusal');
  const sawDelta = frames.some((f) => f?.type === 'text-delta');
  if (sawDelta) return 'answered';
  if (refusal) return 'refused';
  return 'unclear';
}

function gateOf(frames) {
  const gate = frames.find((f) => f?.type === 'data-refusal')?.data?.gate ?? null;
  if (gate === 'no-match') return 'gate1';
  if (gate === 'abstained') return 'gate2';
  return null;
}

/**
 * Vercel's Deployment Protection answers every request to a protected preview with an
 * SSO redirect. To a script that is invisible: no error, just a 302 to a login page it
 * will never pass — indistinguishable from the app failing to answer, and it would land
 * here as a missing first token rather than as a transport problem.
 *
 * `VERCEL_AUTOMATION_BYPASS_SECRET` is the platform's own escape hatch for automation.
 * Present, the header goes out; absent, nothing is added, so localhost and an
 * unprotected production URL are unaffected. Read from the environment (loadEnvLocal
 * above puts .env.local there) and never printed.
 */
const BYPASS_SECRET = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;

function requestHeaders(cookie) {
  return {
    'content-type': 'application/json',
    cookie: `cognexa_session=${cookie}`,
    ...(BYPASS_SECRET ? { 'x-vercel-protection-bypass': BYPASS_SECRET } : {}),
  };
}

async function askTimed(cookie, question) {
  const t0 = performance.now();
  let res;
  try {
    res = await fetch(`${BASE}/api/chat`, {
      method: 'POST',
      headers: requestHeaders(cookie),
      body: JSON.stringify({
        messages: [{ id: '1', role: 'user', parts: [{ type: 'text', text: question }] }],
        // SCOPE-05. Required by /api/chat as of 06-05 — an absent scope is a 400, so this
        // is not a default being restated, it is the measurement declaring what it ran at.
        clientScope: { kind: 'shared' },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    return {
      status: 0,
      header: null,
      headersMs: performance.now() - t0,
      firstByteMs: null,
      ttftMs: null,
      outcome: 'error',
      gate: null,
      detail: `request failed: ${err?.message ?? err}`,
    };
  }
  const headersMs = performance.now() - t0;
  const header = res.headers.get('x-cognexa-generation');
  if (res.status !== 200 || !res.body) {
    const text = await res.text();
    return {
      status: res.status,
      header,
      headersMs,
      firstByteMs: null,
      ttftMs: null,
      outcome: 'error',
      gate: null,
      detail: String(text).replace(/\s+/g, ' ').slice(0, 240),
    };
  }
  const { ttftMs, firstByteMs, endMs, frames } = await readUntilFirstTextDelta(res.body, t0);
  return {
    status: res.status,
    header,
    headersMs,
    firstByteMs,
    ttftMs,
    endMs,
    outcome: outcomeOf(frames),
    gate: gateOf(frames),
    frames: frames.map((f) => f?.type ?? '?'),
    detail: null,
  };
}

// ------------------------------------------------------------------- statistics

/** Nearest-rank percentile over an ascending array. Identical to eval-retrieval.mjs. */
function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx];
}

function stats(values) {
  const xs = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (xs.length === 0) return null;
  return {
    n: xs.length,
    min: xs[0],
    median: percentile(xs, 0.5),
    p90: percentile(xs, 0.9),
    max: xs[xs.length - 1],
  };
}

const ms = (v) => (v === null || v === undefined ? '    —' : `${Math.round(v)}`.padStart(5));

const SC2_NOTE =
  'SC-2 is measured on ttftMs. firstByteMs is shown only to demonstrate the gap: sources stream\n' +
  '  before tokens by design (D-21), so a first-byte measurement satisfies the criterion trivially\n' +
  '  and proves nothing.';

const TTFT_DIAGNOSIS = [
  '      FIRST THING TO CHECK: providerOptions.openai in app/api/chat/route.ts must contain',
  "      reasoningEffort: 'none'. This model family reasons by default, and the reasoning is",
  '      billed and timed AHEAD of the first visible token with its summary omitted — so the',
  '      latency is invisible in the stream and looks exactly like a network or cold-start problem.',
  "      Do NOT 'fix' this by writing 'minimal': gpt-5.4-mini returns a 400 for that value on every",
  "      call (supported: 'none', 'low', 'medium', 'high', 'xhigh'), and the SDK's literal union",
  '      accepts it at compile time because that union is family-wide, not per-model. Sending it',
  '      does not slow the route down — it kills it, in both languages, for every question.',
  '      SECOND: confirm the call site is openai.chat(...) and not the bare callable. The bare',
  '      callable resolves to the Responses API, whose options schema accepts any string for',
  '      reasoningEffort, so a typo there silently restores the default effort level.',
  '      THIRD: compare against the retrieval time. If retrieval itself is over ~1s, the problem is',
  '      upstream of generation and /search will show it.',
].join('\n');

const ESCALATION_LADDER = [
  '  ESCALATION LADDER (04-RESEARCH.md, Open Questions 1) — no reasoning is a tradeoff, and',
  '  this is the number that decides whether it was the right one:',
  "    1. reasoningEffort: 'low'.",
  "    2. reasoningEffort: 'medium'.",
  "    3. reasoningEffort: 'high', then 'xhigh'. ('minimal' is NOT a rung: this model 400s on it.)",
  '  Measured 2026-08-22 BEFORE the swap, on the real prompt against real retrieved chunks, with',
  '  reasoningEffort OMITTED — which yields zero reasoning tokens exactly as the shipped',
  "  'none' does, but is NOT a measurement of 'none' and must not be quoted as one (see",
  '  04-RESEARCH.md § A-03): the abstention marker landed at position 0 on 18/18 replies with',
  '  0/14 false refusals, so step 1 was not needed. Local machine, NOT the deployed URL.',
  "  Re-measured live on 'none' through this route, same day, same caveat about the URL: 6/6",
  '  unanswerable refused via gate 2, 9/9 answerable controls answered, median TTFT 811 ms.',
].join('\n');

const MARKER_REMINDER =
  '  markerSeenLate is NOT surfaced over the wire, so this script cannot report it. Check the\n' +
  '  deployment logs for `[CHAT] abstention marker seen after position 0` — it means the model put\n' +
  '  the marker somewhere other than the very start, which the pump handles but the prompt should not\n' +
  '  be provoking.';

// ------------------------------------------------------------------- self-test

/** Build a ReadableStream that emits the given [delayMs, text] chunks, so the parser can be
 *  driven with a recorded frame sequence instead of a live model. */
function recordedStream(chunks) {
  const enc = new TextEncoder();
  let i = 0;
  return new ReadableStream({
    async pull(controller) {
      if (i >= chunks.length) {
        controller.close();
        return;
      }
      const [delayMs, text] = chunks[i++];
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      controller.enqueue(enc.encode(text));
    },
  });
}

const sse = (frame) => `data: ${JSON.stringify(frame)}\n\n`;

/**
 * Offline proof that the measurement is a measurement.
 *
 * A credential now exists — generation and embeddings share one — so a real TTFT number is
 * finally obtainable. It has still never been measured against the DEPLOYED URL, which is what
 * Success Criterion 2 actually says. What this self-test proves is independent of either fact:
 * the parser stops at the right frame, survives a frame split across network chunks, and
 * reports `null` rather than a convenient substitute when no token ever arrives. Those are the
 * three ways a latency script silently starts reporting a number that is not what it claims.
 */
async function selfTest() {
  console.log('\nchat:ttft --self-test — SSE parsing, offline, with no model and no key\n');
  let bad = 0;
  const check = (name, ok, detail) => {
    if (!ok) bad += 1;
    console.log(`  ${ok ? 'ok  ' : 'BAD '} ${name}${detail ? `\n        ${detail}` : ''}`);
  };

  // 1. An answered turn: sources first (D-21), then a token 300 ms later.
  {
    const t0 = performance.now();
    const r = await readUntilFirstTextDelta(
      recordedStream([
        [0, sse({ type: 'start', messageMetadata: { generation: 'ran' } })],
        [0, sse({ type: 'source-document', sourceId: 'a', mediaType: 'text/plain', title: 't' })],
        [0, sse({ type: 'data-citations', data: [] })],
        [300, sse({ type: 'text-start', id: '0' }) + sse({ type: 'text-delta', id: '0', delta: 'Съгласно [1]' })],
        [0, sse({ type: 'text-end', id: '0' }) + sse({ type: 'finish' })],
      ]),
      t0,
    );
    check(
      'answered turn: the clock stops at text-delta, not at the first byte',
      r.ttftMs !== null && r.firstByteMs !== null && r.ttftMs >= 250 && r.firstByteMs < 250,
      `ttftMs=${Math.round(r.ttftMs)} firstByteMs=${Math.round(r.firstByteMs)} — the 300 ms gap is` +
        ' visible in ttftMs and absent from firstByteMs, which is the whole point of D-22',
    );
    check('answered turn classifies as answered', outcomeOf(r.frames) === 'answered', `outcome=${outcomeOf(r.frames)}`);
  }

  // 2. A frame split across two network chunks — the classic way a naive parser loses a frame.
  {
    const whole = sse({ type: 'text-delta', id: '0', delta: 'x' });
    const cut = Math.floor(whole.length / 2);
    const t0 = performance.now();
    const r = await readUntilFirstTextDelta(
      recordedStream([
        [0, sse({ type: 'start' })],
        [0, whole.slice(0, cut)],
        [120, whole.slice(cut)],
      ]),
      t0,
    );
    check(
      'a text-delta split across two chunks is still detected, and timed at the SECOND chunk',
      r.ttftMs !== null && r.ttftMs >= 100,
      `ttftMs=${r.ttftMs === null ? 'null' : Math.round(r.ttftMs)} (a parser that scored the first` +
        ' half would report ~0 and flatter the criterion)',
    );
  }

  // 3. A gate-2 refusal: no token ever arrives. The honest answer is null.
  {
    const t0 = performance.now();
    const r = await readUntilFirstTextDelta(
      recordedStream([
        [0, sse({ type: 'start', messageMetadata: { generation: 'ran' } })],
        [0, sse({ type: 'data-citations', data: [] })],
        [80, sse({ type: 'data-refusal', data: { gate: 'abstained' } })],
        [0, sse({ type: 'finish' }) + 'data: [DONE]\n\n'],
      ]),
      t0,
    );
    check(
      'a refusal reports ttftMs = null, never a substitute number',
      r.ttftMs === null && outcomeOf(r.frames) === 'refused' && gateOf(r.frames) === 'gate2',
      `ttftMs=${r.ttftMs} outcome=${outcomeOf(r.frames)} gate=${gateOf(r.frames)}`,
    );
  }

  // 4. A gate-1 refusal: the recorded keyless body from 04-08.
  {
    const t0 = performance.now();
    const r = await readUntilFirstTextDelta(
      recordedStream([
        [0, sse({ type: 'start', messageMetadata: { generation: 'skipped' } })],
        [0, sse({ type: 'data-refusal', data: { gate: 'no-match' } })],
        [0, sse({ type: 'finish', messageMetadata: { generation: 'skipped' } }) + 'data: [DONE]\n\n'],
      ]),
      t0,
    );
    check(
      'the gate-1 body recorded in 04-08 parses as a gate-1 refusal with no token',
      r.ttftMs === null && gateOf(r.frames) === 'gate1',
      `ttftMs=${r.ttftMs} gate=${gateOf(r.frames)}`,
    );
  }

  // 5. Statistics: a population with no measured value must NOT produce a number.
  {
    check(
      'stats() over an all-null population returns null rather than 0',
      stats([null, null, undefined]) === null && stats([5, 1, 3]).median === 3,
      `median of [1,3,5] = ${stats([5, 1, 3]).median} (nearest-rank)`,
    );
  }

  console.log('');
  if (bad > 0) fail(`${bad} self-test case(s) behaved unexpectedly`);
  console.log('  All self-test cases behaved as recorded. The parser stops at the first text-delta,');
  console.log('  survives a split frame, and refuses to invent a number when no token arrives.\n');
}

// ----------------------------------------------------------------------- main

async function main() {
  if (SELF_TEST) {
    await selfTest();
    return;
  }

  const password = process.env.APP_PASSWORD;
  if (!password) fail(`APP_PASSWORD is not set (checked the environment and .env.local).\n        ${USAGE}`);
  if (!Number.isInteger(RUNS) || RUNS < 2) {
    fail(`--runs must be an integer >= 2 (run 1 is the discarded warm-up), got ${RUNS}`);
  }

  let fixture;
  try {
    fixture = JSON.parse(readFileSync(FIXTURE_URL, 'utf8'));
  } catch (err) {
    fail(`could not read or parse the question set: ${err?.message ?? err}`);
  }
  const answerable = Array.isArray(fixture.answerable) ? fixture.answerable : [];
  const unanswerable = Array.isArray(fixture.unanswerable) ? fixture.unanswerable : [];
  if (answerable.length === 0) fail('the question set has no `answerable` controls to time');

  const cookie = sessionToken(password);

  console.log(`\nchat:ttft — Success Criterion 2 (D-22) against ${BASE}\n`);
  console.log(`  runs: ${RUNS} (run 1 is DISCARDED as a warm-up — a cold serverless function is not`);
  console.log('        what the criterion is about), alternating over the answerable controls\n');

  // --------------------------------------------------------------- timing runs
  const runs = [];
  for (let i = 0; i < RUNS; i++) {
    const q = answerable[i % answerable.length];
    const r = await askTimed(cookie, q.question);
    runs.push({ run: i + 1, warmup: i === 0, id: q.id, language: q.language, ...r });
  }

  const pad = (s, n) => String(s ?? '—').padEnd(n);
  console.log('  run  id        lang  status  header    ttftMs  firstByteMs  headersMs  outcome');
  console.log('  ---  --------  ----  ------  --------  ------  -----------  ---------  --------');
  for (const r of runs) {
    console.log(
      `  ${pad(r.run, 3)}  ${pad(r.id, 8)}  ${pad(r.language, 4)}  ${pad(r.status, 6)}  ` +
        `${pad(r.header, 8)}  ${ms(r.ttftMs)}   ${ms(r.firstByteMs)}        ${ms(r.headersMs)}      ` +
        `${r.outcome}${r.warmup ? '   (warm-up, discarded)' : ''}`,
    );
  }
  console.log('');
  for (const r of runs.filter((x) => x.detail)) {
    console.log(`  run ${r.run}: ${r.detail}`);
  }
  if (runs.some((r) => r.detail)) console.log('');

  const measured = runs.filter((r) => !r.warmup);
  const ttftStats = stats(measured.map((r) => r.ttftMs));
  const fbStats = stats(measured.map((r) => r.firstByteMs));

  console.log('  metric        n    min   median    p90    max');
  console.log('  -----------  ---  -----  ------  -----  -----');
  const row = (label, s) =>
    console.log(
      `  ${pad(label, 11)}  ${pad(s?.n ?? 0, 3)}  ${ms(s?.min)}  ${ms(s?.median)}   ${ms(s?.p90)}  ${ms(s?.max)}`,
    );
  row('ttftMs', ttftStats);
  row('firstByteMs', fbStats);
  console.log('');
  console.log(`  ${SC2_NOTE}\n`);

  // ------------------------------------------------------- abstention readout
  console.log('  --- abstention quality at the lowest reasoning effort (04-RESEARCH.md Open Questions 1) ---\n');
  const replays = [];
  for (const q of unanswerable) {
    const r = await askTimed(cookie, q.question);
    replays.push({ id: q.id, language: q.language, ...r });
  }
  const refusedRows = replays.filter((r) => r.outcome === 'refused');
  const g1 = replays.filter((r) => r.gate === 'gate1').length;
  const g2 = replays.filter((r) => r.gate === 'gate2').length;
  const byLang = (lang) => {
    const rows = replays.filter((r) => r.language === lang);
    return `${rows.filter((r) => r.outcome === 'refused').length}/${rows.length}`;
  };
  console.log(
    `  abstention: ${refusedRows.length}/${replays.length} refused (${g1} gate 1, ${g2} gate 2) — ` +
      `bg ${byLang('bg')}, en ${byLang('en')}`,
  );
  for (const r of replays.filter((x) => x.outcome !== 'refused')) {
    console.log(`    ${r.id} (${r.language}): ${r.outcome}${r.detail ? ` — ${r.detail}` : ''}`);
  }
  console.log('');
  if (refusedRows.length < replays.length) {
    console.log(`${ESCALATION_LADDER}\n`);
  }
  console.log(`${MARKER_REMINDER}\n`);

  // -------------------------------------------------------------------- output
  if (JSON_OUT) {
    const out = {
      script: 'chat:ttft',
      base: BASE,
      ranAt: new Date().toISOString(),
      criterionMs: TTFT_CRITERION_MS,
      warmupDiscarded: true,
      ttftMs: ttftStats,
      firstByteMs: fbStats,
      abstention: {
        total: replays.length,
        refused: refusedRows.length,
        gate1: g1,
        gate2: g2,
        bg: byLang('bg'),
        en: byLang('en'),
      },
      runs,
      replays,
    };
    writeFileSync(resolvePath(process.cwd(), JSON_OUT), `${JSON.stringify(out, null, 2)}\n`, 'utf8');
    console.log(`  wrote ${JSON_OUT}\n`);
  }

  // ----------------------------------------------------------- the assertion
  if (!ttftStats) {
    // NOT MEASURED is not PASSED. An unmeasured criterion that exits 0 is the single easiest
    // way for a latency claim to become folklore.
    const keyless = runs.some((r) => r.status === 502 && /OPENAI_API_KEY/.test(r.detail ?? ''));
    fail(
      `NOT MEASURED — no text-delta frame was observed in any of the ${measured.length} measured runs, ` +
        'so there is no time-to-first-token number to compare against the criterion.\n' +
        (keyless
          ? '        CAUSE: OPENAI_API_KEY is not set or was refused, so the route returns 502 before\n' +
            '        any token can exist. The same credential serves embeddings, so a missing variable\n' +
            '        usually fails inside retrieval first. Set it in .env.local (local) or in the\n' +
            '        Vercel project (deployed) and re-run.\n'
          : '        Check the run table above: a status other than 200, or an outcome of "refused",\n' +
            '        means the answerable controls stopped retrieving and the question set needs revisiting.\n'),
    );
  }
  if (ttftStats.median >= TTFT_CRITERION_MS) {
    console.error(
      `\nFAIL  median TTFT ${Math.round(ttftStats.median)} ms exceeds the ${TTFT_CRITERION_MS} ms criterion.\n` +
        `${TTFT_DIAGNOSIS}\n`,
    );
    fail(`median TTFT ${Math.round(ttftStats.median)} ms >= ${TTFT_CRITERION_MS} ms`);
  }

  console.log(
    `  ✔ median TTFT ${Math.round(ttftStats.median)} ms over ${ttftStats.n} measured runs ` +
      `(warm-up discarded) is under the ${TTFT_CRITERION_MS} ms criterion.\n`,
  );
}

main().catch((err) => {
  if (!(err instanceof StopRun)) {
    console.error('\n  FAIL  chat:ttft aborted');
    console.error(`        ${err?.message ?? err}`);
    if (err?.cause) console.error('        cause:', err.cause);
  }
  // Setting the code and letting the loop drain is what makes the shell see 1 instead of 127.
  process.exitCode = 1;
});

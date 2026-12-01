import test from 'node:test';
import assert from 'node:assert/strict';
import { createUIMessageStream, isStepCount, streamText } from 'ai';
import { MockLanguageModelV4, simulateReadableStream } from 'ai/test';
import { pumpWithAbstentionGate } from '../lib/rag/chat/pump.ts';
import { CHAT_ABSTENTION_MARKER } from '../lib/rag/config.ts';
import { warehouseTools } from '../lib/warehouse/server/chat-tools.ts';
import * as D from '../lib/warehouse/demo-data.ts';

/**
 * The chat route's tool loop, end to end, with a scripted model instead of the network:
 * step 1 calls a warehouse tool, step 2 writes the answer. Proves that the gate-2 pump
 * survives a multi-step stream (text only arrives after the tool round), that the
 * tool really executes against the snapshot and reports its page as a source, and that
 * an abstention after a tool round is still caught at position 0.
 */
const S = {
  companies: D.DEMO_COMPANIES, warehouses: D.DEMO_WAREHOUSES, counterparties: D.DEMO_COUNTERPARTIES,
  articles: D.DEMO_ARTICLES, invoices: D.DEMO_INVOICES, issues: D.DEMO_ISSUES,
};
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const finish = (unified) => ({ type: 'finish', finishReason: { unified, raw: unified }, usage });

function scripted(answer) {
  let call = 0;
  const seen = [];
  const model = new MockLanguageModelV4({
    doStream: async (opts) => {
      call += 1;
      seen.push(opts);
      const chunks = call === 1
        ? [{ type: 'stream-start', warnings: [] }, { type: 'tool-call', toolCallId: 't1', toolName: 'sklad_nalichnosti', input: JSON.stringify({ search: 'прясно мляко' }) }, finish('tool-calls')]
        : [{ type: 'stream-start', warnings: [] }, { type: 'text-start', id: 'a' }, ...answer.map((delta) => ({ type: 'text-delta', id: 'a', delta })), { type: 'text-end', id: 'a' }, finish('stop')];
      return { stream: simulateReadableStream({ chunks }) };
    },
  });
  return { model, seen };
}

async function run(answer) {
  const { model, seen } = scripted(answer);
  const sources = [];
  const parts = [];
  let outcome;
  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      const result = streamText({ model, prompt: 'Колко прясно мляко имаме?', tools: warehouseTools(S, (s) => sources.push(s)), stopWhen: isStepCount(5) });
      outcome = (await pumpWithAbstentionGate(result, writer, CHAT_ABSTENTION_MARKER)).outcome;
    },
  });
  for await (const p of stream) parts.push(p);
  return { parts, outcome, sources, seen };
}

test('tool round then answer: the answer streams, the tool ran on real data, its page is a source', async (t) => {
  // The demo milk batch expires 2026-11-30; pin the clock before it, or the 250 sellable
  // become "expired" and this test starts failing on a calendar date.
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-20T10:00:00Z') });
  const { parts, outcome, sources, seen } = await run(['Имаме ', '250 бр.']);
  assert.equal(outcome, 'answer');
  const text = parts.filter((p) => p.type === 'text-delta').map((p) => p.delta).join('');
  assert.equal(text, 'Имаме 250 бр.');
  assert.deepEqual(sources, [{ label: 'Склад → Наличности', href: '/warehouse/stock' }]);
  // The second model call received the tool's result — the numbers the answer may use.
  const toolMsg = JSON.stringify(seen[1].prompt);
  assert.ok(toolMsg.includes('МЛК-001') && toolMsg.includes('"sellable":250'));
  assert.equal(seen.length, 2);
});

test('abstention after a tool round is still caught as a refusal', async () => {
  const { parts, outcome } = await run([CHAT_ABSTENTION_MARKER]);
  assert.equal(outcome, 'refusal');
  assert.ok(parts.some((p) => p.type === 'data-refusal'));
  assert.ok(!parts.some((p) => p.type === 'text-delta'));
});

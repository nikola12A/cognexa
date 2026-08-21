/**
 * Unit tests for lib/rag/chat/marker.ts — Gate 2, the abstention-marker prefix
 * state machine.
 *
 * FOR BULGARIAN THIS IS THE ONLY NET. 03-RESULTS.md §3 measured the answerable and
 * unanswerable similarity populations as INVERTED (unanswerable median top-1 0.3862
 * against answerable 0.3413), so the SQL floor essentially never fires on a Bulgarian
 * question. That is why this logic is a separate pure module with its own test rather
 * than one line at the end of a route handler.
 *
 * The module takes the marker as a PARAMETER, so most cases here drive it with a short
 * synthetic marker — that proves the machine rather than a tuned constant — and at
 * least one case runs the real '[[NO_ANSWER_IN_DOCS]]' end to end.
 *
 * No API key, no network, no SDK.
 *
 * Run via `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createAbstentionState,
  pushDelta,
  finishStream,
} from '../lib/rag/chat/marker.ts';

/** The production marker, written out rather than imported: the module under test
 *  must not depend on the constant, and neither must this test. */
const REAL_MARKER = '[[NO_ANSWER_IN_DOCS]]';
/** A short synthetic marker for the split-delta and divergence cases. */
const SHORT = '[[NO]]';

/**
 * The route handler's pump, reduced to what can be asserted: feed every delta
 * through the machine, reassemble whatever it told us to write, and finish.
 */
function run(deltas, marker) {
  const state = createAbstentionState();
  const actions = [];
  let text = '';
  let opened = false;
  for (const delta of deltas) {
    const action = pushDelta(state, delta, marker);
    actions.push(action);
    if (action.action === 'open') {
      opened = true;
      text += action.text;
    } else if (action.action === 'emit') {
      text += action.text;
    }
  }
  const last = finishStream(state, marker);
  actions.push(last);
  if (last.action === 'open') {
    opened = true;
    text += last.text;
  }
  return { state, actions, text, opened };
}

// --- Refusal -----------------------------------------------------------------

test('an exact marker in the first delta decides refusal and emits nothing', () => {
  const state = createAbstentionState();
  assert.deepEqual(pushDelta(state, REAL_MARKER, REAL_MARKER), { action: 'refuse' });
  assert.equal(state.decision, 'refusal');
  assert.equal(state.buffer, '');
});

test('leading whitespace is tolerated before the marker', () => {
  // Models open with a newline more often than not.
  const { state, text } = run(['\n  ' + REAL_MARKER + ' няма отговор в документите.'], REAL_MARKER);
  assert.equal(state.decision, 'refusal');
  assert.equal(text, '', 'a refusal must reach the UI as zero characters of prose');
});

test('a marker split across three deltas still decides refusal', () => {
  const state = createAbstentionState();
  assert.deepEqual(pushDelta(state, '[[NO_', REAL_MARKER), { action: 'buffer' });
  assert.deepEqual(pushDelta(state, 'ANSWER_IN', REAL_MARKER), { action: 'buffer' });
  assert.deepEqual(pushDelta(state, '_DOCS]]', REAL_MARKER), { action: 'refuse' });
  assert.equal(state.decision, 'refusal');
});

test('every delta after a decided refusal is dropped', () => {
  // The model routinely keeps talking after the marker. None of it may reach the UI.
  const { state, actions, text } = run(
    [REAL_MARKER, ' Съжалявам, ', 'но в предоставените документи няма такава информация.'],
    REAL_MARKER,
  );
  assert.equal(state.decision, 'refusal');
  assert.deepEqual(actions, [
    { action: 'refuse' },
    { action: 'drop' },
    { action: 'drop' },
    { action: 'drop' },
  ]);
  assert.equal(text, '');
});

test('the refusal path emits the empty string end to end', () => {
  const { text, opened } = run(['\n', REAL_MARKER, ' няма данни'], REAL_MARKER);
  assert.equal(text, '');
  assert.equal(opened, false, 'no text part may ever be opened on a refusal');
});

// --- Answer ------------------------------------------------------------------

test('a normal Bulgarian answer decides on the FIRST delta and opens with it', () => {
  const state = createAbstentionState();
  assert.deepEqual(pushDelta(state, 'Срокът', REAL_MARKER), {
    action: 'open',
    text: 'Срокът',
  });
  assert.equal(state.decision, 'answer');
  // The whole point: the buffering cost is bounded by the marker length, and a real
  // answer diverges on character one, so nothing is held back at all.
  assert.equal(state.buffer, '');
});

test('a strict prefix of the marker keeps buffering', () => {
  const state = createAbstentionState();
  assert.deepEqual(pushDelta(state, '[[', SHORT), { action: 'buffer' });
  assert.equal(state.decision, 'pending');
  assert.equal(state.buffer, '[[');
});

test('a prefix that then diverges opens with the full buffer intact', () => {
  const { state, actions, text } = run(['[[NO', 'PE]]'], SHORT);
  assert.equal(state.decision, 'answer');
  assert.deepEqual(actions[0], { action: 'buffer' });
  assert.deepEqual(actions[1], { action: 'open', text: '[[NOPE]]' });
  assert.equal(text, '[[NOPE]]', 'nothing held back may be lost when the prefix diverges');
});

test('the answer path emits exactly the concatenated deltas — nothing lost, nothing duplicated', () => {
  const deltas = [
    'Срокът на договора е ',
    '12 (дванадесет) месеца',
    ', считано от датата на подписването му [1].',
  ];
  const { state, text, opened } = run(deltas, REAL_MARKER);
  assert.equal(state.decision, 'answer');
  assert.equal(opened, true);
  assert.equal(text, deltas.join(''));
});

test('an answer that opens with a bracket but is not the marker round-trips too', () => {
  const deltas = ['[', '[1] Според документа ', 'плащането е месечно.'];
  const { text } = run(deltas, REAL_MARKER);
  assert.equal(text, deltas.join(''));
});

// --- finishStream ------------------------------------------------------------

test('finishStream flushes a leftover buffer that never resolved', () => {
  // A model that emitted only a strict prefix of the marker and then stopped must
  // not have its text vanish.
  const state = createAbstentionState();
  assert.deepEqual(pushDelta(state, '[[N', SHORT), { action: 'buffer' });
  assert.deepEqual(finishStream(state, SHORT), { action: 'open', text: '[[N' });
  assert.equal(state.decision, 'answer');
  assert.equal(state.buffer, '');
});

test('finishStream emits nothing once the decision is already made', () => {
  const answered = createAbstentionState();
  pushDelta(answered, 'Отговорът е да.', REAL_MARKER);
  assert.deepEqual(finishStream(answered, REAL_MARKER), { action: 'drop' });

  const refused = createAbstentionState();
  pushDelta(refused, REAL_MARKER, REAL_MARKER);
  assert.deepEqual(finishStream(refused, REAL_MARKER), { action: 'drop' });

  const empty = createAbstentionState();
  assert.deepEqual(finishStream(empty, REAL_MARKER), { action: 'drop' });
});

// --- markerSeenLate ----------------------------------------------------------

test('an answer that QUOTES the marker later is not a refusal, but is recorded', () => {
  // `startsWith`, never a mid-string search: a mid-string search would let this
  // legitimate answer trigger a false refusal.
  const deltas = [
    'Моделът връща ',
    REAL_MARKER,
    ', когато документите не съдържат отговор.',
  ];
  const { state, text } = run(deltas, REAL_MARKER);
  assert.equal(state.decision, 'answer');
  assert.equal(text, deltas.join(''), 'the quoted marker must survive verbatim');
  assert.equal(state.markerSeenLate, true);
});

test('markerSeenLate is set even when the late marker is split across two deltas', () => {
  const { state, text } = run(['Отговорът е да. Виж [[N', 'O]] в текста.'], SHORT);
  assert.equal(state.decision, 'answer');
  assert.equal(state.markerSeenLate, true, 'the tail window must bridge the delta boundary');
  assert.equal(text, 'Отговорът е да. Виж [[NO]] в текста.');
});

test('markerSeenLate stays false for an ordinary answer', () => {
  const { state } = run(['Плащането е месечно ', 'до 10-о число [2].'], REAL_MARKER);
  assert.equal(state.markerSeenLate, false);
  assert.equal(state.decision, 'answer');
});

test('a fresh state starts pending, empty and unflagged', () => {
  assert.deepEqual(createAbstentionState(), {
    decision: 'pending',
    buffer: '',
    tail: '',
    markerSeenLate: false,
  });
});

test('the held-back buffer is never longer than the marker', () => {
  // The latency guarantee, asserted rather than asserted-in-prose.
  const state = createAbstentionState();
  for (const delta of ['[', '[N', 'O']) {
    pushDelta(state, delta, SHORT);
    assert.ok(
      state.buffer.length <= SHORT.length,
      `buffered ${state.buffer.length} chars against a ${SHORT.length}-char marker`,
    );
  }
});

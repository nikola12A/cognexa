/**
 * Gate 2 (D-02): the abstention marker, as a prefix state machine.
 *
 * The model is instructed to begin its reply with an exact ASCII marker when the
 * excerpts do not answer the question. The route handler pumps `result.stream` and
 * feeds each text delta through here; on a match it emits a refusal state instead of
 * text and suppresses the citation chips.
 *
 * FOR BULGARIAN THIS IS THE ONLY NET. 03-RESULTS.md §3 measured the answerable and
 * unanswerable score populations as inverted (unanswerable median top-1 0.3862 vs
 * answerable 0.3413), so the SQL floor essentially never fires on a Bulgarian question.
 * That is why this lives in its own pure module with its own test rather than inline in
 * a route handler.
 *
 * Latency: buffering is bounded by the marker's LENGTH, not by a round trip. A normal
 * answer diverges from the marker on its first character and flushes immediately, which
 * is what makes D-02 compatible with the sub-2s first-text-delta criterion.
 *
 * `startsWith`, never a mid-string search: a mid-string search would let a legitimate
 * answer that QUOTES the marker trigger a false refusal. A late occurrence is recorded
 * on `markerSeenLate` instead, which turns an unknown into a measurement without
 * changing behaviour (04-RESEARCH Open Question 2).
 *
 * The marker itself arrives as a parameter and is never imported here: config.ts stays
 * its single owner, and the test can drive this machine with a short synthetic marker
 * to prove the logic rather than a tuned constant. This module imports nothing at all,
 * which is also what keeps the streaming SDK out of it.
 */

export type AbstentionDecision = 'pending' | 'answer' | 'refusal';

export type AbstentionState = {
  decision: AbstentionDecision;
  /** Text held back while the prefix is still ambiguous. Never longer than the marker. */
  buffer: string;
  /** Tail of already-emitted text, kept so a marker split across deltas is still found.
   *  Bounded at marker.length - 1 characters. */
  tail: string;
  /** True once the marker has been seen at a position other than the start. Logged by
   *  the route handler; never changes behaviour. */
  markerSeenLate: boolean;
};

export type AbstentionAction =
  | { action: 'buffer' } // still ambiguous — write nothing
  | { action: 'refuse' } // marker matched at the start
  | { action: 'open'; text: string } // first flush: open the text part with this text
  | { action: 'emit'; text: string } // append to the open text part
  | { action: 'drop' }; // decided refusal — swallow the rest

export function createAbstentionState(): AbstentionState {
  return { decision: 'pending', buffer: '', tail: '', markerSeenLate: false };
}

export function pushDelta(
  state: AbstentionState,
  delta: string,
  marker: string,
): AbstentionAction {
  if (state.decision === 'refusal') return { action: 'drop' };

  if (state.decision === 'pending') {
    state.buffer += delta;
    const head = state.buffer.trimStart();
    if (head.startsWith(marker)) {
      state.decision = 'refusal';
      state.buffer = '';
      return { action: 'refuse' };
    }
    // Everything seen so far is still a strict prefix of the marker: keep waiting.
    if (head.length < marker.length && marker.startsWith(head)) {
      return { action: 'buffer' };
    }
    state.decision = 'answer';
    const text = state.buffer;
    state.buffer = '';
    noteLateMarker(state, text, marker);
    return { action: 'open', text };
  }

  noteLateMarker(state, delta, marker);
  return { action: 'emit', text: delta };
}

/** Call once after the model stream ends. A model that emitted only a strict prefix of
 *  the marker and then stopped would otherwise have its text vanish — vanishingly
 *  unlikely, one branch to prevent. */
export function finishStream(state: AbstentionState, _marker?: string): AbstentionAction {
  if (state.decision === 'pending' && state.buffer.length > 0) {
    state.decision = 'answer';
    const text = state.buffer;
    state.buffer = '';
    return { action: 'open', text };
  }
  return { action: 'drop' };
}

function noteLateMarker(state: AbstentionState, text: string, marker: string): void {
  if (state.markerSeenLate) return;
  const window = state.tail + text;
  if (window.includes(marker)) state.markerSeenLate = true;
  const keep = Math.max(marker.length - 1, 0);
  state.tail = window.slice(-keep);
}

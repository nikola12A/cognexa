import 'server-only';
import {
  APICallError,
  LoadAPIKeyError,
  type TextStreamPart,
  type ToolSet,
  type UIMessageStreamWriter,
} from 'ai';
import { MESSAGES } from '../messages';
import type { ChatMessage } from './types';
import { createAbstentionState, finishStream, pushDelta } from './marker';

/**
 * The minimum the pump needs from a generation result: something async-iterable that
 * yields the model's stream parts.
 *
 * Declared structurally rather than as the SDK's own result interface because that
 * interface takes three type parameters in the installed version and one of them
 * (the runtime-context parameter) is not re-exported from the package, so it cannot
 * be named here. Widening the parameter instead would have thrown away the very
 * type-checking `ChatMessage` exists to provide; this form keeps the writer strict
 * and still accepts a real generation result unchanged.
 */
type ModelPartStream<TOOLS extends ToolSet> = {
  stream: AsyncIterable<TextStreamPart<TOOLS>>;
};

/**
 * Gate 2 (D-02): pump the model stream through the abstention-marker state machine.
 *
 * PUMP, DO NOT FOLD THE MODEL STREAM INTO THE WRITER. Letting the writer absorb the
 * model stream wholesale is simpler but leaves no seam at which the marker can be
 * intercepted, and the absorbed stream applies its OWN default error handler — the
 * SSE frame comes back as "An error occurred." even when the outer
 * createUIMessageStream carries a custom handler, which replaces every Bulgarian
 * error string with an English default before it reaches the browser.
 *
 * Iterate `result.stream`, never the text-only projection of it. That projection's
 * own docstring records that error parts are not surfaced in it, and with the API key
 * removed it produced zero iterations and no throw (04-RESEARCH Pitfall 4a). Pumping
 * the projection would turn every generation failure into a silently empty answer
 * card, which is the phase's worst failure mode rendered as a bug.
 *
 * Returns whether the turn ended as an answer or a refusal, plus whether the marker
 * was seen at a position other than the start — an unknown converted into a log line
 * rather than into behaviour (04-RESEARCH Open Question 2).
 */
export async function pumpWithAbstentionGate<TOOLS extends ToolSet>(
  result: ModelPartStream<TOOLS>,
  writer: UIMessageStreamWriter<ChatMessage>,
  marker: string,
): Promise<{ outcome: 'answer' | 'refusal'; markerSeenLate: boolean }> {
  const state = createAbstentionState();
  const textId = 'answer';
  let opened = false;

  for await (const part of result.stream) {
    // Rethrown so createUIMessageStream's onError classifies it and the Bulgarian
    // copy survives all the way to the browser.
    if (part.type === 'error') throw part.error;
    if (part.type !== 'text-delta') continue;

    // The model part carries its text on `.text`; the UI chunk written below carries
    // it on `.delta`. Different shapes on purpose — the mismatch is a compile error
    // only because the writer is typed with ChatMessage.
    const action = pushDelta(state, part.text, marker);
    if (action.action === 'buffer' || action.action === 'drop') continue;
    if (action.action === 'refuse') {
      writer.write({ type: 'data-refusal', data: { gate: 'abstained' } });
      continue;
    }
    if (action.action === 'open') {
      writer.write({ type: 'text-start', id: textId });
      opened = true;
      writer.write({ type: 'text-delta', id: textId, delta: action.text });
      continue;
    }
    writer.write({ type: 'text-delta', id: textId, delta: action.text });
  }

  const tail = finishStream(state);
  if (tail.action === 'open') {
    if (!opened) {
      writer.write({ type: 'text-start', id: textId });
      opened = true;
    }
    writer.write({ type: 'text-delta', id: textId, delta: tail.text });
  }
  if (opened) writer.write({ type: 'text-end', id: textId });

  return {
    outcome: state.decision === 'refusal' ? 'refusal' : 'answer',
    markerSeenLate: state.markerSeenLate,
  };
}

/**
 * Maps a provider failure to the Bulgarian string the UI renders (04-UI-SPEC §11).
 *
 * Returned from createUIMessageStream's onError, whose return value reaches the
 * client VERBATIM as the `errorText` of an error frame — verified in 04-RESEARCH
 * Pattern 10 by deleting the key and reading the SSE body.
 *
 * The two error classes are imported from the streaming package rather than from the
 * provider-contract package they originate in: the contract package is a transitive
 * install here, not a declared dependency, and importing it directly would be a
 * dependency this project never wrote down. The re-exported classes are the SAME
 * objects (identity-checked), so `isInstance` behaves identically.
 */
export function classifyGenerationError(error: unknown): string {
  if (LoadAPIKeyError.isInstance(error)) return MESSAGES.generationKeyMissing;
  if (APICallError.isInstance(error) && error.statusCode === 429) {
    return MESSAGES.generationRateLimited;
  }
  if (APICallError.isInstance(error)) return MESSAGES.generationFailed;
  return MESSAGES.generationInterrupted;
}

import type { ModelMessage } from 'ai';
import type { RetrievedChunk } from '../retrieve/types';
import type { Citation } from '../chat/types';
import { buildCitations } from '../citations';
import { formatContextBlock } from './context';
import { companySegment, outputSegment, systemSegment } from './segments';

export type PromptSegmentId = 'system' | 'company' | 'rag-context' | 'tools' | 'output';
export type PromptSegment = { id: PromptSegmentId; text: string };

export type PromptEnvelope = {
  segments: PromptSegment[];
  messages: ModelMessage[];
  citations: Citation[];
  render(): string;
};

const SEGMENT_ORDER: PromptSegmentId[] = ['system', 'company', 'rag-context', 'tools', 'output'];

/**
 * CHAT-06 / D-23. The prompt is a list of named, ordered segments and `render()` is the
 * ONLY place they are joined.
 *
 * The `tools` slot is in SEGMENT_ORDER and is filled only when the caller passes tools
 * (the warehouse tools, since 2026-11-25). It is also the seam: when lib/ai/ is built it takes ownership of SEGMENT_ORDER, systemSegment,
 * companySegment, outputSegment and this join, lib/rag/ is demoted to exporting
 * formatContextBlock() alone, prompt/context.ts moves to lib/ai/segments/rag-context.ts
 * unchanged, and no caller changes. A single template literal today would make that lift
 * an unpicking exercise across the codebase.
 *
 * `messages` carries the single user turn this envelope was built for. The chat route
 * SUPERSEDES it with the capped in-session conversation (D-19 / CHAT-05); the field is
 * retained because message assembly is precisely what lib/ai/ takes over next.
 */
export function buildRagPrompt(
  question: string,
  chunks: RetrievedChunk[],
  options: { tools?: string } = {},
): PromptEnvelope {
  const withTools = Boolean(options.tools);
  const citations = buildCitations(chunks);

  const segments: PromptSegment[] = (
    [
      { id: 'system', text: systemSegment(withTools) },
      { id: 'company', text: companySegment(withTools) },
      { id: 'rag-context', text: formatContextBlock(citations) },
      // The reserved slot, filled since 2026-11-25 by the warehouse tools' instructions —
      // only when the route actually hands the model tools. Without them the envelope is
      // byte-identical to Milestone 1's, so document answers cannot regress.
      ...(options.tools ? [{ id: 'tools', text: options.tools }] : []),
      { id: 'output', text: outputSegment(withTools) },
    ] as PromptSegment[]
  ).sort((a, b) => SEGMENT_ORDER.indexOf(a.id) - SEGMENT_ORDER.indexOf(b.id));

  return {
    segments,
    messages: [{ role: 'user', content: question }],
    citations,
    render: () => segments.map((s) => s.text).join('\n\n'),
  };
}

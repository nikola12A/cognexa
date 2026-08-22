import { openai } from '@ai-sdk/openai';
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  streamText,
} from 'ai';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  CHAT_ABSTENTION_MARKER,
  CHAT_MAX_HISTORY_MESSAGES,
  CHAT_MAX_OUTPUT_TOKENS,
  MESSAGES,
  RagError,
  SEARCH_DEFAULT_TOP_K,
  SEARCH_MAX_QUERY_CHARS,
  buildRagPrompt,
  classifyGenerationError,
  detectLanguage,
  pumpWithAbstentionGate,
  searchChunks,
  toHttpStatus,
  type ChatMessage,
} from '@/lib/rag';

// Edge is forbidden for RAG routes (project instructions): the service-role Postgres
// path and the embeddings client both want the Node runtime.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// A CEILING, not a target. Retrieval is ~1-2 s and a capped-output answer completes
// well inside this. 60 means a wedged upstream stream fails visibly instead of holding
// a function open for five minutes.
export const maxDuration = 60;

/**
 * POST /api/chat — CHAT-01 / CHAT-02 / CHAT-04 / CHAT-05.
 *
 * THE only generation call site in the product. Four things this file has to get right:
 *
 * 1. Gate 1 (D-01) returns ABOVE the model call site, so "the model was never called"
 *    is a structural fact rather than an assertion, and the response header carries the
 *    same signal so a committed script can read it without parsing SSE (D-08).
 * 2. Sources are written to the stream BEFORE any model token (D-21). That ordering is
 *    the feature — it is what makes the staged indicator real and lets the client
 *    resolve a `[n]` the instant it renders.
 * 3. Gate 2 is a hand-pumped model stream (lib/rag/chat/pump.ts), never a wholesale
 *    hand-off to the writer: only a hand pump leaves a seam at which the abstention
 *    marker can be intercepted.
 * 4. Reasoning is pinned to its lowest setting. This model family reasons by default and
 *    the reasoning is billed and timed AHEAD of the first visible token with its summary
 *    omitted — so the latency is invisible in the stream and looks exactly like a network
 *    problem. Measured 2026-08-22 against the real prompt and real retrieved chunks:
 *    median 688 ms to first token, max 868 ms, 18/18 abstention markers at position 0,
 *    0/14 false refusals. That was measured from a LOCAL machine, not from the deployed
 *    URL, which is what Success Criterion 2 actually asks about and is still unmeasured.
 */

const TextPartSchema = z.object({ type: z.literal('text'), text: z.string() });
const PartSchema = z.union([TextPartSchema, z.object({ type: z.string() }).loose()]);
const MessageSchema = z.object({
  id: z.string().optional(),
  // HARDENED: 'system' is deliberately NOT accepted. The chat client never produces a
  // system message, and honouring one from the request body would let any caller past
  // the password gate install instructions alongside the grounding rules — which is
  // the abstention contract (D-02) and the untrusted-content policy (D-24) handed to
  // the attacker. Unknown roles are rejected by the same enum.
  role: z.enum(['user', 'assistant']),
  parts: z.array(PartSchema),
});
const BodySchema = z.object({
  messages: z.array(MessageSchema).min(1),
  documentIds: z.array(z.uuid()).nullish(),
});

export async function POST(request: NextRequest) {
  try {
    const parsed = BodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      // Never echo the received payload back — a zod issue tree would.
      return NextResponse.json({ error: 'Невалидна заявка към чата.' }, { status: 400 });
    }
    const { messages, documentIds } = parsed.data;

    // CHAT-05 / D-19: retrieval uses ONLY the raw latest user question. No rewriting,
    // no hypothetical-answer expansion, no concatenation of prior turns. The whole
    // capped conversation goes to generation instead, further down.
    const last = messages.at(-1);
    const question =
      last?.role === 'user'
        ? last.parts
            .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
            .map((p) => p.text)
            .join('')
            .trim()
        : '';
    if (!question || question.length > SEARCH_MAX_QUERY_CHARS) {
      return NextResponse.json({ error: MESSAGES.searchEmptyQuery }, { status: 400 });
    }

    // D-03 / D-04: the retrieval constants are reused unchanged. The similarity floor
    // is left at the single project-wide value that searchChunks already applies, so
    // chat and /search cannot drift apart.
    const { results } = await searchChunks({
      query: question,
      topK: SEARCH_DEFAULT_TOP_K,
      documentIds: documentIds ?? null,
    });

    // ---- GATE 1 (D-01 / CHAT-04): nothing cleared the floor. ----
    // This branch sits above the model call site on purpose: the strongest available
    // proof that no generation request was made is that the function returns before one
    // can be constructed. The signal is sent TWICE by design — the response header is
    // what a committed assertion script reads in one line with no SSE parsing, and the
    // message metadata is what the UI reads.
    //
    // It also sits above the API-key pre-flight below, and that ordering is deliberate:
    // a refusal that provably never touches the generation provider must not require
    // the provider's credentials to be reachable. Making it depend on the key would
    // make Success Criterion 4 untestable in exactly the environment where it matters.
    if (results.length === 0) {
      // D-05: used here and only here. It never branches the prompt — no model is
      // involved at all and the only thing being chosen is a log field.
      const lang = detectLanguage(question) ?? 'bg';
      console.info('[CHAT] gate=no-match lang=%s q_len=%d', lang, question.length);
      const stream = createUIMessageStream<ChatMessage>({
        execute: ({ writer }) => {
          writer.write({ type: 'start', messageMetadata: { generation: 'skipped' } });
          writer.write({ type: 'data-refusal', data: { gate: 'no-match' } });
          writer.write({ type: 'finish', messageMetadata: { generation: 'skipped' } });
        },
      });
      return createUIMessageStreamResponse({
        stream,
        headers: { 'x-cognexa-generation': 'skipped' },
      });
    }

    // Pre-flight credential check, mirroring the embeddings precedent. Without it a
    // missing key opens a stream that immediately errors; with it the caller gets a
    // proper 502 carrying the Bulgarian copy. SINCE 2026-08-22 this is the SAME credential
    // the embeddings client uses, so in practice a missing variable fails inside retrieval
    // above this line and never reaches here; what still reaches here is a key that
    // embeddings accepted and generation refused (billing, scope, or a spend cap).
    if (!process.env.OPENAI_API_KEY) {
      throw new RagError('GENERATION', MESSAGES.generationKeyMissing);
    }

    const envelope = buildRagPrompt(question, results);
    // The whole in-session conversation goes to generation under the D-19 rail, which
    // is a MESSAGE COUNT — the generation model ships its own tokenizer, so a budget
    // computed with this repo's chunking encoder would not be the rail it claims to be.
    // The body was validated field-by-field above rather than against the SDK's own
    // message schema, so the narrowing here is the seam between the two.
    const history = messages.slice(-CHAT_MAX_HISTORY_MESSAGES) as unknown as ChatMessage[];

    const stream = createUIMessageStream<ChatMessage>({
      // The returned string reaches the client verbatim as the error frame's text,
      // which is how the Bulgarian copy survives instead of an English SDK default.
      onError: classifyGenerationError,
      execute: async ({ writer }) => {
        writer.write({ type: 'start', messageMetadata: { generation: 'ran' } });
        writer.write({ type: 'data-stage', data: { stage: 'retrieving' }, transient: true });

        // D-21: SOURCES BEFORE TOKENS. This ordering is the feature.
        for (const c of envelope.citations) {
          writer.write({
            type: 'source-document',
            sourceId: c.chunkId,
            mediaType: 'text/plain',
            title: c.documentTitle,
          });
        }
        writer.write({ type: 'data-citations', data: envelope.citations });
        writer.write({ type: 'data-stage', data: { stage: 'generating' }, transient: true });

        const result = streamText({
          // `.chat()`, deliberately NOT the bare callable. The bare callable resolves to
          // the Responses API, whose provider-options schema types reasoningEffort as a
          // loose string; the chat surface types it as a literal union that contains
          // 'minimal'. A typo in the one setting holding the sub-2s latency is therefore a
          // build error here and a silent revert to the default effort level there.
          model: openai.chat('gpt-5.4-mini'),
          system: envelope.render(),
          messages: await convertToModelMessages(history),
          // Omitted, the provider sends the model ceiling as the request's hard limit,
          // which removes the only spend ceiling on this route. This budget covers hidden
          // reasoning tokens as well as visible output — which is why the effort setting
          // below is not merely a latency choice.
          maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS,
          maxRetries: 2,
          providerOptions: {
            openai: { reasoningEffort: 'minimal' },
          },
          // NO sampling parameters of any kind. Reasoning models reject non-default values
          // on the raw API, and the provider shields the caller by silently DROPPING them
          // with a warning — so setting one does not fail loudly, it is simply ignored.
          // Steer tone and length through the prompt instead.
        });

        const { outcome, markerSeenLate } = await pumpWithAbstentionGate(
          result,
          writer,
          CHAT_ABSTENTION_MARKER,
        );
        if (markerSeenLate) {
          console.warn('[CHAT] abstention marker seen after position 0 — prompt example may be needed');
        }
        console.info(
          '[CHAT] gate=%s chunks=%d',
          outcome === 'refusal' ? 'abstained' : 'answered',
          results.length,
        );
        writer.write({ type: 'finish', messageMetadata: { generation: 'ran' } });
      },
    });

    return createUIMessageStreamResponse({
      stream,
      headers: { 'x-cognexa-generation': 'ran' },
    });
  } catch (err) {
    if (err instanceof RagError) {
      console.error(`[${err.code}]`, err.message, err.cause);
      return NextResponse.json({ error: err.message }, { status: toHttpStatus(err.code) });
    }
    console.error(err);
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 });
  }
}

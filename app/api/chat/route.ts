import { openai } from '@ai-sdk/openai';
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
} from 'ai';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  assertClientInTenant,
  ClientScopeSchema,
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
  judgeRelevance,
  lexicalTerms,
  listClientNames,
  pumpWithAbstentionGate,
  searchChunks,
  toHttpStatus,
  type ChatMessage,
} from '@/lib/rag';
import { isWarehouseQuestion, type WarehouseSnapshot } from '@/lib/warehouse/chat/query';
import { warehouseTools, warehouseToolsSegment, type WarehouseSource } from '@/lib/warehouse/server/chat-tools';
import { loadState } from '@/lib/warehouse/server/repo';
import { redactForStaff } from '@/lib/warehouse/redact';
import { BillingError, takeAi } from '@/lib/billing/usage';
import { currentRole } from '@/lib/auth/session';

/** Tool rounds before the answer must be written: enough for a retry with simpler words
 *  plus a second tool, small enough that one question cannot loop. */
const WAREHOUSE_MAX_STEPS = 5;

/**
 * The warehouse snapshot for this question, or null. A warehouse outage must never take
 * the document chat down with it, so a failure is logged and the turn simply proceeds
 * without the warehouse tools.
 */
async function loadWarehouse(): Promise<WarehouseSnapshot | null> {
  try {
    // Staff ask the chat with the same view they have of the pages: no prices, no
    // invoice details, no suppliers' firm data.
    const state = await loadState();
    return (await currentRole()) === 'admin' ? state : redactForStaff(state);
  } catch (err) {
    console.error('[CHAT] warehouse snapshot unavailable', err);
    return null;
  }
}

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
 *    same signal so a committed script can read it without parsing SSE (D-08). Since
 *    05-12 the DECISION it acts on lives in `lib/rag/retrieve/relevance.ts` — pure,
 *    unit-tested offline, and the only place a future refusal signal would touch. The
 *    ordering guarantee is this file's; the judgement is not.
 * 2. Sources are written to the stream BEFORE any model token (D-21). That ordering is
 *    the feature — it is what makes the staged indicator real and lets the client
 *    resolve a `[n]` the instant it renders.
 * 3. Gate 2 is a hand-pumped model stream (lib/rag/chat/pump.ts), never a wholesale
 *    hand-off to the writer: only a hand pump leaves a seam at which the abstention
 *    marker can be intercepted.
 * 4. Reasoning is pinned OFF — `reasoningEffort: 'none'`. This model family reasons by
 *    default and the reasoning is billed and timed AHEAD of the first visible token with
 *    its summary omitted, so the latency is invisible in the stream and looks exactly
 *    like a network problem.
 *
 *    CORRECTED 2026-08-22 AFTER A LIVE PROBE, having shipped broken for one plan. This
 *    route first shipped `reasoningEffort: 'minimal'`, which `gpt-5.4-mini` rejects
 *    UNCONDITIONALLY: 400 invalid_request_error, "Unsupported value: 'reasoning_effort'
 *    does not support 'minimal' with this model. Supported values are: 'none', 'low',
 *    'medium', 'high', and 'xhigh'." EVERY request failed — answerable and unanswerable
 *    alike — and every offline check still passed, because none of them makes a network
 *    call. Direct probe of the live API with NO fallback, 2026-08-22:
 *      'minimal' -> 400          |  'none'   -> 200, reasoning_tokens 0
 *      'low'     -> 200, 0       |  'medium' -> 200, reasoning_tokens 20
 *      OMITTED   -> 200, 0
 *    `'none'` is the documented no-reasoning value and is the honest expression of the
 *    intent; `'low'` happens to return 0 today but does not say so.
 *
 *    PROVENANCE OF THE NUMBERS, STATED PLAINLY BECAUSE IT WAS MISSTATED ONCE: median
 *    688 ms to first token, max 868 ms, 18/18 abstention markers at position 0, 0/14
 *    false refusals, over the real prompt and real retrieved chunks. That probe ASKED
 *    for `'minimal'` and, on error, silently retried the same request with the parameter
 *    OMITTED without logging which path it took — so the table was measured with
 *    `reasoningEffort` OMITTED, never with `'minimal'`. Omitted and `'none'` both yield
 *    zero reasoning tokens, so the behaviour carries over; `'none'` itself has still not
 *    been re-measured on that fixture. Separately, all of it was measured from a LOCAL
 *    machine, not from the deployed URL, which is what Success Criterion 2 actually asks
 *    about and remains unmeasured.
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
/**
 * SCOPE-05 on the wire, REQUIRED as of 06-05 — the literal same schema object
 * `app/api/search/route.ts` parses, imported rather than declared twice so the two routes
 * cannot come to disagree about what a missing field means.
 *
 * 06-04 shipped it `.optional()` with a `?? { kind: 'shared' }` fallback for exactly one
 * plan, because nothing sent the field and 400-ing every chat request for a wave would
 * have broken the live product. Both are deleted here. An absent scope is a 400.
 *
 * D-01: THE PER-DOCUMENT FILTER IS GONE FROM THIS ROUTE, superseded by the scope above
 * rather than extended alongside it. The two answer the same question — "what may this
 * question reach?" — and keeping both would mean two controls narrowing retrieval
 * independently, with the badge above the turn able to name only one of them. SCOPE-11
 * requires that badge to report the scope the request was actually sent with, and it
 * cannot do that truthfully while a second, unnamed filter is also in force.
 *
 * `/api/search` keeps its per-document filter, and that is not an inconsistency: it is an
 * operator drill-down on a debug page with no badge and no customer, not this control.
 * (The field is described here rather than named, because the plan's own check for its
 * removal is a grep over this file — the tenth time in this project that a prescribed
 * docblock has broken the check it describes.)
 */
const BodySchema = z.object({
  messages: z.array(MessageSchema).min(1),
  clientScope: ClientScopeSchema,
});

export async function POST(request: NextRequest) {
  try {
    const parsed = BodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      // Never echo the received payload back — a zod issue tree would.
      return NextResponse.json({ error: 'Невалидна заявка към чата.' }, { status: 400 });
    }
    const { messages, clientScope } = parsed.data;

    // SCOPE-02 / Pitfall 7(c). A client-supplied uuid is not a scope. This check runs
    // before retrieval and therefore before generation, so a rejected id never reaches
    // the query and never reaches a prompt. 404, never 403: a distinguishable response
    // would confirm the id exists in some other tenant.
    //
    // SCOPE-11 / SCOPE-12. The NAME is resolved in the same breath as the ownership
    // check, because the badge above the turn must say what THIS request searched and
    // the server is the only party that knows it. `null` is the firm-wide tier.
    //
    // Resolved here rather than taken from the retrieved chunks: a refusal retrieves
    // nothing and still has to carry a badge, and gate 1 returns above any chunk.
    //
    // A client scope naming the sentinel shared row itself is not special-cased. The
    // picker cannot produce it — it sends `{ kind: 'shared' }` for that tier — and
    // `resolveScopeIds` already dedupes the id, so retrieval is correct either way;
    // only a hand-built API call can reach it, and then the label merely reads
    // redundantly rather than wrongly. Detecting it would cost an extra round trip on
    // the hot path of every scoped request to fix a sentence nobody can trigger.
    let scopeClientName: string | null = null;
    if (clientScope.kind === 'client') {
      await assertClientInTenant(clientScope.clientId);
      const names = await listClientNames([clientScope.clientId]);
      scopeClientName = names.get(clientScope.clientId) ?? null;
    }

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
    // The warehouse snapshot loads alongside retrieval, so it adds no latency of its own.
    const [{ results }, warehouse] = await Promise.all([
      searchChunks({
        query: question,
        // The REQUEST's scope, always — never a constant this route chose, and no longer a
        // fallback either. The field is required above.
        clientScope,
        topK: SEARCH_DEFAULT_TOP_K,
      }),
      loadWarehouse(),
    ]);

    // ---- GATE 1 (D-01 / CHAT-04 / REFUSE-02): can this context answer the question? ----
    //
    // THE JUDGEMENT ITSELF LIVES IN `lib/rag/retrieve/relevance.ts`, NOT HERE. Since
    // 05-12 this route asks a pure function and acts on its verdict, so swapping the
    // signal that drives gate 1 is a change to that one file and never a change to this
    // one. That matters because every edit to this file re-opens the two ordering
    // guarantees below, and they are the guarantees `REFUSE-04` turns on.
    //
    // The terms come from the SAME normaliser that wrote `chunks.content_norm`, so the
    // seam a future query-coverage signal needs is already the right shape.
    //
    // This branch sits above the model call site on purpose: the strongest available
    // proof that no generation request was made is that the function returns before one
    // can be constructed. The signal is sent TWICE by design — the response header is
    // what a committed assertion script reads in one line with no SSE parsing, and the
    // message metadata is what the UI reads.
    //
    // It also sits above the API-key pre-flight below, and that ordering is deliberate:
    // a refusal that provably never touches the generation provider must not require
    // the provider's credentials to be reachable. Making it depend on the key would
    // make Success Criterion 4 untestable in exactly the environment where it matters,
    // and 04-08 proved it live with no key present (200 + `x-cognexa-generation: skipped`).
    //
    // EXTENDED 2026-11-25 for the warehouse. The documents are no longer the only source:
    // a question the warehouse may answer (by topic words or by naming one of its
    // records — `isWarehouseQuestion`, pure and unit-tested) goes to the model WITH the
    // read-only warehouse tools, and the model abstains through gate 2 if they hold
    // nothing. A question about neither still returns here, above the model call site,
    // exactly as before.
    const verdict = judgeRelevance(results, lexicalTerms(question));
    const warehouseOn = warehouse !== null && isWarehouseQuestion(question, warehouse);
    if (!verdict.answerable && !warehouseOn) {
      // D-05: used here and only here. It never branches the prompt — no model is
      // involved at all and the only thing being chosen is a log field.
      const lang = detectLanguage(question) ?? 'bg';
      console.info(
        '[CHAT] gate=no-match reason=%s lang=%s q_len=%d',
        verdict.reason,
        lang,
        question.length,
      );
      const stream = createUIMessageStream<ChatMessage>({
        execute: ({ writer }) => {
          writer.write({ type: 'start', messageMetadata: { generation: 'skipped' } });
          // SCOPE-12. A REFUSAL CARRIES THE BADGE TOO, and this line is why. The refusal
          // copy itself is untouched and identical for both gates by rule; the scope is
          // an added surface beside it. „Не открих това в документите" with no scope
          // stated is the answer to a question nobody asked — the reader needs to know
          // whether it looked in the right client before concluding the document is
          // missing.
          writer.write({ type: 'data-scope', data: { clientName: scopeClientName } });
          // `gate` is unchanged and remains the field every existing consumer reads —
          // `chat-refusal-verify.mjs` classifies on it and `RefusalCard` renders the
          // same card for both gates by rule. `reason` is additive and machine-readable
          // only; nothing in the UI branches on it.
          writer.write({ type: 'data-refusal', data: { gate: 'no-match', reason: verdict.reason } });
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

    // The firm's plan and monthly AI limit. Here, after gate 1, so a question refused
    // without the model is never counted against the firm.
    try {
      await takeAi('chat');
    } catch (err) {
      if (err instanceof BillingError) return NextResponse.json({ error: err.message }, { status: err.status });
      throw err;
    }

    // Excerpts gate 1 judged irrelevant are not handed to the model when it is here only
    // for the warehouse: they would be noise it is told to answer from.
    const today = new Date().toISOString().slice(0, 10);
    const envelope = buildRagPrompt(
      question,
      verdict.answerable ? results : [],
      warehouseOn ? { tools: warehouseToolsSegment(today) } : {},
    );
    // The whole in-session conversation goes to generation under the D-19 rail, which
    // is a MESSAGE COUNT — the generation model ships its own tokenizer, so a budget
    // computed with this repo's chunking encoder would not be the rail it claims to be.
    // The body was validated field-by-field above rather than against the SDK's own
    // message schema, so the narrowing here is the seam between the two.
    const history = messages.slice(-CHAT_MAX_HISTORY_MESSAGES) as unknown as ChatMessage[];

    const stream = createUIMessageStream<ChatMessage>({
      // The returned string reaches the client verbatim as the error frame's text,
      // which is how the Bulgarian copy survives instead of an English SDK default.
      //
      // The log line in front of it is the 2026-08-22 guard. A provider 400 — a wrong
      // provider option, or a value unsupported for THIS model — is a CONFIGURATION bug,
      // not an outage, yet it reaches the client as the same generic copy as an outage.
      // A wrong reasoningEffort hid behind exactly that flattening for a whole plan while
      // typecheck, 171 tests, the build and both offline self-tests stayed green, because
      // none of them makes a network call. Printing the provider's own status and body
      // server-side makes the next one a one-line read instead of a verification cycle.
      // Nothing extra reaches the client: `classifyGenerationError` still owns that copy.
      onError: (error) => {
        const detail = error as { statusCode?: number; responseBody?: string };
        console.error(
          '[CHAT] generation error status=%s body=%s',
          detail?.statusCode ?? 'n/a',
          detail?.responseBody ?? String(error),
        );
        return classifyGenerationError(error);
      },
      execute: async ({ writer }) => {
        writer.write({ type: 'start', messageMetadata: { generation: 'ran' } });
        // SCOPE-11, written FIRST — before the stage, the sources and any token. The
        // badge is then on screen for the entire life of the turn rather than appearing
        // once the answer lands, which is exactly when the reader most wants to know
        // what is being searched.
        writer.write({ type: 'data-scope', data: { clientName: scopeClientName } });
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

        // Each warehouse page a tool read becomes a source chip. Written under one id, so
        // every write replaces the previous list instead of adding a part.
        const warehouseSources: WarehouseSource[] = [];
        const onSource = (src: WarehouseSource) => {
          if (warehouseSources.some((x) => x.href === src.href)) return;
          warehouseSources.push(src);
          writer.write({ type: 'data-warehouse', id: 'warehouse', data: { sources: [...warehouseSources] } });
        };
        // Marks the turn as one that searched the warehouse too, before any tool runs —
        // so a refusal can say "documents and warehouse" and not only "documents".
        if (warehouseOn) writer.write({ type: 'data-warehouse', id: 'warehouse', data: { sources: [] } });
        const tools = warehouseOn && warehouse ? warehouseTools(warehouse, onSource, { staff: (await currentRole()) !== 'admin' }) : undefined;

        const result = streamText({
          // `.chat()`, deliberately NOT the bare callable. The bare callable resolves to
          // the Responses API, whose provider-options schema types reasoningEffort as a
          // loose string; the chat surface types it as a literal union, so a MISSPELLED
          // value is a build error here and a silent revert to the default effort level
          // there. Know the limit of that guard: the union is FAMILY-WIDE, not per-model,
          // and it still contains values this particular model rejects at runtime with a
          // 400 (see item 4). It catches typos. It never catches
          // unsupported-for-this-model. Only a live call does that.
          model: openai.chat('gpt-5.4-mini'),
          system: envelope.render(),
          messages: await convertToModelMessages(history),
          // Omitted, the provider sends the model ceiling as the request's hard limit,
          // which removes the only spend ceiling on this route. This budget covers hidden
          // reasoning tokens as well as visible output — which is why the effort setting
          // below is not merely a latency choice.
          maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS,
          maxRetries: 2,
          ...(tools ? { tools, stopWhen: isStepCount(WAREHOUSE_MAX_STEPS) } : {}),
          providerOptions: {
            // 'none' — the documented no-reasoning value, and the replacement for the
            // vendor-specific thinking-disabled setting this route used to send. NOT
            // 'minimal': this model 400s on it (item 4). NOT 'low': it also returns zero
            // reasoning tokens here today, but it does not state the intent.
            openai: { reasoningEffort: 'none' },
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
          '[CHAT] gate=%s chunks=%d warehouse=%s sources=%d',
          outcome === 'refusal' ? 'abstained' : 'answered',
          verdict.answerable ? results.length : 0,
          warehouseOn ? 'on' : 'off',
          warehouseSources.length,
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

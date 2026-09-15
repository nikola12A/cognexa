import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  assertClientInTenant,
  ClientScopeSchema,
  RagError,
  searchChunks,
  toHttpStatus,
  SEARCH_DEFAULT_TOP_K,
  SEARCH_MIN_TOP_K,
  SEARCH_MAX_TOP_K,
  SEARCH_MAX_QUERY_CHARS,
} from '@/lib/rag';

// Edge is forbidden for RAG routes (project instructions): openai@7 declares
// node >=22 and the service-role Postgres path wants the Node runtime.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// No maxDuration: one embedding call plus one RPC is a few hundred milliseconds.
// The 300 s ceiling on /process exists because extraction is slow; nothing here is.

/**
 * POST /api/search — EMB-05 / EMB-06.
 *
 * RETRIEVAL ONLY, PERMANENTLY. Do not add a generation call to this file, and do not
 * merge chat into it.
 *
 * The original justification — "a bad answer in Phase 4 is then unambiguously a
 * generation problem" — is RETIRED: it depended on passing the Phase 3 exit gate, and
 * the gate failed (recall@5 = 0.500 against 0.8) and was accepted as a recorded failure.
 * The rule survives its justification, and the replacement one is stronger: with
 * retrieval finding the right chunk about half the time, this route is the project's
 * ONLY clean instrument for telling a retrieval failure apart from a generation failure.
 * The moment it can generate, that instrument is gone.
 *
 * /chat lives at app/api/chat/route.ts. This file stays free of the generation provider,
 * and tests/llm-boundary.test.mjs asserts it.
 */
/**
 * SCOPE-05 on the wire, REQUIRED as of 06-05. The `.optional()` form 06-04 shipped for one
 * plan, and the `?? { kind: 'shared' }` fallback that went with it, are both gone: an
 * absent scope is a 400 and no longer silently becomes the firm-wide tier.
 *
 * The schema is imported rather than declared here, so this route and `/api/chat` cannot
 * come to disagree about what a missing field means. See `lib/rag/retrieve/scope.ts`.
 *
 * `documentIds` STAYS, and that is not an oversight. D-01 supersedes the document dropdown
 * in the CHAT surface; this is the operator-only debug page and its document filter is
 * FUSE-04's three-rank drill-down, which is a different control answering a different
 * question. The two coexist: the scope decides what MAY be searched, the document filter
 * narrows within it.
 */
const BodySchema = z.object({
  query: z.string().trim().min(1).max(SEARCH_MAX_QUERY_CHARS),
  topK: z.number().int().min(SEARCH_MIN_TOP_K).max(SEARCH_MAX_TOP_K).optional(),
  minSimilarity: z.number().min(0).max(1).optional(),
  documentIds: z.array(z.uuid()).nullish(),
  clientScope: ClientScopeSchema,
});

export async function POST(request: NextRequest) {
  try {
    const parsed = BodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      // Never echo the received payload back — a zod issue tree would.
      return NextResponse.json({ error: 'Невалидна заявка за търсене.' }, { status: 400 });
    }
    const { query, topK, minSimilarity, documentIds, clientScope } = parsed.data;

    // SCOPE-02 / Pitfall 7(c). A client-supplied uuid is not a scope. There is no RLS and
    // no auth this milestone, so this check is the only thing between a hand-crafted
    // request body and another tenant's documents — and it runs BEFORE any retrieval, so
    // a rejected id never reaches the query at all. 404, never 403: a distinguishable
    // response would confirm the id exists in some other tenant.
    if (clientScope.kind === 'client') {
      await assertClientInTenant(clientScope.clientId);
    }

    const { results, tookMs } = await searchChunks({
      query,
      // The REQUEST's scope, always — never a constant this route chose, and no longer a
      // fallback either. The field is required above.
      clientScope,
      topK: topK ?? SEARCH_DEFAULT_TOP_K,
      // Explicit 0 must survive: `minSimilarity ?? MIN_SIMILARITY` inside searchChunks
      // already handles undefined, and the eval runner depends on being able to pass 0.
      minSimilarity,
      documentIds: documentIds ?? null,
    });
    return NextResponse.json({ results, count: results.length, tookMs });
  } catch (err) {
    if (err instanceof RagError) {
      console.error(`[${err.code}]`, err.message, err.cause);
      return NextResponse.json({ error: err.message }, { status: toHttpStatus(err.code) });
    }
    console.error(err);
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 });
  }
}

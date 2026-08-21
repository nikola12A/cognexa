import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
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
const BodySchema = z.object({
  query: z.string().trim().min(1).max(SEARCH_MAX_QUERY_CHARS),
  topK: z.number().int().min(SEARCH_MIN_TOP_K).max(SEARCH_MAX_TOP_K).optional(),
  minSimilarity: z.number().min(0).max(1).optional(),
  documentIds: z.array(z.uuid()).nullish(),
});

export async function POST(request: NextRequest) {
  try {
    const parsed = BodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      // Never echo the received payload back — a zod issue tree would.
      return NextResponse.json({ error: 'Невалидна заявка за търсене.' }, { status: 400 });
    }
    const { query, topK, minSimilarity, documentIds } = parsed.data;
    const { results, tookMs } = await searchChunks({
      query,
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

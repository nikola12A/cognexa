import { NextResponse, type NextRequest } from 'next/server';
import { processDocument, RagError, toHttpStatus } from '@/lib/rag';

// Edge is forbidden for RAG routes (CLAUDE.md): unpdf, mammoth and the
// service-role Postgres path all need the Node runtime.
export const runtime = 'nodejs';

// FOUND-07 / D-02. 300 s is both the default and the ceiling on Hobby with Fluid
// Compute, and it is effectively free: billing is by active CPU, so time spent
// waiting on I/O costs almost nothing. A measured 30-page document is a ~2 s job,
// so this is a correctness declaration rather than a performance necessity. It is
// a LITERAL, not an imported constant, because Next's route-segment config is
// statically analysed and an imported value can fail that analysis — the one
// documented exception to D-12.
export const maxDuration = 300;

export const dynamic = 'force-dynamic';

/**
 * POST /api/documents/{id}/process
 *
 * Reads NO request body — D-01 has the browser call this fire-and-forget with no
 * payload, and never reads the response. There is nothing to validate beyond the
 * path param, and `processDocument` resolves the document through the
 * tenant-filtered store, so zod would add a schema for an empty object.
 */
export async function POST(_request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    return NextResponse.json(await processDocument(id));
  } catch (err) {
    if (err instanceof RagError) {
      console.error(`[${err.code}]`, err.message, err.cause);
      return NextResponse.json({ error: err.message }, { status: toHttpStatus(err.code) });
    }
    console.error(err);
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 });
  }
}

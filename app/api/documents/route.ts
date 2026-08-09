import { NextResponse } from 'next/server';
import { listDocuments, RagError, toHttpStatus } from '@/lib/rag';

export const runtime = 'nodejs';

// The documents list is polled while a document moves uploaded -> processing ->
// ready. A cached response would show a permanently stale spinner.
export const dynamic = 'force-dynamic';

/** GET /api/documents — the tenant's documents, newest first. */
export async function GET() {
  try {
    return NextResponse.json({ documents: await listDocuments() });
  } catch (err) {
    if (err instanceof RagError) {
      console.error(`[${err.code}]`, err.message, err.cause);
      return NextResponse.json({ error: err.message }, { status: toHttpStatus(err.code) });
    }
    console.error(err);
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 });
  }
}

import { NextResponse, type NextRequest } from 'next/server';
import { listDocuments, RagError, toHttpStatus } from '@/lib/rag';

export const runtime = 'nodejs';

// The documents list is polled while a document moves uploaded -> processing ->
// ready. A cached response would show a permanently stale spinner.
export const dynamic = 'force-dynamic';

/**
 * GET /api/documents — the tenant's documents, newest first.
 *
 * SCOPE-09. An optional `?client=` narrows the list to one client, matching the same
 * param on the `/documents` page so the page's poll can re-state its filter instead of
 * quietly replacing a filtered list with everything. The filter is a MANAGEMENT
 * convenience and grants nothing: it is always applied on top of the tenant filter inside
 * `listDocuments`, never instead of it, and an absent value means "every client of this
 * tenant" rather than "every client". The retrieval scope is a different thing entirely
 * and lives on /api/chat.
 *
 * The value is not validated as a uuid here on purpose — an unknown or malformed id
 * matches no row and returns an empty list, which is the honest answer, and a 400 would
 * only tell a caller which ids are well-formed.
 */
export async function GET(request: NextRequest) {
  try {
    // `get` already returns null for an absent param, which is exactly the "every client
    // of this tenant" value `listDocuments` requires to be stated rather than omitted.
    const clientId = request.nextUrl.searchParams.get('client');
    return NextResponse.json({ documents: await listDocuments(undefined, { clientId }) });
  } catch (err) {
    if (err instanceof RagError) {
      console.error(`[${err.code}]`, err.message, err.cause);
      return NextResponse.json({ error: err.message }, { status: toHttpStatus(err.code) });
    }
    console.error(err);
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 });
  }
}

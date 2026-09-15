import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  assignDocumentClient,
  deleteDocumentRow,
  getDocument,
  MESSAGES,
  RagError,
  removeObject,
  toHttpStatus,
} from '@/lib/rag';

export const runtime = 'nodejs';

/**
 * `PATCH /api/documents/{id}` — SCOPE-02. Moves a document to a different client.
 *
 * `clientId` is REQUIRED, not optional. An optional form would make "leave it where it is"
 * and "the UI failed to send the selection" the same request, and the second silently
 * files a client's document under whatever tier it was on before — the leak this phase
 * exists to prevent. The boundary surface established in 06-04 forbids the optional
 * declaration anywhere under `app/`, and `tests/rag-boundary.test.mjs` surface 6 enforces
 * it with no allow-list.
 *
 * The tenant-ownership check on the submitted id lives inside `assignDocumentClient`, so
 * it cannot be skipped by a future call site that is not this handler.
 */
const PatchBody = z.object({
  // `z.guid()`, never `z.uuid()`: the firm-wide shared client id is an md5 digest and
  // fails the RFC version/variant check for ~7 tenants in 8. See the long note on
  // `ClientScopeSchema` in lib/rag/retrieve/scope.ts. Reassigning a document BACK to the
  // shared tier is an ordinary action and must not 400.
  clientId: z.guid(),
});

export async function PATCH(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;

    const parsed = PatchBody.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      // Never echo the received payload back — a zod issue tree would.
      return NextResponse.json({ error: MESSAGES.documentReassignFailed }, { status: 400 });
    }

    // 404 for a client that is not this tenant's, 404 for a document that is not either.
    await assignDocumentClient(id, parsed.data.clientId);

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof RagError) {
      console.error(`[${err.code}]`, err.message, err.cause);
      return NextResponse.json({ error: err.message }, { status: toHttpStatus(err.code) });
    }
    console.error(err);
    return NextResponse.json({ error: MESSAGES.documentReassignFailed }, { status: 500 });
  }
}

/**
 * DELETE /api/documents/{id} — DOC-04.
 *
 * Order is load-bearing: the Storage object goes first, the row second.
 * `chunks` cascade from the row via a foreign key, but Postgres knows nothing
 * about Storage — deleting the row first would orphan the blob permanently,
 * with no id left to find it by.
 */
export async function DELETE(_request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;

    // Throws RagError('NOT_FOUND') -> 404 for an unknown id or another tenant's.
    const doc = await getDocument(id);

    // 1. Storage object (idempotent — safe on retry after a partial failure).
    await removeObject(doc.storage_path);

    // 2. Row. `chunks` cascade.
    await deleteDocumentRow(id);

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof RagError) {
      console.error(`[${err.code}]`, err.message, err.cause);
      return NextResponse.json({ error: err.message }, { status: toHttpStatus(err.code) });
    }
    console.error(err);
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 });
  }
}

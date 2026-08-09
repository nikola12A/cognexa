import { NextResponse, type NextRequest } from 'next/server';
import { deleteDocumentRow, getDocument, RagError, removeObject, toHttpStatus } from '@/lib/rag';

export const runtime = 'nodejs';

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

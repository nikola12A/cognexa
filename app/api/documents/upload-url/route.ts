import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  assertClientInTenant,
  createDocument,
  createSignedUpload,
  deleteDocumentRow,
  findByContentHash,
  RagError,
  toHttpStatus,
  validateUploadRequest,
} from '@/lib/rag';

// Edge is forbidden for RAG routes (CLAUDE.md): the service-role Postgres path
// and the Node-only libraries added in later phases both need the Node runtime.
export const runtime = 'nodejs';

/**
 * POST /api/documents/upload-url — DOC-01.
 *
 * This route authorises an upload; it never receives one. Vercel caps a request
 * body at 4.5 MB and that cap is infrastructure-level and not configurable, so
 * the bytes go browser -> Supabase Storage directly using the signed URL minted
 * here. This file deliberately never reads a multipart or binary request body —
 * only the small JSON descriptor validated below.
 */

/**
 * SCOPE-02 on the wire. `clientId` is REQUIRED and this route defaults NOTHING.
 *
 * Until this plan the route resolved the shared tier itself, because no caller could name
 * a client. That fallback is deleted here rather than kept as a convenience: a default
 * means a request that forgot the field files somebody's client document under the
 * firm-wide tier, where every other client's questions can reach it. That is a silent
 * failure with no symptom until it appears in a stranger's answer, which is precisely the
 * failure per-client scoping exists to remove. A 400 is loud and recoverable.
 *
 * The upload selector always sends one, because it defaults to the shared client ROW
 * rather than to an absence — the choice is visible in the UI instead of hidden in this
 * file.
 */
const UploadUrlBody = z.object({
  filename: z.string().min(1).max(255),
  mimeType: z.string().min(1),
  byteSize: z.number().int().nonnegative(),
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  // `z.guid()`, never `z.uuid()`: the firm-wide shared client id is an md5 digest and
  // fails the RFC version/variant check for ~7 tenants in 8. See the long note on
  // `ClientScopeSchema` in lib/rag/retrieve/scope.ts. The upload selector DEFAULTS to that
  // id, so `z.uuid()` here would reject the most common upload there is.
  clientId: z.guid(),
});

export async function POST(request: NextRequest) {
  try {
    let body: z.infer<typeof UploadUrlBody>;
    try {
      body = UploadUrlBody.parse(await request.json());
    } catch {
      // Never echo the received payload back — a zod issue tree would.
      return NextResponse.json(
        {
          error:
            'Invalid upload request. Expected filename, mimeType, byteSize, contentHash and clientId.',
        },
        { status: 400 },
      );
    }

    // DOC-06 — throws a RagError whose message names the limit that was hit.
    validateUploadRequest({
      mimeType: body.mimeType,
      byteSize: body.byteSize,
      contentHash: body.contentHash,
    });

    // DOC-05 — byte-identical re-upload.
    const existing = await findByContentHash(body.contentHash);
    if (existing) {
      return NextResponse.json(
        {
          error: `This exact file was already uploaded as "${existing.filename}". Duplicate uploads are blocked by content_hash.`,
          documentId: existing.id,
        },
        { status: 409 },
      );
    }

    // SCOPE-02 / Pitfall 7(c). A client-supplied uuid is not a scope, and it is not an
    // assignment either: `documents.client_id` has a foreign key, but a foreign key does
    // not know about tenants, so a uuid naming ANOTHER firm's client would be written
    // happily. This is the check that stops it, and it runs before the row exists —
    // a 404 here leaves nothing behind to clean up.
    await assertClientInTenant(body.clientId);

    const { id, storagePath } = await createDocument({
      title: body.filename,
      filename: body.filename,
      mimeType: body.mimeType,
      byteSize: body.byteSize,
      contentHash: body.contentHash,
      clientId: body.clientId,
    });

    let signed;
    try {
      signed = await createSignedUpload(storagePath);
    } catch (err) {
      // Without this the row would survive with no object behind it and no way
      // to retry: the content_hash index would 409 the very same file forever.
      await deleteDocumentRow(id).catch((cleanupErr) =>
        console.error('[STORAGE] failed to roll back document row', id, cleanupErr),
      );
      throw err;
    }

    return NextResponse.json({
      documentId: id,
      signedUrl: signed.signedUrl,
      token: signed.token,
      path: signed.path,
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

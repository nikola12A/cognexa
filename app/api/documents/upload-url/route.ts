import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  createDocument,
  createSignedUpload,
  deleteDocumentRow,
  findByContentHash,
  RagError,
  sharedClientId,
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

const UploadUrlBody = z.object({
  filename: z.string().min(1).max(255),
  mimeType: z.string().min(1),
  byteSize: z.number().int().nonnegative(),
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
});

export async function POST(request: NextRequest) {
  try {
    let body: z.infer<typeof UploadUrlBody>;
    try {
      body = UploadUrlBody.parse(await request.json());
    } catch {
      // Never echo the received payload back — a zod issue tree would.
      return NextResponse.json(
        { error: 'Invalid upload request. Expected filename, mimeType, byteSize and contentHash.' },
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

    // `documents.client_id` is NOT NULL as of 0004, so every upload must name a
    // client. This route does not yet take one from the request body: until the
    // picker exists, an upload lands on the firm-wide shared tier, which is where
    // 0004's backfill already put every document that predates the column. That
    // keeps the upload path working and keeps the invariant "every document has a
    // client" true; it does NOT stand in for the real choice, which arrives with
    // the boundary schema that requires a client on the way in.
    const { id, storagePath } = await createDocument({
      title: body.filename,
      filename: body.filename,
      mimeType: body.mimeType,
      byteSize: body.byteSize,
      contentHash: body.contentHash,
      clientId: await sharedClientId(),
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

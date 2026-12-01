import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  assertClientInTenant, createDocument, createSignedUpload, deleteDocumentRow, findByContentHash,
  processDocument, RagError, toHttpStatus, validateUploadRequest,
} from '@/lib/rag';
import { requireAdmin } from '@/lib/auth/http';

// TEMPORARY, preview-only: lets the operator load small test documents from a machine
// that cannot reach Supabase Storage directly. Reverted right after use; never merged.
export const runtime = 'nodejs';
export const maxDuration = 300;

const Body = z.object({ filename: z.string().min(1).max(255), mimeType: z.string().min(1), base64: z.string().max(4_000_000), clientId: z.guid() });

export async function POST(request: NextRequest) {
  const me = await requireAdmin();
  if (me instanceof NextResponse) return me;
  try {
    const body = Body.parse(await request.json());
    const bytes = Buffer.from(body.base64, 'base64');
    const contentHash = createHash('sha256').update(bytes).digest('hex');
    validateUploadRequest({ mimeType: body.mimeType, byteSize: bytes.length, contentHash });
    const existing = await findByContentHash(contentHash);
    if (existing) return NextResponse.json({ error: 'duplicate', documentId: existing.id }, { status: 409 });
    await assertClientInTenant(body.clientId);
    const { id, storagePath } = await createDocument({ title: body.filename, filename: body.filename, mimeType: body.mimeType, byteSize: bytes.length, contentHash, clientId: body.clientId });
    const signed = await createSignedUpload(storagePath);
    const put = await fetch(signed.signedUrl, { method: 'PUT', headers: { 'content-type': body.mimeType, 'x-upsert': 'false' }, body: bytes });
    if (!put.ok) {
      await deleteDocumentRow(id).catch(() => {});
      return NextResponse.json({ error: `storage ${put.status}` }, { status: 502 });
    }
    return NextResponse.json({ documentId: id, result: await processDocument(id) });
  } catch (err) {
    if (err instanceof RagError) return NextResponse.json({ error: err.message }, { status: toHttpStatus(err.code) });
    console.error(err);
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 });
  }
}

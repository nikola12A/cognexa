import 'server-only';

import { STORAGE_BUCKET } from '../config';
import { RagError } from '../errors';
import { MESSAGES } from '../messages';
import { ragClient } from './client';

/**
 * The ONLY file in the repository that touches `supabase.storage`.
 *
 * Why the indirection matters: Vercel caps a request body at 4.5 MB and the cap
 * is infrastructure-level, not configurable. The server therefore never receives
 * the file — it mints a short-lived signed URL and the browser PUTs the bytes to
 * Supabase Storage directly. Keeping the Storage surface in one file is what
 * makes "no route handler ever reads a file body" a checkable property.
 */

export type SignedUpload = {
  signedUrl: string;
  token: string;
  path: string;
};

/**
 * Supabase signs upload URLs for a fixed two-hour window — there is no TTL
 * parameter on `createSignedUploadUrl`. `SIGNED_UPLOAD_TTL_SECONDS` in
 * `lib/rag/config.ts` documents that window for callers (progress UI, retry
 * windows); it is not passed here because the API does not accept it.
 */
export async function createSignedUpload(storagePath: string): Promise<SignedUpload> {
  const { data, error } = await ragClient()
    .storage.from(STORAGE_BUCKET)
    .createSignedUploadUrl(storagePath);

  if (error || !data) {
    console.error('[STORAGE] createSignedUpload', storagePath, error);
    throw new RagError('STORAGE', 'Could not prepare the upload.', error);
  }

  // supabase-js returns a path-relative URL in some versions and an absolute one
  // in others. The browser needs an absolute URL either way.
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const signedUrl = /^https?:\/\//.test(data.signedUrl)
    ? data.signedUrl
    : `${(base ?? '').replace(/\/$/, '')}${data.signedUrl.startsWith('/') ? '' : '/'}${data.signedUrl}`;

  if (!/^https?:\/\//.test(signedUrl)) {
    throw new RagError('CONFIG', 'Supabase environment variables are not set');
  }

  return { signedUrl, token: data.token, path: data.path };
}

/**
 * Downloads the object's bytes.
 *
 * The ONE place the server reads a file body. The UPLOAD path still never does —
 * that is what keeps Vercel's non-configurable 4.5 MB request-body cap irrelevant
 * to this product. Here the bytes travel Supabase -> function, which is a
 * *response* body and therefore uncapped.
 *
 * The returned `Uint8Array` is freshly allocated from the Blob, so the caller owns
 * it outright. `extractPdf` still copies it again before parsing, because pdf.js
 * transfers (detaches) whatever ArrayBuffer it is handed.
 */
export async function downloadObject(storagePath: string): Promise<Uint8Array> {
  const { data, error } = await ragClient().storage.from(STORAGE_BUCKET).download(storagePath);

  if (error || !data) {
    console.error('[STORAGE] downloadObject', storagePath, error);
    throw new RagError('STORAGE', MESSAGES.downloadFailed, error);
  }

  return new Uint8Array(await data.arrayBuffer());
}

/**
 * Idempotent by design: a missing object is not an error.
 *
 * Postgres FKs know nothing about Storage, so deleting the `documents` row does
 * NOT remove the blob (ARCHITECTURE anti-pattern 4). This is called first on the
 * delete path and may therefore be re-run after a partial failure.
 */
export async function removeObject(storagePath: string): Promise<void> {
  const { error } = await ragClient().storage.from(STORAGE_BUCKET).remove([storagePath]);

  if (error) {
    const status = (error as { statusCode?: string | number }).statusCode;
    const notFound = String(status) === '404' || /not.?found/i.test(error.message ?? '');
    if (notFound) {
      console.warn('[STORAGE] removeObject: object already absent', storagePath);
      return;
    }
    console.error('[STORAGE] removeObject', storagePath, error);
    throw new RagError('STORAGE', 'Could not remove the stored file.', error);
  }
}

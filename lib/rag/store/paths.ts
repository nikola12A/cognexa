/**
 * Pure path-building and upload-validation helpers.
 *
 * NO I/O, NO Supabase import, NO `server-only`. This file must stay unit-testable
 * with zero setup — that is why it lives apart from documents.ts / storage.ts.
 *
 * Every tunable value is imported from `../config`. Nothing here inlines a limit
 * or a mime type (PITFALLS Pitfall 1).
 */

import {
  ALLOWED_MIME_TYPES,
  ALLOWED_TYPE_LABEL,
  MAX_UPLOAD_BYTES,
  type AllowedMimeType,
} from '../config';
import { RagError } from '../errors';

const MAX_STEM_LENGTH = 100;

const SHA256_HEX = /^[0-9a-f]{64}$/;

const BYTES_PER_MB = 1024 * 1024;

/**
 * Turns an arbitrary original filename into a strict-ASCII Supabase object key
 * segment. Cyrillic (and every other non-ASCII script) strips out entirely, so a
 * fully Bulgarian name collapses to the fallback stem `document`.
 *
 * That is deliberate: the human-readable name is preserved verbatim in
 * `documents.filename`, and the object key only has to be unique and URL-safe —
 * which `{tenant_id}/{document_id}/` already guarantees.
 *
 * The extension comes from the validated mime type, never from the user string.
 */
export function slugifyFilename(filename: string, mimeType: string): string {
  const ext = ALLOWED_MIME_TYPES[mimeType as AllowedMimeType] ?? '';
  const stem = filename
    .normalize('NFC')
    .replace(/\.[^.]*$/, '') // drop the original extension
    .replace(/[^A-Za-z0-9._-]+/g, '-') // strict ASCII: object keys stay URL-safe
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .toLowerCase()
    .slice(0, MAX_STEM_LENGTH);

  // A stem with no ASCII letter left carries no human hint — a fully Cyrillic
  // name reduces to at best a stray year or separator. Uniqueness already comes
  // from `{tenant_id}/{document_id}/`, so fall back to a stable placeholder.
  return `${/[a-z]/.test(stem) ? stem : 'document'}${ext}`;
}

/**
 * `{tenant_id}/{document_id}/{slug}.{ext}` — DOC-07.
 *
 * Segment 1 MUST be the tenant uuid: Milestone 2's Storage RLS policy is
 * `(storage.foldername(name))[1] = <tenant>::text`, and getting this ordering
 * wrong would mean migrating every stored object later (ARCHITECTURE.md).
 */
export function buildStoragePath(
  tenantId: string,
  documentId: string,
  filename: string,
  mimeType: string,
): string {
  return `${tenantId}/${documentId}/${slugifyFilename(filename, mimeType)}`;
}

export type UploadRequestInput = {
  mimeType: string;
  byteSize: number;
  contentHash: string;
};

export type ValidatedUploadRequest = {
  mimeType: AllowedMimeType;
  byteSize: number;
  contentHash: string;
};

/**
 * DOC-06: every rejection message names the specific limit that was hit, so the
 * UI can render it verbatim without inventing its own copy.
 */
export function validateUploadRequest(
  input: UploadRequestInput,
): asserts input is ValidatedUploadRequest {
  if (!Object.prototype.hasOwnProperty.call(ALLOWED_MIME_TYPES, input.mimeType)) {
    throw new RagError(
      'VALIDATION',
      `Files of type "${input.mimeType}" are not supported. Allowed types: ${ALLOWED_TYPE_LABEL}.`,
    );
  }

  if (!Number.isFinite(input.byteSize) || input.byteSize < 0) {
    throw new RagError('VALIDATION', 'Invalid file size.');
  }

  if (input.byteSize === 0) {
    throw new RagError('VALIDATION', 'File is empty (0 bytes).');
  }

  if (input.byteSize > MAX_UPLOAD_BYTES) {
    throw new RagError(
      'VALIDATION',
      `File is ${(input.byteSize / BYTES_PER_MB).toFixed(1)} MB. ` +
        `The maximum upload size is ${MAX_UPLOAD_BYTES / BYTES_PER_MB} MB.`,
    );
  }

  if (!SHA256_HEX.test(input.contentHash)) {
    throw new RagError(
      'VALIDATION',
      'Invalid content hash — expected a 64-character hex sha256 of the file bytes.',
    );
  }
}

// The public surface of lib/rag.
// Route handlers import from here ONLY — never from lib/rag/store/* directly.

export type { DocumentStatus, DocumentRecord, DocumentSummary } from './types';

export { RagError, toHttpStatus } from './errors';
export type { RagErrorCode } from './errors';

export {
  STORAGE_BUCKET,
  MAX_UPLOAD_BYTES,
  SIGNED_UPLOAD_TTL_SECONDS,
  ALLOWED_MIME_TYPES,
  ALLOWED_TYPE_LABEL,
  EMBEDDING_MODEL,
  EMBEDDING_DIMS,
} from './config';
export type { AllowedMimeType } from './config';

// Schema-derived row aliases. These are `export type` only — they are erased at
// compile time, so re-exporting them here does NOT pull the `server-only`
// guarded module into a client bundle.
// Pure helpers — no I/O, safe to import from anywhere.
export { slugifyFilename, buildStoragePath, validateUploadRequest } from './store/paths';
export type { UploadRequestInput, ValidatedUploadRequest } from './store/paths';

// Server-only I/O. These pull in `server-only`, so importing lib/rag from a
// client component is a build error — which is the point.
export {
  findByContentHash,
  createDocument,
  listDocuments,
  getDocument,
  deleteDocumentRow,
} from './store/documents';
export { createSignedUpload, removeObject } from './store/storage';
export type { SignedUpload } from './store/storage';

export type {
  DocumentRow,
  DocumentInsert,
  DocumentUpdate,
  ChunkRow,
  ChunkInsert,
  MatchChunksArgs,
  MatchChunksResult,
} from './store/client';

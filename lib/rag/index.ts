// The public surface of lib/rag.
// Route handlers import from here ONLY — never from lib/rag/store/* directly.

export type { DocumentStatus, DocumentRecord } from './types';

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
export type {
  DocumentRow,
  DocumentInsert,
  DocumentUpdate,
  ChunkRow,
  ChunkInsert,
  MatchChunksArgs,
  MatchChunksResult,
} from './store/client';

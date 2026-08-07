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

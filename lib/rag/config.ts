/**
 * Every tunable constant for the RAG pipeline lives here.
 * No call site may inline any of these values (PITFALLS Pitfall 1).
 */

export const STORAGE_BUCKET = 'documents';
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB (DOC-06)
export const SIGNED_UPLOAD_TTL_SECONDS = 60 * 60 * 2; // 2 h

export const ALLOWED_MIME_TYPES = {
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'text/markdown': '.md',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
} as const;

export type AllowedMimeType = keyof typeof ALLOWED_MIME_TYPES;

export const ALLOWED_TYPE_LABEL = 'PDF, DOCX, TXT, Markdown';

// Reserved for Phase 3 — declared here so no call site ever inlines them (PITFALLS Pitfall 1).
export const EMBEDDING_MODEL = 'text-embedding-3-small';
export const EMBEDDING_DIMS = 1536;

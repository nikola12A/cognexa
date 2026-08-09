/**
 * Shared domain types for the RAG pipeline.
 * Phase 1 subset — Phase 2 and Phase 3 append to this file.
 */

export type DocumentStatus = 'uploaded' | 'processing' | 'ready' | 'failed';

export type DocumentRecord = {
  id: string;
  tenantId: string;
  title: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  storageBucket: string;
  storagePath: string;
  status: DocumentStatus;
  errorMessage: string | null;
  pageCount: number | null;
  charCount: number | null;
  chunkCount: number;
  language: string | null;
  contentHash: string | null;
  createdAt: string;
  updatedAt: string;
  processedAt: string | null;
};

/**
 * The camelCase projection returned by `GET /api/documents`.
 *
 * Deliberately a strict subset of {@link DocumentRecord}: `storage_path`,
 * `content_hash` and `tenant_id` are internal and must never reach a browser.
 */
export type DocumentSummary = {
  id: string;
  title: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  status: DocumentStatus;
  errorMessage: string | null;
  chunkCount: number;
  createdAt: string;
};

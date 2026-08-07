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

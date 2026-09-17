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
  /**
   * SCOPE-02. The client that owns this document, REQUIRED and never nullable — `0004`
   * made `documents.client_id` NOT NULL, and the per-row reassignment select on
   * `/documents` has to render a current value rather than an absence. An optional
   * declaration here would also trip `rag-boundary`'s surface 6, which is the point:
   * "this document has no client" is not a state this product has.
   */
  clientId: string;
  title: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  status: DocumentStatus;
  errorMessage: string | null;
  chunkCount: number;
  createdAt: string;
  /**
   * D-05's UI half. `documents_touch_updated_at` stamps this on every update, so
   * a `processing` row whose `updatedAt` is older than `PROCESSING_STALE_AFTER_MS`
   * is provably not running any more — which is what lets the list offer a retry
   * instead of an endless spinner.
   */
  updatedAt: string;
};

/**
 * SCOPE-01. The camelCase projection returned by `GET /api/clients`.
 *
 * `tenantId` is deliberately absent, for the same reason it is absent from
 * {@link DocumentSummary}: it is the tenancy boundary itself and has no business
 * reaching a browser.
 *
 * `archivedAt` is a timestamp rather than a boolean because SCOPE-10 makes archiving the
 * only removal this product offers, and "when" is the thing an operator asks next. The UI
 * branches on `archivedAt !== null`.
 *
 * `isShared` is DERIVED, never stored — `deriveSharedClientId(tenantId)` compared against
 * the row's id. It exists so no browser-side surface has to recognise the firm-wide tier by
 * its (frozen, but still human) name: the shared row must sort first, must be the upload
 * selector's default, and must never be offered an archive button, and all three are then
 * data-driven rather than a string comparison waiting to be broken by a rename.
 */
export type ClientSummary = {
  id: string;
  name: string;
  archivedAt: string | null;
  /** SCOPE-10's visible consequence: archiving must not change this number. */
  documentCount: number;
  isShared: boolean;
  createdAt: string;
  updatedAt: string;
};

/**
 * The camelCase projection of a `chunks` row for the debug view (D-24).
 *
 * `embedding` is absent by construction — 1536 floats that must never reach a
 * browser. `pageFrom` / `pageTo` are present because the debug view re-derives an
 * approximation of D-16's empty-page list from them; the exact list is never
 * persisted.
 */
export type ChunkListItem = {
  id: string;
  chunkIndex: number;
  content: string;
  tokenCount: number;
  pageFrom: number | null;
  pageTo: number | null;
  headingPath: string | null;
  charStart: number | null;
  charEnd: number | null;
};

/** The minimal projection the embedding write path reads. `embedding` is never
 *  selected back into the application — 1536 floats for zero value. */
export type ChunkForEmbedding = {
  id: string;
  documentId: string | null; // null for the per-document read, set for the backfill read
  content: string;
  headingPath: string | null;
};

/** D-13's summary line on /documents/[id]. */
export type ChunkEmbeddingStatus = {
  total: number;
  embedded: number;
  model: string | null;
  dims: number | null;
};

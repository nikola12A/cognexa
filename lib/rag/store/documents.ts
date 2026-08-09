import 'server-only';

import { STORAGE_BUCKET } from '../config';
import { RagError } from '../errors';
import { getTenantId } from '../tenant';
import type { DocumentSummary } from '../types';
import { ragClient, type DocumentRow } from './client';
import { buildStoragePath } from './paths';

/**
 * Every read and write of `documents` lives in this file.
 *
 * `ragClient()` uses the service-role key, so it bypasses RLS entirely and there
 * is no database safety net until Milestone 2. The `.eq('tenant_id', tenantId)`
 * on every query below IS the tenancy boundary. No function here accepts a
 * tenant argument — each resolves it through `getTenantId()` — so a call site
 * cannot pass the wrong one or forget it.
 *
 * `select('*')` is banned here: an explicit column list means a future column
 * (an API key, a raw extraction blob) cannot silently start flowing to the UI.
 */

/** Every column of `documents`, in schema order. The explicit alternative to `*`. */
// Must stay a single string literal: supabase-js infers the row type from the
// literal, and a `+`-concatenated string degrades to `string` and loses it.
// prettier-ignore
const DOCUMENT_COLUMNS = 'id, tenant_id, title, filename, mime_type, byte_size, storage_bucket, storage_path, status, error_message, page_count, char_count, chunk_count, language, content_hash, created_at, updated_at, processed_at';

/** The subset the documents list UI needs. Nothing sensitive, nothing large. */
const SUMMARY_COLUMNS =
  'id, title, filename, mime_type, byte_size, status, error_message, chunk_count, created_at';

const UNIQUE_VIOLATION = '23505';

type SummaryRow = Pick<
  DocumentRow,
  | 'id'
  | 'title'
  | 'filename'
  | 'mime_type'
  | 'byte_size'
  | 'status'
  | 'error_message'
  | 'chunk_count'
  | 'created_at'
>;

function toSummary(row: SummaryRow): DocumentSummary {
  return {
    id: row.id,
    title: row.title,
    filename: row.filename,
    mimeType: row.mime_type,
    byteSize: row.byte_size,
    status: row.status,
    errorMessage: row.error_message,
    chunkCount: row.chunk_count,
    createdAt: row.created_at,
  };
}

/**
 * DOC-05. `documents_tenant_hash_idx` is a partial unique index on
 * `(tenant_id, content_hash) where content_hash is not null`, so this lookup is
 * an index probe rather than a scan.
 */
export async function findByContentHash(contentHash: string): Promise<DocumentRow | null> {
  const tenantId = await getTenantId();
  const { data, error } = await ragClient()
    .from('documents')
    .select(DOCUMENT_COLUMNS)
    .eq('tenant_id', tenantId)
    .eq('content_hash', contentHash)
    .maybeSingle();

  if (error) {
    console.error('[DATABASE] findByContentHash', error);
    throw new RagError('DATABASE', 'Could not check for an existing document.', error);
  }
  return data;
}

export async function createDocument(input: {
  title?: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  contentHash: string;
}): Promise<{ id: string; storagePath: string }> {
  const tenantId = await getTenantId();

  // The id is generated here rather than by Postgres so the storage path — which
  // embeds it — is known before the insert round-trip. One statement, no update.
  const id = crypto.randomUUID();
  const storagePath = buildStoragePath(tenantId, id, input.filename, input.mimeType);

  const { error } = await ragClient()
    .from('documents')
    .insert({
      id,
      tenant_id: tenantId,
      title: input.title?.trim() || input.filename,
      filename: input.filename,
      mime_type: input.mimeType,
      byte_size: input.byteSize,
      storage_bucket: STORAGE_BUCKET,
      storage_path: storagePath,
      status: 'uploaded',
      content_hash: input.contentHash,
    });

  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      throw new RagError(
        'DUPLICATE',
        'This exact file was already uploaded. Duplicate uploads are blocked by content_hash.',
        error,
      );
    }
    // The raw Postgres message can name columns, constraints and values. It goes
    // to the server log and nowhere else.
    console.error('[DATABASE] createDocument', error);
    throw new RagError('DATABASE', 'Could not save the document.', error);
  }

  return { id, storagePath };
}

export async function listDocuments(): Promise<DocumentSummary[]> {
  const tenantId = await getTenantId();
  const { data, error } = await ragClient()
    .from('documents')
    .select(SUMMARY_COLUMNS)
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('[DATABASE] listDocuments', error);
    throw new RagError('DATABASE', 'Could not load your documents.', error);
  }
  return (data ?? []).map(toSummary);
}

export async function getDocument(id: string): Promise<DocumentRow> {
  const tenantId = await getTenantId();
  const { data, error } = await ragClient()
    .from('documents')
    .select(DOCUMENT_COLUMNS)
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .maybeSingle();

  if (error) {
    console.error('[DATABASE] getDocument', error);
    throw new RagError('DATABASE', 'Could not load the document.', error);
  }
  if (!data) {
    // Identical response whether the row is absent or belongs to another tenant:
    // a distinguishable 403 would confirm the id exists.
    throw new RagError('NOT_FOUND', 'Document not found.');
  }
  return data;
}

/** Deletes the row only. `chunks` cascade; the Storage object does NOT — see storage.ts. */
export async function deleteDocumentRow(id: string): Promise<void> {
  const tenantId = await getTenantId();
  const { error } = await ragClient()
    .from('documents')
    .delete()
    .eq('tenant_id', tenantId)
    .eq('id', id);

  if (error) {
    console.error('[DATABASE] deleteDocumentRow', error);
    throw new RagError('DATABASE', 'Could not delete the document.', error);
  }
}

import 'server-only';
import { randomUUID } from 'node:crypto';
import type { Identity } from '@/lib/auth/session';
import type { Database, Json } from '@/lib/database.types';
import { getTenantId } from '@/lib/rag/tenant';
import type { ExtractedDocument } from '../extract/schema';
import type { EventExtraction, InboxClassification, SalesExtraction } from '../extract/inbox-schema';
import {
  canReject, canSetKind, inboxStoragePath, isInboxKind, isInboxStatus, isTenantInboxPath, statusForKind,
  type InboxConfidence, type InboxKind, type InboxStatus,
} from '../inbox';
import { db, fail, INVOICE_BUCKET, WarehouseError } from './repo';

/**
 * „Входяща кутия“ — the server's only door to wh_inbox_items. Service role, so EVERY query filters
 * tenant_id explicitly. This module only reads and writes; the AI call lives in the routes (which may
 * import lib/warehouse/extract), so nothing here can be mistaken for a place that talks to a model.
 */

export type InboxItem = {
  id: string;
  kind: InboxKind;
  aiKind: InboxKind | null;
  aiConfidence: InboxConfidence | null;
  status: InboxStatus;
  source: 'text' | 'file';
  originalText: string | null;
  hasFile: boolean;
  fileName: string;
  mimeType: string | null;
  byteSize: number | null;
  title: string;
  aiReason: string;
  /** Invoice data — only for kind 'invoice' (D-C). */
  extracted: ExtractedDocument | null;
  /** Stage 2: what the AI read as sold — only for kind 'sales' (D-C). */
  sales: SalesExtraction | null;
  event: EventExtraction | null;
  warnings: string[];
  receiptId: string | null;
  /** Stage 2: the sale a confirmed sales item became. */
  saleId: string | null;
  createdByName: string;
  decidedByName: string;
  decidedAt: string | null;
  createdAt: string;
  /** Present when there is a stored file: an admin-only redirect to a 60-second signed URL. */
  fileUrl?: string;
};

type Row = {
  id: string; kind: string; ai_kind: string | null; ai_confidence: string | null; status: string; source: string;
  original_text: string | null; file_path: string | null; file_name: string; mime_type: string | null;
  byte_size: number | null; title: string; ai_reason: string; extracted: Json | null; warnings: Json;
  receipt_id: string | null; sale_id: string | null; created_by_name: string; decided_by_name: string; decided_at: string | null; created_at: string;
};

const COLUMNS = 'id, kind, ai_kind, ai_confidence, status, source, original_text, file_path, file_name, mime_type, byte_size, title, ai_reason, extracted, warnings, receipt_id, sale_id, created_by_name, decided_by_name, decided_at, created_at';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const userId = (i: Identity | null) => (i && UUID.test(i.userId) ? i.userId : null);

/** `extracted` holds either an invoice document or `{ type: 'sales', ... }` (D-C). */
function isSalesShaped(x: Json | null): boolean {
  return !!x && typeof x === 'object' && !Array.isArray(x) && (x as Record<string, Json>).type === 'sales';
}

function toSales(x: Json | null): SalesExtraction | null {
  if (!isSalesShaped(x)) return null;
  const o = x as Record<string, unknown>;
  const lines = Array.isArray(o.lines) ? o.lines : [];
  return {
    date: typeof o.date === 'string' ? o.date : null,
    lines: lines.filter((l): l is Record<string, unknown> => !!l && typeof l === 'object').map((l) => ({
      name: typeof l.name === 'string' ? l.name : '',
      ourRecipe: typeof l.ourRecipe === 'string' ? l.ourRecipe : null,
      quantity: typeof l.quantity === 'number' && Number.isFinite(l.quantity) ? l.quantity : null,
      unit: typeof l.unit === 'string' ? l.unit : null,
    })),
    warnings: Array.isArray(o.warnings) ? o.warnings.filter((w): w is string => typeof w === 'string') : [],
  };
}

function toItem(r: Row): InboxItem {
  const kind: InboxKind = isInboxKind(r.kind) ? r.kind : 'unclear';
  const isEvent = r.extracted && typeof r.extracted === 'object' && !Array.isArray(r.extracted) && r.extracted.type === 'event_order';
  return {
    id: r.id,
    kind,
    aiKind: isInboxKind(r.ai_kind) ? r.ai_kind : null,
    aiConfidence: r.ai_confidence === 'high' || r.ai_confidence === 'medium' || r.ai_confidence === 'low' ? r.ai_confidence : null,
    status: isInboxStatus(r.status) ? r.status : 'new',
    source: r.source === 'file' ? 'file' : 'text',
    originalText: r.original_text,
    hasFile: !!r.file_path,
    fileName: r.file_name,
    mimeType: r.mime_type,
    byteSize: r.byte_size,
    title: r.title,
    aiReason: r.ai_reason,
    extracted: kind === 'invoice' && r.extracted && !isEvent && !isSalesShaped(r.extracted) ? (r.extracted as unknown as ExtractedDocument) : null,
    event: kind === 'event_order' && isEvent ? r.extracted as unknown as EventExtraction : null,
    sales: kind === 'sales' ? toSales(r.extracted) : null,
    warnings: Array.isArray(r.warnings) ? (r.warnings as unknown[]).filter((w): w is string => typeof w === 'string') : [],
    receiptId: r.receipt_id,
    saleId: r.sale_id,
    createdByName: r.created_by_name,
    decidedByName: r.decided_by_name,
    decidedAt: r.decided_at,
    createdAt: r.created_at,
    ...(r.file_path ? { fileUrl: `/api/warehouse/inbox/${r.id}/file` } : {}),
  };
}

/** A signed upload URL for ONE new object under '<tenant>/inbox/<uuid>/'. The browser PUTs the bytes there. */
export async function createInboxUpload(filename: string): Promise<{ path: string; signedUrl: string; token: string }> {
  const t = await getTenantId();
  const path = inboxStoragePath(t, randomUUID(), filename);
  const { data, error } = await db().storage.from(INVOICE_BUCKET).createSignedUploadUrl(path);
  if (error || !data) fail('inbox signed upload', error ?? {});
  // supabase-js returns a path-relative URL in some versions and an absolute one in others.
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const signedUrl = /^https?:\/\//.test(data.signedUrl)
    ? data.signedUrl
    : `${(base ?? '').replace(/\/$/, '')}${data.signedUrl.startsWith('/') ? '' : '/'}${data.signedUrl}`;
  if (!/^https?:\/\//.test(signedUrl)) throw new WarehouseError('CONFIG', 'Supabase environment variables are not set');
  return { path, signedUrl, token: data.token };
}

export type InboxInput =
  | { source: 'text'; text: string; fileName?: string }
  | { source: 'file'; path: string; fileName: string; mimeType: string; byteSize: number };

/** True when `path` is this tenant's inbox object (checked before ANY download). */
export async function isOwnInboxPath(path: string): Promise<boolean> {
  return isTenantInboxPath(await getTenantId(), path);
}

/**
 * Store one input with what the AI said. `c` null = the AI failed: the item is STILL stored
 * (kind 'unclear', status 'new') so an upload is never lost.
 */
export async function createInboxItem(
  input: InboxInput, c: InboxClassification | null, identity: Identity | null, failWarning?: string,
): Promise<InboxItem> {
  const t = await getTenantId();
  if (input.source === 'file' && !isTenantInboxPath(t, input.path)) throw new WarehouseError('INVALID', 'Невалиден файл.');
  const kind: InboxKind = c?.kind ?? 'unclear';
  const warnings = [...(c?.warnings ?? []), ...(failWarning ? [failWarning] : [])];
  const { data, error } = await db().from('wh_inbox_items').insert({
    tenant_id: t,
    kind,
    ai_kind: c?.aiKind ?? null,
    ai_confidence: c?.confidence ?? null,
    status: statusForKind(kind),
    source: input.source,
    original_text: input.source === 'text' ? input.text : null,
    file_path: input.source === 'file' ? input.path : null,
    file_name: input.fileName ?? '',
    mime_type: input.source === 'file' ? input.mimeType : input.fileName ? 'text/plain' : null,
    byte_size: input.source === 'file' ? input.byteSize : null,
    title: c?.title ?? (input.source === 'file' ? input.fileName : input.text.slice(0, 80)),
    ai_reason: c?.reason ?? '',
    extracted: (kind === 'event_order' && c?.event ? { type: 'event_order', ...c.event }
      : kind === 'sales' && c?.sales ? { type: 'sales', ...c.sales } : c?.invoice ?? null) as unknown as Json,
    warnings: warnings as unknown as Json,
    created_by: userId(identity),
    created_by_name: identity?.name ?? '',
  }).select(COLUMNS).single();
  if (error || !data) fail('create inbox item', error ?? {});
  return toItem(data as Row);
}

export async function listInboxItems(filter: { status?: InboxStatus; kind?: InboxKind } = {}): Promise<InboxItem[]> {
  const t = await getTenantId();
  let q = db().from('wh_inbox_items').select(COLUMNS).eq('tenant_id', t);
  if (filter.status) q = q.eq('status', filter.status);
  if (filter.kind) q = q.eq('kind', filter.kind);
  const { data, error } = await q.order('created_at', { ascending: false }).limit(200);
  if (error) fail('list inbox', error);
  return (data as Row[]).map(toItem);
}

export async function getInboxItem(id: string): Promise<InboxItem> {
  const t = await getTenantId();
  const { data, error } = await db().from('wh_inbox_items').select(COLUMNS).eq('tenant_id', t).eq('id', id).maybeSingle();
  if (error) fail('get inbox item', error);
  if (!data) throw new WarehouseError('NOT_FOUND', 'Записът не е намерен.');
  return toItem(data as Row);
}

const OPEN_STATUSES: InboxStatus[] = ['new', 'awaiting_stage', 'awaiting_confirmation'];
const STATE_CONFLICT = 'Този запис вече е потвърден или отхвърлен.';

/**
 * A human picks the kind. `extracted` is set only when the route had to read an invoice
 * (the item had no invoice data yet). The status follows the kind.
 */
export async function setInboxKind(
  id: string, kind: InboxKind, identity: Identity | null, extracted?: ExtractedDocument,
): Promise<InboxItem> {
  const t = await getTenantId();
  const cur = await getInboxItem(id);
  if (!canSetKind(cur.status)) throw new WarehouseError('CONFLICT', STATE_CONFLICT);
  const patch: Database['public']['Tables']['wh_inbox_items']['Update'] = {
    kind, status: statusForKind(kind),
    decided_by: userId(identity), decided_by_name: identity?.name ?? '', decided_at: new Date().toISOString(),
  };
  if (extracted) {
    patch.extracted = extracted as unknown as Json;
    patch.warnings = cur.warnings.filter((w) => !w.startsWith('Автоматичното разпознаване')) as unknown as Json;
  }
  const { data, error } = await db().from('wh_inbox_items').update(patch)
    .eq('tenant_id', t).eq('id', id).in('status', OPEN_STATUSES).select(COLUMNS).maybeSingle();
  if (error) fail('set inbox kind', error);
  if (!data) throw new WarehouseError('CONFLICT', STATE_CONFLICT);
  return toItem(data as Row);
}

export async function rejectInboxItem(id: string, identity: Identity | null): Promise<InboxItem> {
  const t = await getTenantId();
  const cur = await getInboxItem(id);
  if (!canReject(cur.status)) throw new WarehouseError('CONFLICT', STATE_CONFLICT);
  const { data, error } = await db().from('wh_inbox_items').update({
    status: 'rejected', decided_by: userId(identity), decided_by_name: identity?.name ?? '', decided_at: new Date().toISOString(),
  }).eq('tenant_id', t).eq('id', id).in('status', OPEN_STATUSES).select(COLUMNS).maybeSingle();
  if (error) fail('reject inbox item', error);
  if (!data) throw new WarehouseError('CONFLICT', STATE_CONFLICT);
  return toItem(data as Row);
}

export type InboxSource = { data: Uint8Array; mediaType: string; filename: string } | { text: string };

/** The original input: the typed text, or the file's bytes downloaded from Storage (never from a request body). */
export async function loadInboxSource(id: string): Promise<InboxSource> {
  const t = await getTenantId();
  const { data, error } = await db().from('wh_inbox_items')
    .select('source, original_text, file_path, file_name, mime_type').eq('tenant_id', t).eq('id', id).maybeSingle();
  if (error) fail('load inbox source', error);
  if (!data) throw new WarehouseError('NOT_FOUND', 'Записът не е намерен.');
  if (data.source === 'text' || !data.file_path) return { text: data.original_text ?? '' };
  return downloadInboxFile(data.file_path, data.mime_type ?? 'application/octet-stream', data.file_name);
}

/** Download one of THIS tenant's inbox objects. */
export async function downloadInboxFile(path: string, mediaType: string, filename: string): Promise<InboxSource> {
  const t = await getTenantId();
  if (!isTenantInboxPath(t, path)) throw new WarehouseError('INVALID', 'Невалиден файл.');
  const { data, error } = await db().storage.from(INVOICE_BUCKET).download(path);
  if (error || !data) {
    console.error('[INBOX] download', error);
    throw new WarehouseError('NOT_FOUND', 'Каченият файл не е намерен — качете го отново.');
  }
  return { data: new Uint8Array(await data.arrayBuffer()), mediaType, filename: filename || 'document' };
}

/** Which inbox item (if any) a receipt came from. */
export async function inboxItemForReceipt(receiptId: string): Promise<{ id: string; createdAt: string } | null> {
  const t = await getTenantId();
  const { data, error } = await db().from('wh_inbox_items').select('id, created_at')
    .eq('tenant_id', t).eq('receipt_id', receiptId).maybeSingle();
  if (error) fail('inbox for receipt', error);
  return data ? { id: data.id, createdAt: data.created_at } : null;
}

/** A 60-second signed URL for an inbox item's original file. */
export async function inboxFileSignedUrl(id: string): Promise<string> {
  const t = await getTenantId();
  const { data, error } = await db().from('wh_inbox_items').select('file_path').eq('tenant_id', t).eq('id', id).maybeSingle();
  if (error) fail('find inbox file', error);
  if (!data?.file_path) throw new WarehouseError('NOT_FOUND', 'Няма прикачен файл.');
  const signed = await db().storage.from(INVOICE_BUCKET).createSignedUrl(data.file_path, 60);
  if (signed.error || !signed.data) fail('sign inbox file', signed.error ?? {});
  return signed.data.signedUrl;
}

/**
 * The firm's supplier and active-article names, for the AI to align what it reads with ours — and
 * (stage 2) its active AND draft recipes (not inactive — a draft still gets a warning on the review screen) as „КОД — Име (единица)“, so sold dishes can be named as ours.
 */
export async function inboxCatalog(): Promise<{ suppliers: string[]; articles: string[]; recipes: string[] }> {
  const t = await getTenantId();
  const c = db();
  const [cp, ar, rc] = await Promise.all([
    c.from('wh_counterparties').select('name').eq('tenant_id', t).order('name'),
    c.from('wh_articles').select('name, active').eq('tenant_id', t).order('name'),
    c.from('wh_recipes').select('code, name, unit, status').eq('tenant_id', t).order('code'),
  ]);
  if (cp.error) fail('inbox catalog counterparties', cp.error);
  if (ar.error) fail('inbox catalog articles', ar.error);
  if (rc.error) fail('inbox catalog recipes', rc.error);
  return {
    suppliers: (cp.data ?? []).map((r) => r.name),
    articles: (ar.data ?? []).filter((r) => r.active).map((r) => r.name),
    recipes: (rc.data ?? []).filter((r) => r.status !== 'Неактивна').map((r) => `${r.code} — ${r.name} (${r.unit})`),
  };
}

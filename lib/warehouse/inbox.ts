/**
 * Automation stage 1 — „Входяща кутия“: kinds, statuses, labels and the small rules around them.
 * Pure: no imports, no I/O — runs in the browser, on the server and in node --test.
 */

export const INBOX_KINDS = ['invoice', 'sales', 'event_order', 'recipe', 'other_document', 'unclear'] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];

export const INBOX_STATUSES = ['new', 'awaiting_confirmation', 'confirmed', 'rejected', 'awaiting_stage'] as const;
export type InboxStatus = (typeof INBOX_STATUSES)[number];

export const INBOX_CONFIDENCES = ['high', 'medium', 'low'] as const;
export type InboxConfidence = (typeof INBOX_CONFIDENCES)[number];

export const KIND_LABELS: Record<InboxKind, string> = {
  invoice: 'Фактура / стокова разписка',
  sales: 'Продажби',
  event_order: 'Поръчка за събитие',
  recipe: 'Рецепта',
  other_document: 'Друг документ',
  unclear: 'Неясно',
};

export const STATUS_LABELS: Record<InboxStatus, string> = {
  new: 'Нов',
  awaiting_confirmation: 'Чака потвърждение',
  confirmed: 'Потвърден',
  rejected: 'Отхвърлен',
  awaiting_stage: 'Очаква следващ етап',
};

/** What happens to each kind today — honest: only invoices go all the way in this stage. */
export const NEXT_STAGE_MESSAGES: Record<InboxKind, { text: string; href?: string; linkLabel?: string }> = {
  invoice: { text: 'Прегледайте разпознатите данни и потвърдете — нищо не влиза в склада преди „Запази“.' },
  sales: { text: 'Отворете „Прегледай и изпиши“, за да изпишете продажбите по рецептите.' },
  event_order: { text: 'Прегледайте нужните продукти и създайте заявки за недостига без изписване.' },
  recipe: {
    text: 'Въвеждане на рецепта от снимка или текст идва в следващ етап. Засега я въведете ръчно в Рецептурник.',
    href: '/warehouse/recipes', linkLabel: 'Към Рецептурник',
  },
  other_document: {
    text: 'Прилича на документ за справки. Качете го в „Документи“, за да може чатът да отговаря по него.',
    href: '/documents', linkLabel: 'Към Документи',
  },
  unclear: { text: 'Не е ясно какво е това — изберете вид.' },
};

/** Where a freshly classified (or re-labelled) item lands. Stage 2: sales are confirmed here too. */
export function statusForKind(kind: InboxKind): InboxStatus {
  if (kind === 'invoice' || kind === 'sales' || kind === 'event_order') return 'awaiting_confirmation';
  if (kind === 'unclear') return 'new';
  return 'awaiting_stage';
}

const OPEN: readonly InboxStatus[] = ['new', 'awaiting_stage', 'awaiting_confirmation'];
export const isOpenStatus = (s: InboxStatus): boolean => OPEN.includes(s);
export const canSetKind = (s: InboxStatus): boolean => OPEN.includes(s);
export const canReject = (s: InboxStatus): boolean => OPEN.includes(s);

/** A sales item a human can still review and issue (stage-1 items were left in awaiting_stage). */
export const isConfirmableSales = (kind: InboxKind, status: InboxStatus): boolean =>
  kind === 'sales' && (status === 'awaiting_confirmation' || status === 'awaiting_stage');

export const isConfirmableEvent = (kind: InboxKind, status: InboxStatus) =>
  kind === 'event_order' && (status === 'awaiting_confirmation' || status === 'awaiting_stage');

export const SALES_NO_LINES_WARNING = 'Не успях да прочета продадените позиции — попълнете ръчно.';

export const isInboxKind = (v: unknown): v is InboxKind => typeof v === 'string' && (INBOX_KINDS as readonly string[]).includes(v);
export const isInboxStatus = (v: unknown): v is InboxStatus => typeof v === 'string' && (INBOX_STATUSES as readonly string[]).includes(v);

// ---------- limits (D-G) ----------
export const TEXT_MAX = 20_000;
export const FILE_MAX = 20 * 1024 * 1024;
export const TEXTFILE_MAX = 200 * 1024;

export const UNSUPPORTED_OFFICE_MESSAGE = 'Word/Excel още не се четат тук — запишете като PDF или качете в Документи.';
export const UNSUPPORTED_MESSAGE = 'Този вид файл не се поддържа. Качете снимка (JPG, PNG, WEBP), PDF или .txt/.csv.';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** Safe object name: same rule as createReceipt (NFKD, anything but word chars / . / - → _, last 80 chars). */
export function safeFileName(filename: string): string {
  const s = (filename || 'file').normalize('NFKD').replace(/[^\w.-]+/g, '_').slice(-80);
  return s || 'file';
}

/** '<tenant>/inbox/<uuid>/<safe-name>' in the private `invoices` bucket. */
export function inboxStoragePath(tenantId: string, id: string, filename: string): string {
  return `${tenantId}/inbox/${id}/${safeFileName(filename)}`;
}

/** Only this tenant's inbox folder, one uuid level, a plain file name — no traversal. */
export function isTenantInboxPath(tenantId: string, path: string): boolean {
  if (typeof path !== 'string' || !tenantId || path.includes('..') || path.startsWith('/') || path.includes('\\')) return false;
  const prefix = `${tenantId}/inbox/`;
  if (!path.startsWith(prefix)) return false;
  return new RegExp(`^${UUID}/[\\w.-]{1,80}$`, 'i').test(path.slice(prefix.length));
}

export type InputKind =
  | { ok: true; kind: 'file'; mediaType: string }
  | { ok: true; kind: 'text-file'; mediaType: string }
  | { ok: false; status: 413 | 415; message: string };

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function ext(filename: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(filename || '');
  return m ? m[1].toLowerCase() : '';
}

/** What we can read, and how: images / PDF go to the model as files; .txt / .csv are decoded as text. */
export function classifyInputKind(mimeType: string, filename: string, size: number): InputKind {
  const mt = (mimeType || '').toLowerCase();
  const e = ext(filename);
  const tooBig = (max: number): InputKind => ({
    ok: false, status: 413,
    message: `Файлът е твърде голям (до ${max >= 1024 * 1024 ? `${max / 1024 / 1024} MB` : `${max / 1024} KB`}).`,
  });
  if (IMAGE_TYPES.includes(mt) || (!mt && ['jpg', 'jpeg', 'png', 'webp'].includes(e))) {
    if (size > FILE_MAX) return tooBig(FILE_MAX);
    return { ok: true, kind: 'file', mediaType: mt || (e === 'png' ? 'image/png' : e === 'webp' ? 'image/webp' : 'image/jpeg') };
  }
  if (mt === 'application/pdf' || e === 'pdf') {
    if (size > FILE_MAX) return tooBig(FILE_MAX);
    return { ok: true, kind: 'file', mediaType: 'application/pdf' };
  }
  if (['text/plain', 'text/csv'].includes(mt) || ['txt', 'csv'].includes(e)) {
    if (size > TEXTFILE_MAX) return tooBig(TEXTFILE_MAX);
    return { ok: true, kind: 'text-file', mediaType: e === 'csv' || mt === 'text/csv' ? 'text/csv' : 'text/plain' };
  }
  if (['doc', 'docx', 'xls', 'xlsx', 'odt', 'ods', 'rtf'].includes(e)
    || mt.includes('word') || mt.includes('excel') || mt.includes('spreadsheet') || mt.includes('officedocument')) {
    return { ok: false, status: 415, message: UNSUPPORTED_OFFICE_MESSAGE };
  }
  return { ok: false, status: 415, message: UNSUPPORTED_MESSAGE };
}

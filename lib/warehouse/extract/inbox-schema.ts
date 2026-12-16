import { z } from 'zod';
import { relativeEventDate, sofiaDate } from '../events';
import { INBOX_CONFIDENCES, INBOX_KINDS, SALES_NO_LINES_WARNING, type InboxConfidence, type InboxKind } from '../inbox';
import { ExtractedDocumentSchema, normaliseExtraction, type ExtractedDocument } from './schema';

/**
 * What the model returns for one inbox input: its kind, how sure it is, a short title, why — and,
 * ONLY for invoices, the extracted document (same shape as the invoice extraction). One call (D-A).
 *
 * Every field is required (nullable where needed) — OpenAI strict structured outputs.
 * No AI import here, so this file is unit-testable.
 */
/**
 * Stage 2 (D-A): what was sold, read by the SAME call. Every field required-but-nullable (strict).
 * `ourRecipe` is the EXACT code or name from the firm's active recipes, or null — never invented.
 */
export const SalesExtractionSchema = z.object({
  date: z.string().nullable().describe('датата на продажбите YYYY-MM-DD, само ако е написана; иначе null'),
  lines: z.array(z.object({
    name: z.string().describe('продаденото ястие/артикул, както е написано'),
    ourRecipe: z.string().nullable().describe('ТОЧНИЯТ код или име от нашия списък с рецепти, ако очевидно е същото; иначе null'),
    quantity: z.number().nullable().describe('продадено количество, само ако е написано (бройки/порции, не пари); иначе null'),
    unit: z.string().nullable().describe('порция, бр., кг … или null'),
  })),
  warnings: z.array(z.string()).describe('предупреждения на български — какво не се чете'),
});
export type SalesExtractionRaw = z.infer<typeof SalesExtractionSchema>;
export type SalesLine = { name: string; ourRecipe: string | null; quantity: number | null; unit: string | null };
export type SalesExtraction = { date: string | null; lines: SalesLine[]; warnings: string[] };

export const EventExtractionSchema = z.object({
  date: z.string().nullable().describe('Изрично посочена дата с година, YYYY-MM-DD. Иначе null.'),
  relativeDay: z.string().nullable().describe('Точният израз за деня, напр. „в събота“, „утре“, иначе null'),
  guests: z.number().nullable().describe('Брой гости само ако е изрично написан'),
  note: z.string().nullable().describe('Допълнителни указания от поръчката'),
  lines: z.array(z.object({
    name: z.string().describe('Ястие от менюто както е написано'),
    ourRecipe: z.string().nullable(),
    quantity: z.number().nullable().describe('Изрично заявено количество за това ястие, иначе null'),
  })),
  warnings: z.array(z.string()),
});
export type EventExtraction = Omit<z.infer<typeof EventExtractionSchema>, 'relativeDay'>;

export const InboxClassificationSchema = z.object({
  kind: z.enum(INBOX_KINDS),
  confidence: z.enum(INBOX_CONFIDENCES),
  title: z.string().describe('кратко описание на български, до 80 знака'),
  reason: z.string().describe('защо — едно изречение на български'),
  invoice: ExtractedDocumentSchema.nullable(),
  sales: SalesExtractionSchema.nullable(),
  event: EventExtractionSchema.nullable(),
});
export type InboxClassificationRaw = z.infer<typeof InboxClassificationSchema>;

export type InboxClassification = {
  kind: InboxKind;
  /** What the model actually said (kept even when low confidence turns it into 'unclear'). */
  aiKind: InboxKind;
  confidence: InboxConfidence;
  title: string;
  reason: string;
  invoice: ExtractedDocument | null;
  /** Only for kind 'sales'. */
  sales: SalesExtraction | null;
  event: EventExtraction | null;
  warnings: string[];
};

export const NO_LINES_WARNING = 'Не успях да прочета редовете — попълнете ръчно.';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function validIsoDate(s: string | null | undefined): string | null {
  if (typeof s !== 'string' || !ISO_DATE.test(s.trim())) return null;
  const v = s.trim();
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? v : null;
}

const cleanOpt = (s: string | null | undefined, max: number): string | null => {
  const v = typeof s === 'string' ? s.trim().slice(0, max) : '';
  return v ? v : null;
};

/** Deterministic clean-up of the sales part: trimmed names, unreadable quantities → null + a warning. */
export function normaliseSalesExtraction(raw: SalesExtractionRaw | null | undefined): SalesExtraction {
  const warnings: string[] = (raw?.warnings ?? []).map((w) => String(w).trim()).filter(Boolean).slice(0, 20);
  const lines: SalesLine[] = [];
  for (const l of raw?.lines ?? []) {
    const name = (l.name ?? '').trim().slice(0, 200);
    if (!name) continue;
    let quantity: number | null = typeof l.quantity === 'number' && Number.isFinite(l.quantity) && l.quantity > 0
      ? Math.round(l.quantity * 1000) / 1000 : null;
    if (quantity === 0) quantity = null;
    if (quantity === null) warnings.push(`Ред „${name}“: количеството не се чете — попълнете.`);
    lines.push({ name, ourRecipe: cleanOpt(l.ourRecipe, 200), quantity, unit: cleanOpt(l.unit, 40) });
  }
  if (lines.length === 0) warnings.push(SALES_NO_LINES_WARNING);
  return { date: validIsoDate(raw?.date), lines: lines.slice(0, 200), warnings };
}

/** Deterministic clean-up after the model. */
export function normaliseClassification(raw: InboxClassificationRaw, today = sofiaDate()): InboxClassification {
  const warnings: string[] = [];
  const kind: InboxKind = raw.confidence === 'low' ? 'unclear' : raw.kind;
  let invoice: ExtractedDocument | null = null;
  let sales: SalesExtraction | null = null;
  let event: EventExtraction | null = null;
  if (kind === 'invoice') {
    if (raw.invoice) invoice = normaliseExtraction(raw.invoice);
    else warnings.push(NO_LINES_WARNING);
  }
  if (kind === 'sales') {
    sales = normaliseSalesExtraction(raw.sales ?? null);
    warnings.push(...sales.warnings);
  }
  if (kind === 'event_order') {
    const e = raw.event;
    const stated = validIsoDate(e?.date);
    const relative = e?.date ? null : relativeEventDate(e?.relativeDay ?? null, today);
    const date = stated ?? relative;
    const guests = e?.guests && Number.isSafeInteger(e.guests) && e.guests > 0 && e.guests <= 1e6 ? e.guests : null;
    const lines = (e?.lines ?? []).slice(0, 200).map((l) => ({
      name: l.name.trim().slice(0, 200), ourRecipe: cleanOpt(l.ourRecipe, 200),
      quantity: l.quantity && l.quantity >= 0.001 && l.quantity <= 1e6 ? Math.round(l.quantity * 1000) / 1000 : null,
    }));
    warnings.push(...(e?.warnings ?? []).filter(Boolean).slice(0, 20));
    if (!date) warnings.push('Уточнете датата на събитието.');
    if (relative) warnings.push('Проверете предложената дата за „' + e?.relativeDay + '“.');
    if (e?.guests != null && !guests) warnings.push('Проверете броя гости.');
    if (!lines.length) warnings.push('Добавете ястията и количествата за събитието.');
    if (lines.some((l) => !l.quantity)) warnings.push('Попълнете липсващите количества по ястия.');
    if ((e?.lines.length ?? 0) > 200) warnings.push('Обработени са само първите 200 реда.');
    event = { date, guests, lines, note: cleanOpt(e?.note, 500), warnings: [...warnings] };
  }
  return {
    kind,
    aiKind: raw.kind,
    confidence: raw.confidence,
    title: raw.title.trim().slice(0, 120),
    reason: raw.reason.trim().slice(0, 500),
    invoice,
    sales,
    event,
    warnings,
  };
}

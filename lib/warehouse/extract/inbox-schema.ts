import { z } from 'zod';
import { INBOX_CONFIDENCES, INBOX_KINDS, type InboxConfidence, type InboxKind } from '../inbox';
import { ExtractedDocumentSchema, normaliseExtraction, type ExtractedDocument } from './schema';

/**
 * What the model returns for one inbox input: its kind, how sure it is, a short title, why — and,
 * ONLY for invoices, the extracted document (same shape as the invoice extraction). One call (D-A).
 *
 * Every field is required (nullable where needed) — OpenAI strict structured outputs.
 * No AI import here, so this file is unit-testable.
 */
export const InboxClassificationSchema = z.object({
  kind: z.enum(INBOX_KINDS),
  confidence: z.enum(INBOX_CONFIDENCES),
  title: z.string().describe('кратко описание на български, до 80 знака'),
  reason: z.string().describe('защо — едно изречение на български'),
  invoice: ExtractedDocumentSchema.nullable(),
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
  warnings: string[];
};

export const NO_LINES_WARNING = 'Не успях да прочета редовете — попълнете ръчно.';

/** Deterministic clean-up after the model. */
export function normaliseClassification(raw: InboxClassificationRaw): InboxClassification {
  const warnings: string[] = [];
  const kind: InboxKind = raw.confidence === 'low' ? 'unclear' : raw.kind;
  let invoice: ExtractedDocument | null = null;
  if (kind === 'invoice') {
    if (raw.invoice) invoice = normaliseExtraction(raw.invoice);
    else warnings.push(NO_LINES_WARNING);
  }
  return {
    kind,
    aiKind: raw.kind,
    confidence: raw.confidence,
    title: raw.title.trim().slice(0, 120),
    reason: raw.reason.trim().slice(0, 500),
    invoice,
    warnings,
  };
}

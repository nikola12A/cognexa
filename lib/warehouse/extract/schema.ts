import { z } from 'zod';

/**
 * What the model must return when reading a supplier invoice or delivery note.
 *
 * Every field is REQUIRED-but-nullable rather than optional: OpenAI structured
 * outputs (strict mode) require every property to be present, and "null when not
 * visible on the document" is the honest way to say "I could not read it".
 *
 * No AI import here, so this file (and the clean-up below) is unit-testable.
 */
export const ExtractedLineSchema = z.object({
  name: z.string().describe('Article name exactly as printed'),
  ourArticle: z.string().nullable().describe('The EXACT name from our article list if this is clearly the same product; otherwise null'),
  quantity: z.number().nullable(),
  unit: z.string().nullable().describe('Unit as printed: бр., кг, л, кашон …'),
  unitPriceNet: z.number().nullable().describe('Unit price WITHOUT VAT'),
  lineTotalNet: z.number().nullable().describe('Line value WITHOUT VAT'),
  barcode: z.string().nullable(),
  batch: z.string().nullable().describe('Lot / batch (партида), if printed'),
  expiryDate: z.string().nullable().describe('Best-before / use-by date, YYYY-MM-DD'),
});

export const ExtractedDocumentSchema = z.object({
  documentType: z.enum(['invoice', 'delivery_note', 'other']),
  number: z.string().nullable(),
  date: z.string().nullable().describe('Issue date, YYYY-MM-DD'),
  dueDate: z.string().nullable().describe('Payment due date, YYYY-MM-DD'),
  supplier: z.object({
    name: z.string().nullable(),
    eik: z.string().nullable().describe('ЕИК / БУЛСТАТ, digits only'),
    vatNumber: z.string().nullable(),
    city: z.string().nullable(),
    address: z.string().nullable(),
    iban: z.string().nullable(),
  }),
  currency: z.string().nullable().describe('ISO code, e.g. EUR or BGN'),
  vatRate: z.number().nullable().describe('VAT percent, e.g. 20'),
  lines: z.array(ExtractedLineSchema),
  totals: z.object({
    net: z.number().nullable(),
    vat: z.number().nullable(),
    gross: z.number().nullable(),
  }),
  warnings: z.array(z.string()).describe('Anything unreadable, ambiguous or inconsistent, in Bulgarian'),
});

export type ExtractedLine = z.infer<typeof ExtractedLineSchema>;
export type ExtractedDocument = z.infer<typeof ExtractedDocumentSchema>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function validIsoDate(s: string | null): string | null {
  if (!s || !ISO_DATE.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? s : null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Deterministic clean-up after the model: never trust its arithmetic or formats.
 * - dates must be real calendar dates, else null;
 * - ЕИК is digits only and 9 or 13 long, else null; ДДС number upper-cased;
 * - a missing unit price is derived from the line total, and vice versa;
 * - lines without a name or a positive quantity are dropped, with a warning;
 * - the sum of the lines is cross-checked against the printed net total.
 */
export function normaliseExtraction(doc: ExtractedDocument): ExtractedDocument {
  const warnings = [...doc.warnings];

  const eikDigits = (doc.supplier.eik ?? '').replace(/\D/g, '');
  const eik = eikDigits.length === 9 || eikDigits.length === 13 ? eikDigits : null;
  if (doc.supplier.eik && !eik) warnings.push(`ЕИК „${doc.supplier.eik}" не е 9 или 13 цифри — проверете.`);

  const lines: ExtractedLine[] = [];
  doc.lines.forEach((l, i) => {
    const name = l.name.trim();
    const qty = l.quantity !== null && l.quantity > 0 ? l.quantity : null;
    if (!name || qty === null) {
      warnings.push(`Ред ${i + 1} е пропуснат: ${!name ? 'няма наименование' : 'няма количество'}.`);
      return;
    }
    let unitPriceNet = l.unitPriceNet !== null && l.unitPriceNet >= 0 ? l.unitPriceNet : null;
    let lineTotalNet = l.lineTotalNet !== null && l.lineTotalNet >= 0 ? l.lineTotalNet : null;
    if (unitPriceNet === null && lineTotalNet !== null) unitPriceNet = round2(lineTotalNet / qty);
    if (lineTotalNet === null && unitPriceNet !== null) lineTotalNet = round2(unitPriceNet * qty);
    lines.push({
      name,
      ourArticle: l.ourArticle?.trim() || null,
      quantity: qty,
      unit: l.unit?.trim() || null,
      unitPriceNet,
      lineTotalNet,
      barcode: l.barcode?.replace(/\D/g, '') || null,
      batch: l.batch?.trim() || null,
      expiryDate: validIsoDate(l.expiryDate),
    });
  });

  const sum = round2(lines.reduce((s, l) => s + (l.lineTotalNet ?? 0), 0));
  if (doc.totals.net !== null && lines.length && Math.abs(sum - doc.totals.net) > Math.max(0.05, doc.totals.net * 0.01)) {
    warnings.push(`Сумата на редовете (${sum.toFixed(2)}) не съвпада с данъчната основа във фактурата (${doc.totals.net.toFixed(2)}) — проверете количествата и цените.`);
  }
  if (!lines.length) warnings.push('Не бяха разпознати артикули.');
  if (doc.vatRate !== null && ![0, 9, 20].includes(doc.vatRate)) warnings.push(`Необичайна ДДС ставка ${doc.vatRate}% — проверете.`);

  return {
    ...doc,
    number: doc.number?.trim() || null,
    date: validIsoDate(doc.date),
    dueDate: validIsoDate(doc.dueDate),
    supplier: {
      ...doc.supplier,
      name: doc.supplier.name?.trim() || null,
      eik,
      vatNumber: doc.supplier.vatNumber?.replace(/\s/g, '').toUpperCase() || null,
      iban: doc.supplier.iban?.replace(/\s/g, '').toUpperCase() || null,
    },
    vatRate: doc.vatRate !== null && [0, 9, 20].includes(doc.vatRate) ? doc.vatRate : null,
    lines,
    warnings,
  };
}

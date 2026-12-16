import { z } from 'zod';
import {
  ARTICLE_CATEGORIES, COUNTERPARTY_ROLES, INVOICE_SOURCES, ISSUE_REASONS, PAYMENT_METHODS, PERSON_TYPES,
  RECEIPT_DOC_TYPES, STORAGE_CLASSES, UNITS, WAREHOUSE_KINDS, WAREHOUSE_OPERATIONS,
} from '../types';
import { NON_STOCK_KINDS, RECIPE_STATUSES } from '../recipes/types';
import { LOSS_BASES, LOSS_TYPES, MAX_LINE_STAGES, PROCESS_STAGES, QTY_MODES } from '../recipes/losses';
import { NORM_SOURCE_TYPES, NORM_STATUSES } from '../recipes/norms';

/** Request bodies for the warehouse API. Strict: unknown keys are rejected. */
const text = (max = 300) => z.string().trim().max(max);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuid = z.string().uuid();

export const WarehouseBody = z.strictObject({
  code: text(40).min(1), name: text(200).min(1), kind: z.enum(WAREHOUSE_KINDS), companyId: z.union([uuid, z.literal('')]),
  address: text(), responsiblePerson: text(200), phone: text(60), active: z.boolean(),
  operations: z.array(z.enum(WAREHOUSE_OPERATIONS)).max(10),
});

export const CounterpartyBody = z.strictObject({
  personType: z.enum(PERSON_TYPES), role: z.enum(COUNTERPARTY_ROLES), name: text(200).min(1),
  eik: z.string().regex(/^(\d{9}|\d{13})?$/), vatNumber: text(20), country: text(80), city: text(120), address: text(),
  correspondenceAddress: text(), representative: text(200), phone: text(60), email: text(200), website: text(200),
  contactPerson: text(200), bank: text(200), iban: text(40), bic: text(20), currency: text(3),
  paymentMethod: z.enum(PAYMENT_METHODS), paymentTermDays: z.number().int().min(0).max(3650),
  priceList: text(120), discountPercent: z.number().min(0).max(100), creditLimit: z.number().min(0).max(1e12),
  notes: text(2000), active: z.boolean(),
});

export const ArticleBody = z.strictObject({
  code: text(40).min(1), barcode: z.string().regex(/^(\d{8}|\d{13})?$/), name: text(200).min(1),
  category: z.enum(ARTICLE_CATEGORIES), unit: z.enum(UNITS), vatRate: z.union([z.literal(0), z.literal(9), z.literal(20)]),
  minStock: z.number().min(0).max(1e9), storage: z.enum(STORAGE_CLASSES), active: z.boolean(),
});

export const IssuesBody = z.strictObject({
  rows: z.array(z.strictObject({
    date: isoDate, warehouseId: uuid, articleId: uuid, batch: text(60), quantity: z.number().positive().max(1e9),
    reason: z.enum(ISSUE_REASONS), note: text(500),
  })).min(1).max(200),
});

export const ReceiptBody = z.strictObject({
  number: text(60).min(1), date: isoDate, dueDate: z.union([isoDate, z.literal('')]), supplierId: uuid, warehouseId: uuid,
  vatRate: z.union([z.literal(0), z.literal(9), z.literal(20)]), source: z.enum(INVOICE_SOURCES),
  status: z.enum(['Чернова', 'Осчетоводена', 'Платена']), notes: text(2000), docType: z.enum(RECEIPT_DOC_TYPES),
  fileName: text(200).optional(),
  lines: z.array(z.strictObject({
    articleId: uuid, quantity: z.number().positive().max(1e9), unitPrice: z.number().min(0).max(1e9),
    batch: text(60), expiryDate: z.union([isoDate, z.literal('')]),
  })).min(1).max(300),
});

/** A new request (guests may send this one). */
export const RequestBody = z.strictObject({
  articleId: uuid, warehouseId: uuid, quantity: z.number().positive().max(1e9),
  /** Ignored when the request comes from a signed-in person — their name is used. */
  requestedBy: text(80).optional(), note: text(500),
});

/** An admin's decision on a request. */
export const RequestDecisionBody = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('Поръчана'), supplierId: uuid, orderedQuantity: z.number().positive().max(1e9), expectedDate: z.union([isoDate, z.literal('')]), decisionNote: text(500) }),
  z.strictObject({ status: z.literal('Отхвърлена'), decisionNote: text(500).min(1) }),
  z.strictObject({ status: z.literal('Получена') }),
]);

/** A corrected receiving document: everything a person typed; the source and the file stay as they were. */
export const ReceiptUpdateBody = ReceiptBody.omit({ source: true, fileName: true });

/** Correcting a request still waiting for a decision. */
export const RequestEditBody = z.strictObject({ quantity: z.number().positive().max(1e9), warehouseId: uuid, note: text(500) });

/** A recipe / composite structure with its ordered lines (Module 2, stage 1). Shapes match RecipeLine exactly. */
const recipeQty = z.number().positive().max(1e9);

/** One waste / yield stage on a recipe line (Module 2, stage 2). manualBy/manualAt are re-stamped by the server. */
export const LineLossSchema = z.strictObject({
  stage: z.enum(PROCESS_STAGES), lossType: z.enum(LOSS_TYPES), basis: z.enum(LOSS_BASES),
  percent: z.number().min(0).max(1000), normId: uuid.nullable(), source: z.enum(['norm', 'manual']),
  normLabel: text(400), replacedNormId: uuid.nullable().optional(),
  manualBy: text(80).optional(), manualAt: text(40).optional(),
});

export const RecipeBody = z.strictObject({
  recipe: z.strictObject({
    code: text(40).min(1), name: text(200).min(1), category: text(80), description: text(2000),
    unit: text(20).min(1), outputQty: recipeQty, status: z.enum(RECIPE_STATUSES),
  }),
  lines: z.array(z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('article'), articleId: uuid, quantity: recipeQty, note: text(500),
      qtyMode: z.enum(QTY_MODES).optional(), losses: z.array(LineLossSchema).max(MAX_LINE_STAGES).optional(),
    }),
    z.strictObject({ kind: z.literal('recipe'), childRecipeId: uuid, quantity: recipeQty, note: text(500) }),
    z.strictObject({
      kind: z.enum(NON_STOCK_KINDS), name: text(200).min(1), unit: text(20).min(1),
      rate: z.number().min(0).max(1e9), quantity: recipeQty, note: text(500),
    }),
  ])).max(300),
  /** Stage 3: an optional note stored with the new version („Бележка към промяната“). */
  changeNote: text(500).optional(),
});

/** „Запиши калкулация“ (stage 3): only the quantity and a note — totals, prices and versions are computed on the server. */
export const CalculationBody = z.strictObject({ targetQty: recipeQty, note: text(500) });

/** „Нормативно срещу действително“ (stage 3) query string. */
export const PlannedActualQuery = z.strictObject({
  from: isoDate, to: isoDate,
  portions: z.coerce.number().positive().max(1e9),
  version: uuid.optional(),
});

/** A waste / yield norm in the firm's directory (Module 2, stage 2). The percent range is checked by the DB. */
const optDate = isoDate.nullable();
export const WasteNormBody = z.strictObject({
  articleId: uuid.nullable(), productGroup: text(80),
  stage: z.enum(PROCESS_STAGES), lossType: z.enum(LOSS_TYPES), basis: z.enum(LOSS_BASES),
  percent: z.number().min(0).max(1000),
  startState: text(120), endState: text(120), unitBasis: text(120),
  sourceType: z.enum(NORM_SOURCE_TYPES), docName: text(300), publisher: text(200), docVersion: text(80),
  introducedOn: optDate, validFrom: optDate, validTo: optDate,
  status: z.enum(NORM_STATUSES), note: text(1000),
}).refine((n) => n.articleId !== null || n.productGroup.trim().length > 0, { message: 'Изберете артикул или продуктова група.' });

/** The firm's industry profile „Обществено хранене“. */
export const ProfileBody = z.strictObject({ foodService: z.boolean() });

/**
 * Stage 2 — a sale to preview / confirm. Only what the human chose: recipe, quantity, the written name,
 * date and warehouse. The issue rows are recomputed by the server every time (D-D), never sent.
 */
export const SaleDraftBody = z.strictObject({
  date: isoDate,
  warehouseId: uuid,
  lines: z.array(z.strictObject({
    recipeId: uuid, quantity: z.number().positive().max(1e6), writtenName: text(200),
  })).min(1).max(200),
});

export const EventDraftBody = SaleDraftBody.extend({
  date: z.iso.date(),
  guests: z.int().positive().max(1e6).nullable(),
  reserve: z.number().min(0).max(100).multipleOf(0.01),
  note: text(500),
  lines: z.array(z.strictObject({
    recipeId: uuid, quantity: z.number().min(0.001).max(1e6).multipleOf(0.001),
  })).min(1).max(200),
});
export const EventConfirmBody = EventDraftBody.extend({ fingerprint: z.string().regex(/^[0-9a-f]{64}$/) });

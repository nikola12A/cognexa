/**
 * Module 2, stage 1 — recipes / composite structures. Pure types and constants.
 * No I/O, no imports outside this folder: these run in the browser AND in node --test.
 */
import type { LineLoss, LineQuantities, QtyMode } from './losses';

export const RECIPE_STATUSES = ['Активна', 'Чернова', 'Неактивна'] as const;
export type RecipeStatus = (typeof RECIPE_STATUSES)[number];

export const COMPONENT_KINDS = ['article', 'recipe', 'service', 'labour', 'machine', 'extra'] as const;
export type ComponentKind = (typeof COMPONENT_KINDS)[number];

export const NON_STOCK_KINDS = ['service', 'labour', 'machine', 'extra'] as const;
export type NonStockKind = (typeof NON_STOCK_KINDS)[number];

export const KIND_LABELS: Record<ComponentKind, string> = {
  article: 'Складов артикул',
  recipe: 'Вложена структура',
  service: 'Услуга',
  labour: 'Трудов ресурс',
  machine: 'Машинен ресурс',
  extra: 'Допълнителен разход',
};

export type Recipe = {
  id: string; code: string; name: string; category: string; description: string;
  unit: string; outputQty: number; status: RecipeStatus;
};

export type RecipeLine =
  /** Stage 2: qtyMode (default 'gross') and losses (default none) — omitted = stage-1 behaviour. */
  | { kind: 'article'; articleId: string; quantity: number; note: string; qtyMode?: QtyMode; losses?: LineLoss[] }
  | { kind: 'recipe'; childRecipeId: string; quantity: number; note: string }
  | { kind: NonStockKind; name: string; unit: string; rate: number; quantity: number; note: string };

/** All of one tenant's structures; lines[recipeId] is in display order (position). */
export type RecipeGraph = { recipes: Record<string, Recipe>; lines: Record<string, RecipeLine[]> };

/** One receipt line as read from the DB, flattened. */
export type DeliveryRow = {
  articleId: string; quantity: number; unitPrice: number; lineNo: number;
  docDate: string; /* YYYY-MM-DD */
  docNumber: string; receiptCreatedAt: string; /* ISO */
  supplierName: string;
  /** The receiving document (stage 3: frozen into saved calculations). Optional — older callers omit it. */
  receiptId?: string;
};

/** The price source shown next to a stock line. unitPrice is WITHOUT VAT. */
export type DeliveryPrice = {
  articleId: string; unitPrice: number; quantity: number; docDate: string; docNumber: string; supplierName: string;
  vatIncluded: false;
  /** The receiving document the price came from, when known. */
  receiptId?: string;
};

export type CostLine = {
  /** Position in the recipe (0-based). */
  index: number;
  line: RecipeLine;
  /** Scaled quantity needed. */
  quantity: number;
  /** null = no price. */
  unitCost: number | null;
  /** null = no price (NOT 0). */
  total: number | null;
  /** Stock lines with a delivery. */
  price?: DeliveryPrice;
  /** Stock line with no delivery, or a sub-structure that is itself incomplete. */
  missingPrice: boolean;
  /** Sub-structure breakdown. */
  child?: CostNode;
  /** Stock lines: the net quantity after processing (stage 2). For a stock line `quantity` is the GROSS. */
  net?: number;
  /** Stock lines: gross − net (negative = a gain). */
  waste?: number;
  /** Stock lines: the full stage breakdown. */
  losses?: LineQuantities;
};

export type CostNode = {
  recipeId: string; quantity: number; factor: number;
  lines: CostLine[];
  /** Sum of KNOWN totals only. */
  total: number;
  /** total / quantity. */
  perUnit: number;
  /** false if any line (at any depth) lacks a price. */
  complete: boolean;
  /** Unique, at any depth. */
  missingArticleIds: string[];
  /** The structure has no lines. */
  empty: boolean;
};

export type Explosion = {
  /** Aggregated, first-appearance order. */
  materials: { articleId: string; quantity: number }[];
  /** Aggregated by kind + name + unit + rate. */
  resources: { kind: NonStockKind; name: string; unit: string; rate: number; quantity: number }[];
};

/** A structure that (directly or through others) contains itself. `path` starts and ends at the same id. */
export class RecipeCycleError extends Error {
  path: string[];
  constructor(path: string[]) {
    super(`Циклично влагане: ${path.join(' → ')}`);
    this.name = 'RecipeCycleError';
    this.path = path;
  }
}

export const isNonStock = (line: RecipeLine): line is Extract<RecipeLine, { kind: NonStockKind }> =>
  line.kind !== 'article' && line.kind !== 'recipe';

/** The unit a line's quantity is measured in. */
export function lineUnit(
  line: RecipeLine,
  recipes: Record<string, Recipe>,
  articleUnit: (id: string) => string | undefined,
): string {
  if (line.kind === 'article') return articleUnit(line.articleId) ?? '';
  if (line.kind === 'recipe') return recipes[line.childRecipeId]?.unit ?? '';
  return line.unit;
}

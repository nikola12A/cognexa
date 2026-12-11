/**
 * Module 2, stage 2 — waste and technological yield („Фири и технологични добиви“). Pure.
 * No I/O, no imports outside this folder: runs in the browser AND in node --test.
 *
 * This file holds the MATHS only. It contains no norm values: every percentage comes
 * from the firm's own norm directory or from a value an admin typed in.
 *
 *   waste basis (фира спрямо брутното):   output = input × (1 − p/100)
 *   yield basis (добив спрямо входното):   output = input × p/100
 * Stages are applied sequentially in the line's order; gross = net / Π factors.
 */
import { round6 } from './scale';
import type { RecipeLine } from './types';

export const PROCESS_STAGES = ['thawing', 'cleaning', 'peeling', 'deboning', 'boiling', 'baking', 'frying', 'other'] as const;
export type ProcessStage = (typeof PROCESS_STAGES)[number];

export const STAGE_LABELS: Record<ProcessStage, string> = {
  thawing: 'Размразяване',
  cleaning: 'Почистване',
  peeling: 'Обелване',
  deboning: 'Обезкостяване',
  boiling: 'Варене',
  baking: 'Печене',
  frying: 'Пържене',
  other: 'Друго',
};

export const LOSS_TYPES = ['primary', 'prep', 'thermal', 'yield', 'other'] as const;
export type LossType = (typeof LOSS_TYPES)[number];

export const LOSS_TYPE_LABELS: Record<LossType, string> = {
  primary: 'Фира при първична обработка',
  prep: 'Загуба при размразяване/подготовка',
  thermal: 'Загуба при топлинна обработка',
  yield: 'Добив след обработка',
  other: 'Друга загуба/добив',
};

export const STAGE_DEFAULT_LOSS_TYPE: Record<ProcessStage, LossType> = {
  thawing: 'prep',
  cleaning: 'primary',
  peeling: 'primary',
  deboning: 'primary',
  boiling: 'thermal',
  baking: 'thermal',
  frying: 'thermal',
  other: 'other',
};

export const LOSS_BASES = ['waste', 'yield'] as const;
export type LossBasis = (typeof LOSS_BASES)[number];

export const BASIS_LABELS: Record<LossBasis, string> = {
  waste: 'фира спрямо брутното',
  yield: 'добив спрямо входното',
};

export const QTY_MODES = ['net', 'gross'] as const;
export type QtyMode = (typeof QTY_MODES)[number];

export const QTY_MODE_LABELS: Record<QtyMode, string> = { net: 'Нетно', gross: 'Брутно' };

export const MAX_LINE_STAGES = 10;

/** One stage applied to a recipe line — a snapshot taken at save time. */
export type LineLoss = {
  stage: ProcessStage;
  lossType: LossType;
  basis: LossBasis;
  percent: number;
  /** The directory norm this came from; null for a manually entered firm value. */
  normId: string | null;
  source: 'norm' | 'manual';
  /** Human-readable source, frozen at save time. */
  normLabel: string;
  /** For a manual value: the norm it replaced (if any). */
  replacedNormId?: string | null;
  /** Stamped by the server, never trusted from the client. */
  manualBy?: string;
  manualAt?: string;
};

export type StageResult = { stage: ProcessStage; input: number; output: number; loss: number };

export type LineQuantities = {
  gross: number;
  net: number;
  /** gross − net; negative = a gain (привес). */
  waste: number;
  /** net / gross. */
  factor: number;
  stages: StageResult[];
};

export function stageFactor(l: Pick<LineLoss, 'basis' | 'percent'>): number {
  return l.basis === 'waste' ? 1 - l.percent / 100 : l.percent / 100;
}

/** null = valid; otherwise a Bulgarian message. */
export function validateLosses(losses: readonly LineLoss[]): string | null {
  if (losses.length > MAX_LINE_STAGES) return `Най-много ${MAX_LINE_STAGES} етапа на ред.`;
  const stages = new Set<string>();
  const norms = new Set<string>();
  for (const l of losses) {
    if (!(PROCESS_STAGES as readonly string[]).includes(l.stage)) return 'Непознат етап на обработка.';
    if (stages.has(l.stage)) {
      return `Етапът „${STAGE_LABELS[l.stage]}“ вече е приложен към този ред — една и съща загуба не може да се начисли два пъти.`;
    }
    stages.add(l.stage);
    if (l.normId) {
      if (norms.has(l.normId)) return 'Тази норма вече е приложена към реда.';
      norms.add(l.normId);
    }
    if (!Number.isFinite(l.percent)) return 'Процентът трябва да е число.';
    if (l.basis === 'waste') {
      if (l.percent < 0 || l.percent >= 100) return 'Фирата трябва да е между 0 и 99,99 %.';
    } else if (l.basis === 'yield') {
      if (l.percent <= 0 || l.percent > 1000) return 'Добивът трябва да е между 0,01 и 1000 %.';
    } else {
      return 'Непозната основа на нормата.';
    }
  }
  return null;
}

/** Gross / net / waste of one line. `quantity` is in the line's mode (net or gross). */
export function lineQuantities(input: { quantity: number; qtyMode?: QtyMode; losses?: readonly LineLoss[] }): LineQuantities {
  const losses = input.losses ?? [];
  const msg = validateLosses(losses);
  if (msg) throw new Error(msg);
  const factor = losses.reduce((f, l) => f * stageFactor(l), 1);
  const mode = input.qtyMode ?? 'gross';
  const gross = mode === 'gross' ? input.quantity : input.quantity / factor;
  const net = mode === 'gross' ? input.quantity * factor : input.quantity;
  const stages: StageResult[] = [];
  let cur = gross;
  for (const l of losses) {
    const out = cur * stageFactor(l);
    stages.push({ stage: l.stage, input: round6(cur), output: round6(out), loss: round6(cur - out) });
    cur = out;
  }
  return { gross: round6(gross), net: round6(net), waste: round6(gross - net), factor: round6(factor), stages };
}

/** The quantity to buy / issue for a line. Lines without stages: unchanged (stage-1 behaviour). */
export function grossQuantity(line: RecipeLine): number {
  if (line.kind !== 'article' || !line.losses || line.losses.length === 0) return line.quantity;
  return lineQuantities(line).gross;
}

export function lossValues(gross: number, net: number, unitPrice: number) {
  return {
    grossValue: gross * unitPrice,
    wasteValue: (gross - net) * unitPrice,
    netUnitCost: net > 0 ? (gross * unitPrice) / net : null,
  };
}

export type UsedNorm = {
  normId: string | null; normLabel: string; source: 'norm' | 'manual';
  manualBy?: string; manualAt?: string;
};

/** The norms / manual values applied across a recipe's lines, unique, in first-appearance order. */
export function usedNorms(lines: readonly RecipeLine[]): UsedNorm[] {
  const seen = new Map<string, UsedNorm>();
  for (const line of lines) {
    if (line.kind !== 'article') continue;
    for (const l of line.losses ?? []) {
      const key = l.normId ?? `manual|${l.stage}|${l.percent}`;
      if (seen.has(key)) continue;
      seen.set(key, {
        normId: l.normId, normLabel: l.normLabel, source: l.source,
        ...(l.manualBy ? { manualBy: l.manualBy } : {}),
        ...(l.manualAt ? { manualAt: l.manualAt } : {}),
      });
    }
  }
  return [...seen.values()];
}

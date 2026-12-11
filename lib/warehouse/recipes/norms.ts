/**
 * Module 2, stage 2 — the firm's norm directory: types, labels and selection. Pure.
 *
 * The directory ships EMPTY. This file contains no norm records and no percentages —
 * norms are data the firm enters with their source, never code.
 */
import {
  BASIS_LABELS, type LineLoss, type LossBasis, type LossType, type ProcessStage,
} from './losses';

export const NORM_STATUSES = ['Проект', 'Проверена', 'Одобрена', 'Неактивна'] as const;
export type NormStatus = (typeof NORM_STATUSES)[number];

export const NORM_SOURCE_TYPES = ['published', 'standard', 'industry', 'internal', 'manual'] as const;
export type NormSourceType = (typeof NORM_SOURCE_TYPES)[number];

export const NORM_SOURCE_LABELS: Record<NormSourceType, string> = {
  published: 'Публикуван сборник',
  standard: 'Стандарт',
  industry: 'Браншова методика',
  internal: 'Вътрешна фирмена норма',
  manual: 'Ръчно въведена',
};

/** Bulgarian label per DB column — for the change history. */
export const NORM_FIELD_LABELS: Record<string, string> = {
  article_id: 'Артикул',
  product_group: 'Продуктова група',
  stage: 'Етап',
  loss_type: 'Вид загуба',
  basis: 'Основа',
  percent: 'Процент',
  start_state: 'Начално състояние',
  end_state: 'Крайно състояние',
  unit_basis: 'Мярка/база',
  source_type: 'Вид източник',
  doc_name: 'Документ',
  publisher: 'Издател',
  doc_version: 'Година/версия',
  introduced_on: 'Въведена на',
  valid_from: 'Валидна от',
  valid_to: 'Валидна до',
  status: 'Статус',
  note: 'Бележка',
};

export type WasteNorm = {
  id: string;
  articleId: string | null;
  productGroup: string;
  stage: ProcessStage;
  lossType: LossType;
  basis: LossBasis;
  percent: number;
  startState: string;
  endState: string;
  unitBasis: string;
  sourceType: NormSourceType;
  docName: string;
  publisher: string;
  docVersion: string;
  introducedOn: string | null;
  validFrom: string | null;
  validTo: string | null;
  status: NormStatus;
  note: string;
  createdByName: string;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
};

/** Valid on a YYYY-MM-DD date; a missing bound is open. */
export function normValidOn(n: Pick<WasteNorm, 'validFrom' | 'validTo'>, isoDate: string): boolean {
  if (n.validFrom && n.validFrom > isoDate) return false;
  if (n.validTo && n.validTo < isoDate) return false;
  return true;
}

const norm = (s: string) => s.trim().toLowerCase();
const STATUS_RANK: Record<NormStatus, number> = { 'Одобрена': 0, 'Проверена': 1, 'Проект': 2, 'Неактивна': 3 };

/** Higher = better: article-level first, then later validFrom (null lowest), then later updatedAt. */
function compareBest(a: WasteNorm, b: WasteNorm): number {
  const la = a.articleId ? 1 : 0;
  const lb = b.articleId ? 1 : 0;
  if (la !== lb) return lb - la;
  const va = a.validFrom ?? '';
  const vb = b.validFrom ?? '';
  if (va !== vb) return va < vb ? 1 : -1;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
  return 0;
}

export function selectNorm(
  norms: readonly WasteNorm[],
  q: { articleId: string; articleCategory: string; stage: ProcessStage; onDate: string },
): { suggested: WasteNorm | null; candidates: WasteNorm[]; missing: boolean } {
  const group = norm(q.articleCategory ?? '');
  const matching = norms.filter((n) =>
    n.stage === q.stage
    && n.status !== 'Неактивна'
    && (n.articleId === q.articleId || (n.articleId === null && group !== '' && norm(n.productGroup) === group)));
  const approved = matching.filter((n) => n.status === 'Одобрена' && normValidOn(n, q.onDate)).sort(compareBest);
  const suggested = approved[0] ?? null;
  const rest = matching
    .filter((n) => n !== suggested)
    .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || compareBest(a, b));
  return { suggested, candidates: suggested ? [suggested, ...rest] : rest, missing: suggested === null };
}

/** e.g. „Публикуван сборник · Сборник … · Издател · 2024 · Одобрена“ (empty parts skipped). */
export function normLabel(n: Pick<WasteNorm, 'sourceType' | 'docName' | 'publisher' | 'docVersion' | 'status'>): string {
  return [NORM_SOURCE_LABELS[n.sourceType] ?? '', n.docName, n.publisher, n.docVersion, n.status]
    .map((s) => (s ?? '').trim())
    .filter(Boolean)
    .join(' · ');
}

/** „20 % фира спрямо брутното“ */
export function lossText(l: Pick<LineLoss, 'basis' | 'percent'>): string {
  return `${new Intl.NumberFormat('bg-BG', { maximumFractionDigits: 4 }).format(l.percent)} % ${BASIS_LABELS[l.basis]}`;
}

export function normToLoss(n: WasteNorm): LineLoss {
  return {
    stage: n.stage, lossType: n.lossType, basis: n.basis, percent: n.percent,
    normId: n.id, source: 'norm', normLabel: normLabel(n),
  };
}

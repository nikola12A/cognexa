/**
 * Module 2, stage 3 — planned (normative) vs actual consumption. Pure.
 * No I/O, no imports outside this folder: runs in the browser AND in node --test.
 *
 * Normative = the structure exploded to GROSS stock quantities for the produced /
 * sold amount. Actual = what was issued from stock for those articles in the period,
 * passed in as plain rows (the server reads them read-only). Issues are per article,
 * not per recipe, so they may include other uses — the UI says so. Nothing here
 * writes anything.
 */
import { round6 } from './scale';
import type { DeliveryPrice } from './types';

export type IssueRow = { articleId: string; issueDate: string; quantity: number; reason: string };

export type PvaRow = {
  articleId: string; normative: number; actual: number; diff: number; diffPct: number | null;
  unitPrice: number | null; normativeValue: number | null; actualValue: number | null; diffValue: number | null;
  reasons: Record<string, number>;
};

export type PvaResult = {
  rows: PvaRow[];
  totals: { normativeValue: number; actualValue: number; diffValue: number };
  missingPriceArticleIds: string[];
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: string) => {
  if (!ISO.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** null = valid; otherwise a Bulgarian message. */
export function validatePeriod(from: string, to: string): string | null {
  if (!validDate(from) || !validDate(to)) return 'Невалидна дата — използвайте формат ГГГГ-ММ-ДД.';
  if (from > to) return 'Началната дата е след крайната.';
  return null;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

export function plannedVsActual(input: {
  materials: { articleId: string; quantity: number }[];
  issues: IssueRow[];
  from: string; to: string;
  prices: Record<string, DeliveryPrice>;
}): PvaResult {
  const wanted = new Set(input.materials.map((m) => m.articleId));
  const actual = new Map<string, number>();
  const reasons = new Map<string, Record<string, number>>();
  for (const i of input.issues) {
    if (!wanted.has(i.articleId)) continue;
    if (i.issueDate < input.from || i.issueDate > input.to) continue;
    const q = Number(i.quantity);
    actual.set(i.articleId, (actual.get(i.articleId) ?? 0) + q);
    const r = reasons.get(i.articleId) ?? {};
    r[i.reason] = round6((r[i.reason] ?? 0) + q);
    reasons.set(i.articleId, r);
  }
  const missing: string[] = [];
  const totals = { normativeValue: 0, actualValue: 0, diffValue: 0 };
  const rows: PvaRow[] = input.materials.map((m) => {
    const normative = round6(m.quantity);
    const act = round6(actual.get(m.articleId) ?? 0);
    const diff = round6(act - normative);
    const diffPct = normative === 0 ? null : round2((diff / normative) * 100);
    const p = Object.prototype.hasOwnProperty.call(input.prices, m.articleId) ? input.prices[m.articleId] : undefined;
    const unitPrice = p ? Number(p.unitPrice) : null;
    let normativeValue: number | null = null;
    let actualValue: number | null = null;
    let diffValue: number | null = null;
    if (unitPrice === null) {
      if (!missing.includes(m.articleId)) missing.push(m.articleId);
    } else {
      normativeValue = round6(normative * unitPrice);
      actualValue = round6(act * unitPrice);
      diffValue = round6(actualValue - normativeValue);
      totals.normativeValue += normativeValue;
      totals.actualValue += actualValue;
      totals.diffValue += diffValue;
    }
    return {
      articleId: m.articleId, normative, actual: act, diff, diffPct, unitPrice,
      normativeValue, actualValue, diffValue, reasons: reasons.get(m.articleId) ?? {},
    };
  });
  return {
    rows,
    totals: {
      normativeValue: round6(totals.normativeValue), actualValue: round6(totals.actualValue), diffValue: round6(totals.diffValue),
    },
    missingPriceArticleIds: missing,
  };
}

/**
 * Module 2, stage 3 — change notices for norms („Нормата е променена…“). Pure.
 * No I/O, no imports outside this folder: runs in the browser AND in node --test.
 *
 * A recipe line keeps the % / basis of the norm AS IT WAS when the line was saved.
 * When the directory norm changes later, the line is NOT updated automatically:
 * normDrift reports the difference and an admin confirms each update, which then
 * becomes a new recipe version only when the recipe is saved.
 */
import { BASIS_LABELS, STAGE_LABELS, type LineLoss, type LossBasis, type ProcessStage } from './losses';
import { normLabel, type NormStatus, type WasteNorm } from './norms';
import type { RecipeLine } from './types';

export type NormDrift = {
  lineIndex: number; articleId: string; stage: ProcessStage; normId: string;
  oldPercent: number; newPercent: number | null;
  oldBasis: LossBasis; newBasis: LossBasis | null;
  status: NormStatus | null;
  kind: 'changed' | 'inactive' | 'missing';
};

/** Norm-sourced stages whose directory norm changed, was deactivated or no longer exists. Manual values are never reported. */
export function normDrift(lines: readonly RecipeLine[], norms: readonly WasteNorm[]): NormDrift[] {
  const byId = new Map(norms.map((x) => [x.id, x]));
  const out: NormDrift[] = [];
  lines.forEach((line, lineIndex) => {
    if (line.kind !== 'article') return;
    for (const l of line.losses ?? []) {
      if (l.source !== 'norm' || !l.normId) continue;
      const cur = byId.get(l.normId);
      const base = {
        lineIndex, articleId: line.articleId, stage: l.stage, normId: l.normId,
        oldPercent: Number(l.percent), oldBasis: l.basis,
      };
      if (!cur) {
        out.push({ ...base, newPercent: null, newBasis: null, status: null, kind: 'missing' });
      } else if (cur.status === 'Неактивна') {
        out.push({ ...base, newPercent: Number(cur.percent), newBasis: cur.basis, status: cur.status, kind: 'inactive' });
      } else if (Number(cur.percent) !== Number(l.percent) || cur.basis !== l.basis) {
        out.push({ ...base, newPercent: Number(cur.percent), newBasis: cur.basis, status: cur.status, kind: 'changed' });
      }
    }
  });
  return out;
}

/**
 * New lines with the CURRENT % / basis / label of changed norms applied — every changed
 * one, or only the `only` subset. Inactive / missing norms are left untouched. Returns
 * new arrays; the input is never mutated.
 */
export function applyNormUpdates(
  lines: readonly RecipeLine[], norms: readonly WasteNorm[], only?: { lineIndex: number; stage: ProcessStage }[],
): RecipeLine[] {
  const drifts = normDrift(lines, norms).filter((d) => d.kind === 'changed'
    && (!only || only.some((o) => o.lineIndex === d.lineIndex && o.stage === d.stage)));
  const byId = new Map(norms.map((x) => [x.id, x]));
  return lines.map((line, lineIndex): RecipeLine => {
    if (line.kind !== 'article') return { ...line };
    const losses = (line.losses ?? []).map((l): LineLoss => {
      const hit = drifts.some((d) => d.lineIndex === lineIndex && d.stage === l.stage);
      const n = hit && l.normId ? byId.get(l.normId) : undefined;
      if (!n) return { ...l };
      return { ...l, percent: Number(n.percent), basis: n.basis, normLabel: normLabel(n) };
    });
    return line.losses ? { ...line, losses } : { ...line };
  });
}

const pct = (x: number) => `${String(Math.round(x * 10000) / 10000).replace('.', ',')}%`;

/** One Bulgarian notice line for a drift. */
export function driftMessage(d: NormDrift, articleLabel: string): string {
  const where = `${articleLabel} · ${STAGE_LABELS[d.stage] ?? d.stage}`;
  if (d.kind === 'missing') return `${where}: Нормата вече не съществува в справочника`;
  if (d.kind === 'inactive') return `${where}: Нормата е неактивна — изберете друга`;
  const basis = d.newBasis && d.newBasis !== d.oldBasis ? ` (база: ${BASIS_LABELS[d.newBasis]})` : '';
  return `${where}: Нормата е променена от ${pct(d.oldPercent)} на ${pct(d.newPercent ?? 0)}${basis} — обнови`;
}

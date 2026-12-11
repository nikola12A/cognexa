/**
 * Module 2, stage 3 — CSV export for Bulgarian Excel. Pure.
 * UTF-8 with BOM (so Excel reads Cyrillic), `;` as the separator, decimal COMMA,
 * CRLF line ends, NO thousands grouping (a grouping space would turn the number into text).
 * Text cells that start like a formula are prefixed with ' so a spreadsheet never runs them.
 */

/** A number with a decimal comma, at most `maxDecimals` decimals, trailing zeros trimmed. */
export function csvNumber(x: number | null | undefined, maxDecimals = 6): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '';
  const f = 10 ** maxDecimals;
  const r = Math.round(x * f) / f;
  if (r === 0) return '0';
  let s = r.toFixed(maxDecimals);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s.replace('.', ',');
}

export function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return csvNumber(v);
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[;"\r\n]/.test(s) || /^\s|\s$/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  return `﻿${[header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n')}\r\n`;
}

/** e.g. tech-card-T-1-x-2026-12-11.csv — no spaces or slashes. */
export function csvFileName(reportKey: string, recipeCode: string, isoDate: string): string {
  const safe = (s: string) => s.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  const code = safe(recipeCode);
  return `${safe(reportKey)}${code ? `-${code}` : ''}-${isoDate}.csv`;
}

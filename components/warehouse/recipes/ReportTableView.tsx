'use client';

import { csvFileName, formatQty6, reportToCsv, type ReportCell, type ReportColumn, type ReportTable } from '@/lib/warehouse/recipes';
import { formatMoney } from '@/lib/warehouse/types';

/** One cell as text: money with 2 decimals + €, quantities up to 6 decimals, text as is. */
export function cellText(v: ReportCell, col: ReportColumn): string {
  if (v === null || v === undefined) return col.money ? 'липсва цена' : '';
  if (typeof v !== 'number') return v;
  if (col.money) {
    return col.decimals && col.decimals > 2
      ? `${new Intl.NumberFormat('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: col.decimals }).format(v)} €`
      : formatMoney(v);
  }
  if (col.decimals !== undefined) return new Intl.NumberFormat('bg-BG', { maximumFractionDigits: col.decimals }).format(v);
  return formatQty6(v);
}

const today = () => new Date().toISOString().slice(0, 10);

/** Download the table as CSV (UTF-8 BOM, `;`, decimal comma) — built in the browser, nothing is sent anywhere. */
export function downloadCsv(table: ReportTable, recipeCode: string) {
  const blob = new Blob([reportToCsv(table)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = csvFileName(table.key, recipeCode, today());
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * A report on screen (cards on phones, a table from `sm:`), or — variant 'print' — a
 * plain bordered table for the A4 print page. The same ReportTable feeds CSV and print.
 */
export default function ReportTableView({ table, printHref, recipeCode = '', showActions = true, variant = 'screen' }: {
  table: ReportTable; printHref?: string; recipeCode?: string; showActions?: boolean; variant?: 'screen' | 'print';
}) {
  const blank = (v: ReportCell, col: ReportColumn) => (v === null && !col.money) || v === '';
  // A footer cell left null in a money column means "not applicable", not "missing price".
  const footText = (v: ReportCell, col: ReportColumn) => (v === null ? '' : cellText(v, col));

  if (variant === 'print') {
    return (
      <table className="print-table">
        <thead>
          <tr>{table.columns.map((c, i) => <th key={i} className={c.numeric ? 'num' : ''}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.length === 0 ? (
            <tr><td colSpan={table.columns.length}>Няма редове.</td></tr>
          ) : table.rows.map((r, i) => (
            <tr key={i}>{table.columns.map((c, j) => <td key={j} className={c.numeric ? 'num' : ''} style={j === 0 ? { whiteSpace: 'pre-wrap' } : undefined}>{cellText(r[j] ?? null, c)}</td>)}</tr>
          ))}
        </tbody>
        {table.footer.length ? (
          <tfoot>
            {table.footer.map((r, i) => (
              <tr key={i}>{table.columns.map((c, j) => <td key={j} className={c.numeric ? 'num' : ''}>{footText(r[j] ?? null, c)}</td>)}</tr>
            ))}
          </tfoot>
        ) : null}
      </table>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-neutral-900">{table.title}</p>
          {table.subtitle ? <p className="text-xs break-words text-neutral-500">{table.subtitle}</p> : null}
        </div>
        {showActions ? (
          <div className="flex flex-wrap gap-2">
            {printHref ? (
              <a href={printHref} target="_blank" rel="noopener" className="min-h-10 rounded-full px-4 py-2 text-sm font-semibold text-neutral-700 ring-1 ring-neutral-300">
                Печат / PDF
              </a>
            ) : null}
            <button type="button" onClick={() => downloadCsv(table, recipeCode)} className="min-h-10 rounded-full px-4 py-2 text-sm font-semibold text-neutral-700 ring-1 ring-neutral-300">
              Изтегли CSV
            </button>
          </div>
        ) : null}
      </div>

      {table.rows.length === 0 ? <p className="text-sm text-neutral-500">Няма редове.</p> : (
        <>
          <ul className="space-y-2 sm:hidden">
            {table.rows.map((r, i) => (
              <li key={i} className="rounded-xl p-3 text-sm ring-1 ring-neutral-300/60">
                <p className="font-semibold break-words whitespace-pre-wrap text-neutral-900">{cellText(r[0] ?? null, table.columns[0])}</p>
                <dl className="mt-1 space-y-0.5">
                  {table.columns.slice(1).map((c, j) => (blank(r[j + 1] ?? null, c) ? null : (
                    <div key={j} className="flex justify-between gap-3">
                      <dt className="text-xs text-neutral-500">{c.label}</dt>
                      <dd className={`text-right break-words ${r[j + 1] === null && c.money ? 'text-red-600' : 'text-neutral-800'}`}>{cellText(r[j + 1] ?? null, c)}</dd>
                    </div>
                  )))}
                </dl>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-neutral-500">
                <tr>{table.columns.map((c, i) => <th key={i} className={`py-2 pr-3 font-medium ${c.numeric ? 'text-right' : ''}`}>{c.label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-neutral-300/40">
                {table.rows.map((r, i) => (
                  <tr key={i} className="align-top">
                    {table.columns.map((c, j) => {
                      const v = r[j] ?? null;
                      return (
                        <td key={j} className={`py-2 pr-3 ${c.numeric ? 'text-right whitespace-nowrap' : 'break-words'} ${j === 0 ? 'whitespace-pre-wrap' : ''} ${v === null && c.money ? 'text-red-600' : ''}`}>
                          {cellText(v, c)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              {table.footer.length ? (
                <tfoot className="font-semibold text-neutral-900">
                  {table.footer.map((r, i) => (
                    <tr key={i}>
                      {table.columns.map((c, j) => <td key={j} className={`py-2 pr-3 ${c.numeric ? 'text-right whitespace-nowrap' : ''}`}>{footText(r[j] ?? null, c)}</td>)}
                    </tr>
                  ))}
                </tfoot>
              ) : null}
            </table>
          </div>
          {table.footer.length ? (
            <div className="space-y-1 text-sm font-semibold text-neutral-900 sm:hidden">
              {table.footer.map((r, i) => (
                <p key={i} className="flex flex-wrap justify-between gap-2">
                  <span>{String(r[0] ?? '')}</span>
                  <span>{table.columns.map((c, j) => (j > 0 && r[j] !== null && r[j] !== '' ? footText(r[j] ?? null, c) : null)).filter(Boolean).join(' · ')}</span>
                </p>
              ))}
            </div>
          ) : null}
        </>
      )}

      {table.notes.length ? (
        <ul className="space-y-0.5 text-xs text-neutral-500">
          {table.notes.map((n, i) => <li key={i} className="break-words">{n}</li>)}
        </ul>
      ) : null}
    </div>
  );
}

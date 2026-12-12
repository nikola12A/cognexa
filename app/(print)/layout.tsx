/**
 * Print shell (Module 2, stage 3): NO app header, NO warehouse tabs, NO banner — just a
 * light A4 sheet for window.print() / „Запази като PDF“. A route group, so the URLs stay
 * under /warehouse/recipes/... and the middleware keeps them admin-only.
 * The styles force light colours on everything inside, so the dark app theme never prints.
 */
const PRINT_CSS = `
@page { size: A4; margin: 12mm; }
html, body { background: #fff !important; }
.print-sheet, .print-sheet * { color: #111 !important; background: transparent !important; border-color: #999 !important; box-shadow: none !important; }
.print-sheet { background: #fff !important; font-size: 10.5pt; line-height: 1.35; max-width: 190mm; margin: 0 auto; padding: 8mm 0; }
.print-sheet h1 { font-size: 15pt; font-weight: 700; margin: 0 0 2mm; }
.print-sheet .muted { color: #555 !important; }
.print-table { width: 100%; border-collapse: collapse; margin-top: 4mm; }
.print-table th, .print-table td { border: 1px solid #999 !important; padding: 1.2mm 1.6mm; vertical-align: top; text-align: left; }
.print-table th { font-weight: 600; background: #eee !important; }
.print-table .num { text-align: right; white-space: nowrap; }
.print-table tfoot td { font-weight: 700; }
.print-toolbar button, .print-toolbar a { border: 1px solid #999 !important; border-radius: 999px; padding: 6px 14px; font-weight: 600; cursor: pointer; }
@media print {
  .no-print { display: none !important; }
  .print-sheet { padding: 0; max-width: none; }
  .print-table thead { display: table-header-group; }
  .print-table tr { break-inside: avoid; }
}
`;

export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />
      <div className="print-sheet px-4">{children}</div>
    </>
  );
}

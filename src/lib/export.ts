'use client';

/** Client-side Excel export (SheetJS). Loaded lazily to keep bundles small. */
export async function exportXlsx(filename: string, sheets: Record<string, Record<string, unknown>[]>) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ '-': '' }]);
    const cols = Object.keys(rows[0] || { '-': '' }).map((k) => ({
      wch: Math.min(40, Math.max(10, k.length + 2, ...rows.map((r) => String(r[k] ?? '').length + 2))),
    }));
    ws['!cols'] = cols;
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
  }
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

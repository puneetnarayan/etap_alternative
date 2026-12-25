import ExcelJS from "exceljs";
import { gridColumns, headerRow, LOAD_FIELDS, type ColumnDefs, type ListKind } from "./load-grid";

/**
 * The load list as a plain workbook that can be uploaded again. Values only: the formatting of the uploaded file is not kept.
 * The columns with fixed choices get the same dropdowns in Excel, also for 200 rows below the list.
 */
export async function loadListWorkbookBuffer(sheet: unknown[][], kind: ListKind = "pmcc", defs: ColumnDefs = {}): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Load list");
  for (const r of sheet) ws.addRow(r.map((v) => (v ?? null) as ExcelJS.CellValue));
  const h = headerRow(sheet);
  if (h >= 0) { ws.getRow(h + 1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: h + 1 }]; }
  ws.columns.forEach((c, i) => { c.width = Math.min(45, Math.max(10, ...sheet.map((r) => String(r[i] ?? "").length + 2))); });
  const { at, own } = gridColumns(sheet, kind);
  const lists = [
    ...LOAD_FIELDS[kind].filter((f) => f.kind === "list" && !f.free).map((f) => ({ col: at[f.id], values: f.choices!.map((c) => c.value).filter(Boolean) })),
    ...own.map((c) => ({ col: c.index as number | undefined, values: defs[c.title]?.kind === "list" ? defs[c.title].choices ?? [] : [] })),
  ];
  for (const { col, values } of lists) {
    const text = values.join(",");
    if (col === undefined || values.length === 0 || text.length > 255 || values.some((v) => /[,"]/.test(v))) continue; // the limits of a list typed into Excel's validation
    for (let r = h + 2; r <= sheet.length + 200; r++) ws.getCell(r, col + 1).dataValidation = { type: "list", allowBlank: true, showErrorMessage: false, formulae: [`"${text}"`] };
  }
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

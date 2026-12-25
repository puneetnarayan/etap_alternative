import ExcelJS from "exceljs";

/** The load list as a plain workbook that can be uploaded again. Values only: the formatting of the uploaded file is not kept. */
export async function loadListWorkbookBuffer(sheet: readonly (readonly unknown[])[]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Load list");
  for (const r of sheet) ws.addRow(r.map((v) => v ?? null));
  const h = sheet.findIndex((r) => r.some((c) => String(c ?? "").trim() !== ""));
  if (h >= 0) { ws.getRow(h + 1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: h + 1 }]; }
  ws.columns.forEach((c, i) => { c.width = Math.min(45, Math.max(10, ...sheet.map((r) => String(r[i] ?? "").length + 2))); });
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

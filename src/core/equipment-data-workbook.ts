/** Equipment data and the equipment library as Excel files that can be changed and brought back (docs/equipment.md). */
import ExcelJS from "exceljs";
import { EQUIP_FIELDS, EQUIP_KINDS, FEEDER_GIVEN, isFeederKind, KEY_TITLE, sizeText, stateText, type EquipField, type EquipItem, type EquipKind, type FeederKind } from "./equipment";
import { entryFields, type EquipLibrary, type LibEntry } from "./equipment-library";
import { stripAuthor } from "./mcc-workbook";
import { REPORT_COLORS } from "./report";

const THIN = { style: "thin" as const, color: { argb: "FFBFBFBF" } }, BORDER = { top: THIN, bottom: THIN, left: THIN, right: THIN };
const fill = (hex: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: `FF${hex.replace("#", "").toUpperCase()}` } });
interface Col<T> { title: string; width: number; typed: boolean; get: (i: T) => string }
interface Page<T> { sheet: string; title: string; sub: string; cols: Col<T>[]; rows: readonly T[]; freeze: number; /** Empty lines to fill in. */ blank?: number }

async function book<T>(pages: Page<T>[]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = ""; wb.lastModifiedBy = "";
  for (const p of pages) {
    const ws = wb.addWorksheet(p.sheet, { views: [{ showGridLines: false, state: "frozen", ySplit: 4, xSplit: p.freeze }], pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.getCell("A1").value = p.title; ws.getCell("A1").font = { name: "Calibri", size: 16, bold: true };
    ws.getCell("A2").value = p.sub;
    p.cols.forEach((c, n) => {
      ws.getColumn(n + 1).width = c.width;
      const h = ws.getCell(4, n + 1); h.value = c.title; h.font = { name: "Calibri", size: 11, bold: true }; h.fill = fill(REPORT_COLORS.header); h.border = BORDER; h.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      for (let r = 0; r < p.rows.length + (p.blank ?? 0); r++) { const x = ws.getCell(5 + r, n + 1); if (r < p.rows.length) x.value = c.get(p.rows[r]); x.numFmt = "@"; x.border = BORDER; x.font = { name: "Calibri", size: 11, color: { argb: c.typed ? "FF0000FF" : "FF444444" } }; x.fill = fill(c.typed ? "#FFFBE6" : "#F0F1F3"); x.alignment = { horizontal: "center", vertical: "middle", wrapText: c.title === "Remarks" }; }
    });
  }
  const clean = stripAuthor(new Uint8Array(await wb.xlsx.writeBuffer()));
  return clean.buffer.slice(clean.byteOffset, clean.byteOffset + clean.byteLength) as ArrayBuffer;
}
const wide = (f: EquipField) => Math.max(12, f.width / 7);

const GIVEN: Record<Exclude<EquipKind, FeederKind>, { title: string; get: (i: EquipItem) => string }[]> = {
  trafo: [{ title: "PMCC", get: (i) => i.calc.pmcc }, { title: "Bus", get: (i) => i.calc.bus || i.calc.feeds }, { title: "Calculated kVA", get: (i) => i.calc.kva }],
  panel: [{ title: "Panel", get: (i) => i.name }, { title: "Type", get: (i) => i.calc.type }, { title: "From the design", get: (i) => i.calc.rating }],
  other: [{ title: "Panel", get: (i) => i.name }, { title: "Type", get: (i) => i.calc.type }, { title: "Service", get: (i) => i.calc.service }],
};
export const equipmentWorkbookBuffer = (project: string, ecr: string, items: readonly EquipItem[], fields: (k: EquipKind) => readonly EquipField[] = (k) => EQUIP_FIELDS[k]): Promise<ArrayBuffer> =>
  book(EQUIP_KINDS.map(({ kind, sheet }): Page<EquipItem> => ({
    sheet, title: `Equipment: ${sheet}`, sub: `${project} – ${ecr}. Preliminary. Change only the yellow cells, then bring the file back with “Excel back”.`, rows: items.filter((i) => i.kind === kind), freeze: kind === "trafo" ? 4 : isFeederKind(kind) ? 2 : 1,
    cols: [
      ...(isFeederKind(kind) ? FEEDER_GIVEN[kind].map((g) => ({ title: g.title, width: Math.max(12, g.width / 7), get: (i: EquipItem) => i.calc[g.id] ?? "" })) : GIVEN[kind].map((g) => ({ ...g, width: 18 }))).map((g) => ({ ...g, typed: false })),
      ...fields(kind).map((f) => ({ title: f.title, width: wide(f), typed: true, get: (i: EquipItem) => (f.id === "tag" && i.key.startsWith("l|") ? i.name : i.typed[f.id] ?? "") })),
      ...(isFeederKind(kind) ? [] : [{ title: "W × D × H (mm), layout app", width: 24, typed: false, get: (i: EquipItem) => sizeText(i.layout) }]),
      { title: "Data", width: 16, typed: false, get: stateText }, { title: KEY_TITLE, width: 24, typed: false, get: (i) => i.key },
    ],
  })));

export const libraryWorkbookBuffer = (lib: EquipLibrary): Promise<ArrayBuffer> =>
  book(EQUIP_KINDS.map(({ kind, sheet }): Page<LibEntry> => ({
    sheet, title: `Library: ${sheet}`, sub: "Your own data. Change the yellow cells or add lines below (leave the key blank there), then bring the file back with “Import Excel”.", rows: lib.entries.filter((e) => e.kind === kind), freeze: 1, blank: 50,
    cols: [{ title: "Name", width: 30, typed: true, get: (e) => e.name }, ...entryFields(lib, kind).map((f) => ({ title: f.title, width: wide(f), typed: true, get: (e: LibEntry) => e.values[f.id] ?? "" })), { title: KEY_TITLE, width: 24, typed: false, get: (e) => e.id }],
  })));

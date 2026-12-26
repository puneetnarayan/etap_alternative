/** Equipment data as an Excel file that can be changed and brought back (docs/equipment.md). */
import ExcelJS from "exceljs";
import { FEEDER_GIVEN, isFeederKind, EQUIP_FIELDS, EQUIP_KINDS, KEY_TITLE, sizeText, stateText, type EquipItem, type FeederKind } from "./equipment";
import { stripAuthor } from "./mcc-workbook";
import { REPORT_COLORS } from "./report";

const THIN = { style: "thin" as const, color: { argb: "FFBFBFBF" } }, BORDER = { top: THIN, bottom: THIN, left: THIN, right: THIN };
const fill = (hex: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: `FF${hex.replace("#", "").toUpperCase()}` } });
const GIVEN: Record<Exclude<EquipItem["kind"], FeederKind>, { title: string; get: (i: EquipItem) => string }[]> = {
  trafo: [{ title: "PMCC", get: (i) => i.calc.pmcc }, { title: "Bus", get: (i) => i.calc.bus || i.calc.feeds }, { title: "Calculated kVA", get: (i) => i.calc.kva }],
  panel: [{ title: "Panel", get: (i) => i.name }, { title: "Type", get: (i) => i.calc.type }, { title: "From the design", get: (i) => i.calc.rating }],
  other: [{ title: "Panel", get: (i) => i.name }, { title: "Type", get: (i) => i.calc.type }, { title: "Service", get: (i) => i.calc.service }],
};

export async function equipmentWorkbookBuffer(project: string, ecr: string, items: readonly EquipItem[]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = ""; wb.lastModifiedBy = "";
  for (const { kind, sheet } of EQUIP_KINDS) {
    const list = items.filter((i) => i.kind === kind), fields = EQUIP_FIELDS[kind];
    const cols = [...(isFeederKind(kind) ? FEEDER_GIVEN[kind].map((g) => ({ title: g.title, width: Math.max(12, g.width / 7), get: (i: EquipItem) => i.calc[g.id] ?? "" })) : GIVEN[kind].map((g) => ({ ...g, width: 18 }))).map((g) => ({ title: g.title, width: g.width, typed: false, get: g.get })), ...fields.map((f) => ({ title: f.title, width: Math.max(12, f.width / 7), typed: true, get: (i: EquipItem) => (f.id === "tag" && i.key.startsWith("l|") ? i.name : i.typed[f.id] ?? "") })),
      ...(isFeederKind(kind) ? [] : [{ title: "W × D × H (mm), layout app", width: 24, typed: false, get: (i: EquipItem) => sizeText(i.layout) }]), { title: "Data", width: 16, typed: false, get: stateText }, { title: KEY_TITLE, width: 24, typed: false, get: (i: EquipItem) => i.key }];
    const ws = wb.addWorksheet(sheet, { views: [{ showGridLines: false, state: "frozen", ySplit: 4, xSplit: kind === "trafo" ? 4 : isFeederKind(kind) ? 2 : 1 }], pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.getCell("A1").value = `Equipment: ${sheet}`; ws.getCell("A1").font = { name: "Calibri", size: 16, bold: true };
    ws.getCell("A2").value = `${project} – ${ecr}. Preliminary. Change only the yellow cells, then bring the file back with “Excel back”.`;
    cols.forEach((c, n) => {
      ws.getColumn(n + 1).width = c.width;
      const h = ws.getCell(4, n + 1); h.value = c.title; h.font = { name: "Calibri", size: 11, bold: true }; h.fill = fill(REPORT_COLORS.header); h.border = BORDER; h.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      list.forEach((i, r) => { const x = ws.getCell(5 + r, n + 1); x.value = c.get(i); x.numFmt = "@"; x.border = BORDER; x.font = { name: "Calibri", size: 11, color: { argb: c.typed ? "FF0000FF" : "FF444444" } }; x.fill = fill(c.typed ? "#FFFBE6" : "#F0F1F3"); x.alignment = { horizontal: "center", vertical: "middle", wrapText: c.title === "Remarks" }; });
    });
  }
  const clean = stripAuthor(new Uint8Array(await wb.xlsx.writeBuffer()));
  return clean.buffer.slice(clean.byteOffset, clean.byteOffset + clean.byteLength) as ArrayBuffer;
}

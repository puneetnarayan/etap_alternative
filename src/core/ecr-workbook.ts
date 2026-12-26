/** Excel overview of one ECR: its PMCCs, IMCCs and transformers (docs/projects.md). Same look as the other workbooks. */
import ExcelJS from "exceljs";
import { stripAuthor } from "./mcc-workbook";
import { EMPTY_LIBRARY, type EquipLibrary } from "./equipment-library";
import { reportColumns, reportTables } from "./equipment-show";
import type { Ecr, EcrSummary } from "./plant";
import { REPORT_COLORS } from "./report";

const THIN = { style: "thin" as const, color: { argb: "FFBFBFBF" } };
const BORDER = { top: THIN, bottom: THIN, left: THIN, right: THIN };
const argb = (hex: string) => `FF${hex.replace("#", "").toUpperCase()}`;
const fill = (hex: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: argb(hex) } });
type Cell = string | number | undefined;
interface Col { title: string; width: number; left?: boolean; fmt?: string; typed?: boolean; ok?: (row: number) => boolean | undefined }

/** One table in the look of all reports: title, line below it, orange header in row 4. */
export function tableSheet(wb: ExcelJS.Workbook, sub: string, name: string, title: string, cols: Col[], rows: Cell[][]): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(name, { views: [{ showGridLines: false, state: "frozen", ySplit: 4 }], pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.getCell("A1").value = title; ws.getCell("A1").font = { name: "Calibri", size: 16, bold: true };
  ws.getCell("A2").value = sub; ws.getCell("A2").font = { name: "Calibri", size: 11 };
  cols.forEach((c, i) => {
    ws.getColumn(i + 1).width = c.width;
    const h = ws.getCell(4, i + 1); h.value = c.title; h.font = { name: "Calibri", size: 11, bold: true }; h.fill = fill(REPORT_COLORS.header); h.border = BORDER; h.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    rows.forEach((r, n) => {
      const x = ws.getCell(5 + n, i + 1); x.value = r[i] ?? ""; x.border = BORDER; x.font = { name: "Calibri", size: 11, ...(c.typed ? { color: { argb: "FF0000FF" } } : {}) }; x.alignment = { horizontal: c.left ? "left" : "center", vertical: "middle", wrapText: true };
      if (c.fmt && typeof r[i] === "number") x.numFmt = c.fmt;
      const ok = c.ok?.(n); if (ok !== undefined) x.fill = fill(ok ? REPORT_COLORS.within : REPORT_COLORS.over);
    });
  });
  return ws;
}

export function buildEcrWorkbook(project: string, ecr: Ecr, s: EcrSummary, lib: EquipLibrary = EMPTY_LIBRARY): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = ""; wb.lastModifiedBy = "";
  const pm = reportColumns(lib, ecr, "pmcc"), im = reportColumns(lib, ecr, "imcc"), tr = reportColumns(lib, ecr, "trafo");
  const tag = (id?: string) => ecr.pmccs.find((p) => p.id === id)?.tag ?? "";
  const sheet = (name: string, title: string, cols: Col[], rows: Cell[][]) => tableSheet(wb, `${project} – ${ecr.name}. Preliminary: to be checked and approved by an engineer.`, name, title, cols, rows);
  sheet("PMCC", "PMCC", [
    { title: "PMCC", width: 14, left: true }, { title: "Load list", width: 34, left: true }, { title: "Transformers", width: 26 }, { title: "Sets", width: 8 }, { title: "Load (kVA)", width: 12, fmt: "#,##0" },
    { title: "Highest set loading (load / capacity of the set)", width: 20, fmt: "0.0%", ok: (n) => (s.pmccs[n].worstPct === undefined ? undefined : s.pmccs[n].fits) }, { title: "Outgoings to IMCC incomers", width: 16 },
    { title: "IMCC load taken over when another PMCC fails (kVA), not counted", width: 26, fmt: "#,##0" }, ...pm.cols,
  ], s.pmccs.map((p) => [p.tag, p.fileName ?? "no load list", p.groups.map((g) => `${g.count} x ${g.ratingKva.toLocaleString("en-US")} kVA, ${g.voltageV} V`).join("; "), p.sets || undefined, p.kva || undefined, p.worstPct === undefined ? undefined : p.worstPct / 100, p.outgoings, p.alternateKva || undefined, ...pm.row(`p|${p.id}`)]));
  sheet("IMCC", "IMCC", [
    { title: "IMCC", width: 12, left: true }, { title: "Load list", width: 34, left: true }, { title: "Incomer ACB (A)", width: 12, fmt: "#,##0" }, { title: "Working current (A)", width: 12, fmt: "#,##0" }, { title: "Design current (A)", width: 12, fmt: "#,##0" },
    { title: "Incomer loading", width: 12, fmt: "0.0%", ok: (n) => (s.imccs[n].loading === undefined ? undefined : s.imccs[n].loading! <= s.imccs[n].limit + 1e-9) }, { title: "Limit", width: 9, fmt: "0.0%" }, { title: "Incomer 1 from", width: 34 }, { title: "Incomer 2 from", width: 34 }, ...im.cols,
  ], s.imccs.map((i) => [i.tag, ecr.imccs.find((p) => p.id === i.panel)?.list?.fileName, i.incomerA, i.workingA, i.designA, i.loading, i.limit, ...i.feeds.map((f) => (f.bus ? `${tag(f.pmcc)}, bus ${f.bus}` : `not fed: ${f.missing}`)), ...im.row(`i|${i.panel}|${i.index}`)]));
  sheet("Transformers", "Transformers (blue = typed in by the user)", [
    { title: "PMCC", width: 14, left: true }, { title: "PMCC bus", width: 12 }, { title: "Tag", width: 14, typed: true }, { title: "Rating (kVA)", width: 12, fmt: "#,##0" }, { title: "Secondary level (V)", width: 12 }, { title: "Load (kVA)", width: 12, fmt: "#,##0" },
    { title: "Loading", width: 10, fmt: "0.0%", ok: (n) => s.trafos[n].within }, { title: "Voltage ratio", width: 16, typed: true }, { title: "Vector group", width: 13, typed: true }, { title: "Impedance (%)", width: 13, typed: true }, { title: "Make", width: 18, typed: true }, { title: "Remarks", width: 34, left: true, typed: true }, ...tr.cols,
  ], s.trafos.map((t) => { const d = ecr.trafos[t.key] ?? {}; return [tag(t.pmcc), t.bus, d.tag, t.ratingKva ?? "not in the design now", t.voltageV, t.kva, t.loadingPct === undefined ? undefined : t.loadingPct / 100, d.ratio, d.vector, d.impedance, d.make, d.remarks, ...tr.row(`t|${t.key}`)]; }));
  for (const t of reportTables(lib, ecr, s)) sheet(t.sheet, t.title, t.cols, t.rows);
  const c = sheet("Checks", "Points to check", [{ title: "No.", width: 8 }, { title: "Point", width: 110, left: true }], s.checks.map((x, i) => [i + 1, x]));
  if (!s.checks.length) c.getCell("A5").value = "None found by the app.";
  return wb;
}
export async function ecrWorkbookBuffer(project: string, ecr: Ecr, s: EcrSummary, lib?: EquipLibrary): Promise<ArrayBuffer> {
  const clean = stripAuthor(new Uint8Array(await buildEcrWorkbook(project, ecr, s, lib).xlsx.writeBuffer()));
  return clean.buffer.slice(clean.byteOffset, clean.byteOffset + clean.byteLength) as ArrayBuffer;
}

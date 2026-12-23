import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, buildSld, sizeTransformers, type RawLoadRow, type SizingOptions } from "..";
import { buildLoadScheduleWorkbook, loadScheduleWorkbookBuffer } from "../load-schedule-workbook";

const SQ3 = Math.sqrt(3);
const row = (o: Partial<RawLoadRow>): RawLoadRow => ({ rowNumber: 2, description: "x", type: "", voltageV: 433, status: "W", ...o });
const opts: SizingOptions = { ...DEFAULT_OPTIONS, ratingsKva: [2000] };
const rows: RawLoadRow[] = [
  row({ rowNumber: 2, description: "Pump A", type: "DOL", kw: 100, group: "P" }),
  row({ rowNumber: 3, description: "Fans", type: "VFD", kw: 100 }),
  row({ rowNumber: 4, description: "Panel", type: "Feeder", amps: 400 }),
  row({ rowNumber: 5, description: "Pump A2", type: "DOL", kw: 100, group: "P", status: "S" }),
];
const model = () => buildSld(sizeTransformers(rows, 433, opts), rows, opts)!;
const val = (c: ExcelJS.Cell) => (c.value && typeof c.value === "object" && "result" in c.value ? c.value.result : c.value);

describe("motor and feeder schedule with load summary", () => {
  it("hand-calculated rows and totals; standby listed but not counted", () => {
    const wb = buildLoadScheduleWorkbook(model());
    const ws = wb.getWorksheet("Motor & feeder schedule")!;
    const col = (h: string) => { let c = 0; ws.getRow(5).eachCell((cell, n) => { if (cell.value === h) c = n; }); return c; };
    const find = (name: string) => { let r = 0; ws.eachRow((row, n) => { if (n > 5 && row.getCell(col("Feeder")).value === name) r = n; }); return ws.getRow(r); };
    const pump = find("Pump A");
    expect(val(pump.getCell(col("kVA total")))).toBeCloseTo(100 / (0.85 * 0.94), 6); // 125.16 kVA
    expect(val(pump.getCell(col("kW total")))).toBeCloseTo(100 / 0.94, 6); // 106.38 kW input
    expect(val(find("Fans").getCell(col("kVA total")))).toBeCloseTo(100 / 0.9, 6); // 111.11 kVA
    expect(val(find("Fans").getCell(col("kW total")))).toBeCloseTo(100, 6);
    const panel = find("Panel"); // 400 A: sqrt(3) x 415 x 400 / 1000 = 287.52 kVA, pf 0.7
    expect(val(panel.getCell(col("kVA total")))).toBeCloseTo((SQ3 * 415 * 400) / 1000, 6);
    expect(val(panel.getCell(col("kW total")))).toBeCloseTo(((SQ3 * 415 * 400) / 1000) * 0.7, 6);
    expect(val(find("Pump A2 (standby)").getCell(col("Duty")))).toBe("Standby");

    const sum = wb.getWorksheet("Load summary")!;
    let total: ExcelJS.Row | undefined;
    sum.eachRow((r) => { if (r.getCell(2).value === "Set total") total = r; });
    const kwSet = 100 / 0.94 + 100 + ((SQ3 * 415 * 400) / 1000) * 0.7; // working loads only
    expect(val(total!.getCell(4))).toBeCloseTo(kwSet, 6);
    expect(val(total!.getCell(15))).toBeCloseTo(100 / (0.85 * 0.94), 6); // standby kVA, not counted
    expect(val(total!.getCell(3))).toBe(4);
    const kvar = Math.sqrt((100 / (0.85 * 0.94)) ** 2 - (100 / 0.94) ** 2) + Math.sqrt((100 / 0.9) ** 2 - 100 ** 2) + Math.sqrt(((SQ3 * 415 * 400) / 1000) ** 2 * (1 - 0.49));
    expect(val(total!.getCell(5))).toBeCloseTo(kvar, 6);
    expect(val(total!.getCell(6))).toBeCloseTo(Math.hypot(kwSet, kvar), 6);
  });

  it("keeps live formulas on the Assumptions sheet and the Excel conventions", () => {
    const wb = buildLoadScheduleWorkbook(model());
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Motor & feeder schedule", "Load summary", "Assumptions", "Notes"]);
    const ws = wb.getWorksheet("Motor & feeder schedule")!;
    const cur = ws.getCell(6, 14);
    expect(ws.getCell(5, 14).value).toBe("Current each (A)");
    expect((cur.value as { formula: string }).formula).toContain("Assumptions!$B$4");
    expect((cur.value as { formula: string }).formula).not.toMatch(/0\.85|0\.94|415/);
    expect(cur.numFmt).toBe("0.00");
    expect((ws.getCell(5, 1).fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFFFE0B2");
    expect(cur.alignment).toMatchObject({ horizontal: "center", vertical: "middle" });
    expect(cur.border?.top?.style).toBe("thin");
    const s = wb.getWorksheet("Load summary")!;
    expect((s.getCell(5, 4).value as { formula: string }).formula).toContain("SUMIFS(");
  });

  it("is a valid xlsx", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await loadScheduleWorkbookBuffer(model()));
    expect(wb.getWorksheet("Load summary")!.rowCount).toBeGreaterThan(4);
  });
});

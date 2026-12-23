import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, buildSld, sizeTransformers, type RawLoadRow, type SizingOptions } from "..";
import { breakerCtWorkbookBuffer, buildBreakerCtWorkbook } from "../breaker-ct-workbook";

const SQ3 = Math.sqrt(3);
const row = (o: Partial<RawLoadRow>): RawLoadRow => ({ rowNumber: 2, description: "x", type: "", voltageV: 433, status: "W", ...o });
const opts: SizingOptions = { ...DEFAULT_OPTIONS, ratingsKva: [2000] };
const rows: RawLoadRow[] = [
  row({ rowNumber: 2, description: "Pump A", type: "DOL", kw: 100, tag: "P-1" }),
  row({ rowNumber: 3, description: "Fans", type: "VFD", kw: 100 }),
  row({ rowNumber: 4, description: "Panel", type: "Feeder", amps: 400 }),
];
const model = () => buildSld(sizeTransformers(rows, 433, opts), rows, opts)!;

async function sheet() {
  const wb = buildBreakerCtWorkbook(model(), undefined, { sourceName: "test.xlsx" });
  const ws = wb.getWorksheet("Breaker & CT schedule")!;
  const col = (h: string) => { let c = 0; ws.getRow(5).eachCell((cell, n) => { if (cell.value === h) c = n; }); return c; };
  const find = (name: string) => { let r = 0; ws.eachRow((row, n) => { if (n > 5 && row.getCell(col("Feeder")).value === name) r = n; }); return ws.getRow(r); };
  return { wb, ws, col, find };
}
const val = (c: ExcelJS.Cell) => (c.value && typeof c.value === "object" && "result" in c.value ? c.value.result : c.value);

describe("breaker and CT schedule workbook (415 V design basis)", () => {
  it("shows hand-calculated values and keeps live formulas that read the Assumptions sheet", async () => {
    const { ws, col, find } = await sheet();
    const pump = find("Pump A");
    expect(val(pump.getCell(col("Current (A)")))).toBeCloseTo(100000 / (SQ3 * 415 * 0.85 * 0.94), 6); // 174.12 A
    expect(val(pump.getCell(col("Design current (A)")))).toBeCloseTo((100000 / (SQ3 * 415 * 0.85 * 0.94)) * 1.25, 6); // 217.65 A
    expect([val(pump.getCell(col("Breaker type"))), val(pump.getCell(col("Breaker rating (A)"))), val(pump.getCell(col("Device"))), val(pump.getCell(col("Release / protection"))), val(pump.getCell(col("Poles")))])
      .toEqual(["MCCB", 250, "MCCB", "Thermal-magnetic", 3]);
    expect(val(pump.getCell(col("CT ratio (primary/metering/protection, A)")))).toBe("250/1/1");
    expect(val(pump.getCell(col("Starting current (A)")))).toBeCloseTo((100000 / (SQ3 * 415 * 0.85 * 0.94)) * 6, 6); // DOL 6 x
    expect(pump.getCell(col("Tag")).value).toBe("P-1");
    const vfd = find("Fans"); // 100000 / (sqrt(3) x 415 x 0.9) = 154.58 A, design 193.2 A -> 200 A
    expect([val(vfd.getCell(col("Breaker rating (A)"))), val(vfd.getCell(col("Release / protection"))), val(vfd.getCell(col("Poles")))]).toEqual([200, "Electronic LSIG", 4]);
    const panel = find("Panel"); // 400 x 1.25 = 500 A -> 630 A EDO ACB, CT 750
    expect([val(panel.getCell(col("Breaker type"))), val(panel.getCell(col("Breaker rating (A)"))), val(panel.getCell(col("CT primary (A)")))]).toEqual(["EDO ACB", 630, 750]);
    const incomer = find("T1 incomer ACB");
    expect([val(incomer.getCell(col("Breaker rating (A)"))), val(incomer.getCell(col("CT ratio (primary/metering/protection, A)")))]).toEqual([3200, "3200/1/1"]);
    // formulas, not values; no project constant is typed into them
    const f = (c: ExcelJS.Cell) => (c.value as { formula: string }).formula;
    for (const h of ["Current (A)", "Design current (A)", "Breaker rating (A)", "Device", "Poles", "CT primary (A)", "Starting current (A)"]) {
      expect(typeof (pump.getCell(col(h)).value as { formula?: string }).formula, h).toBe("string");
    }
    expect(f(pump.getCell(col("Design current (A)")))).toContain("Assumptions!$B$9");
    expect(f(pump.getCell(col("Current (A)")))).not.toMatch(/0\.85|0\.94|415/);
    expect(f(pump.getCell(col("Design current (A)")))).not.toContain("1.25");
    expect(ws.autoFilter).toBeTruthy();
  });

  it("follows the Excel conventions: orange headers, centred bordered cells, blue inputs, green calculations, two decimals, Assumptions sheet", async () => {
    const { wb, ws, col, find } = await sheet();
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Breaker & CT schedule", "Assumptions", "Notes"]);
    const head = ws.getCell(5, 1);
    expect((head.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFFFE0B2");
    const pump = find("Pump A");
    const cur = pump.getCell(col("Current (A)"));
    expect(cur.numFmt).toBe("0.00");
    expect((cur.fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFE2EFDA");
    expect((pump.getCell(col("Motor / load (kW)")).fill as ExcelJS.FillPattern).fgColor?.argb).toBe("FFDDEBF7");
    for (const c of [cur, pump.getCell(col("Feeder")), head]) {
      expect(c.alignment).toMatchObject({ horizontal: "center", vertical: "middle" });
      expect(c.border?.top?.style).toBe("thin");
    }
    expect(wb.getWorksheet("Assumptions")!.getCell("B9").value).toBe(1.25);
  });

  it("is a valid xlsx without author metadata", async () => {
    const buf = await breakerCtWorkbookBuffer(model());
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    expect(wb.getWorksheet("Breaker & CT schedule")!.rowCount).toBeGreaterThan(8);
    expect(wb.creator || "").toBe("");
  });
});

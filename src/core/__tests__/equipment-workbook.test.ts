import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, buildSld, sizeTransformers, type RawLoadRow, type SizingOptions } from "..";
import { profinetSparePorts, profinetSwitches, profinetUsablePorts, sanitizeDesignBasis } from "..";
import { buildEquipmentWorkbook, equipmentLines, equipmentWorkbookBuffer } from "../equipment-workbook";

const row = (o: Partial<RawLoadRow>): RawLoadRow => ({ rowNumber: 2, description: "x", type: "", voltageV: 433, status: "W", ...o });
const opts: SizingOptions = { ...DEFAULT_OPTIONS, ratingsKva: [2000] };
const rows: RawLoadRow[] = [
  row({ rowNumber: 2, description: "Pump A", type: "DOL", kw: 100, group: "P" }), // 174 A, design 217 A -> 250 A MCCB TM 3P
  row({ rowNumber: 3, description: "Fans", type: "VFD", kw: 100 }), // 154.6 A, design 193 A -> 200 A MCCB LSIG 4P
  row({ rowNumber: 4, description: "Panel", type: "Feeder", amps: 400 }), // design 500 A -> 630 A EDO ACB LSIG 4P
  row({ rowNumber: 5, description: "Pump A2", type: "DOL", kw: 100, group: "P", status: "S" }), // standby
  row({ rowNumber: 6, description: "Small pump", type: "DOL", kw: 11 }), // MPCB
];
const model = () => buildSld(sizeTransformers(rows, 433, opts), rows, opts)!;
const val = (c: ExcelJS.Cell) => (c.value && typeof c.value === "object" && "result" in c.value ? c.value.result : c.value);
const qty = (l: ReturnType<typeof equipmentLines>, cat: string, spec?: string) => l.filter((x) => x.category === cat && (spec === undefined || x.spec === spec)).reduce((s, x) => s + x.qty, 0);

describe("panel schedule, equipment schedule and BOQ", () => {
  it("counts the equipment of the SLD by hand", () => {
    const m = model();
    const l = equipmentLines(m);
    const feeders = m.sets.flatMap((s) => s.sections.flatMap((x) => x.feeders)).filter((f) => f.type !== "BLOCK");
    expect(feeders).toHaveLength(5);
    expect(qty(l, "Outgoing breaker")).toBe(5);
    expect(qty(l, "Outgoing breaker", "MCCB TM 3P")).toBe(2); // Pump A and its standby (100 kW: thermal-magnetic MCCB)
    expect(qty(l, "Outgoing breaker", "MPCB TM 3P")).toBe(1); // 11 kW
    expect(qty(l, "Outgoing breaker", "MCCB LSIG 4P")).toBe(1); // VFD feeder 200 A
    expect(qty(l, "Outgoing breaker", "EDO ACB LSIG 4P")).toBe(1); // 630 A panel feeder
    expect(qty(l, "Relay", "Motor protection relay (PROFINET)")).toBe(5); // one per outgoing feeder, same device everywhere
    expect(l.filter((x) => x.category === "Relay" && x.note === "Motor protection and current to PLC")).toHaveLength(3); // the 3 DOL motors
    expect(l.filter((x) => x.category === "Relay" && x.note === "Current measurement to PLC only")).toHaveLength(2); // the VFD feeder and the panel feeder
    expect(qty(l, "VFD")).toBe(1);
    expect(qty(l, "Starter", "DOL contactor")).toBe(3);
    expect(qty(l, "Spare cable run")).toBe(5); // one per outgoing feeder (design basis)
    expect(qty(l, "Transformer")).toBe(m.transformers);
    expect(qty(l, "Incomer ACB")).toBe(m.transformers);
    expect(l.filter((x) => x.category === "Outgoing breaker" && x.duty === "Standby")).toHaveLength(1);
    // CT: primary rounded up from the breaker rating (250 A -> 250, 200 A -> 200, 630 A -> 750); none below 100 A
    expect(l.filter((x) => x.category === "CT" && x.feeder === "Pump A").map((x) => x.rating)).toEqual([250]);
    expect(l.some((x) => x.category === "CT" && x.feeder === "Small pump")).toBe(false);
  });

  it("PROFINET switches: (relays + 15 % spare rounded up) / 24 ports, rounded up, per set", () => {
    expect(profinetUsablePorts()).toBe(24);
    expect(profinetSparePorts(60)).toBe(9); // 60 x 15 % = 9.0, not rounded up to 10
    expect(profinetSparePorts(61)).toBe(10); // 9.15 -> 10
    expect(profinetSwitches(60)).toBe(3); // 60 + 9 = 69 ports: 24 + 24 + 12 relays on 3 switches (the user's example)
    expect([0, 1, 20, 21, 41, 42].map((n) => profinetSwitches(n))).toEqual([0, 1, 1, 2, 2, 3]); // 20+3=23; 21+4=25; 41+7=48 (exactly 2 switches); 42+7=49 (a third switch)
    const small = sanitizeDesignBasis({ profinetSwitch: { ports: 8, sparePct: 25, uplinkPorts: 1 } }); // 7 usable
    expect(profinetUsablePorts(small)).toBe(7);
    expect(profinetSwitches(11, small)).toBe(2); // 11 + 3 spare = 14 ports / 7
    expect(sanitizeDesignBasis({ profinetSwitch: { ports: 1, sparePct: 150 } }).profinetSwitch).toEqual({ ports: 24, sparePct: 15, uplinkPorts: 0 });
    const m = model();
    const l = equipmentLines(m);
    const relays = qty(l, "Relay");
    expect(relays).toBe(5);
    expect(qty(l, "PROFINET switch")).toBe(m.sets.length * 1); // 5 relays + 1 spare in the one set: 1 switch
    const wb = buildEquipmentWorkbook(m);
    const das = wb.getWorksheet("Design assumptions")!;
    expect(das.getCell("B5").value).toBe(24); expect(das.getCell("B6").value).toBe(15); expect(das.getCell("B7").value).toBe(0);
    expect(val(das.getCell("B8"))).toBe(24);
    const eq = wb.getWorksheet("Equipment schedule")!;
    let formula = "";
    eq.eachRow((r, n) => { if (n >= 5 && r.getCell(5).value === "PROFINET switch") formula = (r.getCell(8).value as { formula: string }).formula; });
    expect(formula).toContain("'Design assumptions'!$B$8");
    expect(formula).toContain('"Relay"');
  });

  it("the BOQ cells are SUMIFS over the equipment schedule and agree with the counts", () => {
    const wb = buildEquipmentWorkbook(model());
    const eq = wb.getWorksheet("Equipment schedule")!;
    const boq = wb.getWorksheet("BOQ")!;
    expect(eq.getRow(4).getCell(5).value).toBe("Category");
    let found = 0;
    boq.eachRow((r, n) => {
      if (n < 5) return;
      const f = r.getCell(4).value as { formula: string; result: number };
      expect(f.formula).toContain("SUMIFS('Equipment schedule'!");
      if (r.getCell(1).value === "Outgoing breaker" && r.getCell(2).value === "MCCB TM 3P") { expect(f.result).toBe(2); expect(val(r.getCell(5))).toBe(1); found++; }
      if (r.getCell(1).value === "VFD") { expect(f.result).toBe(1); found++; }
    });
    expect(found).toBe(2);
    const sum = [...Array(eq.rowCount)].reduce((s, _, i) => s + (Number(val(eq.getRow(i + 5).getCell(8))) || 0), 0);
    let boqSum = 0; boq.eachRow((r, n) => { if (n >= 5) boqSum += Number(val(r.getCell(4))) || 0; });
    expect(boqSum).toBe(sum); // every equipment line is in exactly one BOQ row
  });

  it("panel schedule per section and the file opens with the expected sheets", async () => {
    const m = model();
    const wb = buildEquipmentWorkbook(m);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Panel schedule", "Equipment schedule", "BOQ", "Design assumptions", "Notes"]);
    const p = wb.getWorksheet("Panel schedule")!;
    let outgoing = 0; for (let r = 5; r < 5 + m.sets.flatMap((s) => s.sections).length; r++) outgoing += Number(val(p.getRow(r).getCell(3)));
    expect(outgoing).toBeGreaterThanOrEqual(5);
    const buf = await equipmentWorkbookBuffer(m, undefined, { sourceName: "t.xlsx" });
    const back = new ExcelJS.Workbook(); await back.xlsx.load(buf);
    expect(back.getWorksheet("BOQ")).toBeTruthy();
  });
});

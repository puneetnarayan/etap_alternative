import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { CT_OPEN, DEFAULT_OPTIONS, STANDARD_MCC_FEEDERS, boqMatrixTables, buildSld, drawSet, sizeTransformers, type RawLoadRow, type SizingOptions } from "..";
import { acbMfmSwitches, profinetSparePorts, profinetSwitches, sanitizeDesignBasis } from "..";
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
    // CT: primary rounded up from the breaker rating (250 A -> 250, 200 A -> 200, 630 A -> 750); a breaker below 100 A has a CT with an open primary
    expect(l.filter((x) => x.category === "CT" && x.feeder === "Pump A").map((x) => x.rating)).toEqual([250]);
    expect(l.filter((x) => x.category === "CT" && x.feeder === "Small pump").map((x) => [x.spec, x.rating, x.qty])).toEqual([[CT_OPEN, "", 1]]);
  });

  it("the fixed PMCC / IMCC feeders have a CT and an MPR each, and their MPRs count for the switches", () => {
    const o = { ...opts, mccFeeders: STANDARD_MCC_FEEDERS };
    const m = buildSld(sizeTransformers(rows, 433, o), rows, o)!;
    const l = equipmentLines(m);
    const fixed = m.sets.flatMap((s) => s.sections.flatMap((x) => x.feeders)).filter((f) => f.type === "BLOCK").reduce((n, f) => n + f.listed!, 0);
    expect(fixed).toBeGreaterThan(0);
    expect(qty(l, "Relay")).toBe(5 + fixed);
    expect(l.filter((x) => x.category === "CT" && !/^(Incomer|Bus coupler)/.test(x.feeder)).reduce((n, x) => n + x.qty, 0)).toBe(5 + fixed);
    for (const s of m.sets) {
      const relays = l.filter((x) => x.set === s.index && x.category === "Relay").reduce((n, x) => n + x.qty, 0);
      expect(l.filter((x) => x.set === s.index && x.category === "PROFINET switch").map((x) => x.qty)).toEqual([profinetSwitches(relays)]);
    }
    expect(qty(l, "MFM")).toBe(5 + fixed + m.transformers);
    for (const s of m.sets) {
      const mfms = l.filter((x) => x.set === s.index && x.category === "MFM").reduce((n, x) => n + x.qty, 0), acbs = 2 * s.sections.length - 1; // incomers + couplers
      expect(l.find((x) => x.set === s.index && x.category === "ACB / MFM switch")!.qty).toBe(Math.ceil((mfms + acbs) * 1.2 / 24));
    }
    const ct = boqMatrixTables(m, l)[1], open = ct.cols.findIndex((c) => c.header === "to be defined");
    expect(ct.rows.at(-1)!.cells[open]).toBe(fixed + 1); // and the small pump
    expect(ct.rows.at(-1)!.total).toBe(qty(l, "CT"));
    for (const style of ["iec", "ansi"] as const) expect(m.sets.map((s) => drawSet(m, s, { style }).svg).join("").match(/ CT \+ MPR</g)!.length).toBeGreaterThan(0);
  });

  it("PROFINET switches: (relays + 15 % spare rounded up) / 24 ports, rounded up, per set", () => {
    expect(profinetSparePorts(60)).toBe(9); // 60 x 15 % = 9.0, not rounded up to 10
    expect(profinetSparePorts(61)).toBe(10); // 9.15 -> 10
    expect(profinetSwitches(60)).toBe(3); // 60 + 9 = 69 ports: 24 + 24 + 12 relays on 3 switches (the user's example)
    expect([0, 1, 20, 21, 41, 42].map((n) => profinetSwitches(n))).toEqual([0, 1, 1, 2, 2, 3]); // 20+3=23; 21+4=25; 41+7=48 (exactly 2 switches); 42+7=49 (a third switch)
    const small = sanitizeDesignBasis({ profinetSwitch: { ports: 8, sparePct: 25 } });
    expect(profinetSwitches(11, small)).toBe(2); // 11 + 3 spare = 14 ports / 8
    expect(sanitizeDesignBasis({ profinetSwitch: { ports: 1, sparePct: 150 } }).profinetSwitch).toEqual({ ports: 24, sparePct: 15 });
    const m = model();
    const l = equipmentLines(m);
    const relays = qty(l, "Relay");
    expect(relays).toBe(5);
    expect(qty(l, "PROFINET switch")).toBe(m.sets.length * 1); // 5 relays + 1 spare in the one set: 1 switch
    const acb = l.filter((x) => x.category === "ACB / MFM switch"); // separate: not in the relay count
    expect(acb.map((x) => [x.set, x.qty])).toEqual(m.sets.map((x) => [x.index, 1]));
    expect(qty(l, "MFM")).toBe(5 + m.transformers); // one per outgoing and one per incomer
    expect([20, 21, 40, 41, 48].map((n) => acbMfmSwitches(n).switches)).toEqual([1, 2, 2, 3, 3]); // 24, 26, 48, 50 and 58 ports / 24
    expect(acbMfmSwitches(30, sanitizeDesignBasis({ acbMfmSwitch: { ports: 48, sparePct: 0 } }))).toEqual({ sparePorts: 0, switches: 1 });
    const wb = buildEquipmentWorkbook(m);
    const das = wb.getWorksheet("Design assumptions")!;
    expect(das.getCell("B5").value).toBe(24); expect(das.getCell("B6").value).toBe(15);
    const eq = wb.getWorksheet("Equipment schedule")!;
    expect(das.getCell("B7").value).toBe(24); expect(das.getCell("B8").value).toBe(20);
    eq.eachRow((r, n) => { if (n >= 5 && r.getCell(5).value === "ACB / MFM switch") expect((r.getCell(8).value as { formula: string }).formula).toMatch(/"MFM".*\$B\$8.*\$B\$7/); });
    let formula = "";
    eq.eachRow((r, n) => { if (n >= 5 && r.getCell(5).value === "PROFINET switch") formula = (r.getCell(8).value as { formula: string }).formula; });
    expect(formula).toContain("'Design assumptions'!$B$5");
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

  it("BOQ matrix: ratings across, set and bus section down, totals add up, same numbers as the BOQ", () => {
    const m = model();
    const wb = buildEquipmentWorkbook(m);
    const mx = wb.getWorksheet("BOQ matrix")!;
    const rows: (string | number | null)[][] = [];
    mx.eachRow((r) => rows.push([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((c) => { const v = val(r.getCell(c)); return v === undefined ? null : (v as string | number); })));
    const find = (text: string) => rows.findIndex((r) => r[0] === text);
    const t1 = find("1. Outgoing feeder breakers (type and rating)");
    expect(t1).toBeGreaterThanOrEqual(0);
    const groupRow = rows[t1 + 1], ratingRow = rows[t1 + 2];
    const col = (group: string, rating: string) => { let g = ""; for (let i = 2; i < groupRow.length; i++) { if (groupRow[i]) g = String(groupRow[i]); if (g === group && ratingRow[i] === rating) return i; } return -1; };
    const iTm250 = col("MCCB TM 3P", "250 A"), iLs200 = col("MCCB LSIG 4P", "200 A"), iAcb630 = col("EDO ACB LSIG 4P", "630 A"), iMpcb = col("MPCB TM 3P", "25 A");
    expect(iTm250).toBeGreaterThan(1); expect(iLs200).toBeGreaterThan(1); expect(iAcb630).toBeGreaterThan(1); expect(iMpcb).toBeGreaterThan(1);
    const row1 = rows.find((r) => r[0] === "Set 1 total")!; // the set may have several bus sections: check the set total
    expect(rows[t1 + 3][0]).toBe(1);
    expect(row1[iTm250]).toBe(2); // Pump A and its standby: 100 kW, 250 A MCCB TM
    expect(row1[iLs200]).toBe(1); // VFD feeder, 200 A
    expect(row1[iAcb630]).toBe(1); // 400 A panel feeder: design 500 A -> 630 A ACB
    expect(row1[iMpcb]).toBe(1); // 11 kW pump: 25 A MPCB
    const nums = row1.slice(2).filter((v): v is number => typeof v === "number");
    expect(nums[nums.length - 1]).toBe(5); // the Total column of the set row: 5 outgoing feeders
    expect(nums.slice(0, -1).reduce((a, b) => a + b, 0)).toBe(5); // equals the sum of the cells
    expect(rows.find((r) => r[0] === "Set 1 total")).toBeTruthy();
    expect(rows.find((r) => r[0] === "All sets")).toBeTruthy();
    // tables 2 to 4 exist
    for (const h of ["2. Current transformers (primary rating; incomer, bus coupler and outgoing feeders)", "3. Transformers, incomer ACBs and bus coupler ACBs", "4. Relays, MFMs, starters, VFDs and Ethernet switches (no total: different items)"]) expect(find(h)).toBeGreaterThan(t1);
  });

  it("panel schedule per section and the file opens with the expected sheets", async () => {
    const m = model();
    const wb = buildEquipmentWorkbook(m);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Panel schedule", "Equipment schedule", "BOQ", "BOQ matrix", "Design assumptions", "Notes"]);
    const p = wb.getWorksheet("Panel schedule")!;
    let outgoing = 0; for (let r = 5; r < 5 + m.sets.flatMap((s) => s.sections).length; r++) outgoing += Number(val(p.getRow(r).getCell(3)));
    expect(outgoing).toBeGreaterThanOrEqual(5);
    const buf = await equipmentWorkbookBuffer(m, undefined, { sourceName: "t.xlsx" });
    const back = new ExcelJS.Workbook(); await back.xlsx.load(buf);
    expect(back.getWorksheet("BOQ")).toBeTruthy();
  });
});

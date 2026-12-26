import readExcelFile from "read-excel-file/universal";
import { describe, expect, it } from "vitest";
import { copyEcr, equipmentOf, newEcr, putPanel, readEquipment, restoreEquip, sanitizeProject, setEquip, snapEquip, summarizeEcr, takePanel, unmatched, type Ecr, type LayoutItem } from "..";
import { equipmentWorkbookBuffer } from "../equipment-data-workbook";

const list = (n: number) => ({ fileName: "PMCC.xlsx", sheet: [["Description", "W/S", "Type", "Amps", "kW", "Voltage"], ...Array.from({ length: n }, (_, i) => [`Pump ${i}`, "W", "DOL", "", 90, 433])] });
const L = (kind: LayoutItem["kind"], tag: string, type: string): LayoutItem => ({ kind, tag, type, service: `${tag} service`, feeds: kind === "transformers" ? "PMCC-01" : "", w: 4000, d: 3000, h: 3500 });
const ecr = (): Ecr => ({ ...newEcr("ECR-01"), pmccs: [{ id: "p1", tag: "PMCC-01", list: list(12), sizing: null }], imccs: [{ id: "i1", tag: "IMCC list-01", list: list(4) }], equip: {},
  shared: { department: "", layout: true, trafos: [], items: [L("transformers", "TR-01", "PMCC / PCC transformer"), L("transformers", "TR-05", "6.6 kV transformer"), L("panels", "PMCC-01", "PMCC"), L("panels", "IMCC-07", "IMCC"), L("panels", "33KV-01", "33 kV Switchboard")] } });
const items = (e: Ecr) => equipmentOf(e, summarizeEcr(e));

describe("equipment data", () => {
  it("lists what the design and the layout have, and matches nothing by itself", () => {
    const e = ecr(), i = items(e), n = summarizeEcr(e).trafos.length;
    expect(n).toBeGreaterThan(1);
    expect(i.filter((x) => x.kind === "trafo").length).toBe(n + 2); // none of the two layout transformers has a place yet
    expect(i.filter((x) => x.kind === "panel").map((x) => [x.name, x.layout])).toEqual([["PMCC-01", undefined], ["IMCC-01", undefined]]);
    expect(i.filter((x) => x.kind === "other").map((x) => x.name)).toEqual(["33KV-01"]);
    expect(unmatched(e, i).map((x) => x.tag)).toEqual(["PMCC-01", "IMCC-07"]);
    expect(items(setEquip(e, [{ key: "p|p1", id: "layout", value: "PMCC-01" }])).find((x) => x.key === "p|p1")!.layout!.w).toBe(4000);
  });
  it("a tag gives the layout transformer its place and brings its details along", () => {
    let e = setEquip(ecr(), [{ key: "l|TR-01", id: "vector", value: "Dyn11" }, { key: "l|TR-01", id: "cooling", value: "ONAN" }]);
    const t = items(e)[0];
    e = setEquip(e, [{ key: t.key, id: "tag", value: "tr-01" }]);
    expect(e.trafos[t.key.slice(2)]).toEqual({ tag: "tr-01", vector: "Dyn11" }); expect(e.equip).toEqual({ [t.key]: { cooling: "ONAN" } });
    expect(items(e).filter((x) => x.name.toLowerCase() === "tr-01").length).toBe(1);
  });
  it("missing, complete, checked; a later change takes the check away", () => {
    const e = ecr(), k = items(e)[0].key, all = { tag: "T1", plate: "2000 kVA", ratio: "6.6/0.433", vector: "Dyn11", impedance: "6.25", make: "M" };
    let x = setEquip(e, Object.entries(all).map(([id, value]) => ({ key: k, id, value })));
    const it0 = () => items(x).find((i) => i.key === k)!;
    expect(it0().state).toBe("complete"); expect(it0().differs).toEqual({});
    x = setEquip(x, [{ key: k, id: "checked", value: "A. Name" }]); expect(it0().state).toBe("checked");
    x = setEquip(x, [{ key: k, id: "make", value: "M" }]); expect(it0().state).toBe("checked"); // the same value is no change
    x = setEquip(x, [{ key: k, id: "plate", value: "2.5 MVA" }]); expect(it0().state).toBe("complete"); expect(it0().differs.plate).toContain("2,000");
    x = setEquip(x, [{ key: k, id: "vector", value: " " }]); expect(it0().missing).toEqual(["Vector group"]);
  });
  it("undo puts back only the touched items", () => {
    const e = setEquip(ecr(), [{ key: "p|p1", id: "make", value: "A" }]), n = setEquip(e, [{ key: "p|p1", id: "make", value: "B" }, { key: items(e)[0].key, id: "tag", value: "T1" }]);
    const later = setEquip(n, [{ key: "l|33KV-01", id: "make", value: "C" }]); // by someone else
    const u = restoreEquip(later, snapEquip(e, n));
    expect(u.equip).toEqual({ "p|p1": { make: "A" }, "l|33KV-01": { make: "C" } }); expect(u.trafos).toEqual({});
  });
  it("details follow a copied or moved panel and stay when an item goes away", () => {
    const e = setEquip(ecr(), [{ key: "p|p1", id: "make", value: "A" }, { key: "i|i1|1", id: "make", value: "B" }, { key: "t|p1|433|S1-T1", id: "cooling", value: "ONAN" }, { key: "l|33KV-01", id: "make", value: "C" }]);
    const c = copyEcr(e); expect(Object.keys(c.equip!).sort()).toEqual([`i|${c.imccs[0].id}|1`, `p|${c.pmccs[0].id}`, `t|${c.pmccs[0].id}|433|S1-T1`].sort());
    const to = putPanel(e, "p1", newEcr("X"), "p9"); expect(to.equip).toEqual({ "p|p9": { make: "A" }, "t|p9|433|S1-T1": { cooling: "ONAN" } });
    expect(Object.keys(takePanel(e, "p1").equip!).sort()).toEqual(["i|i1|1", "l|33KV-01"]);
    const less = { ...e, imccs: [{ ...e.imccs[0], list: null }], shared: { ...e.shared!, items: [] } };
    expect(items(less).filter((x) => x.gone).map((x) => x.key).sort()).toEqual(["i|i1|1", "l|33KV-01", "t|p1|433|S1-T1"]); // no bus S1-T1 in this small design
  });
  it("storage keeps known fields only", () => {
    const p = sanitizeProject({ id: "x", name: "P", ecrs: [{ id: "e", name: "E", equip: { "p|p1": { make: "A", evil: "x", ip: 5 }, bad: { make: "x" } } }] })!;
    expect(p.ecrs[0].equip).toEqual({ "p|p1": { make: "A" } });
  });
  it("Excel out and back: nothing changed = no edits; changes, cleared cells and foreign rows are found", async () => {
    const e = setEquip(ecr(), [{ key: "p|p1", id: "make", value: "A" }, { key: "l|33KV-01", id: "volt", value: "33 kV" }]), i = items(e);
    const back = async () => (await readExcelFile(await equipmentWorkbookBuffer("P", "E", i))) as unknown as { sheet: string; data: unknown[][] }[];
    const s = await back();
    expect(readEquipment(s, i)).toEqual({ edits: [], cleared: 0, unknown: 0, locked: 0 });
    const panels = s.find((x) => x.sheet === "PMCC and IMCC")!.data, h = panels.findIndex((r) => r.includes("Make")), row = panels[h + 1];
    row[panels[h].indexOf("Make")] = null; row[panels[h].indexOf("Busbar rating (A)")] = 4000; panels.push(panels[h].map(() => "foreign"));
    expect(readEquipment(s, i)).toEqual({ edits: [{ key: "p|p1", id: "busbar", value: "4000" }, { key: "p|p1", id: "make", value: "" }], cleared: 1, unknown: 1, locked: 0 });
    expect(readEquipment([{ sheet: "Sheet1", data: [["x"]] }], i)).toHaveProperty("error");
  });
});

describe("feeder equipment", () => {
  const H = ["Tag", "Description", "W/S", "Type", "Amps", "kW", "Voltage"];
  const plant = (p: unknown[][], i: unknown[][]): Ecr => ({ ...newEcr("ECR-01"), equip: {}, pmccs: [{ id: "p1", tag: "PMCC-01", list: { fileName: "P.xlsx", sheet: [H, ...p] }, sizing: null }], imccs: [{ id: "i1", tag: "IMCC list-01", list: { fileName: "I.xlsx", sheet: [H, ...i] } }] });
  const P = [["CWP-01", "Pump", "W", "DOL", null, 90, 433], ["FAN-01", "Fan", "W", "VFD", null, 160, 433], ["SS-01", "Mill", "S", "DOL", null, 250, 433], ["L-01", "Lighting", "W", "Feeder", 200, null, 433], [null, "No tag", "W", "DOL", null, 55, 433]];
  const I = [["IP-01", "Small pump", "W", "RDOL", null, 11, 433], ["cwp-02", "A", "W", "DOL", null, 5, 433], ["CWP-02 ", "B", "W", "DOL", null, 5, 433], ["SP-1", "Spare", "Spare", "DOL", null, 5, 433]];
  const kinds = (l: ReturnType<typeof items>, k: string) => l.filter((x) => x.kind === k);
  it("lists each equipment once, with the results of the design", () => {
    const e = plant(P, I), l = items(e), s = summarizeEcr(e);
    expect(kinds(l, "motor").map((x) => x.name).sort()).toEqual(["CWP-01", "CWP-02", "FAN-01", "IP-01", "No tag", "SS-01", "cwp-02"]);
    expect(kinds(l, "drive").map((x) => [x.name, x.calc.starter]).sort()).toEqual([["FAN-01", "VFD"], ["SS-01", "Soft starter"]]);
    const main = s.trafos.length + s.feeders.filter((f) => f.id.startsWith("@bc|433")).length;
    // 5 loads of the PMCC, 4 of the IMCC list, 2 outgoings to IMCC-01, its 3 ACBs, and the main ACBs of the PMCC
    expect(kinds(l, "breaker").length).toBe(5 + 4 + 2 + 3 + main);
    expect(kinds(l, "ct").length).toBe(5 + 4 + 2 + main);
    expect(new Set(l.map((x) => x.key)).size).toBe(l.length);
    expect(s.feeders.filter((f) => f.id.startsWith("@out")).map((f) => f.id).sort()).toEqual(["@out|i1|1|1", "@out|i1|1|2"]);
    const pump = s.feeders.find((f) => f.tag === "CWP-01")!; // 90 kW, 415 V, 0.94 x 0.85: 156.7 A; x 1.25 = 195.9 A
    expect(pump.amps).toBeCloseTo(90000 / (Math.sqrt(3) * 415 * 0.94 * 0.85), 6); expect(pump.breakerA).toBeGreaterThanOrEqual(195.9); expect(pump.ct).toBe(`${pump.ctA}/1/1`);
    expect(s.feeders.find((f) => f.tag === "IP-01")!.ct).toBe("TBD");
  });
  it("missing and repeated tags are marked and take no details", () => {
    const l = items(plant(P, I)).filter((x) => x.kind === "breaker" && x.locked);
    expect(l.map((x) => x.name).sort()).toEqual(["CWP-02", "No tag", "cwp-02"]);
    expect(l.every((x) => x.key.startsWith("x|") && x.differs._tag)).toBe(true);
  });
  it("details stay with the tag when the list is replaced or reordered, and are kept when the load goes", () => {
    const key = "m|p1|=cwp-01", e = setEquip(plant(P, I), [{ key, id: "make", value: "M" }]);
    const list = (rows: unknown[][]) => ({ ...e, pmccs: [{ ...e.pmccs[0], list: { fileName: "new.xlsx", sheet: [H, ...rows] } }] });
    expect(items(list([...P].reverse())).find((x) => x.key === key)).toMatchObject({ name: "CWP-01", typed: { make: "M" } });
    expect(items(list(P.slice(1))).find((x) => x.key === key)).toMatchObject({ gone: true, name: "CWP-01", typed: { make: "M" } });
  });
  it("values that do not fit the design are marked", () => {
    const l = items(setEquip(plant(P, I), [["m|p1|=cwp-01", "kw", "110"], ["m|p1|=cwp-01", "amps", "150 A"], ["m|p1|=fan-01", "amps", "400"], ["d|p1|=fan-01", "amps", "100"], ["b|p1|=cwp-01", "rating", "63"], ["c|p1|=cwp-01", "ctratio", "50/1"], ["c|i1|=ip-01", "ctratio", "50/1"]].map(([key, id, value]) => ({ key, id, value }))));
    const d = (k: string) => Object.keys(l.find((x) => x.key === k)!.differs);
    expect(d("m|p1|=cwp-01")).toEqual(["kw"]); expect(d("m|p1|=fan-01")).toEqual(["amps"]); expect(d("d|p1|=fan-01")).toEqual(["amps"]); expect(d("b|p1|=cwp-01")).toEqual(["rating"]);
    expect(d("c|p1|=cwp-01")).toEqual(["ctratio"]); expect(d("c|i1|=ip-01")).toEqual([]); // the design has no CT ratio there
  });
  it("tags change no result, and a copy keeps the details", () => {
    const e = plant(P, I), bare = (r: unknown[][]) => r.map((x) => [null, ...x.slice(1)]), a = summarizeEcr(e), b = summarizeEcr(plant(bare(P), bare(I)));
    expect(b.feeders.map((f) => [f.load, f.place, f.breaker, f.ct, f.amps])).toEqual(a.feeders.map((f) => [f.load, f.place, f.breaker, f.ct, f.amps]));
    expect([b.kva, b.worstPct, b.checks]).toEqual([a.kva, a.worstPct, a.checks]);
    const c = copyEcr(setEquip(e, [{ key: "b|p1|@out|i1|1|2", id: "make", value: "X" }, { key: "b|i1|=ip-01", id: "make", value: "Y" }]));
    const l = items(c); expect(l.filter((x) => x.typed.make).map((x) => [x.name, !!x.gone]).sort()).toEqual([["IMCC-01 Incomer 2", false], ["IP-01", false]]);
  });
  it("Excel: seven sheets come back, rows without a tag take nothing", async () => {
    const i = items(plant(P, I)), s = (await readExcelFile(await equipmentWorkbookBuffer("P", "E", i))) as unknown as { sheet: string; data: unknown[][] }[];
    expect(s.length).toBe(7); expect(readEquipment(s, i)).toEqual({ edits: [], cleared: 0, unknown: 0, locked: 0 });
    const m = s.find((x) => x.sheet === "Motors")!.data, h = m.find((r) => r.includes("Speed (rpm)"))!, put = (name: string, v: unknown) => { m.find((r) => r[h.indexOf("Load")] === name)![h.indexOf("Speed (rpm)")] = v; };
    put("Pump", 1485); put("No tag", 990);
    expect(readEquipment(s, i)).toEqual({ edits: [{ key: "m|p1|=cwp-01", id: "speed", value: "1485" }], cleared: 0, unknown: 0, locked: 1 });
  });
});

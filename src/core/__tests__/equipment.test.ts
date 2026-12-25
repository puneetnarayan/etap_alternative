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
    expect(readEquipment(s, i)).toEqual({ edits: [], cleared: 0, unknown: 0 });
    const panels = s.find((x) => x.sheet === "PMCC and IMCC")!.data, h = panels.findIndex((r) => r.includes("Make")), row = panels[h + 1];
    row[panels[h].indexOf("Make")] = null; row[panels[h].indexOf("Busbar rating (A)")] = 4000; panels.push(panels[h].map(() => "foreign"));
    expect(readEquipment(s, i)).toEqual({ edits: [{ key: "p|p1", id: "busbar", value: "4000" }, { key: "p|p1", id: "make", value: "" }], cleared: 1, unknown: 1 });
    expect(readEquipment([{ sheet: "Sheet1", data: [["x"]] }], i)).toHaveProperty("error");
  });
});

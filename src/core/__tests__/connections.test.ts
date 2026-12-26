import { readFileSync } from "node:fs";
import { readSheet } from "read-excel-file/universal";
import { beforeAll, describe, expect, it } from "vitest";
import { connectionsOf, ifOff, newEcr, otherSupplies, PANEL_OPTIONS, pathTo, suppliedBy, summarizeEcr, supplies, type Connections, type Ecr, type LayoutItem } from "..";
import { buildConnectionsWorkbook } from "../connections-workbook";

/** The sample load lists of the user. Paths below were read from the design by hand: IMCC-01 on S2-T1 / S2-T3, IMCC-02 on S3-T3 / S3-T2. */
const read = async (n: string) => { const f = readFileSync(new URL(`../../../public/${n}`, import.meta.url)); return { fileName: n, sheet: (await readSheet(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer)) as unknown[][] }; };
const P = (tag: string, type: string): LayoutItem => ({ kind: "panels", tag, type, service: "", feeds: "" }), T = (tag: string, feeds: string): LayoutItem => ({ kind: "transformers", tag, type: "transformer", service: "", feeds });
let ecr: Ecr, c: Connections;
const names = (x: Connections, id: string) => [...pathTo(x, id).map((l) => x.nodes.get(l.from)!.name), x.nodes.get(id)!.name];
const load = (x: Connections, t: string) => [...x.nodes.values()].find((n) => n.name.includes(t))!.id;
const S2 = "s|p1|433|S2-T1";
beforeAll(async () => {
  ecr = { ...newEcr("ECR1"), pmccs: [{ id: "p1", tag: "PMCC-01", list: await read("PMCC_sample_load_list.xlsx"), sizing: null }], imccs: [{ id: "i1", tag: "IMCC list-01", list: await read("IMCC_sample_load_list.xlsx") }],
    trafos: { "p1|433|S2-T1": { tag: "TR-01" } }, shared: { department: "", layout: true, trafos: [], items: [T("TR-01", "PMCC-01"), T("TR-02", "PMCC-01"), T("TR-05", "66KV-08"), T("TR-09", "GONE"), P("66KV-08", "6.6 kV Switchboard"), P("33KV-01", "33 kV Switchboard"), P("PMCC-01", "PMCC"), P("IMCC-05", "IMCC")] } };
  c = connectionsOf(ecr, summarizeEcr(ecr));
});

describe("connections of an ECR", () => {
  it("traces a load to its transformer, with the other supplies", () => {
    const id = load(c, "Seal water pump (Tailing)-1");
    expect(names(c, id)).toEqual(["TR-01", "PMCC-01 bus S2-T1", "IMCC-01 Incomer 1", "IMCC-01 bus", "Seal water pump (Tailing)-1"]);
    expect(pathTo(c, id).map((l) => l.by)).toEqual(["Incomer 3200 A EDO ACB LSIG 4P", "1000 A EDO ACB LSIG 4P", "Incomer 1 1000 A EDO ACB", "125 A MCCB"]);
    expect(otherSupplies(c, id).map((o) => [c.nodes.get(o.to)!.name, o.link.off, o.path.map((l) => c.nodes.get(l.from)!.name)])).toEqual([
      ["PMCC-01 bus S2-T1", "Bus coupler S2-BC1", ["Transformer S2-T2", "PMCC-01 bus S2-T2"]],
      ["IMCC-01 bus", "IMCC-01 bus coupler", ["Transformer S2-T3", "PMCC-01 bus S2-T3", "IMCC-01 Incomer 2"]],
    ]);
    expect(suppliedBy(c, id)[0].gap).toMatch(/^Not known/);
  });
  it("every load of the lists is on a bus, or listed with the reason", () => {
    const all = [...c.nodes.values()], loads = all.filter((n) => n.kind === "load"), off = all.filter((n) => n.kind === "off");
    expect(loads).toHaveLength(73); expect(loads.every((n) => names(c, n.id)[0].match(/^T(R|ransformer)/))).toBe(true);
    expect(off.filter((n) => /^690 V: .* 433 V only$/.test(n.gap!))).toHaveLength(2); expect(off.filter((n) => /^No W, S or Spare/.test(n.gap!))).toHaveLength(16); expect(off).toHaveLength(18); // 40 + 51 rows = 73 + 18
  });
  it("a transformer off: the bus has its coupler; a bus off: its own feeders have nothing", () => {
    const t = ifOff(c, "t|p1|433|S2-T1"), of = (r: ReturnType<typeof ifOff>, n: string) => r.lost.find((x) => x.node.name === n)!;
    expect(of(t, "PMCC-01 bus S2-T1").ways).toEqual(["Bus coupler S2-BC1: from PMCC-01 bus S2-T2"]); expect(of(t, "HGMS 1 Feed Pump 1").ways).toEqual(["with PMCC-01 bus S2-T1"]); expect(t).toMatchObject({ working: 13, stay: 0 });
    const b = ifOff(c, S2); expect(of(b, "HGMS 1 Feed Pump 1").ways).toEqual([]); expect(of(b, "Thickener 1 Feed Pump 2").ways).toEqual([]);
    expect(of(b, "IMCC-01 bus")).toMatchObject({ loads: 11, ways: ["IMCC-01 bus coupler: from IMCC-01 Incomer 2, PMCC-01 bus S2-T3"] }); expect(b).toMatchObject({ working: 13, stay: 2 }); expect(b.spare.map((n) => n.name)).toEqual(["PMCC-01 bus S2-T2"]);
    expect(ifOff(c, "s|p1|433|S2-T3").spare.map((n) => n.name)).toEqual(["PMCC-01 bus S2-T2", "IMCC-01 bus"]);
    const all = ifOff(c, "p|p1"); expect(all.lost.every((x) => !x.ways.length)).toBe(true); expect(all.spare).toEqual([]); expect(all.working).toBe([...c.nodes.values()].filter((n) => n.kind === "load" && n.duty === "Working").length);
    expect(ifOff(c, load(c, "Seal water pump (Tailing)-1"))).toMatchObject({ working: 1, stay: 1, spare: [] });
  });
  it("lists what a bus and a PMCC supply", () => {
    const d = supplies(c, S2).filter((r) => r.level === 0).map((r) => [r.node.name, r.link.normal]);
    expect(d).toHaveLength(4); expect(d).toEqual(expect.arrayContaining([["PMCC-01 bus S2-T2", false], ["IMCC-01 Incomer 1", true], ["HGMS 1 Feed Pump 1", true], ["Thickener 1 Feed Pump 2", true]]));
    expect(supplies(c, "p|p1").filter((r) => r.level === 0)).toHaveLength(9);
  });
  it("the layout app: known feeds are used, missing ones stay gaps, own panels are not doubled", () => {
    expect(names(c, "l|66KV-08")).toEqual(["TR-05", "66KV-08"]); expect(c.nodes.get("l|33KV-01")!.gap).toMatch(/^Not known/); expect(c.nodes.get("l|66KV-08")!.gap).toBeUndefined();
    expect(c.nodes.has("l|PMCC-01")).toBe(false); expect(c.nodes.has("l|TR-01")).toBe(false); expect(c.nodes.has("l|IMCC-05")).toBe(true);
    expect(c.nodes.get("l|TR-02")!.note).toMatch(/PMCC-01, but not which bus/); expect(c.nodes.get("l|TR-09")!.note).toMatch(/GONE, which is not in this ECR/); expect(c.nodes.get("t|p1|433|S1-T1")!.note).toMatch(/has TR-02 for PMCC-01/);
  });
  it("switch OFF, no PMCC, no lists: gaps with the reason, no crash", () => {
    const x = connectionsOf({ ...ecr, auto: false }, summarizeEcr({ ...ecr, auto: false })); expect(x.nodes.get("n|i1|1|1")!.gap).toMatch(/Automatic PMCC feeders is OFF/); expect(names(x, "u|i1|1")).toEqual(["IMCC-01 Incomer 1", "IMCC-01 bus"]);
    const e = { ...newEcr("E"), pmccs: [{ id: "q", tag: "PMCC-01", list: null, sizing: null }] }; expect(connectionsOf(e, summarizeEcr(e)).nodes.get("p|q")!.gap).toMatch(/no load list/); expect(suppliedBy(connectionsOf(e, summarizeEcr(e)), "p|q")).toHaveLength(1);
    expect(connectionsOf(newEcr("E"), summarizeEcr(newEcr("E"))).nodes.size).toBe(0);
  });
  it("both voltage levels: buses of the same name stay apart", () => {
    const e: Ecr = { ...ecr, pmccs: [{ ...ecr.pmccs[0], sizing: { voltages: [433, 690], opts: PANEL_OPTIONS } }] }, r = summarizeEcr(e), x = connectionsOf(e, r), high = [...x.nodes.values()].filter((n) => n.kind === "bus" && n.sub === "690 V");
    expect(high.length).toBeGreaterThan(0); expect([...x.nodes.values()].filter((n) => n.kind === "bus")).toHaveLength(9 + high.length); expect([...x.nodes.values()].some((n) => n.kind === "off" && /690/.test(n.gap!))).toBe(false);
    const on690 = high.flatMap((b) => supplies(x, b.id).filter((d) => d.link.normal && d.node.kind === "load")); expect(on690).toHaveLength(2);
    expect(pathTo(x, "u|i1|1")[1].from).toBe(S2);
  });
  it("Excel: the item and all connections", () => {
    const wb = buildConnectionsWorkbook("BHQ", "ECR1", c, S2); expect(wb.worksheets.map((w) => w.name)).toEqual(["Supplied by", "Supplies", "If switched off", "All connections"]);
    expect(wb.getWorksheet("Supplied by")!.getCell("A6").value).toBe("TR-01"); expect(wb.getWorksheet("All connections")!.rowCount).toBeGreaterThan(73 + 18);
  });
});

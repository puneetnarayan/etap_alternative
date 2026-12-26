import { describe, expect, it } from "vitest";
import { addField, copyShow, DEFAULT_MCC_ASSUMPTIONS, drawNotes, drawSet, EMPTY_LIBRARY, mergeLibrary, newEcr, newProject, parseLoadSheet, buildSld, PANEL_OPTIONS, sizeTransformers, designEcr, renderImccSvg, reportTables, sanitizeLibrary, setShow, shownFields, showGroups, showTypes, summarizeEcr, type Ecr, type EquipLibrary, type LayoutItem } from "..";
import { buildEcrWorkbook } from "../ecr-workbook";

const list = (tags: string[]) => ({ fileName: "L.xlsx", sheet: [["Tag", "Description", "W/S", "Type", "Amps", "kW", "Voltage"], ...tags.map((t, i) => [t, `Pump ${i}`, "W", i === 1 ? "VFD" : "DOL", "", 30, 433])] });
const L = (tag: string, type: string): LayoutItem => ({ kind: "panels", tag, type, service: "S", feeds: "", w: 800, d: 1500, h: 2200 });
const ecr = (): Ecr => ({ ...newEcr("ECR-01"), pmccs: [{ id: "p1", tag: "PMCC-01", list: list(["A-1", "A-2", "A-3", "", "D-1", "D-1"]), sizing: null }], imccs: [{ id: "i1", tag: "L", list: list(["B-1", "B-2"]) }],
  shared: { department: "", layout: true, trafos: [], items: [L("IN-1", "6.6 kV Incomer"), L("SW-1", "6.6 kV Switchboard"), L("BC-1", "6.6 kV Bus Coupler"), L("H-1", "33 kV Switchboard"), L("V-1", "LV VFD 1500"), L("PMCC-01", "PMCC")] },
  equip: { "b|p1|=a-1": { make: "Maker <1>", rating: "63" }, "m|p1|=a-1": { amps: "55" }, "m|i1|=b-1": { make: "MM" }, "p|p1": { busbar: "4000" }, "i|i1|1": { busbar: "630" }, "b|p1|=d-1": { make: "Twice" }, "l|SW-1": { volt: "7.2 kV" }, "l|IN-1": { amp: "1250" } } });
const T = { pmcc: { key: "pmcc", title: "PMCC" }, imcc: { key: "imcc", title: "IMCC" }, hv: { key: "o:6.6 kv switchboard", title: "6.6 kV Switchboard" } };
const on = (): EquipLibrary => { let l = setShow(EMPTY_LIBRARY, T.pmcc, "sld", ["breaker.make", "motor.amps", "panel.busbar"], true); l = setShow(l, T.imcc, "sld", ["motor.make", "panel.busbar"], true); return l; };
const model = (e: Ecr) => { const r = parseLoadSheet(e.pmccs[0].list!.sheet as never).rows; return buildSld(sizeTransformers(r, 433, PANEL_OPTIONS), r, PANEL_OPTIONS)!; };

describe("fields on the SLD and in the report", () => {
  it("incomers and bus couplers belong to their switchboard", () => {
    expect(showTypes([newProject("P", [ecr()])], EMPTY_LIBRARY).map((t) => t.title)).toEqual(["PMCC", "IMCC", "6.6 kV Switchboard", "33 kV Switchboard", "LV VFD 1500", "Transformers"]);
    expect(showTypes([newProject("P", [{ ...ecr(), shared: { department: "", layout: true, trafos: [], items: [L("I", "11 kV Incomer")] } }])], EMPTY_LIBRARY)[2]).toEqual({ key: "o:11 kv switchboard", title: "11 kV Switchboard", sld: false });
    const t = reportTables(setShow(EMPTY_LIBRARY, T.hv, "xls", ["other.volt", "other.amp"], true), ecr(), summarizeEcr(ecr()));
    expect(t.map((x) => x.sheet)).toEqual(["6.6 kV Switchboard"]);
    expect(t[0].rows.map((r) => [r[0], r[1], r[6], r[7]])).toEqual([["IN-1", "Incomer", undefined, "1250"], ["SW-1", "Cubicle", "7.2 kV", undefined], ["BC-1", "Bus Coupler", undefined, undefined]]);
  });
  it("the choice: per type, stored, copied, merged; old and removed fields drop out", () => {
    const l = on(); expect(shownFields(l, "pmcc", "sld").map((f) => f.id)).toEqual(["panel.busbar", "breaker.make", "motor.amps"]); expect(shownFields(l, "pmcc", "xls")).toEqual([]);
    expect(setShow(l, T.pmcc, "sld", ["breaker.make"], true)).toBe(l); expect(sanitizeLibrary(JSON.parse(JSON.stringify(l)))).toEqual(l);
    expect(sanitizeLibrary({ show: { pmcc: { sld: ["breaker.nope", "other.volt", 5], xls: ["breaker.make"] }, "o:x": { title: "X", sld: ["other.volt"], xls: [] }, bad: { sld: ["breaker.make"] } } }).show).toEqual({ pmcc: { title: "pmcc", sld: [], xls: ["breaker.make"] } });
    const own = setShow(addField(EMPTY_LIBRARY, { id: "x_a", kind: "other", title: "Shade" }), T.hv, "xls", ["other.x_a"], true); expect(shownFields(own, T.hv.key, "xls")[0].field.title).toBe("Shade"); expect(shownFields({ ...own, fields: [] }, T.hv.key, "xls")).toEqual([]);
    expect(copyShow(own, T.hv.key, [{ key: "o:mv vfd", title: "MV VFD" }]).show!["o:mv vfd"].xls).toEqual(["other.x_a"]);
    expect(mergeLibrary(setShow(EMPTY_LIBRARY, T.pmcc, "xls", ["panel.ip"], true), l).show).toEqual({ pmcc: { title: "PMCC", sld: [], xls: ["panel.ip"] }, imcc: l.show!.imcc });
    expect(showGroups(l, "trafo")[0].fields.map((f) => f.field.id)).not.toContain("vector");
  });
  it("texts on both styles; nothing chosen leaves the drawing as it was", () => {
    const e = ecr(), s = summarizeEcr(e), m = model(e), n = drawNotes(on(), e, s, "pmcc", "p1")!;
    expect(n).toEqual({ panel: ["PMCC-01: Busbar rating: 4000 A"], "=a-1": ["CB make: Maker <1>", "Motor nameplate current: 55 A"] }); // D-1 is there twice: no details
    expect(drawNotes(EMPTY_LIBRARY, e, s, "pmcc", "p1")).toBeUndefined();
    for (const style of ["iec", "ansi"] as const) {
      const a = drawSet(m, m.sets[0], { style }), b = drawSet({ ...m, equipNotes: n }, m.sets[0], { style });
      expect(b.svg).toContain("Busbar rating: 4000 A"); expect(b.svg).toContain("&lt;1&gt;"); expect(b.svg).toContain("55 A"); expect(b.height).toBeGreaterThan(a.height); expect(b.width).toBe(a.width);
      expect(drawSet({ ...m, equipNotes: undefined }, m.sets[0], { style })).toEqual(a); expect(a.svg).not.toContain("translate(0 ");
    }
    const set = designEcr(e.imccs, DEFAULT_MCC_ASSUMPTIONS)[0].set!, i = renderImccSvg(set.imccs[0], { voltageV: 415, notes: drawNotes(on(), e, s, "imcc", "i1") });
    expect(i.svg).toContain("Motor make: MM"); expect(i.svg).toContain("Busbar rating: 630 A"); expect(renderImccSvg(set.imccs[0], { voltageV: 415 }).svg).not.toContain("MM");
  });
  it("the report: more columns and feeder tables only for what is chosen", () => {
    const e = ecr(), s = summarizeEcr(e), names = (l?: EquipLibrary) => buildEcrWorkbook("P", e, s, l).worksheets.map((w) => w.name);
    expect(names()).toEqual(["PMCC", "IMCC", "Transformers", "Checks"]);
    const l = setShow(EMPTY_LIBRARY, T.pmcc, "xls", ["panel.busbar", "breaker.make", "drive.model"], true), wb = buildEcrWorkbook("P", e, s, l); expect(names(l)).toEqual(["PMCC", "IMCC", "Transformers", "PMCC feeders", "Checks"]);
    const p = wb.getWorksheet("PMCC")!, h = (p.getRow(4).values as string[]).indexOf("Busbar rating (A)"); expect(p.getCell(5, h).value).toBe("4000");
    const t = reportTables(l, e, s)[0], a1 = t.rows.find((r) => r[1] === "A-1")!; expect(a1.slice(-2)).toEqual(["Maker <1>", "–"]); expect(t.rows.some((r) => /Incomer/.test(String(r[2])))).toBe(true); expect(t.rows.filter((r) => r[1] === "D-1").every((r) => r.at(-2) === undefined)).toBe(true);
  });
  it("few feeders: the texts of an IMCC drawing have their place", () => {
    const set = designEcr([{ id: "i1", tag: "L", list: list(["B-1", "B-2"]) }], DEFAULT_MCC_ASSUMPTIONS)[0].set!, { svg, width } = renderImccSvg(set.imccs[0], { voltageV: 433 });
    const at = (t: string) => { const m = new RegExp(`<text x="([\\d.]+)"[^>]*>(${t}[^<]*)<`).exec(svg)!; return { x: Number(m[1]), n: m[2].length }; };
    const w = at("Working"), c = at("Normally OFF"); expect(w.x + w.n * 5.5).toBeLessThan(c.x - 35);
    for (const m of svg.matchAll(/<text x="24"[^>]*>([^<]*)</g)) expect(24 + m[1].length * 4.9).toBeLessThanOrEqual(width + 20);
  });
});

import { describe, expect, it } from "vitest";
import {
  copyEcr, designEcr, ecrFeeders, feedKey, needsSaving, newEcr, newImcc, newPmcc, newProject, nextTag, parseProjectFile, projectFile, putPanel, sanitizeSizing, summarizeEcr, takePanel, trafoKey,
  DEFAULT_MCC_ASSUMPTIONS, PANEL_OPTIONS, type Ecr,
} from "..";
import { buildEcrWorkbook } from "../ecr-workbook";

const H = ["Description", "W/S", "Type", "Amps rating (A)", "kW rating (kW)", "Voltage level (V)", "Duty/standby group"];
const list = (n: number, kw: number, name = "x.xlsx") => ({ fileName: name, sheet: [H, ...Array.from({ length: n }, (_, i) => [`Pump ${i + 1}`, "W", "DOL", "", kw, 433, ""])] as unknown[][] });
/** Two PMCCs and two IMCC lists (2 IMCCs and 1 IMCC). */
function plant(): Ecr {
  const e = newEcr("ECR-01");
  e.pmccs.push(newPmcc(e, list(20, 110))); e.pmccs.push(newPmcc(e, list(12, 90)));
  e.imccs.push(newImcc(e, list(40, 15))); e.imccs.push(newImcc(e, list(5, 15)));
  return e;
}

describe("ECR with several PMCCs and IMCC lists", () => {
  it("numbers the IMCCs through all lists, and one list alone as before", () => {
    const e = plant(), d = designEcr(e.imccs, DEFAULT_MCC_ASSUMPTIONS), tags = d.flatMap((x) => x.set!.imccs.map((i) => i.tag));
    expect(d[0].set!.imccs.length).toBeGreaterThan(1);
    expect(tags).toEqual(tags.map((_, i) => `IMCC-0${i + 1}`));
    expect(d[1].set!.imccs[0].index).toBe(1); // its own ACB rating stays with the list
  });
  it("without a choice every incomer comes from the first PMCC; a choice moves only that incomer", () => {
    const e = plant(), base = summarizeEcr(e), n = base.imccs.length;
    expect(base.pmccs.map((p) => p.outgoings)).toEqual([2 * n, 0]);
    expect(base.checks).toEqual([]);
    const [p1, p2] = e.pmccs, i1 = e.imccs[0].id;
    e.feeds[feedKey(i1, 1)] = [undefined, p2.id];
    const s = summarizeEcr(e), kva = designEcr(e.imccs, DEFAULT_MCC_ASSUMPTIONS)[0].set!.imccs[0].bus.workingKva;
    expect(s.pmccs.map((p) => p.outgoings)).toEqual([2 * n - 1, 1]);
    expect(s.imccs[0].feeds.map((f) => f.pmcc)).toEqual([p1.id, p2.id]);
    expect(s.imccs[0].feeds.every((f) => f.bus)).toBe(true);
    expect(s.pmccs[1].kva).toBeCloseTo(base.pmccs[1].kva, 6); // Incomer 2 is standby: not counted there ...
    expect(s.pmccs[1].alternateKva).toBeCloseTo(kva, 6); // ... but said
    expect(s.pmccs[0].kva).toBeCloseTo(base.pmccs[0].kva, 6);
    e.feeds[feedKey(i1, 1)] = [p2.id, p2.id];
    const t = summarizeEcr(e);
    expect(t.pmccs[1].kva).toBeGreaterThan(base.pmccs[1].kva);
    expect(t.pmccs[0].kva).toBeLessThan(base.pmccs[0].kva);
  });
  it("switch OFF, no PMCC, unreadable list: nothing is hidden", () => {
    const e = plant();
    expect(summarizeEcr({ ...e, auto: false }).pmccs[0].outgoings).toBe(0);
    expect(summarizeEcr({ ...e, auto: false }).checks[0]).toMatch(/OFF/);
    expect(summarizeEcr({ ...e, pmccs: [] }).imccs[0].feeds[0].missing).toMatch(/no PMCC/);
    e.pmccs[1].list = { fileName: "bad.xlsx", sheet: [["Description", "kW"], ["a", 1]] };
    const s = summarizeEcr(e);
    expect(s.pmccs[1].error).toMatch(/Missing/); expect(s.status).toBe("check");
    expect(summarizeEcr(newEcr("x")).status).toBe("empty");
  });
  it("transformers follow the sizing; typed details of one that is gone are kept and pointed out", () => {
    const e = plant(), s = summarizeEcr(e);
    expect(s.trafos.length).toBe(s.pmccs.reduce((n, p) => n + p.transformers, 0));
    e.trafos[s.trafos[0].key] = { tag: "TR-01" };
    e.trafos[trafoKey(e.pmccs[0].id, 433, "S9-T3")] = { tag: "TR-99" };
    const t = summarizeEcr(e);
    expect(t.trafos.filter((x) => x.ratingKva === undefined).map((x) => x.bus)).toEqual(["S9-T3"]);
    expect(t.checks.join()).toMatch(/S9-T3/);
  });
  it("copy, move and delete keep feeds and transformer details with their panel", () => {
    const e = plant(), [p1, p2] = e.pmccs, i1 = e.imccs[0].id;
    e.feeds[feedKey(i1, 1)] = [p2.id, p1.id]; e.trafos[trafoKey(p2.id, 433, "T1")] = { tag: "TR-01" };
    const c = copyEcr(e);
    expect(new Set([...e.pmccs, ...e.imccs, ...c.pmccs, ...c.imccs].map((x) => x.id)).size).toBe(8);
    expect(c.feeds[feedKey(c.imccs[0].id, 1)]).toEqual([c.pmccs[1].id, c.pmccs[0].id]);
    expect(c.trafos[trafoKey(c.pmccs[1].id, 433, "T1")].tag).toBe("TR-01");
    expect(summarizeEcr(c).pmccs.map((p) => p.kva)).toEqual(summarizeEcr(e).pmccs.map((p) => p.kva));
    c.pmccs[0].list!.sheet[1][0] = "changed"; expect(e.pmccs[0].list!.sheet[1][0]).toBe("Pump 1");
    const to = putPanel(e, p2.id, newEcr("ECR-02")), left = takePanel(e, p2.id);
    expect(to.trafos[trafoKey(to.pmccs[0].id, 433, "T1")].tag).toBe("TR-01"); expect(to.pmccs[0].tag).toBe("PMCC-02");
    expect(left.trafos).toEqual({});
    expect(ecrFeeders(left, designEcr(left.imccs, DEFAULT_MCC_ASSUMPTIONS)).every((f) => f.pmcc === p1.id)).toBe(true);
    expect(putPanel(e, p1.id, e).pmccs[2].tag).toBe("PMCC-03");
    expect(putPanel(e, p1.id, e, "p-x")).toEqual(putPanel(e, p1.id, e, "p-x")); // applied twice: the same
  });
});

describe("project file", () => {
  it("comes back the same and gives the same results", () => {
    const e = plant(); e.pmccs[0].sizing = { opts: { ...PANEL_OPTIONS, ratingsKva: [2500], calculationVoltageV: { 433: 420 } }, voltages: [433] }; e.imccs[0].own = { 1: 630 }; e.imccs[0].acb = 0.7; e.feeds[feedKey(e.imccs[0].id, 1)] = [undefined, e.pmccs[1].id]; e.trafos["a|433|T1"] = { tag: "TR-01" };
    const p = newProject("Plant A", [e]), r = parseProjectFile(projectFile([p], { x: 1 }));
    if ("error" in r) throw new Error(r.error);
    expect(r.projects).toEqual(JSON.parse(JSON.stringify([p])).map((x: { ecrs: { feeds: unknown }[] }) => ({ ...x, ecrs: x.ecrs.map((y) => ({ ...y, feeds: { [feedKey(e.imccs[0].id, 1)]: [undefined, e.pmccs[1].id] } })) })));
    expect(summarizeEcr(r.projects[0].ecrs[0]).kva).toBe(summarizeEcr(e).kva);
  });
  it("refuses other files, and damaged values fall back without breaking", () => {
    for (const t of ["", "[]", "{}", '{"format":"open-power-design-projects","version":2}', '{"format":"open-power-design-projects","version":1,"projects":[{}]}']) expect(parseProjectFile(t)).toHaveProperty("error");
    const r = parseProjectFile(JSON.stringify({ format: "open-power-design-projects", version: 1, projects: [{ name: "P", id: "<b>", ecrs: [{ pmccs: [{ list: { sheet: [H, "no", [{ a: 1 }, 5]] }, sizing: { opts: { efficiency: 9, ratingsKva: [1], mccFeeders: [{ amps: -1 }] } } }, null], imccs: [{ acb: 7, inc: 5, own: { 1: 3 } }], feeds: { a: 5 }, trafos: { b: { tag: 4 } } }] }] }));
    if ("error" in r) throw new Error(r.error);
    const e = r.projects[0].ecrs[0];
    expect(r.projects[0].id).not.toBe("<b>"); expect(e.pmccs).toHaveLength(2); expect(e.pmccs[0].sizing!.opts).toMatchObject({ efficiency: 0.95, ratingsKva: [2000], mccFeeders: [] });
    expect(e.imccs[0]).not.toHaveProperty("acb"); expect(() => summarizeEcr(e)).not.toThrow();
    expect(sanitizeSizing(null)).toBeNull();
  });
  it("names and the reminder to save", () => {
    expect(nextTag("PMCC", ["pmcc-01", "PMCC-03"])).toBe("PMCC-02");
    const p = newProject("a", [newEcr("e")]);
    expect(needsSaving(p)).toBe(true); expect(needsSaving({ ...p, savedAt: "2999" })).toBe(false); expect(needsSaving({ ...p, practice: true })).toBe(false);
  });
  it("Excel overview has a row per panel, IMCC and transformer", () => {
    const e = plant(), s = summarizeEcr(e), wb = buildEcrWorkbook("Plant A", e, s);
    expect(wb.getWorksheet("PMCC")!.getCell("A5").value).toBe("PMCC-01");
    expect(wb.getWorksheet("IMCC")!.rowCount).toBe(4 + s.imccs.length); expect(wb.getWorksheet("Transformers")!.rowCount).toBe(4 + s.trafos.length);
  });
});

import { describe, expect, it } from "vitest";
import { compareLists, designImccs, parseImccLoadList, renderImccSvg } from "..";

const HEAD = ["Tag", "Description", "Type", "kW rating (kW)", "Amps rating (A)", "Voltage level (V)", "W/S", "Area"];
const row = (tag: string | null, d: string, kw: number | null, more: unknown[] = []) => [tag, d, "DOL", kw, null, 433, "W", null, ...more];
const old = [HEAD, row("P-01", "Feed pump", 90), row(null, "ID fan", 250), row(null, "ID fan", 250), row(null, "Mill", 75), row("C-01", "Crusher", 45)];
const cmp = (file: unknown[][]) => compareLists(old, file, "pmcc").changes!;

describe("an edited Excel file compared with the list", () => {
  it("nothing changed: nothing marked", () => {
    const c = cmp(old.map((r) => [...r]));
    expect([c.cells.size, c.added.size, c.removed.length, c.addedColumns.length, c.removedColumns.length]).toEqual([0, 0, 0, 0, 0]);
  });
  it("marks the changed cells with the value before", () => {
    const f = old.map((r) => [...r]); f[1][3] = 110; f[4][7] = "Boiler";
    const c = cmp(f);
    expect([...c.cells]).toEqual([[2, { kw: "90" }], [5, { "c:7": "" }]]);
    expect(c.added.size).toBe(0);
  });
  it("inserted, removed and moved rows do not make the other rows look changed", () => {
    const f = [HEAD, old[5], old[1], row("N-01", "New pump", 30), old[2], old[4]];
    const c = cmp(f);
    expect([...c.added]).toEqual([4]);
    expect(c.removed).toEqual(["ID fan"]);
    expect(c.cells.size).toBe(0);
  });
  it("a renamed row is a change, not one row less and one more; a changed tag too", () => {
    const f = old.map((r) => [...r]); f[4][1] = "Coal mill"; f[5][0] = "C-02";
    const c = cmp(f);
    expect(Object.fromEntries(c.cells)).toEqual({ 5: { description: "Mill" }, 6: { tag: "C-01" } });
    expect([c.added.size, c.removed.length]).toEqual([0, 0]);
  });
  it("other column order, a new and a missing own column", () => {
    const f = old.map((r, i) => [r[1], r[0], ...r.slice(2, 7), i ? (i === 2 ? "x" : null) : "Remark"]);
    const c = cmp(f);
    expect([c.addedColumns, c.removedColumns]).toEqual([["Remark"], ["Area"]]);
    expect([...c.cells]).toEqual([[3, { "c:7": "" }]]);
  });
  it("reads the words of the dropdowns; refuses a file that is not a load list", () => {
    const f = old.map((r) => [...r]); f[1][2] = "Motor"; f[2][6] = "standby";
    const c = cmp(f);
    expect(c.sheet[1][2]).toBe("DOL");
    expect([...c.cells]).toEqual([[3, { status: "W" }]]);
    const small = old.map((r, i) => (i ? r.map((v) => (v === "W" ? "w" : v)) : r));
    expect(compareLists(small, old, "pmcc").changes!.cells.size).toBe(0);
    expect(compareLists(old, [["Something"], ["else"]], "pmcc").problem).toBeTruthy();
  });
  it("2,000 rows are compared quickly", () => {
    const big = [HEAD, ...Array.from({ length: 2000 }, (_, i) => row(null, `Motor ${i % 40}`, 11))], f = big.map((r) => [...r]); f[1500][3] = 15;
    const t = Date.now(), c = compareLists(big, f, "pmcc").changes!;
    expect(c.cells.get(1501)).toEqual({ kw: "11" });
    expect(Date.now() - t).toBeLessThan(1500);
  });
});

describe("the IMCC single-line diagram", () => {
  const sheet = [["Description", "W/S", "Type", "Amps rating (A)", "kW rating (kW)", "Voltage level (V)"], ["Pump <A>", "W", "DOL", null, 30, 433], ["Pump B", "S", "DOL", null, 30, 433], ["Gate", "W", "RDOL", null, 3.7, 433], ["Fan", "W", "VFD", null, 45, 433], ["Lighting", "W", "Feeder", 63, null, 433], ["Spare 1", "Spare", "DOL", null, 11, 433]];
  const set = designImccs(parseImccLoadList(sheet).loads);
  const { svg } = renderImccSvg(set.imccs[0], { voltageV: 433 });
  const xOf = (t: string) => Number(new RegExp(`<text x="([\\d.]+)"[^>]*>${t}<`).exec(svg)![1]);
  it("draws every feeder of the list, standby and spare ones too", () => {
    expect([...svg.matchAll(/data-row="(\d+)"/g)].map((m) => Number(m[1]))).toEqual([2, 3, 4, 5, 6, 7]);
    for (const t of ["STANDBY", "SPARE", "KM1/2", "F06"]) expect(svg).toContain(`>${t}<`);
    expect(svg).toContain("&lt;A&gt;");
  });
  it("Incomer 1 left, then the feeders, the coupler, and Incomer 2 at the far right; the normal states", () => {
    expect(xOf("Incomer 1")).toBeLessThan(xOf("F01"));
    expect(xOf("F06")).toBeLessThan(xOf("Bus coupler"));
    expect(xOf("Bus coupler")).toBeLessThan(xOf("Incomer 2"));
    expect(svg.match(/>Normally ON</g)).toHaveLength(2);
    expect(svg.match(/>Normally OFF</g)).toHaveLength(1);
  });
});

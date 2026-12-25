import { describe, expect, it } from "vitest";
import {
  addLoad, buildSld, DEFAULT_OPTIONS, drawSet, editLoad, EMPTY_LOAD, loadProblem, loadRow, parseLoadSheet, removeLoad, sameTag, sizeTransformers, type Sheet,
} from "../index";
import { loadListWorkbookBuffer } from "../load-list-workbook";
import { readSheet } from "read-excel-file/universal";

const sheet = (): Sheet => [
  ["My project"].slice(1), // a blank first line
  ["Description", "Type", "Amps rating", "kW rating", "Voltage level", "Area"],
  ["Pump A", "DOL", null, 90, "433 V", "Mill"],
  ["Fan", "VFD", null, 132, 433, "Mill"],
  ["Board", "Feeder", 250, null, 433, "Office"],
];
const feeders = (s: Sheet) => { const rows = parseLoadSheet(s).rows, o = { ...DEFAULT_OPTIONS, ratingsKva: [2000] }; return buildSld(sizeTransformers(rows, 433, o), rows, o)!; };
const find = (s: Sheet, row: number) => feeders(s).sets.flatMap((x) => x.sections.flatMap((y) => y.feeders)).find((f) => f.rowNumber === row);

describe("changing the load list from the SLD", () => {
  it("writes only the changed cell and leaves the original sheet alone", () => {
    const a = sheet(), r = editLoad(a, 3, { kw: 160 });
    expect(r.sheet![2]).toEqual(["Pump A", "DOL", null, 160, "433 V", "Mill"]);
    expect(a).toEqual(sheet());
    expect(r.sheet!.filter((_, i) => i !== 2)).toEqual(a.filter((_, i) => i !== 2));
  });
  it("changes current, breaker and kVA of the feeder on the SLD", () => {
    const a = sheet(), b = editLoad(a, 3, { kw: 160 }).sheet!;
    const x = find(a, 3)!, y = find(b, 3)!;
    expect(y.currentA / x.currentA).toBeCloseTo(160 / 90, 6); expect(y.kva / x.kva).toBeCloseTo(160 / 90, 6);
    expect(y.breaker.ratingA!).toBeGreaterThan(x.breaker.ratingA!);
  });
  it("adds a column that the uploaded list does not have, and none for an empty value", () => {
    const b = editLoad(sheet(), 4, { tag: "FN-01", group: "" }).sheet!;
    expect(b[1]).toEqual(["Description", "Type", "Amps rating", "kW rating", "Voltage level", "Area", "Tag"]);
    expect(loadRow(b, 4)).toMatchObject({ tag: "FN-01", kw: 132, description: "Fan" }); expect(loadRow(b, 3)!.tag).toBeUndefined();
  });
  it("reads back every value it writes", () => {
    const v = { tag: "P-9", description: "Pump B", type: "DOL", starter: "Star-delta", kw: 55, amps: 98, voltageV: 433, status: "S" as const, group: "P" };
    const r = addLoad(sheet(), v);
    expect(r.rowNumber).toBe(6);
    expect(loadRow(r.sheet!, 6)).toMatchObject({ ...v, rowNumber: 6 });
    expect(find(r.sheet!, 6)).toMatchObject({ standby: true, starter: "Star-delta", tag: "P-9" });
  });
  it("removes one row only", () => {
    const b = removeLoad(sheet(), 4);
    expect(parseLoadSheet(b).rows.map((r) => r.description)).toEqual(["Pump A", "Board"]);
  });
  it("refuses values that cannot be calculated, with the reason", () => {
    expect(editLoad(sheet(), 3, { kw: undefined }).error).toMatch(/kW or the current/);
    expect(editLoad(sheet(), 3, { kw: -5 }).error).toMatch(/above 0/);
    expect(editLoad(sheet(), 3, { description: " " }).error).toMatch(/description/);
    expect(editLoad(sheet(), 3, { type: "Feeder" }).error).toMatch(/current/);
    expect(editLoad(sheet(), 99, { kw: 5 }).error).toMatch(/no longer/);
    expect(loadProblem(EMPTY_LOAD)).toBeDefined();
  });
  it("lets an incomplete row of the uploaded list be corrected step by step", () => {
    const a = sheet(); a[2][3] = null;
    expect(editLoad(a, 3, { tag: "P-1" }).error).toBeUndefined();
    expect(editLoad(a, 3, { kw: 45 }).error).toBeUndefined();
  });
  it("returns the same sheet when nothing changes, and counts repeated tags", () => {
    const a = sheet(); expect(editLoad(a, 3, { kw: 90 }).sheet).toBe(a);
    const b = editLoad(editLoad(a, 3, { tag: "X" }).sheet!, 4, { tag: "x" }).sheet!;
    expect(sameTag(b, 3, "X")).toBe(1); expect(sameTag(b, 5, "")).toBe(0);
  });
  it("marks every feeder of both drawing styles with its row", () => {
    const m = feeders(sheet());
    for (const style of ["iec", "ansi"] as const) {
      const svg = m.sets.map((s) => drawSet(m, s, { style }).svg).join("");
      for (const row of [3, 4, 5]) expect(svg.match(new RegExp(`data-row="${row}"`, "g"))).toHaveLength(1);
      expect(svg.match(/<g[ >]/g)!.length).toBe(svg.match(/<\/g>/g)!.length);
    }
  });
  it("downloads a list that reads back the same", async () => {
    const b = editLoad(sheet(), 3, { tag: "P-1", kw: 75 }).sheet!;
    const back = await readSheet(new Uint8Array(await loadListWorkbookBuffer(b)).buffer as ArrayBuffer);
    const plain = (s: Sheet) => parseLoadSheet(s).rows.map(({ rowNumber: _r, ...x }) => x);
    expect(plain(back as Sheet)).toEqual(plain(b));
  });
});

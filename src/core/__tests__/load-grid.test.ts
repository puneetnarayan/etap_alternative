import { describe, expect, it } from "vitest";
import { readSheet } from "read-excel-file/universal";
import {
  addColumn, appendLoads, cellFlags, columnProblem, copyRows, EMPTY_LOAD, gridColumns, gridRows, insertRow, newLoadSheet, parseImccLoadList, parseLoadSheet, parseQuick, removeColumn, removeRows, renameColumn, rowDefaults,
  setCells, severalLoads, type Sheet,
} from "../index";
import { loadListWorkbookBuffer } from "../load-list-workbook";
import { parseTsv } from "../../app/grid/SheetGrid";

const sheet = (): Sheet => [
  ["Description", "W/S", "Type", "Amps rating (A)", "kW rating (kW)", "Voltage level (V)", "Area"],
  ["Pump A", "W", "DOL", null, 90, 433, "Mill"],
  ["Board", "W", "Feeder", 250, null, 433, "Office"],
];
const V = { voltageV: 433 };

describe("load list sheet", () => {
  it("reads rows by field and keeps the user's own columns", () => {
    expect(gridRows(sheet(), "pmcc")[0]).toMatchObject({ row: 2, cells: { description: "Pump A", kw: "90", "c:6": "Mill" } });
    expect(gridColumns(sheet(), "pmcc").own).toEqual([{ id: "c:6", index: 6, title: "Area" }]);
  });
  it("writes numbers, translates labels, keeps unknown text and never touches the original", () => {
    const a = sheet(), b = setCells(a, "pmcc", [{ row: 2, id: "kw", value: "1,200" }, { row: 2, id: "type", value: "motor on vfd" }, { row: 3, id: "amps", value: "abc" }]);
    expect(b[1]).toEqual(["Pump A", "W", "VFD", null, 1200, 433, "Mill"]); expect(b[2][3]).toBe("abc"); expect(a).toEqual(sheet());
    expect(setCells(a, "pmcc", [{ row: 2, id: "kw", value: "90" }])).toBe(a);
  });
  it("adds a missing column and rows past the end", () => {
    const b = setCells(sheet(), "pmcc", [{ row: 2, id: "tag", value: "P-1" }, { row: 5, id: "description", value: "New" }]);
    expect(b[0][7]).toBe("Tag"); expect(b[1][7]).toBe("P-1"); expect(b[4][0]).toBe("New"); expect(gridRows(b, "pmcc")).toHaveLength(4);
    expect(parseLoadSheet(b).rows.map((r) => r.rowNumber)).toEqual([2, 3, 5]);
  });
  it("fills the usual values of a new row, only when they are empty", () => {
    const by = (value: string, id: string, row = 4) => Object.fromEntries(rowDefaults(sheet(), "pmcc", { row, id, value }).map((e) => [e.id, e.value]));
    expect(by("New pump", "description")).toEqual({ voltage: "433", status: "W" });
    expect(by("55", "kw")).toEqual({ voltage: "433", status: "W", type: "DOL" });
    expect(by("120", "amps").type).toBe("Feeder"); expect(by("95", "kw", 2)).toEqual({});
  });
  it("inserts, copies without the tag, and removes rows; the header stays", () => {
    const t = setCells(sheet(), "pmcc", [{ row: 2, id: "tag", value: "P-1" }]);
    const c = copyRows(t, "pmcc", [2]); expect(c[2][0]).toBe("Pump A"); expect(c[2][7]).toBeNull(); expect(c).toHaveLength(4);
    expect(insertRow(sheet(), 2)[2]).toEqual([]); expect(removeRows(sheet(), new Set([1, 2]))).toEqual([sheet()[0], sheet()[2]]);
  });
  it("adds, renames and deletes own columns and refuses names that the calculation reads", () => {
    const s = addColumn(sheet(), "Plant"); expect(s[0][7]).toBe("Plant");
    expect(renameColumn(s, 7, "Unit no")[0][7]).toBe("Unit no"); expect(removeColumn(s, 7)).toEqual(sheet());
    expect(columnProblem(s, "kW")).toMatch(/read as/); expect(columnProblem(s, "area")).toMatch(/already/); expect(columnProblem(s, "Area", 6)).toBeUndefined();
    expect(parseLoadSheet(s).rows).toEqual(parseLoadSheet(sheet()).rows);
  });
  it("marks what needs a check, and nothing in a clean list", () => {
    expect(cellFlags(sheet(), "pmcc").size).toBe(0);
    const s = setCells(sheet(), "pmcc", [{ row: 2, id: "tag", value: "X" }, { row: 3, id: "tag", value: "x" }, { row: 2, id: "kw", value: "" }, { row: 3, id: "type", value: "Other" }]);
    const f = cellFlags(s, "pmcc"); expect(Object.keys(f.get(2)!)).toEqual(["kw", "tag"]); expect(Object.keys(f.get(3)!)).toEqual(["tag", "type"]);
    expect(cellFlags([["Description", "W/S", "Type", "Amps rating", "kW rating", "Voltage"], ["A", null, "RDOL", null, 5, 433], ["B", "Spare", "SS", null, 5, 433]], "imcc")).toEqual(new Map([[2, { status: expect.stringMatching(/not counted/) }]]));
  });
  it("starts empty lists that both readers accept", () => {
    for (const kind of ["pmcc", "imcc"] as const) {
      const s = appendLoads(newLoadSheet(kind), kind, [{ ...EMPTY_LOAD, description: "Pump", type: "DOL", kw: 11, voltageV: 433, status: "W", group: "G" }]);
      expect(kind === "pmcc" ? parseLoadSheet(s).rows[0] : parseImccLoadList(s).loads[0]).toMatchObject({ description: "Pump", kw: 11, voltageV: 433, status: "W", group: "G" });
    }
  });
});

describe("quick entry and several loads", () => {
  it("reads a line in any order", () => {
    expect(parseQuick("CEP-01, Condensate pump, 90, DOL, W", V).values).toMatchObject({ tag: "CEP-01", description: "Condensate pump", kw: 90, type: "DOL", status: "W", voltageV: 433 });
    expect(parseQuick("Lighting board, 250 A, 690 V", V).values).toMatchObject({ type: "Feeder", amps: 250, voltageV: 690 });
    expect(parseQuick("Board, 125, feeder", V).values).toMatchObject({ type: "Feeder", amps: 125 });
    expect(parseQuick("Fan, 200 kW, vfd, standby", V).values).toMatchObject({ type: "VFD", kw: 200, status: "S" });
  });
  it("says what is wrong instead of guessing", () => {
    expect(parseQuick("Pump, 90, 45", V).problem).toMatch(/Two plain numbers/); expect(parseQuick("A, B, C, 5", V).problem).toMatch(/Not understood/); expect(parseQuick("Pump", V).problem).toBeTruthy(); expect(parseQuick("", V)).toEqual({});
  });
  it("numbers equal loads and puts standby in the duty group", () => {
    const l = severalLoads({ description: "Cooling pump", prefix: "CWP", start: 9, working: 2, standby: 1, base: { ...EMPTY_LOAD, type: "DOL", kw: 90, voltageV: 433 } });
    expect(l.map((x) => [x.tag, x.status, x.group])).toEqual([["CWP-09", "W", "CWP"], ["CWP-10", "W", "CWP"], ["CWP-11", "S", "CWP"]]);
  });
});

it("reads cells copied from Excel", () => {
  expect(parseTsv('a\tb\r\n"x ""1""\ny"\t\r\n')).toEqual([["a", "b"], ['x "1" y', ""]]);
  expect(parseTsv('12" pipe\t3')).toEqual([['12" pipe', "3"]]); expect(parseTsv("")).toEqual([]);
});
it("the download reads back the same, own columns included", async () => {
  const buf = await loadListWorkbookBuffer(sheet(), "pmcc", { Area: { kind: "list", choices: ["Mill", "Office"] } });
  expect(await readSheet(new Uint8Array(buf as ArrayBuffer).buffer as ArrayBuffer)).toEqual(sheet());
});

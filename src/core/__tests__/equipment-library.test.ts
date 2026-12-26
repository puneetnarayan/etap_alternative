import readExcelFile from "read-excel-file/universal";
import { describe, expect, it } from "vitest";
import { addField, changeField, EMPTY_LIBRARY, entryFrom, equipmentOf, fieldProblem, fieldsOf, gapsOf, linkOf, mainData, mergeLibrary, newEcr, newProject, readEquipment, readLibraryFile, removeEntries, restoreEntries, sanitizeLibrary, sanitizeProject, setEntries, setEquip, snapEntries, KEY_TITLE, summarizeEcr, takeEntry, type Ecr, usesOf, type EquipLibrary, type LibEdit } from "..";
import { equipmentWorkbookBuffer, libraryWorkbookBuffer } from "../equipment-data-workbook";

const E = (id: string, field: string, value: string, fresh = true): LibEdit => ({ id, kind: "other", field, value, ...(fresh ? { fresh } : {}) });
const lib = (): EquipLibrary => setEntries(addField(EMPTY_LIBRARY, { id: "x_shade", kind: "other", title: "Paint shade" }), [E("q-1", "name", "Panel A"), E("q-1", "make", "M"), E("q-1", "ip", "54"), E("q-1", "x_shade", "grey"), E("q-1", "checked", "me")]);
const ecr = (): Ecr => ({ ...newEcr("ECR-01"), equip: {}, trafos: {}, shared: { department: "", layout: true, trafos: [], items: ["P1", "P2"].map((tag) => ({ kind: "panels" as const, tag, type: "33 kV panel", service: "", feeds: "" })) } });
const items = (e: Ecr) => equipmentOf(e, summarizeEcr(e));
let n = 0; const id = () => `q-new${++n}`;
const read = async (b: ArrayBuffer) => (await readExcelFile(b)) as unknown as Parameters<typeof readLibraryFile>[0];

describe("equipment library", () => {
  it("entries: a change clears the check, a removed entry stays removed, undo touches only its entries", () => {
    const l = lib(), e = l.entries[0];
    expect(e.values).toEqual({ make: "M", ip: "54", x_shade: "grey", checked: "me" }); expect(mainData(l, e)).toContain("Paint shade: grey");
    expect(setEntries(l, [E("q-1", "make", "M")])).toBe(l); expect(setEntries(l, [E("q-9", "make", "M", false)])).toBe(l); expect(setEntries(l, [E("q-1", "tag", "T")])).toBe(l);
    const m = setEntries(l, [E("q-1", "make", "N")]); expect(m.entries[0].values.checked).toBeUndefined();
    const later = setEntries(m, [E("q-2", "name", "Of someone else")]), back = restoreEntries(later, snapEntries(l, m));
    expect(back.entries.map((x) => x.name)).toEqual(["Panel A", "Of someone else"]); expect(back.entries[0]).toEqual(e);
    expect(restoreEntries(removeEntries(l, ["q-1"]), snapEntries(l, removeEntries(l, ["q-1"])))).toEqual(l);
  });
  it("fills blank cells, keeps typed ones unless told, and finds what differs after a change", () => {
    let e = setEquip(ecr(), [{ key: "l|P2", id: "make", value: "Typed" }]); const l = lib(), of = (tag: string) => items(e).find((i) => i.name === tag)!;
    const a = takeEntry(l, l.entries[0], of("P1"), false), b = takeEntry(l, l.entries[0], of("P2"), false);
    expect([a.conflicts, b.conflicts]).toEqual([0, 1]);
    e = setEquip(e, [...a.edits, ...b.edits]);
    expect(e.equip).toEqual({ "l|P1": { lib: "q-1", make: "M", ip: "54", x_shade: "grey" }, "l|P2": { lib: "q-1", make: "Typed", ip: "54", x_shade: "grey" } });
    expect(linkOf(l, "other", of("P1").typed)!.changed).toBe(false); expect(linkOf(l, "other", of("P2").typed)!.changed).toBe(true); expect(linkOf(l, "motor", of("P1").typed)).toBeUndefined();
    const uses = usesOf([newProject("Plant", [e])]).get("q-1")!, m = setEntries(l, [E("q-1", "ip", "55")]);
    expect(uses.map((u) => u.label)).toEqual(["Plant, ECR-01: P1", "Plant, ECR-01: P2"]);
    expect(gapsOf(m, m.entries[0], uses).map((g) => [g.use.key, g.field, g.now, g.next])).toEqual([["l|P1", "ip", "54", "55"], ["l|P2", "ip", "54", "55"], ["l|P2", "make", "Typed", "M"]]);
    expect(entryFrom(l, "other", { ...of("P1").typed, tag: "T", remarks: "r" })).toEqual({ make: "M", ip: "54", x_shade: "grey" });
    expect(setEquip(e, ["make", "ip", "x_shade"].map((f) => ({ key: "l|P1", id: f, value: "" }))).equip).not.toHaveProperty("l|P1"); // nothing left: no link either
    expect(sanitizeProject(JSON.parse(JSON.stringify(newProject("Plant", [e]))))!.ecrs[0].equip).toEqual(e.equip); // kept in files and in the database
  });
  it("own fields: names once, removed ones come back with their values", () => {
    const l = lib(), t = (x: EquipLibrary) => fieldsOf(x, "other").map((f) => f.title);
    expect(t(l)).toContain("Paint shade"); expect(fieldsOf(l, "motor").map((f) => f.title)).not.toContain("Paint shade");
    expect(fieldProblem(l, "other", " paint  SHADE ")).toBeTruthy(); expect(fieldProblem(l, "other", "Make")).toBeTruthy(); expect(fieldProblem(l, "other", KEY_TITLE)).toBeTruthy(); expect(fieldProblem(l, "motor", "Paint shade")).toBeUndefined();
    const off = changeField(l, "x_shade", { off: true }); expect(t(off)).not.toContain("Paint shade"); expect(off.entries[0].values.x_shade).toBe("grey");
    expect(addField(off, { id: "x_other", kind: "other", title: "paint shade" }).fields).toEqual([{ id: "x_shade", kind: "other", title: "paint shade" }]);
  });
  it("sanitizes and merges without changing what is there", () => {
    const l = lib();
    expect(sanitizeLibrary(JSON.parse(JSON.stringify(l)))).toEqual(l); expect(sanitizeLibrary(null)).toEqual(EMPTY_LIBRARY);
    expect(sanitizeLibrary({ entries: [{ id: "a b", kind: "other" }, { id: "q", kind: "rocket" }, { id: "q", kind: "motor", name: 5, values: { nope: "1", kw: 7, make: " Z " } }], fields: [{ id: "make", kind: "other", title: "x" }] })).toEqual({ entries: [{ id: "q", kind: "motor", name: "", values: { make: "Z" } }], fields: [] });
    const m = mergeLibrary(l, { entries: [{ ...l.entries[0], name: "Changed" }, { id: "q-2", kind: "other", name: "New", values: {} }], fields: [{ id: "x_b", kind: "other", title: "Paint shade" }] });
    expect(m.entries.map((x) => x.name)).toEqual(["Panel A", "New"]); expect(m.fields.map((f) => f.title)).toEqual(["Paint shade", "Paint shade (2)"]); expect(mergeLibrary(l, l)).toBe(l);
  });
  it("goes out to Excel and comes back", async () => {
    const l = lib(), sheets = await read(await libraryWorkbookBuffer(l)), s = sheets.find((x) => x.sheet === "Other panels")!;
    expect(readLibraryFile(sheets, l, id)).toEqual({ edits: [], changed: 0, added: 0, cleared: 0 });
    const head = s.data.find((r) => r.includes("Name"))!, at = (t: string) => head.indexOf(t), data = s.data.map((r) => [...r]), line = (name: string, make: string) => { const r = head.map(() => null) as unknown[]; r[at("Name")] = name; r[at("Make")] = make; return r; };
    const h = data.findIndex((r) => r.includes("Name")); data[h + 1][at("Paint shade")] = "blue"; data.push(line("Panel B", "Q"));
    const r = readLibraryFile([{ sheet: "Other panels", data }], l, id); if ("error" in r) throw new Error(r.error);
    expect([r.changed, r.added, r.cleared]).toEqual([1, 1, 0]);
    const m = setEntries(l, r.edits); expect(m.entries.map((e) => [e.name, e.values.make, e.values.x_shade])).toEqual([["Panel A", "M", "blue"], ["Panel B", "Q", undefined]]);
    expect(readLibraryFile([{ sheet: "Other panels", data }], m, id)).toMatchObject({ added: 0 }); // the same file again adds nothing twice
    expect(readLibraryFile([{ sheet: "Other panels", data: [["x"]] }], l, id)).toHaveProperty("error");
  });
  it("own fields go through the Excel file of the equipment", async () => {
    const l = lib(), e = ecr(), f = (k: Parameters<typeof fieldsOf>[1]) => fieldsOf(l, k), sheets = await read(await equipmentWorkbookBuffer("P", "E", items(e), f)), s = sheets.find((x) => x.sheet === "Other panels")!;
    const data = s.data.map((r) => [...r]), h = data.findIndex((r) => r.includes("Paint shade")); data[h + 1][data[h].indexOf("Paint shade")] = "red";
    expect(readEquipment([{ sheet: "Other panels", data }] as unknown as Parameters<typeof readEquipment>[0], items(e), f)).toMatchObject({ edits: [{ key: "l|P1", id: "x_shade", value: "red" }] });
  });
});

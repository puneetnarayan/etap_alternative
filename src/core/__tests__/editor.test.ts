import { describe, expect, it } from "vitest";
import {
  addConnected, addEquipment, addSheet, align, autoConnect, barBox, commit, connect, copy, distribute, editEquipment, exampleProject, group, integrityErrors, isConnected, LIBRARY, lookup, move,
  moveToSheet, newProject, nextTag, parseEditorProject, paste, problems, redo, remove, removeSheet, renderSheetSvg, renderSymbolSheet, resizeBar, rotate, searchLibrary, serializeEditorProject, startHistory,
  termPoints, undo, withGroups, wireOf, type EditorProject,
} from "../editor";

const fresh = () => { const p = newProject("T"); return { p, sheet: p.sheets[0].id }; };
const pl = (p: EditorProject, id: string) => lookup(p).placement.get(id)!;
const eq = (p: EditorProject, id: string) => lookup(p).equipment.get(id)!;
const byTag = (p: EditorProject, tag: string) => p.equipment.find((e) => e.tag === tag)!;
/** Every wire starts and ends exactly on its terminals (or on the busbar) and only runs horizontally or vertically. */
function expectWired(p: EditorProject) {
  for (const c of p.connections) {
    const w = wireOf(p, c)!;
    expect(w).not.toBeNull();
    for (const [end, q] of [[c.a, w.pts[0]], [c.b, w.pts[w.pts.length - 1]]] as const) {
      const e = eq(p, end.equipmentId), x = pl(p, end.equipmentId);
      if (end.term === "bar") { const b = barBox(x); expect(q.x >= b.x1 && q.x <= b.x2 && q.y >= b.y1 && q.y <= b.y2).toBe(true); }
      else { const t = termPoints(e.type, x).find((k) => k.term === end.term)!; expect([q.x, q.y]).toEqual([t.x, t.y]); }
    }
    for (let i = 1; i < w.pts.length; i++) expect(w.pts[i].x === w.pts[i - 1].x || w.pts[i].y === w.pts[i - 1].y).toBe(true);
  }
}

describe("library", () => {
  it("has the 49 types of the brief plus supply, load and earth, with unique types and grid terminals", () => {
    expect(LIBRARY).toHaveLength(52);
    expect(new Set(LIBRARY.map((d) => d.type)).size).toBe(52);
    for (const d of LIBRARY) {
      expect(new Set(d.terms.map((t) => t.id)).size).toBe(d.terms.length);
      for (const t of d.terms) { expect(Math.abs(t.x % 10)).toBe(0); expect(Math.abs(t.y % 10)).toBe(0); expect(Math.abs(t.dx) + Math.abs(t.dy)).toBe(1); }
      for (const style of ["iec", "ansi"] as const) expect(d.draw({ ink: "#000", paper: "#fff", rot: 0, style })).toMatch(/^<(line|rect|path|circle)/);
    }
  });
  it("searches names, short texts and keywords", () => {
    expect(searchLibrary("vacuum").map((d) => d.type)).toEqual(["vcb"]);
    expect(searchLibrary("potential").map((d) => d.type)).toEqual(["vt"]);
    expect(searchLibrary("")).toHaveLength(52);
  });
});

describe("tags", () => {
  it("gives the next free number and keeps the width", () => {
    expect(nextTag([], "MCCB")).toBe("MCCB-01");
    expect(nextTag(["MCCB-01", "MCCB-07", "MCCB-X", "ACB-09"], "MCCB")).toBe("MCCB-08");
    expect(nextTag(["6.6KV-SWBD-009"], "6.6KV-SWBD")).toBe("6.6KV-SWBD-010");
  });
});

describe("connections", () => {
  it("joins terminals, passes the voltage on, and refuses what makes no sense", () => {
    const { p, sheet } = fresh();
    const g = addEquipment(p, "grid", sheet, 200, 100, { voltageKv: 33 }), v = addEquipment(g.project, "vcb", sheet, 200, 200), m = addEquipment(v.project, "ammeter", sheet, 300, 200);
    const r = connect(m.project, { equipmentId: g.id, term: "out" }, { equipmentId: v.id, term: "in" });
    expect(r.error).toBeUndefined();
    expect(eq(r.project, v.id).voltageKv).toBe(33);
    expect(connect(r.project, { equipmentId: v.id, term: "in" }, { equipmentId: g.id, term: "out" }).error).toMatch(/already/);
    expect(connect(r.project, { equipmentId: v.id, term: "in" }, { equipmentId: v.id, term: "out" }).error).toMatch(/itself/);
    expect(connect(r.project, { equipmentId: v.id, term: "out" }, { equipmentId: m.id, term: "in" }).error).toMatch(/control/);
  });
  it("takes the secondary voltage behind a transformer and reports two voltages on one wire", () => {
    const { p, sheet } = fresh();
    const t = addEquipment(p, "tx2", sheet, 200, 100, { voltageKv: 6.6, props: { lvKv: 0.415 } }), a = addEquipment(t.project, "acb", sheet, 200, 200), b = addEquipment(a.project, "acb", sheet, 400, 200, { voltageKv: 6.6 });
    const ok = connect(b.project, { equipmentId: t.id, term: "out" }, { equipmentId: a.id, term: "in" });
    expect(eq(ok.project, a.id).voltageKv).toBe(0.415);
    const bad = connect(ok.project, { equipmentId: t.id, term: "out" }, { equipmentId: b.id, term: "in" });
    expect(bad.warning).toContain("6.6 kV");
    expect(problems(bad.project)).toHaveLength(1);
  });
  it("connects what a dropped item touches, and puts a breaker into a wire", () => {
    const { p, sheet } = fresh();
    const bar = addEquipment(p, "busbar", sheet, 400, 100, { len: 400, voltageKv: 0.415 }), m = addEquipment(bar.project, "motor", sheet, 300, 300);
    const j = connect(m.project, { equipmentId: bar.id, term: "bar" }, { equipmentId: m.id, term: "in" }).project;
    const cb = addEquipment(j, "mccb", sheet, 300, 180);
    const r = autoConnect(cb.project, new Set([cb.id]));
    expect(r.made).toBe(2);
    expect(r.project.connections).toHaveLength(2);
    expect(isConnected(r.project, { equipmentId: cb.id, term: "in" }) && isConnected(r.project, { equipmentId: cb.id, term: "out" })).toBe(true);
    const second = addEquipment(r.project, "mccb", sheet, 500, 120);
    expect(autoConnect(second.project, new Set([second.id])).made).toBe(1); // its top terminal is on the bar
    const far = addEquipment(r.project, "mccb", sheet, 500, 160);
    expect(autoConnect(far.project, new Set([far.id])).made).toBe(0);
  });
  it("keeps every wire on its terminals when equipment is moved or turned", () => {
    let p = exampleProject();
    expectWired(p);
    p.equipment.forEach((e, i) => { p = move(p, new Set([e.id]), ((i * 70) % 300) - 150, ((i * 50) % 200) - 100); if (i % 3 === 0) p = rotate(p, new Set([e.id])); });
    expectWired(p);
    expect(p.connections).toHaveLength(exampleProject().connections.length);
  });
  it("slides the tap along the busbar with the feeder", () => {
    const p = exampleProject(), bar = byTag(p, "BUS-02"), c = p.connections.find((k) => k.a.equipmentId === bar.id && k.b.term === "in" && eq(p, k.b.equipmentId).type === "mccb")!;
    const w = wireOf(move(p, new Set([c.b.equipmentId]), 30, 0), c)!;
    expect(w.pts).toHaveLength(2);
    expect(w.pts[0].x).toBe(wireOf(p, c)!.pts[0].x + 30);
  });
});

describe("quick add", () => {
  it("builds a feeder downwards and fills, then lengthens, a busbar", () => {
    const { p, sheet } = fresh();
    const bar = addEquipment(p, "busbar", sheet, 400, 100, { len: 200, voltageKv: 0.415 });
    let q = bar.project; const xs: number[] = [];
    for (let i = 0; i < 4; i++) { const r = addConnected(q, "mccb", bar.id); expect(r.error).toBeUndefined(); q = r.project; xs.push(pl(q, r.id!).x); }
    expect(new Set(xs).size).toBe(4);
    expect(pl(q, bar.id).len).toBeGreaterThan(200);
    expect(barBox(pl(q, bar.id)).x1).toBe(300);
    const last = q.equipment[q.equipment.length - 1], m = addConnected(q, "motor", last.id);
    expect(eq(m.project, m.id!).voltageKv).toBe(0.415);
    expect(addConnected(m.project, "mccb", m.id!).error).toMatch(/no free terminal/);
    const src = addConnected(q, "grid", bar.id);
    expect(pl(src.project, src.id!).y).toBeLessThan(100);
    expectWired(m.project);
  });
  it("offers every type a place, and never leaves half a change", () => {
    const { p, sheet } = fresh();
    const cb = addEquipment(p, "cb", sheet, 400, 400), bar = addEquipment(cb.project, "busbar", sheet, 1000, 400);
    for (const d of LIBRARY) for (const from of [cb.id, bar.id]) {
      const r = addConnected(bar.project, d.type, from);
      if (r.error) expect(r.project).toBe(bar.project);
      else { expect(r.project.connections).toHaveLength(1); expect(integrityErrors(r.project)).toEqual([]); expectWired(r.project); }
    }
  });
});

describe("editing", () => {
  it("undo returns the exact earlier project and redo the later one", () => {
    const a = exampleProject(), before = JSON.stringify(a);
    let h = startHistory(a);
    const ids = new Set(a.equipment.slice(0, 5).map((e) => e.id));
    h = commit(h, move(h.present, ids, 50, 30)); h = commit(h, rotate(h.present, ids)); h = commit(h, remove(h.present, ids));
    const after = JSON.stringify(h.present);
    h = undo(undo(undo(h)));
    expect(JSON.stringify(h.present)).toBe(before);
    expect(undo(h)).toBe(h);
    expect(JSON.stringify(redo(redo(redo(h))).present)).toBe(after);
  });
  it("removes the wires of removed equipment", () => {
    const p = exampleProject(), bar = byTag(p, "BUS-02"), q = remove(p, new Set([bar.id]));
    expect(q.connections.every((c) => c.a.equipmentId !== bar.id && c.b.equipmentId !== bar.id)).toBe(true);
    expect(integrityErrors(q)).toEqual([]);
  });
  it("copies items with their wires, new ids and the next free tags", () => {
    const p = exampleProject(), all = new Set(p.equipment.map((e) => e.id)), r = paste(p, copy(p, all), p.sheets[0].id, 20, 20);
    expect(r.project.equipment).toHaveLength(p.equipment.length * 2);
    expect(r.project.connections).toHaveLength(p.connections.length * 2);
    expect(problems(r.project)).toEqual([]);
    expect(integrityErrors(r.project)).toEqual([]);
    expect(byTag(r.project, "BUS-05")).toBeDefined();
  });
  it("aligns, distributes, groups and resizes", () => {
    const { p, sheet } = fresh();
    let q = p; const ids: string[] = [];
    for (const [x, y] of [[100, 100], [170, 140], [400, 120]]) { const r = addEquipment(q, "cb", sheet, x, y); q = r.project; ids.push(r.id); }
    const s = new Set(ids);
    expect(new Set(ids.map((i) => pl(align(q, s, "middle"), i).y))).toEqual(new Set([120]));
    expect(ids.map((i) => pl(distribute(q, s, "x"), i).x)).toEqual([100, 250, 400]);
    const g = group(q, new Set(ids.slice(0, 2)));
    expect(withGroups(g, new Set([ids[0]]))).toEqual(new Set(ids.slice(0, 2)));
    const b = addEquipment(q, "busbar", sheet, 500, 500, { len: 200 });
    expect(barBox(pl(resizeBar(b.project, b.id, "start", 300), b.id))).toMatchObject({ x1: 300, x2: 600 });
    expect(pl(resizeBar(b.project, b.id, "end", 0), b.id).len).toBe(40);
  });
  it("moves items between sheets with the same id, and removes a sheet with its items", () => {
    const p = exampleProject(), s = addSheet(p), m = byTag(p, "M-01");
    const r = moveToSheet(s.project, new Set([m.id]), s.id);
    expect(r.cut).toBe(1);
    expect(integrityErrors(r.project)).toEqual([]);
    expect(eq(r.project, m.id)).toBe(m);
    const q = removeSheet(r.project, s.id);
    expect(q.equipment).toHaveLength(p.equipment.length - 1);
    expect(removeSheet(q, q.sheets[0].id)).toBe(q);
  });
  it("reports repeated and missing tags", () => {
    const p = exampleProject(), a = p.equipment[0], b = p.equipment[1];
    expect(problems(p)).toEqual([]);
    expect(problems(editEquipment(p, a.id, { tag: b.tag }))).toHaveLength(2);
    expect(problems(editEquipment(p, a.id, { tag: " " }))[0].text).toMatch(/no tag/);
  });
});

describe("project file", () => {
  it("reads back exactly what was saved", () => {
    const p = exampleProject(), r = parseEditorProject(serializeEditorProject(p));
    expect(r).toEqual({ ok: true, project: p });
  });
  it("refuses damaged, old, newer and inconsistent files with a reason", () => {
    const p = exampleProject();
    const err = (x: unknown) => { const r = parseEditorProject(typeof x === "string" ? x : JSON.stringify(x)); return r.ok ? "" : r.errors.join(" "); };
    expect(err("{oops")).toMatch(/not a project file/);
    expect(err("null")).not.toBe("");
    expect(err({ schemaVersion: 1 })).toMatch(/version 1/);
    expect(err({ ...p, schemaVersion: 9 })).toMatch(/newer/);
    expect(err({ ...p, equipment: p.equipment.slice(1) })).toMatch(/unknown equipment/);
    expect(err({ ...p, equipment: [...p.equipment, p.equipment[0]] })).toMatch(/used twice/);
    expect(err({ ...p, equipment: p.equipment.map((e, i) => (i ? e : { ...e, type: "toaster" })) })).toMatch(/toaster/);
  });
});

describe("drawing", () => {
  it("draws every item and wire of the example inside the frame, in Latin-1 text", () => {
    const p = exampleProject(), r = renderSheetSvg(p, p.sheets[0].id, { style: "iec" });
    expect(r.outside).toBe(0);
    for (const e of p.equipment) expect(r.svg).toContain(`>${e.tag}<`);
    expect(r.svg).not.toMatch(/[^\u0000-\u00ff]/);
    expect(r.svg).not.toMatch(/NaN|undefined/);
    expect(renderSymbolSheet().svg).not.toMatch(/NaN|undefined|[^\u0000-\u00ff]/);
  });
  it("puts the label of a CT on the left, away from its relay, and every other label on the right", () => {
    const p = exampleProject(), { svg } = renderSheetSvg(p, p.sheets[0].id, { style: "iec" });
    const x = (tag: string) => { const m = new RegExp(`<text x="([\\d.]+)"[^>]*text-anchor="(\\w+)"[^>]*>${tag}<`).exec(svg)!; return { x: Number(m[1]), a: m[2] }; };
    const ct = pl(p, byTag(p, "CT-01").id), r = pl(p, byTag(p, "RLY-01").id);
    expect(x("CT-01")).toMatchObject({ a: "end" }); expect(x("CT-01").x).toBeLessThan(ct.x);
    expect(x("RLY-01")).toMatchObject({ a: "start" }); expect(x("RLY-01").x).toBeGreaterThan(r.x);
  });
  it("escapes text typed by the user", () => {
    const p = exampleProject(), q = { ...editEquipment(p, p.equipment[0].id, { tag: `<img src=x onerror="a">`, name: "A & B" }), name: "<b>" };
    const { svg } = renderSheetSvg(q, q.sheets[0].id, { style: "ansi" });
    expect(svg).not.toContain("<img");
    expect(svg).not.toContain("<b>");
    expect(svg).toContain("A &amp; B");
  });
  it("leaves out hidden layers and the wires to them", () => {
    const p = exampleProject(), q = { ...p, layers: p.layers.map((l) => (l.id === "protection" ? { ...l, visible: false } : l)) };
    const { svg } = renderSheetSvg(q, q.sheets[0].id, { style: "iec" });
    expect(svg).not.toContain("RLY-01");
    expect(svg).toContain("VCB-01");
  });
});

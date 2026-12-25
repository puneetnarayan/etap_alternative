import { boxOf, barBox, barHorizontal, lookup, nearestOnBar, termPoints, turn, wireOf, type Pt, type TermPoint } from "./geometry";
import { isBar, typeDef } from "./library";
import { newId, nowIso, type Connection, type EditorProject, type End, type Equipment, type Placement } from "./model";

/** Every command takes a project and returns a new one; the old one is never changed, so undo gives back exactly what was there. */
export type Ids = ReadonlySet<string>;
export const GRID = 10;
/** Terminals closer than this are joined when an item is dropped. */
const TOUCH = 5;
const PITCH = 120;

export const snapTo = (v: number, step: number) => Math.round(v / step) * step || 0;
const touch = (p: EditorProject): EditorProject => ({ ...p, modifiedAt: nowIso() });

/* ------------------------------------------------ history ------------------------------------------------ */
export interface History { past: EditorProject[]; present: EditorProject; future: EditorProject[] }
export const HISTORY_LIMIT = 200;
export const startHistory = (present: EditorProject): History => ({ past: [], present, future: [] });
export const commit = (h: History, next: EditorProject): History => (next === h.present ? h : { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [] });
export const undo = (h: History): History => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h);
export const redo = (h: History): History => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h);

/* ------------------------------------------------- tags -------------------------------------------------- */
/** Next free number for a stem: "MCCB" with MCCB-01 in use gives MCCB-02. */
export function nextTag(tags: Iterable<string>, stem: string): string {
  let max = 0, width = 2;
  for (const t of tags) {
    if (!t.startsWith(`${stem}-`)) continue;
    const n = t.slice(stem.length + 1);
    if (/^\d{1,9}$/.test(n)) { max = Math.max(max, Number(n)); width = Math.max(width, n.length); }
  }
  return `${stem}-${String(max + 1).padStart(width, "0")}`;
}
const stemOf = (tag: string, type: string) => /^(.+)-\d+$/.exec(tag)?.[1] ?? (tag || typeDef(type)!.prefix);

/* --------------------------------------------- adding and removing --------------------------------------- */
export interface AddOptions { tag?: string; name?: string; voltageKv?: number; props?: Equipment["props"]; rot?: Placement["rot"]; len?: number; layerId?: string }

export function addEquipment(p: EditorProject, type: string, sheetId: string, x: number, y: number, o: AddOptions = {}): { project: EditorProject; id: string } {
  const d = typeDef(type);
  if (!d) throw new Error(`Unknown equipment type "${type}"`);
  const now = nowIso(), id = newId();
  const wanted = o.layerId ?? (d.category === "Instrumentation" ? "protection" : "power");
  const layerId = p.layers.some((l) => l.id === wanted) ? wanted : p.layers[0].id;
  const e: Equipment = { id, type, tag: o.tag ?? nextTag(p.equipment.map((q) => q.tag), d.prefix), name: o.name ?? "", props: o.props ?? {}, createdAt: now, modifiedAt: now, ...(o.voltageKv ? { voltageKv: o.voltageKv } : {}) };
  const pl: Placement = { equipmentId: id, sheetId, x, y, rot: o.rot ?? 0, layerId, ...(isBar(type) ? { len: o.len ?? 400 } : {}) };
  return { project: touch({ ...p, equipment: [...p.equipment, e], placements: [...p.placements, pl] }), id };
}

export function remove(p: EditorProject, ids: Ids, connections: Ids = new Set()): EditorProject {
  if (!ids.size && !connections.size) return p;
  return touch({
    ...p, equipment: p.equipment.filter((e) => !ids.has(e.id)), placements: p.placements.filter((x) => !ids.has(x.equipmentId)),
    connections: p.connections.filter((c) => !connections.has(c.id) && !ids.has(c.a.equipmentId) && !ids.has(c.b.equipmentId)),
  });
}

/* ---------------------------------------------- connections ---------------------------------------------- */
const sameEnd = (a: End, b: End) => a.equipmentId === b.equipmentId && a.term === b.term;
export const isConnected = (p: EditorProject, end: End) => p.connections.some((c) => sameEnd(c.a, end) || sameEnd(c.b, end));

/** Voltage (kV) at a terminal, if the user has entered it. */
export function termVoltage(e: Equipment, term: string): number | undefined {
  const key = typeDef(e.type)?.terms.find((t) => t.id === term)?.voltageKey;
  const v = key ? Number(e.props[key]) : e.voltageKv;
  return v && Number.isFinite(v) ? v : undefined;
}
const kindOf = (e: Equipment, term: string) => (isBar(e.type) ? "power" : typeDef(e.type)?.terms.find((t) => t.id === term)?.kind);

export interface ConnectResult { project: EditorProject; error?: string; warning?: string }

export function connect(p: EditorProject, a: End, b: End): ConnectResult {
  const { equipment, placement } = lookup(p);
  const ea = equipment.get(a.equipmentId), eb = equipment.get(b.equipmentId);
  if (!ea || !eb) return { project: p, error: "Equipment not found." };
  if (ea === eb) return { project: p, error: "An item cannot be connected to itself." };
  if (placement.get(ea.id)?.sheetId !== placement.get(eb.id)?.sheetId) return { project: p, error: "Both items must be on the same sheet." };
  if (kindOf(ea, a.term) !== kindOf(eb, b.term)) return { project: p, error: "A power terminal cannot be joined to a control or measuring terminal." };
  if (p.connections.some((c) => (sameEnd(c.a, a) && sameEnd(c.b, b)) || (sameEnd(c.a, b) && sameEnd(c.b, a)))) return { project: p, error: "These terminals are already connected." };
  const next = spreadVoltage(touch({ ...p, connections: [...p.connections, { id: newId(), a, b }] }), [ea.id, eb.id]);
  const l = lookup(next), va = termVoltage(l.equipment.get(ea.id)!, a.term), vb = termVoltage(l.equipment.get(eb.id)!, b.term);
  const differ = kindOf(ea, a.term) === "power" && va && vb && Math.abs(va - vb) > 1e-9;
  return { project: next, ...(differ ? { warning: `${ea.tag} is at ${va} kV and ${eb.tag} at ${vb} kV.` } : {}) };
}

/** Gives connected items without a voltage the voltage of their neighbour. A voltage typed by the user is never changed. */
function spreadVoltage(p: EditorProject, start: string[]): EditorProject {
  const eq = new Map(p.equipment.map((e) => [e.id, e]));
  const links = new Map<string, Connection[]>();
  for (const c of p.connections) for (const e of [c.a, c.b]) { const l = links.get(e.equipmentId); if (l) l.push(c); else links.set(e.equipmentId, [c]); }
  const queue = [...start];
  let changed = false;
  while (queue.length) {
    const id = queue.pop()!;
    for (const c of links.get(id) ?? []) {
      for (const [from, to] of [[c.a, c.b], [c.b, c.a]]) {
        const f = eq.get(from.equipmentId)!, t = eq.get(to.equipmentId)!;
        if (t.voltageKv || kindOf(t, to.term) !== "power" || typeDef(t.type)?.terms.find((x) => x.id === to.term)?.voltageKey) continue;
        const v = termVoltage(f, from.term);
        if (!v) continue;
        eq.set(t.id, { ...t, voltageKv: v, modifiedAt: p.modifiedAt });
        changed = true;
        queue.push(t.id);
      }
    }
  }
  return changed ? { ...p, equipment: p.equipment.map((e) => eq.get(e.id)!) } : p;
}

const near = (a: Pt, b: Pt) => Math.abs(a.x - b.x) <= TOUCH && Math.abs(a.y - b.y) <= TOUCH;
const onSegment = (q: Pt, a: Pt, b: Pt) => q.x >= Math.min(a.x, b.x) - TOUCH && q.x <= Math.max(a.x, b.x) + TOUCH && q.y >= Math.min(a.y, b.y) - TOUCH && q.y <= Math.max(a.y, b.y) + TOUCH;

/** Joins the dropped items to whatever their free terminals touch: another terminal, a busbar, or a wire they were dropped on. */
export function autoConnect(p: EditorProject, ids: Ids): { project: EditorProject; made: number; warning?: string } {
  let project = p, made = 0, warning: string | undefined;
  const join = (a: End, b: End) => { const r = connect(project, a, b); if (!r.error) { project = r.project; made++; warning ??= r.warning; } };

  if (ids.size === 1) { // dropped on a wire: the wire is cut and the item takes its place
    const [id] = ids;
    const { equipment, placement } = lookup(p);
    const e = equipment.get(id), pl = placement.get(id);
    const T = e && pl ? termPoints(e.type, pl).filter((t) => t.kind === "power") : [];
    if (e && pl && T.length === 2 && !p.connections.some((c) => c.a.equipmentId === id || c.b.equipmentId === id)) {
      for (const c of p.connections) {
        if (placement.get(c.a.equipmentId)?.sheetId !== pl.sheetId) continue;
        const w = wireOf(p, c);
        if (!w || w.kind !== "power") continue;
        const i = w.pts.findIndex((q, k) => k > 0 && T.every((t) => onSegment(t, w.pts[k - 1], q)));
        if (i < 1) continue;
        const from = w.pts[i - 1], dist = (t: Pt) => Math.abs(t.x - from.x) + Math.abs(t.y - from.y);
        const [first, second] = dist(T[0]) <= dist(T[1]) ? [T[0], T[1]] : [T[1], T[0]];
        project = remove(project, new Set(), new Set([c.id]));
        join(c.a, { equipmentId: id, term: first.term });
        join({ equipmentId: id, term: second.term }, c.b);
        return { project, made, warning };
      }
    }
  }

  const { equipment, placement } = lookup(p);
  const used = new Set(p.connections.flatMap((c) => [`${c.a.equipmentId}|${c.a.term}`, `${c.b.equipmentId}|${c.b.term}`]));
  type T = TermPoint & { equipmentId: string; sheetId: string };
  const free: T[] = [], bars: Placement[] = [];
  for (const pl of p.placements) {
    const e = equipment.get(pl.equipmentId)!;
    if (isBar(e.type)) bars.push(pl);
    else for (const t of termPoints(e.type, pl)) if (!used.has(`${e.id}|${t.term}`)) free.push({ ...t, equipmentId: e.id, sheetId: pl.sheetId });
  }
  const mine = free.filter((t) => ids.has(t.equipmentId)), others = free.filter((t) => !ids.has(t.equipmentId));
  for (const t of mine) {
    const end = { equipmentId: t.equipmentId, term: t.term };
    const o = others.find((q) => q.sheetId === t.sheetId && q.kind === t.kind && near(q, t));
    if (o) { join(end, { equipmentId: o.equipmentId, term: o.term }); continue; }
    const bar = t.kind === "power" ? bars.find((b) => b.sheetId === t.sheetId && near(nearestOnBar(b, t), t)) : undefined;
    if (bar) join(end, { equipmentId: bar.equipmentId, term: "bar" });
  }
  for (const id of ids) {
    const bar = placement.get(id);
    if (!bar || !isBar(equipment.get(id)!.type)) continue;
    for (const t of others) if (t.kind === "power" && t.sheetId === bar.sheetId && near(nearestOnBar(bar, t), t)) join({ equipmentId: id, term: "bar" }, { equipmentId: t.equipmentId, term: t.term });
  }
  return { project, made, warning };
}

const overlaps = (p: EditorProject, sheetId: string, type: string, pl: Placement, skip: string) => {
  const a = boxOf(type, pl), { equipment } = lookup(p);
  return p.placements.some((o) => { if (o.sheetId !== sheetId || o.equipmentId === skip) return false; const b = boxOf(equipment.get(o.equipmentId)!.type, o); return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1; });
};

/** Adds an item already connected to a free terminal of another one (or to the next free place along a busbar). */
export function addConnected(p: EditorProject, type: string, fromId: string): { project: EditorProject; id?: string; error?: string; warning?: string } {
  const { equipment, placement } = lookup(p);
  const from = equipment.get(fromId), fp = placement.get(fromId), d = typeDef(type);
  if (!from || !fp || !d) return { project: p, error: "Select one item first." };
  const finish = (x: number, y: number, rot: Placement["rot"], fromTerm: string, term: string, base = p) => {
    const r = addEquipment(base, type, fp.sheetId, x, y, { rot });
    const c = connect(r.project, { equipmentId: fromId, term: fromTerm }, { equipmentId: r.id, term });
    return c.error ? { project: p, error: c.error } : { project: c.project, id: r.id, warning: c.warning };
  };
  if (isBar(from.type)) {
    if (isBar(type)) return { project: p, error: "Join two busbars with a breaker or a wire." };
    const down = (typeDef(type)!.terms.find((t) => t.kind === "power" && t.dy < 0)) ?? d.terms.find((t) => t.kind === "power");
    if (!down) return { project: p, error: `${d.name} has no power terminal.` };
    const H = barHorizontal(fp), b = barBox(fp);
    // A source sits above the bar, everything else below it (to the right of a vertical bar).
    const side = down.dy < 0 ? 1 : -1;
    const rot: Placement["rot"] = H ? 0 : 270;
    const t = turn(down.x, down.y, rot);
    const at = (k: number) => (H ? { x: b.x1 + k - t.x, y: fp.y + side * 20 - t.y } : { x: fp.x + side * 20 - t.x, y: b.y1 + k - t.y });
    const length = fp.len ?? 400;
    for (let k = 60; ; k += PITCH) { // the first free place; the bar is made longer when it is full
      const q = at(k);
      if (overlaps(p, fp.sheetId, type, { ...fp, ...q, rot, len: undefined }, fromId)) continue;
      const base = k > length - 20 ? resizeBar(p, fromId, "end", (H ? b.x1 : b.y1) + k + 60) : p;
      return finish(q.x, q.y, rot, "bar", down.id, base);
    }
  }
  const terms = termPoints(from.type, fp).filter((t) => !isConnected(p, { equipmentId: fromId, term: t.term }));
  const ordered = [...terms.filter((t) => t.kind === "power" && t.dy > 0), ...terms.filter((t) => t.kind === "power" && t.dy <= 0), ...terms.filter((t) => t.kind === "control")];
  if (isBar(type)) {
    const t = ordered.find((q) => q.kind === "power");
    if (!t) return { project: p, error: `${from.tag} has no free terminal.` };
    return finish(t.x + t.dx * 20, t.y + t.dy * 20, t.dy === 0 ? 90 : 0, t.term, "bar");
  }
  for (const t of ordered) {
    for (const rot of [0, 90, 180, 270] as const) {
      for (const n of d.terms) {
        const dir = turn(n.dx, n.dy, rot);
        if (n.kind !== t.kind || dir.x !== -t.dx || dir.y !== -t.dy) continue;
        const o = turn(n.x, n.y, rot);
        let gap = 20;
        const spot = () => ({ x: t.x + t.dx * gap - o.x, y: t.y + t.dy * gap - o.y });
        while (gap < 240 && overlaps(p, fp.sheetId, type, { ...fp, ...spot(), rot, len: undefined }, fromId)) gap += 20;
        const q = spot();
        return finish(q.x, q.y, rot, t.term, n.id);
      }
    }
  }
  return { project: p, error: terms.length ? `${d.name} does not fit a free terminal of ${from.tag}.` : `${from.tag} has no free terminal.` };
}

/* ------------------------------------------------ arranging ---------------------------------------------- */
const editPlacements = (p: EditorProject, ids: Ids, f: (x: Placement) => Placement): EditorProject => (ids.size ? touch({ ...p, placements: p.placements.map((x) => (ids.has(x.equipmentId) ? f(x) : x)) }) : p);

export const move = (p: EditorProject, ids: Ids, dx: number, dy: number) => (dx || dy ? editPlacements(p, ids, (x) => ({ ...x, x: x.x + dx, y: x.y + dy })) : p);

export function boundsOf(p: EditorProject, ids: Ids) {
  const { equipment } = lookup(p);
  const b = p.placements.filter((x) => ids.has(x.equipmentId)).map((x) => boxOf(equipment.get(x.equipmentId)!.type, x));
  return { x1: Math.min(...b.map((q) => q.x1)), y1: Math.min(...b.map((q) => q.y1)), x2: Math.max(...b.map((q) => q.x2)), y2: Math.max(...b.map((q) => q.y2)) };
}

/** Quarter turn clockwise; several items turn together about their common centre. */
export function rotate(p: EditorProject, ids: Ids): EditorProject {
  if (!ids.size) return p;
  const b = boundsOf(p, ids);
  const c = { x: snapTo((b.x1 + b.x2) / 2, GRID), y: snapTo((b.y1 + b.y2) / 2, GRID) };
  return editPlacements(p, ids, (x) => {
    const q = ids.size > 1 ? turn(x.x - c.x, x.y - c.y, 90) : { x: x.x - c.x, y: x.y - c.y };
    return { ...x, x: c.x + q.x, y: c.y + q.y, rot: ((x.rot + 90) % 360) as Placement["rot"] };
  });
}

export type Align = "left" | "centre" | "right" | "top" | "middle" | "bottom";
export function align(p: EditorProject, ids: Ids, how: Align): EditorProject {
  if (ids.size < 2) return p;
  const { equipment } = lookup(p), all = boundsOf(p, ids);
  const cx = snapTo((all.x1 + all.x2) / 2, GRID), cy = snapTo((all.y1 + all.y2) / 2, GRID);
  return editPlacements(p, ids, (x) => {
    const b = boxOf(equipment.get(x.equipmentId)!.type, x);
    switch (how) {
      case "left": return { ...x, x: x.x + all.x1 - b.x1 };
      case "right": return { ...x, x: x.x + all.x2 - b.x2 };
      case "centre": return { ...x, x: cx };
      case "top": return { ...x, y: x.y + all.y1 - b.y1 };
      case "bottom": return { ...x, y: x.y + all.y2 - b.y2 };
      case "middle": return { ...x, y: cy };
    }
  });
}

/** Equal spacing of the centres between the two outer items (which stay), on the grid. */
export function distribute(p: EditorProject, ids: Ids, axis: "x" | "y"): EditorProject {
  const own = p.placements.filter((x) => ids.has(x.equipmentId)).sort((a, b) => a[axis] - b[axis]);
  if (own.length < 3) return p;
  const a = own[0][axis], step = (own[own.length - 1][axis] - a) / (own.length - 1);
  const to = new Map(own.map((x, i) => [x.equipmentId, i === 0 || i === own.length - 1 ? x[axis] : snapTo(a + i * step, GRID)]));
  return editPlacements(p, ids, (x) => ({ ...x, [axis]: to.get(x.equipmentId)! }));
}

export const group = (p: EditorProject, ids: Ids) => { const g = newId(); return ids.size < 2 ? p : editPlacements(p, ids, (x) => ({ ...x, groupId: g })); };
export const ungroup = (p: EditorProject, ids: Ids) => editPlacements(p, ids, ({ groupId: _g, ...x }) => x);
/** The items plus everything grouped with them. */
export function withGroups(p: EditorProject, ids: Ids): Set<string> {
  const g = new Set(p.placements.filter((x) => ids.has(x.equipmentId) && x.groupId).map((x) => x.groupId));
  return new Set([...ids, ...p.placements.filter((x) => x.groupId && g.has(x.groupId)).map((x) => x.equipmentId)]);
}

/** Moves one end of a busbar to a position (x of a horizontal bar, y of a vertical one); the other end stays. */
export function resizeBar(p: EditorProject, id: string, end: "start" | "end", to: number): EditorProject {
  return editPlacements(p, new Set([id]), (x) => {
    const b = barBox(x), H = barHorizontal(x);
    let [a, z] = H ? [b.x1, b.x2] : [b.y1, b.y2];
    if (end === "end") z = Math.max(a + 40, to); else a = Math.min(z - 40, to);
    return { ...x, len: z - a, [H ? "x" : "y"]: (a + z) / 2 };
  });
}

/* --------------------------------------------- copy and paste -------------------------------------------- */
export interface Clip { equipment: Equipment[]; placements: Placement[]; connections: Connection[] }
export const copy = (p: EditorProject, ids: Ids): Clip => ({
  equipment: p.equipment.filter((e) => ids.has(e.id)), placements: p.placements.filter((x) => ids.has(x.equipmentId)),
  connections: p.connections.filter((c) => ids.has(c.a.equipmentId) && ids.has(c.b.equipmentId)),
});

/** New ids, next free tags; connections between the copied items are kept. */
export function paste(p: EditorProject, clip: Clip, sheetId: string, dx: number, dy: number): { project: EditorProject; ids: Set<string> } {
  const now = nowIso(), id = new Map(clip.equipment.map((e) => [e.id, newId()])), groups = new Map<string, string>();
  const tags = new Set(p.equipment.map((e) => e.tag));
  const equipment = clip.equipment.map((e) => {
    const tag = tags.has(e.tag) ? nextTag(tags, stemOf(e.tag, e.type)) : e.tag;
    tags.add(tag);
    return { ...e, id: id.get(e.id)!, tag, props: { ...e.props }, createdAt: now, modifiedAt: now };
  });
  const placements = clip.placements.map((x) => {
    if (x.groupId && !groups.has(x.groupId)) groups.set(x.groupId, newId());
    return { ...x, equipmentId: id.get(x.equipmentId)!, sheetId, x: x.x + dx, y: x.y + dy, layerId: p.layers.some((l) => l.id === x.layerId) ? x.layerId : p.layers[0].id, ...(x.groupId ? { groupId: groups.get(x.groupId)! } : {}) };
  });
  const connections = clip.connections.map((c) => ({ id: newId(), a: { ...c.a, equipmentId: id.get(c.a.equipmentId)! }, b: { ...c.b, equipmentId: id.get(c.b.equipmentId)! } }));
  return { project: touch({ ...p, equipment: [...p.equipment, ...equipment], placements: [...p.placements, ...placements], connections: [...p.connections, ...connections] }), ids: new Set(id.values()) };
}

/* ------------------------------------------ data, layers and sheets --------------------------------------- */
export function editEquipment(p: EditorProject, id: string, patch: Partial<Pick<Equipment, "tag" | "name" | "voltageKv" | "props">>): EditorProject {
  const now = nowIso();
  return { ...p, modifiedAt: now, equipment: p.equipment.map((e) => { if (e.id !== id) return e; const n = { ...e, ...patch, modifiedAt: now }; if (n.voltageKv === undefined) delete n.voltageKv; return n; }) };
}
export const setLayer = (p: EditorProject, ids: Ids, layerId: string) => editPlacements(p, ids, (x) => ({ ...x, layerId }));

/** Moves items to another sheet with their data and ids; wires to items left behind are removed (`cut` counts them). */
export function moveToSheet(p: EditorProject, ids: Ids, sheetId: string): { project: EditorProject; cut: number } {
  const stay = p.connections.filter((c) => ids.has(c.a.equipmentId) === ids.has(c.b.equipmentId));
  return { project: editPlacements({ ...p, connections: stay }, ids, (x) => ({ ...x, sheetId })), cut: p.connections.length - stay.length };
}
export const addSheet = (p: EditorProject): { project: EditorProject; id: string } => { const id = newId(); return { id, project: touch({ ...p, sheets: [...p.sheets, { id, name: `Sheet ${p.sheets.length + 1}`, size: p.sheets[p.sheets.length - 1].size }] }) }; };
/** Removes a sheet with everything on it (never the last one). */
export function removeSheet(p: EditorProject, id: string): EditorProject {
  if (p.sheets.length < 2) return p;
  const q = remove(p, new Set(p.placements.filter((x) => x.sheetId === id).map((x) => x.equipmentId)));
  return touch({ ...q, sheets: q.sheets.filter((s) => s.id !== id) });
}

/* ------------------------------------------------- checks ------------------------------------------------- */
export interface Problem { equipmentId: string; text: string }
/** The basic checks of Phase 1: a repeated or missing tag, and two voltages on one connection. */
export function problems(p: EditorProject): Problem[] {
  const out: Problem[] = [], seen = new Map<string, number>();
  for (const e of p.equipment) seen.set(e.tag.trim(), (seen.get(e.tag.trim()) ?? 0) + 1);
  for (const e of p.equipment) {
    if (!e.tag.trim()) out.push({ equipmentId: e.id, text: `${typeDef(e.type)?.name ?? e.type} has no tag` });
    else if (seen.get(e.tag.trim())! > 1) out.push({ equipmentId: e.id, text: `Tag ${e.tag} is used ${seen.get(e.tag.trim())} times` });
  }
  const { equipment } = lookup(p);
  for (const c of p.connections) {
    const a = equipment.get(c.a.equipmentId)!, b = equipment.get(c.b.equipmentId)!;
    if (kindOf(a, c.a.term) !== "power") continue;
    const va = termVoltage(a, c.a.term), vb = termVoltage(b, c.b.term);
    if (va && vb && Math.abs(va - vb) > 1e-9) out.push({ equipmentId: b.id, text: `${a.tag} (${va} kV) is connected to ${b.tag} (${vb} kV)` });
  }
  return out;
}

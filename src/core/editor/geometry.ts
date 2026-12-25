import { isBar, typeDef, type TermKind } from "./library";
import type { Connection, EditorProject, Equipment, Placement } from "./model";

export interface Pt { x: number; y: number }
export interface TermPoint extends Pt { dx: number; dy: number; kind: TermKind; term: string }
export interface Box { x1: number; y1: number; x2: number; y2: number }

/** Turns a point about the origin by a multiple of 90 degrees (clockwise on screen, as SVG does). */
export function turn(x: number, y: number, rot: number): Pt {
  if (rot === 90) return { x: -y || 0, y: x };
  if (rot === 180) return { x: -x || 0, y: -y || 0 };
  if (rot === 270) return { x: y, y: -x || 0 };
  return { x, y };
}

/** Terminals of a placed item, in sheet coordinates (none for a busbar: it takes connections anywhere). */
export function termPoints(type: string, pl: Placement): TermPoint[] {
  return (typeDef(type)?.terms ?? []).map((t) => {
    const p = turn(t.x, t.y, pl.rot), d = turn(t.dx, t.dy, pl.rot);
    return { x: pl.x + p.x, y: pl.y + p.y, dx: d.x, dy: d.y, kind: t.kind, term: t.id };
  });
}

export const barHorizontal = (pl: Placement) => pl.rot === 0 || pl.rot === 180;
export const DEFAULT_BAR = 400;

export function barBox(pl: Placement): Box {
  const h = (pl.len ?? DEFAULT_BAR) / 2;
  return barHorizontal(pl) ? { x1: pl.x - h, y1: pl.y, x2: pl.x + h, y2: pl.y } : { x1: pl.x, y1: pl.y - h, x2: pl.x, y2: pl.y + h };
}

export function boxOf(type: string, pl: Placement): Box {
  if (isBar(type)) { const b = barBox(pl); return { x1: b.x1 - 4, y1: b.y1 - 4, x2: b.x2 + 4, y2: b.y2 + 4 }; }
  const d = typeDef(type);
  const [w, h] = barHorizontal(pl) ? [d?.hw ?? 10, d?.hh ?? 10] : [d?.hh ?? 10, d?.hw ?? 10];
  return { x1: pl.x - w, y1: pl.y - h, x2: pl.x + w, y2: pl.y + h };
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export function nearestOnBar(pl: Placement, p: Pt): Pt {
  const b = barBox(pl);
  return { x: clamp(p.x, b.x1, b.x2), y: clamp(p.y, b.y1, b.y2) };
}

type Dir = Pt & { dx: number; dy: number };
/** The point where a wire to `p` leaves a busbar. It follows the feeder, so a feeder moved along the bar stays straight. */
function tap(pl: Placement, p: Pt): Dir {
  const q = nearestOnBar(pl, p);
  const horizontal = barHorizontal(pl);
  const off = horizontal ? p.y - q.y : p.x - q.x;
  if (Math.abs(off) < 1) return { ...q, dx: horizontal ? Math.sign(p.x - q.x) : 0, dy: horizontal ? 0 : Math.sign(p.y - q.y) }; // in line with the bar: leaves from its end
  return { ...q, dx: horizontal ? 0 : Math.sign(off), dy: horizontal ? Math.sign(off) : 0 };
}

export interface Lookup { equipment: Map<string, Equipment>; placement: Map<string, Placement> }
const cache = new WeakMap<EditorProject, Lookup>();
export function lookup(p: EditorProject): Lookup {
  let l = cache.get(p);
  if (!l) { l = { equipment: new Map(p.equipment.map((e) => [e.id, e])), placement: new Map(p.placements.map((x) => [x.equipmentId, x])) }; cache.set(p, l); }
  return l;
}

export interface Wire { pts: Pt[]; kind: TermKind; /** Points on a busbar, drawn as a dot. */ taps: Pt[] }

export function wireOf(p: EditorProject, c: Connection): Wire | null {
  const { equipment, placement } = lookup(p);
  const ea = equipment.get(c.a.equipmentId), eb = equipment.get(c.b.equipmentId);
  const pa = placement.get(c.a.equipmentId), pb = placement.get(c.b.equipmentId);
  if (!ea || !eb || !pa || !pb) return null;
  const barA = isBar(ea.type), barB = isBar(eb.type);
  let a: Dir, b: Dir, kind: TermKind = "power";
  if (barA && barB) {
    const A = barBox(pa), B = barBox(pb);
    const mid = (a1: number, a2: number, b1: number, b2: number) => (Math.max(a1, b1) + Math.min(a2, b2)) / 2;
    const m = { x: mid(A.x1, A.x2, B.x1, B.x2), y: mid(A.y1, A.y2, B.y1, B.y2) };
    a = tap(pa, nearestOnBar(pb, m)); b = tap(pb, a);
  } else {
    const ta = barA ? undefined : termPoints(ea.type, pa).find((t) => t.term === c.a.term);
    const tb = barB ? undefined : termPoints(eb.type, pb).find((t) => t.term === c.b.term);
    if ((!barA && !ta) || (!barB && !tb)) return null;
    a = ta ?? tap(pa, tb!); b = tb ?? tap(pb, ta!);
    kind = (ta ?? tb)!.kind;
  }
  const taps = [barA ? { x: a.x, y: a.y } : null, barB ? { x: b.x, y: b.y } : null].filter((q): q is Pt => q !== null);
  return { pts: route(a, b), kind, taps };
}

const STUB = 10;
/** Right-angled path between two terminals. */
export function route(a: Dir, b: Dir): Pt[] {
  const A = { x: a.x, y: a.y }, B = { x: b.x, y: b.y };
  const av = a.dy !== 0, bv = b.dy !== 0;
  let mid: Pt[];
  if (av && bv) {
    if (A.x === B.x && (B.y - A.y) * a.dy >= 0) mid = [];
    else if ((B.y - A.y) * a.dy > 0 && (A.y - B.y) * b.dy > 0) { const y = (A.y + B.y) / 2; mid = [{ x: A.x, y }, { x: B.x, y }]; }
    else {
      const y1 = A.y + a.dy * STUB, y2 = B.y + b.dy * STUB;
      if (a.dy === b.dy) { const y = a.dy > 0 ? Math.max(y1, y2) : Math.min(y1, y2); mid = [{ x: A.x, y }, { x: B.x, y }]; }
      else { const x = Math.abs(A.x - B.x) < 40 ? Math.max(A.x, B.x) + 40 : (A.x + B.x) / 2; mid = [{ x: A.x, y: y1 }, { x, y: y1 }, { x, y: y2 }, { x: B.x, y: y2 }]; }
    }
  } else if (!av && !bv) {
    if (A.y === B.y) mid = [];
    else if ((B.x - A.x) * a.dx > 0) { const x = (A.x + B.x) / 2; mid = [{ x, y: A.y }, { x, y: B.y }]; }
    else { const x = A.x + a.dx * STUB, y = (A.y + B.y) / 2, x2 = B.x + b.dx * STUB; mid = [{ x, y: A.y }, { x, y }, { x: x2, y }, { x: x2, y: B.y }]; }
  } else mid = [av ? { x: A.x, y: B.y } : { x: B.x, y: A.y }];
  const pts = [A, ...mid, B].filter((q, i, all) => i === 0 || q.x !== all[i - 1].x || q.y !== all[i - 1].y);
  return pts.length === 1 ? [A, B] : pts;
}

export const pathD = (pts: Pt[]) => pts.map((q, i) => `${i ? "L" : "M"}${q.x} ${q.y}`).join("");

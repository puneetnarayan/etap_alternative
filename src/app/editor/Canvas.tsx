"use client";

import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as PE } from "react";
import {
  autoConnect, barBox, barHorizontal, boxOf, connect, DARK, frameSvg, GRID, isBar, itemSvg, LIGHT, lookup, move, nearestOnBar, pathD, resizeBar, sheetUnits, snapTo, termPoints, typeDef, wireOf, wireSvg,
  withGroups, type Colors, type EditorProject, type End, type Equipment, type Placement, type Pt, type SymbolStyle,
} from "@/core/editor";

export interface View { x: number; y: number; k: number }
export interface Selection { items: ReadonlySet<string>; wires: ReadonlySet<string> }
export const NONE: Selection = { items: new Set(), wires: new Set() };
export type Tool = { kind: "select" } | { kind: "wire" } | { kind: "place"; type: string; drag?: boolean };

const Item = memo(function Item({ e, pl, style, dark, selected, locked }: { e: Equipment; pl: Placement; style: SymbolStyle; dark: boolean; selected: boolean; locked: boolean }) {
  const html = useMemo(() => itemSvg(e, pl, style, dark ? DARK : LIGHT), [e, pl, style, dark]);
  const b = boxOf(e.type, pl), bar = isBar(e.type) ? barBox(pl) : null;
  return (
    <g className={`eq${selected ? " sel" : ""}`} data-eq={locked ? undefined : e.id} data-tag={e.tag} opacity={locked ? 0.55 : undefined} pointerEvents={locked ? "none" : undefined}>
      <rect x={b.x1 - 3} y={b.y1 - 3} width={b.x2 - b.x1 + 6} height={b.y2 - b.y1 + 6} rx={3} fill="transparent" stroke={selected ? "var(--sel)" : "none"} strokeWidth={1.4} strokeDasharray={pl.groupId ? "4 3" : undefined} />
      <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: html }} />
      {termPoints(e.type, pl).map((t) => <circle key={t.term} className="term" data-term={t.term} cx={t.x} cy={t.y} r={4.5} strokeWidth={1} />)}
      {bar && selected && (["start", "end"] as const).map((k) => (
        <rect key={k} data-barend={k} x={(k === "start" ? bar.x1 : bar.x2) - 5} y={(k === "start" ? bar.y1 : bar.y2) - 5} width={10} height={10} fill="var(--sel)" stroke="#fff" style={{ cursor: barHorizontal(pl) ? "ew-resize" : "ns-resize" }} />
      ))}
    </g>
  );
});

const WireLine = memo(function WireLine({ id, d, html, selected }: { id: string; d: string; html: string; selected: boolean }) {
  return (
    <g data-wire={id} style={{ cursor: "pointer" }}>
      {selected && <path d={d} fill="none" stroke="var(--sel)" strokeWidth={5} opacity={0.45} />}
      <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: html }} />
      <path d={d} fill="none" stroke="transparent" strokeWidth={9} />
    </g>
  );
});

type Act =
  | { kind: "pan"; sx: number; sy: number; v: View }
  | { kind: "marquee"; from: Pt; to: Pt; base: Selection }
  | { kind: "move"; from: Pt; ids: ReadonlySet<string>; next: EditorProject; moved: boolean; click?: string }
  | { kind: "wire"; from: End; at: Pt; to: Pt }
  | { kind: "bar"; id: string; end: "start" | "end"; next: EditorProject };

export interface CanvasProps {
  project: EditorProject; sheetId: string; style: SymbolStyle; dark: boolean; grid: boolean; snap: boolean;
  view: View; setView: (f: (v: View) => View) => void;
  selection: Selection; setSelection: (s: Selection) => void;
  tool: Tool; setTool: (t: Tool) => void;
  apply: (p: EditorProject, message?: string, warn?: boolean) => void;
  place: (type: string, x: number, y: number) => void;
  say: (text: string, warn?: boolean) => void;
  onMenu: (x: number, y: number) => void;
  onPointer: (p: Pt | null) => void;
}

export default function Canvas(p: CanvasProps) {
  const { project, sheetId, view } = p;
  const svg = useRef<SVGSVGElement>(null);
  const [act, setActState] = useState<Act | null>(null);
  const actRef = useRef<Act | null>(null); // the handlers read this one: two events can arrive before React draws again
  const setAct = (a: Act | null) => { actRef.current = a; setActState(a); };
  const [ghost, setGhost] = useState<Pt | null>(null);
  const space = useRef(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const { setView } = p;

  const toSheet = (e: { clientX: number; clientY: number }): Pt => { const r = svg.current!.getBoundingClientRect(), v = viewRef.current; return { x: (e.clientX - r.left - v.x) / v.k, y: (e.clientY - r.top - v.y) / v.k }; };
  const step = p.snap ? GRID : 1;

  useEffect(() => { // not a React handler: the page must not scroll or zoom, so the listener cannot be passive
    const el = svg.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top;
      setView((v) => zoomAt(v, Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.0025), cx, cy));
    };
    const key = (e: KeyboardEvent) => { if (e.code === "Space") space.current = e.type === "keydown"; };
    el.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key); window.addEventListener("keyup", key);
    return () => { el.removeEventListener("wheel", wheel); window.removeEventListener("keydown", key); window.removeEventListener("keyup", key); };
  }, [setView]);

  const layers = useMemo(() => new Map(project.layers.map((l) => [l.id, l])), [project.layers]);
  const shown = act?.kind === "move" || act?.kind === "bar" ? act.next : project;
  const L = lookup(shown);
  const placed = shown.placements.filter((x) => x.sheetId === sheetId && layers.get(x.layerId)?.visible);
  const visible = new Set(placed.map((x) => x.equipmentId));
  const wires = shown.connections.filter((c) => visible.has(c.a.equipmentId) && visible.has(c.b.equipmentId));
  const usable = placed.filter((x) => !layers.get(x.layerId)?.locked);
  const sheet = project.sheets.find((s) => s.id === sheetId)!;
  const size = sheetUnits(sheet);
  const colors: Colors = p.dark ? DARK : LIGHT;
  const frame = useMemo(() => frameSvg(project, sheet, colors), [project, sheet, colors]);

  /** The terminal or busbar under a point, if any. Terminals win over busbars. */
  function endAt(q: Pt, except?: string): { end: End; at: Pt } | null {
    const r = Math.max(9, 11 / view.k);
    let best: { end: End; at: Pt; d: number } | null = null;
    for (const x of usable) {
      if (x.equipmentId === except) continue;
      const e = L.equipment.get(x.equipmentId)!;
      if (isBar(e.type)) continue;
      for (const t of termPoints(e.type, x)) { const d = Math.hypot(t.x - q.x, t.y - q.y); if (d <= r && (!best || d < best.d)) best = { end: { equipmentId: e.id, term: t.term }, at: { x: t.x, y: t.y }, d }; }
    }
    if (best) return best;
    for (const x of usable) {
      if (x.equipmentId === except || !isBar(L.equipment.get(x.equipmentId)!.type)) continue;
      const n = nearestOnBar(x, q);
      if (Math.hypot(n.x - q.x, n.y - q.y) <= r) return { end: { equipmentId: x.equipmentId, term: "bar" }, at: n };
    }
    return null;
  }

  function down(e: PE<SVGSVGElement>) {
    if (actRef.current) return;
    svg.current!.focus({ preventScroll: true }); // leaves an open field, which saves what was typed in it
    const q = toSheet(e), hit = e.target as Element;
    const capture = () => svg.current!.setPointerCapture(e.pointerId);
    if (e.button === 1 || (e.button === 0 && space.current)) { e.preventDefault(); capture(); setAct({ kind: "pan", sx: e.clientX, sy: e.clientY, v: view }); return; }
    const id = hit.closest("[data-eq]")?.getAttribute("data-eq") ?? undefined;
    const wire = hit.closest("[data-wire]")?.getAttribute("data-wire") ?? undefined;
    if (e.button === 2) {
      if (id && !p.selection.items.has(id)) p.setSelection({ items: withGroups(project, new Set([id])), wires: new Set() });
      else if (wire && !p.selection.wires.has(wire)) p.setSelection({ items: new Set(), wires: new Set([wire]) });
      return;
    }
    if (e.button !== 0) return;
    if (p.tool.kind === "place") { p.place(p.tool.type, snapTo(q.x, step), snapTo(q.y, step)); return; }
    capture();
    const bar = hit.closest("[data-barend]")?.getAttribute("data-barend") as "start" | "end" | null | undefined;
    if (bar && id && p.tool.kind !== "wire") { setAct({ kind: "bar", id, end: bar, next: project }); return; }
    if (p.tool.kind === "wire" || hit.closest("[data-term]")) {
      const s = endAt(q);
      if (s) setAct({ kind: "wire", from: s.end, at: s.at, to: q });
      else p.say("Start a wire on a terminal or a busbar.", true);
      return;
    }
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    if (id) {
      const own = e.altKey ? new Set([id]) : withGroups(project, new Set([id])); // Alt picks one item out of a group
      if (add) {
        const items = new Set(p.selection.items);
        const drop = items.has(id);
        for (const i of own) if (drop) items.delete(i); else items.add(i);
        p.setSelection({ items, wires: p.selection.wires });
        return;
      }
      const already = p.selection.items.has(id) && !e.altKey;
      const ids = already ? p.selection.items : own;
      if (!already) p.setSelection({ items: own, wires: new Set() });
      setAct({ kind: "move", from: q, ids, next: project, moved: false, click: already ? id : undefined });
      return;
    }
    if (wire) { const wires = new Set(add ? p.selection.wires : []); if (wires.has(wire)) wires.delete(wire); else wires.add(wire); p.setSelection({ items: add ? p.selection.items : new Set(), wires }); return; }
    if (!add) p.setSelection(NONE);
    setAct({ kind: "marquee", from: q, to: q, base: add ? p.selection : NONE });
  }

  function moveTo(e: PE<SVGSVGElement>) {
    const q = toSheet(e), a = actRef.current;
    p.onPointer(q);
    if (p.tool.kind === "place") { setGhost({ x: snapTo(q.x, step), y: snapTo(q.y, step) }); return; }
    if (!a) return;
    if (a.kind === "pan") setView(() => ({ ...a.v, x: a.v.x + e.clientX - a.sx, y: a.v.y + e.clientY - a.sy }));
    else if (a.kind === "marquee") {
      setAct({ ...a, to: q });
      const x1 = Math.min(a.from.x, q.x), x2 = Math.max(a.from.x, q.x), y1 = Math.min(a.from.y, q.y), y2 = Math.max(a.from.y, q.y);
      const inside = usable.filter((x) => { const b = boxOf(L.equipment.get(x.equipmentId)!.type, x); return b.x1 >= x1 && b.x2 <= x2 && b.y1 >= y1 && b.y2 <= y2; }).map((x) => x.equipmentId);
      p.setSelection({ items: new Set([...a.base.items, ...withGroups(project, new Set(inside))]), wires: a.base.wires });
    } else if (a.kind === "move") {
      const dx = snapTo(q.x - a.from.x, step), dy = snapTo(q.y - a.from.y, step);
      if (!a.moved && Math.hypot(q.x - a.from.x, q.y - a.from.y) * view.k < 4) return; // a click with a shaking hand is not a move
      setAct({ ...a, moved: true, next: move(project, a.ids, dx, dy) });
    } else if (a.kind === "wire") setAct({ ...a, to: q });
    else { const x = L.placement.get(a.id); if (x) setAct({ ...a, next: resizeBar(project, a.id, a.end, snapTo(barHorizontal(x) ? q.x : q.y, step)) }); }
  }

  function up(e: PE<SVGSVGElement>) {
    const a = actRef.current;
    if (!a) return;
    setAct(null);
    if (a.kind === "move") {
      if (!a.moved) { if (a.click) p.setSelection({ items: withGroups(project, new Set([a.click])), wires: new Set() }); return; }
      if (a.next === project) return;
      const r = autoConnect(a.next, a.ids);
      p.apply(r.project, r.warning ?? (r.made ? `Connected ${r.made} terminal${r.made > 1 ? "s" : ""}.` : undefined), !!r.warning);
    } else if (a.kind === "bar") { const r = autoConnect(a.next, new Set([a.id])); p.apply(r.project, r.warning, !!r.warning); }
    else if (a.kind === "wire") {
      const t = endAt(toSheet(e), a.from.equipmentId);
      if (!t) { p.say("No connection made: release on a terminal or a busbar.", true); return; }
      const r = connect(project, a.from, t.end);
      if (r.error) p.say(r.error, true);
      else p.apply(r.project, r.warning ?? "Connected.", !!r.warning);
    }
  }

  // Escape stops whatever is under way and leaves the project as it was.
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setAct(null); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  // An item dragged out of the library: drawn while the button is held, placed where it is released.
  const dragging = p.tool.kind === "place" && p.tool.drag ? p.tool.type : null;
  const live = useRef(p);
  live.current = p;
  useEffect(() => {
    if (!dragging) return;
    const inside = (e: PointerEvent) => { const r = svg.current!.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
    const at = (e: PointerEvent) => { const q = toSheet(e), s = live.current.snap ? GRID : 1; return { x: snapTo(q.x, s), y: snapTo(q.y, s) }; };
    const mv = (e: PointerEvent) => setGhost(inside(e) ? at(e) : null);
    const end = (e: PointerEvent) => {
      const type = dragging;
      if (e.type === "pointerup" && inside(e)) { const q = at(e); live.current.place(type, q.x, q.y); live.current.setTool({ kind: "select" }); }
      else live.current.setTool(e.type === "pointerup" ? { kind: "place", type } : { kind: "select" }); // released on the library: click-to-place
    };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", end); window.addEventListener("pointercancel", end);
    return () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", end); window.removeEventListener("pointercancel", end); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging]);
  useEffect(() => { if (p.tool.kind !== "place") setGhost(null); }, [p.tool]);

  const ghostSvg = useMemo(() => {
    if (p.tool.kind !== "place") return "";
    const d = typeDef(p.tool.type)!;
    return itemSvg({ id: "ghost", type: d.type, tag: "", name: "", props: {}, createdAt: "", modifiedAt: "" }, { equipmentId: "ghost", sheetId: "", x: 0, y: 0, rot: 0, layerId: "", ...(isBar(d.type) ? { len: 400 } : {}) }, p.style, colors);
  }, [p.tool, p.style, colors]);
  const g = GRID * (view.k < 0.5 ? 10 : view.k < 1 ? 5 : 2);
  const target = act?.kind === "wire" ? endAt(act.to, act.from.equipmentId) : null;

  return (
    <svg
      ref={svg} tabIndex={0} role="application" aria-label="Drawing. Use the Explorer list to select equipment with the keyboard; arrow keys move the selection."
      className={p.tool.kind === "wire" || act?.kind === "wire" ? "wiring" : p.tool.kind === "place" ? "placing" : undefined}
      onPointerDown={down} onPointerMove={moveTo} onPointerUp={up} onPointerCancel={() => setAct(null)} onPointerLeave={() => { p.onPointer(null); if (!dragging) setGhost(null); }}
      onContextMenu={(e) => { e.preventDefault(); const r = svg.current!.getBoundingClientRect(); p.onMenu(e.clientX || r.left + 40, e.clientY || r.top + 40); }}
    >
      <defs><pattern id="ed-grid" width={g} height={g} patternUnits="userSpaceOnUse"><circle cx={g} cy={g} r={0.9 / Math.max(view.k, 0.4)} fill={colors.muted} opacity={0.45} /><circle cx={0} cy={0} r={0.9 / Math.max(view.k, 0.4)} fill={colors.muted} opacity={0.45} /></pattern></defs>
      <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
        <rect width={size.w} height={size.h} fill={colors.paper} />
        {p.grid && <rect width={size.w} height={size.h} fill="url(#ed-grid)" pointerEvents="none" />}
        <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: frame }} />
        {wires.map((c) => { const w = wireOf(shown, c); return w && <WireLine key={c.id} id={c.id} d={pathD(w.pts)} html={wireSvg(w, colors)} selected={p.selection.wires.has(c.id)} />; })}
        {placed.map((x) => <Item key={x.equipmentId} e={L.equipment.get(x.equipmentId)!} pl={x} style={p.style} dark={p.dark} selected={p.selection.items.has(x.equipmentId)} locked={!!layers.get(x.layerId)?.locked} />)}
        {act?.kind === "marquee" && <rect x={Math.min(act.from.x, act.to.x)} y={Math.min(act.from.y, act.to.y)} width={Math.abs(act.to.x - act.from.x)} height={Math.abs(act.to.y - act.from.y)} fill="var(--sel)" fillOpacity={0.12} stroke="var(--sel)" strokeWidth={1 / view.k} />}
        {act?.kind === "wire" && <><line x1={act.at.x} y1={act.at.y} x2={(target?.at ?? act.to).x} y2={(target?.at ?? act.to).y} stroke="var(--sel)" strokeWidth={2} strokeDasharray="6 4" />{target && <circle cx={target.at.x} cy={target.at.y} r={8} fill="none" stroke="var(--sel)" strokeWidth={2.5} />}</>}
        {ghost && ghostSvg && <g opacity={0.6} pointerEvents="none" transform={`translate(${ghost.x} ${ghost.y})`} dangerouslySetInnerHTML={{ __html: ghostSvg }} />}
      </g>
    </svg>
  );
}

export function zoomAt(v: View, f: number, cx: number, cy: number): View {
  const k = Math.max(0.1, Math.min(6, v.k * f));
  return { k, x: cx - ((cx - v.x) / v.k) * k, y: cy - ((cy - v.y) / v.k) * k };
}

"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { SldSvg } from "@/core";

export type Zoom = number | "fit";

/** A drawing in a box: fitted to it, or at a zoom with scrolling. Drag moves it. `picked` rows are marked and `row` is kept in view. */
export default function DrawingBox({ drawing, zoom, setZoom, picked = [], onPick, style }: { drawing: SldSvg; zoom: Zoom; setZoom: (z: Zoom) => void; picked?: number[]; onPick?: (row: number) => void; style: CSSProperties }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const fit = size.w ? Math.min(size.w / drawing.width, size.h / drawing.height, 1.6) : 0;
  const k = zoom === "fit" ? fit : zoom;
  const now = useRef(k); now.current = k;
  const set = useRef(setZoom); set.current = setZoom;
  useEffect(() => {
    const el = box.current!, f = () => setSize({ w: el.offsetWidth - 4, h: el.offsetHeight - 4 }), o = new ResizeObserver(f);
    const wheel = (e: WheelEvent) => { if (!e.ctrlKey) return; e.preventDefault(); set.current(Math.min(4, Math.max(0.1, now.current * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))); };
    o.observe(el); f(); el.addEventListener("wheel", wheel, { passive: false });
    return () => { o.disconnect(); el.removeEventListener("wheel", wheel); };
  }, []);
  const row = picked[0];
  useEffect(() => {
    const b = box.current, g = row === undefined ? null : b?.querySelector(`[data-row="${row}"] .hit`);
    if (!b || !g || zoom === "fit") return;
    const r = g.getBoundingClientRect(), o = b.getBoundingClientRect();
    b.scrollTo({ left: b.scrollLeft + r.left - o.left - (o.width - r.width) / 2, top: b.scrollTop + r.top - o.top - 60 });
  }, [row, drawing, zoom]);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const moved = useRef(false);
  return (
    <div ref={box} className="dbox" style={{ overflow: zoom === "fit" ? "hidden" : "auto", background: "#fff", display: "flex", ...style }}
      onPointerDown={(e) => { if (e.pointerType === "mouse" && e.button === 0) drag.current = { x: e.clientX, y: e.clientY, moved: false }; moved.current = false; }}
      onPointerMove={(e) => { const d = drag.current; if (!d || !(e.buttons & 1)) return; if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return; d.moved = moved.current = true; box.current!.scrollBy(d.x - e.clientX, d.y - e.clientY); d.x = e.clientX; d.y = e.clientY; }}
      onPointerUp={() => { drag.current = null; }}
      onClick={(e) => { if (moved.current) return; const r = Number((e.target as Element).closest("[data-row]")?.getAttribute("data-row")); if (r) onPick?.(r); }}>
      <style>{`.dbox svg{display:block;width:100%;height:100%;user-select:none}${onPick ? `.dbox [data-row] .hit{pointer-events:all}.dbox [data-row]:not([data-row=block]):not([data-row=none]){cursor:pointer}${picked.slice(0, 50).map((r) => `.dbox [data-row="${r}"] .hit`).join(",") || ".x"}{fill:#D6E6F7;stroke:#4A86C5;stroke-width:1.5}` : ""}`}</style>
      {k > 0 && <div style={{ width: drawing.width * k, height: drawing.height * k, flexShrink: 0, margin: "auto" }} dangerouslySetInnerHTML={{ __html: drawing.svg }} />}
    </div>
  );
}

/** − 100 % + Fit */
export function ZoomButtons({ zoom, setZoom }: { zoom: Zoom; setZoom: (z: Zoom) => void }) {
  const z = zoom === "fit" ? 1 : zoom, b: CSSProperties = { padding: "0 8px" };
  return (
    <span role="group" aria-label="Zoom" style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
      <button type="button" aria-pressed={zoom === "fit"} onClick={() => setZoom("fit")} style={{ ...b, background: zoom === "fit" ? "#B5EAD7" : "#fff" }}>Fit</button>
      <button type="button" aria-label="Zoom out" onClick={() => setZoom(Math.max(0.1, z / 1.25))} style={b}>−</button>
      <button type="button" aria-pressed={zoom === 1} title="Actual size. Ctrl + wheel also zooms." onClick={() => setZoom(1)} style={{ ...b, background: zoom === 1 ? "#B5EAD7" : "#fff" }}>{zoom === "fit" ? "100 %" : `${Math.round(z * 100)} %`}</button>
      <button type="button" aria-label="Zoom in" onClick={() => setZoom(Math.min(4, z * 1.25))} style={b}>+</button>
    </span>
  );
}

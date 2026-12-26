"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { boqMatrixTables, drawSet, equipmentLines, feederSchedule, fmtInt, fmtPct, type SldModel } from "@/core";
import { Tabs } from "../chrome";
import ShowFieldsButton from "../equipment/ShowFields";
import { HvPanel, SectionButtons, StyleButtons, type SldStyleState } from "./SldStyle";
import { pickedAt, type Picked } from "./FeederEdit";
import { BORDER, BoqMatrixView, FeederTable } from "./SldParts";

type Tab = "drawing" | "schedule" | "boq" | "notes";
type Transform = { s: number; x: number; y: number };
const ONE: Transform = { s: 1, x: 0, y: 0 };

export interface WorkspaceProps {
  st: SldStyleState;
  model: SldModel; levels: number[]; V: number; setVoltage: (v: number) => void;
  standbyOn: boolean; setStandbyOn: (on: boolean) => void;
  busy: boolean; status: { kind: "idle" | "busy" | "done" | "error"; text?: string };
  onPdf: () => void; onSchedule: (w: "breaker" | "load" | "equipment") => void; onSet: (index: number, kind: "svg" | "png") => void;
  notes: ReactNode;
  /** The bar and panel to change feeders, and what a click on a feeder does. */
  edit: ReactNode;
  onPick: (p: Picked) => void;
}

const toggle = (on: boolean) => ({
  position: "relative" as const, width: 30, height: 16, borderRadius: 8, background: on ? "#B5EAD7" : "#ddd", display: "inline-block", flexShrink: 0, verticalAlign: "middle",
  boxShadow: "inset 0 0 0 1px rgba(0,0,0,.08)",
});

/** View B: sets list on the left, zoom and pan in the middle (tabs: Drawing / Feeder schedule / BOQ matrix / Notes), options and downloads on the right. */
export default function SldWorkspace(p: WorkspaceProps) {
  const { model } = p;
  const { style, hv } = p.st;
  const [tab, setTab] = useState<Tab>("drawing");
  const [setIdx, setSetIdx] = useState(model.sets[0]?.index ?? 1);
  const [t, setT] = useState<Transform>(ONE);
  const view = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const press = useRef<{ x: number; y: number; on: Picked } | null>(null); // a press that does not move is a click on a feeder
  const set = model.sets.find((x) => x.index === setIdx) ?? model.sets[0];
  const section = set ? p.st.sectionOf(set.index) : undefined;
  useEffect(() => { setT(ONE); }, [setIdx, p.standbyOn, style, section]);
  useEffect(() => { if (!model.sets.some((x) => x.index === setIdx)) setSetIdx(model.sets[0]?.index ?? 1); }, [model, setIdx]);

  const svg = useMemo(() => (set ? drawSet(model, set, { standbyOn: p.standbyOn, style, hv, section }).svg : ""), [model, set, p.standbyOn, style, hv, section]);
  const sched = useMemo(() => (set ? feederSchedule(set) : []), [set]);
  const boq = useMemo(() => (tab === "boq" ? boqMatrixTables(model, equipmentLines(model)) : null), [tab, model]);

  // Wheel zoom about the cursor (a non-passive listener, so that the page does not scroll).
  useEffect(() => {
    const el = view.current;
    if (!el || tab !== "drawing") return;
    const w = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", w, { passive: false });
    return () => el.removeEventListener("wheel", w);
  }, [tab, setIdx]);
  function zoomAt(f: number, cx: number, cy: number) {
    setT((o) => { const s = Math.min(8, Math.max(0.25, o.s * f)); const k = s / o.s; return { s, x: cx - (cx - o.x) * k, y: cy - (cy - o.y) * k }; });
  }
  const zoomCentre = (f: number) => { const r = view.current?.getBoundingClientRect(); zoomAt(f, (r?.width ?? 0) / 2, (r?.height ?? 0) / 2); };
  const step = (d: number) => { const i = model.sets.findIndex((x) => x.index === setIdx); const n = model.sets[Math.min(model.sets.length - 1, Math.max(0, i + d))]; if (n) setSetIdx(n.index); };

  const tabs: { key: Tab; label: string }[] = [
    { key: "drawing", label: "Drawing" }, { key: "schedule", label: `Feeder schedule (${sched.length})` }, { key: "boq", label: "BOQ matrix" }, { key: "notes", label: "Notes and legend" },
  ];
  const panel = { background: "#fff", border: "1px solid #E1E0D9", borderRadius: 10, padding: 10, boxShadow: "0 1px 3px rgba(0,0,0,.06)" };
  const row = { display: "flex", alignItems: "center", gap: 8, padding: "6px 0", borderBottom: "1px solid #eee", cursor: "pointer" };

  return (
    <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
      <aside aria-label="Sets" style={{ width: 150, flexShrink: 0 }}>
        <div style={{ fontSize: 10.5, letterSpacing: 0.6, textTransform: "uppercase", color: "#898781", marginBottom: 4 }}>Sets ({model.sets.length})</div>
        {model.sets.map((x) => (
          <button key={x.index} type="button" onClick={() => setSetIdx(x.index)} aria-pressed={x.index === set?.index}
            style={{ display: "block", width: "100%", textAlign: "left", marginBottom: 6, background: "#fff", border: "1px solid #d6d5cd", borderRadius: 6, padding: 6, outline: x.index === set?.index ? "2px solid #4A86C5" : "none" }}>
            <b>Set {x.index}</b><br /><span style={{ fontSize: 11 }}>{x.size} TR · {fmtPct((x.kva / x.capacityKva) * 100)} %</span><br /><span style={{ fontSize: 11, color: "#898781" }}>{fmtInt(x.kva)} / {fmtInt(x.capacityKva)} kVA</span>
          </button>
        ))}
      </aside>

      <div style={{ flex: 1, minWidth: 0 }}>
        <Tabs tabs={tabs} value={tab} onChange={setTab} />
        {p.edit}
        {tab === "drawing" && set && (
          <>
            <div style={{ display: "flex", gap: 6, alignItems: "center", background: "#F3F3F1", border: "1px solid #E1E0D9", borderRadius: 8, padding: "4px 8px", marginBottom: 6, flexWrap: "wrap" }}>
              <button type="button" aria-label="Zoom out" onClick={() => zoomCentre(1 / 1.25)}>−</button>
              <span style={{ minWidth: 48, textAlign: "center" }} aria-live="polite">{Math.round(t.s * 100)} %</span>
              <button type="button" aria-label="Zoom in" onClick={() => zoomCentre(1.25)}>＋</button>
              <button type="button" onClick={() => setT(ONE)} title="Fit the drawing to the view">⤢ Fit</button>
              <span style={{ fontSize: 12, color: "#898781" }}>Scroll to zoom, drag to move. 100 % = fitted to the view.</span>
              <span style={{ flex: 1 }} />
              <button type="button" onClick={() => step(-1)} aria-label="Previous set">◀</button>
              <span>Set {set.index} / {model.sets.length}</span>
              <button type="button" onClick={() => step(1)} aria-label="Next set">▶</button>
              <button type="button" onClick={() => p.onSet(set.index, "svg")}>SVG</button>
              <button type="button" onClick={() => p.onSet(set.index, "png")}>PNG (2x)</button>
            </div>
            <p style={{ margin: "0 0 6px", fontSize: 13 }}>
              Set {set.index}: {set.size} transformers, load {fmtInt(set.kva)} kVA of {fmtInt(set.capacityKva)} kVA capacity ({fmtPct((set.kva / set.capacityKva) * 100)} %)
              {p.standbyOn && <> — with standby {fmtInt(set.kvaWithStandby)} kVA: <b style={{ color: set.withinLimitWithStandby ? "#1E7B34" : "#b3261e" }}>{set.withinLimitWithStandby ? "within the limits" : "OVER the limits"}</b></>}
            </p>
            <style>{".sld-ws svg{display:block;width:100%;height:100%;pointer-events:none}"}</style>
            <div
              ref={view} className="sld-ws sld-edit" role="img" aria-label={`Single-line diagram, set ${set.index}`}
              onPointerDown={(e) => { press.current = { x: e.clientX, y: e.clientY, on: pickedAt(e.target) }; drag.current = { x: e.clientX, y: e.clientY }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
              onPointerMove={(e) => { const d = drag.current; if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; drag.current = { x: e.clientX, y: e.clientY }; setT((o) => ({ ...o, x: o.x + dx, y: o.y + dy })); }}
              onPointerUp={(e) => { drag.current = null; const d = press.current; press.current = null; if (d?.on && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) p.onPick(d.on); }}
              style={{ position: "relative", overflow: "hidden", background: "#fff", border: BORDER, borderRadius: 8, height: "calc(100dvh - var(--top, 34px) - 204px)", minHeight: 320, cursor: "grab", touchAction: "none" }}
            >
              <div style={{ position: "absolute", inset: 0, transformOrigin: "0 0", transform: `translate(${t.x}px, ${t.y}px) scale(${t.s})` }} dangerouslySetInnerHTML={{ __html: svg }} />
            </div>
          </>
        )}
        {tab === "schedule" && set && (
          <div>
            <p style={{ margin: "0 0 4px" }}>Feeder schedule of set {set.index} (choose the set in the list on the left).</p>
            <FeederTable sched={sched} rows={set.sections.flatMap((x) => x.feeders.map((f) => f.rowNumber))} onEdit={(row) => p.onPick({ kind: "row", row })} />
          </div>
        )}
        {tab === "boq" && boq && (
          <div>
            <p style={{ margin: "2px 0 8px", fontSize: 13 }}>Quantity by rating (columns), transformer set and bus section (rows). Standby feeders are included. Blank = 0. The same tables are in the equipment workbook (sheet &quot;BOQ matrix&quot;).</p>
            <BoqMatrixView tables={boq} />
          </div>
        )}
        {tab === "notes" && <div>{p.notes}</div>}
      </div>

      <aside aria-label="Options" style={{ ...panel, width: 270, flexShrink: 0 }}>
        <b>Options</b>
        <div style={{ margin: "4px 0" }}><div style={{ fontSize: 12, marginBottom: 3 }}>Drawing style</div><StyleButtons st={p.st} column /><div style={{ marginTop: 5 }}><ShowFieldsButton type="pmcc" /></div></div>
        {set && <SectionButtons st={p.st} set={set} />}
        <HvPanel st={p.st} />
        {p.levels.length > 1 && p.levels.map((v) => (
          <label key={v} style={row}><input type="radio" name="ws-voltage" checked={p.V === v} onChange={() => p.setVoltage(v)} /> {v} V</label>
        ))}
        <label style={row} title="Standby (S) feeders are always drawn but do not count in the sizing. ON: each standby replaces its working duty partner (the partner is off), and each section and set is re-checked.">
          <input type="checkbox" role="switch" checked={p.standbyOn} onChange={(e) => p.setStandbyOn(e.target.checked)} style={{ position: "absolute", opacity: 0, width: 0 }} />
          <span aria-hidden style={toggle(p.standbyOn)}><span style={{ position: "absolute", top: 2, left: p.standbyOn ? 16 : 2, width: 12, height: 12, borderRadius: 6, background: "#fff" }} /></span>
          Standby feeders ON (check only)
        </label>
        <div style={{ fontSize: 10.5, letterSpacing: 0.6, textTransform: "uppercase", color: "#898781", margin: "10px 0 4px" }}>Downloads</div>
        <div style={{ display: "grid", gap: 6 }}>
          <button type="button" disabled={p.busy} onClick={p.onPdf}>PDF, all sets (A3)</button>
          <button type="button" disabled={p.busy} onClick={() => p.onSchedule("breaker")}>Breaker and CT schedule (Excel)</button>
          <button type="button" disabled={p.busy} onClick={() => p.onSchedule("load")}>Motor and feeder schedule (Excel)</button>
          <button type="button" disabled={p.busy} onClick={() => p.onSchedule("equipment")}>Panel schedule, equipment, BOQ (Excel)</button>
        </div>
        <div aria-live="polite" style={{ fontSize: 12, marginTop: 8 }}>
          {p.status.kind === "busy" && "Preparing the file…"}
          {p.status.kind === "done" && <>✔ Downloaded: <b>{p.status.text}</b></>}
          {p.status.kind === "error" && <span role="alert" style={{ color: "#b3261e" }}>{p.status.text}</span>}
        </div>
        {model.standbyCount > 0 && <div style={{ fontSize: 12, marginTop: 8 }}>{model.standbyCount} standby feeder{model.standbyCount > 1 ? "s" : ""}: drawn, not counted in the sizing.</div>}
      </aside>
    </div>
  );
}

"use client";

import { useEffect, useId, useMemo, useState } from "react";
import {
  CATEGORIES, itemSvg, LIBRARY, LIGHT, DARK, isBar, lookup, searchLibrary, typeDef, type EditorProject, type Equipment, type Problem, type SymbolStyle, type TypeDef,
} from "@/core/editor";

/** A field that keeps what is typed until Enter or leaving it, so one change is one undo step. Escape gives the old value back. */
export function Field({ label, value, onSave, unit, numeric, placeholder, positive }: { label: string; value: string; onSave: (v: string) => void; unit?: string; numeric?: boolean; placeholder?: string; positive?: boolean }) {
  const [draft, setDraft] = useState(value);
  const [bad, setBad] = useState(false);
  const hint = useId();
  useEffect(() => { setDraft(value); setBad(false); }, [value]);
  const save = () => {
    const v = draft.trim();
    if (v === value) { setDraft(value); setBad(false); return; }
    if (numeric && v !== "" && (!Number.isFinite(Number(v)) || Number(v) < 0 || (positive && Number(v) === 0))) { setBad(true); return; }
    setBad(false); onSave(v);
  };
  return (
    <div>
      <label className="f"><span>{label}{unit ? ` (${unit})` : ""}</span>
        <input value={draft} placeholder={placeholder} inputMode={numeric ? "decimal" : undefined} aria-invalid={bad || undefined} aria-describedby={bad ? hint : undefined} onChange={(e) => setDraft(e.target.value)} onBlur={save}
          onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") { setDraft(value); setBad(false); e.stopPropagation(); } }} />
      </label>
      {bad && <span id={hint} role="alert" className="warn">Enter a number{positive ? " above 0" : ""}. Not saved.</span>}
    </div>
  );
}

const Thumb = ({ d, style, dark }: { d: TypeDef; style: SymbolStyle; dark: boolean }) => {
  const c = dark ? DARK : LIGHT;
  return <svg viewBox="-32 -32 64 64" aria-hidden dangerouslySetInnerHTML={{ __html: d.draw({ ink: c.ink, paper: dark ? "#22282f" : "#fbfbf9", rot: 0, style }) }} />;
};

export function LibraryPanel(p: { style: SymbolStyle; dark: boolean; active?: string; canAdd: boolean; onPick: (type: string, drag: boolean) => void; onAdd: (type: string) => void }) {
  const [q, setQ] = useState("");
  const found = useMemo(() => searchLibrary(q), [q]);
  return (
    <div className="scroll">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${LIBRARY.length} symbols`} aria-label="Search the symbol library" />
      <p className="small mute">Drag to the drawing, or click and then click where it goes. <b>+</b> adds it connected to the selected item.</p>
      {CATEGORIES.map((c) => {
        const own = found.filter((d) => d.category === c);
        return own.length > 0 && (
          <details key={c} open><summary style={{ cursor: "pointer", fontWeight: 600, margin: "6px 0 2px" }}>{c} <span className="mute">({own.length})</span></summary>
            {own.map((d) => (
              <div className="lib" key={d.type}>
                <button type="button" title={d.name} aria-pressed={p.active === d.type} data-lib={d.type}
                  onPointerDown={(e) => { if (e.button === 0) { (e.target as Element).releasePointerCapture?.(e.pointerId); p.onPick(d.type, true); } }}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (p.canAdd) p.onAdd(d.type); else p.onPick(d.type, false); } }}>
                  <Thumb d={d} style={p.style} dark={p.dark} />{d.name}
                </button>
                <button type="button" className="plus" disabled={!p.canAdd} title={p.canAdd ? `Add ${d.name}, connected to the selected item` : "Select one item first"} aria-label={`Add ${d.name} connected`} onClick={() => p.onAdd(d.type)}>+</button>
              </div>
            ))}
          </details>
        );
      })}
      {found.length === 0 && <p>Nothing found.</p>}
    </div>
  );
}

export function ExplorerPanel({ project, selected, onGo }: { project: EditorProject; selected: ReadonlySet<string>; onGo: (id: string) => void }) {
  const [q, setQ] = useState("");
  const at = lookup(project).placement;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = project.equipment.filter((e) => { const s = `${e.tag} ${e.name} ${typeDef(e.type)?.name}`.toLowerCase(); return words.every((w) => s.includes(w)); }).sort((a, b) => a.tag.localeCompare(b.tag, "en", { numeric: true }));
  return (
    <div className="scroll">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tag, name or type" aria-label="Search equipment" />
      {project.sheets.map((s) => {
        const own = found.filter((e) => at.get(e.id)?.sheetId === s.id);
        return <section key={s.id}><h3>{s.name} <span className="mute">({own.length})</span></h3>{own.map((e) => <button type="button" className="row" key={e.id} aria-pressed={selected.has(e.id)} onClick={() => onGo(e.id)}><b>{e.tag || "(no tag)"}</b> <span className="mute">{e.name || typeDef(e.type)?.name}</span></button>)}</section>;
      })}
      {project.equipment.length === 0 && <p className="mute">No equipment yet. Pick a symbol in the Library.</p>}
    </div>
  );
}

export interface PanelActions {
  edit: (id: string, patch: Partial<Pick<Equipment, "tag" | "name" | "voltageKv" | "props">>) => void;
  setLayer: (layerId: string) => void; toSheet: (sheetId: string) => void; update: (f: (p: EditorProject) => EditorProject) => void; go: (id: string) => void; addLayer: () => void;
}

export function PropertiesPanel({ project, sheetId, items, wires, problems, act }: { project: EditorProject; sheetId: string; items: ReadonlySet<string>; wires: number; problems: Problem[]; act: PanelActions }) {
  const l = lookup(project);
  const layerSelect = (current: string) => (
    <label className="f"><span>Layer</span><select value={current} onChange={(e) => act.setLayer(e.target.value)}>{current === "" && <option value="">(several)</option>}{project.layers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
  );
  const sheetSelect = project.sheets.length > 1 && (
    <label className="f"><span>Sheet</span><select value={sheetId} onChange={(e) => act.toSheet(e.target.value)}>{project.sheets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
  );
  if (items.size === 1) {
    const e = l.equipment.get([...items][0]), pl = e && l.placement.get(e.id);
    if (!e || !pl) return null;
    const d = typeDef(e.type)!;
    const prop = (key: string, v: string, numeric: boolean) => { const props = { ...e.props }; if (v === "") delete props[key]; else props[key] = numeric ? Number(v) : v; act.edit(e.id, { props }); };
    const links = project.connections.flatMap((c) => (c.a.equipmentId === e.id ? [c.b.equipmentId] : c.b.equipmentId === e.id ? [c.a.equipmentId] : []));
    const twoSided = d.terms.some((t) => t.voltageKey);
    return (
      <div className="scroll" key={e.id}>
        <h3>{d.name}</h3>
        <Field label="Tag" value={e.tag} onSave={(tag) => act.edit(e.id, { tag })} />
        <Field label="Name / description" value={e.name} onSave={(name) => act.edit(e.id, { name })} />
        <Field label={twoSided ? "Voltage, supply side" : "Voltage"} unit="kV" numeric positive value={e.voltageKv?.toString() ?? ""} onSave={(v) => act.edit(e.id, { voltageKv: v === "" ? undefined : Number(v) })} />
        {d.fields.map((f) => <Field key={f.key} label={f.label} unit={f.unit} numeric={f.kind === "number"} value={e.props[f.key]?.toString() ?? ""} onSave={(v) => prop(f.key, v, f.kind === "number")} />)}
        <Field label="Remarks" value={e.props.remarks?.toString() ?? ""} onSave={(v) => prop("remarks", v, false)} />
        {layerSelect(pl.layerId)}{sheetSelect}
        <h3>Connected to <span className="mute">({links.length})</span></h3>
        {links.length === 0 && <p className="mute small">Nothing. Drag from one of its terminals to another item.</p>}
        {links.map((id, i) => <button type="button" className="row" key={`${id}${i}`} onClick={() => act.go(id)}><b>{l.equipment.get(id)?.tag}</b> <span className="mute">{typeDef(l.equipment.get(id)?.type ?? "")?.name}</span></button>)}
        <p className="mute small">Ratings are as you enter them and are not verified.{isBar(e.type) ? " Drag the square handles to change the length of the busbar." : ""}</p>
      </div>
    );
  }
  if (items.size > 1) {
    const layers = new Set(project.placements.filter((x) => items.has(x.equipmentId)).map((x) => x.layerId));
    return <div className="scroll"><h3>{items.size} items selected</h3><p className="mute small">Use the Arrange ribbon to align, space out, turn or group them.</p>{layerSelect(layers.size === 1 ? [...layers][0] : "")}{sheetSelect}</div>;
  }
  if (wires) return <div className="scroll"><h3>{wires} connection{wires > 1 ? "s" : ""} selected</h3><p className="mute small">Press Delete to remove. To describe a cable, drop a Power cable symbol on the line.</p></div>;
  const sheet = project.sheets.find((s) => s.id === sheetId)!;
  return (
    <div className="scroll">
      <h3>Project</h3>
      <Field label="Project name" value={project.name} onSave={(name) => act.update((p) => ({ ...p, name: name || "Untitled project" }))} />
      <h3>Sheet</h3>
      <Field key={sheetId} label="Sheet name" value={sheet.name} onSave={(name) => act.update((p) => ({ ...p, sheets: p.sheets.map((s) => (s.id === sheetId ? { ...s, name: name || s.name } : s)) }))} />
      <label className="f"><span>Paper size (landscape)</span><select value={sheet.size} onChange={(e) => act.update((p) => ({ ...p, sheets: p.sheets.map((s) => (s.id === sheetId ? { ...s, size: e.target.value as typeof s.size } : s)) }))}><option>A3</option><option>A2</option><option>A1</option></select></label>
      <h3>Layers</h3>
      {project.layers.map((x) => {
        const set = (patch: Partial<typeof x>) => act.update((p) => ({ ...p, layers: p.layers.map((y) => (y.id === x.id ? { ...y, ...patch } : y)) }));
        return (
          <div key={x.id} style={{ display: "flex", alignItems: "end", gap: 8 }}>
            <div style={{ flex: 1 }}><Field label={`${project.placements.filter((q) => q.layerId === x.id).length} items`} value={x.name} onSave={(name) => name && set({ name })} /></div>
            <label className="small" style={{ paddingBottom: 9 }}><input type="checkbox" checked={x.visible} aria-label={`Show ${x.name}`} onChange={(e) => set({ visible: e.target.checked })} /> show</label>
            <label className="small" style={{ paddingBottom: 9 }}><input type="checkbox" checked={x.locked} aria-label={`Lock ${x.name}`} onChange={(e) => set({ locked: e.target.checked })} /> lock</label>
          </div>
        );
      })}
      <button type="button" onClick={act.addLayer}>Add layer</button>
      <h3>To check <span className="mute">({problems.length})</span></h3>
      {problems.length === 0 && <p className="mute small">No repeated tags and no voltage conflicts found.</p>}
      {problems.slice(0, 100).map((x, i) => <button type="button" className="row" key={i} onClick={() => act.go(x.equipmentId)}><span className="warn">{x.text}</span></button>)}
    </div>
  );
}

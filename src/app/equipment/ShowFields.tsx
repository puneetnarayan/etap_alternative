"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { copyShow, setShow, shownFields, showGroups, showTypes, type ShowPlace } from "@/core";
import { editLibrary, useLibrary } from "../library/store";
import { usePlant } from "../projects/store";

/** Button and window: which equipment data is on the SLD and in the ECR report, for each type of switchboard. */
export default function ShowFieldsButton({ type, short }: { type: string; short?: boolean }) {
  const [open, setOpen] = useState(false), { ready } = useLibrary();
  return <>
    <button type="button" disabled={!ready} onClick={() => setOpen(true)} title="Choose which equipment data is on the SLD and in the ECR report, for each type of switchboard" style={{ background: "#EBE3F8" }}>{short ? "👁 Show…" : "👁 SLD / Excel fields…"}</button>
    {open && <ShowFields first={type} close={() => setOpen(false)} />}
  </>;
}

function ShowFields({ first, close }: { first: string; close: () => void }) {
  const { lib, error } = useLibrary(), { projects } = usePlant(), types = useMemo(() => showTypes(projects, lib), [projects, lib]);
  const [key, setKey] = useState(first), box = useRef<HTMLDivElement>(null);
  const type = types.find((t) => t.key === key) ?? types[0], groups = showGroups(lib, type.key), others = types.filter((t) => t.key.startsWith("o:") && t.key !== type.key);
  const on = (p: ShowPlace) => new Set(lib.show?.[type.key]?.[p]), sets = { sld: on("sld"), xls: on("xls") }, places: ShowPlace[] = type.sld ? ["sld", "xls"] : ["xls"];
  const put = (p: ShowPlace, ids: string[], v: boolean) => editLibrary((l) => setShow(l, type, p, ids, v));
  useEffect(() => { const back = document.activeElement as HTMLElement | null; box.current?.focus(); return () => back?.focus?.(); }, []);
  const copy = () => { const now = others.filter((t) => shownFields(lib, t.key, "xls").length); if (!now.length || window.confirm(`Replace the choice of ${now.map((t) => t.title).join(", ")}?`)) editLibrary((l) => copyShow(l, type.key, others)); };
  return (
    <div onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.28)", zIndex: 40, display: "grid", placeItems: "center", padding: 12 }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Fields on the SLD and in Excel" onKeyDown={(e) => { if (e.key === "Escape") close(); }} style={{ background: "#fff", color: "#222", borderRadius: 10, padding: "12px 14px", width: "min(820px, 100%)", maxHeight: "calc(100dvh - 24px)", boxSizing: "border-box", display: "flex", flexDirection: "column", boxShadow: "0 10px 30px rgba(0,0,0,.3)", fontSize: 13, outline: "none" }}>
        <style>{".shf td,.shf th{border:1px solid #d5d5cf;padding:1px 7px}.shf th{background:#FCE4CC}.shf{border-collapse:collapse;width:100%;margin-bottom:9px}.shf label{display:block;cursor:pointer}"}</style>
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}><h2 style={{ margin: 0, fontSize: 16, flex: 1 }}>Fields on the SLD and in the ECR report</h2><button type="button" onClick={close} style={{ background: "#D5EFDD" }}>Done</button></div>
        <p style={{ margin: "0 0 7px", color: "#555" }}>One choice for all projects, saved at once. Blank values are not drawn on the SLD; in Excel their cells stay blank.</p>
        {error && <p role="alert" style={{ color: "#b3261e", margin: "0 0 6px" }}>{error}</p>}
        <div style={{ display: "flex", gap: 10, minHeight: 0, flex: 1 }}>
          <div role="tablist" aria-label="Type of switchboard" aria-orientation="vertical" style={{ display: "flex", flexDirection: "column", gap: 3, overflow: "auto", flex: "0 0 190px" }}>
            {types.map((t) => { const n = new Set([...shownFields(lib, t.key, "sld"), ...shownFields(lib, t.key, "xls")].map((f) => f.id)).size; return (
              <button key={t.key} type="button" role="tab" aria-selected={t === type} onClick={() => setKey(t.key)} style={{ textAlign: "left", background: t === type ? "#D6E6F7" : "#F7F7F5", border: "none", borderLeft: `4px solid ${t === type ? "#2A66B0" : "transparent"}`, borderRadius: 5, padding: "4px 8px", color: "#222" }}>{t.title}{n ? ` (${n})` : ""}</button>); })}
          </div>
          <div role="tabpanel" aria-label={type.title} style={{ flex: 1, overflow: "auto", minWidth: 0 }}>
            {!type.sld && <p style={{ margin: "0 0 7px" }}>{type.key === "trafo" ? "Tag, voltage ratio, vector group, impedance, make and remarks are always on the SLD and in the report. More fields for the report:" : "The app draws no SLD of this type, so these fields go to the ECR report only."}</p>}
            {groups.map((g) => { const ids = g.fields.map((f) => f.id); return (
              <table key={g.kind} className="shf"><thead><tr><th style={{ textAlign: "left" }}>{g.title}</th>{places.map((p) => { const all = ids.every((i) => sets[p].has(i)); return <th key={p} style={{ width: 92 }}><label><input type="checkbox" aria-label={`All of ${g.title}, ${p === "sld" ? "SLD" : "Excel"}`} checked={all} onChange={() => put(p, ids, !all)} /> {p === "sld" ? "SLD" : "Excel"}</label></th>; })}</tr></thead>
                <tbody>{g.fields.map((f) => <tr key={f.id}><td>{f.field.title}</td>{places.map((p) => <td key={p} style={{ textAlign: "center" }}><label><input type="checkbox" aria-label={`${g.title}: ${f.field.title}, ${p === "sld" ? "SLD" : "Excel"}`} checked={sets[p].has(f.id)} onChange={(e) => put(p, [f.id], e.target.checked)} /></label></td>)}</tr>)}</tbody></table>); })}
            {type.key.startsWith("o:") && others.length > 0 && <button type="button" disabled={!sets.xls.size} onClick={copy} style={{ background: "#DDEBFA" }}>Same choice for {others.map((t) => t.title).join(", ")}</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

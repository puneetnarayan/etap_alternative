"use client";

import { useRef, useState } from "react";
import { checkHeaders, gridRows, type ListKind } from "@/core";
import { useShell } from "./AppShell";

const LOOK = {
  pmcc: { icon: "🔌", line: "#8FB4DE", bg: "#F4F9FF", over: "#CFE3FA", example: ["Feed pump 3", "W", "VFD", "", "250", "433", "P1"] },
  imcc: { icon: "🧩", line: "#6DBDB4", bg: "#F1FBF9", over: "#BFE8E1", example: ["Seal water pump", "W", "VFD", "", "55", "433", ""] },
} as const;
const COLOR = { required: "#FBDDB5", optional: "#fff", found: "#C6EFCE", missing: "#FFC7CE" };

/** Two boxes for the load lists, PMCC and IMCC, each with the column headers that its Excel file has to have. */
export default function LoadListZones() {
  const key = (color: string, text: string) => <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><span aria-hidden style={{ width: 11, height: 11, background: color, border: "1px solid #bbb", borderRadius: 2 }} />{text}</span>;
  return (
    <section aria-label="Load list files" style={{ margin: "4px 0 10px" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}><Zone kind="pmcc" /><Zone kind="imcc" /></div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 14px", fontSize: 12, color: "#555", marginTop: 4 }}>
        {key(COLOR.required, "* required column")}{key(COLOR.optional, "optional")}{key(COLOR.found, "✓ found")}{key(COLOR.missing, "✗ missing")}<span>Each row needs Amps or kW.</span>
      </div>
    </section>
  );
}

function Zone({ kind }: { kind: ListKind }) {
  const { intake, refused, listEdit, imccEdit } = useShell();
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const look = LOOK[kind], name = kind.toUpperCase();
  const list = (kind === "pmcc" ? listEdit : imccEdit).raw, bad = refused[kind];
  // The headers of the refused file, else of the list in use, else what is needed.
  const sheet = bad ? bad.sheet : list?.sheet;
  const headers = checkHeaders(kind, sheet);
  const rows = list ? gridRows(list.sheet, kind) : [];
  const first = !bad && rows.length ? headers.map((h) => rows[0].cells[h.id] ?? "") : null;
  const lacking = headers.filter((h) => sheet && h.required && !h.found);
  const short = (t: string) => (/^-?\d+\.\d{3,}$/.test(t) ? Number(t).toFixed(1) : t);
  return (
    <div
      data-zone={kind} title={`Drop the ${name} load list (.xlsx) here`} onClick={() => input.current?.click()}
      onDragOver={(e) => { if (!e.dataTransfer.types.includes("Files")) return; e.preventDefault(); e.stopPropagation(); setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); void intake(Array.from(e.dataTransfer.files), { as: kind }); }}
      style={{ flex: "1 1 460px", minWidth: 0, boxSizing: "border-box", border: `2px ${over ? "solid" : "dashed"} ${look.line}`, borderRadius: 8, padding: "5px 9px 7px", background: over ? look.over : look.bg, color: "#222", cursor: "pointer", fontSize: 13 }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2px 8px" }}>
        <span aria-hidden>{look.icon}</span><b style={{ fontSize: 14 }}>{name} load list</b>
        <span style={{ overflowWrap: "anywhere" }}>
          {over ? <b>Release to load as {name}</b> : list ? <><b>{list.fileName}</b>{list.edited ? " (changed)" : ""} · {rows.length} row{rows.length === 1 ? "" : "s"}</> : "Drop the Excel file here"}
        </span>
        <span style={{ flex: 1 }} />
        <button type="button" onClick={(e) => { e.stopPropagation(); input.current?.click(); }} aria-label={`Choose the ${name} file`} style={{ padding: "1px 8px", fontSize: 12.5 }}>{list ? "Replace…" : "Choose file…"}</button>
        <input ref={input} type="file" accept=".xlsx" hidden aria-label={`${name} file`} onClick={(e) => e.stopPropagation()} onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; void intake(f, { as: kind }); }} />
      </div>
      {bad && <div role="alert" style={{ color: "#b3261e", margin: "2px 0" }}><b>{bad.file}</b>: {bad.sheet && lacking.length ? `Not loaded: column ${lacking.map((h) => h.label).join(", ")} not found.` : bad.text}{list ? " The list above stays in use." : ""}</div>}
      {!bad && lacking.length > 0 && <div role="alert" style={{ color: "#b3261e", margin: "2px 0" }}>Column {lacking.map((h) => h.label).join(", ")} not found{lacking.some((h) => h.id === "status") ? ": loads without W or S are not counted" : ""}.</div>}
      <div style={{ overflowX: "auto", marginTop: 4 }}>
        <table aria-label={`Column headers of the ${name} load list`} style={{ borderCollapse: "collapse", width: "100%", fontSize: 11.5, background: "#fff" }}>
          <thead><tr>{headers.map((h) => {
            const state = sheet ? (h.found ? "found" : h.required ? "missing" : "optional") : h.required ? "required" : "optional";
            return <th key={h.id} data-state={state} style={{ border: "1px solid #bbb", padding: "2px 4px", background: COLOR[state], color: "#222", whiteSpace: "nowrap" }}>{state === "found" ? "✓ " : state === "missing" ? "✗ " : ""}{h.label}{state === "required" ? " *" : ""}</th>;
          })}</tr></thead>
          <tbody><tr title={first ? "First row of the list" : "Example"}>{(first ?? look.example).map((t, i) => <td key={i} style={{ border: "1px solid #ccc", padding: "2px 4px", textAlign: "center", color: first ? "#333" : "#8a8a8a", fontStyle: first ? undefined : "italic", maxWidth: i ? 90 : 120, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{short(t) || "\u00a0"}</td>)}</tr></tbody>
        </table>
      </div>
    </div>
  );
}

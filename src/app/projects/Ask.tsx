"use client";

import { useEffect, useRef, useState } from "react";

/** A small question: a text or a choice. The check returns why an answer cannot be used. */
export interface Question { title: string; label: string; value: string; choices?: { value: string; label: string }[]; note?: string; ok: string; check?: (v: string) => string | undefined; run: (v: string) => void }

export default function Ask({ q, close }: { q: Question; close: () => void }) {
  const [v, setV] = useState(q.value);
  const field = useRef<HTMLInputElement & HTMLSelectElement>(null);
  useEffect(() => { field.current?.focus(); field.current?.select?.(); }, []);
  const bad = v.trim() === "" ? " " : q.check?.(v.trim());
  const style = { width: "100%", boxSizing: "border-box" as const, padding: "5px 7px", background: "#FFFBE6", border: "1px solid #d9cf9f", borderRadius: 6, font: "inherit" };
  return (
    <div onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.28)", zIndex: 40, display: "grid", placeItems: "center", padding: 12 }}>
      <form role="dialog" aria-modal="true" aria-label={q.title} onKeyDown={(e) => { if (e.key === "Escape") close(); }} onSubmit={(e) => { e.preventDefault(); if (!bad) { close(); q.run(v.trim()); } }}
        style={{ background: "#fff", borderRadius: 10, padding: 16, width: "min(420px, 100%)", boxShadow: "0 10px 30px rgba(0,0,0,.3)", fontSize: 13 }}>
        <h2 style={{ margin: "0 0 10px", fontSize: 17 }}>{q.title}</h2>
        <label><span style={{ display: "block", color: "#666", fontSize: 12, marginBottom: 2 }}>{q.label}</span>
          {q.choices ? <select ref={field} value={v} onChange={(e) => setV(e.target.value)} style={style}>{q.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
            : <input ref={field} value={v} maxLength={80} onChange={(e) => setV(e.target.value)} style={style} />}
        </label>
        {q.note && <p style={{ margin: "6px 0 0", color: "#555" }}>{q.note}</p>}
        <p role="alert" style={{ color: "#b3261e", margin: "6px 0", minHeight: 16 }}>{bad?.trim()}</p>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}><button type="button" onClick={close}>Cancel</button><button type="submit" disabled={!!bad} style={{ background: bad ? undefined : "#D5EFDD" }}>{q.ok}</button></div>
      </form>
    </div>
  );
}

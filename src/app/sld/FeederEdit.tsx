"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { addLoad, editLoad, EMPTY_LOAD, fmtInt, loadProblem, loadRow, parseStarter, removeLoad, sameTag, valuesOf, type LoadValues, type SldModel } from "@/core";
import type { ListEdit } from "../AppShell";

/** What the panel shows: a row of the load list, a new load, or a PMCC/IMCC block. */
export type Picked = { kind: "row"; row: number } | { kind: "new"; values: LoadValues } | { kind: "block" } | null;

/** The feeder under a click on the drawing. */
export function pickedAt(target: EventTarget | null): Picked {
  const r = (target as Element | null)?.closest?.("[data-row]")?.getAttribute("data-row");
  return !r ? null : r === "block" ? { kind: "block" } : { kind: "row", row: Number(r) };
}

const summary = (m: SldModel | null) => (m ? `${m.transformers} x ${fmtInt(m.ratingKva)} kVA` : "no loads at this voltage");

const css = (row?: number) => `
.sld-edit [data-row]{cursor:pointer;pointer-events:auto}
.sld-edit [data-row] .hit{pointer-events:all}
.sld-edit [data-row]:hover .hit{fill:#EAF3FC}
${row ? `.sld-edit [data-row="${row}"] .hit{fill:#D6E6F7;stroke:#4A86C5;stroke-width:1.5}` : ""}
.fe{position:fixed;right:0;top:44px;bottom:0;width:min(310px,100vw);box-sizing:border-box;overflow:auto;background:#fff;color:#222;border-left:1px solid #d6d5cd;box-shadow:-4px 0 14px rgba(0,0,0,.12);padding:10px 12px;z-index:20;font-size:13px}
.fe label{display:block;margin:0 0 7px}.fe label>span{display:block;color:#666;font-size:12px;margin-bottom:2px}
.fe input,.fe select{width:100%;box-sizing:border-box;padding:5px 7px;font:inherit;border:1px solid #d9cf9f;border-radius:6px;background:#FFF9DB;color:#222}
.fe [aria-invalid=true]{border-color:#b3261e}.fe .two{display:grid;grid-template-columns:1fr 1fr;gap:8px}.fe .bad{color:#b3261e;margin:0 0 8px}
.fe dl{display:grid;grid-template-columns:auto 1fr;gap:3px 10px;margin:6px 0;background:#F3F8F3;border:1px solid #d5e5d5;border-radius:6px;padding:7px 9px}.fe dt{color:#666}.fe dd{margin:0;font-weight:600}
`;

/** Typed text is used on Enter or on leaving the field, so one value is one undo step. A refused value stays in the field with the reason. */
function Text({ label, value, save, numeric }: { label: string; value: string; save: (v: string) => string | undefined; numeric?: boolean }) {
  const [draft, setDraft] = useState(value);
  const [bad, setBad] = useState<string>();
  const id = useId();
  useEffect(() => { setDraft(value); setBad(undefined); }, [value]);
  const done = () => {
    const v = draft.trim();
    if (v === value) { setDraft(value); setBad(undefined); return; }
    if (numeric && v !== "" && !(Number(v) > 0 && Number.isFinite(Number(v)))) { setBad("Enter a number above 0."); return; }
    setBad(save(v));
  };
  return (
    <div>
      <label><span>{label}</span>
        <input value={draft} inputMode={numeric ? "decimal" : undefined} aria-invalid={bad ? true : undefined} aria-describedby={bad ? id : undefined} onChange={(e) => setDraft(e.target.value)} onBlur={done}
          onKeyDown={(e) => { if (e.key === "Enter") done(); if (e.key === "Escape") { setDraft(value); setBad(undefined); e.stopPropagation(); } }} />
      </label>
      {bad && <p id={id} role="alert" className="bad">{bad} Not used yet.</p>}
    </div>
  );
}

const num = (v: string) => (v === "" ? undefined : Number(v));

export interface FeederEditProps { list: ListEdit; model: SldModel | null; V: number; picked: Picked; setPicked: (p: Picked) => void; fileName: string }

/** The bar above the drawing and the panel at the right: change, add and remove loads; the whole design follows. */
export default function FeederEdit({ list, model, V, picked, setPicked, fileName }: FeederEditProps) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const before = useRef<string | null>(null);
  const sheet = list.raw?.sheet ?? [];
  const row = picked?.kind === "row" ? loadRow(sheet, picked.row) : undefined;
  const values = picked?.kind === "new" ? picked.values : row && valuesOf(row);
  const on = picked?.kind === "row" ? model?.sets.flatMap((s) => s.sections.flatMap((sec) => sec.feeders.map((f) => ({ sec, f })))).find((x) => x.f.rowNumber === picked.row) : undefined;

  // After a change: say what became of the transformers, the largest consequence of an edit.
  const size = summary(model);
  const text = useRef("");
  useEffect(() => {
    if (before.current === null) return;
    setNote(`${text.current} ${before.current === size ? `Transformers unchanged: ${size}.` : `Transformers changed: ${before.current} → ${size}.`}`);
    before.current = null;
  }, [size, list.raw]);
  const commit = (next: unknown[][], what: string) => { if (next === list.raw?.sheet) return; before.current = size; text.current = what; setError(""); list.change(next); };
  const step = (what: string, f: () => void) => { before.current = size; text.current = what; setError(""); f(); };

  /** Uses new values: in the list for an existing load, in the form for a new one. Returns the reason when refused. */
  const set = (patch: Partial<LoadValues>): string | undefined => {
    if (picked?.kind === "new") { setError(""); setPicked({ kind: "new", values: { ...picked.values, ...patch } }); return undefined; }
    if (picked?.kind !== "row") return undefined;
    const r = editLoad(sheet, picked.row, patch);
    if (r.error !== undefined) return r.error;
    commit(r.sheet, "Changed.");
    return undefined;
  };
  const choose = (patch: Partial<LoadValues>) => setError(set(patch) ?? "");
  const setType = (type: string) => {
    if (type === "Feeder" && values?.amps === undefined && picked?.kind === "row") { setError("A feeder needs its current: enter Current (A) first."); return; }
    choose(type === "Feeder" ? { type, kw: undefined } : { type });
  };
  const add = () => {
    if (picked?.kind !== "new") return;
    const r = addLoad(sheet, picked.values);
    if (r.error !== undefined) { setError(r.error); return; }
    commit(r.sheet, "Added.");
    setPicked({ kind: "row", row: r.rowNumber! });
  };
  const remove = () => { if (picked?.kind === "row") { commit(removeLoad(sheet, picked.row), "Removed."); setPicked(null); } };
  const download = async () => {
    const buf = await (await import("@/core/load-list-workbook")).loadListWorkbookBuffer(sheet);
    const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${fileName.replace(/\.xlsx$/i, "").replace(/_changed$/, "")}_changed.xlsx` });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (e.key === "Escape") { setPicked(null); return; }
    if (!(e.ctrlKey || e.metaKey) || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey && list.canUndo) { e.preventDefault(); step("Undone.", list.undo); }
    else if ((k === "y" || (k === "z" && e.shiftKey)) && list.canRedo) { e.preventDefault(); step("Redone.", list.redo); }
  };
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, []);
  useEffect(() => { setError(""); }, [picked?.kind, picked?.kind === "row" ? picked.row : 0]);

  const known = values && /^(DOL|VFD|Feeder)$/i.test(values.type);
  const starterKnown = values && (values.starter === "" || ["DOL", "Star-delta", "Soft starter"].includes(values.starter));
  const repeated = picked?.kind === "row" && values ? sameTag(sheet, picked.row, values.tag) : 0;
  const shell = (title: string, body: ReactNode) => (
    <aside className="fe" aria-label="Feeder">
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}><b style={{ fontSize: 15, flex: 1 }}>{title}</b><button type="button" aria-label="Close" onClick={() => setPicked(null)}>✕</button></div>
      {body}
    </aside>
  );

  return (
    <>
      <style>{css(picked?.kind === "row" ? picked.row : undefined)}</style>
      <div role="group" aria-label="Change the design" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", background: "#F3F8FE", border: "1px solid #CFE0F3", borderRadius: 8, padding: "6px 8px", margin: "6px 0", fontSize: 13 }}>
        <span><b>Click a feeder</b> to change it.</span>
        <button type="button" onClick={() => setPicked({ kind: "new", values: { ...EMPTY_LOAD, voltageV: V } })}>+ Add feeder</button>
        <button type="button" disabled={!list.canUndo} onClick={() => step("Undone.", list.undo)} title="Undo (Ctrl+Z)">↶ Undo</button>
        <button type="button" disabled={!list.canRedo} onClick={() => step("Redone.", list.redo)} title="Redo (Ctrl+Y)">↷ Redo</button>
        <button type="button" onClick={() => void download()} title="The load list with your changes, as an Excel file that can be uploaded again">Download load list</button>
        <span aria-live="polite" data-note>{note || (list.raw?.edited ? "The load list was changed here." : "")}</span>
      </div>
      {picked?.kind === "block" && shell("PMCC / IMCC feeders", <p>This block is not a row of the load list. Its number and ratings are set on the Transformer sizing page.</p>)}
      {picked?.kind === "row" && !values && shell("Feeder", <p>{picked.row > sheet.length
        ? "This feeder is an IMCC incomer. It is worked out from the IMCC load list, so it is changed there (or switched off with Automatic PMCC feeders)."
        : "This load is no longer in the list."}</p>)}
      {values && picked && shell(picked.kind === "new" ? "New feeder" : values.tag || values.description, <div key={picked.kind === "row" ? picked.row : "new"}>
        <Text label="Tag" value={values.tag} save={(tag) => set({ tag })} />
        {repeated > 0 && <p className="bad">This tag is also used by {repeated} other load{repeated > 1 ? "s" : ""}.</p>}
        <Text label="Description" value={values.description} save={(description) => set({ description })} />
        <div className="two">
          <label><span>Type</span><select value={known ? values.type.toLowerCase() : "?"} onChange={(e) => setType({ dol: "DOL", vfd: "VFD", feeder: "Feeder" }[e.target.value] ?? values.type)}>
            {!known && <option value="?">{values.type || "(blank)"}</option>}<option value="dol">Motor</option><option value="vfd">Motor on VFD</option><option value="feeder">Feeder</option>
          </select></label>
          {!/vfd|feeder/i.test(values.type) && <label><span>Starter</span><select value={starterKnown ? values.starter : "?"} onChange={(e) => e.target.value !== "?" && choose({ starter: e.target.value })}>
            {!starterKnown && <option value="?">{parseStarter(values.starter) ?? values.starter}</option>}<option value="">By the rules</option><option>DOL</option><option>Star-delta</option><option>Soft starter</option>
          </select></label>}
        </div>
        <div className="two">
          <Text label="Rating (kW)" numeric value={values.kw?.toString() ?? ""} save={(v) => set({ kw: num(v) })} />
          <Text label="Current (A)" numeric value={values.amps?.toString() ?? ""} save={(v) => set({ amps: num(v) })} />
        </div>
        <div className="two">
          <Text label="Voltage (V)" numeric value={values.voltageV?.toString() ?? ""} save={(v) => set({ voltageV: num(v) })} />
          <label><span>Duty</span><select value={values.status} onChange={(e) => choose({ status: e.target.value as LoadValues["status"] })}>{values.status === "" && <option value="">(blank: working)</option>}<option value="W">Working</option><option value="S">Standby</option></select></label>
        </div>
        <Text label="Duty/standby group" value={values.group} save={(group) => set({ group })} />
        {error && <p role="alert" className="bad">{error}</p>}
        {picked.kind === "new" ? <button type="button" onClick={add} disabled={!!loadProblem(values)} title={loadProblem(values)} style={{ background: "#D5EFDD" }}>Add to the design</button> : <>
          {on ? <dl aria-label="Result">
            <dt>Bus</dt><dd>{on.sec.name}</dd>
            <dt>Current</dt><dd>{fmtInt(on.f.currentA)} A</dd>
            <dt>Breaker</dt><dd>{on.f.breaker.kind === "REVIEW" || !on.f.breaker.ratingA ? "REVIEW" : `${on.f.protection.device} ${on.f.breaker.ratingA} A`}</dd>
            <dt>CT</dt><dd>{on.f.protection.ctRatio ?? "to be defined"}</dd>
            {on.f.starter && <><dt>Starter</dt><dd>{on.f.starter}</dd></>}
          </dl> : <p className="bad">Not drawn at {V} V{row?.voltageV !== undefined && Math.abs(row.voltageV - V) / V > 0.01 ? `: this load is at ${row.voltageV} V` : ""}.</p>}
          <p style={{ color: "#666", fontSize: 12 }}>Breaker, CT and bus are worked out by the design rules. They change with the values above and are preliminary.</p>
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" onClick={() => setPicked({ kind: "new", values: { ...values, tag: "" } })}>Copy as new</button>
            <button type="button" onClick={remove} style={{ background: "#FBE3E1" }}>Remove</button>
          </div>
        </>}
      </div>)}
    </>
  );
}

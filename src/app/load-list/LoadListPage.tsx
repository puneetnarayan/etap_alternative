"use client";

import Link from "next/link";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  addColumn, appendLoads, breakerLabel, cellFlags, classifyFile, columnProblem, compareLists, copyRows, EMPTY_LOAD, fmtInt, gridColumns, gridRows, headerRow, insertRow, KW_CHOICES, LOAD_FIELDS, loadProblem, parseLoadSheet, parseQuick,
  removeColumn, removeRows, renameColumn, rowDefaults, setCells, severalLoads, type ColumnDefs, type ListChanges, type ListKind, type LoadValues, type Several,
} from "@/core";
import { useShell } from "../AppShell";
import LoadListZones from "../LoadListZones";
import { Tabs, useTab } from "../chrome";
import { downloadList } from "../downloadList";
import SheetGrid, { type GridColumn, type GridEdit, type GridLine } from "../grid/SheetGrid";
import { MaxLoading, OwnAcb } from "../imcc/AcbRule";
import { publishTab } from "../keep";
import DrawingBox, { ZoomButtons, type Zoom } from "../sld/DrawingBox";
import { imccDrawings, pmccDrawings, type Drawing } from "../sld/drawings";
import { useSldStyle } from "../sld/SldStyle";
import { useNotes, withNotes } from "../sld/useNotes";
import { useSldModel } from "../useSldModel";
import type { ListEdit } from "../useListEdit";

const BAD = "#b3261e";

export default function LoadListPage() {
  const { listEdit, imccEdit, startList, intake } = useShell();
  const [marks, setMarks] = useState<Partial<Record<ListKind, Marks | null>>>({}); // here, so that they stay when the other list is shown
  const [kind, setKind] = useTab("load-list", ["pmcc", "imcc"] as const, "pmcc");
  const list = kind === "pmcc" ? listEdit : imccEdit;
  const count = (l: ListEdit, k: ListKind) => (l.raw ? gridRows(l.raw.sheet, k).length : 0);
  const from = (l: ListEdit) => (l.raw ? `${l.raw.fileName}${l.raw.edited ? " (changed)" : ""}. Saved.` : "No list yet");
  const tabs = <Tabs inline tabs={[{ key: "pmcc", label: `PMCC (${count(listEdit, "pmcc")})`, title: from(listEdit) }, { key: "imcc", label: `IMCC (${count(imccEdit, "imcc")})`, title: from(imccEdit) }]} value={kind} onChange={setKind} />;
  return (
    <div>
      <h1 style={{ position: "absolute", width: 1, height: 1, margin: 0, overflow: "hidden", clipPath: "inset(50%)" }}>Load list</h1>{/* the top bar shows it */}
      {list.raw ? <ListSheet key={kind} kind={kind} list={list} tabs={tabs} marks={marks[kind] ?? null} setMarks={(m) => setMarks((o) => ({ ...o, [kind]: m }))} /> : (
        <div style={{ minHeight: "60vh" }} onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
          onDrop={(e) => { const f = e.dataTransfer.files[0]; if (!f) return; e.preventDefault(); void intake(Array.from(e.dataTransfer.files), { as: kind }); }}>
          {tabs}
          <p>No {kind.toUpperCase()} load list yet. Drop an Excel file in its box, or type the list.</p>
          <LoadListZones />
          <button type="button" onClick={() => startList(kind)} style={{ background: "#D5EFDD" }}>Start an empty list</button>
        </div>
      )}
    </div>
  );
}

/** What the last file dropped on the table changed. Row numbers follow when rows are added or removed later. */
interface Marks extends Omit<ListChanges, "sheet"> { file: string }

type Dialog = { kind: "several" } | { kind: "column"; index?: number; name?: string } | null;

function ListSheet({ kind, list: edit, tabs, marks, setMarks }: { kind: ListKind; list: ListEdit; tabs: ReactNode; marks: Marks | null; setMarks: (m: Marks | null) => void }) {
  const list: ListEdit = { ...edit, undo: () => { setMarks(null); edit.undo(); }, redo: () => { setMarks(null); edit.redo(); } }; // after an undo the marks would not fit
  const { loadList, assumptions, basis, imccDesign } = useShell();
  const pmcc = kind === "pmcc";
  const { sheet, columns: defs = {} } = list.raw!;
  const readable = useMemo(() => parseLoadSheet(sheet).errors, [sheet]);
  const [picked, setPicked] = useState<number[]>([]);
  const [goTo, setGoTo] = useState<{ row: number; id?: string } | null>(null);
  const [find, setFind] = useState("");
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [split, setSplit] = useState(true);
  const [zones, setZones] = useState(false);
  useEffect(() => { try { setSplit(localStorage.getItem("opd:load-list-split") !== "0"); } catch { /* default */ } }, []);
  const keepSplit = (on: boolean) => { setSplit(on); try { localStorage.setItem("opd:load-list-split", on ? "1" : "0"); } catch { /* ignore */ } };

  // The calculated columns and the SLD may follow a moment later: a long list must not hold up typing.
  const late = useDeferredValue(loadList);
  const { model, V, levels, setVoltage } = useSldModel({ loadList: late, assumptions, basis, enabled: pmcc });
  const results = useMemo(() => {
    const out = new Map<number, Record<string, string>>();
    if (pmcc) model?.sets.forEach((s) => s.sections.forEach((sec) => sec.feeders.forEach((f) => {
      if (f.rowNumber) out.set(f.rowNumber, { oCurrent: fmtInt(f.currentA), oBreaker: f.breaker.kind === "REVIEW" || !f.breaker.ratingA ? "REVIEW" : `${f.protection.device} ${f.breaker.ratingA} A`, oStarter: f.starter ?? "", oPlace: sec.name });
    })));
    else imccDesign?.imccs.forEach((m) => m.bus.loads.forEach((l) => { if (l.load.srcRow) out.set(l.load.srcRow, { oCurrent: l.usedA === undefined ? "" : fmtInt(l.usedA), oBreaker: l.breaker ? breakerLabel(l.breaker) : "", oPlace: m.tag }); }));
    return out;
  }, [pmcc, model, imccDesign]);

  const cols = useMemo(() => gridColumns(sheet, kind), [sheet, kind]);
  const flags = useMemo(() => cellFlags(sheet, kind), [sheet, kind]);
  const rows = useMemo(() => gridRows(sheet, kind), [sheet, kind]);
  const lines: GridLine[] = useMemo(() => rows.map((r) => ({ row: r.row, cells: { ...r.cells, ...results.get(r.row) }, flags: flags.get(r.row), muted: /^s/i.test(r.cells.status ?? ""), was: marks?.cells.get(r.row), fresh: marks?.added.has(r.row) })), [rows, results, flags, marks]);
  const toCheck = useMemo(() => [...flags.values()].reduce((n, f) => n + Object.keys(f).length, 0), [flags]);
  const nextRow = (rows.at(-1)?.row ?? headerRow(sheet) + 1) + 1;

  const columns: GridColumn[] = useMemo(() => [
    ...LOAD_FIELDS[kind].map((f): GridColumn => ({
      id: f.id, title: f.title, group: "in", kind: f.kind, width: f.width, choices: f.choices, free: f.free, series: f.id === "tag" || f.id === "description",
      off: !pmcc ? undefined : f.id === "starter" ? (c) => !c.starter && /vfd|feeder/i.test(c.type ?? "") : f.id === "kw" ? (c) => !c.kw && /feeder/i.test(c.type ?? "") : undefined,
    })),
    ...cols.own.map((c): GridColumn => ({
      id: c.id, title: c.title || "(no title)", group: "own", kind: defs[c.title]?.kind ?? "text", width: 128, choices: defs[c.title]?.choices?.map((v) => ({ value: v, label: v })), free: true, series: true,
      menu: [{ label: "Name and choices…", run: () => setDialog({ kind: "column", index: c.index, name: c.title }) }, { label: "Delete column", run: () => { setMarks(null); list.change(removeColumn(sheet, c.index)); } }],
    })),
    { id: "oCurrent", title: "Load A", group: "out", kind: "number", width: 80 }, { id: "oBreaker", title: "Breaker", group: "out", kind: "text", width: 118 },
    ...(pmcc ? [{ id: "oStarter", title: "Started by", group: "out", kind: "text", width: 96 } as GridColumn] : []), { id: "oPlace", title: pmcc ? "Bus" : "IMCC", group: "out", kind: "text", width: 80 },
  ], [kind, pmcc, cols, defs, list, sheet]);

  const onEdit = (edits: GridEdit[], typed: boolean) => {
    const first = edits[0];
    const extra = typed && edits.length === 1 ? rowDefaults(sheet, kind, first) : [];
    list.change(setCells(sheet, kind, [...edits, ...extra], defs));
  };
  const pick = useCallback((r: number[]) => setPicked(r), []);

  const shift = (to: (row: number) => number) => {
    if (marks) setMarks({ ...marks, cells: new Map([...marks.cells].map(([r, c]) => [to(r), c] as const).filter(([r]) => r > 0)), added: new Set([...marks.added].map(to).filter((r) => r > 0)) });
  };
  const [fileNote, setFileNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [onlyMarked, setOnlyMarked] = useState(false);
  const marked = useMemo(() => (marks ? new Set([...marks.cells.keys(), ...marks.added]) : null), [marks]);
  useEffect(() => { if (!marked?.size) setOnlyMarked(false); }, [marked]);
  /** An edited Excel file dropped on the table takes the place of the list; the differences are marked. */
  const onFile = async (f: File) => {
    const other = classifyFile(f.name);
    if (!/\.xlsx$/i.test(f.name)) return setFileNote({ bad: true, text: `"${f.name}" was not used: please drop an Excel .xlsx file.` });
    if (other && other.toLowerCase() !== kind) return setFileNote({ bad: true, text: `"${f.name}" was not used: by its name it is an ${other} list. Open the ${other} tab and drop it there.` });
    try {
      const { readSheet } = await import("read-excel-file/universal");
      const r = compareLists(sheet, (await readSheet(await f.arrayBuffer())).map((x) => [...x]), kind);
      if (!r.changes) return setFileNote({ bad: true, text: `"${f.name}" was not used: ${r.problem}` });
      const { sheet: next, ...c } = r.changes;
      if (!c.cells.size && !c.added.size && !c.removed.length && !c.addedColumns.length && !c.removedColumns.length) { setMarks(null); return setFileNote({ text: `"${f.name}" has the same data as the table. Nothing was changed.` }); }
      setFileNote(null); setFind(""); setOnlyFlagged(false);
      edit.change(next); setMarks({ ...c, file: f.name });
      const first = Math.min(...c.cells.keys(), ...c.added);
      if (Number.isFinite(first)) setGoTo({ row: first });
    } catch (e) { setFileNote({ bad: true, text: `"${f.name}" could not be read: ${(e as Error).message}` }); }
  };

  const { style, hv } = useSldStyle(), { notes } = useNotes(kind);
  const drawings = useMemo(() => (pmcc ? pmccDrawings(withNotes(model, notes), { style, hv }) : imccDrawings(imccDesign, basis, notes)), [pmcc, model, style, hv, imccDesign, basis, notes]);
  const missing = pmcc ? 0 : rows.filter((r) => Object.values(r.cells).some(Boolean) && !drawings.some((d) => d.rows.has(r.row))).length;

  const [quick, setQuick] = useState("");
  const volts = Number(rows.filter((r) => Number(r.cells.voltage) > 0).at(-1)?.cells.voltage ?? 433);
  const q = useMemo(() => parseQuick(quick, { voltageV: volts }), [quick, volts]);
  const addQuick = () => { if (!q.values) return; list.change(appendLoads(sheet, kind, [q.values])); setQuick(""); setGoTo({ row: nextRow, id: "description" }); };

  if (readable.length) return <>{tabs}<p role="alert" style={{ color: BAD }}>{readable.join(" ")}</p></>;
  const btn = (text: string, run: () => void, o: { off?: boolean; tip?: string; bg?: string; name?: string } = {}) => <button type="button" disabled={o.off} title={o.tip} aria-label={o.name} onClick={run} style={{ background: o.off ? undefined : o.bg }}>{text}</button>;
  const green = "#D5EFDD";
  return (
    <div className="ll">
      <style>{".ll [role=toolbar]>button,.ll [role=group] button{padding:2px 7px;font-size:13px;white-space:nowrap}.ll .quick p{display:none}.ll .quick:focus-within p{display:block}.ll-bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;border-radius:6px;padding:1px 8px;margin-bottom:4px;font-size:13px;position:relative}.ll-bar button,.ll section button{padding:0 8px;font-size:12.5px}.ll-bar ul{position:absolute;z-index:8;background:#fff;border:1px solid #bbb;border-radius:6px;padding:6px 10px 6px 26px;margin:2px 0;max-height:240px;overflow:auto;box-shadow:0 6px 18px rgba(0,0,0,.2)}"}</style>
      <div role="toolbar" aria-label="Sheet" style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center", marginBottom: 4 }}>
        {tabs}
        {btn("+ Row", () => { const at = picked.at(-1); if (at === undefined || at >= nextRow - 1) setGoTo({ row: nextRow, id: LOAD_FIELDS[kind][0].id }); else { shift((r) => (r > at ? r + 1 : r)); list.change(insertRow(sheet, at)); setGoTo({ row: at + 1, id: LOAD_FIELDS[kind][0].id }); } }, { bg: green, tip: "Insert a row below the selected one" })}
        {btn("+ Several…", () => setDialog({ kind: "several" }), { bg: green, tip: "Equal loads with running tags, working and standby" })}
        {btn("+ Column…", () => setDialog({ kind: "column" }), { bg: green, tip: "A column of your own, for example Area" })}
        {btn(picked.length > 1 ? `Copy ${picked.length} rows` : "Copy row", () => { shift((r) => (r > Math.max(...picked) ? r + picked.length : r)); list.change(copyRows(sheet, kind, picked)); setGoTo({ row: Math.max(...picked) + 1 }); }, { off: !picked.length, tip: "Copies below, without the tag" })}
        {btn(picked.length > 1 ? `Remove ${picked.length} rows` : "Remove row", () => { shift((r) => (picked.includes(r) ? 0 : r - picked.filter((x) => x < r).length)); list.change(removeRows(sheet, new Set(picked))); }, { off: !picked.length, bg: "#FBE3E1" })}
        {btn("↶", list.undo, { off: !list.canUndo, name: "Undo", tip: "Undo (Ctrl+Z)" })}{btn("↷", list.redo, { off: !list.canRedo, name: "Redo", tip: "Redo (Ctrl+Y)" })}
        <div className="quick" style={{ position: "relative", flex: "1 1 80px", minWidth: 0 }}>
          <input id="quick" aria-label="Quick entry" value={quick} onChange={(e) => setQuick(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addQuick(); }} placeholder={`Quick entry: ${pmcc ? "CEP-01, Condensate pump, 90, DOL, W" : "Condensate pump, 7.5, DOL, W"}`} title="Type a load in one line, with commas between the values, and press Enter" style={{ width: "100%", boxSizing: "border-box", padding: "2px 8px" }} />
          <p aria-live="polite" style={{ position: "absolute", left: 0, top: "100%", zIndex: 6, margin: "2px 0 0", width: "max-content", maxWidth: "min(620px, 90vw)", boxSizing: "border-box", background: "#F3FBF5", border: "1px solid #b9d9c4", borderRadius: 6, boxShadow: "0 4px 12px rgba(0,0,0,.15)", padding: "4px 8px", fontSize: 13, color: q.problem ? BAD : "#3f6b4d" }}>
          {q.values ? <>Enter adds: <b>{q.values.description}</b>{q.values.tag && ` (${q.values.tag})`} · {q.values.type === "VFD" ? "Motor on VFD" : q.values.type === "Feeder" ? "Feeder" : "Motor"}{q.values.starter && ` ${q.values.starter}`}{q.values.kw !== undefined && ` · ${q.values.kw} kW`}{q.values.amps !== undefined && ` · ${q.values.amps} A`} · {q.values.voltageV} V · {q.values.status === "S" ? "Standby" : "Working"}</>
            : q.problem ?? "Commas between the values. A number is kW; write 250 A for a current."}
          </p>
        </div>
        {(toCheck > 0 || onlyFlagged) && <button type="button" aria-pressed={onlyFlagged} onClick={() => setOnlyFlagged(!onlyFlagged)} title="Show only the rows with something to check" style={{ background: onlyFlagged ? "#E08A2E" : "#FFF1CC", color: onlyFlagged ? "#fff" : undefined }}>{toCheck} to check</button>}
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find" aria-label="Find in the list" style={{ width: 84, padding: "2px 8px" }} />
        <button type="button" aria-pressed={zones} aria-label="Load a file" title="Shows the drop boxes for the PMCC and the IMCC list, to load another file" onClick={() => setZones(!zones)} style={{ background: zones ? "#8FD6A0" : undefined }}>⬆</button>
        {btn("⬇ Excel", () => void downloadList(kind, list.raw!), { name: "Download Excel", tip: "Download Excel: the list with its dropdowns. Change it in Excel, save it, and drop the file on the table: the changes are marked" })}
        {<span role="group" aria-label="Show" style={{ display: "inline-flex", gap: 4 }}>{([[false, "Sheet only"], [true, "Sheet + SLD"]] as const).map(([on, t]) => <button key={t} type="button" aria-pressed={split === on} onClick={() => keepSplit(on)} style={{ borderRadius: 14, background: split === on ? "#B5EAD7" : "#F3F3F1" }}>{t}</button>)}</span>}
      </div>
      {zones && <LoadListZones />}
      {fileNote && <div role={fileNote.bad ? "alert" : "status"} className="ll-bar" style={{ background: fileNote.bad ? "#FBE3E1" : "#EEF4FB" }}><span>{fileNote.text}</span><button type="button" onClick={() => setFileNote(null)}>OK</button></div>}
      {marks && (
        <div role="status" className="ll-bar" style={{ background: "#E3F6E7" }}>
          <span>Updated from <b>{marks.file}</b>: {summary(marks)}</span>
          {marks.removed.length > 0 && <details><summary>Removed rows</summary><ul>{marks.removed.slice(0, 200).map((t, i) => <li key={i}>{t}</li>)}</ul></details>}
          <span style={{ flex: 1 }} />
          {marked!.size > 0 && <button type="button" aria-pressed={onlyMarked} onClick={() => setOnlyMarked(!onlyMarked)} style={{ background: onlyMarked ? "#8FD6A0" : "#fff" }}>Changed rows only</button>}
          <button type="button" onClick={() => setMarks(null)}>Clear marks</button>
        </div>
      )}
      <SheetGrid
        label={`${kind.toUpperCase()} load list`} columns={columns} lines={lines} nextRow={nextRow} onEdit={onEdit} onSelect={pick} goTo={goTo} find={find} onlyFlagged={onlyFlagged} only={onlyMarked ? marked : null} onFile={(f) => void onFile(f)} onUndo={list.undo} onRedo={list.redo}
        groupTitles={{ in: "Your entries", own: "Your columns", out: pmcc ? `Calculated${levels.length > 1 ? ` at ${V} V` : ""}` : "Calculated" }} height={split ? "max(220px, calc((100dvh - var(--top, 34px) - 84px) * .5))" : "max(300px, calc(100dvh - var(--top, 34px) - 70px))"}
      />
      {split && (
        <SldBelow kind={kind} drawings={drawings} missing={missing} picked={picked} onPick={(row) => setGoTo({ row })} title={pmcc && model ? `Transformers: ${model.transformers} x ${fmtInt(model.ratingKva)} kVA. This set: ` : ""}>
          {(n) => <>
          {!pmcc && <><OwnAcb imcc={n} /><MaxLoading /></>}
          {pmcc && model && !model.fits && <b style={{ color: BAD }}>Does not fit within the limits</b>}
          {pmcc && levels.length > 1 && levels.map((v) => <label key={v}><input type="radio" name="list-voltage" checked={v === V} onChange={() => setVoltage(v)} /> {v} V</label>)}
          </>}
        </SldBelow>
      )}
      <details style={{ fontSize: 12.5, color: "#555", margin: "5px 0" }}><summary>Keys and tips</summary>
        Type over a cell, or press Enter or F2 to change it. Enter goes down, Tab goes right. Ctrl+C, X and V also work with Excel; pasting past the last row adds rows. Drag the small blue square down to repeat a value
        (tags count up), or press Ctrl+D. Click a row number to select the row. Orange cells need a check: point at one to see why. ▾ in a heading sorts and filters. Grey cells are results; they are preliminary and follow the design rules.
        {pmcc && " IMCC incomers are added by the app and are not shown here."}
      </details>
      {dialog?.kind === "several" && <SeveralDialog pmcc={pmcc} volts={volts} close={() => setDialog(null)} add={(s) => { list.change(appendLoads(sheet, kind, severalLoads(s))); setGoTo({ row: nextRow }); setDialog(null); }} />}
      {dialog?.kind === "column" && <ColumnDialog sheet={sheet} defs={defs} index={dialog.index} name={dialog.name} close={() => setDialog(null)} save={(name, def) => {
        const rest = { ...defs }; if (dialog.name) delete rest[dialog.name];
        list.change(dialog.index === undefined ? addColumn(sheet, name) : renameColumn(sheet, dialog.index, name), { ...rest, [name]: def }); setDialog(null);
      }} />}
    </div>
  );
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
function summary(m: Marks): string {
  const cells = [...m.cells.values()].reduce((n, c) => n + Object.keys(c).length, 0);
  return [cells && `${count(cells, "cell")} changed in ${count(m.cells.size, "row")}`, m.added.size && `${count(m.added.size, "row")} added`, m.removed.length && `${count(m.removed.length, "row")} removed`,
    m.addedColumns.length && `new column: ${m.addedColumns.join(", ")}`, m.removedColumns.length && `column removed: ${m.removedColumns.join(", ")}`].filter(Boolean).join(", ") + ".";
}

/** The drawing that holds the selected row, fitted to the space under the sheet. It opens large in its own browser tab. */
function SldBelow({ kind, drawings, title, missing, picked, onPick, children }: { kind: ListKind; drawings: Drawing[]; title: ReactNode; missing: number; picked: number[]; onPick: (row: number) => void; children: (n: number) => ReactNode }) {
  const [index, setIndex] = useState(1);
  const [zoom, setZoom] = useState<Zoom>("fit");
  const row = picked[0];
  const home = drawings.find((d) => d.rows.has(row))?.key;
  // An IMCC in view stays there when its ACB is changed, also if the selected load moves to another one.
  const follow = kind === "pmcc" ? home : drawings.length > 0;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (home) setIndex(home); }, [follow, row]);
  const now = drawings.find((d) => d.key === index) ?? drawings[0];
  const drawing = useMemo(() => now?.draw(), [now]);
  if (!drawing) return <p style={{ fontSize: 13 }}>{children(1)} No complete working loads yet, so there is no SLD to draw.</p>;
  return (
    <section aria-label="SLD" style={{ border: "1px solid #CFE0F3", borderRadius: 8, overflow: "hidden", marginTop: 4 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", background: "#F3F8FE", borderBottom: "1px solid #CFE0F3", padding: "1px 8px", fontSize: 13 }}>
        <b>{kind === "pmcc" ? "SLD" : "IMCC SLD"}</b>
        {drawings.length > 1 && <span role="group" aria-label={kind === "pmcc" ? "Set" : "IMCC"} style={{ display: "inline-flex", gap: 4 }}>{drawings.map((d) => <button key={d.key} type="button" aria-pressed={d === now} onClick={() => setIndex(d.key)} style={{ background: d === now ? "#B5EAD7" : "#fff" }}>{d.label}</button>)}</span>}
        <span>{title}{now.note}</span>{children(now.key)}
        {missing > 0 && <span style={{ color: BAD }}>{count(missing, "row")} not drawn: check the duty and voltage</span>}
        <span style={{ flex: 1 }} /><ZoomButtons zoom={zoom} setZoom={setZoom} />
        {kind === "pmcc" && <Link href="/sld">SLD page</Link>}
        <a href={`/sld-view?list=${kind}&n=${now.key}`} target={`opd-sld-${kind}`} onClick={publishTab} title="Opens the drawing in its own browser tab. It follows the changes that you make here.">Open in new tab ↗</a>
      </div>
      <div className="sld-list"><DrawingBox drawing={drawing} zoom={zoom} setZoom={setZoom} picked={picked} onPick={onPick} style={{ height: "max(200px, calc((100dvh - var(--top, 34px) - 84px) * .5 - 32px))" }} /></div>
    </section>
  );
}

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector<HTMLElement>("input,select")?.focus(); }, []);
  return (
    <div onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.28)", zIndex: 40, display: "grid", placeItems: "center", padding: 12 }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => { if (e.key === "Escape") close(); }} style={{ background: "#fff", borderRadius: 10, padding: 16, width: "min(460px, 100%)", maxHeight: "90vh", overflow: "auto", boxShadow: "0 10px 30px rgba(0,0,0,.3)", fontSize: 13 }}>
        <style>{".f2{display:grid;grid-template-columns:1fr 1fr;gap:8px 12px}.f2 .w{grid-column:1/-1}.f2 label>span{display:block;color:#666;font-size:12px;margin-bottom:2px}.f2 input,.f2 select{width:100%;box-sizing:border-box;padding:5px 7px;background:#FFFBE6;border:1px solid #d9cf9f;border-radius:6px;font:inherit}"}</style>
        <h2 style={{ margin: "0 0 10px", fontSize: 17 }}>{title}</h2>{children}
      </div>
    </div>
  );
}

function SeveralDialog({ pmcc, volts, add, close }: { pmcc: boolean; volts: number; add: (s: Several) => void; close: () => void }) {
  const [f, setF] = useState({ description: "", prefix: "", start: "1", working: "2", standby: "1", type: "DOL", size: "", volts: String(volts) });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const whole = (t: string, min: number) => (/^\d+$/.test(t.trim()) && Number(t) >= min ? Number(t) : undefined);
  const feeder = f.type === "Feeder", size = Number(f.size), w = whole(f.working, 0), s = whole(f.standby, 0), start = whole(f.start, 0);
  const base: LoadValues = { ...EMPTY_LOAD, description: f.description, type: f.type, voltageV: Number(f.volts), ...(f.size.trim() === "" ? {} : feeder ? { amps: size } : { kw: size }) };
  const problem = w === undefined || s === undefined || start === undefined ? "Use whole numbers." : w + s < 1 ? "Enter how many." : w + s > 200 ? "At most 200 at a time." : loadProblem(base);
  const plan: Several | null = problem ? null : { description: f.description, prefix: f.prefix, start: start!, working: w!, standby: s!, base };
  const made = plan ? severalLoads(plan) : [];
  return (
    <Modal title="Add several equal loads" close={close}>
      <div className="f2">
        <label className="w"><span>Description</span><input value={f.description} onChange={set("description")} placeholder="Cooling water pump" /></label>
        <label><span>Working</span><input value={f.working} onChange={set("working")} inputMode="numeric" /></label><label><span>Standby</span><input value={f.standby} onChange={set("standby")} inputMode="numeric" /></label>
        <label><span>Type</span><select value={f.type} onChange={set("type")}>{LOAD_FIELDS[pmcc ? "pmcc" : "imcc"].find((x) => x.id === "type")!.choices!.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
        <label><span>{feeder ? "Current (A), each" : "Rating (kW), each"}</span><input value={f.size} onChange={set("size")} inputMode="decimal" list={feeder ? undefined : "kw-list"} /><datalist id="kw-list">{KW_CHOICES.map((k) => <option key={k} value={k} />)}</datalist></label>
        {pmcc && <><label><span>Tag prefix</span><input value={f.prefix} onChange={set("prefix")} placeholder="CWP" /></label><label><span>First number</span><input value={f.start} onChange={set("start")} inputMode="numeric" /></label></>}
        <label><span>Voltage (V)</span><input value={f.volts} onChange={set("volts")} inputMode="decimal" /></label>
      </div>
      <p aria-live="polite" style={{ minHeight: 34, color: problem ? BAD : "#4b7a59" }}>{problem ?? `Adds ${made.length}: ${made.slice(0, 3).map((l) => [l.tag, l.description, l.status === "S" ? "(standby)" : ""].filter(Boolean).join(" ")).join(", ")}${made.length > 3 ? " …" : ""}${made[0]?.group ? `. Duty group ${made[0].group}.` : "."}`}</p>
      <div style={{ display: "flex", gap: 8 }}><button type="button" disabled={!plan} onClick={() => plan && add(plan)} style={{ background: "#D5EFDD" }}>Add</button><button type="button" onClick={close}>Cancel</button></div>
    </Modal>
  );
}

function ColumnDialog({ sheet, defs, index, name: old = "", save, close }: { sheet: unknown[][]; defs: ColumnDefs; index?: number; name?: string; save: (name: string, def: ColumnDefs[string]) => void; close: () => void }) {
  const [name, setName] = useState(old);
  const [type, setType] = useState<"text" | "number" | "list">(defs[old]?.kind ?? (index === undefined ? "list" : "text"));
  const [choices, setChoices] = useState((defs[old]?.choices ?? []).join(", "));
  const list = [...new Set(choices.split(",").map((x) => x.trim()).filter(Boolean))];
  const problem = columnProblem(sheet, name, index);
  return (
    <Modal title={index === undefined ? "Add a column" : "Change the column"} close={close}>
      <div className="f2">
        <label className="w"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Area" /></label>
        <label className="w"><span>What it holds</span><select value={type} onChange={(e) => setType(e.target.value as typeof type)}><option value="list">Text with a dropdown</option><option value="text">Text</option><option value="number">Number</option></select></label>
        {type === "list" && <label className="w"><span>Choices, with commas (values you type later are offered too)</span><input value={choices} onChange={(e) => setChoices(e.target.value)} placeholder="Boiler, Coal yard, Pump house" /></label>}
      </div>
      <p style={{ color: "#666" }}>Your columns stay with the list and are in the Excel download. The calculation does not use them.</p>
      {name.trim() !== "" && problem && <p role="alert" style={{ color: BAD }}>{problem}</p>}
      <div style={{ display: "flex", gap: 8 }}><button type="button" disabled={!!problem} onClick={() => save(name.trim(), type === "list" ? { kind: type, choices: list } : { kind: type })} style={{ background: "#D5EFDD" }}>{index === undefined ? "Add column" : "Save"}</button><button type="button" onClick={close}>Cancel</button></div>
    </Modal>
  );
}

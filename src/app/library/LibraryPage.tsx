"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addField, entryFields, fieldProblem, gapsOf, mainData, readLibraryFile, removeEntries, restoreEntries, setEntries, setEquip, snapEntries, usesOf, type EquipKind, type EquipLibrary, type LibEdit, type LibEntry, type LibGap, type LibSnap } from "@/core";
import { Tabs, useTab } from "../chrome";
import { ALL, KINDS, newId, ownFieldMenu } from "../equipment/kinds";
import SheetGrid, { type GridColumn, type GridEdit, type GridLine } from "../grid/SheetGrid";
import Ask, { type Question } from "../projects/Ask";
import { download } from "../projects/files";
import { editEcr, plant, usePlant } from "../projects/store";
import { editLibrary, library, useLibrary } from "./store";

type Tab = "all" | EquipKind;
const out = (id: string, title: string, width: number): GridColumn => ({ id, title, group: "out", kind: "text", width });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const kindName = (k: EquipKind) => KINDS.find((x) => x.key === k)!.label;
const items = (n: number) => `${n} item${n === 1 ? "" : "s"}`;
const gapId = (g: LibGap) => `${g.use.ecr}|${g.use.key}|${g.field}`;

/** The user's standard equipment, one list for all projects. */
export default function LibraryPage() {
  const st = usePlant(), { ready, lib, error, saving } = useLibrary();
  const [tab, setTab] = useTab<Tab>("library", ["all", ...ALL], "trafo");
  const [sel, setSel] = useState<{ tab: Tab; rows: number[] }>({ tab, rows: [] }), [find, setFind] = useState("");
  const [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null), [ask, setAsk] = useState<Question | null>(null);
  /** Values of entries from before a change on this page: items that still have them are offered for the update. */
  const [before, setBefore] = useState<Record<string, string>>({}), [ticks, setTicks] = useState<Record<string, boolean>>({});
  const past = useRef<LibSnap[]>([]), future = useRef<LibSnap[]>([]), file = useRef<HTMLInputElement>(null);
  const uses = useMemo(() => usesOf(st.projects), [st.projects]);
  const mine = useMemo(() => lib.entries.filter((e) => tab === "all" || e.kind === tab), [lib, tab]);
  useEffect(() => { setNote(null); }, [tab]);
  const columns = useMemo((): GridColumn[] => (tab === "all"
    ? [out("_name", "Name", 210), out("_kind", "Type", 150), out("_main", "Main data", 420), out("_used", "Used in", 90), out("_state", "Status", 100)]
    : [{ id: "name", title: "Name", group: "in", kind: "text", width: 200, series: true }, ...entryFields(lib, tab).map((f): GridColumn => ({ id: f.id, title: f.title, group: f.section === "Own fields" ? "own" : "in", kind: "text", width: f.width, ...(f.section === "Own fields" ? { menu: ownFieldMenu(lib, tab, f, setAsk) } : {}) })), out("_used", "Used in", 90), out("_state", "Status", 100)]), [tab, lib]);
  const lines = useMemo(() => {
    const names = new Map<string, number>();
    for (const e of mine) { const k = `${e.kind}|${e.name.toLowerCase()}`; names.set(k, (names.get(k) ?? 0) + 1); }
    return mine.map((e, n): GridLine => {
      const flag = !e.name ? "Give it a name." : names.get(`${e.kind}|${e.name.toLowerCase()}`)! > 1 ? "This name is used more than once." : "";
      return { row: n + 1, cells: { ...e.values, name: e.name, _name: e.name, _kind: kindName(e.kind), _main: mainData(lib, e), _used: items(uses.get(e.id)?.length ?? 0), _state: e.values.checked ? "checked" : "not checked" }, ...(flag ? { flags: { name: flag, _name: flag } } : {}) };
    });
  }, [mine, uses, lib]);
  const pick = useCallback((rows: number[]) => setSel({ tab, rows }), [tab]);
  if (!st.ready || !ready) return error ? <p role="alert" style={{ color: "#b3261e" }}>{error}</p> : <p>Opening…</p>;

  const chosen = sel.tab === tab ? sel.rows.flatMap((r) => mine[r - 1] ?? []) : [], one = chosen[0];
  const change = (f: (l: EquipLibrary) => EquipLibrary, keepRedo = false): LibSnap => {
    const now = library().lib, next = f(now), snap = snapEntries(now, next);
    if (!snap.length) return snap;
    setBefore((b) => { const n = { ...b }; for (const s of snap) for (const [k, v] of Object.entries(s.entry?.values ?? {})) if (next.entries.find((e) => e.id === s.id)?.values[k] !== v) n[`${s.id}|${k}`] ??= v; return n; });
    editLibrary(f);
    if (!keepRedo) { past.current = [...past.current.slice(-50), snap]; future.current = []; }
    return snap;
  };
  const step = (from: typeof past, to: typeof past) => () => { const v = from.current.pop(); if (!v) return; const s = change((l) => restoreEntries(l, v), true); if (s.length) to.current.push(s); setNote(null); };
  const undo = step(past, future), redo = step(future, past);
  const onEdit = (edits: GridEdit[]) => {
    if (tab === "all") return;
    const ids = new Map<number, string>();
    const l = edits.map((x): LibEdit => { const e = mine[x.row - 1]; if (!e && !ids.has(x.row)) ids.set(x.row, newId("q")); return { id: e?.id ?? ids.get(x.row)!, kind: tab, field: x.id, value: x.value, ...(e ? {} : { fresh: true }) }; });
    setNote(null); change((b) => setEntries(b, l));
  };
  const count = (k: Tab) => { const all = lib.entries.filter((e) => k === "all" || e.kind === k), t = find.trim().toLowerCase(); return t ? `${all.filter((e) => [e.name, ...Object.values(e.values)].some((v) => v.toLowerCase().includes(t))).length} of ${all.length}` : String(all.length); };
  const remove = () => {
    const n = chosen.reduce((s, e) => s + (uses.get(e.id)?.length ?? 0), 0), ids = chosen.map((e) => e.id);
    if (window.confirm(`Remove ${chosen.length === 1 ? `"${one.name || "this entry"}"` : `${chosen.length} entries`} from the library, for all projects?${n ? `\n\n${items(n)} took values from ${chosen.length === 1 ? "it" : "them"}. They keep their values.` : ""}`)) change((l) => removeEntries(l, ids));
  };
  const check = () => setAsk({ title: `Mark ${chosen.length} ${chosen.length === 1 ? "entry" : "entries"} as checked`, label: "Checked by", value: "", ok: "Mark checked", note: "The date is added. The name is only typed, it proves nothing. A later change to an entry clears its mark.", run: (v) => { const t = `${v}, ${today()}`, l = chosen.map((e) => ({ id: e.id, kind: e.kind, field: "checked", value: t })); change((b) => setEntries(b, l)); } });
  const save = async () => { const { libraryWorkbookBuffer } = await import("@/core/equipment-data-workbook"); download(await libraryWorkbookBuffer(lib), `Equipment_library_${today()}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); };
  const back = async (f: File) => {
    if (!/\.xlsx$/i.test(f.name)) return setNote({ bad: true, text: `"${f.name}" was not used: please choose an Excel .xlsx file.` });
    try {
      const { default: readAll } = await import("read-excel-file/universal");
      const r = readLibraryFile((await readAll(await f.arrayBuffer())) as unknown as Parameters<typeof readLibraryFile>[0], library().lib, () => newId("q"));
      if ("error" in r) return setNote({ bad: true, text: `"${f.name}" was not used. ${r.error}` });
      if (!r.edits.length) return setNote({ text: `"${f.name}" has the same data as the library. Nothing was changed.` });
      change((l) => setEntries(l, r.edits));
      setNote({ text: `From "${f.name}": ${r.added} new, ${r.changed} changed${r.cleared ? `, ${r.cleared} cell${r.cleared === 1 ? "" : "s"} now blank` : ""}. Entries that are not in the file stay. Undo takes it back.` });
    } catch (e) { setNote({ bad: true, text: `"${f.name}" could not be read: ${(e as Error).message}` }); }
  };
  const newField = () => { if (tab === "all") return; const id = newId("x_"); setAsk({ title: "New field", label: "Name, with the unit", value: "", ok: "Add", note: "The field is there in all projects.", check: (v) => fieldProblem(lib, tab, v), run: (v) => editLibrary((l) => addField(l, { id, kind: tab, title: v })) }); };

  const mineUses = one ? uses.get(one.id) ?? [] : [], gaps = one ? gapsOf(lib, one, mineUses) : [];
  const ticked = (g: LibGap) => ticks[`${one.id}|${gapId(g)}`] ?? (g.now === "" || before[`${one.id}|${g.field}`] === g.now), go = gaps.filter(ticked);
  const update = () => {
    const by = new Map<string, LibGap[]>();
    for (const g of go) { const k = `${g.use.project}|${g.use.ecr}`; by.set(k, [...(by.get(k) ?? []), g]); }
    for (const l of by.values()) if (plant().projects.some((p) => p.id === l[0].use.project)) editEcr(l[0].use.project, l[0].use.ecr, (e) => setEquip(e, l.map((g) => ({ key: g.use.key, id: g.field, value: g.next }))));
    setNote({ text: `${go.length} value${go.length === 1 ? "" : "s"} updated in ${items(new Set(go.map((g) => `${g.use.ecr}|${g.use.key}`)).size)}. Check marks of these items were cleared.` });
  };
  return (
    <div className="eq" style={{ fontSize: 13 }}>
      <style>{".eq button{padding:2px 8px;font-size:13px;white-space:nowrap}.eq-gap{border-collapse:collapse;width:100%}.eq-gap td,.eq-gap th{border:1px solid #d5d5cf;padding:2px 6px;text-align:center}.eq-gap th{background:#FCE4CC}"}</style>
      <h1 style={{ position: "absolute", width: 1, height: 1, margin: 0, overflow: "hidden", clipPath: "inset(50%)" }}>Library</h1>
      <Tabs inline tabs={[{ key: "all" as Tab, label: `All (${count("all")})` }, ...KINDS.map((k) => ({ key: k.key as Tab, label: `${k.label} (${count(k.key)})` }))]} value={tab} onChange={setTab} />
      <div role="toolbar" aria-label="Library" style={{ display: "flex", flexWrap: "wrap", gap: 7, alignItems: "center", background: "#EEF4FB", borderRadius: 6, padding: "2px 9px", margin: "4px 0 5px", minHeight: 28 }}>
        <b>{chosen.length || "None"} chosen</b>
        <button type="button" disabled={!chosen.length} onClick={check} style={{ background: "#fff" }}>✓ Mark checked</button>
        <button type="button" disabled={!chosen.length} onClick={remove} style={{ background: "#FBE3E1" }}>🗑 Remove</button>
        {tab !== "all" && <button type="button" onClick={newField} title="A column of your own, for example Paint shade" style={{ background: "#fff" }}>+ Field…</button>}
        <span style={{ flex: 1 }} />
        <span data-lib-saved role="status" style={{ color: error ? "#b3261e" : "#555", fontSize: 11.5 }}>{error ? "⚠ Not saved" : saving ? "Saving…" : "✓ Saved"}</span>
        <button type="button" onClick={undo} disabled={!past.current.length} aria-label="Undo" title="Undo (Ctrl+Z)">↶</button><button type="button" onClick={redo} disabled={!future.current.length} aria-label="Redo" title="Redo (Ctrl+Y)">↷</button>
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find" aria-label="Find in the library" style={{ width: 150, padding: "2px 8px" }} />
        <button type="button" onClick={() => void save()} title="The whole library in one Excel file, with empty lines for new entries" style={{ background: "#DDEBFA" }}>⬇ Excel</button>
        <button type="button" onClick={() => file.current?.click()} title="Bring a filled file back; it can also be dropped on the table" style={{ background: "#DDEBFA" }}>⬆ Import Excel</button>
        <input ref={file} type="file" accept=".xlsx" hidden aria-label="Library Excel file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void back(f); }} />
      </div>
      {error && <p role="alert" style={{ color: "#b3261e", margin: "0 0 5px" }}>{error}</p>}
      {note && <div role={note.bad ? "alert" : "status"} style={{ display: "flex", gap: 8, alignItems: "center", background: note.bad ? "#FBE3E1" : "#E3F6E7", borderRadius: 6, padding: "2px 9px", marginBottom: 5 }}><span style={{ flex: 1 }}>{note.text}</span><button type="button" onClick={() => setNote(null)}>OK</button></div>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 480px", minWidth: 0 }}>
          <SheetGrid key={tab} label="Library" fixed={tab === "all"} pin={1} columns={columns} lines={lines} nextRow={mine.length + 1} onEdit={onEdit} onSelect={pick} find={find} onFile={(f) => void back(f)} onUndo={undo} onRedo={redo} groupTitles={{ in: "Your entries", own: "Your fields", out: tab === "all" ? "" : "Status" }} height={`min(${110 + mine.length * 21}px, max(260px, calc(100dvh - var(--top, 34px) - 118px)))`} />
          <p style={{ color: "#666", margin: "5px 0" }}>{lib.entries.length ? "" : "The library starts empty: the app brings no data of makers. "}Type a new entry in the last line, bring an Excel file, or use “Save to library…” on an item of the <Link href="/equipment">Equipment page</Link>. One library for all projects. A changed entry is never put into items by itself.</p>
        </div>
        {one && <Side e={one} lib={lib} uses={mineUses.map((u) => u.label)} gaps={gaps} ticked={ticked} tick={(g, on) => setTicks({ ...ticks, [`${one.id}|${gapId(g)}`]: on })} n={go.length} update={update} />}
      </div>
      {ask && <Ask key={ask.title} q={ask} close={() => setAsk(null)} />}
    </div>
  );
}

function Side({ e, lib, uses, gaps, ticked, tick, n, update }: { e: LibEntry; lib: EquipLibrary; uses: string[]; gaps: LibGap[]; ticked: (g: LibGap) => boolean; tick: (g: LibGap, on: boolean) => void; n: number; update: () => void }) {
  return (
    <aside aria-label={`Entry ${e.name}`} style={{ flex: "0 1 430px", border: "1px solid #d5d5d0", borderRadius: 8, padding: "7px 10px", boxSizing: "border-box", background: "#fff", color: "#222", maxHeight: "calc(100dvh - var(--top, 34px) - 90px)", overflow: "auto" }}>
      <div style={{ display: "flex", gap: 7, alignItems: "center" }}><b style={{ fontSize: 15, flex: 1 }}>{e.name || "(no name)"}</b><span style={{ background: e.values.checked ? "#C6EFCE" : "#EEE", borderRadius: 10, padding: "1px 9px", fontSize: 11.5 }}>{e.values.checked ? `✓ ${e.values.checked}` : "not checked"}</span></div>
      <p style={{ margin: "4px 0", color: "#555" }}>{mainData(lib, e) || "No values yet."}</p>
      {!uses.length ? <p style={{ margin: "4px 0" }}>Not used in an item yet.</p> : <details><summary>Used in {items(uses.length)}</summary><ul style={{ margin: "3px 0", paddingLeft: 18 }}>{uses.map((u, i) => <li key={i}>{u}</li>)}</ul></details>}
      {gaps.length > 0 && <>
        <h2 style={{ fontSize: 14, margin: "9px 0 3px" }}>Items with other values</h2>
        <p style={{ margin: "0 0 5px" }}>Nothing is put into them without asking. Ticked at the start: blank cells, and values that this entry had before your change.</p>
        <table className="eq-gap"><thead><tr><th aria-label="Update" /><th>Item</th><th>Field</th><th>Now</th><th>Library</th></tr></thead><tbody>
          {gaps.slice(0, 300).map((g) => <tr key={gapId(g)}><td><input type="checkbox" aria-label={`Update ${g.title} of ${g.use.label}`} checked={ticked(g)} onChange={(x) => tick(g, x.target.checked)} /></td><td style={{ textAlign: "left" }}>{g.use.label}</td><td>{g.title}</td><td>{g.now || "–"}</td><td style={{ background: "#FFFBE6" }}>{g.next}</td></tr>)}
        </tbody></table>
        {gaps.length > 300 && <p style={{ margin: "4px 0" }}>And {gaps.length - 300} more.</p>}
        <button type="button" disabled={!n} onClick={update} style={{ background: "#D5EFDD", marginTop: 7 }}>✓ Update {n} value{n === 1 ? "" : "s"}</button>
      </>}
    </aside>
  );
}

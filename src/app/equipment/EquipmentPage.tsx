"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { addField, changeField, EMPTY_LIBRARY, entryFrom, equipmentOf, fieldProblem, fieldsOf, givenFields, linkOf, setEntries, showTypeKey, takeEntry, FEEDER_GIVEN, isFeederKind, readEquipment, sizeText, stateText, unmatched, type EquipEdit, type EquipField, type EquipItem, type EquipKind, type EquipLibrary, type FeederKind, type LibEntry } from "@/core";
import { Tabs, useTab } from "../chrome";
import { editLibrary, useLibrary } from "../library/store";
import { ALL, KINDS, newId, ownFieldMenu } from "./kinds";
import ShowFieldsButton from "./ShowFields";
import SheetGrid, { type GridColumn, type GridEdit, type GridLine } from "../grid/SheetGrid";
import Ask, { type Question } from "../projects/Ask";
import { download, fileBase } from "../projects/files";
import { here, open, usePlant } from "../projects/store";
import { useSummaries } from "../projects/useSummary";
import { useEquip } from "./useEquip";

/** Given columns: before the typed ones, and after them. */
const feeders = (k: FeederKind) => FEEDER_GIVEN[k].map((g): GridColumn => ({ id: `_${g.id}`, title: g.title, group: "out", kind: "text", width: g.width }));
const BEFORE: Record<EquipKind, GridColumn[]> = {
  breaker: feeders("breaker"), motor: feeders("motor"), drive: feeders("drive"), ct: feeders("ct"),
  trafo: [],
  panel: [{ id: "_name", title: "Panel", group: "out", kind: "text", width: 90 }, { id: "_type", title: "Type", group: "out", kind: "text", width: 65 }, { id: "_rating", title: "From the design", group: "out", kind: "text", width: 146 }],
  other: [{ id: "_name", title: "Panel", group: "out", kind: "text", width: 90, layout: true }, { id: "_type", title: "Type", group: "out", kind: "text", width: 140, layout: true }, { id: "_service", title: "Service", group: "out", kind: "text", width: 150, layout: true }],
};
const AFTER_TAG: GridColumn[] = [{ id: "_place", title: "Feeds", group: "out", kind: "text", width: 125 }, { id: "_kva", title: "Calculated kVA", group: "out", kind: "text", width: 138 }];
const END: GridColumn[] = [{ id: "_size", title: "W × D × H (mm)", group: "out", kind: "text", width: 145, layout: true }];
const LIB: GridColumn = { id: "_lib", title: "Library", group: "out", kind: "text", width: 130 };
const STATE: GridColumn = { id: "_state", title: "Data", group: "out", kind: "text", width: 110 };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
let checker = ""; // the name typed last, offered again
const pill = (bg: string): CSSProperties => ({ background: bg, borderRadius: 10, padding: "1px 9px", fontSize: 11.5, whiteSpace: "nowrap", color: "#222" });
const look = (i: EquipItem) => (i.gone ? "#FFC7CE" : i.missing.length || i.locked ? "#FFE9BF" : i.state === "checked" ? "#C6EFCE" : "#DCEBFB");

/** Equipment data of the open ECR: a sheet per kind, and all details of the item in use at the side. */
export default function EquipmentPage() {
  const st = usePlant(), { project, ecr } = here(st), router = useRouter();
  const list = useMemo(() => (ecr ? [ecr] : []), [ecr]), s = useSummaries(list)(ecr?.id ?? "");
  const equip = useEquip(project?.id, ecr), book = useLibrary(), lib = book.lib;
  const [kind, setKind] = useTab<EquipKind>("equipment", ALL, "trafo");
  const [sel, setSel] = useState<{ kind: EquipKind; rows: number[] }>({ kind, rows: [] }), [find, setFind] = useState(""), [onlyMissing, setOnlyMissing] = useState(false), [side, setSide] = useState(true);
  const [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null), [was, setWas] = useState<Map<string, Record<string, string>> | null>(null);
  const [ask, setAsk] = useState<Question | null>(null), [bulk, setBulk] = useState({ id: "make", value: "" });
  const file = useRef<HTMLInputElement>(null);
  const items = useMemo(() => (ecr && s ? equipmentOf(ecr, s) : []), [ecr, s]);
  const mine = useMemo(() => items.filter((i) => i.kind === kind), [items, kind]);
  useEffect(() => { setBulk({ id: "make", value: "" }); setOnlyMissing(false); }, [kind]);
  useEffect(() => { setWas(null); setNote(null); }, [ecr?.id]);
  const columns = useMemo(() => {
    const tags = (ecr?.shared?.items ?? []).filter((l) => (kind === "trafo" ? l.kind === "transformers" : l.kind === "panels" && /^(pmcc|pcc|imcc)$/i.test(l.type.trim())));
    const choices = tags.map((l) => ({ value: l.tag, label: [...new Set([l.tag, l.type, l.feeds && `feeds ${l.feeds}`])].filter(Boolean).join(" · ") }));
    const typed = fieldsOf(lib, kind).map((f): GridColumn => ({ id: f.id, title: f.title, group: f.section === "Own fields" ? "own" : "in", ...(f.section === "Own fields" ? { menu: ownFieldMenu(lib, kind, f, setAsk) } : {}), kind: "text", width: f.width, free: true, ...(f.id === "tag" || f.id === "layout" ? { series: true, ...(choices.length ? { kind: "list" as const, choices } : {}) } : {}) }));
    return kind === "trafo" ? [typed[0], ...AFTER_TAG, ...typed.slice(1), ...END, LIB, STATE] : [...BEFORE[kind], ...typed, ...(isFeederKind(kind) ? [] : END), LIB, STATE];
  }, [kind, ecr?.shared, lib]);
  const lines = useMemo(() => mine.map((i, n): GridLine => {
    const fields = fieldsOf(lib, kind), own = i.key.startsWith("l|"), link = linkOf(lib, kind, i.typed);
    return {
      row: n + 1, muted: i.gone, flags: i.differs, took: tookFrom(lib, i), was: was?.get(i.key),
      hints: Object.fromEntries(fields.filter((f) => i.missing.includes(f.title)).map((f) => [f.id, "to fill"])),
      cells: { ...Object.fromEntries(Object.entries(i.calc).map(([k, v]) => [`_${k}`, v])), ...i.typed, _lib: link ? `${link.entry.name || "(no name)"}${link.changed ? " (differs)" : ""}` : "", _name: i.name, _type: i.calc.type ?? "", _rating: i.calc.rating ?? "", _service: i.calc.service ?? "", ...(isFeederKind(kind) ? { _tag: i.calc.tag || (i.locked ? "no tag" : ""), _state: stateText(i) } : { _place: i.calc.pmcc ? `${i.calc.pmcc} ${i.calc.bus}` : i.calc.feeds ? `${i.calc.feeds} (layout)` : "", _kva: i.calc.kva || (kind !== "trafo" ? "" : own ? "not sized here" : "not in the design"), _size: sizeText(i.layout), _state: stateText(i) }), ...(own && kind === "trafo" ? { tag: i.name } : {}) },
    };
  }), [mine, kind, was, lib]);
  const pick = useCallback((rows: number[]) => setSel({ kind, rows }), [kind]); // with its kind: the rows of another tab do not count
  const picked = sel.kind === kind ? sel.rows : [];
  if (!st.ready) return <p>Opening…</p>;
  if (!project || !ecr || !st.at) return <p>No ECR is open. <Link href="/">Choose one on the Projects page</Link>.</p>;

  const set = (edits: EquipEdit[]) => {
    const free = edits.filter((e) => !e.key.startsWith("x|")), shut = new Set(edits.filter((e) => e.key.startsWith("x|")).map((e) => e.key)).size;
    const ok = free.filter((e) => !(e.id === "tag" && e.key.startsWith("l|"))); // the tag of the layout app is its business
    setNote(shut ? { bad: true, text: `${shut} item${shut === 1 ? "" : "s"} left out: the tag is missing or used more than once. Put it right in the load list first; details are kept by the tag.` } : ok.length < free.length ? { bad: true, text: "The tag of a transformer from the layout app is changed there. To give it a place in the design, type its tag in the row of the bus that it feeds." } : null);
    return equip.set(ok);
  };
  const onEdit = (edits: GridEdit[]) => void set(edits.flatMap((x) => (mine[x.row - 1] ? [{ key: mine[x.row - 1].key, id: x.id, value: x.value }] : [])));
  const chosen = picked.flatMap((r) => mine[r - 1] ?? []), one = chosen[0];
  const missing = mine.filter((i) => i.missing.length > 0 || i.locked), untagged = mine.filter((i) => i.locked).length, extra = kind === "panel" ? unmatched(ecr, items) : [];
  const count = (k: EquipKind) => { const all = items.filter((i) => i.kind === k), t = find.trim().toLowerCase(); if (!t) return String(all.length); return `${all.filter((i) => [i.name, sizeText(i.layout), stateText(i), ...Object.values(i.calc), ...Object.entries(i.typed).map(([k, v]) => (k === "lib" ? lib.entries.find((e) => e.id === v)?.name ?? "" : v))].some((v) => v.toLowerCase().includes(t))).length} of ${all.length}`; };
  const mark = () => {
    const ok = chosen.filter((i) => !i.missing.length && !i.locked), rest = chosen.length - ok.length;
    if (!ok.length) return setNote({ bad: true, text: "Nothing was marked: data is still missing in every chosen item." });
    setAsk({ title: `Mark ${ok.length} ${ok.length === 1 ? "item" : "items"} as checked`, label: "Checked by", value: checker, ok: "Mark checked", note: `${rest ? `${rest} chosen with missing data ${rest === 1 ? "is" : "are"} left out. ` : ""}The date is added. The name is only typed, it proves nothing. A later change to an item clears its mark.`, run: (v) => { checker = v; set(ok.map((i) => ({ key: i.key, id: "checked", value: `${v}, ${today()}` }))); } });
  };
  const out = async () => { const { equipmentWorkbookBuffer } = await import("@/core/equipment-data-workbook"); download(await equipmentWorkbookBuffer(project.name, ecr.name, items, (k) => fieldsOf(lib, k)), `Equipment_${fileBase(project.name)}_${fileBase(ecr.name)}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); };
  const back = async (f: File) => {
    if (!/\.xlsx$/i.test(f.name)) return setNote({ bad: true, text: `"${f.name}" was not used: please choose an Excel .xlsx file.` });
    try {
      const { default: readAll } = await import("read-excel-file/universal");
      const r = readEquipment((await readAll(await f.arrayBuffer())) as unknown as Parameters<typeof readEquipment>[0], items, (k) => fieldsOf(lib, k));
      if ("error" in r) return setNote({ bad: true, text: `"${f.name}" was not used. ${r.error}` });
      const strange = (r.unknown ? ` ${r.unknown} row${r.unknown === 1 ? "" : "s"} without a match in this ECR ${r.unknown === 1 ? "was" : "were"} left out.` : "") + (r.locked ? ` ${r.locked} changed row${r.locked === 1 ? "" : "s"} left out: the tag is missing or used more than once.` : "");
      if (!r.edits.length) return setNote({ bad: r.unknown + r.locked > 0, text: `"${f.name}" has the same data as this page. Nothing was changed.${strange}` });
      const before = new Map<string, Record<string, string>>();
      for (const e of r.edits) before.set(e.key, { ...before.get(e.key), [e.id]: items.find((i) => i.key === e.key)?.typed[e.id] ?? "" });
      set(r.edits); setWas(before);
      const first = items.find((i) => i.key === r.edits[0].key);
      if (first && !r.edits.some((e) => items.find((i) => i.key === e.key)?.kind === kind)) setKind(first.kind);
      setNote({ text: `Updated from "${f.name}": ${r.edits.length} cell${r.edits.length === 1 ? "" : "s"} changed${r.cleared ? `, ${r.cleared} of them now blank` : ""}. They are green; undo brings the old values back.${strange}` });
    } catch (e) { setNote({ bad: true, text: `"${f.name}" could not be read: ${(e as Error).message}` }); }
  };
  const step = (f: () => void) => () => { setWas(null); setNote(null); f(); };
  const entries = lib.entries.filter((e) => e.kind === kind), field = fieldsOf(lib, kind).find((f) => f.id === bulk.id) ?? fieldsOf(lib, kind)[0];
  const take = (entry: LibEntry, to: EquipItem[]) => {
    const all = to.map((i) => takeEntry(lib, entry, i, true)), n = all.reduce((x, t) => x + t.conflicts, 0), put = (replace: boolean) => set(to.flatMap((i) => takeEntry(lib, entry, i, replace).edits));
    if (!n) return void put(true);
    setAsk({ title: `${n} typed value${n === 1 ? "" : "s"} differ${n === 1 ? "s" : ""} from “${entry.name}”`, label: "What to do with them", value: "keep", choices: [{ value: "keep", label: "Keep them, fill the blank cells only" }, { value: "replace", label: "Replace them with the values of the library" }], ok: "Put in", run: (v) => put(v === "replace") });
  };
  const fromLibrary = () => setAsk({ title: `Fill ${chosen.length} ${chosen.length === 1 ? "item" : "items"} from the library`, label: "Entry", value: linkOf(lib, kind, one?.typed ?? {})?.entry.id ?? entries[0].id, choices: entries.map((e) => ({ value: e.id, label: `${e.name || "(no name)"}${e.values.checked ? "" : " (not checked)"}` })), note: "Tag, check note and remarks are not touched.", ok: "Next", run: (v) => { const e = entries.find((x) => x.id === v); if (e) take(e, chosen); } });
  const toLibrary = (i: EquipItem) => { const id = newId("q"); setAsk({ title: "Save to the library", label: "Name of the new entry", value: [i.typed.make, i.typed.model].filter(Boolean).join(" ").slice(0, 80), note: "For all projects. The values of this item are copied; tag, check note and remarks are not.", ok: "Save", check: (v) => (entries.some((e) => e.name.toLowerCase() === v.toLowerCase()) ? "There is already an entry with this name." : undefined),
    run: (v) => { const values = entryFrom(lib, kind, i.typed); editLibrary((l) => setEntries(l, [{ id, kind, field: "name", value: v, fresh: true }, ...Object.entries(values).map(([field, value]) => ({ id, kind, field, value, fresh: true }))])); set([{ key: i.key, id: "lib", value: id }]); } }); };
  const newField = () => { const id = newId("x_"); setAsk({ title: `New field for ${KINDS.find((k) => k.key === kind)!.label.replace(/^\S+ /, "")}`, label: "Name, with the unit", value: "", ok: "Add", note: "The field is there in all projects.", check: (v) => fieldProblem(lib, kind, v), run: (v) => editLibrary((l) => addField(l, { id, kind, title: v })) }); };
  const height = "max(260px, calc(100dvh - var(--top, 34px) - 118px))";
  return (
    <div className="eq" style={{ fontSize: 13 }}>
      <style>{".eq button{padding:2px 8px;font-size:13px;white-space:nowrap}.eq-side table{border-collapse:collapse;width:100%}.eq-side td{border:1px solid #d5d5cf;padding:0 6px;height:23px}.eq-side input{width:100%;box-sizing:border-box;border:none!important;background:transparent!important;font:inherit;padding:2px 0;text-align:center}.eq-side h3{font-size:11.5px;color:#666;margin:8px 0 3px;text-transform:uppercase;letter-spacing:.4px}"}</style>
      <h1 style={{ position: "absolute", width: 1, height: 1, margin: 0, overflow: "hidden", clipPath: "inset(50%)" }}>Equipment</h1>
      <div role="toolbar" aria-label="Equipment" style={{ display: "flex", flexWrap: "wrap", gap: 5, alignItems: "center", marginBottom: 4 }}>
        <Tabs inline tabs={KINDS.map((k) => ({ key: k.key, label: `${k.label} (${count(k.key)})` }))} value={kind} onChange={(k) => { setKind(k); if (!was) setNote(null); }} />
        <span style={{ flex: 1 }} />
        {(missing.length > 0 || onlyMissing) && <button type="button" aria-pressed={onlyMissing} onClick={() => setOnlyMissing(!onlyMissing)} title="Show only the items with data to fill in" style={{ background: onlyMissing ? "#E08A2E" : "#FFF1CC", color: onlyMissing ? "#fff" : undefined }}>⚠ Only missing ({missing.length})</button>}
        <button type="button" aria-pressed={side} onClick={() => setSide(!side)} title="All details of the chosen item, at the right" style={{ background: side ? "#B5EAD7" : "#F3F3F1" }}>Details</button>
        <ShowFieldsButton short type={kind === "trafo" ? "trafo" : kind === "other" ? showTypeKey(one?.calc.type ?? "") : "pmcc"} />
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 7, alignItems: "center", background: "#EEF4FB", borderRadius: 6, padding: "2px 9px", marginBottom: 5, minHeight: 28 }}>
        <b>{chosen.length || "None"} chosen</b>
        <label style={{ display: "inline-flex", gap: 5, alignItems: "center" }}>Set <select aria-label="Field to set" value={field.id} onChange={(e) => setBulk({ id: e.target.value, value: "" })}>{fieldsOf(lib, kind).filter((f) => !["tag", "layout", "checked"].includes(f.id)).map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}</select></label>
        <input aria-label="Value for all" value={bulk.value} maxLength={200} placeholder="value for all" onChange={(e) => setBulk({ ...bulk, value: e.target.value })} style={{ width: 105, padding: "2px 7px", background: "#FFFBE6" }} />
        <button type="button" disabled={!chosen.length || !bulk.value.trim()} onClick={() => { set(chosen.map((i) => ({ key: i.key, id: field.id, value: bulk.value }))); setBulk({ ...bulk, value: "" }); }} style={{ background: "#D5EFDD" }}>✏️ Set for {chosen.length || "all chosen"}</button>
        <button type="button" disabled={!chosen.length} onClick={mark} style={{ background: "#fff" }}>✓ Mark checked</button>
        <button type="button" disabled={!chosen.length || !entries.length} onClick={fromLibrary} title={entries.length ? "Fill the chosen items from an entry of the library" : "The library has no entry of this kind yet"} style={{ background: "#EBE3F8" }}>📚 Library…</button>
        <button type="button" disabled={!book.ready} onClick={newField} title="A column of your own, for example Paint shade" style={{ background: "#fff" }}>+ Field…</button>
        <span style={{ flex: 1 }} />
        <button type="button" onClick={step(equip.undo)} disabled={!equip.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)">↶</button><button type="button" onClick={step(equip.redo)} disabled={!equip.canRedo} aria-label="Redo" title="Redo (Ctrl+Y)">↷</button>
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find tag, type…" aria-label="Find equipment" style={{ width: 118, padding: "2px 8px" }} />
        <button type="button" onClick={() => void out()} disabled={!items.length} title="All lists in one Excel file" style={{ background: "#DDEBFA" }}>⬇ Excel</button>
        <button type="button" onClick={() => file.current?.click()} disabled={!items.length} title="Bring the changed Excel file back; it can also be dropped on the table" style={{ background: "#DDEBFA" }}>⬆ Excel back</button>
        <input ref={file} type="file" accept=".xlsx" hidden aria-label="Equipment Excel file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void back(f); }} />
      </div>
      {book.error && <p role="alert" style={{ color: "#b3261e", margin: "0 0 5px" }}>{book.error}</p>}
      {note && <div role={note.bad ? "alert" : "status"} style={{ display: "flex", gap: 8, alignItems: "center", background: note.bad ? "#FBE3E1" : "#E3F6E7", borderRadius: 6, padding: "2px 9px", marginBottom: 5 }}><span style={{ flex: 1 }}>{note.text}</span><button type="button" onClick={() => { setNote(null); setWas(null); }}>{was ? "Clear marks" : "OK"}</button></div>}
      {!s ? <p>Working out the design…</p> : !mine.length ? <p>{kind === "other" ? "The layout app has no other panels for this ECR." : isFeederKind(kind) && s.feeders.length ? "The load lists have none." : <>Nothing here yet. Add a load list on the <Link href="/ecr">ECR page</Link>{kind === "trafo" ? ", or transformers in the layout app" : ""}.</>}</p> : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 480px", minWidth: 0 }}>
            <SheetGrid key={`${ecr.id}${kind}`} label={`Equipment ${kind}`} fixed pin={isFeederKind(kind) ? 2 : 1} columns={columns} lines={lines} nextRow={mine.length + 1} onEdit={onEdit} onSelect={pick} find={find} only={onlyMissing ? new Set(missing.map((i) => mine.indexOf(i) + 1)) : null} onFile={(f) => void back(f)} onUndo={step(equip.undo)} onRedo={step(equip.redo)} groupTitles={{ in: "Your entries", own: "Your fields", out: "Given" }} height={`min(${66 + mine.length * 21}px, ${height})`} />
            {untagged > 0 && <p style={{ background: "#FFF4D6", color: "#222", borderRadius: 6, padding: "3px 9px", margin: "5px 0" }}><b>{untagged}</b> of these need a tag of their own first (orange). Details are kept by the tag, so that they stay with the right load when a list is replaced. <Link href="/load-list">Open the load list</Link></p>}
            {(kind === "breaker" || kind === "ct") && s.fixedFeeders > 0 && <p style={{ color: "#666", margin: "5px 0" }}>Not listed: {s.fixedFeeders} fixed PMCC/IMCC feeders, which the transformer sizing adds as an allowance. They are no single loads and have no tags.{kind === "ct" ? " The CTs of the IMCC incomers and bus couplers are not covered by the app yet." : ""}</p>}
            {extra.length > 0 && <p style={{ background: "#FFF4D6", color: "#222", borderRadius: 6, padding: "3px 9px", margin: "5px 0" }}>In the layout app without a match here: <b>{extra.map((l) => l.tag).join(", ")}</b>. Choose the tag in “Tag in layout app” to get its dimensions; the app does not guess it.</p>}
            <p style={{ color: "#666", margin: "5px 0" }}><small style={{ color: "#555" }}>{([["#F0F1F3", "Calculated"], ["#DCEBFB", "Layout app"], ["#FFFBE6", "Typed"], ["#E3D6F6", "From the library"]] as const).map(([c, t]) => <span key={t} style={{ marginRight: 9 }}><span aria-hidden style={{ display: "inline-block", width: 11, height: 11, border: "1px solid #bbb", background: c, verticalAlign: -1, marginRight: 4 }} />{t}</span>)}</small><br />Works like Excel: type, paste, drag to fill, undo. Click a row number, or drag over several, to choose items. Typed values are stored as they are; nothing is calculated or checked from them, except that a nameplate value that does not fit the design turns orange.</p>
          </div>
          {side && one && <Side key={one.key} item={one} lib={lib} save={book.ready && Object.keys(entryFrom(lib, kind, one.typed)).length ? () => toLibrary(one) : undefined} more={chosen.length - 1} height={height} set={(id, value) => set([{ key: one.key, id, value }])} sld={one.key.startsWith("t|") && !one.gone ? () => { open({ ...st.at!, pmcc: one.key.split("|")[1] }); router.push("/sld"); } : undefined} />}
        </div>)}
      {ask && <Ask key={ask.title} q={ask} close={() => setAsk(null)} />}
    </div>
  );
}

/** Fields of an item that hold the value of its library entry. */
function tookFrom(lib: EquipLibrary, i: EquipItem): Set<string> {
  const link = linkOf(lib, i.kind, i.typed);
  return new Set(link ? givenFields(lib, i.kind).filter((f) => link.entry.values[f.id] && link.entry.values[f.id] === i.typed[f.id]).map((f) => f.id) : []);
}

function Side({ item, more, height, set, sld, lib = EMPTY_LIBRARY, save }: { lib?: EquipLibrary; save?: () => void; item: EquipItem; more: number; height: string; set: (id: string, value: string) => void; sld?: () => void }) {
  const link = linkOf(lib, item.kind, item.typed), took = tookFrom(lib, item);
  const l = item.layout, trafo = item.kind === "trafo", own = item.key.startsWith("l|");
  const given = (title: string, value: string | undefined, from: "Design" | "Layout app") => (value ? <tr key={title}><td>{title}</td><td style={{ background: from === "Design" ? "#F0F1F3" : "#DCEBFB", textAlign: "center" }}>{value}</td><td style={{ color: "#777", whiteSpace: "nowrap" }}>{from === "Design" ? "Design" : "Layout"}</td></tr> : null);
  const mm = (n?: number) => (n ? `${n.toLocaleString("en-US")} mm` : undefined);
  const first: Record<EquipField["section"], ReactNode> = {
    Rating: isFeederKind(item.kind) ? <>{[...new Map([...FEEDER_GIVEN[item.kind], ...FEEDER_GIVEN.breaker, { id: "ct", title: "CT in the design" }, { id: "relay", title: "MPR use" }].map((g) => [g.id, g.title]))].map(([id, title]) => given(title, item.calc[id], "Design"))}</> : <>{given("Calculated rating", trafo ? item.calc.kva && `${item.calc.kva} kVA` : item.calc.rating, "Design")}{given("Feeds", trafo ? (item.calc.pmcc ? `${item.calc.pmcc}, bus ${item.calc.bus}` : undefined) : undefined, "Design")}{given("Load list", item.calc.from, "Design")}</>,
    Construction: !l ? null : <>{given("Type", l?.type, "Layout app")}{given("Service", l?.service, "Layout app")}{given("Feeds", l?.feeds, "Layout app")}{given("Width", mm(l?.w), "Layout app")}{given("Depth", mm(l?.d), "Layout app")}{given("Height", mm(l?.h), "Layout app")}{given("Floor", l?.floor === undefined ? undefined : String(l.floor), "Layout app")}</>,
    "Make and documents": null, "Own fields": null,
  };
  return (
    <aside className="eq-side" aria-label={`Details of ${item.name}`} style={{ flex: "0 1 350px", border: "1px solid #d5d5d0", borderRadius: 8, padding: "7px 10px", maxHeight: height, overflow: "auto", boxSizing: "border-box", background: "#fff", color: "#222" }}>
      <div style={{ display: "flex", gap: 7, alignItems: "center", flexWrap: "wrap" }}><b style={{ fontSize: 15 }}>{item.name}</b><span style={{ flex: 1 }} /><span style={pill(look(item))} title={item.missing.length ? `Missing: ${item.missing.join(", ")}` : undefined}>{stateText(item)}</span></div>
      {more > 0 && <small style={{ color: "#666" }}>The first of {more + 1} chosen items.</small>}
      {item.gone && <p style={{ margin: "4px 0", color: "#9a5a00" }}>Neither the design nor the layout has this item now. Its details are kept; clear the cells to remove it.</p>}
      {item.locked && <p style={{ margin: "4px 0", color: "#9a5a00" }}>{item.locked} <Link href="/load-list">Open the load list</Link></p>}
      {(["Rating", "Construction", "Own fields", "Make and documents"] as const).filter((x) => x === "Rating" || first[x] !== null || fieldsOf(lib, item.kind).some((f) => f.section === x)).map((x) => <section key={x}><h3>{x}</h3><table><tbody>
        {first[x]}
        {fieldsOf(lib, item.kind).filter((f) => f.section === x && !(f.id === "tag" && own)).map((f) => (
          <tr key={f.id} title={f.hint} hidden={!!item.locked || (f.id.startsWith("mpr") && !item.calc.relay && !item.gone)}><td style={{ width: "40%" }}>{f.title}</td><td style={{ background: item.differs[f.id] ? "#FFE1C2" : took.has(f.id) ? "#E3D6F6" : "#FFFBE6" }}><Entry key={item.typed[f.id] ?? ""} name={f.title} value={item.typed[f.id] ?? ""} hint={f.needed ? "to fill" : ""} save={(v) => set(f.id, v)} /></td><td style={{ color: item.differs[f.id] ? "#9a4a00" : "#777", width: "24%" }}>{item.differs[f.id] ?? (took.has(f.id) ? "Library" : item.typed[f.id] ? "Typed" : "–")}</td></tr>))}
      </tbody></table></section>)}
      {link && <p style={{ margin: "8px 0 0" }}>📚 From the library: <b>{link.entry.name || "(no name)"}</b>{link.changed ? ". Some values differ from the entry." : ""} <Link href="/library">Open the library</Link></p>}
      {save && !item.locked && <button type="button" onClick={save} style={{ background: "#EBE3F8", marginTop: 9, marginRight: 6 }}>📚 Save to library…</button>}
      {sld && <button type="button" onClick={sld} style={{ background: "#DDEBFA", marginTop: 9 }}>📐 Show the SLD of this PMCC</button>}
    </aside>
  );
}
function Entry({ name, value, hint, save }: { name: string; value: string; hint: string; save: (v: string) => void }) {
  const [v, setV] = useState(value);
  return <input aria-label={`${name}, details`} value={v} maxLength={200} placeholder={hint} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v.trim() !== value) save(v.trim()); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") setV(value); }} />;
}

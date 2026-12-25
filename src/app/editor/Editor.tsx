"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  addConnected, addEquipment, addSheet, align, autoConnect, commit, copy, distribute, editEquipment, exampleProject, group, lookup, move, moveToSheet, newId, newProject, nowIso, parseEditorProject, paste, problems,
  redo, remove, removeSheet, renderSheetSvg, rotate, setLayer, sheetUnits, startHistory, undo, ungroup, type Clip, type EditorProject, type History, type Pt, type SymbolStyle,
} from "@/core/editor";
import Canvas, { NONE, zoomAt, type Selection, type Tool, type View } from "./Canvas";
import { fileBase, projectFile, projectPdf, saveFile, symbolSheetPdf } from "./exports";
import { ExplorerPanel, LibraryPanel, PropertiesPanel } from "./panels";
import { deleteProject, lastProject, listProjects, loadProject, saveProject, type SavedProject } from "./storage";
import "./editor.css";

const PREFS = "opd:editor:prefs:v1";
interface Prefs { dark: boolean; grid: boolean; snap: boolean; style: SymbolStyle }
const DEFAULT_PREFS: Prefs = { dark: false, grid: true, snap: true, style: "iec" };
type SaveState = "saved" | "saving" | "unsaved" | "conflict" | "error";
const SAVE_TEXT: Record<SaveState, string> = { saved: "Saved in this browser", saving: "Saving…", unsaved: "Not saved yet", conflict: "Not saved: changed in another tab", error: "Not saved: browser storage failed" };

/** Simple line icons (16 x 16), drawn here so that no icon package is needed. */
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const I = {
  select: "M3 2l9 5-4 1.5L6.5 13z", wire: "M2 12h5V4h7M2 12h.01M14 4h.01", undo: "M6 3L2.5 6.5 6 10M3 6.5h6a4 4 0 010 7H6", redo: "M10 3l3.5 3.5L10 10M13 6.5H7a4 4 0 000 7h3",
  cut: "M4 12a2 2 0 100-.01M12 12a2 2 0 100-.01M5 10.5L11 2M11 10.5L5 2", copy: "M5 5h8v9H5zM3 11V2h7", paste: "M4 3h8v11H4zM6 2h4v2H6z", dup: "M2 2h8v8H2zM6 12v2h8V6h-2", del: "M3 4h10M6 4V2h4v2M4.5 4l.5 10h6l.5-10",
  rot: "M13 8a5 5 0 11-1.5-3.5M13 2v3h-3", group: "M2 2h5v5H2zM9 9h5v5H9zM7 4.5h4.5V9", ungroup: "M2 2h5v5H2zM9 9h5v5H9z", left: "M2 2v12M5 4h8v3H5zM5 9h5v3H5z", centre: "M8 1v14M3 4h10v3H3zM5 9h6v3H5z", right: "M14 2v12M3 4h8v3H3zM6 9h5v3H6z",
  top: "M2 2h12M4 5h3v8H4zM9 5h3v5H9z", middle: "M1 8h14M4 3h3v10H4zM9 5h3v6H9z", bottom: "M2 14h12M4 3h3v8H4zM9 6h3v5H9z", hor: "M2 3v10M14 3v10M6.5 5h3v6h-3z", ver: "M3 2h10M3 14h10M5 6.5h6v3H5z",
  plus: "M8 3v10M3 8h10", minus: "M3 8h10", fit: "M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4", open: "M2 13V3h4l1.5 2H14v8z", save: "M3 2h8l2 2v10H3zM5 2v4h5V2M5 14V9h6v5", pdf: "M4 1h5l4 4v10H4zM9 1v4h4", keys: "M1 4h14v8H1zM4 7h.01M7 7h.01M10 7h.01M5 10h6",
};

const SHORTCUTS: [string, string][] = [
  ["Mouse wheel", "Zoom"], ["Space + drag, or middle button", "Move the view"], ["Drag on empty space", "Select everything inside the box"], ["Shift + click", "Add to or take out of the selection"], ["Alt + click", "Pick one item of a group"],
  ["Drag from a terminal", "Draw a connection"], ["W / V", "Connection tool / Select tool"], ["Arrow keys (Shift: ×5)", "Move the selection by one grid step"], ["R", "Turn by 90°"], ["Delete", "Remove"], ["Ctrl+Z / Ctrl+Y", "Undo / redo"],
  ["Ctrl+C, X, V, D", "Copy, cut, paste, duplicate"], ["Ctrl+A", "Select all on this sheet"], ["Ctrl+G / Ctrl+Shift+G", "Group / ungroup"], ["F, + and −", "Fit the sheet, zoom in and out"], ["Ctrl+S", "Save now"], ["Esc", "Stop the current action"],
];

export default function Editor() {
  const [hist, setHistState] = useState<History | null>(null);
  const histRef = useRef<History | null>(null); // always the newest, so that two quick actions cannot lose one
  const setHist = useCallback((h: History | null) => { histRef.current = h; setHistState(h); }, []);
  const [sheetId, setSheetId] = useState("");
  const [selection, setSelection] = useState<Selection>(NONE);
  const [tool, setTool] = useState<Tool>({ kind: "select" });
  const [view, setView] = useState<View>({ x: 20, y: 20, k: 0.6 });
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const [ribbon, setRibbon] = useState<"home" | "arrange" | "view" | "project">("home");
  const [leftTab, setLeftTab] = useState<"library" | "explorer">("library");
  const [panels, setPanels] = useState({ l: true, r: true });
  const [msg, setMsg] = useState<{ text: string; warn: boolean }>({ text: "", warn: false });
  const [menu, setMenu] = useState<Pt | null>(null);
  const [dialog, setDialog] = useState<"projects" | "keys" | "sheet" | null>(null);
  const [saved, setSaved] = useState<SavedProject[]>([]);
  const [asking, setAsking] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [pointer, setPointer] = useState<Pt | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const clip = useRef<Clip | null>(null), pastes = useRef(0);
  const rev = useRef(0), savedProject = useRef<EditorProject | null>(null), saving = useRef<Promise<void> | null>(null), blocked = useRef(false);
  const holder = useRef<HTMLDivElement>(null), fileInput = useRef<HTMLInputElement>(null);

  const project = hist?.present ?? null;
  const say = useCallback((text: string, warn = false) => setMsg({ text, warn }), []);

  /* ----------------------------------------------- saving ------------------------------------------------ */
  const saveNow = useCallback(async (): Promise<void> => {
    if (saving.current) return saving.current; // the save under way goes on until the newest state is stored
    const run = (async () => {
      for (let p = histRef.current?.present; p && p !== savedProject.current && !blocked.current; p = histRef.current?.present) {
        setSaveState("saving");
        try {
          const r = await saveProject(p, rev.current);
          if (r === "conflict") { blocked.current = true; setSaveState("conflict"); return; }
          rev.current = r; savedProject.current = p; lastProject.set(p.id); setSaveState("saved");
        } catch (e) { setSaveState("error"); say(`Could not save in this browser: ${(e as Error).message} Use Project > Save file.`, true); return; }
      }
    })();
    saving.current = run;
    try { await run; } finally { saving.current = null; }
  }, [say]);
  useEffect(() => {
    if (!project) return;
    if (project === savedProject.current && !saving.current) { if (!blocked.current) setSaveState("saved"); return; } // undone back to what is stored
    if (!blocked.current) setSaveState("unsaved");
    const t = setTimeout(() => void saveNow(), 500);
    return () => clearTimeout(t);
  }, [project, saveNow]);
  useEffect(() => {
    const hide = () => { if (document.visibilityState === "hidden") void saveNow(); };
    const leave = (e: BeforeUnloadEvent) => { const p = histRef.current?.present; if (p && p !== savedProject.current) { void saveNow(); e.preventDefault(); } };
    document.addEventListener("visibilitychange", hide); window.addEventListener("beforeunload", leave);
    return () => { document.removeEventListener("visibilitychange", hide); window.removeEventListener("beforeunload", leave); void saveNow(); };
  }, [saveNow]);

  /* ----------------------------------------- opening and changing ---------------------------------------- */
  const fit = useCallback((sheet?: string) => {
    const doc = histRef.current?.present, r = holder.current?.querySelector("svg[role=application]")?.getBoundingClientRect() ?? holder.current?.getBoundingClientRect();
    const s = doc?.sheets.find((x) => x.id === (sheet ?? sheetId)) ?? doc?.sheets[0];
    if (!s || !r || r.width < 50) return;
    const u = sheetUnits(s), k = Math.min((r.width - 24) / u.w, (r.height - 24) / u.h);
    setView({ k, x: (r.width - u.w * k) / 2, y: (r.height - u.h * k) / 2 });
  }, [sheetId]);
  // Fitting on open and on a change of sheet waits until the panels are on the page: they decide how wide the drawing is.
  const [fitSheet, setFitSheet] = useState<{ id: string } | null>(null);
  const fitRef = useRef(fit);
  fitRef.current = fit;
  useLayoutEffect(() => { if (fitSheet) fitRef.current(fitSheet.id); }, [fitSheet]);

  const show = useCallback((p: EditorProject, r: number, stored: boolean) => {
    rev.current = r; blocked.current = false; savedProject.current = stored ? p : null;
    setHist(startHistory(p)); setSheetId(p.sheets[0].id); setSelection(NONE); setTool({ kind: "select" }); setDialog(null); setSaveState(stored ? "saved" : "unsaved");
    if (stored) lastProject.set(p.id);
    setFitSheet({ id: p.sheets[0].id });
  }, [setHist]);
  const switchTo = async (p: EditorProject) => { await saveNow(); if (stuck()) return; show(p, 0, false); };
  /** True when the open project could not be saved: replacing it would lose work. */
  const stuck = () => { const p = histRef.current?.present; const s = !!p && p !== savedProject.current; if (s) say("The open project is not saved. Save it as a file first (Project > Save file), then reload it here.", true); return s; };

  const refreshList = useCallback(async () => { try { setSaved(await listProjects()); } catch (e) { say(`Saved projects cannot be read: ${(e as Error).message}`, true); } }, [say]);
  useEffect(() => {
    let gone = false;
    try { const t = JSON.parse(localStorage.getItem(PREFS) ?? "{}") as Partial<Prefs>; setPrefsState({ dark: t.dark === true, grid: t.grid !== false, snap: t.snap !== false, style: t.style === "ansi" ? "ansi" : "iec" }); } catch { /* defaults */ }
    if (window.innerWidth <= 900) setPanels({ l: false, r: false });
    void (async () => {
      const id = lastProject.get();
      try { const r = id ? await loadProject(id) : null; if (gone) return; if (r) show(r.project, r.rev, true); else setDialog("projects"); }
      catch (e) { if (!gone) { say(`The last project could not be opened: ${(e as Error).message}`, true); setDialog("projects"); } }
      await refreshList();
      if (!gone) setReady(true);
    })();
    return () => { gone = true; };
  }, [show, refreshList, say]);
  const setPrefs = (patch: Partial<Prefs>) => setPrefsState((o) => { const n = { ...o, ...patch }; try { localStorage.setItem(PREFS, JSON.stringify(n)); } catch { /* storage blocked */ } return n; });

  const apply = useCallback((next: EditorProject, text = "", warn = false) => { const h = histRef.current; if (!h) return; setHist(commit(h, next)); say(text, warn); }, [setHist, say]);
  const change = (f: (p: EditorProject) => EditorProject, text = "") => { const h = histRef.current; if (h) apply(f(h.present), text); };
  const go = (id: string) => {
    if (!project) return;
    const pl = lookup(project).placement.get(id), r = holder.current?.getBoundingClientRect();
    if (!pl || !r) return;
    setSheetId(pl.sheetId); setSelection({ items: new Set([id]), wires: new Set() });
    setView((v) => { const k = Math.max(v.k, 0.8); return { k, x: r.width / 2 - pl.x * k, y: r.height / 2 - pl.y * k }; });
  };
  const time = (step: (h: History) => History) => {
    const h = histRef.current; if (!h) return;
    const n = step(h); if (n === h) return;
    setHist(n); say("");
    const ids = new Set(n.present.equipment.map((e) => e.id)), cs = new Set(n.present.connections.map((c) => c.id));
    setSelection((s) => ({ items: new Set([...s.items].filter((i) => ids.has(i))), wires: new Set([...s.wires].filter((i) => cs.has(i))) }));
    setSheetId((s) => (n.present.sheets.some((x) => x.id === s) ? s : n.present.sheets[0].id));
  };

  const items = selection.items, any = items.size > 0, anything = any || selection.wires.size > 0;
  const act = {
    undo: () => time(undo), redo: () => time(redo),
    del: () => { if (anything) { change((p) => remove(p, items, selection.wires), "Removed. Ctrl+Z brings it back."); setSelection(NONE); } },
    copy: () => { if (project && any) { clip.current = copy(project, items); pastes.current = 0; say(`${items.size} item${items.size > 1 ? "s" : ""} copied.`); } },
    cut: () => { act.copy(); act.del(); },
    paste: () => { if (!project) return; if (!clip.current) { say("Nothing has been copied yet."); return; } pastes.current++; const r = paste(project, clip.current, sheetId, 40 * pastes.current, 40 * pastes.current); apply(r.project, "Pasted with the next free tags."); setSelection({ items: r.ids, wires: new Set() }); },
    dup: () => { if (!project || !any) return; const r = paste(project, copy(project, items), sheetId, 40, 40); apply(r.project, "Duplicated with the next free tags."); setSelection({ items: r.ids, wires: new Set() }); },
    all: () => { if (!project) return; const open = new Set(project.layers.filter((l) => l.visible && !l.locked).map((l) => l.id)); setSelection({ items: new Set(project.placements.filter((x) => x.sheetId === sheetId && open.has(x.layerId)).map((x) => x.equipmentId)), wires: new Set() }); },
    rotate: () => change((p) => rotate(p, items)), group: () => change((p) => group(p, items), "Grouped."), ungroup: () => change((p) => ungroup(p, items), "Ungrouped."),
    nudge: (dx: number, dy: number) => change((p) => move(p, items, dx, dy)),
    zoom: (f: number) => { const r = holder.current?.getBoundingClientRect(); if (r) setView((v) => zoomAt(v, f, r.width / 2, r.height / 2)); },
  };
  const place = (type: string, x: number, y: number) => {
    const h = histRef.current; if (!h) return;
    const r = addEquipment(h.present, type, sheetId, x, y), a = autoConnect(r.project, new Set([r.id]));
    apply(a.project, a.warning ?? (a.made ? `Placed and connected (${a.made}).` : "Placed."), !!a.warning);
    setSelection({ items: new Set([r.id]), wires: new Set() });
  };
  const addTo = (type: string) => {
    const h = histRef.current; if (!h || items.size !== 1) return;
    const from = [...items][0], r = addConnected(h.present, type, from);
    if (r.error || !r.id) { say(r.error ?? "", true); return; }
    apply(r.project, r.warning ?? "Added and connected.", !!r.warning);
    // Feeders are added to a busbar one after another, so the busbar stays selected; along a feeder the selection moves on.
    if (lookup(h.present).equipment.get(from)?.type !== "busbar") setSelection({ items: new Set([r.id]), wires: new Set() });
  };

  /* ---------------------------------------------- files --------------------------------------------------- */
  const output = async (f: () => Promise<string | [string, boolean]>) => { setBusy(true); try { const r = await f(); if (typeof r === "string") say(r); else say(...r); } catch (e) { say(`Could not create the file: ${(e as Error).message}`, true); } finally { setBusy(false); } };
  const toFile = () => { if (project) { saveFile(projectFile(project), `${fileBase(project.name)}.opd.json`); say("Project file saved. Keep it as your backup, or send it to a colleague."); } };
  const toPdf = () => project && output(async () => { const r = await projectPdf(project, prefs.style); saveFile(r.blob, `${fileBase(project.name)}_SLD.pdf`); return r.warnings.length ? [`PDF saved. Check: ${r.warnings.join("; ")}.`, true] : "PDF saved, one page per sheet."; });
  const toSvg = () => { if (!project) return; const s = project.sheets.find((x) => x.id === sheetId)!; saveFile(new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${renderSheetSvg(project, sheetId, { style: prefs.style }).svg}\n`], { type: "image/svg+xml" }), `${fileBase(project.name)}_${fileBase(s.name)}.svg`); say("SVG of this sheet saved."); };
  const toSymbols = () => output(async () => { saveFile(await symbolSheetPdf(), "Symbol_library.pdf"); return "Symbol sheet saved."; });
  const fromFile = async (f: File) => {
    const r = parseEditorProject(await f.text());
    if (!r.ok) { say(`"${f.name}" was not opened. ${r.errors.join(" ")}`, true); return; }
    let p = r.project;
    // A project already in this browser is never overwritten by a file: the file becomes a project of its own.
    try { if (await loadProject(p.id)) p = { ...p, id: newId(), name: `${p.name} (from file)`, modifiedAt: nowIso() }; } catch { p = { ...p, id: newId() }; }
    await switchTo(p);
  };
  const openSaved = async (id: string) => {
    await saveNow();
    if (id !== project?.id && stuck()) return;
    try { const r = await loadProject(id); if (r) show(r.project, r.rev, true); else say("This project is no longer in the browser.", true); } catch (e) { say((e as Error).message, true); }
  };
  const drop = async (id: string) => {
    try {
      await saveNow(); await deleteProject(id); setAsking(null);
      if (id === histRef.current?.present.id) { savedProject.current = null; blocked.current = false; setHist(null); setSelection(NONE); }
      await refreshList();
    } catch (e) { say((e as Error).message, true); }
  };
  const keepMine = async () => { if (project) { const p = { ...project, id: newId(), name: `${project.name} (my copy)`, modifiedAt: nowIso() }; show(p, 0, false); } };

  /* --------------------------------------------- keyboard ------------------------------------------------- */
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const t = e.target as HTMLElement;
    if (e.key === "Escape") { if (menu) setMenu(null); else if (dialog && project) setDialog(null); else if (tool.kind !== "select") setTool({ kind: "select" }); return; }
    if (dialog || !project || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest?.("[role=dialog]")) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    const run = (f: () => void) => { e.preventDefault(); f(); };
    if (mod) {
      if (k === "z") run(e.shiftKey ? act.redo : act.undo); else if (k === "y") run(act.redo); else if (k === "c" && any) run(act.copy); else if (k === "x" && any) run(act.cut); else if (k === "v") run(act.paste);
      else if (k === "d") run(act.dup); else if (k === "a") run(act.all); else if (k === "g") run(e.shiftKey ? act.ungroup : act.group); else if (k === "s") run(() => void saveNow());
      return;
    }
    if (e.altKey) return;
    const arrow = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
    if (arrow && any && t.getAttribute("role") !== "tab") run(() => { const s = (prefs.snap ? 10 : 1) * (e.shiftKey ? 5 : 1); act.nudge(arrow[0] * s, arrow[1] * s); });
    else if (k === "delete" || k === "backspace") run(act.del); else if (k === "r" && any) run(act.rotate); else if (k === "w") run(() => setTool({ kind: "wire" })); else if (k === "v") run(() => setTool({ kind: "select" }));
    else if (k === "f") run(() => fit()); else if (k === "+" || k === "=") run(() => act.zoom(1.25)); else if (k === "-") run(() => act.zoom(0.8)); else if (k === "?") run(() => setDialog("keys"));
    else if (k === " " && t.getAttribute("role") === "application") e.preventDefault();
  };
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, []);

  // Items on a layer that is hidden or locked cannot stay selected.
  useEffect(() => {
    if (!project) return;
    const open = new Set(project.layers.filter((l) => l.visible && !l.locked).map((l) => l.id)), at = lookup(project).placement;
    setSelection((s) => { const n = [...s.items].filter((i) => at.has(i) && open.has(at.get(i)!.layerId)); return n.length === s.items.size ? s : { items: new Set(n), wires: s.wires }; });
  }, [project]);

  const issues = useMemo(() => (project ? problems(project) : []), [project]);
  const B = ({ i, t, on, off, pressed, tip }: { i: string; t: string; on: () => void; off?: boolean; pressed?: boolean; tip?: string }) => <button type="button" title={tip ?? t} disabled={off || !project} aria-pressed={pressed} onClick={on}><Icon d={i} />{t}</button>;
  const tabs: { k: typeof ribbon; t: string }[] = [{ k: "home", t: "Home" }, { k: "arrange", t: "Arrange" }, { k: "view", t: "View" }, { k: "project", t: "Project" }];
  const two = items.size < 2;
  const ribbons: Record<typeof ribbon, ReactNode> = {
    home: <>
      {B({ i: I.select, t: "Select", tip: "Select and move (V)", on: () => setTool({ kind: "select" }), pressed: tool.kind === "select" })}{B({ i: I.wire, t: "Connect", tip: "Draw a connection from terminal to terminal (W)", on: () => setTool({ kind: "wire" }), pressed: tool.kind === "wire" })}<i />
      {B({ i: I.undo, t: "Undo", tip: "Undo (Ctrl+Z)", on: act.undo, off: !hist?.past.length })}{B({ i: I.redo, t: "Redo", tip: "Redo (Ctrl+Y)", on: act.redo, off: !hist?.future.length })}<i />
      {B({ i: I.cut, t: "Cut", on: act.cut, off: !any })}{B({ i: I.copy, t: "Copy", on: act.copy, off: !any })}{B({ i: I.paste, t: "Paste", on: act.paste })}{B({ i: I.dup, t: "Duplicate", tip: "Duplicate with new tags (Ctrl+D)", on: act.dup, off: !any })}<i />
      {B({ i: I.rot, t: "Turn", tip: "Turn by 90° (R)", on: act.rotate, off: !any })}{B({ i: I.del, t: "Delete", on: act.del, off: !anything })}
    </>,
    arrange: <>
      {([["left", "Left"], ["centre", "Centre"], ["right", "Right"], ["top", "Top"], ["middle", "Middle"], ["bottom", "Bottom"]] as const).map(([k, t]) => <span key={k}>{B({ i: I[k], t, tip: `Align: ${t.toLowerCase()}`, on: () => change((p) => align(p, items, k)), off: two })}</span>)}<i />
      {B({ i: I.hor, t: "Space across", tip: "Equal spacing from left to right", on: () => change((p) => distribute(p, items, "x")), off: items.size < 3 })}{B({ i: I.ver, t: "Space down", tip: "Equal spacing from top to bottom", on: () => change((p) => distribute(p, items, "y")), off: items.size < 3 })}<i />
      {B({ i: I.group, t: "Group", on: act.group, off: two })}{B({ i: I.ungroup, t: "Ungroup", on: act.ungroup, off: !any })}{B({ i: I.rot, t: "Turn", on: act.rotate, off: !any })}
    </>,
    view: <>
      {B({ i: I.plus, t: "Zoom in", on: () => act.zoom(1.25) })}{B({ i: I.minus, t: "Zoom out", on: () => act.zoom(0.8) })}{B({ i: I.fit, t: "Fit sheet", tip: "Fit the sheet (F)", on: () => fit() })}<i />
      {B({ i: "M2 2h12v12H2zM6 2v12M10 2v12M2 6h12M2 10h12", t: "Grid", on: () => setPrefs({ grid: !prefs.grid }), pressed: prefs.grid })}{B({ i: "M3 3v5a5 5 0 0010 0V3h-3v5a2 2 0 01-4 0V3z", t: "Snap", tip: "Snap to the grid", on: () => setPrefs({ snap: !prefs.snap }), pressed: prefs.snap })}<i />
      {B({ i: "M8 1v3M8 12v3M8 12L4 5M6 4h4", t: "IEC symbols", on: () => setPrefs({ style: "iec" }), pressed: prefs.style === "iec" })}{B({ i: "M8 1v3M8 12v3M4 4h8v8H4z", t: "ANSI symbols", on: () => setPrefs({ style: "ansi" }), pressed: prefs.style === "ansi" })}<i />
      {B({ i: "M13 9.5A5.5 5.5 0 016.5 3 5.5 5.5 0 1013 9.5z", t: "Dark", tip: "Dark theme (files are always black on white)", on: () => setPrefs({ dark: !prefs.dark }), pressed: prefs.dark })}
      {B({ i: "M2 2h12v12H2zM6 2v12", t: "Left panel", on: () => setPanels((x) => ({ ...x, l: !x.l })), pressed: panels.l })}{B({ i: "M2 2h12v12H2zM10 2v12", t: "Right panel", on: () => setPanels((x) => ({ ...x, r: !x.r })), pressed: panels.r })}
    </>,
    project: <>
      <button type="button" onClick={() => { setAsking(null); void saveNow().then(refreshList); setDialog("projects"); }}><Icon d={I.open} />Projects</button>
      <button type="button" onClick={() => fileInput.current?.click()}><Icon d={I.open} />Open file</button>{B({ i: I.save, t: "Save file", tip: "Save the project as a file: your backup", on: toFile })}<i />
      {B({ i: I.pdf, t: "PDF", tip: "All sheets, one page each", on: () => void toPdf(), off: busy })}{B({ i: I.pdf, t: "SVG", tip: "This sheet", on: toSvg })}
      <button type="button" disabled={busy} title="All library symbols, for checking" onClick={() => void toSymbols()}><Icon d={I.pdf} />Symbol sheet</button><i />
      <button type="button" onClick={() => setDialog("keys")}><Icon d={I.keys} />Shortcuts</button>
    </>,
  };
  const one = items.size === 1 && project ? lookup(project).equipment.get([...items][0]) : undefined;
  const M = ({ t, k, on, off }: { t: string; k?: string; on: () => void; off?: boolean }) => <button type="button" role="menuitem" disabled={off} onClick={() => { setMenu(null); on(); }}>{t}{k && <kbd>{k}</kbd>}</button>;

  return (
    <div className="ed" data-theme={prefs.dark ? "dark" : "light"} data-ready={ready}>
      <div className="tabs" role="tablist" aria-label="Ribbon">
        {tabs.map((x) => <button key={x.k} type="button" role="tab" aria-selected={ribbon === x.k} onClick={() => setRibbon(x.k)}>{x.t}</button>)}
        <b style={{ marginLeft: "auto", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={project?.name}>{project?.name}</b>
      </div>
      <div className="ribbon" role="toolbar" aria-label={`${ribbon} commands`}>{ribbons[ribbon]}</div>
      <div className="body">
        {panels.l && (
          <div className="side l">
            <div className="tabs" role="tablist" aria-label="Left panel">
              <button type="button" role="tab" aria-selected={leftTab === "library"} onClick={() => setLeftTab("library")}>Library</button>
              <button type="button" role="tab" aria-selected={leftTab === "explorer"} onClick={() => setLeftTab("explorer")}>Explorer ({project?.equipment.length ?? 0})</button>
            </div>
            {leftTab === "library" || !project ? <LibraryPanel style={prefs.style} dark={prefs.dark} active={tool.kind === "place" ? tool.type : undefined} canAdd={!!one} onPick={(type, drag) => project && setTool({ kind: "place", type, drag })} onAdd={addTo} />
              : <ExplorerPanel project={project} selected={items} onGo={go} />}
          </div>
        )}
        <div className="cv" ref={holder}>
          {project && <Canvas project={project} sheetId={sheetId} style={prefs.style} dark={prefs.dark} grid={prefs.grid} snap={prefs.snap} view={view} setView={setView} selection={selection} setSelection={setSelection} tool={tool} setTool={setTool} apply={apply} place={place} say={say} onMenu={(x, y) => setMenu({ x, y })} onPointer={setPointer} />}
        </div>
        {panels.r && project && (
          <div className="side r" aria-label="Properties">
            <div className="tabs"><b style={{ padding: "7px 4px" }}>{one ? "Properties" : any || selection.wires.size ? "Selection" : "Project and sheet"}</b></div>
            <PropertiesPanel project={project} sheetId={sheetId} items={items} wires={selection.wires.size} problems={issues} act={{
              edit: (id, patch) => change((p) => editEquipment(p, id, patch)), setLayer: (id) => change((p) => setLayer(p, items, id)), go, update: (f) => change((p) => ({ ...f(p), modifiedAt: nowIso() })),
              toSheet: (id) => { const r = moveToSheet(project, items, id); apply(r.project, r.cut ? `Moved. ${r.cut} connection(s) to items left behind were removed.` : "Moved.", r.cut > 0); setSheetId(id); },
              addLayer: () => change((p) => ({ ...p, modifiedAt: nowIso(), layers: [...p.layers, { id: newId(), name: `Layer ${p.layers.length + 1}`, visible: true, locked: false }] })),
            }} />
          </div>
        )}
      </div>
      {project && (
        <div className="sheets">
          <div role="tablist" aria-label="Sheets" style={{ display: "flex" }}>{project.sheets.map((s) => <button key={s.id} type="button" role="tab" aria-selected={s.id === sheetId} onClick={() => { setSheetId(s.id); setSelection(NONE); setFitSheet({ id: s.id }); }}>{s.name}</button>)}</div>
          <button type="button" title="Add a sheet" aria-label="Add a sheet" onClick={() => { const r = addSheet(project); apply(r.project); setSheetId(r.id); setSelection(NONE); }}>+</button>
          {project.sheets.length > 1 && <button type="button" onClick={() => setDialog("sheet")}>Remove sheet</button>}
        </div>
      )}
      <div className="status">
        <span className={`msg${msg.warn ? " warn" : ""}`} aria-live="polite" title={msg.text}>{msg.text || (tool.kind === "place" ? "Click on the drawing to place. Esc to stop." : tool.kind === "wire" ? "Drag from a terminal or busbar to another. Esc to stop." : "")}</span>
        {issues.length > 0 && <button type="button" className="warn" style={{ padding: "0 8px" }} onClick={() => { setSelection(NONE); setPanels((x) => ({ ...x, r: true })); }}>{issues.length} to check</button>}
        <span className="num">{items.size ? `${items.size} selected` : `${project?.equipment.length ?? 0} items`}</span>
        <span className="num" style={{ minWidth: 86 }}>{pointer ? `${Math.round(pointer.x / 4)}, ${Math.round(pointer.y / 4)} mm` : ""}</span><span className="num">{Math.round(view.k * 100)} %</span>
        <span className={`num${saveState === "conflict" || saveState === "error" ? " warn" : ""}`} data-save={saveState}>{project ? SAVE_TEXT[saveState] : ""}</span>
        {saveState === "conflict" && project && <><button type="button" onClick={() => void keepMine()}>Keep mine as a copy</button><button type="button" onClick={() => { savedProject.current = project; void openSaved(project.id); }}>Load the other version</button></>}
      </div>

      {menu && <>
        <div style={{ position: "fixed", inset: 0, zIndex: 29 }} onPointerDown={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
        <div className="menu" role="menu" style={{ left: Math.min(menu.x, window.innerWidth - 220), top: Math.max(4, Math.min(menu.y, window.innerHeight - 300)) }}>
          {anything ? <>{M({ t: "Turn 90°", k: "R", on: act.rotate, off: !any })}{M({ t: "Duplicate", k: "Ctrl+D", on: act.dup, off: !any })}{M({ t: "Copy", k: "Ctrl+C", on: act.copy, off: !any })}{M({ t: "Cut", k: "Ctrl+X", on: act.cut, off: !any })}{M({ t: "Group", k: "Ctrl+G", on: act.group, off: two })}{M({ t: "Ungroup", on: act.ungroup, off: !any })}{M({ t: "Delete", k: "Del", on: act.del })}</>
            : <>{M({ t: "Paste", k: "Ctrl+V", on: act.paste, off: !clip.current })}{M({ t: "Select all", k: "Ctrl+A", on: act.all })}{M({ t: "Fit sheet", k: "F", on: () => fit() })}{M({ t: "Undo", k: "Ctrl+Z", on: act.undo, off: !hist?.past.length })}</>}
        </div>
      </>}

      {dialog && <div className="veil" onPointerDown={(e) => { if (e.target === e.currentTarget && project) setDialog(null); }}>
        <div className="dlg" role="dialog" aria-modal="true" aria-label={dialog === "projects" ? "Projects" : dialog === "keys" ? "Shortcuts" : "Remove sheet"}>
          {dialog === "projects" && <>
            <h2>SLD projects</h2>
            <div className="acts"><button type="button" onClick={() => void switchTo(newProject())}>New project</button><button type="button" onClick={() => void switchTo(exampleProject())}>Open the example</button><button type="button" onClick={() => fileInput.current?.click()}>Open a project file</button></div>
            <p className="small mute">Projects are stored in this browser only; nothing is sent to a server. Clearing the browser data deletes them, so keep a file of important projects (Project &gt; Save file).</p>
            {saved.length > 0 && <table><tbody>{saved.map((s) => <tr key={s.id}><td><b>{s.name}</b><div className="small mute">Changed {new Date(s.modifiedAt).toLocaleString()}</div></td><td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{asking === s.id ? <>Delete for good? <button type="button" onClick={() => void drop(s.id)}>Delete</button> <button type="button" onClick={() => setAsking(null)}>Keep</button></> : <><button type="button" onClick={() => void openSaved(s.id)}>Open</button> <button type="button" aria-label={`Delete ${s.name}`} onClick={() => setAsking(s.id)}>Delete…</button></>}</td></tr>)}</tbody></table>}
            {msg.warn && <p className="warn" role="alert">{msg.text}</p>}
          </>}
          {dialog === "keys" && <><h2>Mouse and keyboard</h2><table><tbody>{SHORTCUTS.map(([k, t]) => <tr key={k}><td><b>{k}</b></td><td>{t}</td></tr>)}</tbody></table></>}
          {dialog === "sheet" && project && <><h2>Remove “{project.sheets.find((s) => s.id === sheetId)?.name}”?</h2><p>{project.placements.filter((x) => x.sheetId === sheetId).length} items on it are removed too. Undo brings them back.</p>
            <div className="acts"><button type="button" onClick={() => { const n = removeSheet(project, sheetId); apply(n, "Sheet removed."); setSheetId(n.sheets[0].id); setSelection(NONE); setDialog(null); }}>Remove sheet</button></div></>}
          {project && <div className="acts"><button type="button" onClick={() => setDialog(null)}>Close</button></div>}
        </div>
      </div>}
      <input ref={fileInput} type="file" accept=".json,application/json" hidden aria-label="Project file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void fromFile(f); }} />
    </div>
  );
}

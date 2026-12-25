"use client";

import { useSyncExternalStore } from "react";
import { newEcr, newImcc, newPmcc, newProject, sanitizeHvData, sanitizeImccSettings, sanitizeSizing, type Ecr, type ImccPanel, type ListKind, type PanelList, type PlantProject, type PmccPanel } from "@/core";
import { hearKeep, keep, kept } from "../keep";
import { change, readAll, readOne, type Row } from "./db";

/**
 * Projects -> ECR -> panels (docs/projects.md). The calculation pages work on one PMCC and one IMCC list, kept under the keys below as before.
 * Opening a panel copies it from its project to these keys; every later write to a key goes back into the open panel and is saved.
 */
const LIST = { pmcc: "opd:last-load-list", imcc: "opd:imcc-list:v1" } as const;
const SIZING = "opd:sizing-options:v1", HV = "opd:sld-hv:v1", IMCC = "opd:imcc:v1", AT = "opd:at:v1";
const OWN_KEYS: readonly string[] = [LIST.pmcc, LIST.imcc, SIZING, HV, IMCC];
const PENDING = "opd-pending"; // changes not yet in the database, in case the tab is closed at that moment
export const PRACTICE = "practice";

/** What is open in this tab. */
export interface At { project: string; ecr: string; pmcc?: string; imcc?: string }
interface State { ready: boolean; projects: PlantProject[]; at: At | null; /** Changes when other data was put under the keys: the pages read them again. */ turn: number; error: string }
/** A change of a project. It is applied on screen and again to the stored version, so it must give the same both times: make new ids outside of it. */
type Edit = (p: PlantProject) => PlantProject;

const START: State = { ready: false, projects: [], at: null, turn: 0, error: "" };
let s: State = START;
const subs = new Set<() => void>();
const set = (n: Partial<State>) => { s = { ...s, ...n }; subs.forEach((f) => f()); };
export const usePlant = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => s, () => START);
export const plant = () => s;

const revs = new Map<string, number>();
const waiting = new Map<string, (Edit | "new" | "delete")[]>();
let timer: ReturnType<typeof setTimeout> | undefined, busy: Promise<void> | null = null;
let readOnly = false, muted = false, channel: BroadcastChannel | null = null, starting: Promise<void> | null = null;

const parse = (t: string | null): unknown => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? "";
const put = (p: PlantProject) => set({ projects: s.projects.some((x) => x.id === p.id) ? s.projects.map((x) => (x.id === p.id ? p : x)) : [...s.projects, p] });
/** `wait` (ms): typing in a list is collected; everything else is written at once. */
const later = (id: string, op: Edit | "new" | "delete", wait = 0) => { waiting.set(id, [...(waiting.get(id) ?? []), op]); clearTimeout(timer); timer = setTimeout(() => void flush(), wait); };
interface Pending { at?: At; keys?: Record<string, unknown>; /** Projects that are not in the database at all yet. */ fresh?: PlantProject[] }
const pending = (): Pending => { try { return (parse(localStorage.getItem(PENDING)) as Pending | null) ?? {}; } catch { return {}; } };
const note = (p: Pending) => { try { localStorage.setItem(PENDING, JSON.stringify(p)); } catch { /* full or blocked: the database has it a moment later */ } };
/** A project that is not stored yet is kept whole, in case the page is closed or reloaded right now. */
const noteFresh = (id: string) => { const p = s.projects.find((x) => x.id === id), l = pending(); if (p && !revs.has(id)) note({ ...l, fresh: [...(l.fresh ?? []).filter((x) => x.id !== id), p] }); };

const idsOf = (p?: PlantProject) => p?.ecrs.map((e) => [e.id, ...e.pmccs.map((x) => x.id), ...e.imccs.map((x) => x.id)].join()).join(";");

/** Writes the waiting changes. Each is applied to the stored version, so that tabs working on different panels do not undo each other. */
export async function flush(): Promise<void> {
  clearTimeout(timer);
  if (busy) await busy;
  if (readOnly || !waiting.size) return;
  busy = (async () => {
    for (const [id, ops] of [...waiting]) {
      waiting.delete(id);
      const fresh = s.projects.find((p) => p.id === id);
      try {
        const row = await change(id, (now) => {
          if (ops.includes("delete")) return null;
          if (ops.includes("new")) return fresh ?? undefined;
          return now ? (ops as Edit[]).reduce((p, f) => f(p), now) : undefined; // deleted in another tab: stays deleted
        });
        if (row && revs.get(id) !== undefined && row.rev !== revs.get(id)! + 1) adopt(row);
        else if (!row && !ops.includes("delete")) gone(id);
        else if (row && !waiting.has(id) && idsOf(row.project) !== idsOf(s.projects.find((p) => p.id === id))) adopt(row); // never show something else than what is stored
        if (row) revs.set(id, row.rev);
        channel?.postMessage({ id });
        if (s.error) set({ error: "" });
      } catch (e) {
        waiting.set(id, [...ops, ...(waiting.get(id) ?? [])]);
        set({ error: `The projects cannot be saved in this browser (${(e as Error).message}). Save them to a file before you close the tab.` });
      }
    }
    if (!waiting.size) try { localStorage.removeItem(PENDING); } catch { /* blocked */ }
  })();
  await busy;
  busy = null;
}
/** Another tab saved: its version, with what this tab still has to save. */
function adopt(row: Row) {
  const ops = (waiting.get(row.id) ?? []).filter((o): o is Edit => typeof o === "function");
  revs.set(row.id, row.rev);
  put(ops.reduce((p, f) => f(p), row.project));
  if (s.at?.project === row.id) show(true);
}
function gone(id: string) { set({ projects: s.projects.filter((p) => p.id !== id) }); revs.delete(id); if (s.at?.project === id) open(null); }

/** Changes a project. `quiet`: not a change of the user, so the project does not count as changed since it was saved to a file. */
export function edit(id: string, f: Edit, quiet = false, wait = 0): void {
  const p = s.projects.find((x) => x.id === id);
  if (!p) return;
  const at = new Date().toISOString();
  const g: Edit = (x) => { const n = f(x); return n === x || quiet ? n : { ...n, modifiedAt: at }; };
  const n = g(p);
  if (n === p) return;
  put(n); later(id, g, wait); noteFresh(id);
}
export const editEcr = (project: string, ecr: string, f: (e: Ecr) => Ecr, quiet = false) =>
  edit(project, (p) => { const e = p.ecrs.find((x) => x.id === ecr); if (!e) return p; const n = f(e); return n === e ? p : { ...p, ecrs: p.ecrs.map((x) => (x.id === ecr ? n : x)) }; }, quiet);
export function add(p: PlantProject): PlantProject { put(p); later(p.id, "new"); noteFresh(p.id); void navigator.storage?.persist?.().catch(() => false); return p; }
export function remove(id: string): void { const was = s.at?.project === id; set({ projects: s.projects.filter((p) => p.id !== id) }); later(id, "delete"); { const l = pending(); if (l.fresh) note({ ...l, fresh: l.fresh.filter((x) => x.id !== id) }); } if (was) open(null); }

export const here = (st: State = s) => {
  const project = st.projects.find((p) => p.id === st.at?.project), ecr = project?.ecrs.find((e) => e.id === st.at?.ecr);
  return { project, ecr, pmcc: ecr?.pmccs.find((p) => p.id === st.at?.pmcc), imcc: ecr?.imccs.find((p) => p.id === st.at?.imcc) };
};
const setAt = (at: At | null) => { set({ at }); if (!readOnly) keep(AT, JSON.stringify(at)); };
/** The open panels must exist; without a choice the first ones of the ECR. */
function valid(at: At | null): At | null {
  const e = s.projects.find((p) => p.id === at?.project)?.ecrs.find((x) => x.id === at?.ecr);
  if (!at || !e) return null;
  const id = (l: { id: string }[], x?: string) => (l.some((p) => p.id === x) ? x : l[0]?.id);
  return { project: at.project, ecr: at.ecr, pmcc: id(e.pmccs, at.pmcc), imcc: id(e.imccs, at.imcc) };
}
/** What the keys hold when the open panels are shown. */
function texts(): Record<string, unknown> {
  const { ecr, pmcc, imcc } = here();
  return {
    [LIST.pmcc]: pmcc?.list ?? null, [LIST.imcc]: imcc?.list ?? null, [SIZING]: pmcc?.sizing ?? null, [HV]: pmcc?.hv ?? null,
    [IMCC]: ecr ? { auto: ecr.auto, ...(imcc?.acb ? { acb: imcc.acb } : {}), ...(imcc?.inc ? { inc: imcc.inc } : {}), own: imcc?.own ?? {}, v: 2 } : null,
  };
}
const same = (key: string, a: unknown, b: unknown) => (key === IMCC ? canon({ auto: true, own: {}, ...(a as object) }) === canon({ auto: true, own: {}, ...(b as object) }) : canon(a ?? null) === canon(b ?? null));
/** Puts the open panels under the keys. `ifChanged`: leaves the pages alone when they already show them. */
function show(ifChanged = false) {
  const want = texts(), differ = OWN_KEYS.filter((k) => !same(k, parse(kept(k)), want[k]));
  if (readOnly) { set({ turn: s.turn + 1 }); return; }
  if (ifChanged && differ.length === 0) return;
  muted = true;
  try { for (const k of OWN_KEYS) keep(k, JSON.stringify(want[k])); } finally { muted = false; }
  set({ turn: s.turn + 1 });
}
export function open(at: At | null): void { setAt(at); setAt(valid(at)); show(); }
/** Opens another panel of the ECR in use, or drops a panel that was removed. */
export const refresh = () => { const at = valid(s.at); if (canon(at) !== canon(s.at)) open(at); };

/* ---- a write to a key goes into the open panel ---- */
function patch(at: At, key: string, value: unknown): Edit {
  const panel = <T extends { id: string }>(l: T[], id: string | undefined, f: (p: T) => T): T[] => { const p = l.find((x) => x.id === id); if (!p) return l; const n = f(p); return n === p ? l : l.map((x) => (x === p ? n : x)); };
  const field = <T extends object, K extends keyof T>(o: T, k: K, v: T[K]): T => (canon(o[k] ?? null) === canon(v ?? null) ? o : { ...o, [k]: v });
  const inEcr = (f: (e: Ecr) => Ecr): Edit => (p) => { const e = p.ecrs.find((x) => x.id === at.ecr); if (!e) return p; const n = f(e); return n === e ? p : { ...p, ecrs: p.ecrs.map((x) => (x === e ? n : x)) }; };
  const pmcc = (f: (p: PmccPanel) => PmccPanel) => inEcr((e) => { const l = panel(e.pmccs, at.pmcc, f); return l === e.pmccs ? e : { ...e, pmccs: l }; });
  const imcc = (f: (p: ImccPanel) => ImccPanel) => inEcr((e) => { const l = panel(e.imccs, at.imcc, f); return l === e.imccs ? e : { ...e, imccs: l }; });
  if (key === LIST.pmcc) return pmcc((p) => field(p, "list", value as PanelList | null));
  if (key === LIST.imcc) return imcc((p) => field(p, "list", value as PanelList | null));
  if (key === SIZING) return pmcc((p) => field(p, "sizing", sanitizeSizing(value)));
  if (key === HV) return pmcc((p) => { const hv = Object.fromEntries(Object.entries(sanitizeHvData(value)).filter(([, v]) => v)); return Object.keys(hv).length || p.hv ? field(p, "hv", hv) : p; });
  const v = (value ?? {}) as { auto?: boolean; acb?: number; v?: number };
  const set1 = sanitizeImccSettings(v.v === undefined && v.acb === 0.9 ? { ...v, acb: undefined } : v); // 0.9 was the old default, not a choice
  return (p) => imcc((i) => { let n = i; for (const k of ["acb", "inc", "own"] as const) n = field(n, k, set1[k]); return n; })(inEcr((e) => field(e, "auto", v.auto !== false))(p));
}
function heard(key: string, t: string | null) {
  if (muted || readOnly || !s.ready || !OWN_KEYS.includes(key)) return;
  const value = parse(t), kind: ListKind | undefined = key === LIST.pmcc ? "pmcc" : key === LIST.imcc ? "imcc" : undefined;
  if (kind && value) ensurePanel(kind);
  const at = s.at;
  if (!at) return;
  const first = key === SIZING && !here().pmcc?.sizing; // the page only wrote its defaults
  const f = patch(at, key, value), before = here().project;
  edit(at.project, f, first, 250);
  if (here().project !== before && revs.has(at.project)) { const old = pending(); note({ ...old, at, keys: { ...(canon(old.at) === canon(at) ? old.keys : {}), [key]: value } }); }
}
/** A list arrives and there is no panel for it yet: makes the panel, and the project and ECR when nothing is open. */
function ensurePanel(kind: ListKind) {
  if (!s.at) {
    const names = s.projects.map((p) => p.name); let n = 1; while (names.includes(`Project ${n}`)) n++;
    const p = add(newProject(`Project ${n}`, [newEcr("ECR-01")]));
    setAt({ project: p.id, ecr: p.ecrs[0].id });
  }
  const at = s.at!;
  if (at[kind]) return;
  const e = here().ecr!, panel = kind === "pmcc" ? newPmcc(e) : newImcc(e);
  editEcr(at.project, at.ecr, (x) => (kind === "pmcc" ? { ...x, pmccs: [...x.pmccs, panel as PmccPanel] } : { ...x, imccs: [...x.imccs, panel as ImccPanel] }));
  setAt({ ...at, [kind]: panel.id });
  for (const k of kind === "pmcc" ? [SIZING, HV] : [IMCC]) { const v = parse(kept(k)); if (v) edit(at.project, patch(s.at!, k, v)); } // settings chosen before the list
}

/** The practice project with the sample files; made when it does not exist. Its own data stays apart from the real projects. */
export function openPractice(): void {
  const p = s.projects.find((x) => x.id === PRACTICE) ?? add({ ...newProject("Practice project", [newEcr("ECR-01 Practice")]), id: PRACTICE, practice: true });
  if (s.at?.project !== PRACTICE && p.ecrs[0]) open({ project: PRACTICE, ecr: p.ecrs[0].id });
}

const SAMPLES = ["PMCC_sample_load_list.xlsx", "IMCC_sample_load_list.xlsx"];
/** The sample files, also under the name of a changed download ("…_changed.xlsx"). */
export const isSample = (name: string) => SAMPLES.some((x) => name.startsWith(x.replace(/\.xlsx$/i, "")));

/** Reads the projects once. `viewer`: a tab that only shows a drawing and never writes. */
export function start(viewer: boolean): Promise<void> {
  readOnly = viewer;
  return (starting ??= (async () => {
    let rows: Row[] = [], error = "";
    try { rows = await readAll(); } catch (e) { error = `The projects cannot be kept in this browser (${(e as Error).message}). Save them to a file before you close the tab.`; }
    for (const r of rows) revs.set(r.id, r.rev);
    set({ ready: true, projects: rows.map((r) => r.project), error });
    const at = parse(kept(AT)) as At | null;
    if (viewer) { set({ at, turn: s.turn + 1 }); }
    else {
      const left = pending(); // what the last page could not store before it closed
      for (const p of left.fresh ?? []) { const have = s.projects.find((x) => x.id === p.id); if (!have) add(p); else if (have.modifiedAt < p.modifiedAt) edit(p.id, () => p, true); }
      if (left.at) for (const [k, v] of Object.entries(left.keys ?? {})) edit(left.at.project, patch(left.at, k, v));
      const lists = (["pmcc", "imcc"] as const).map((k) => parse(kept(LIST[k])) as PanelList | null);
      if (at && valid(at)) { setAt(valid(at)); show(true); }
      else if (!at && !rows.length && lists.some(Boolean)) {
        // The lists from before there were projects: they become the first project (the samples: the practice project).
        const practice = lists.every((l) => !l || isSample(l.fileName));
        const p = add({ ...newProject(practice ? "Practice project" : "My project", [newEcr(practice ? "ECR-01 Practice" : "ECR-01")]), ...(practice ? { id: PRACTICE, practice: true } : {}) });
        setAt({ project: p.id, ecr: p.ecrs[0].id });
        lists.forEach((l, i) => { if (l) heard(LIST[i ? "imcc" : "pmcc"], JSON.stringify(l)); });
        set({ turn: s.turn + 1 });
      } else if (at) open(null);
      hearKeep(heard);
      window.addEventListener("pagehide", () => void flush());
      document.addEventListener("visibilitychange", () => { if (document.hidden) void flush(); });
    }
    try {
      channel = new BroadcastChannel("opd-projects");
      channel.onmessage = async (e: MessageEvent<{ id: string }>) => {
        try {
          const row = await readOne(e.data.id);
          if (row) { if (row.rev !== revs.get(row.id)) adopt(row); } else gone(e.data.id);
          if (readOnly) set({ at: parse(kept(AT)) as At | null });
        } catch { /* the next change tries again */ }
      };
    } catch { /* no other tabs then */ }
  })());
}
/** The drawing tab: the other tab opened another panel. */
export const rereadAt = () => { if (readOnly) set({ at: parse(kept(AT)) as At | null }); };

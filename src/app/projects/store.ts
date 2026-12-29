"use client";

import { useSyncExternalStore } from "react";
import { copyProject, newEcr, newImcc, newPmcc, newProject, nextTag, sanitizeHvData, sanitizeImccSettings, sanitizeSizing, type Ecr, type ImccPanel, type ListKind, type PanelList, type PlantProject, type PmccPanel } from "@/core";
import { hearKeep, keep, kept } from "../keep";
import * as browser from "./db";
import type { Row } from "./db";
import * as remote from "./remote";

/**
 * Projects -> ECR -> panels (docs/projects.md). The calculation pages work on one PMCC and one IMCC list, kept under the keys below as before.
 * They are stored in the database (remote.ts) or, where none is set up, in this browser (db.ts); the practice project always in this browser.
 * Opening a panel copies it from its project to these keys; every later write to a key goes back into the open panel and is saved.
 */
const LIST = { pmcc: "opd:last-load-list", imcc: "opd:imcc-list:v1" } as const;
const SIZING = "opd:sizing-options:v1", HV = "opd:sld-hv:v1", IMCC = "opd:imcc:v1", AT = "opd:at:v1", BASIS = "opd:design-basis:v1";
const OWN_KEYS: readonly string[] = [LIST.pmcc, LIST.imcc, SIZING, HV, IMCC];
const PENDING = "opd-pending"; // changes not yet in the database, in case the tab is closed at that moment
export const PRACTICE = "practice";

/** What is open in this tab. */
export interface At { project: string; ecr: string; pmcc?: string; imcc?: string }
interface State { ready: boolean; projects: PlantProject[]; at: At | null; /** Changes when other data was put under the keys: the pages read them again. */ turn: number; error: string;
  /** Where the projects are; null until the server has said it. */
  mode: "browser" | "database" | null;
  /** The password is needed. */
  login: boolean;
  /** A reset link can be sent. */
  canReset: boolean;
  /** Opened with a reset link: its token. */
  token: string;
  /** Why the projects could not be opened at all. */
  failed: string;
  /** Changes are on their way. */
  saving: boolean;
  /** Database in use: projects that are only in this browser, from before. */
  local: PlantProject[];
}
/** A change of a project. It is applied on screen and again to the stored version, so it must give the same both times: make new ids outside of it. */
type Edit = (p: PlantProject) => PlantProject;

const START: State = { ready: false, projects: [], at: null, turn: 0, error: "", mode: null, login: false, canReset: false, token: "", failed: "", saving: false, local: [] };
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
const later = (id: string, op: Edit | "new" | "delete", wait = 0) => { waiting.set(id, [...(waiting.get(id) ?? []), op]); clearTimeout(timer); timer = setTimeout(() => void flush(), wait); if (!s.saving) set({ saving: true }); };
/** The place of a project, and the way to change it there. */
const inBrowser = (id: string) => s.mode !== "database" || id === PRACTICE;
const ask = (tag: string) => window.confirm(`Someone else changed the load list of ${tag} at the same time.\n\nOK: keep your version and replace theirs.\nCancel: take their version. Your last changes to this list are lost.`);
const change = (id: string, f: Parameters<typeof browser.change>[1]) => (inBrowser(id) ? browser.change(id, f) : remote.change(id, f, ask));
interface Pending { /** When it was noted. */ when?: number; at?: At; keys?: Record<string, unknown>; /** Projects that are not in the database at all yet. */ fresh?: PlantProject[] }
const pending = (): Pending => { try { return (parse(localStorage.getItem(PENDING)) as Pending | null) ?? {}; } catch { return {}; } };
const note = (p: Pending) => { try { localStorage.setItem(PENDING, JSON.stringify({ ...p, when: Date.now() })); } catch { /* full or blocked: the database has it a moment later */ } };
/** A project that is not stored yet is kept whole, in case the page is closed or reloaded right now. */
const noteFresh = (id: string) => { const p = s.projects.find((x) => x.id === id), l = pending(); if (p && !revs.has(id)) note({ ...l, fresh: [...(l.fresh ?? []).filter((x) => x.id !== id), p] }); };

const idsOf = (p?: PlantProject) => p?.ecrs.map((e) => [e.id, ...e.pmccs.map((x) => x.id), ...e.imccs.map((x) => x.id)].join()).join(";");

/** Writes the waiting changes. Each is applied to the stored version, so that tabs working on different panels do not undo each other. */
export async function flush(): Promise<void> {
  clearTimeout(timer);
  while (busy) await busy;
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
        if (!inBrowser(id)) { unsaved(e); break; }
        set({ error: `The projects cannot be saved in this browser (${(e as Error).message}). Save them to a file before you close the tab.` });
      }
    }
    if (!waiting.size) { try { localStorage.removeItem(PENDING); } catch { /* blocked */ } set({ saving: basisTimer !== undefined }); }
  })();
  await busy;
  busy = null;
}
/** A change could not be stored in the database: it stays here and is sent again. */
function unsaved(e: unknown) {
  const again = remote.isTemporary(e);
  if (e instanceof remote.Problem && e.status === 401) { set({ login: true }); return; }
  set({ error: `Not saved in the database: ${(e as Error).message} ${again ? "Your changes are kept here and sent again; do not close this tab." : "Save the project to a file (Projects page), then reload the page."}` });
  if (again) { clearTimeout(timer); timer = setTimeout(() => { void flush(); if (basisNow !== undefined) void sendBasis(); }, 5000); }
}

/* ---- database: what others changed, and the design basis ---- */
let onLibrary: ((rev: number) => void) | null = null;
/** The library (library/store.ts) hears which version is in the database. */
export const hearLibrary = (f: typeof onLibrary) => { onLibrary = f; };
export const needLogin = () => set({ login: true });
let basisText = "", basisNow: unknown, basisTimer: ReturnType<typeof setTimeout> | undefined;
/** Reads what others changed. Skipped while something of this tab is on its way. */
export async function sync(): Promise<void> {
  if (s.mode !== "database" || !s.ready || s.login || busy || waiting.size) return;
  busy = (async () => {
    try {
      const { rows, ids, basis, library } = await remote.readNew();
      onLibrary?.(library);
      for (const r of rows) if (!waiting.has(r.id)) adopt(r);
      for (const p of s.projects) if (!inBrowser(p.id) && !ids.includes(p.id) && !waiting.has(p.id)) gone(p.id);
      if (remote.basisIsNew(basis) && basisNow === undefined) await takeBasis();
    } catch (e) { if (e instanceof remote.Problem && e.status === 401) set({ login: true }); /* else: the next time */ }
  })();
  await busy;
  busy = null;
  if (waiting.size) void flush();
}
async function takeBasis() {
  const v = await remote.readBasis();
  if (!v) return;
  basisText = canon(v); muted = true;
  try { keep(BASIS, JSON.stringify(v)); } finally { muted = false; }
  set({ turn: s.turn + 1 });
}
async function sendBasis() {
  clearTimeout(basisTimer); basisTimer = undefined;
  const v = basisNow;
  if (v === undefined) return;
  try {
    const ok = await remote.writeBasis(v);
    if (basisNow === v) basisNow = undefined;
    if (ok) basisText = canon(v); else { basisNow = undefined; await takeBasis(); window.alert("Someone else changed the design basis at the same time. Their values are shown now; please make your change again."); }
    if (!waiting.size) set({ saving: false, error: "" });
  } catch (e) { unsaved(e); }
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
  if (key === BASIS && s.mode === "database" && s.ready && !muted && !readOnly) {
    const v = parse(t);
    if (v && canon(v) !== basisText) { basisNow = v; clearTimeout(basisTimer); basisTimer = setTimeout(() => void sendBasis(), 800); set({ saving: true }); }
    return;
  }
  if (muted || readOnly || !s.ready || !OWN_KEYS.includes(key)) return;
  const value = parse(t), kind: ListKind | undefined = key === LIST.pmcc ? "pmcc" : key === LIST.imcc ? "imcc" : undefined;
  if (kind && value) ensurePanel(kind);
  const at = s.at;
  if (!at) return;
  const first = key === SIZING && !here().pmcc?.sizing; // the page only wrote its defaults
  const f = patch(at, key, value), before = here().project;
  edit(at.project, f, first, inBrowser(at.project) ? 250 : 1000);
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

/** The token of a reset link (/#reset=…). */
const readToken = () => { const t = /^#reset=([\w.-]+)$/.exec(window.location.hash)?.[1]; if (t) set({ token: t }); };
export function dropToken() { if (s.token) { window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search); set({ token: "" }); } }

/** Reads the projects once. `viewer`: a tab that only shows a drawing and never writes. */
export function start(viewer: boolean): Promise<void> {
  readOnly = viewer;
  readToken(); window.addEventListener("hashchange", readToken); // the same function: added once
  return (starting ??= (async () => {
    let rows: Row[] = [], error = "", local: PlantProject[] = [], basis: unknown = null;
    try {
      const x = await remote.call<remote.Session>("/api/session");
      if (x.mode === "database") {
        set({ mode: "database", failed: x.error ?? "", login: !x.open && !x.error, canReset: !!x.reset });
        if (!x.open) { starting = null; return; }
        basis = await remote.readBasis();
        rows = (await remote.readNew()).rows;
      } else set({ mode: "browser" });
    } catch (e) {
      starting = null;
      set(e instanceof remote.Problem && e.status === 401 ? { login: true } : { failed: (e as Error).message });
      return;
    }
    const shared = s.mode === "database";
    if (shared) {
      try { const own = await browser.readAll(); rows.push(...own.filter((r) => r.id === PRACTICE)); local = (await fromBefore(own.filter((r) => r.id !== PRACTICE && !r.project.moved))); } catch { /* no browser storage: nothing from before */ }
      if (basis) { basisText = canon(basis); keep(BASIS, JSON.stringify(basis)); }
    } else try { rows = await browser.readAll(); } catch (e) { error = `The projects cannot be kept in this browser (${(e as Error).message}). Save them to a file before you close the tab.`; }
    for (const r of rows) revs.set(r.id, r.rev);
    set({ ready: true, failed: "", local, projects: rows.map((r) => r.project), error, ...(basis ? { turn: s.turn + 1 } : {}) });
    const at = parse(kept(AT)) as At | null;
    if (viewer) { set({ at, turn: s.turn + 1 }); }
    else {
      const left = pending(); // what the last page could not store before it closed
      for (const p of left.fresh ?? []) { const have = s.projects.find((x) => x.id === p.id); if (!have) add(p); else if (have.modifiedAt < p.modifiedAt) edit(p.id, () => p, true); }
      if (left.at && s.projects.some((x) => x.id === left.at!.project)) {
        const p = s.projects.find((x) => x.id === left.at!.project)!, f: Edit = (x) => Object.entries(left.keys ?? {}).reduce((y, [k, v]) => patch(left.at!, k, v)(y), x);
        // Just now (a reload): goes on. Later, others may have worked on it: the user decides.
        if (f(p) !== p) { if (inBrowser(p.id) || Date.now() - (left.when ?? 0) < 120_000 || window.confirm(`The last changes made here in "${p.name}" did not reach the database.\n\nOK: save them now.\nCancel: drop them.`)) edit(p.id, f); else try { localStorage.removeItem(PENDING); } catch { /* blocked */ } }
      }
      const lists = (["pmcc", "imcc"] as const).map((k) => parse(kept(LIST[k])) as PanelList | null);
      if (at && valid(at)) { setAt(valid(at)); show(true); }
      else if (!shared && !at && !rows.length && lists.some(Boolean)) {
        // The lists from before there were projects: they become the first project (the samples: the practice project).
        const practice = lists.every((l) => !l || isSample(l.fileName));
        const p = add({ ...newProject(practice ? "Practice project" : "My project", [newEcr(practice ? "ECR-01 Practice" : "ECR-01")]), ...(practice ? { id: PRACTICE, practice: true } : {}) });
        setAt({ project: p.id, ecr: p.ecrs[0].id });
        lists.forEach((l, i) => { if (l) heard(LIST[i ? "imcc" : "pmcc"], JSON.stringify(l)); });
        set({ turn: s.turn + 1 });
      } else if (at || (shared && lists.some(Boolean))) open(null); // lists from before: see fromBefore
      hearKeep(heard);
      window.addEventListener("pagehide", () => void flush());
      document.addEventListener("visibilitychange", () => { if (document.hidden) { void flush(); if (basisNow !== undefined) void sendBasis(); } });
      if (shared && !basis) { const v = parse(kept(BASIS)); if (v) heard(BASIS, JSON.stringify(v)); } // the first use of the database: the values used here
      window.addEventListener("beforeunload", (e) => { if (s.error && waiting.size) e.preventDefault(); });
    }
    if (shared) {
      // Every request keeps the database awake (Neon counts that time), so only while somebody works here.
      let used = Date.now();
      for (const k of ["pointerdown", "keydown", "wheel"]) window.addEventListener(k, () => { used = Date.now(); }, { passive: true, capture: true });
      setInterval(() => { if (!document.hidden && Date.now() - used < 180_000) void sync(); }, 45_000);
      window.addEventListener("focus", () => void sync());
    }
    try {
      channel = new BroadcastChannel("opd-projects");
      channel.onmessage = async (e: MessageEvent<{ id: string }>) => {
        if (!inBrowser(e.data.id)) { await sync(); if (readOnly) set({ at: parse(kept(AT)) as At | null }); return; }
        try {
          const row = await browser.readOne(e.data.id);
          if (row) { if (row.rev !== revs.get(row.id)) adopt(row); } else gone(e.data.id);
          if (readOnly) set({ at: parse(kept(AT)) as At | null });
        } catch { /* the next change tries again */ }
      };
    } catch { /* no other tabs then */ }
  })());
}
/** The projects of this browser from before the database, with the lists of the time before there were projects. They are not changed; the user can copy them. */
async function fromBefore(rows: Row[]): Promise<PlantProject[]> {
  const left = pending(), lists = (["pmcc", "imcc"] as const).map((k) => parse(kept(LIST[k])) as PanelList | null);
  if (left.at && rows.some((r) => r.id === left.at!.project)) for (const [k, v] of Object.entries(left.keys ?? {})) { const r = await browser.change(left.at.project, (p) => (p ? patch(left.at!, k, v)(p) : undefined)); if (r) rows = rows.map((x) => (x.id === r.id ? r : x)); }
  for (const p of left.fresh ?? []) if (!p.practice && !/^[0-9a-f-]{36}$/.test(p.id) && !rows.some((r) => r.id === p.id)) { const r = await browser.change(p.id, () => p); if (r) rows.push(r); }
  if (!kept(AT) && !rows.length && lists.some((l) => l && !isSample(l.fileName))) {
    const e = newEcr("ECR-01"), pm = lists[0] && newPmcc(e, lists[0]), im = lists[1] && newImcc(e, lists[1]);
    let p = newProject("My project", [{ ...e, pmccs: pm ? [pm] : [], imccs: im ? [im] : [] }]);
    const at: At = { project: p.id, ecr: e.id, pmcc: pm?.id, imcc: im?.id };
    for (const k of [SIZING, HV, IMCC]) { const v = parse(kept(k)); if (v) p = patch(at, k, v)(p); }
    const r = await browser.change(p.id, () => p);
    if (r) rows.push(r);
  }
  return rows.map((r) => r.project);
}
/** Copies the projects of this browser into the database. The originals stay in the browser, marked as copied. */
export async function copyToDatabase(): Promise<void> {
  for (const p of s.local) {
    const names = s.projects.map((x) => x.name.toLowerCase());
    add(copyProject(p, names.includes(p.name.toLowerCase()) ? nextTag(`${p.name} copy`, s.projects.map((x) => x.name)) : p.name));
    await flush();
    if (s.error || s.login || waiting.size) return;
    await browser.change(p.id, (x) => (x ? { ...x, moved: true } : undefined));
    set({ local: s.local.filter((x) => x.id !== p.id) });
  }
}
/** Returns why it did not work. */
export async function logIn(password: string, /** From a reset link: the password is the new one. */ token?: string): Promise<string> {
  try { await (token ? remote.call("/api/reset", "POST", { token, password }) : remote.call("/api/session", "POST", { password })); } catch (e) { return (e as Error).message; }
  set({ login: false }); dropToken();
  if (s.ready) { set({ error: "" }); await flush(); if (basisNow !== undefined) await sendBasis(); void sync(); } else await start(readOnly);
  return "";
}
/** Sends the reset link to the address in the server settings. Returns why it did not work. */
export const askReset = () => remote.call("/api/reset", "POST", {}).then(() => "", (e: Error) => e.message);
/** Ends the session and takes the project data out of this browser tab. */
export async function logOut(): Promise<void> {
  await flush();
  if (waiting.size && !window.confirm("Some changes are not saved in the database yet. Log out and lose them?")) return;
  await remote.call("/api/session", "DELETE").catch(() => {});
  waiting.clear(); hearKeep(null);
  try { for (const k of [...OWN_KEYS, AT, BASIS, PENDING]) { sessionStorage.removeItem(k); localStorage.removeItem(k); } } catch { /* blocked */ }
  window.location.href = "/";
}

/** The drawing tab: the other tab opened another panel. */
export const rereadAt = () => { if (readOnly) set({ at: parse(kept(AT)) as At | null }); };

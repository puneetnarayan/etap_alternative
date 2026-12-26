"use client";

import { useEffect, useSyncExternalStore } from "react";
import { EMPTY_LIBRARY, sanitizeLibrary, type EquipLibrary } from "@/core";
import * as remote from "../projects/remote";
import { hearLibrary, needLogin, plant, usePlant } from "../projects/store";

/**
 * The equipment library and the own fields, one for all projects: in the database, or in this browser where none is set up.
 * A change is shown at once and applied again to the stored version when somebody else was first, so it must give the same each time.
 */
interface LibState { ready: boolean; lib: EquipLibrary; saving: boolean; error: string }
type Edit = (l: EquipLibrary) => EquipLibrary;
const KEY = "opd:equip-library:v1", START: LibState = { ready: false, lib: EMPTY_LIBRARY, saving: false, error: "" };
let s = START, stored = EMPTY_LIBRARY, rev = 0, busy = false, loading: Promise<void> | null = null, timer: ReturnType<typeof setTimeout> | undefined;
const ops: Edit[] = [], subs = new Set<() => void>();
const set = (n: Partial<LibState>) => { s = { ...s, ...n }; subs.forEach((f) => f()); };
const shown = () => ops.reduce((l, f) => f(l), stored);
const shared = () => plant().mode === "database";
const local = () => { try { return sanitizeLibrary(JSON.parse(localStorage.getItem(KEY) ?? "null")); } catch { return EMPTY_LIBRARY; } };

async function read() { const r = await remote.readLibrary(); stored = sanitizeLibrary(r?.data); rev = r?.rev ?? 0; }
function load(): Promise<void> {
  return (loading ??= (async () => {
    try {
      if (shared()) await read(); else stored = local();
      set({ ready: true, lib: shown(), error: "" });
    } catch (e) {
      loading = null;
      if (e instanceof remote.Problem && e.status === 401) needLogin();
      set({ error: `The library could not be read: ${(e as Error).message}` });
      if (remote.isTemporary(e)) { clearTimeout(timer); timer = setTimeout(() => void load(), 5000); }
    }
  })());
}
async function send() {
  if (busy) return;
  busy = true;
  clearTimeout(timer);
  try {
    for (let turn = 0; ops.length; ) {
      const n = ops.length;
      if (!shared()) { stored = ops.reduce((l, f) => f(l), local()); localStorage.setItem(KEY, JSON.stringify(stored)); ops.splice(0, n); continue; }
      const next = shown();
      if (next !== stored) try { await remote.writeLibrary({ ...next }, rev); rev++; } catch (e) {
        if (!(e instanceof remote.Problem) || e.status !== 409 || ++turn > 5) throw e;
        await read(); // somebody else was first: the change is made again on their version
        continue;
      }
      stored = next; ops.splice(0, n);
    }
    set({ lib: shown(), saving: false, error: "" });
  } catch (e) {
    if (e instanceof remote.Problem && e.status === 401) needLogin();
    const again = remote.isTemporary(e);
    set({ error: `The library is not saved: ${(e as Error).message}${again ? " Your changes are kept here and sent again; do not close this tab." : " Save it with “Excel” on the Library page, then reload the page."}` });
    if (again) timer = setTimeout(() => void send(), 5000);
  } finally { busy = false; }
}
/** Changes the library. Make new ids outside of `f`. */
export function editLibrary(f: Edit): void {
  if (!s.ready) return;
  const lib = f(s.lib);
  if (lib === s.lib) return;
  ops.push(f);
  set({ lib, saving: true });
  void send();
}
export const library = () => s;

let started = false;
function begin() {
  if (started) return;
  started = true;
  hearLibrary((r) => { if (s.ready && r !== rev && !busy && !ops.length) void read().then(() => set({ lib: shown() })).catch(() => { /* the next time */ }); });
  window.addEventListener("storage", (e) => { if (e.key === KEY && !shared() && !ops.length) { stored = local(); set({ lib: stored }); } });
  window.addEventListener("beforeunload", (e) => { if (ops.length) e.preventDefault(); });
}
export function useLibrary(): LibState {
  const { ready } = usePlant();
  useEffect(() => { if (ready) { begin(); void load(); } }, [ready]);
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => s, () => START);
}

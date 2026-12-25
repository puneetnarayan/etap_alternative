import type { PlantProject } from "@/core";

/** Projects in this browser (IndexedDB "opd-projects", one row per project). Nothing is sent to a server. */
export interface Row { id: string; /** Counts the saves, so that a tab sees that another one saved. */ rev: number; project: PlantProject }
const DB = "opd-projects", STORE = "projects";

function openDb(): Promise<IDBDatabase> {
  return new Promise((ok, bad) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: "id" }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error ?? new Error("The browser storage could not be opened."));
    r.onblocked = () => bad(new Error("The browser storage is in use by an older tab."));
  });
}
async function tx<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore, done: (v: T) => void) => void): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((ok, bad) => {
      const t = db.transaction(STORE, mode);
      let result: T;
      t.oncomplete = () => ok(result);
      t.onerror = t.onabort = () => bad(t.error ?? new Error("The browser storage refused the change."));
      work(t.objectStore(STORE), (v) => { result = v; });
    });
  } finally { db.close(); }
}
export const readAll = () => tx<Row[]>("readonly", (s, done) => { const r = s.getAll() as IDBRequest<Row[]>; r.onsuccess = () => done(r.result); });
export const readOne = (id: string) => tx<Row | undefined>("readonly", (s, done) => { const r = s.get(id) as IDBRequest<Row | undefined>; r.onsuccess = () => done(r.result); });
/** Applies a change to the stored version, which another tab may have changed meanwhile. `f` returns null to delete, undefined to leave it. */
export const change = (id: string, f: (now: PlantProject | undefined) => PlantProject | null | undefined) => tx<Row | null>("readwrite", (s, done) => {
  const r = s.get(id) as IDBRequest<Row | undefined>;
  r.onsuccess = () => {
    const next = f(r.result?.project);
    if (next === undefined) { done(r.result ?? null); return; }
    if (next === null) { s.delete(id); done(null); return; }
    const row: Row = { id, rev: (r.result?.rev ?? 0) + 1, project: next };
    s.put(row); done(row);
  };
});

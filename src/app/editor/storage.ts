import { parseEditorProject, serializeEditorProject, type EditorProject } from "@/core/editor";

/**
 * Projects are kept in this browser (IndexedDB, database "opd-editor"). Nothing is sent to a server. Each save is one transaction
 * and carries a counter: when another tab has saved the same project meanwhile, the save is refused instead of overwriting it.
 */
interface Row { id: string; name: string; modifiedAt: string; rev: number; data: string }
export interface SavedProject { id: string; name: string; modifiedAt: string }
const DB = "opd-editor", STORE = "projects", LAST = "opd:editor:last";

function openDb(): Promise<IDBDatabase> {
  return new Promise((ok, bad) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: "id" }); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error ?? new Error("The browser storage could not be opened."));
    r.onblocked = () => bad(new Error("The browser storage is in use by an older tab. Close it and try again."));
  });
}

/** Runs `work` in one transaction and resolves with its result once the transaction is complete. */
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

export const listProjects = () => tx<SavedProject[]>("readonly", (s, done) => {
  const r = s.getAll() as IDBRequest<Row[]>;
  r.onsuccess = () => done(r.result.map(({ id, name, modifiedAt }) => ({ id, name, modifiedAt })).sort((a, b) => (a.modifiedAt < b.modifiedAt ? 1 : -1)));
});

export async function loadProject(id: string): Promise<{ project: EditorProject; rev: number } | null> {
  const row = await tx<Row | undefined>("readonly", (s, done) => { const r = s.get(id) as IDBRequest<Row | undefined>; r.onsuccess = () => done(r.result); });
  if (!row) return null;
  const p = parseEditorProject(row.data);
  if (!p.ok) throw new Error(p.errors.join(" "));
  return { project: p.project, rev: row.rev };
}

/** `rev` is the counter this tab last saw (0 for a new project). Returns the new counter, or "conflict". */
export const saveProject = (p: EditorProject, rev: number) => tx<number | "conflict">("readwrite", (s, done) => {
  const r = s.get(p.id) as IDBRequest<Row | undefined>;
  r.onsuccess = () => {
    if ((r.result?.rev ?? 0) !== rev) { done("conflict"); return; }
    s.put({ id: p.id, name: p.name, modifiedAt: p.modifiedAt, rev: rev + 1, data: serializeEditorProject(p) } satisfies Row);
    done(rev + 1);
  };
});

export const deleteProject = (id: string) => tx<void>("readwrite", (s, done) => { s.delete(id); done(undefined); });

export const lastProject = { get: () => { try { return localStorage.getItem(LAST); } catch { return null; } }, set: (id: string) => { try { localStorage.setItem(LAST, id); } catch { /* storage blocked */ } } };

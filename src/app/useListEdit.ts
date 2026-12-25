"use client";

import { useState } from "react";
import type { ColumnDefs, ListKind } from "@/core";
import { saveLoadList, type StoredLoadList } from "./loadListStore";

/** A load list with the ways to change it. Everything worked out from the list follows by itself. */
export interface ListEdit {
  raw: StoredLoadList | null; canUndo: boolean; canRedo: boolean;
  change: (sheet: unknown[][], columns?: ColumnDefs) => void; undo: () => void; redo: () => void;
}

/** `set` puts a new list in place (upload, start, clear) and forgets the undo steps. */
export function useListEdit(kind: ListKind, onChange: () => void): ListEdit & { set: (l: StoredLoadList | null) => void } {
  const [s, setS] = useState<{ now: StoredLoadList | null; past: StoredLoadList[]; future: StoredLoadList[] }>({ now: null, past: [], future: [] });
  const put = (n: typeof s) => { setS(n); if (n.now) saveLoadList(kind, n.now); onChange(); };
  return {
    raw: s.now, canUndo: s.past.length > 0, canRedo: s.future.length > 0,
    set: (now) => setS({ now, past: [], future: [] }),
    change: (sheet, columns) => { if (s.now && (sheet !== s.now.sheet || columns)) put({ now: { ...s.now, sheet, edited: true, ...(columns ? { columns } : {}) }, past: [...s.past.slice(-99), s.now], future: [] }); },
    undo: () => { const l = s.past.at(-1); if (l && s.now) put({ now: l, past: s.past.slice(0, -1), future: [s.now, ...s.future] }); },
    redo: () => { const l = s.future[0]; if (l && s.now) put({ now: l, past: [...s.past, s.now], future: s.future.slice(1) }); },
  };
}

import type { ColumnDefs, ListKind } from "@/core";
import { forget, keep, kept } from "./keep";

/** The load lists in use (uploaded, typed in, or changed in the app), kept in the browser. */
const KEYS: Record<ListKind, string> = { pmcc: "opd:last-load-list", imcc: "opd:imcc-list:v1" };

export interface StoredLoadList {
  fileName: string;
  /** The sheet as read (first row = headers), with the changes made in the app. */
  sheet: unknown[][];
  /** True once it was changed in the app: it then differs from the uploaded file. */
  edited?: boolean;
  /** Kind and choices of the user's own columns. */
  columns?: ColumnDefs;
}

export const forgetLoadList = (kind: ListKind) => forget(KEYS[kind]);

export function saveLoadList(kind: ListKind, list: StoredLoadList): void {
  try {
    const plain = list.sheet.map((r) => r.map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v)));
    keep(KEYS[kind], JSON.stringify({ ...list, sheet: plain }));
  } catch { /* cannot be written as text: the list lasts until the page is reloaded */ }
}

export function loadLoadList(kind: ListKind): StoredLoadList | null {
  try {
    const t = kept(KEYS[kind]);
    return t ? (JSON.parse(t) as StoredLoadList) : null;
  } catch {
    return null;
  }
}
